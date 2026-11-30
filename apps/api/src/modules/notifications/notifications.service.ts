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

  async list(actor: { sub: string; role: Role }, status?: string) {
    const filter: Record<string, unknown> = { recipientId: new Types.ObjectId(actor.sub) };
    if (status) filter.status = status;
    const rows = await this.notifications.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    return rows.map((r) => this.view(r as Record<string, any>));
  }

  async unreadCount(actor: { sub: string; role: Role }) {
    return this.notifications.countDocuments({ recipientId: new Types.ObjectId(actor.sub), status: 'UNREAD' });
  }

  async markRead(id: string, actor: { sub: string; role: Role }) {
    const n = await this.notifications.findOne({ _id: new Types.ObjectId(id), recipientId: new Types.ObjectId(actor.sub) });
    if (!n) throw new NotFoundException('Notificación no encontrada');
    if (n.status === 'UNREAD') await this.notifications.updateOne({ _id: n._id }, { $set: { status: 'READ' } });
    return this.view((await this.notifications.findById(id).lean()) as Record<string, any>);
  }

  async dismiss(id: string, actor: { sub: string; role: Role }) {
    const n = await this.notifications.findOne({ _id: new Types.ObjectId(id), recipientId: new Types.ObjectId(actor.sub) });
    if (!n) throw new NotFoundException('Notificación no encontrada');
    await this.notifications.updateOne({ _id: n._id }, { $set: { status: 'DISMISSED' } });
    return { status: 'dismissed' };
  }

  async claim(id: string, actor: TokenClaims) {
    const n = await this.notifications.findOne({ _id: new Types.ObjectId(id), recipientId: new Types.ObjectId(actor.sub) });
    if (!n) throw new NotFoundException('Notificación no encontrada');
    if (n.type !== 'PROMOTION' || !n.benefitAmount) throw new UnprocessableEntityException('Esta notificación no tiene beneficio');
    if (n.status === 'CLAIMED') return { status: 'already_claimed' };
    if (n.status === 'DISMISSED') throw new UnprocessableEntityException('Notificación descartada');
    // credit benefit to ledger
    const account = await this.accounts.findOne({ userId: new Types.ObjectId(actor.sub) }).lean();
    if (!account) throw new NotFoundException('Cuenta no encontrada');
    const key = `promo-claim-${id}`;
    await this.ledger.createMovement(String(account._id), 'DEPOSIT', { amount: n.benefitAmount.toString(), reason: `Promoción: ${n.title}` }, key, actor);
    await this.notifications.updateOne({ _id: n._id }, { $set: { status: 'CLAIMED', claimedAt: new Date() } });
    return { status: 'claimed', amount: n.benefitAmount.toString() };
  }

  async broadcast(actor: { sub: string; role: Role }, dto: { title: string; body: string; type: string; segment: string; levelId?: string; customerIds?: string[]; benefitAmount?: string; benefitCurrency?: string }) {
    if (actor.role !== Role.MANAGER && actor.role !== Role.TEAM_LEADER && actor.role !== Role.OPERATOR) throw new UnprocessableEntityException('No autorizado');
    const recipients = await this.resolveRecipients(actor, dto);
    if (recipients.length === 0) throw new UnprocessableEntityException('No hay destinatarios');
    const campaign = await this.campaigns.create({
      name: dto.title,
      title: dto.title,
      body: dto.body,
      type: dto.type,
      benefitAmount: dto.benefitAmount ? (require('mongoose').Types.Decimal128.fromString(dto.benefitAmount)) : null,
      benefitCurrency: dto.benefitCurrency ?? 'USD',
      segment: dto.segment,
      levelId: dto.levelId ? new Types.ObjectId(dto.levelId) : null,
      customerIds: (dto.customerIds ?? []).map((id) => new Types.ObjectId(id)),
      createdBy: new Types.ObjectId(actor.sub),
      sentCount: recipients.length,
    });
    const docs = recipients.map((recipientId) => ({
      recipientId,
      type: dto.type,
      title: dto.title,
      body: dto.body,
      benefitAmount: dto.benefitAmount ? (require('mongoose').Types.Decimal128.fromString(dto.benefitAmount)) : null,
      benefitCurrency: dto.benefitCurrency ?? 'USD',
      status: 'UNREAD',
      campaignId: campaign._id,
    }));
    await this.notifications.insertMany(docs);
    return { sent: recipients.length, campaignId: String(campaign._id) };
  }

  async listCampaigns(actor: { sub: string; role: Role }) {
    if (actor.role === Role.CUSTOMER) return [];
    return this.campaigns.find({}).sort({ createdAt: -1 }).limit(50).lean();
  }

  private async resolveRecipients(actor: { sub: string; role: Role }, dto: { segment: string; levelId?: string; customerIds?: string[] }) {
    let baseFilter: Record<string, unknown> = {};
    if (actor.role === Role.OPERATOR) baseFilter.ownerId = new Types.ObjectId(actor.sub);
    else if (actor.role === Role.TEAM_LEADER) {
      const teamIds = (await this.teams.find({ leaderId: new Types.ObjectId(actor.sub), active: true }).select('_id').lean()).map((t) => t._id);
      baseFilter.teamId = { $in: teamIds };
    }

    let userIds: Types.ObjectId[] = [];
    switch (dto.segment) {
      case 'ALL':
        userIds = (await this.users.find({ ...baseFilter }).select('_id').lean()).map((u) => u._id);
        break;
      case 'CUSTOMERS':
        userIds = (await this.users.find({ ...baseFilter, role: Role.CUSTOMER }).select('_id').lean()).map((u) => u._id);
        break;
      case 'OPERATORS':
        userIds = (await this.users.find({ ...baseFilter, role: Role.OPERATOR }).select('_id').lean()).map((u) => u._id);
        break;
      case 'TEAM_LEADERS':
        userIds = (await this.users.find({ ...baseFilter, role: Role.TEAM_LEADER }).select('_id').lean()).map((u) => u._id);
        break;
      case 'MANAGERS':
        userIds = (await this.users.find({ role: Role.MANAGER }).select('_id').lean()).map((u) => u._id);
        break;
      case 'LEVEL':
        if (!dto.levelId) break;
        const accounts = await this.accounts.find({ levelId: new Types.ObjectId(dto.levelId) }).select('userId').lean();
        userIds = accounts.map((a) => a.userId);
        break;
      case 'CUSTOMER':
        userIds = (dto.customerIds ?? []).map((id) => new Types.ObjectId(id));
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
      benefitAmount: row.benefitAmount ? row.benefitAmount.toString() : null,
      benefitCurrency: row.benefitCurrency,
      status: row.status,
      campaignId: row.campaignId ? String(row.campaignId) : null,
      expiresAt: row.expiresAt ?? null,
      claimedAt: row.claimedAt ?? null,
      createdAt: row.createdAt,
    };
  }
}
