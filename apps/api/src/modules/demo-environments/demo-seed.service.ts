import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { Model, Types } from 'mongoose';
import { Account } from '../account-management/account.schema';
import { AccountManagementService } from '../account-management/account-management.service';
import { AuditActor } from '../audit/audit.service';
import { TokenClaims } from '../auth/jwt-auth.guard';
import { Role } from '../auth/roles';
import { User } from '../auth/user.schema';
import { CommunicationsService } from '../communications/communications.service';
import { CrmService } from '../crm/crm.service';
import { LeadsService } from '../leads/leads.service';
import { LedgerService } from '../ledger/ledger.service';
import { MarketingService } from '../marketing/marketing.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RiskSnapshot } from '../risk/risk.schema';
import { DemoConfigService } from './demo-config.service';

export interface DemoSeedResult { managerId: Types.ObjectId; portalCustomerId: Types.ObjectId; }

@Injectable()
export class DemoSeedService {
  constructor(
    private readonly config: ConfigService,
    private readonly demoConfig: DemoConfigService,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Account.name) private readonly accounts: Model<Account>,
    @InjectModel(RiskSnapshot.name) private readonly snapshots: Model<RiskSnapshot>,
    private readonly leads: LeadsService,
    private readonly accountManagement: AccountManagementService,
    private readonly ledger: LedgerService,
    private readonly crm: CrmService,
    private readonly communications: CommunicationsService,
    private readonly notifications: NotificationsService,
    private readonly marketing: MarketingService,
  ) {}

  // Seeds a deterministic, isolated demo workspace using the real services so ledger,
  // audit, ownership and validation rules stay identical to production behavior.
  async seed(demoSessionId: Types.ObjectId): Promise<DemoSeedResult> {
    const shortId = demoSessionId.toHexString().slice(-8).toUpperCase();
    const suffix = shortId.toLowerCase();
    const managerEmail = `demo.manager.${suffix}@demo.nexuschart.test`;
    const managerPassword = randomBytes(24).toString('base64url');
    const manager = await this.users.create({
      email: managerEmail,
      passwordHash: await bcrypt.hash(managerPassword, 12),
      role: Role.MANAGER,
      status: 'ACTIVE',
      firstName: 'Demo',
      lastName: 'Manager',
      crmStatus: 'QUALIFIED',
      demoSessionId,
    });
    const managerId = manager._id as Types.ObjectId;
    const managerActor = this.actor(managerId, Role.MANAGER, demoSessionId, 'CRM');

    // Staff + team.
    const leader = await this.leads.createStaff({
      email: `demo.leader.${suffix}@demo.nexuschart.test`, temporaryPassword: randomBytes(16).toString('base64url'),
      firstName: 'Demo', lastName: 'Leader', role: 'TEAM_LEADER',
    }, managerActor);
    const operator = await this.leads.createStaff({
      email: `demo.operator.${suffix}@demo.nexuschart.test`, temporaryPassword: randomBytes(16).toString('base64url'),
      firstName: 'Demo', lastName: 'Operator', role: 'OPERATOR',
    }, managerActor);
    const team = await this.leads.createTeam({
      name: `Demo Desk ${shortId}`,
      description: 'Demo workspace team',
      leaderId: leader.id,
      memberIds: [operator.id],
      active: true,
    }, managerActor);

    // Account levels are globally unique by name, so include the demo suffix.
    const starter = await this.accountManagement.createLevel({
      name: `Starter (Demo ${shortId})`, description: 'Demo starter level', priority: 0, badgeColor: '#3b82f6',
      benefits: ['Up to 5 open positions', 'Up to 1:50 leverage'],
      limits: { maxOpenPositions: 5, maxLeverage: 50, marginWarningPercent: 150, marginCallPercent: 100, criticalMarginPercent: 50, stopLossAllowed: true },
      active: true,
    }, managerActor);
    const pro = await this.accountManagement.createLevel({
      name: `Pro (Demo ${shortId})`, description: 'Demo pro level', priority: 1, badgeColor: '#10b981',
      benefits: ['Up to 20 open positions', 'Up to 1:200 leverage'],
      limits: { maxOpenPositions: 20, maxLeverage: 200, marginWarningPercent: 150, marginCallPercent: 100, criticalMarginPercent: 50, stopLossAllowed: true },
      active: true,
    }, managerActor);

    // Two realistic demo customers. The first one is the portal demo identity.
    const portalLead = await this.leads.createLead({
      firstName: 'Alex', lastName: 'Morgan', email: `demo.customer.${suffix}@demo.nexuschart.test`,
      phone: '+1 555 0100', source: 'Demo workspace', description: 'Primary demo customer profile',
      teamId: team.id, ownerId: operator.id,
    }, managerActor);
    const portalCustomerId = new Types.ObjectId(portalLead.id);
    const portalCustomer = await this.accountManagement.createCustomerAccount(portalLead.id, { levelId: starter.id, currency: 'USD' }, managerActor);
    const portalAccountId = portalCustomer.account?.id;

    const secondLead = await this.leads.createLead({
      firstName: 'Jordan', lastName: 'Lee', email: `demo.second.${suffix}@demo.nexuschart.test`,
      phone: '+1 555 0101', source: 'Demo workspace', description: 'Secondary demo customer profile',
      teamId: team.id, ownerId: operator.id,
    }, managerActor);
    const secondCustomer = await this.accountManagement.createCustomerAccount(secondLead.id, { levelId: pro.id, currency: 'USD' }, managerActor);
    const secondAccountId = secondCustomer.account?.id;

    if (!portalAccountId || !secondAccountId) throw new Error('Demo account seeding failed');

    // Simulated balances, appended through the real immutable ledger service.
    await this.ledger.createMovement(portalAccountId, 'DEPOSIT', { amount: '25000', reason: 'Demo starting balance' }, `demo-seed-deposit-${suffix}-a`, managerActor);
    await this.ledger.createMovement(secondAccountId, 'DEPOSIT', { amount: '10000', reason: 'Demo starting balance' }, `demo-seed-deposit-${suffix}-b`, managerActor);

    // CRM note and a welcome support conversation.
    await this.crm.addNote(portalLead.id, { body: 'Demo workspace prepared. Use this environment to explore NexusChart safely.' }, managerActor);
    const customerActor = this.actor(portalCustomerId, Role.CUSTOMER, demoSessionId, 'PORTAL');
    const operatorActor = this.actor(new Types.ObjectId(operator.id), Role.OPERATOR, demoSessionId, 'CRM');
    const conversation = await this.communications.createConversation(portalLead.id, 'Welcome to your demo workspace', operatorActor);
    await this.communications.sendMessage(conversation.id, operatorActor, 'Welcome to your NexusChart demo. Explore positions, ledger movements and account settings here.', false);
    await this.communications.sendMessage(conversation.id, customerActor, 'Thanks! Ready to explore.', false);

    // Demo notifications stay inside the demo workspace only.
    await this.notifications.notify(portalCustomerId, { type: 'SYSTEM', title: 'Welcome to your demo account', body: 'This is an isolated demo environment with simulated funds.', action: 'account', actionUrl: '' });
    await this.notifications.notify(managerId, { type: 'SYSTEM', title: 'Demo workspace ready', body: 'Seeded customers, accounts and ledger history are ready for review.', action: 'customers', actionUrl: '' });
    await this.notifications.notifyCrm(portalCustomerId, { type: 'INFO', title: 'New demo customer', body: 'A demo customer account was provisioned.' });

    // Promo banner visible only in this demo portal.
    await this.marketing.create({
      title: 'Demo markets', subtitle: 'Explore the workspace with simulated funds', eyebrow: 'DEMO MODE',
      assetSymbol: 'BTC', ctaLabel: 'Explore markets', priority: 1, active: true,
    }, managerActor);

    // Initial risk snapshots (same shape the risk service persists). Upsert keeps seeding idempotent.
    const portalAccount = await this.accounts.findOne({ _id: portalAccountId, demoSessionId }).lean();
    const secondAccount = await this.accounts.findOne({ _id: secondAccountId, demoSessionId }).lean();
    const now = new Date();
    if (portalAccount) await this.snapshots.updateOne(
      { accountId: portalAccount._id },
      { $set: { accountId: portalAccount._id, demoSessionId, customerId: portalCustomerId, status: 'HEALTHY', equity: portalAccount.balance, usedMargin: '0', freeMargin: portalAccount.balance, marginLevelPercent: null, calculatedAt: now } },
      { upsert: true },
    );
    if (secondAccount) await this.snapshots.updateOne(
      { accountId: secondAccount._id },
      { $set: { accountId: secondAccount._id, demoSessionId, customerId: new Types.ObjectId(secondLead.id), status: 'HEALTHY', equity: secondAccount.balance, usedMargin: '0', freeMargin: secondAccount.balance, marginLevelPercent: null, calculatedAt: now } },
      { upsert: true },
    );

    return { managerId, portalCustomerId };
  }

  private actor(sub: Types.ObjectId, role: Role, demoSessionId: Types.ObjectId, kind: 'CRM' | 'PORTAL'): TokenClaims & AuditActor {
    const demoId = demoSessionId.toHexString();
    return { sub: sub.toHexString(), role, ver: 0, demo: { demoSessionId: demoId, sessionId: 'seed', kind } };
  }
}
