import { BadRequestException, ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Account, AccountDocument } from '../account-management/account.schema';
import { AuditActor, AuditService } from '../audit/audit.service';
import { LedgerService } from '../ledger/ledger.service';
import { TokenClaims } from '../auth/jwt-auth.guard';
import { Role } from '../auth/roles';
import { User } from '../auth/user.schema';
import { Team } from '../leads/team.schema';
import { DepositWithdrawalRequest, DepositWithdrawalRequestDocument } from './deposit-withdrawal.schema';
import { CreateDepositWithdrawalRequestDto, ApproveDepositWithdrawalRequestDto, RejectDepositWithdrawalRequestDto, DepositWithdrawalQueryDto } from './deposit-withdrawal.dto';
import { demoScope, demoSessionIdOf } from '../demo-environments/demo-scope';

const SCALE = 100_000_000n;

@Injectable()
export class DepositWithdrawalService {
  constructor(
    @InjectModel(DepositWithdrawalRequest.name) private readonly requests: Model<DepositWithdrawalRequest>,
    @InjectModel(Account.name) private readonly accounts: Model<Account>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Team.name) private readonly teams: Model<Team>,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  async createRequest(customerId: string, dto: CreateDepositWithdrawalRequestDto, actor: TokenClaims) {
    const amount = this.parseAmount(dto.amount);
    if (amount <= 0n) throw new BadRequestException('The amount must be greater than zero');

    const account = await this.accounts.findOne({ userId: new Types.ObjectId(customerId), ...demoScope(actor) }).lean();
    if (!account) throw new NotFoundException('No account associated with this customer was found');
    if (account.status !== 'ACTIVE') throw new ConflictException('Movements can only be requested in active accounts');

    if (dto.type === 'WITHDRAWAL') {
      const balance = this.parseAmount(account.balance.toString());
      if (amount > balance) throw new UnprocessableEntityException('Insufficient balance for this withdrawal');
    }

    const now = new Date();
    const request = await this.requests.create({
      accountId: account._id,
      customerId: new Types.ObjectId(customerId),
      demoSessionId: demoSessionIdOf(actor),
      type: dto.type,
      method: dto.method,
      amount: Types.Decimal128.fromString(this.formatAmount(amount)),
      status: 'PENDING',
      reason: dto.reason?.trim(),
      reference: dto.reference?.trim(),
    });

    await this.audit.append({ actor, action: 'deposit_withdrawal.request', resourceType: 'deposit_withdrawal_request', resourceId: request._id.toHexString(), stage: 'REQUESTED', details: { type: dto.type, method: dto.method, amount: this.formatAmount(amount), accountId: String(account._id) } });

    return this.view(request as Record<string, any>, {
      accountNumber: account.accountNumber ?? '',
      currency: account.currency ?? 'USD',
      customerEmail: '',
      customerName: '',
    });
  }

