import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Account } from '../account-management/account.schema';
import { User } from '../auth/user.schema';
import { Role } from '../auth/roles';
import { Team } from '../leads/team.schema';
import { Position } from '../positions/position.schema';
import { RiskAlert, RiskSnapshot } from '../risk/risk.schema';
import { LedgerEntry } from '../ledger/ledger-entry.schema';
import { demoScope, type DemoScopedActor } from '../demo-environments/demo-scope';

@Injectable()
export class OperationsService {
  constructor(
    @InjectModel(Account.name) private readonly accounts: Model<Account>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Team.name) private readonly teams: Model<Team>,
    @InjectModel(Position.name) private readonly positions: Model<Position>,
    @InjectModel(RiskSnapshot.name) private readonly snapshots: Model<RiskSnapshot>,
    @InjectModel(RiskAlert.name) private readonly alerts: Model<RiskAlert>,
    @InjectModel(LedgerEntry.name) private readonly ledger: Model<LedgerEntry>,
  ) {}

  async summary(actor: { sub: string; role: Role } & DemoScopedActor) {
    const customerIds = await this.visibleCustomers(actor);
    const accountFilter: Record<string, unknown> = { ...demoScope(actor) };
    if (customerIds) accountFilter.userId = { $in: customerIds };

    const accounts = await this.accounts.find(accountFilter).select('_id userId balance status accountNumber currency').lean();
    const accountIds = accounts.map((account) => account._id);

    const [openPositions, closedPositions, riskSnapshots, recentAlerts, recentEntries] = await Promise.all([
      this.positions.countDocuments({ accountId: { $in: accountIds }, status: 'OPEN', ...demoScope(actor) }),
      this.positions.countDocuments({ accountId: { $in: accountIds }, status: 'CLOSED', ...demoScope(actor) }),
      this.snapshots.find({ accountId: { $in: accountIds }, ...demoScope(actor) }).lean(),
      this.alerts.find({ accountId: { $in: accountIds }, ...demoScope(actor) }).populate('accountId', 'accountNumber currency').populate('customerId', 'email firstName lastName').sort({ occurredAt: -1 }).limit(8).lean(),
      this.ledger.find({ accountId: { $in: accountIds }, ...demoScope(actor) }).sort({ createdAt: -1 }).limit(10).lean(),
    ]);

    const customers = customerIds ? customerIds.length : await this.users.countDocuments({ role: Role.CUSTOMER, ...demoScope(actor) });
    const activeCustomers = customerIds
      ? await this.users.countDocuments({ _id: { $in: customerIds }, status: 'ACTIVE', ...demoScope(actor) })
      : await this.users.countDocuments({ role: Role.CUSTOMER, status: 'ACTIVE', ...demoScope(actor) });
    const suspendedCustomers = customerIds
      ? await this.users.countDocuments({ _id: { $in: customerIds }, status: 'SUSPENDED', ...demoScope(actor) })
      : await this.users.countDocuments({ role: Role.CUSTOMER, status: 'SUSPENDED', ...demoScope(actor) });

    const totalBalance = accounts.reduce((sum, account) => sum + Number(account.balance?.toString?.() ?? 0), 0);
    const activeAccounts = accounts.filter((account) => account.status === 'ACTIVE').length;
    const marginCalls = riskSnapshots.filter((snapshot) => snapshot.status === 'MARGIN_CALL' || snapshot.status === 'CRITICAL_MARGIN').length;
    const marginWarnings = riskSnapshots.filter((snapshot) => snapshot.status === 'MARGIN_WARNING').length;

    return {
      scope: actor.role,
      customers: { total: customers, active: activeCustomers, suspended: suspendedCustomers },
      accounts: { total: accounts.length, active: activeAccounts },
      totalBalance,
      positions: { open: openPositions, closed: closedPositions },
      risk: { marginWarnings, marginCalls, alerts: riskSnapshots.length },
      recentAlerts: recentAlerts.map((row: any) => ({
        id: String(row._id),
        previousStatus: row.previousStatus,
        status: row.status,
        occurredAt: row.occurredAt,
        accountNumber: (row.accountId && typeof row.accountId === 'object' ? (row.accountId as any).accountNumber : null) ?? null,
        customer: (row.customerId && typeof row.customerId === 'object') ? { id: String(row.customerId._id), firstName: row.customerId.firstName, lastName: row.customerId.lastName, email: row.customerId.email } : null,
      })),
      recentMovements: recentEntries.map((entry) => ({
        id: String(entry._id),
        type: entry.type,
        direction: entry.direction,
        amount: entry.amount.toString(),
        balanceAfter: entry.balanceAfter.toString(),
        currency: entry.currency,
        reason: entry.reason,
        createdAt: (entry as unknown as Record<string, unknown>).createdAt as Date,
        accountId: String(entry.accountId),
      })),
    };
  }

  private async visibleCustomers(actor: { sub: string; role: Role } & DemoScopedActor): Promise<Types.ObjectId[] | null> {
    if (actor.role === Role.MANAGER) return null;
    if (actor.role === Role.OPERATOR) {
      return (await this.users.find({ role: Role.CUSTOMER, ownerId: new Types.ObjectId(actor.sub), ...demoScope(actor) }).select('_id').lean()).map((row) => row._id);
    }
    const teamIds = (await this.teams.find({ leaderId: new Types.ObjectId(actor.sub), active: true, ...demoScope(actor) }).select('_id').lean()).map((team) => team._id);
    return (await this.users.find({ role: Role.CUSTOMER, teamId: { $in: teamIds }, ...demoScope(actor) }).select('_id').lean()).map((row) => row._id);
  }
}
