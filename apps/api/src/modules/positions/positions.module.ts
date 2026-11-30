import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { MarketDataModule } from '../market-data/market-data.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { LedgerModule } from '../ledger/ledger.module';
import { CommunicationsModule } from '../communications/communications.module';
import { RiskModule } from '../risk/risk.module';
import { Account, AccountSchema } from '../account-management/account.schema';
import { AccountLevel, AccountLevelSchema } from '../account-management/account-level.schema';
import { User, UserSchema } from '../auth/user.schema';
import { Team, TeamSchema } from '../leads/team.schema';
import { AuditModule } from '../audit/audit.module';
import { AuditEvent, AuditEventSchema } from '../audit/audit-event.schema';
import { Position, PositionSchema } from './position.schema';
import { PositionsController } from './positions.controller';
import { PositionsService } from './positions.service';

@Module({
  imports: [AuthModule, AuditModule, MarketDataModule, NotificationsModule, LedgerModule, CommunicationsModule, RiskModule, MongooseModule.forFeature([
    { name: Position.name, schema: PositionSchema },
    { name: AuditEvent.name, schema: AuditEventSchema },
    { name: Account.name, schema: AccountSchema },
    { name: AccountLevel.name, schema: AccountLevelSchema },
    { name: User.name, schema: UserSchema },
    { name: Team.name, schema: TeamSchema },
  ])],
  controllers: [PositionsController],
  providers: [PositionsService],
})
export class PositionsModule {}