  async listRequests(query: DepositWithdrawalQueryDto, actor: TokenClaims) {
    const page = query.page ?? 1; const pageSize = query.pageSize ?? 25;
    const filter: Record<string, unknown> = { ...demoScope(actor) };
    if (query.status) filter.status = query.status;

    if (actor.role === Role.CUSTOMER) filter.customerId = new Types.ObjectId(actor.sub);
    else if (actor.role === Role.OPERATOR) {
      const customerIds = (await this.users.find({ role: Role.CUSTOMER, ownerId: new Types.ObjectId(actor.sub), ...demoScope(actor) }).select('_id').lean()).map((u) => u._id);
      filter.customerId = { $in: customerIds };
    } else if (actor.role === Role.TEAM_LEADER) {
      const teams = await this.teams.find({ leaderId: new Types.ObjectId(actor.sub), active: true, ...demoScope(actor) }).select('_id').lean();
      const customerIds = (await this.users.find({ role: Role.CUSTOMER, teamId: { $in: teams.map((t) => t._id) }, ...demoScope(actor) }).select('_id').lean()).map((u) => u._id);
      filter.customerId = { $in: customerIds };
    } else if (actor.role === Role.MANAGER) {
      // manager sees all
    } else {
      throw new NotFoundException('No requests found');
    }

    const [items, total] = await Promise.all([
      this.requests.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
      this.requests.countDocuments(filter),
    ]);

    const accountIds = [...new Set(items.map((i) => String(i.accountId)))];
    const customerIds = [...new Set(items.map((i) => String(i.customerId)))];
    const [accounts, customers] = await Promise.all([
      accountIds.length ? this.accounts.find({ _id: { $in: accountIds.map((id) => new Types.ObjectId(id)) } }).select('_id accountNumber currency').lean() : [],
      customerIds.length ? this.users.find({ _id: { $in: customerIds.map((id) => new Types.ObjectId(id)) } }).select('_id email firstName lastName').lean() : [],
    ]);

    const accountById = new Map(accounts.map((a) => [String(a._id), { accountNumber: a.accountNumber, currency: a.currency }]));
    const customerById = new Map(customers.map((c) => [String(c._id), { email: c.email, name: `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim() }]));

    return {
      items: items.map((item) => {
        const acc = accountById.get(String(item.accountId));
        const cust = customerById.get(String(item.customerId));
        return this.view(item as Record<string, any>, {
          accountNumber: acc?.accountNumber ?? String(item.accountId),
          currency: acc?.currency ?? 'USD',
          customerEmail: cust?.email ?? '',
          customerName: cust?.name ?? '',
        });
      }),
      page, pageSize, total, pages: Math.ceil(total / pageSize),
    };
  }

  async approveRequest(id: string, dto: ApproveDepositWithdrawalRequestDto, actor: TokenClaims) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Request not found');
    const request = await this.requests.findById(id).lean();
    if (!request) throw new NotFoundException('Request not found');
    if (request.status !== 'PENDING') throw new ConflictException('Only pending requests can be approved');

    if (actor.role !== Role.MANAGER) {
      const customer = await this.users.findOne({ _id: request.customerId, role: Role.CUSTOMER, ...demoScope(actor) }).select('teamId ownerId').lean();
      if (!customer) throw new NotFoundException('Request not found');
      if (actor.role === Role.OPERATOR && String(customer.ownerId ?? '') !== actor.sub) throw new NotFoundException('Request not found');
      if (actor.role === Role.TEAM_LEADER && (!customer.teamId || !await this.teams.exists({ _id: customer.teamId, leaderId: new Types.ObjectId(actor.sub), active: true, ...demoScope(actor) }))) throw new NotFoundException('Request not found');
    }

    const account = await this.accounts.findOne({ _id: request.accountId, ...demoScope(actor) }).lean();
    if (!account) throw new NotFoundException('Account not found');
    if (account.status !== 'ACTIVE') throw new ConflictException('Movements can only be applied to active accounts');

    const amount = this.parseAmount(request.amount.toString());
    const now = new Date();

    const entry = await this.ledger.createMovement(
      String(account._id),
      request.type as 'DEPOSIT' | 'WITHDRAWAL',
      { amount: this.formatAmount(amount), reason: (dto.reason?.trim() ?? `Approved ${request.type.toLowerCase()} of ${this.formatAmount(amount)} ${account.currency}`) },
      `dw-approve-${id}-${now.getTime()}`,
      actor,
    );
    const entryId = (entry as { id: string }).id;

    const updated = await this.requests.findByIdAndUpdate(id, {
      $set: { status: 'APPROVED', processedBy: new Types.ObjectId(actor.sub), processedAt: now, ledgerEntryId: entryId },
    }, { new: true }).lean();

    await this.audit.append({ actor, action: 'deposit_withdrawal.approve', resourceType: 'deposit_withdrawal_request', resourceId: id, stage: 'SUCCEEDED', details: { type: request.type, method: request.method, amount: request.amount.toString(), ledgerEntryId: entryId } });

    return this.view(updated as Record<string, any>, {
      accountNumber: account.accountNumber ?? String(account._id),
      currency: account.currency ?? 'USD',
      customerEmail: '',
      customerName: '',
    });
  }

  async rejectRequest(id: string, dto: RejectDepositWithdrawalRequestDto, actor: TokenClaims) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Request not found');
    const request = await this.requests.findById(id).lean();
    if (!request) throw new NotFoundException('Request not found');
    if (request.status !== 'PENDING') throw new ConflictException('Only pending requests can be rejected');

    if (actor.role !== Role.MANAGER) {
      const customer = await this.users.findOne({ _id: request.customerId, role: Role.CUSTOMER, ...demoScope(actor) }).select('teamId ownerId').lean();
      if (!customer) throw new NotFoundException('Request not found');
      if (actor.role === Role.OPERATOR && String(customer.ownerId ?? '') !== actor.sub) throw new NotFoundException('Request not found');
      if (actor.role === Role.TEAM_LEADER && (!customer.teamId || !await this.teams.exists({ _id: customer.teamId, leaderId: new Types.ObjectId(actor.sub), active: true, ...demoScope(actor) }))) throw new NotFoundException('Request not found');
    }

    const now = new Date();
    const updated = await this.requests.findByIdAndUpdate(id, {
      $set: { status: 'REJECTED', processedBy: new Types.ObjectId(actor.sub), processedAt: now, rejectionReason: dto.rejectionReason.trim() },
    }, { new: true }).lean();

    await this.audit.append({ actor, action: 'deposit_withdrawal.reject', resourceType: 'deposit_withdrawal_request', resourceId: id, stage: 'SUCCEEDED', details: { type: request.type, method: request.method, amount: request.amount.toString(), rejectionReason: dto.rejectionReason } });

    return this.view(updated as Record<string, any>, {
      accountNumber: String(request.accountId),
      currency: 'USD',
      customerEmail: '',
      customerName: '',
    });
  }

  private parseAmount(value: string) {
    if (!/^(?:0|[1-9]\d{0,17})(?:\.\d{1,8})?$/.test(value)) throw new BadRequestException('Invalid decimal amount (maximum 8 decimal places)');
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole) * SCALE + BigInt(fraction.padEnd(8, '0'));
  }
  private formatAmount(value: bigint) {
    const whole = value / SCALE; const fraction = (value % SCALE).toString().padStart(8, '0').replace(/0+$/, '');
    return fraction ? `${whole}.${fraction}` : whole.toString();
  }

  private view(item: Record<string, any>, extra: { accountNumber: string; currency: string; customerEmail: string; customerName: string }) {
    return {
      id: String(item._id),
      accountId: String(item.accountId),
      accountNumber: extra.accountNumber,
      customerId: String(item.customerId),
      customerEmail: extra.customerEmail,
      customerName: extra.customerName,
      type: item.type,
      method: item.method,
      amount: item.amount?.toString ? item.amount.toString() : String(item.amount),
      currency: extra.currency,
      status: item.status,
      reason: item.reason ?? null,
      reference: item.reference ?? null,
      processedBy: item.processedBy ? String(item.processedBy) : null,
      processedAt: item.processedAt ?? null,
      rejectionReason: item.rejectionReason ?? null,
      ledgerEntryId: item.ledgerEntryId ? String(item.ledgerEntryId) : null,
      createdAt: item.createdAt,
    };
  }
}
