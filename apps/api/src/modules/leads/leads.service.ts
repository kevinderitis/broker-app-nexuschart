import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcryptjs';
import { Model, Types } from 'mongoose';
import { randomBytes } from 'node:crypto';
import { AuditActor, AuditService } from '../audit/audit.service';
import { Role } from '../auth/roles';
import { User } from '../auth/user.schema';
import { Account } from '../account-management/account.schema';
import { AccountLevel } from '../account-management/account-level.schema';
import { CreateLeadDto, CreateStaffDto, CreateTeamDto, LeadQueryDto, UpdateLeadDto, UpdateTeamDto } from './leads.dto';
import { Team } from './team.schema';

@Injectable()
export class LeadsService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Team.name) private readonly teams: Model<Team>,
    @InjectModel(Account.name) private readonly accounts: Model<Account>,
    @InjectModel(AccountLevel.name) private readonly levels: Model<AccountLevel>,
    private readonly audit: AuditService,
  ) {}

  async listStaff() {
    const staff = await this.users.find({ role: { $in: [Role.TEAM_LEADER, Role.OPERATOR] }, status: 'ACTIVE' } as never).select('_id email firstName lastName role status').sort({ role: 1, lastName: 1, firstName: 1 }).lean() as Array<Record<string, any>>;
    return staff.map((user) => ({ id: String(user._id), email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role, status: user.status }));
  }

  async createStaff(dto: CreateStaffDto, actor: AuditActor) {
    const id = new Types.ObjectId();
    return this.audited(actor, 'staff.create', 'user', id.toHexString(), { role: dto.role }, async () => {
      try {
        const user = await this.users.create({ _id: id, email: dto.email.trim().toLowerCase(), passwordHash: await bcrypt.hash(dto.temporaryPassword, 12), firstName: dto.firstName.trim(), lastName: dto.lastName.trim(), role: dto.role as Role, status: 'ACTIVE' });
        return { id: String(user._id), email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role, status: user.status };
      } catch (error) {
        if ((error as { code?: number }).code === 11000) throw new ConflictException('Ya existe un usuario con ese correo');
        throw error;
      }
    });
  }

  async listTeams(actor: AuditActor) {
    const filter = actor.role === Role.MANAGER ? {} : actor.role === Role.TEAM_LEADER
      ? { leaderId: new Types.ObjectId(actor.sub), active: true }
      : { memberIds: new Types.ObjectId(actor.sub), active: true };
    const teams = await this.teams.find(filter).populate('leaderId', 'email firstName lastName role').populate('memberIds', 'email firstName lastName role').sort({ name: 1 }).lean();
    return teams.map((team) => this.teamView(team as Record<string, any>));
  }

  async createTeam(dto: CreateTeamDto, actor: AuditActor) {
    const id = new Types.ObjectId();
    return this.audited(actor, 'team.create', 'team', id.toHexString(), { name: dto.name.trim() }, async () => {
      const { leaderId, memberIds } = await this.validateTeamStaff(dto.leaderId, dto.memberIds ?? []);
      try {
        const team = await this.teams.create({ _id: id, name: dto.name.trim(), description: dto.description?.trim(), leaderId, memberIds, active: dto.active ?? true });
        const populated = await this.teams.findById(team._id).populate('leaderId', 'email firstName lastName role').populate('memberIds', 'email firstName lastName role').lean();
        return this.teamView(populated as Record<string, any>);
      } catch (error) {
        if ((error as { code?: number }).code === 11000) throw new ConflictException('Ya existe un equipo con ese nombre');
        throw error;
      }
    });
  }

  async updateTeam(id: string, dto: UpdateTeamDto, actor: AuditActor) {
    this.ensureId(id, 'Equipo');
    return this.audited(actor, 'team.update', 'team', id, { fields: Object.keys(dto) }, async () => {
      const current = await this.teams.findById(id).lean();
      if (!current) throw new NotFoundException('Equipo no encontrado');
      const nextLeaderId = dto.leaderId ?? String(current.leaderId);
      const nextMemberIds = dto.memberIds ?? current.memberIds.map(String);
      const staff = await this.validateTeamStaff(nextLeaderId, nextMemberIds);
      const update: Record<string, unknown> = { leaderId: staff.leaderId, memberIds: staff.memberIds };
      if (dto.name !== undefined) update.name = dto.name.trim();
      if (dto.description !== undefined) update.description = dto.description.trim();
      if (dto.active !== undefined) update.active = dto.active;
      try {
        const team = await this.teams.findByIdAndUpdate(id, { $set: update }, { new: true, runValidators: true }).populate('leaderId', 'email firstName lastName role').populate('memberIds', 'email firstName lastName role').lean();
        if (!team) throw new NotFoundException('Equipo no encontrado');
        return this.teamView(team as Record<string, any>);
      } catch (error) {
        if ((error as { code?: number }).code === 11000) throw new ConflictException('Ya existe un equipo con ese nombre');
        throw error;
      }
    });
  }

  async listLeads(query: LeadQueryDto, actor: AuditActor) {
    const filter: Record<string, unknown> = { role: Role.CUSTOMER, status: { $ne: 'CLOSED' } };
    if (query.status) filter.crmStatus = query.status;
    if (query.q?.trim()) {
      const escaped = query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [{ email: regex }, { firstName: regex }, { lastName: regex }];
    }
    if (actor.role === Role.TEAM_LEADER) {
      const assignedTeams = await this.teams.find({ leaderId: new Types.ObjectId(actor.sub), active: true }).select('_id').lean();
      filter.teamId = { $in: assignedTeams.map((team) => team._id) };
    } else if (actor.role === Role.OPERATOR) {
      filter.ownerId = new Types.ObjectId(actor.sub);
    } else if (query.teamId) filter.teamId = new Types.ObjectId(query.teamId);
    if (actor.role === Role.MANAGER && query.unassigned === 'true') filter.ownerId = null;
    const skip = (query.page - 1) * query.pageSize;
    const [items, total] = await Promise.all([
      this.users.find(filter as never).populate('teamId', 'name').populate('ownerId', 'email firstName lastName role').sort({ updatedAt: -1 }).skip(skip).limit(query.pageSize).lean(),
      this.users.countDocuments(filter as never),
    ]);
    return { items: items.map((lead) => this.leadView(lead as Record<string, any>)), page: query.page, pageSize: query.pageSize, total, pages: Math.ceil(total / query.pageSize) };
  }

  async createLead(dto: CreateLeadDto, actor: AuditActor) {
    const id = new Types.ObjectId();
    return this.audited(actor, 'customer.crm.create', 'customer', id.toHexString(), { source: dto.source.trim() }, async () => {
      const assignment = await this.validateAssignment(dto.teamId, dto.ownerId);
      const email = dto.email.trim().toLowerCase();
      if (await this.users.exists({ email })) throw new ConflictException('Ya existe un cliente con ese correo');
      const lead = await this.users.create({
        _id: id,
        email,
        passwordHash: await bcrypt.hash(randomBytes(32).toString('hex'), 12),
        role: Role.CUSTOMER,
        status: 'PROVISIONING',
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        phone: dto.phone?.trim(),
        leadSource: dto.source.trim(),
        crmDescription: dto.description?.trim(),
        crmStatus: 'NEW',
        ...assignment,
      });
      const populated = await this.users.findById(lead._id).populate('teamId', 'name').populate('ownerId', 'email firstName lastName role').lean();
      return this.leadView(populated as Record<string, any>);
    });
  }

  async updateLead(id: string, dto: UpdateLeadDto, actor: AuditActor) {
    this.ensureId(id, 'Cliente');
    return this.audited(actor, 'customer.crm.update', 'customer', id, { fields: Object.keys(dto) }, async () => {
      const current = await this.users.findOne({ _id: new Types.ObjectId(id), role: Role.CUSTOMER }).lean();
      if (!current) throw new NotFoundException('Cliente no encontrado');
      if (actor.role === Role.TEAM_LEADER) {
        if (!current.teamId || !await this.teams.exists({ _id: current.teamId, leaderId: new Types.ObjectId(actor.sub), active: true })) throw new ForbiddenException('El cliente no pertenece a un equipo asignado');
        if (dto.teamId !== undefined || dto.ownerId !== undefined) {
          if (dto.teamId !== undefined && dto.teamId !== String(current.teamId)) throw new ForbiddenException('Un líder solo puede asignar clientes dentro de su equipo');
          if (dto.ownerId && !await this.teams.exists({ _id: current.teamId, leaderId: new Types.ObjectId(actor.sub), active: true, memberIds: new Types.ObjectId(dto.ownerId) })) throw new ForbiddenException('El operador debe pertenecer a tu equipo');
        }
      } else if (actor.role === Role.OPERATOR) {
        if (!current.ownerId || String(current.ownerId) !== actor.sub) throw new ForbiddenException('El cliente no está asignado a este operador');
        if (dto.teamId !== undefined || dto.ownerId !== undefined) throw new ForbiddenException('Solo un administrador puede reasignar clientes');
      }
      const hasAssignmentUpdate = Object.prototype.hasOwnProperty.call(dto, 'teamId') || Object.prototype.hasOwnProperty.call(dto, 'ownerId');
      const assignment = (actor.role === Role.MANAGER || actor.role === Role.TEAM_LEADER) && hasAssignmentUpdate
        ? await this.validateAssignment(dto.teamId === null ? undefined : dto.teamId ?? String(current.teamId ?? ''), dto.ownerId === null ? undefined : dto.ownerId ?? String(current.ownerId ?? ''))
        : {};
      const update: Record<string, unknown> = { ...assignment };
      if (dto.status !== undefined) update.crmStatus = dto.status;
      if (dto.description !== undefined) update.crmDescription = dto.description.trim();
      // Si se asigna operador, dejar customer activo + cuenta operativa activa; nivel de cuenta asignado automáticamente.
      if (hasAssignmentUpdate && 'ownerId' in assignment && assignment.ownerId) {
        await this.ensureActiveCustomerAccount(current._id, assignment);
        update.status = 'ACTIVE';
      }
      const lead = await this.users.findOneAndUpdate({ _id: new Types.ObjectId(id), role: Role.CUSTOMER }, { $set: update }, { new: true, runValidators: true }).populate('teamId', 'name').populate('ownerId', 'email firstName lastName role').lean();
      if (!lead) throw new NotFoundException('Cliente no encontrado');
      return this.leadView(lead as Record<string, any>);
    });
  }

  private async ensureActiveCustomerAccount(customerId: Types.ObjectId, assignment: Record<string, unknown>) {
    const [existing, fallbackLevel] = await Promise.all([
      this.accounts.findOne({ userId: customerId }).lean(),
      this.levels.findOne({ active: true }).sort({ priority: 1, name: 1 }).lean(),
    ]);
    const level = existing?.levelId ? await this.levels.findOne({ _id: existing.levelId, active: true }).lean() : fallbackLevel;
    if (!level) throw new UnprocessableEntityException('No hay un nivel de cuenta activo para crear/activar la cuenta operativa');
    const teamId = assignment.teamId ?? null;
    const ownerId = assignment.ownerId ?? null;
    if (existing) {
      await this.accounts.updateOne(
        { _id: existing._id },
        { $set: { status: 'ACTIVE', levelId: existing.levelId ?? level._id, teamId, ownerId } },
      );
    } else {
      await this.accounts.create({
        accountNumber: `NC-${randomBytes(5).toString('hex').toUpperCase()}`,
        userId: customerId,
        levelId: level._id,
        status: 'ACTIVE',
        currency: 'USD',
      });
    }
  }

  private async validateTeamStaff(leaderId: string, memberIds: string[]) {
    this.ensureId(leaderId, 'Líder de equipo');
    const uniqueMemberIds = [...new Set(memberIds)];
    if (uniqueMemberIds.length !== memberIds.length || uniqueMemberIds.includes(leaderId)) throw new UnprocessableEntityException('La lista de operadores contiene duplicados o incluye al líder');
    const [leader, members] = await Promise.all([
      this.users.findOne({ _id: new Types.ObjectId(leaderId), role: Role.TEAM_LEADER, status: 'ACTIVE' }).select('_id').lean(),
      uniqueMemberIds.length ? this.users.find({ _id: { $in: uniqueMemberIds.map((id) => new Types.ObjectId(id)) }, role: Role.OPERATOR, status: 'ACTIVE' }).select('_id').lean() : Promise.resolve([]),
    ]);
    if (!leader) throw new UnprocessableEntityException('El responsable seleccionado no es un líder activo');
    if (members.length !== uniqueMemberIds.length) throw new UnprocessableEntityException('Todos los miembros deben ser operadores activos');
    return { leaderId: new Types.ObjectId(leaderId), memberIds: uniqueMemberIds.map((id) => new Types.ObjectId(id)) };
  }

  private async validateAssignment(teamId?: string, ownerId?: string) {
    if (!teamId && !ownerId) return { teamId: null, ownerId: null };
    if (!teamId) throw new UnprocessableEntityException('Selecciona un equipo para asignar el lead');
    this.ensureId(teamId, 'Equipo');
    const team = await this.teams.findOne({ _id: new Types.ObjectId(teamId), active: true }).lean();
    if (!team) throw new UnprocessableEntityException('El equipo seleccionado no existe o está inactivo');
    if (!ownerId) return { teamId: new Types.ObjectId(teamId), ownerId: null };
    this.ensureId(ownerId, 'Operador');
    const owner = await this.users.findOne({ _id: new Types.ObjectId(ownerId), role: Role.OPERATOR, status: 'ACTIVE' }).select('_id').lean();
    if (!owner || !team.memberIds.some((memberId) => String(memberId) === ownerId)) throw new UnprocessableEntityException('El operador debe ser miembro activo del equipo seleccionado');
    return { teamId: new Types.ObjectId(teamId), ownerId: new Types.ObjectId(ownerId) };
  }

  private leadView(lead: Record<string, any>) {
    const team = lead.teamId && typeof lead.teamId === 'object' ? lead.teamId : null;
    const owner = lead.ownerId && typeof lead.ownerId === 'object' ? lead.ownerId : null;
    return {
      id: String(lead._id), firstName: lead.firstName, lastName: lead.lastName, email: lead.email, phone: lead.phone ?? null,
      source: lead.leadSource ?? 'Cliente', description: lead.crmDescription ?? '', status: lead.crmStatus ?? 'QUALIFIED',
      team: team ? { id: String(team._id), name: team.name } : null,
      owner: owner ? { id: String(owner._id), email: owner.email, firstName: owner.firstName, lastName: owner.lastName } : null,
      createdAt: lead.createdAt, updatedAt: lead.updatedAt,
    };
  }

  private teamView(team: Record<string, any>) {
    const leader = team.leaderId && typeof team.leaderId === 'object' ? team.leaderId : null;
    const members = Array.isArray(team.memberIds) ? team.memberIds.filter((member: Record<string, any>) => member && typeof member === 'object').map((member: Record<string, any>) => ({ id: String(member._id), email: member.email, firstName: member.firstName, lastName: member.lastName, role: member.role })) : [];
    return {
      id: String(team._id), name: team.name, description: team.description ?? '',
      leader: leader ? { id: String(leader._id), email: leader.email, firstName: leader.firstName, lastName: leader.lastName } : null,
      memberIds: Array.isArray(team.memberIds) ? team.memberIds.map((member: Record<string, any>) => String(member._id ?? member)) : [],
      members, active: team.active, createdAt: team.createdAt, updatedAt: team.updatedAt,
    };
  }

  private ensureId(id: string, label: string) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException(`${label} no encontrado`);
  }

  private async audited<T>(actor: AuditActor, action: string, resourceType: string, resourceId: string, details: Record<string, unknown>, operation: () => Promise<T>): Promise<T> {
    const correlationId = await this.audit.append({ actor, action, resourceType, resourceId, stage: 'REQUESTED', details });
    try {
      const result = await operation();
      await this.audit.append({ actor, action, resourceType, resourceId, stage: 'SUCCEEDED', correlationId, details: { outcome: 'succeeded' } });
      return result;
    } catch (error) {
      await this.audit.append({ actor, action, resourceType, resourceId, stage: 'FAILED', correlationId, details: { outcome: 'failed' } });
      throw error;
    }
  }
}
