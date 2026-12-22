import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Account, AccountSchema } from '../account-management/account.schema';
import { AccountManagementModule } from '../account-management/account-management.module';
import { AuditModule } from '../audit/audit.module';
import { User, UserSchema } from '../auth/user.schema';
import { CommunicationsModule } from '../communications/communications.module';
import { CrmModule } from '../crm/crm.module';
import { LeadsModule } from '../leads/leads.module';
import { LedgerModule } from '../ledger/ledger.module';
import { MarketingModule } from '../marketing/marketing.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RiskSnapshot, RiskSnapshotSchema } from '../risk/risk.schema';
import { DemoAccessController } from './demo-access.controller';
import { DemoAccessService } from './demo-access.service';
import { DemoAdminController } from './demo-admin.controller';
import { DemoAdminService } from './demo-admin.service';
import { DemoCleanupService } from './demo-cleanup.service';
import { DemoCoreModule } from './demo-core.module';
import { DemoSeedService } from './demo-seed.service';
import { DemoAccessSession, DemoAccessSessionSchema } from './demo-access-session.schema';
import { DemoLink, DemoLinkSchema } from './demo-link.schema';
import { DemoSession, DemoSessionSchema } from './demo-session.schema';

@Module({
  imports: [
    DemoCoreModule,
    AuditModule,
    LeadsModule,
    AccountManagementModule,
    LedgerModule,
    CrmModule,
    CommunicationsModule,
    NotificationsModule,
    MarketingModule,
    MongooseModule.forFeature([
      { name: DemoSession.name, schema: DemoSessionSchema },
      { name: DemoLink.name, schema: DemoLinkSchema },
      { name: DemoAccessSession.name, schema: DemoAccessSessionSchema },
      { name: User.name, schema: UserSchema },
      { name: Account.name, schema: AccountSchema },
      { name: RiskSnapshot.name, schema: RiskSnapshotSchema },
    ]),
  ],
  controllers: [DemoAccessController, DemoAdminController],
  providers: [DemoSeedService, DemoCleanupService, DemoAdminService, DemoAccessService],
  exports: [DemoCleanupService],
})
export class DemoEnvironmentsModule {}
