import { ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import { Model, Types } from 'mongoose';
import { User } from '../auth/user.schema';
import { Role } from '../auth/roles';
import { Team } from '../leads/team.schema';
import { Conversation, ConversationDocument } from './conversation.schema';
import { Message, MessageDocument } from './message.schema';
import type { AuditActor } from '../audit/audit.service';
import { demoScope, demoSessionIdOf } from '../demo-environments/demo-scope';
import { DemoAuthService } from '../demo-environments/demo-auth.service';

@Injectable()
export class CommunicationsService {
  constructor(
    @InjectModel(Conversation.name) private readonly conversations: Model<Conversation>,
    @InjectModel(Message.name) private readonly messages: Model<Message>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Team.name) private readonly teams: Model<Team>,
    private readonly jwt: JwtService,
    private readonly demoAuth: DemoAuthService,
  ) {}

  async createConversation(customerId: string, subject: string, actor: AuditActor) {
    if (actor.role === Role.CUSTOMER && actor.sub !== customerId) throw new ForbiddenException('Unauthorized');
    if (actor.role !== Role.CUSTOMER && actor.role !== Role.MANAGER && actor.role !== Role.TEAM_LEADER && actor.role !== Role.OPERATOR) throw new ForbiddenException('Unauthorized');
    if (!(await this.users.exists({ _id: new Types.ObjectId(customerId), role: Role.CUSTOMER, ...demoScope(actor) }))) throw new NotFoundException('Customer not found');
    // Each customer has a single conversation: if it exists, it is reused (reopening it if closed).
    const existing = await this.conversations.findOne({ customerId: new Types.ObjectId(customerId), ...demoScope(actor) }).sort({ updatedAt: -1 });
    if (existing) {
      const now = new Date();
      const update: Record<string, any> = { lastMessageAt: now };
      if (subject?.trim()) update.subject = subject.trim();
      if (existing.status === 'CLOSED') {
        update.status = 'OPEN';
        update.customerVisibleFrom = now;
        update.$push = { events: { type: 'REOPENED', at: now } };
      }
      await this.conversations.updateOne({ _id: existing._id, ...demoScope(actor) }, update);
      const populated = await this.conversations.findOne({ _id: existing._id, ...demoScope(actor) }).populate('customerId', 'email firstName lastName').populate('assignedTo', 'email firstName lastName').lean();
      return this.conversationView(populated as Record<string, any>);
    }
    const now = new Date();
    const conversation = await this.conversations.create({ customerId: new Types.ObjectId(customerId), demoSessionId: demoSessionIdOf(actor), subject: subject?.trim() ?? '', status: 'OPEN', lastMessageAt: now, unreadCount: 0, events: [], customerVisibleFrom: now });
    return this.conversationView(conversation);
  }

  async listConversations(actor: AuditActor, status?: string, assigned?: string) {
    const filter: Record<string, unknown> = { ...demoScope(actor) };
    if (actor.role === Role.CUSTOMER) filter.customerId = new Types.ObjectId(actor.sub);
    else if (actor.role === Role.OPERATOR) {
      const customerIds = (await this.users.find({ role: Role.CUSTOMER, ownerId: new Types.ObjectId(actor.sub), ...demoScope(actor) }).select('_id').lean()).map((u) => u._id);
      filter.customerId = { $in: customerIds };
    } else if (actor.role === Role.TEAM_LEADER) {
      const teamIds = (await this.teams.find({ leaderId: new Types.ObjectId(actor.sub), active: true, ...demoScope(actor) }).select('_id').lean()).map((t) => t._id);
      const customerIds = (await this.users.find({ role: Role.CUSTOMER, teamId: { $in: teamIds }, ...demoScope(actor) }).select('_id').lean()).map((u) => u._id);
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

  async getConversation(id: string, actor: AuditActor) {
    const conversation = await this.conversations.findOne({ _id: id, ...demoScope(actor) }).populate('customerId', 'email firstName lastName').populate('assignedTo', 'email firstName lastName').lean();
    if (!conversation) throw new NotFoundException('Conversation not found');
    await this.assertAccess(conversation as Record<string, any>, actor);
    return this.conversationView(conversation as Record<string, any>);
  }

  async listMessages(conversationId: string, actor: AuditActor, limit = 10, before?: string) {
    const conversation = await this.conversations.findOne({ _id: conversationId, ...demoScope(actor) }).lean();
    if (!conversation) throw new NotFoundException('Conversation not found');
    await this.assertAccess(conversation as Record<string, any>, actor);
    const createdAt: Record<string, Date> = {};
    if (actor.role === Role.CUSTOMER) {
      // The customer only sees messages since the last chat reopening.
      const visibleFrom = (conversation as Record<string, any>).customerVisibleFrom ?? (conversation as Record<string, any>).createdAt;
      if (visibleFrom) createdAt.$gte = new Date(visibleFrom);
    }
    if (before) createdAt.$lt = new Date(before);
    const filter: Record<string, unknown> = { conversationId: new Types.ObjectId(conversationId), ...demoScope(actor) };
    if (actor.role === Role.CUSTOMER) filter.internal = false;
    if (Object.keys(createdAt).length) filter.createdAt = createdAt;
    const rows = await this.messages.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
    rows.reverse();
    // mark as read
    if (actor.role !== Role.CUSTOMER) await this.conversations.updateOne({ _id: conversationId, ...demoScope(actor) }, { $set: { unreadCount: 0 } });
    if (actor.role === Role.CUSTOMER) await this.conversations.updateOne({ _id: conversationId, ...demoScope(actor) }, { $set: { unreadForCustomer: 0 } });
    return rows.map((row) => this.messageView(row as Record<string, any>));
  }

  async sendMessage(conversationId: string, actor: AuditActor, body: string, internal = false) {
    if (!body || body.trim().length === 0 || body.length > 4000) throw new UnprocessableEntityException('Invalid message');
    const conversation = await this.conversations.findOne({ _id: conversationId, ...demoScope(actor) }).lean();
    if (!conversation) throw new NotFoundException('Conversation not found');
    await this.assertAccess(conversation as Record<string, any>, actor);
    if (internal && actor.role === Role.CUSTOMER) throw new ForbiddenException('Unauthorized');
    const now = new Date();
    const update: Record<string, any> = { lastMessageAt: now };
    // A closed chat reopens when it receives a message; the customer sees from that point onward.
    if (conversation.status === 'CLOSED') {
      update.status = 'OPEN';
      update.customerVisibleFrom = now;
      update.$push = { events: { type: 'REOPENED', at: now } };
    }
    if (actor.role === Role.CUSTOMER) update.$inc = { unreadCount: 1 };
    else if (!internal) update.$inc = { unreadForCustomer: 1 };
    await this.conversations.updateOne({ _id: conversationId, ...demoScope(actor) }, update);
    const message = await this.messages.create({ conversationId: new Types.ObjectId(conversationId), demoSessionId: demoSessionIdOf(actor), senderId: new Types.ObjectId(actor.sub), senderRole: actor.role, body: body.trim(), internal: Boolean(internal) });
    const view = this.messageView(message.toObject() as Record<string, any>);
    return conversation.status === 'CLOSED' ? { ...view, reopened: true } : view;
  }

  async assign(conversationId: string, operatorId: string | null, actor: AuditActor) {
    if (actor.role === Role.CUSTOMER) throw new ForbiddenException('Unauthorized');
    const conversation = await this.conversations.findOne({ _id: conversationId, ...demoScope(actor) }).lean();
    if (!conversation) throw new NotFoundException('Conversation not found');
    await this.assertAccess(conversation as Record<string, any>, actor);
    if (operatorId) {
      const operator = await this.users.findOne({ _id: new Types.ObjectId(operatorId), role: Role.OPERATOR, status: 'ACTIVE', ...demoScope(actor) }).lean();
      if (!operator) throw new UnprocessableEntityException('Invalid operator');
    }
    await this.conversations.updateOne({ _id: conversationId, ...demoScope(actor) }, { $set: { assignedTo: operatorId ? new Types.ObjectId(operatorId) : null } });
    return this.getConversation(conversationId, actor);
  }

  async updateStatus(conversationId: string, status: 'OPEN' | 'PENDING' | 'CLOSED', actor: AuditActor) {
    if (actor.role === Role.CUSTOMER && status !== 'CLOSED') throw new ForbiddenException('Unauthorized');
    const conversation = await this.conversations.findOne({ _id: conversationId, ...demoScope(actor) }).lean();
    if (!conversation) throw new NotFoundException('Conversation not found');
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
    await this.conversations.updateOne({ _id: conversationId, ...demoScope(actor) }, update);
    return this.getConversation(conversationId, actor);
  }

  async verifyToken(token: string): Promise<{ sub: string; role: Role; imp?: unknown; demo?: any } | null> {
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; role: Role; imp?: unknown }>(token);
      return payload;
    } catch {
      // Demo tokens are signed with a derived secret; validate them independently.
      try {
        const demoPayload = this.demoAuth.verifySignature(token, true);
        if (!demoPayload) return null;
        // Minimal validity check for realtime socket auth.
        if (!Types.ObjectId.isValid(demoPayload.demo.demoSessionId) || !Types.ObjectId.isValid(demoPayload.sub)) return null;
        return { sub: demoPayload.sub, role: demoPayload.role as Role, demo: demoPayload.demo };
      } catch {
        return null;
      }
    }
  }

  private async assertAccess(conversation: Record<string, any>, actor: AuditActor) {
    if (actor.role === Role.MANAGER) return;
    if (actor.role === Role.CUSTOMER) {
      if (String(conversation.customerId?._id ?? conversation.customerId) !== actor.sub) throw new ForbiddenException('Unauthorized');
      return;
    }
    const customerId = String(conversation.customerId?._id ?? conversation.customerId);
    const customer = await this.users.findOne({ _id: customerId, ...demoScope(actor) }).select('ownerId teamId').lean();
    if (!customer) throw new NotFoundException('Conversation not found');
    if (actor.role === Role.OPERATOR && String(customer.ownerId ?? '') !== actor.sub) throw new ForbiddenException('Unauthorized');
    if (actor.role === Role.TEAM_LEADER) {
      const teamIds = (await this.teams.find({ leaderId: new Types.ObjectId(actor.sub), active: true, ...demoScope(actor) }).select('_id').lean()).map((t) => t._id);
      if (!customer.teamId || !teamIds.some((id) => String(id) === String(customer.teamId))) throw new ForbiddenException('Unauthorized');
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
