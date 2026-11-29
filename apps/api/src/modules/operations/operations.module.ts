import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Account, AccountSchema } from '../account-management/account.schema';
import { User, UserSchema } from '../auth/user.schema';
import { Team, TeamSchema } from '../leads/team.schema';
import { Position, PositionSchema } from '../positions/position.schema';
import { RiskAlert, RiskAlertSchema, RiskSnapshot, RiskSnapshotSchema } from '../risk/risk.schema';
import { LedgerEntry, LedgerEntrySchema } from '../ledger/ledger-entry.schema';
import { AuthModule } from '../auth/auth.module';
import { OperationsController } from './operations.controller';
import { OperationsService } from './operations.service';

@Module({
  imports: [AuthModule, MongooseModule.forFeature([
    { name: Account.name, schema: AccountSchema },
    { name: User.name, schema: UserSchema },
    { name: Team.name, schema: TeamSchema },
    { name: Position.name, schema: PositionSchema },
    { name: RiskSnapshot.name, schema: RiskSnapshotSchema },
    { name: RiskAlert.name, schema: RiskAlertSchema },
    { name: LedgerEntry.name, schema: LedgerEntrySchema },
  ])],
  controllers: [OperationsController],
  providers: [OperationsService],
})
export class OperationsModule {}
