import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { Account, AccountSchema } from '../account-management/account.schema';
import { AccountLevel, AccountLevelSchema } from '../account-management/account-level.schema';
import { Position, PositionSchema } from '../positions/position.schema';
import { User, UserSchema } from '../auth/user.schema';
import { Team, TeamSchema } from '../leads/team.schema';
import { RiskAlert, RiskAlertSchema, RiskSnapshot, RiskSnapshotSchema } from './risk.schema';
import { RiskController } from './risk.controller';
import { RiskService } from './risk.service';

@Module({
  imports: [AuthModule, MongooseModule.forFeature([
    { name: Account.name, schema: AccountSchema },
    { name: AccountLevel.name, schema: AccountLevelSchema },
    { name: Position.name, schema: PositionSchema },
    { name: User.name, schema: UserSchema },
    { name: Team.name, schema: TeamSchema },
    { name: RiskSnapshot.name, schema: RiskSnapshotSchema },
    { name: RiskAlert.name, schema: RiskAlertSchema },
  ])],
  controllers: [RiskController],
  providers: [RiskService],
})
export class RiskModule {}
