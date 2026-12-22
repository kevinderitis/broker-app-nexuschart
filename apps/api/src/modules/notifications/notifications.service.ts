import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Account } from '../account-management/account.schema';
import { AccountLevel } from '../account-management/account-level.schema';
import { User } from '../auth/user.schema';
import { Role } from '../auth/roles';
import { Team } from '../leads/team.schema';
import { LedgerService } from '../ledger/ledger.service';
import { TokenClaims } from '../auth/jwt-auth.guard';
import { Campaign, Notification } from './notification.schema';
import { demoScope, demoSessionIdOf, type DemoScopedActor } from '../demo-environments/demo-scope';

@Injectable()
export class NotificationsService {
  constructor(
    @InjectModel(Notification.name) private readonly notifications: Model<Notification>,
    @InjectModel(Campaign.name) private readonly campaigns: Model<Campaign>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Account.name) private readonly accounts: Model<Account>,
    @InjectModel(AccountLevel.name) private readonly levels: Model<AccountLevel>,
    @InjectModel(Team.name) private readonly teams: Model<Team>,
    private readonly ledger: LedgerService,
  ) {}

  async list(actor: { sub: string; role: Role } & DemoScopedActor, status?: string) {
    const filter: Record<string, unknown> = { recipientId: new Types.ObjectId(actor.sub), ...demoScope(actor) };
    if (status) filter.status = status;
    else filter.status = { $ne: 'DISMISSED' };
    const rows = await this.notifications.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    return rows.map((r) => this.view(r as Record<string, any>));
  }

  async unreadCount(actor: { sub: string; role: Role } & DemoScopedActor) {
    return this.notifications.countDocuments({ recipientId: new Types.ObjectId(actor.sub), status: 'UNREAD', ...demoScope(actor) });
  }

  async markRead(id: string, actor: { sub: string; role: Role } & DemoScopedActor) {
    const n = await this.notifications.findOne({ _id: new Types.ObjectId(id), recipientId: new Types.ObjectId(actor.sub), ...demoScope(actor) });
    if (!n) throw new NotFoundException('Notification not found');
    if (n.status === 'UNREAD') await this.notifications.updateOne({ _id: n._id }, { $set: { status: 'READ' } });
    return this.view((await this.notifications.findById(id).lean()) as Record<string, any>);
  }

  async dismiss(id: string, actor: { sub: string; role: Role } & DemoScopedActor) {
    const n = await this.notifications.findOne({ _id: new Types.ObjectId(id), recipientId: new Types.ObjectId(actor.sub), ...demoScope(actor) });
    if (!n) throw new NotFoundException('Notification not found');
    await this.notifications.updateOne({ _id: n._id }, { $set: { status: 'DISMISSED' } });
    return { status: 'dismissed' };
  }


  async notify(recipientId: Types.ObjectId | string, dto: { type?: string; title: string; body: string; action?: string; actionUrl?: string }) {
    const recipient = Types.ObjectId.isValid(recipientId.toString()) ? new Types.ObjectId(recipientId.toString()) : null; if (!recipient) return;
    const user = await this.users.findById(recipient).select('demoSessionId').lean();
    if (!user) return;
    await this.notifications.create({ recipientId: recipient, demoSessionId: user.demoSessionId ?? null, type: dto.type ?? 'SYSTEM', title: dto.title.slice(0, 120), body: dto.body.slice(0, 2000), action: dto.action ?? '', actionUrl: dto.actionUrl ?? '', status: 'UNREAD' });
  }

  async notifyCrm(customerId: Types.ObjectId | string, dto: { type?: string; title: string; body: string; action?: string; actionUrl?: string }) {
    const recipients = new Set<string>(); const cust = await this.users.findOne({ _id: new Types.ObjectId(customerId.toString()), role: Role.CUSTOMER }).select('ownerId teamId demoSessionId').lean();
    const scope = { demoSessionId: cust?.demoSessionId ?? null };
    const managers = await this.users.find({ role: Role.MANAGER, status: 'ACTIVE', ...scope }).select('_id').lean(); for (const m of managers) recipients.add(String(m._id)); if (cust?.ownerId) recipients.add(String(cust.ownerId));
    if (cust?.teamId) { const team = await this.teams.findOne({ _id: cust.teamId, active: true, ...scope }).select('leaderId').lean(); if (team?.leaderId) recipients.add(String(team.leaderId)); }
    const docs = [...recipients].filter((id) => Types.ObjectId.isValid(id)).map((id) => ({ recipientId: new Types.ObjectId(id), demoSessionId: scope.demoSessionId, type: dto.type ?? 'POSITION', title: dto.title.slice(0, 120), body: dto.body.slice(0, 2000), action: dto.action ?? '', actionUrl: dto.actionUrl ?? '', status: 'UNREAD' })); if (docs.length) await this.notifications.insertMany(docs);
  }

  async broadcast(actor: { sub: string; role: Role } & DemoScopedActor, dto: { title: string; body: string; type: string; segment: string; levelId?: string; customerIds?: string[]; action?: string; actionUrl?: string }) {
    if (actor.role !== Role.MANAGER && actor.role !== Role.TEAM_LEADER && actor.role !== Role.OPERATOR) throw new UnprocessableEntityException('Unauthorized');
    const recipients = await this.resolveRecipients(actor, dto);
    if (recipients.length === 0) throw new UnprocessableEntityException('No recipients');
    const campaign = await this.campaigns.create({
      demoSessionId: demoSessionIdOf(actor),
      name: dto.title,
      title: dto.title,
      body: dto.body,
      type: dto.type,
      action: dto.action ?? '',
      actionUrl: dto.actionUrl ?? '',
      segment: dto.segment,
      levelId: dto.levelId ? new Types.ObjectId(dto.levelId) : null,
      customerIds: (dto.customerIds ?? []).map((id) => new Types.ObjectId(id)),
      createdBy: new Types.ObjectId(actor.sub),
      sentCount: recipients.length,
    });
    const docs = recipients.map((recipientId) => ({
      recipientId,
      demoSessionId: demoSessionIdOf(actor),
      type: dto.type,
      title: dto.title,
      body: dto.body,
      action: dto.action ?? '',
      actionUrl: dto.actionUrl ?? '',
      status: 'UNREAD',
      campaignId: campaign._id,
    }));
    await this.notifications.insertMany(docs);
    return { sent: recipients.length, campaignId: String(campaign._id) };
  }

  async listCampaigns(actor: { sub: string; role: Role } & DemoScopedActor) {
    if (actor.role === Role.CUSTOMER) return [];
    return this.campaigns.find({ ...demoScope(actor) }).sort({ createdAt: -1 }).limit(50).lean();
  }

  private async resolveRecipients(actor: { sub: string; role: Role } & DemoScopedActor, dto: { segment: string; levelId?: string; customerIds?: string[] }) {
    const scope = demoScope(actor);
    let baseFilter: Record<string, unknown> = {};
    if (actor.role === Role.OPERATOR) baseFilter.ownerId = new Types.ObjectId(actor.sub);
    else if (actor.role === Role.TEAM_LEADER) {
      const teamIds = (await this.teams.find({ leaderId: new Types.ObjectId(actor.sub), active: true, ...demoScope(actor) }).select('_id').lean()).map((t) => t._id);
      baseFilter.teamId = { $in: teamIds };
    }

    let userIds: Types.ObjectId[] = [];
    switch (dto.segment) {
      case 'ALL':
        userIds = (await this.users.find({ ...baseFilter, ...scope }).select('_id').lean()).map((u) => u._id);
        break;
      case 'CUSTOMERS':
        userIds = (await this.users.find({ ...baseFilter, ...scope, role: Role.CUSTOMER }).select('_id').lean()).map((u) => u._id);
        break;
      case 'OPERATORS':
        userIds = (await this.users.find({ ...baseFilter, ...scope, role: Role.OPERATOR }).select('_id').lean()).map((u) => u._id);
        break;
      case 'TEAM_LEADERS':
        userIds = (await this.users.find({ ...baseFilter, ...scope, role: Role.TEAM_LEADER }).select('_id').lean()).map((u) => u._id);
        break;
      case 'MANAGERS':
        userIds = (await this.users.find({ role: Role.MANAGER, ...scope }).select('_id').lean()).map((u) => u._id);
        break;
      case 'LEVEL':
        if (!dto.levelId) break;
        const accounts = await this.accounts.find({ levelId: new Types.ObjectId(dto.levelId), ...scope }).select('userId').lean();
        userIds = accounts.map((a) => a.userId);
        break;
      case 'CUSTOMER':
        userIds = (await this.users.find({ _id: { $in: (dto.customerIds ?? []).filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id)) }, ...scope }).select('_id').lean()).map((u) => u._id);
        break;
    }
    return [...new Set(userIds.map((id) => String(id)))].map((id) => new Types.ObjectId(id));
  }

  private view(row: Record<string, any>) {
    return {
      id: String(row._id),
      recipientId: String(row.recipientId),
      type: row.type,
      title: row.title,
      body: row.body,
      action: row.action ?? '',
      actionUrl: row.actionUrl ?? '',
      status: row.status,
      campaignId: row.campaignId ? String(row.campaignId) : null,
      expiresAt: row.expiresAt ?? null,
      claimedAt: row.claimedAt ?? null,
      createdAt: row.createdAt,
    };
  }
}
