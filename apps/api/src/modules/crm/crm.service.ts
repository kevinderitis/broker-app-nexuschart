import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Account } from '../account-management/account.schema';
import { AuditService, AuditActor } from '../audit/audit.service';
import { Role } from '../auth/roles';
import { User } from '../auth/user.schema';
import { CreateCustomerNoteDto } from './crm.dto';
import { CustomerNote } from './customer-note.schema';
import { Team } from '../leads/team.schema';

@Injectable()
export class CrmService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Account.name) private readonly accounts: Model<Account>,
    @InjectModel(CustomerNote.name) private readonly notes: Model<CustomerNote>,
    @InjectModel(Team.name) private readonly teams: Model<Team>,
    private readonly audit: AuditService,
  ) {}

  async listNotes(customerId: string, actor: AuditActor) {
    this.ensureId(customerId);
    await this.ensureCustomer(customerId, actor);
    const notes = await this.notes.find({ customerId: new Types.ObjectId(customerId) }).sort({ createdAt: -1 }).limit(100).lean();
    return notes.map((note) => ({ id: String(note._id), customerId: String(note.customerId), authorId: String(note.authorId), authorRole: note.authorRole, body: note.body, createdAt: note.createdAt }));
  }

  async addNote(customerId: string, dto: CreateCustomerNoteDto, actor: AuditActor) {
    this.ensureId(customerId);
    const body = dto.body.trim();
    await this.ensureCustomer(customerId, actor);
    const correlationId = await this.audit.append({ actor, action: 'crm.note.create', resourceType: 'customer', resourceId: customerId, stage: 'REQUESTED' });
    try {
      const note = await this.notes.create({ customerId: new Types.ObjectId(customerId), authorId: new Types.ObjectId(actor.sub), authorRole: actor.role, body });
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
    const account = await this.accounts.findOne({ userId: customerId }).select('_id').lean();
    return this.audit.listForCustomer(customerId, account ? String(account._id) : '');
  }

  private async ensureCustomer(id: string, actor: AuditActor) {
    const customer = await this.users.findOne({ _id: new Types.ObjectId(id), role: Role.CUSTOMER, status: { $ne: 'CLOSED' } }).select('_id teamId ownerId').lean();
    if (!customer) throw new NotFoundException('Cliente no encontrado');
    if (actor.role === Role.MANAGER) return;
    if (actor.role === Role.OPERATOR && String(customer.ownerId ?? '') === actor.sub) return;
    if (actor.role === Role.TEAM_LEADER && customer.teamId && await this.teams.exists({ _id: customer.teamId, leaderId: new Types.ObjectId(actor.sub), active: true })) return;
    throw new NotFoundException('Cliente no encontrado');
  }

  private ensureId(id: string) { if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Cliente no encontrado'); }
}
