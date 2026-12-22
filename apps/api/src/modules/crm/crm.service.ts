import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Account } from '../account-management/account.schema';
import { AuditService, AuditActor } from '../audit/audit.service';
import { Role } from '../auth/roles';
import { User } from '../auth/user.schema';
import { CreateCustomerNoteDto, CustomerNoteQueryDto } from './crm.dto';
import { CustomerNote } from './customer-note.schema';
import { Team } from '../leads/team.schema';
import { demoScope, demoSessionIdOf } from '../demo-environments/demo-scope';

@Injectable()
export class CrmService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Account.name) private readonly accounts: Model<Account>,
    @InjectModel(CustomerNote.name) private readonly notes: Model<CustomerNote>,
    @InjectModel(Team.name) private readonly teams: Model<Team>,
    private readonly audit: AuditService,
  ) {}

  async listNotes(customerId: string, query: CustomerNoteQueryDto, actor: AuditActor) {
    this.ensureId(customerId);
    await this.ensureCustomer(customerId, actor);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 5;
    const filter = { customerId: new Types.ObjectId(customerId), ...demoScope(actor) };
    const [notes, total] = await Promise.all([
      this.notes.find(filter).sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
      this.notes.countDocuments(filter),
    ]);
    return {
      items: notes.map((note) => ({ id: String(note._id), customerId: String(note.customerId), authorId: String(note.authorId), authorRole: note.authorRole, body: note.body, createdAt: note.createdAt })),
      page,
      pageSize,
      total,
      pages: Math.ceil(total / pageSize),
    };
  }

  async addNote(customerId: string, dto: CreateCustomerNoteDto, actor: AuditActor) {
    this.ensureId(customerId);
    const body = dto.body.trim();
    await this.ensureCustomer(customerId, actor);
    const correlationId = await this.audit.append({ actor, action: 'crm.note.create', resourceType: 'customer', resourceId: customerId, stage: 'REQUESTED' });
    try {
      const note = await this.notes.create({ customerId: new Types.ObjectId(customerId), demoSessionId: demoSessionIdOf(actor), authorId: new Types.ObjectId(actor.sub), authorRole: actor.role, body });
      await this.audit.append({ actor, action: 'crm.note.create', resourceType: 'customer', resourceId: customerId, stage: 'SUCCEEDED', correlationId, details: { noteId: String(note._id) } });
      return { id: String(note._id), customerId, authorId: actor.sub, authorRole: actor.role, body: note.body, createdAt: note.createdAt };
    } catch (error) {
      await this.audit.append({ actor, action: 'crm.note.create', resourceType: 'customer', resourceId: customerId, stage: 'FAILED', correlationId, details: { outcome: 'failed' } });
      throw error;
    }
  }

  async activity(customerId: string, actor: AuditActor) {
    this.ensureId(customerId);
    await this.ensureCustomer(customerId, actor);
    const account = await this.accounts.findOne({ userId: customerId, ...demoScope(actor) }).select('_id').lean();
    return this.audit.listForCustomer(customerId, account ? String(account._id) : '', actor);
  }

  private async ensureCustomer(id: string, actor: AuditActor) {
    const customer = await this.users.findOne({ _id: new Types.ObjectId(id), role: Role.CUSTOMER, status: { $ne: 'CLOSED' }, ...demoScope(actor) }).select('_id teamId ownerId').lean();
    if (!customer) throw new NotFoundException('Customer not found');
    if (actor.role === Role.MANAGER) return;
    if (actor.role === Role.OPERATOR && String(customer.ownerId ?? '') === actor.sub) return;
    if (actor.role === Role.TEAM_LEADER && customer.teamId && await this.teams.exists({ _id: customer.teamId, leaderId: new Types.ObjectId(actor.sub), active: true, ...demoScope(actor) })) return;
    throw new NotFoundException('Customer not found');
  }

  private ensureId(id: string) { if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Customer not found'); }
}
