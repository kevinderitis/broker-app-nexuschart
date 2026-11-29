import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Account } from '../account-management/account.schema';
import { AuditService, AuditActor } from '../audit/audit.service';
import { Role } from '../auth/roles';
import { User } from '../auth/user.schema';
import { CreateCustomerNoteDto } from './crm.dto';
import { CustomerNote } from './customer-note.schema';

@Injectable()
export class CrmService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Account.name) private readonly accounts: Model<Account>,
    @InjectModel(CustomerNote.name) private readonly notes: Model<CustomerNote>,
    private readonly audit: AuditService,
  ) {}

  async listNotes(customerId: string) {
    this.ensureId(customerId);
    await this.ensureCustomer(customerId);
    const notes = await this.notes.find({ customerId: new Types.ObjectId(customerId) }).sort({ createdAt: -1 }).limit(100).lean();
    return notes.map((note) => ({ id: String(note._id), customerId: String(note.customerId), authorId: String(note.authorId), authorRole: note.authorRole, body: note.body, createdAt: note.createdAt }));
  }

  async addNote(customerId: string, dto: CreateCustomerNoteDto, actor: AuditActor) {
    this.ensureId(customerId);
    const body = dto.body.trim();
    await this.ensureCustomer(customerId);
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

  async activity(customerId: string) {
    this.ensureId(customerId);
    await this.ensureCustomer(customerId);
    const account = await this.accounts.findOne({ userId: customerId }).select('_id').lean();
    return this.audit.listForCustomer(customerId, account ? String(account._id) : '');
  }

  private async ensureCustomer(id: string) {
    const exists = await this.users.exists({ _id: id, role: Role.CUSTOMER, status: { $ne: 'PROVISIONING' } });
    if (!exists) throw new NotFoundException('Cliente no encontrado');
  }

  private ensureId(id: string) { if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Cliente no encontrado'); }
}
