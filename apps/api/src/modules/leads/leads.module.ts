import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { Account, AccountSchema } from '../account-management/account.schema';
import { AccountLevel, AccountLevelSchema } from '../account-management/account-level.schema';
import { User, UserSchema } from '../auth/user.schema';
import { LeadsController } from './leads.controller';
import { LeadsService } from './leads.service';
import { Team, TeamSchema } from './team.schema';

@Module({
  imports: [AuthModule, AuditModule, MongooseModule.forFeature([
    { name: User.name, schema: UserSchema },
    { name: Team.name, schema: TeamSchema },
    { name: Account.name, schema: AccountSchema },
    { name: AccountLevel.name, schema: AccountLevelSchema },
  ])],
  controllers: [LeadsController],
  providers: [LeadsService],
  exports: [LeadsService],
})
export class LeadsModule {}
