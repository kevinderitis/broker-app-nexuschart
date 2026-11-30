import { ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import { Model, Types } from 'mongoose';
import { User } from '../auth/user.schema';
import { Role } from '../auth/roles';
import { Team } from '../leads/team.schema';
import { Conversation, ConversationDocument } from './conversation.schema';
import { Message, MessageDocument } from './message.schema';

@Injectable()
export class CommunicationsService {
  constructor(
    @InjectModel(Conversation.name) private readonly conversations: Model<Conversation>,
    @InjectModel(Message.name) private readonly messages: Model<Message>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Team.name) private readonly teams: Model<Team>,
    private readonly jwt: JwtService,
  ) {}

  async createConversation(customerId: string, subject: string, actor: { sub: string; role: Role }) {
    if (actor.role === Role.CUSTOMER && actor.sub !== customerId) throw new ForbiddenException('No autorizado');
    if (actor.role !== Role.CUSTOMER && actor.role !== Role.MANAGER && actor.role !== Role.TEAM_LEADER && actor.role !== Role.OPERATOR) throw new ForbiddenException('No autorizado');
    // Cada cliente tiene una única conversación: si existe, se reutiliza (reabriéndola si estaba cerrada).
    const existing = await this.conversations.findOne({ customerId: new Types.ObjectId(customerId) }).sort({ updatedAt: -1 });
    if (existing) {
      const now = new Date();
      const update: Record<string, any> = { lastMessageAt: now };
      if (subject?.trim()) update.subject = subject.trim();
      if (existing.status === 'CLOSED') {
        update.status = 'OPEN';
        update.customerVisibleFrom = now;
        update.$push = { events: { type: 'REOPENED', at: now } };
      }
      await this.conversations.updateOne({ _id: existing._id }, update);
      const populated = await this.conversations.findById(existing._id).populate('customerId', 'email firstName lastName').populate('assignedTo', 'email firstName lastName').lean();
      return this.conversationView(populated as Record<string, any>);
    }
    const now = new Date();
    const conversation = await this.conversations.create({ customerId: new Types.ObjectId(customerId), subject: subject?.trim() ?? '', status: 'OPEN', lastMessageAt: now, unreadCount: 0, events: [], customerVisibleFrom: now });
    return this.conversationView(conversation);
  }

  async listConversations(actor: { sub: string; role: Role }, status?: string, assigned?: string) {
    const filter: Record<string, unknown> = {};
    if (actor.role === Role.CUSTOMER) filter.customerId = new Types.ObjectId(actor.sub);
    else if (actor.role === Role.OPERATOR) {
      const customerIds = (await this.users.find({ role: Role.CUSTOMER, ownerId: new Types.ObjectId(actor.sub) }).select('_id').lean()).map((u) => u._id);
      filter.customerId = { $in: customerIds };
    } else if (actor.role === Role.TEAM_LEADER) {
      const teamIds = (await this.teams.find({ leaderId: new Types.ObjectId(actor.sub), active: true }).select('_id').lean()).map((t) => t._id);
      const customerIds = (await this.users.find({ role: Role.CUSTOMER, teamId: { $in: teamIds } }).select('_id').lean()).map((u) => u._id);
      filter.customerId = { $in: customerIds };
    }
    if (status) filter.status = status;
    if (assigned === 'me' && actor.role !== Role.CUSTOMER) filter.assignedTo = new Types.ObjectId(actor.sub);
    if (assigned === 'unassigned' && actor.role !== Role.CUSTOMER) filter.assignedTo = null;

    const rows = await this.conversations.find(filter).populate('customerId', 'email firstName lastName').populate('assignedTo', 'email firstName lastName').sort({ lastMessageAt: -1, updatedAt: -1 }).lean();
    const seenCustomers = new Set<string>();
    return rows.filter((row) => {
      const key = String((row as Record<string, any>).customerId?._id ?? (row as Record<string, any>).customerId);
      if (seenCustomers.has(key)) return false;
      seenCustomers.add(key);
      return true;
    }).map((row) => this.conversationView(row as Record<string, any>));
  }

  async getConversation(id: string, actor: { sub: string; role: Role }) {
    const conversation = await this.conversations.findById(id).populate('customerId', 'email firstName lastName').populate('assignedTo', 'email firstName lastName').lean();
    if (!conversation) throw new NotFoundException('Conversación no encontrada');
    await this.assertAccess(conversation as Record<string, any>, actor);
    return this.conversationView(conversation as Record<string, any>);
  }

  async listMessages(conversationId: string, actor: { sub: string; role: Role }, limit = 10, before?: string) {
    const conversation = await this.conversations.findById(conversationId).lean();
    if (!conversation) throw new NotFoundException('Conversación no encontrada');
    await this.assertAccess(conversation as Record<string, any>, actor);
    const createdAt: Record<string, Date> = {};
    if (actor.role === Role.CUSTOMER) {
      // El cliente solo ve los mensajes desde la última reapertura del chat.
      const visibleFrom = (conversation as Record<string, any>).customerVisibleFrom ?? (conversation as Record<string, any>).createdAt;
      if (visibleFrom) createdAt.$gte = new Date(visibleFrom);
    }
    if (before) createdAt.$lt = new Date(before);
    const filter: Record<string, unknown> = { conversationId: new Types.ObjectId(conversationId) };
    if (actor.role === Role.CUSTOMER) filter.internal = false;
    if (Object.keys(createdAt).length) filter.createdAt = createdAt;
    const rows = await this.messages.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
    rows.reverse();
    // mark as read
    if (actor.role !== Role.CUSTOMER) await this.conversations.updateOne({ _id: conversationId }, { $set: { unreadCount: 0 } });
    if (actor.role === Role.CUSTOMER) await this.conversations.updateOne({ _id: conversationId }, { $set: { unreadForCustomer: 0 } });
    return rows.map((row) => this.messageView(row as Record<string, any>));
  }

  async sendMessage(conversationId: string, actor: { sub: string; role: Role }, body: string, internal = false) {
    if (!body || body.trim().length === 0 || body.length > 4000) throw new UnprocessableEntityException('Mensaje inválido');
    const conversation = await this.conversations.findById(conversationId).lean();
    if (!conversation) throw new NotFoundException('Conversación no encontrada');
    await this.assertAccess(conversation as Record<string, any>, actor);
    if (internal && actor.role === Role.CUSTOMER) throw new ForbiddenException('No autorizado');
    const now = new Date();
    const update: Record<string, any> = { lastMessageAt: now };
    // Un chat cerrado se reabre al recibir un mensaje; el cliente vuelve a ver desde ese momento.
    if (conversation.status === 'CLOSED') {
      update.status = 'OPEN';
      update.customerVisibleFrom = now;
      update.$push = { events: { type: 'REOPENED', at: now } };
    }
    if (actor.role === Role.CUSTOMER) update.$inc = { unreadCount: 1 };
    else if (!internal) update.$inc = { unreadForCustomer: 1 };
    await this.conversations.updateOne({ _id: conversationId }, update);
    const message = await this.messages.create({ conversationId: new Types.ObjectId(conversationId), senderId: new Types.ObjectId(actor.sub), senderRole: actor.role, body: body.trim(), internal: Boolean(internal) });
    const view = this.messageView(message.toObject() as Record<string, any>);
    return conversation.status === 'CLOSED' ? { ...view, reopened: true } : view;
  }

  async assign(conversationId: string, operatorId: string | null, actor: { sub: string; role: Role }) {
    if (actor.role === Role.CUSTOMER) throw new ForbiddenException('No autorizado');
    const conversation = await this.conversations.findById(conversationId).lean();
    if (!conversation) throw new NotFoundException('Conversación no encontrada');
    await this.assertAccess(conversation as Record<string, any>, actor);
    if (operatorId) {
      const operator = await this.users.findOne({ _id: new Types.ObjectId(operatorId), role: Role.OPERATOR, status: 'ACTIVE' }).lean();
      if (!operator) throw new UnprocessableEntityException('Operador inválido');
    }
    await this.conversations.updateOne({ _id: conversationId }, { $set: { assignedTo: operatorId ? new Types.ObjectId(operatorId) : null } });
    return this.getConversation(conversationId, actor);
  }

  async updateStatus(conversationId: string, status: 'OPEN' | 'PENDING' | 'CLOSED', actor: { sub: string; role: Role }) {
    if (actor.role === Role.CUSTOMER && status !== 'CLOSED') throw new ForbiddenException('No autorizado');
    const conversation = await this.conversations.findById(conversationId).lean();
    if (!conversation) throw new NotFoundException('Conversación no encontrada');
    await this.assertAccess(conversation as Record<string, any>, actor);
    const now = new Date();
    const update: Record<string, any> = { status };
    if (status === 'CLOSED' && conversation.status !== 'CLOSED') {
      update.$push = { events: { type: 'CLOSED', at: now } };
    }
    if (status === 'OPEN' && conversation.status === 'CLOSED') {
      update.customerVisibleFrom = now;
      update.$push = { events: { type: 'REOPENED', at: now } };
    }
    await this.conversations.updateOne({ _id: conversationId }, update);
    return this.getConversation(conversationId, actor);
  }

  async verifyToken(token: string): Promise<{ sub: string; role: Role; imp?: unknown } | null> {
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; role: Role; imp?: unknown }>(token);
      return payload;
    } catch {
      return null;
    }
  }

  private async assertAccess(conversation: Record<string, any>, actor: { sub: string; role: Role }) {
    if (actor.role === Role.MANAGER) return;
    if (actor.role === Role.CUSTOMER) {
      if (String(conversation.customerId?._id ?? conversation.customerId) !== actor.sub) throw new ForbiddenException('No autorizado');
      return;
    }
    const customerId = String(conversation.customerId?._id ?? conversation.customerId);
    const customer = await this.users.findById(customerId).select('ownerId teamId').lean();
    if (!customer) throw new NotFoundException('Conversación no encontrada');
    if (actor.role === Role.OPERATOR && String(customer.ownerId ?? '') !== actor.sub) throw new ForbiddenException('No autorizado');
    if (actor.role === Role.TEAM_LEADER) {
      const teamIds = (await this.teams.find({ leaderId: new Types.ObjectId(actor.sub), active: true }).select('_id').lean()).map((t) => t._id);
      if (!customer.teamId || !teamIds.some((id) => String(id) === String(customer.teamId))) throw new ForbiddenException('No autorizado');
    }
  }

  private conversationView(row: Record<string, any>) {
    const customer = row.customerId && typeof row.customerId === 'object' ? row.customerId : null;
    const assigned = row.assignedTo && typeof row.assignedTo === 'object' ? row.assignedTo : null;
    return {
      id: String(row._id),
      customerId: String(customer?._id ?? row.customerId),
      customer: customer ? { id: String(customer._id), email: customer.email, firstName: customer.firstName, lastName: customer.lastName } : null,
      assignedTo: assigned ? { id: String(assigned._id), email: assigned.email, firstName: assigned.firstName, lastName: assigned.lastName } : null,
      status: row.status,
      subject: row.subject ?? '',
      lastMessageAt: row.lastMessageAt ?? row.updatedAt,
      unreadCount: row.unreadCount ?? 0,
      unreadForCustomer: row.unreadForCustomer ?? 0,
      customerVisibleFrom: row.customerVisibleFrom ?? row.createdAt,
      events: (row.events ?? []).map((event: Record<string, any>) => ({ type: event.type, at: event.at })),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private messageView(row: Record<string, any>) {
    return {
      id: String(row._id),
      conversationId: String(row.conversationId),
      senderId: String(row.senderId),
      senderRole: row.senderRole,
      body: row.body,
      internal: Boolean(row.internal),
      createdAt: row.createdAt,
    };
  }
}
