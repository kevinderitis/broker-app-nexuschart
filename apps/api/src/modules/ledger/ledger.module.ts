import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { Account, AccountSchema } from '../account-management/account.schema';
import { User, UserSchema } from '../auth/user.schema';
import { Team, TeamSchema } from '../leads/team.schema';
import { LedgerEntry, LedgerEntrySchema } from './ledger-entry.schema';
import { LedgerController } from './ledger.controller';
import { LedgerService } from './ledger.service';

@Module({
  imports: [AuthModule, AuditModule, MongooseModule.forFeature([
    { name: User.name, schema: UserSchema },
    { name: Team.name, schema: TeamSchema },
    { name: Account.name, schema: AccountSchema },
    { name: LedgerEntry.name, schema: LedgerEntrySchema },
  ])],
  controllers: [LedgerController],
  providers: [LedgerService],
  exports: [LedgerService],
})
export class LedgerModule {}
