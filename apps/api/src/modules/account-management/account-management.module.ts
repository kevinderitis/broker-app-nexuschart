import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from '../auth/user.schema';
import { Account, AccountSchema } from './account.schema';
import { AccountLevel, AccountLevelSchema } from './account-level.schema';
import { AccountManagementController } from './account-management.controller';
import { AccountManagementService } from './account-management.service';
import { AuditModule } from '../audit/audit.module';
import { Team, TeamSchema } from '../leads/team.schema';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule, AuditModule, MongooseModule.forFeature([
    { name: User.name, schema: UserSchema },
    { name: Account.name, schema: AccountSchema },
    { name: AccountLevel.name, schema: AccountLevelSchema },
    { name: Team.name, schema: TeamSchema },
  ])],
  controllers: [AccountManagementController],
  providers: [AccountManagementService],
  exports: [AccountManagementService],
})
export class AccountManagementModule {}
