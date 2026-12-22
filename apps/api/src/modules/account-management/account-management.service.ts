import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { Model, Types } from 'mongoose';
import { User, UserDocument } from '../auth/user.schema';
import { Role } from '../auth/roles';
import { Account, AccountLimits } from './account.schema';
import { AccountLevel, AccountLevelDocument } from './account-level.schema';
import { AccountLimitsDto, ChangeCustomerPasswordDto, ChangeOwnPasswordDto, CreateAccountLevelDto, CreateCustomerAccountDto, CreateCustomerDto, CustomerListQueryDto, UpdateCustomerProfileDto, UpdateOwnProfileDto } from './dto';
import { AuditActor, AuditService } from '../audit/audit.service';
import { Team } from '../leads/team.schema';
import { AuthService } from '../auth/auth.service';
import { demoScope, demoSessionIdOf } from '../demo-environments/demo-scope';

export const PENDING_ACCOUNT_MESSAGE = 'Your account creation is in progress and no account has been created yet. Contact your representative for help or use the support chat.';

@Injectable()
export class AccountManagementService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Account.name) private readonly accounts: Model<Account>,
    @InjectModel(AccountLevel.name) private readonly levels: Model<AccountLevel>,
    @InjectModel(Team.name) private readonly teams: Model<Team>,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
  ) {}

  async listLevels(includeInactive = true, actor?: AuditActor) {
    const filter = { ...demoScope(actor), ...(includeInactive ? {} : { active: true }) };
    const levels = await this.levels.find(filter).sort({ priority: 1, name: 1 }).lean();
    return levels.map((level) => this.levelView(level as AccountLevel & { _id: Types.ObjectId }));
  }

  async createLevel(dto: CreateAccountLevelDto, actor: AuditActor) {
    this.ensureMarginThresholds(dto.limits);
    const levelId = new Types.ObjectId();
    return this.audited(actor, 'account_level.create', 'account_level', levelId.toHexString(), { name: dto.name }, async () => {
      try {
        const level = await this.levels.create({ _id: levelId, ...dto, ...demoScope(actor), limits: this.toLimits(dto.limits) });
        return this.levelView(level.toObject() as AccountLevel & { _id: Types.ObjectId });
      } catch (error) {
        if ((error as { code?: number }).code === 11000) throw new ConflictException('A level with that name already exists');
        throw error;
      }
    });
  }

  async updateLevel(id: string, dto: CreateAccountLevelDto, actor: AuditActor) {
    this.ensureObjectId(id, 'Account level');
    this.ensureMarginThresholds(dto.limits);
    return this.audited(actor, 'account_level.update', 'account_level', id, { name: dto.name }, async () => {
      try {
        const level = await this.levels.findOneAndUpdate({ _id: id, ...demoScope(actor) }, { ...dto, limits: this.toLimits(dto.limits) }, { new: true, runValidators: true }).lean();
        if (!level) throw new NotFoundException('Account level not found');
        return this.levelView(level as AccountLevel & { _id: Types.ObjectId });
      } catch (error) {
        if ((error as { code?: number }).code === 11000) throw new ConflictException('A level with that name already exists');
        throw error;
      }
    });
  }

  async deleteLevel(id: string, actor: AuditActor) {
    this.ensureObjectId(id, 'Account level');
    return this.audited(actor, 'account_level.delete', 'account_level', id, {}, async () => {
      const level = await this.levels.findOne({ _id: id, ...demoScope(actor) });
      if (!level) throw new NotFoundException('Account level not found');
      if (await this.accounts.exists({ levelId: level._id, ...demoScope(actor) })) throw new ConflictException('The level is assigned to an account; deactivate it or reassign those accounts first');
      await level.deleteOne();
      return { status: 'deleted' };
    });
  }

  async createCustomer(dto: CreateCustomerDto, actor: AuditActor) {
    const customerId = new Types.ObjectId();
    return this.audited(actor, 'customer.create', 'customer', customerId.toHexString(), { levelId: dto.levelId }, async () => this.provisionCustomer(dto, customerId, actor));
  }

  private async provisionCustomer(dto: CreateCustomerDto, customerId: Types.ObjectId, actor: AuditActor) {
    const level = await this.levels.findOne({ _id: dto.levelId, active: true, ...demoScope(actor) });
    if (!level) throw new UnprocessableEntityException('The selected level does not exist or is inactive');
    const assignment = await this.validateCustomerAssignment(dto.teamId, dto.ownerId, actor);
    const email = dto.email.trim().toLowerCase();
    let customer: UserDocument | null = null;
    try {
      customer = await this.users.create({
        _id: customerId,
        email,
        passwordHash: await bcrypt.hash(dto.temporaryPassword, 12),
        role: Role.CUSTOMER,
        status: 'PROVISIONING',
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        phone: dto.phone?.trim(),
        crmStatus: 'QUALIFIED',
        teamId: assignment.teamId,
        ownerId: assignment.ownerId,
        ...demoScope(actor),
      });
      const accountNumber = `NC-${randomBytes(5).toString('hex').toUpperCase()}`;
      const account = await this.accounts.create({
        userId: customer._id,
        ...demoScope(actor),
        accountNumber,
        levelId: level._id,
        status: 'ACTIVE',
        currency: dto.currency ?? 'USD',
      });
      customer.status = 'ACTIVE';
      await customer.save();
      return this.customerView(customer, account, level);
    } catch (error) {
      if (customer) {
        await this.accounts.deleteOne({ userId: customer._id, ...demoScope(actor) }).catch(() => undefined);
        await this.users.deleteOne({ _id: customer._id, ...demoScope(actor) }).catch(() => undefined);
      }
      if ((error as { code?: number }).code === 11000) throw new ConflictException('A duplicate user or account number already exists');
      throw error;
    }
  }

  async createCustomerAccount(customerId: string, dto: CreateCustomerAccountDto, actor: AuditActor) {
    this.ensureObjectId(customerId, 'Customer');
    this.ensureObjectId(dto.levelId, 'Account level');
    return this.audited(actor, 'customer.account.create', 'customer', customerId, { levelId: dto.levelId }, async () => {
      const customer = await this.users.findOne({ _id: new Types.ObjectId(customerId), role: Role.CUSTOMER, ...demoScope(actor) }).lean();
      if (!customer) throw new NotFoundException('Customer not found');
      if (customer.status !== 'PROVISIONING' && customer.status !== 'ACTIVE') throw new UnprocessableEntityException('The customer is not active or pending activation');
      if (await this.accounts.exists({ userId: customer._id, ...demoScope(actor) })) throw new ConflictException('The customer already has a trading account');
      const level = await this.levels.findOne({ _id: new Types.ObjectId(dto.levelId), active: true, ...demoScope(actor) });
      if (!level) throw new UnprocessableEntityException('The selected level does not exist or is inactive');
      const assignment = await this.validateCustomerAssignment(dto.teamId, dto.ownerId, actor);
      await this.assertCanCreateAccount(customer, actor, assignment);
      const account = await this.accounts.create({
        userId: customer._id,
        ...demoScope(actor),
        accountNumber: `NC-${randomBytes(5).toString('hex').toUpperCase()}`,
        levelId: level._id,
        status: 'ACTIVE',
        currency: dto.currency ?? 'USD',
        balance: Types.Decimal128.fromString('0'),
        usedMargin: Types.Decimal128.fromString('0'),
        availableMargin: Types.Decimal128.fromString('0'),
        equity: Types.Decimal128.fromString('0'),
        unrealizedPnl: Types.Decimal128.fromString('0'),
      });
      const userUpdate: Record<string, unknown> = { status: 'ACTIVE' };
      // No automatic operator unless teamId + ownerId are explicitly provided.
      if (dto.teamId !== undefined || dto.ownerId !== undefined) {
        userUpdate.teamId = assignment.teamId;
        userUpdate.ownerId = assignment.ownerId;
      }
      try {
        const updated = await this.users.findOneAndUpdate(
          { _id: customer._id, role: Role.CUSTOMER, ...demoScope(actor) },
          { $set: userUpdate },
          { new: true, runValidators: true },
        ).populate('teamId', 'name').populate('ownerId', 'email firstName lastName').lean();
        const populatedAccount = await this.accounts.findOne({ _id: account._id, ...demoScope(actor) }).populate('levelId').lean();
        return this.customerView(updated ?? customer, populatedAccount, level);
      } catch (error) {
        await this.accounts.deleteOne({ _id: account._id, ...demoScope(actor) }).catch(() => undefined);
        throw error;
      }
    });
  }

  private async assertCanCreateAccount(customer: Record<string, any>, actor: AuditActor, assignment: { teamId: Types.ObjectId | null; ownerId: Types.ObjectId | null }) {
    if (actor.role === Role.MANAGER) return;
    if (actor.role !== Role.TEAM_LEADER) throw new ForbiddenException('You do not have permission to create the trading account');
    const customerTeamId = customer.teamId && typeof customer.teamId === 'object' ? String(customer.teamId._id ?? '') : String(customer.teamId ?? '');
    const targetTeamId = assignment.teamId ? assignment.teamId.toHexString() : customerTeamId || null;
    if (!targetTeamId || !Types.ObjectId.isValid(actor.sub)) throw new ForbiddenException('The customer does not belong to an assigned team');
    if (!(await this.teams.exists({ _id: new Types.ObjectId(targetTeamId), leaderId: new Types.ObjectId(actor.sub), active: true, ...demoScope(actor) }))) {
      throw new ForbiddenException('The customer does not belong to an assigned team');
    }
  }

  private async validateCustomerAssignment(teamId?: string, ownerId?: string, actor?: AuditActor) {
    if (!teamId && !ownerId) return { teamId: null, ownerId: null };
    if (!teamId || !ownerId || !Types.ObjectId.isValid(teamId) || !Types.ObjectId.isValid(ownerId)) throw new UnprocessableEntityException('Select an active operator from a team');
    const [team, operator] = await Promise.all([
      this.teams.findOne({ _id: new Types.ObjectId(teamId), active: true, ...demoScope(actor) }).lean(),
      this.users.findOne({ _id: new Types.ObjectId(ownerId), role: Role.OPERATOR, status: 'ACTIVE', ...demoScope(actor) }).select('_id').lean(),
    ]);
    if (!team || !operator || !team.memberIds.some((member) => String(member) === ownerId)) throw new UnprocessableEntityException('The selected operator does not belong to an active team');
    return { teamId: new Types.ObjectId(teamId), ownerId: new Types.ObjectId(ownerId) };
  }

  async listCustomers(query: CustomerListQueryDto, actor: AuditActor) {
    const filter: Record<string, unknown> = { role: Role.CUSTOMER, status: query.status ?? { $ne: 'CLOSED' }, ...demoScope(actor) };
    if (actor.role === Role.TEAM_LEADER) {
      const teams = await this.teams.find({ leaderId: new Types.ObjectId(actor.sub), active: true, ...demoScope(actor) }).select('_id').lean();
      filter.teamId = { $in: teams.map((team) => team._id) };
    } else if (actor.role === Role.OPERATOR) filter.ownerId = new Types.ObjectId(actor.sub);
    if (query.q?.trim()) {
      const escaped = query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [{ email: regex }, { firstName: regex }, { lastName: regex }];
    }
    const skip = (query.page - 1) * query.pageSize;
    const [customers, total] = await Promise.all([
      this.users.find(filter as never).populate('teamId', 'name').populate('ownerId', 'email firstName lastName').sort({ createdAt: -1 }).skip(skip).limit(query.pageSize).lean(),
      this.users.countDocuments(filter as never),
    ]);
    const ids = customers.map((customer) => customer._id);
    const accounts = await this.accounts.find({ userId: { $in: ids }, ...demoScope(actor) }).populate('levelId').lean();
    const byUser = new Map(accounts.map((account) => [String(account.userId), account]));
    return {
      items: customers.map((customer) => this.customerView(customer, byUser.get(String(customer._id)))),
      page: query.page,
      pageSize: query.pageSize,
      total,
      pages: Math.ceil(total / query.pageSize),
    };
  }

  async getCustomer(id: string, actor: AuditActor) {
    this.ensureObjectId(id, 'Customer');
    const customer = await this.users.findOne({ _id: new Types.ObjectId(id), role: Role.CUSTOMER, ...demoScope(actor) }).populate('teamId', 'name').populate('ownerId', 'email firstName lastName').lean();
    if (!customer) throw new NotFoundException('Customer not found');
    await this.assertCustomerAccess(customer, actor);
    const account = await this.accounts.findOne({ userId: customer._id, ...demoScope(actor) }).populate('levelId').lean();
    return this.customerView(customer, account);
  }

  private profileUpdate(dto: UpdateOwnProfileDto | UpdateCustomerProfileDto, allowEmail: boolean) {
    const update: Record<string, unknown> = {};
    if (dto.firstName !== undefined) update.firstName = dto.firstName.trim();
    if (dto.lastName !== undefined) update.lastName = dto.lastName.trim();
    if (allowEmail && 'email' in dto && dto.email !== undefined) update.email = dto.email.trim().toLowerCase();
    if (dto.phone !== undefined) update.phone = dto.phone.trim() || null;
    if (!Object.keys(update).length) throw new BadRequestException('There are no changes to save');
    return update;
  }

  async updateCustomerProfile(id: string, dto: UpdateCustomerProfileDto, actor: AuditActor) {
    this.ensureObjectId(id, 'Customer');
    return this.audited(actor, 'customer.profile.update', 'customer', id, {}, async () => {
      const update = this.profileUpdate(dto, true);
      let customer: Record<string, any> | null = null;
      try {
        customer = await this.users.findOneAndUpdate(
          { _id: new Types.ObjectId(id), role: Role.CUSTOMER, status: { $ne: 'CLOSED' }, ...demoScope(actor) },
          { $set: update },
          { new: true, runValidators: true },
        ).lean();
      } catch (error) {
        if ((error as { code?: number }).code === 11000) throw new ConflictException('A user with that email already exists');
        throw error;
      }
      if (!customer) throw new NotFoundException('Customer not found');
      const account = await this.accounts.findOne({ userId: customer._id, ...demoScope(actor) }).populate('levelId').lean();
      return this.customerView(customer, account);
    });
  }

  async getOwnProfile(userId: string, actor?: AuditActor) {
    this.ensureObjectId(userId, 'Customer');
    const customer = await this.users.findOne({ _id: new Types.ObjectId(userId), role: Role.CUSTOMER, status: { $in: ['ACTIVE', 'PROVISIONING'] }, ...demoScope(actor) })
      .populate('teamId', 'name')
      .populate('ownerId', 'email firstName lastName')
      .lean();
    if (!customer) throw new NotFoundException('Customer profile not found');
    const account = await this.accounts.findOne({ userId: customer._id, ...demoScope(actor) }).populate('levelId').lean();
    return this.customerView(customer, account);
  }

  async updateOwnProfile(userId: string, dto: UpdateOwnProfileDto, actor: AuditActor) {
    this.ensureObjectId(userId, 'Customer');
    return this.audited(actor, 'customer.profile.update', 'customer', userId, { selfService: true }, async () => {
      const update = this.profileUpdate(dto, false);
      const customer = await this.users.findOneAndUpdate(
        { _id: new Types.ObjectId(userId), role: Role.CUSTOMER, status: { $in: ['ACTIVE', 'PROVISIONING'] }, ...demoScope(actor) },
        { $set: update },
        { new: true, runValidators: true },
      )
        .populate('teamId', 'name')
        .populate('ownerId', 'email firstName lastName')
        .lean();
      if (!customer) throw new NotFoundException('Customer profile not found');
      const account = await this.accounts.findOne({ userId: customer._id, ...demoScope(actor) }).populate('levelId').lean();
      return this.customerView(customer, account);
    });
  }

  async changeOwnPassword(userId: string, dto: ChangeOwnPasswordDto, actor: AuditActor) {
    this.ensureObjectId(userId, 'Customer');
    if (actor.demo) throw new ForbiddenException('Password changes are disabled in demo mode');
    if (actor.imp) throw new ForbiddenException('Password changes are unavailable while an administrator is viewing the account');
    return this.audited(actor, 'customer.password.update', 'customer', userId, { selfService: true }, async () => {
      if (dto.newPassword !== dto.confirmPassword) throw new BadRequestException('New passwords do not match');
      const user = await this.users.findOne({
        _id: new Types.ObjectId(userId),
        role: Role.CUSTOMER,
        status: { $in: ['ACTIVE', 'PROVISIONING'] },
      }).select('+passwordHash');
      if (!user) throw new NotFoundException('Customer profile not found');
      if (!(await bcrypt.compare(dto.currentPassword, user.passwordHash))) throw new BadRequestException('Current password is incorrect');
      user.passwordHash = await bcrypt.hash(dto.newPassword, 12);
      user.tokenVersion = (user.tokenVersion ?? 0) + 1;
      await user.save();
      const accessToken = await this.auth.accessTokenForUser({ id: user.id, role: user.role, tokenVersion: user.tokenVersion });
      return { status: 'ok', accessToken };
    });
  }

  async changeCustomerPassword(id: string, dto: ChangeCustomerPasswordDto, actor: AuditActor) {
    this.ensureObjectId(id, 'Customer');
    if (actor.demo) throw new ForbiddenException('Password changes are disabled in demo mode');
    return this.audited(actor, 'customer.password.update', 'customer', id, {}, async () => {
      if (dto.password !== dto.confirmPassword) throw new BadRequestException('Passwords do not match');
      const passwordHash = await bcrypt.hash(dto.password, 12);
      const customer = await this.users.findOneAndUpdate(
        { _id: new Types.ObjectId(id), role: Role.CUSTOMER, status: { $ne: 'CLOSED' }, ...demoScope(actor) },
        { $set: { passwordHash }, $inc: { tokenVersion: 1 } },
        { new: false },
      ).select('_id').lean();
      if (!customer) throw new NotFoundException('Customer not found');
      return { status: 'ok' };
    });
  }

  private async assertCustomerAccess(customer: Record<string, any>, actor: AuditActor) {
    if (actor.role === Role.MANAGER) return;
    const ownerId = customer.ownerId && typeof customer.ownerId === 'object' ? String(customer.ownerId._id ?? '') : String(customer.ownerId ?? '');
    const teamId = customer.teamId && typeof customer.teamId === 'object' ? customer.teamId._id : customer.teamId;
    if (actor.role === Role.OPERATOR && ownerId === actor.sub) return;
    if (actor.role === Role.TEAM_LEADER && teamId && await this.teams.exists({ _id: teamId, leaderId: new Types.ObjectId(actor.sub), active: true, ...demoScope(actor) })) return;
    throw new NotFoundException('Customer not found');
  }

  async updateCustomerStatus(id: string, status: 'ACTIVE' | 'SUSPENDED' | 'CLOSED', actor: AuditActor) {
    this.ensureObjectId(id, 'Customer');
    return this.audited(actor, 'customer.status.update', 'customer', id, { status }, async () => {
      const current = await this.users.findOne({ _id: id, role: Role.CUSTOMER, status: { $ne: 'PROVISIONING' }, ...demoScope(actor) }).lean();
      if (!current) throw new NotFoundException('Customer not found');
      const accountStatus = status === 'CLOSED' ? 'CLOSED' : status;
      const previousAccount = await this.accounts.findOne({ userId: current._id, ...demoScope(actor) }).lean();
      if (!previousAccount) throw new NotFoundException('Customer account not found');
      const account = await this.accounts.findOneAndUpdate({ userId: current._id, ...demoScope(actor) }, { $set: { status: accountStatus } }, { new: true }).populate('levelId').lean();
      try {
        const customer = await this.users.findOneAndUpdate({ _id: current._id, role: Role.CUSTOMER, status: { $ne: 'PROVISIONING' }, ...demoScope(actor) }, { $set: { status } }, { new: true }).lean();
        if (!customer) throw new NotFoundException('Customer not found');
        return this.customerView(customer, account);
      } catch (error) {
        await this.accounts.updateOne({ _id: previousAccount._id, ...demoScope(actor) }, { $set: { status: previousAccount.status } }).catch(() => undefined);
        throw error;
      }
    });
  }

  async assignLevel(customerId: string, levelId: string, actor: AuditActor) {
    this.ensureObjectId(customerId, 'Customer');
    this.ensureObjectId(levelId, 'Account level');
    return this.audited(actor, 'customer.account_level.assign', 'customer', customerId, { levelId }, async () => {
    const [customer, level] = await Promise.all([
      this.users.findOne({ _id: customerId, role: Role.CUSTOMER, status: { $ne: 'PROVISIONING' }, ...demoScope(actor) }),
      this.levels.findOne({ _id: levelId, active: true, ...demoScope(actor) }),
    ]);
    if (!customer) throw new NotFoundException('Customer not found');
    if (!level) throw new UnprocessableEntityException('The selected level does not exist or is inactive');
    const account = await this.accounts.findOneAndUpdate({ userId: customer._id, ...demoScope(actor) }, { $set: { levelId: level._id } }, { new: true }).lean();
    if (!account) throw new NotFoundException('Customer account not found');
    return this.customerView(customer, account, level);
    });
  }

  async updateIndividualLimits(customerId: string, limits: AccountLimitsDto, actor: AuditActor) {
    this.ensureObjectId(customerId, 'Customer');
    const customerObjectId = new Types.ObjectId(customerId);
    const currentAccount = await this.accounts.findOne({ userId: customerObjectId, ...demoScope(actor) }).select('levelId individualLimits').lean();
    if (!currentAccount) throw new NotFoundException('Customer account not found');
    const inheritedLevel = currentAccount?.levelId ? await this.levels.findOne({ _id: currentAccount.levelId, ...demoScope(actor) }).lean() : null;
    const effectiveLimits = {
      ...((inheritedLevel?.limits ?? {}) as Record<string, unknown>),
      ...((currentAccount?.individualLimits ?? {}) as Record<string, unknown>),
      ...limits,
    };
    this.ensureMarginThresholds(limits, effectiveLimits);
    return this.audited(actor, 'customer.account_limits.update', 'customer', customerId, { limits }, async () => {
    const limitPatch = Object.fromEntries(Object.entries(this.toLimits(limits) ?? {}).filter(([, value]) => value !== undefined));
    const mergedLimits = { ...((currentAccount?.individualLimits ?? {}) as Record<string, unknown>), ...limitPatch };
    const account = await this.accounts.findOneAndUpdate({ _id: currentAccount._id, ...demoScope(actor) }, { $set: { individualLimits: mergedLimits } }, { new: true }).populate('levelId').lean();
    if (!account) throw new NotFoundException('Customer account not found');
    const customer = await this.users.findOne({ _id: customerId, role: Role.CUSTOMER, ...demoScope(actor) }).lean();
    if (!customer) throw new NotFoundException('Customer not found');
    return this.customerView(customer, account);
    });
  }

  async getOwnAccount(userId: string, actor?: AuditActor) {
    const customer = await this.users.findOne({ _id: userId, role: Role.CUSTOMER, status: { $in: ['ACTIVE', 'PROVISIONING'] }, ...demoScope(actor) }).lean();
    if (!customer) throw new NotFoundException('Customer profile not found');
    // Account status controls trading access, not whether the customer can view
    // their profile, balance, limits, and account history.
    const account = await this.accounts.findOne({ userId: customer._id, ...demoScope(actor) }).populate('levelId').lean();
    if (!account) throw new NotFoundException(PENDING_ACCOUNT_MESSAGE);
    const view = this.customerView(customer, account);
    // The portal shows the current level and the next level's benefits.
    const currentPriority = view.account?.level?.priority;
    const nextLevel = await this.levels.findOne({
      ...demoScope(actor), active: true,
      ...(currentPriority == null ? {} : { priority: { $gt: currentPriority } }),
    }).sort({ priority: 1, name: 1 }).lean();
    return {
      ...view,
      nextLevel: nextLevel ? this.levelView(nextLevel as AccountLevel & { _id: Types.ObjectId }) : null,
    };
  }

  private toLimits(input?: AccountLimitsDto): AccountLimits | undefined {
    if (!input) return undefined;
    const value: Record<string, unknown> = { ...input };
    for (const key of ['maxPositionVolume', 'maxDailyLoss', 'maxTotalLoss']) {
      const decimal = value[key];
      if (typeof decimal === 'string') value[key] = Types.Decimal128.fromString(decimal);
    }
    return value as AccountLimits;
  }

  private ensureMarginThresholds(input?: AccountLimitsDto, inherited?: Record<string, unknown>) {
    // Unrelated account-limit updates must not be blocked by inherited legacy
    // thresholds. Validate ordering when the caller explicitly configures at
    // least one of the three risk thresholds.
    const configuresThreshold = input?.marginWarningPercent !== undefined
      || input?.marginCallPercent !== undefined
      || input?.criticalMarginPercent !== undefined;
    if (!configuresThreshold) return;

    const warning = Number(input?.marginWarningPercent ?? inherited?.marginWarningPercent ?? 150);
    const call = Number(input?.marginCallPercent ?? inherited?.marginCallPercent ?? 100);
    const critical = Number(input?.criticalMarginPercent ?? inherited?.criticalMarginPercent ?? 50);
    if (!(warning > call && call > critical && critical >= 0)) throw new UnprocessableEntityException('Thresholds must satisfy: warning > call > critical');
  }

  private levelView(level: AccountLevel & { _id: Types.ObjectId; createdAt?: Date; updatedAt?: Date }) {
    return {
      id: String(level._id),
      name: level.name,
      description: level.description,
      priority: level.priority,
      badgeColor: level.badgeColor,
      benefits: level.benefits ?? [],
      limits: this.limitsView(level.limits as Record<string, unknown> | undefined),
      active: level.active,
      createdAt: level.createdAt,
      updatedAt: level.updatedAt,
    };
  }

  private customerView(customer: Record<string, any>, account?: Record<string, any> | null, fallbackLevel?: AccountLevelDocument | null) {
    const populated = account?.levelId && typeof account.levelId === 'object' ? account.levelId as AccountLevel & { _id: Types.ObjectId } : fallbackLevel?.toObject() as AccountLevel & { _id: Types.ObjectId } | undefined;
    const level = populated ? this.levelView(populated) : null;
    return {
      id: String(customer._id),
      email: customer.email,
      firstName: customer.firstName,
      lastName: customer.lastName,
      phone: customer.phone,
      status: customer.status,
      crmStatus: customer.crmStatus ?? 'QUALIFIED',
      leadSource: customer.leadSource ?? null,
      team: customer.teamId ? { id: String(customer.teamId._id ?? customer.teamId), name: customer.teamId.name ?? null } : null,
      owner: customer.ownerId && typeof customer.ownerId === 'object' && 'email' in customer.ownerId ? { id: String(customer.ownerId._id), email: customer.ownerId.email, firstName: customer.ownerId.firstName, lastName: customer.ownerId.lastName } : null,
      createdAt: customer.createdAt,
      lastLoginAt: customer.lastLoginAt,
      account: account ? {
        id: String(account._id),
        accountNumber: account.accountNumber,
        balance: account.balance?.toString?.() ?? '0',
        status: account.status,
        currency: account.currency,
        usedMargin: account.usedMargin?.toString?.() ?? '0',
        availableMargin: account.availableMargin?.toString?.() ?? '0',
        equity: account.equity?.toString?.() ?? '0',
        unrealizedPnl: account.unrealizedPnl?.toString?.() ?? '0',
        marginLevelPercent: account.marginLevelPercent?.toString?.() ?? null,
        level,
        individualLimits: this.limitsView(account.individualLimits as Record<string, unknown> | undefined),
      } : null,
    };
  }

  private limitsView(limits?: Record<string, unknown>) {
    if (!limits) return null;
    return Object.fromEntries(Object.entries(limits).map(([key, value]) => [key, value instanceof Types.Decimal128 ? value.toString() : value]));
  }

  private ensureObjectId(id: string, label: string) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException(`${label} not found`);
  }

  private async audited<T>(actor: AuditActor, action: string, resourceType: string, resourceId: string, details: Record<string, unknown>, operation: () => Promise<T>): Promise<T> {
    const correlationId = await this.audit.append({ actor, action, resourceType, resourceId, stage: 'REQUESTED', details });
    let result: T;
    try {
      result = await operation();
    } catch (error) {
      await this.audit.append({ actor, action, resourceType, resourceId, stage: 'FAILED', correlationId, details: { outcome: 'failed' } });
      throw error;
    }
    await this.audit.append({ actor, action, resourceType, resourceId, stage: 'SUCCEEDED', correlationId, details: { outcome: 'succeeded' } });
    return result;
  }
}
