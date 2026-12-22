import { Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Account } from '../account-management/account.schema';
import { AccountLevel } from '../account-management/account-level.schema';
import { Role } from '../auth/roles';
import { User } from '../auth/user.schema';
import { Team } from '../leads/team.schema';
import { Position } from '../positions/position.schema';
import { RiskQueryDto } from './risk.dto';
import { RiskAlert, RiskSnapshot, RiskStatus } from './risk.schema';
import { demoIdScope, demoScope, type DemoScopedActor } from '../demo-environments/demo-scope';

const DEFAULT_THRESHOLDS = { marginWarningPercent: 150, marginCallPercent: 100, criticalMarginPercent: 50 };
const SCALE = 100_000_000n;
type RiskMetrics = { customerId: Types.ObjectId; equity: string; usedMargin: string; freeMargin: string; marginLevelPercent: string | null; calculatedAt: Date };

@Injectable()
export class RiskService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RiskService.name);
  private monitor?: ReturnType<typeof setInterval>;
  private monitoring = false;

  constructor(
    @InjectModel(Account.name) private readonly accounts: Model<Account>,
    @InjectModel(AccountLevel.name) private readonly levels: Model<AccountLevel>,
    @InjectModel(Position.name) private readonly positions: Model<Position>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Team.name) private readonly teams: Model<Team>,
    @InjectModel(RiskSnapshot.name) private readonly snapshots: Model<RiskSnapshot>,
    @InjectModel(RiskAlert.name) private readonly alerts: Model<RiskAlert>,
  ) {}

  onModuleInit() {
    void this.refreshAll().catch((error: unknown) => this.logger.error('Initial risk refresh failed', error instanceof Error ? error.stack : undefined));
    this.monitor = setInterval(() => {
      void this.refreshAll().catch((error: unknown) => this.logger.error('Risk refresh failed', error instanceof Error ? error.stack : undefined));
    }, 60_000);
    this.monitor.unref?.();
  }

  onModuleDestroy() {
    if (this.monitor) clearInterval(this.monitor);
  }

  private async refreshAll() {
    if (this.monitoring) return;
    this.monitoring = true;
    try {
      const accounts = await this.accounts.find({ status: 'ACTIVE' }).lean();
      for (let index = 0; index < accounts.length; index += 20) {
        await Promise.all(accounts.slice(index, index + 20).map((account) => this.calculate(account as Record<string, any>)));
      }
    } finally {
      this.monitoring = false;
    }
  }

  async listAccounts(query: RiskQueryDto, actor: { sub: string; role: Role } & DemoScopedActor) {
    const customerIds = await this.visibleCustomers(actor);
    const filter: Record<string, unknown> = { status: 'ACTIVE', ...demoScope(actor) };
    if (customerIds) filter.userId = { $in: customerIds };
    const accounts = await this.accounts.find(filter).sort({ accountNumber: 1 }).lean();
    const userIds = [...new Set(accounts.map((account) => String(account.userId)))];
    const users = userIds.length
      ? await this.users.find({ _id: { $in: userIds.map((id) => new Types.ObjectId(id)) }, ...demoScope(actor) }).select('_id email firstName lastName').lean()
      : [];
    const userById = new Map(users.map((user) => [String(user._id), user]));
    const calculated = await Promise.all(accounts.map((account) => this.calculate(account as Record<string, any>)));
    const enriched = calculated.map((row) => {
      const user = userById.get(row.customer.id);
      return { ...row, customer: { id: row.customer.id, email: user?.email ?? null, firstName: user?.firstName ?? null, lastName: user?.lastName ?? null } };
    });
    const filtered = query.status ? enriched.filter((row) => row.status === query.status) : enriched;
    const start = (query.page - 1) * query.pageSize;
    return { items: filtered.slice(start, start + query.pageSize), page: query.page, pageSize: query.pageSize, total: filtered.length, pages: Math.ceil(filtered.length / query.pageSize) };
  }

  async getOwn(customerId: string, actor?: { sub: string; role: Role } & DemoScopedActor) {
    const account = await this.accounts.findOne({ userId: new Types.ObjectId(customerId), ...demoScope(actor) }).lean();
    if (!account) throw new NotFoundException('No account associated with this customer was found');
    return this.calculate(account as Record<string, any>);
  }

  async listAlerts(query: RiskQueryDto, actor: { sub: string; role: Role } & DemoScopedActor) {
    await this.listAccounts({ page: 1, pageSize: 100 }, actor);
    const customerIds = await this.visibleCustomers(actor);
    const filter: Record<string, unknown> = { ...demoScope(actor) };
    if (customerIds) filter.customerId = { $in: customerIds };
    if (query.status) filter.status = query.status;
    const [rows, total] = await Promise.all([
      this.alerts.find(filter).populate('accountId', 'accountNumber currency').populate('customerId', 'email firstName lastName').sort({ occurredAt: -1 }).skip((query.page - 1) * query.pageSize).limit(query.pageSize).lean(),
      this.alerts.countDocuments(filter),
    ]);
    return { items: rows.map((row) => this.alertView(row as Record<string, any>)), page: query.page, pageSize: query.pageSize, total, pages: Math.ceil(total / query.pageSize) };
  }

  async listOwnAlerts(query: RiskQueryDto, customerId: string, actor?: { sub: string; role: Role } & DemoScopedActor) {
    await this.getOwn(customerId, actor);
    const filter: Record<string, unknown> = { customerId: new Types.ObjectId(customerId), ...demoScope(actor) };
    if (query.status) filter.status = query.status;
    const [rows, total] = await Promise.all([
      this.alerts.find(filter).populate('accountId', 'accountNumber currency').sort({ occurredAt: -1 }).skip((query.page - 1) * query.pageSize).limit(query.pageSize).lean(),
      this.alerts.countDocuments(filter),
    ]);
    return { items: rows.map((row) => this.alertView(row as Record<string, any>)), page: query.page, pageSize: query.pageSize, total, pages: Math.ceil(total / query.pageSize) };
  }

  private async calculate(account: Record<string, any>) {
    const [level, openPositions] = await Promise.all([
      account.levelId ? this.levels.findOne({ _id: account.levelId, ...demoIdScope(account.demoSessionId ?? null) }).lean() : Promise.resolve(null),
      this.positions.find({ accountId: account._id, status: 'OPEN', ...demoIdScope(account.demoSessionId ?? null) }).lean(),
    ]);
    let pnl = 0n, usedMargin = 0n;
    for (const position of openPositions as Array<Record<string, any>>) {
      const entry = decimalScaled(position.entryPrice?.toString() ?? '0');
      const mark = decimalScaled(position.currentPrice?.toString() ?? '0');
      const volume = decimalScaled(position.volume?.toString() ?? '0');
      const leverage = decimalScaled(position.leverage?.toString() ?? '1');
      const direction = position.side === 'LONG' ? 1n : -1n;
      pnl += ((mark - entry) * volume / SCALE) * direction;
      if (leverage > 0n) usedMargin += volume * mark / leverage;
    }
    const equity = decimalScaled(account.balance?.toString() ?? '0') + pnl;
    const freeMargin = equity - usedMargin;
    const marginLevelScaled = usedMargin > 0n ? equity * 100n * SCALE / usedMargin : null;
    const limits = account.individualLimits ?? {};
    const levelLimits = level?.limits ?? {};
    const thresholds = {
      marginWarningPercent: Number(limits.marginWarningPercent ?? levelLimits.marginWarningPercent ?? DEFAULT_THRESHOLDS.marginWarningPercent),
      marginCallPercent: Number(limits.marginCallPercent ?? levelLimits.marginCallPercent ?? DEFAULT_THRESHOLDS.marginCallPercent),
      criticalMarginPercent: Number(limits.criticalMarginPercent ?? levelLimits.criticalMarginPercent ?? DEFAULT_THRESHOLDS.criticalMarginPercent),
    };
    const status = classify(marginLevelScaled, thresholds);
    const calculatedAt = new Date();
    const metrics: RiskMetrics = { customerId: new Types.ObjectId(account.userId), equity: decimalString(equity), usedMargin: decimalString(usedMargin), freeMargin: decimalString(freeMargin), marginLevelPercent: marginLevelScaled === null ? null : decimalString(marginLevelScaled), calculatedAt };
    await this.recordTransition(account._id, status, metrics, account.demoSessionId ?? null);
    return {
      accountId: String(account._id), accountNumber: account.accountNumber, currency: account.currency,
      customer: { id: String(account.userId) }, status, equity: decimalString(equity), balance: account.balance?.toString() ?? '0',
      usedMargin: decimalString(usedMargin), freeMargin: decimalString(freeMargin), marginLevelPercent: marginLevelScaled === null ? null : decimalString(marginLevelScaled),
      openPositions: openPositions.length, thresholds, calculatedAt,
    };
  }

  private async recordTransition(accountId: Types.ObjectId, nextStatus: RiskStatus, metrics: RiskMetrics, demoSessionId: Types.ObjectId | null) {
    const scope = { demoSessionId };
    try {
      await this.snapshots.updateOne({ accountId, ...scope }, { $setOnInsert: { accountId, demoSessionId, customerId: metrics.customerId, status: 'HEALTHY', equity: metrics.equity, usedMargin: metrics.usedMargin, freeMargin: metrics.freeMargin, marginLevelPercent: metrics.marginLevelPercent, calculatedAt: metrics.calculatedAt } }, { upsert: true });
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
    const existing = await this.snapshots.findOne({ accountId, ...scope }).lean();
    if (!existing) return;
    if (existing.status !== nextStatus) {
      const transitioned = await this.snapshots.findOneAndUpdate({ accountId, status: existing.status, ...scope }, { $set: { ...metrics, status: nextStatus } }, { returnDocument: 'after' }).lean();
      if (transitioned) await this.alerts.create({ accountId, demoSessionId, customerId: metrics.customerId, previousStatus: existing.status, status: nextStatus, equity: metrics.equity, usedMargin: metrics.usedMargin, freeMargin: metrics.freeMargin, marginLevelPercent: metrics.marginLevelPercent });
      return;
    }
    await this.snapshots.updateOne({ accountId, status: existing.status, ...scope }, { $set: metrics });
  }

  private async visibleCustomers(actor: { sub: string; role: Role } & DemoScopedActor): Promise<Types.ObjectId[] | null> {
    if (actor.role === Role.MANAGER) return null;
    if (actor.role === Role.OPERATOR) return (await this.users.find({ role: Role.CUSTOMER, ownerId: new Types.ObjectId(actor.sub), ...demoScope(actor) }).select('_id').lean()).map((row) => row._id);
    const teamIds = (await this.teams.find({ leaderId: new Types.ObjectId(actor.sub), active: true, ...demoScope(actor) }).select('_id').lean()).map((team) => team._id);
    return (await this.users.find({ role: Role.CUSTOMER, teamId: { $in: teamIds }, ...demoScope(actor) }).select('_id').lean()).map((row) => row._id);
  }

  private alertView(row: Record<string, any>) {
    const account = row.accountId && typeof row.accountId === 'object' ? row.accountId : null;
    const customer = row.customerId && typeof row.customerId === 'object' ? row.customerId : null;
    return { id: String(row._id), accountId: String(account?._id ?? row.accountId), accountNumber: account?.accountNumber ?? null, currency: account?.currency ?? null, customer: customer ? { id: String(customer._id), email: customer.email, firstName: customer.firstName, lastName: customer.lastName } : null, previousStatus: row.previousStatus, status: row.status, equity: row.equity.toString(), usedMargin: row.usedMargin.toString(), freeMargin: row.freeMargin.toString(), marginLevelPercent: row.marginLevelPercent?.toString() ?? null, occurredAt: row.occurredAt };
  }
}

function classify(level: bigint | null, thresholds: { marginWarningPercent: number; marginCallPercent: number; criticalMarginPercent: number }): RiskStatus {
  if (level === null) return 'HEALTHY';
  if (level <= decimalScaled(String(thresholds.criticalMarginPercent))) return 'CRITICAL_MARGIN';
  if (level <= decimalScaled(String(thresholds.marginCallPercent))) return 'MARGIN_CALL';
  if (level <= decimalScaled(String(thresholds.marginWarningPercent))) return 'MARGIN_WARNING';
  return 'HEALTHY';
}

function decimalScaled(value: string): bigint {
  const negative = value.startsWith('-');
  const unsigned = value.replace('-', '');
  const [mantissa, exponentText] = unsigned.toLowerCase().split('e');
  const exponent = exponentText ? Number(exponentText) : 0;
  const [wholePart, fractionPart = ''] = mantissa.split('.');
  const digits = `${wholePart}${fractionPart}`;
  const decimalPosition = wholePart.length + exponent;
  const whole = decimalPosition <= 0 ? '0' : digits.slice(0, decimalPosition) || '0';
  const fraction = decimalPosition <= 0 ? `${'0'.repeat(-decimalPosition)}${digits}` : digits.slice(decimalPosition);
  const scaled = BigInt(whole) * SCALE + BigInt(fraction.padEnd(8, '0').slice(0, 8) || '0');
  return negative ? -scaled : scaled;
}

function decimalString(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  return `${negative ? '-' : ''}${absolute / SCALE}.${(absolute % SCALE).toString().padStart(8, '0')}`;
}
