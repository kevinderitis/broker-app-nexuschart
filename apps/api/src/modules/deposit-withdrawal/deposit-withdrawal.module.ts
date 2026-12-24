import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Account, AccountSchema } from '../account-management/account.schema';
import { LedgerEntry, LedgerEntrySchema } from '../ledger/ledger-entry.schema';
import { User, UserSchema } from '../auth/user.schema';
import { Team, TeamSchema } from '../leads/team.schema';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { LedgerModule } from '../ledger/ledger.module';
import { DepositWithdrawalRequest, DepositWithdrawalRequestSchema } from './deposit-withdrawal.schema';
import { DepositWithdrawalController } from './deposit-withdrawal.controller';
import { DepositWithdrawalService } from './deposit-withdrawal.service';

@Module({
  imports: [
    AuthModule,
    AuditModule,
    LedgerModule,
    MongooseModule.forFeature([
      { name: DepositWithdrawalRequest.name, schema: DepositWithdrawalRequestSchema },
      { name: Account.name, schema: AccountSchema },
      { name: LedgerEntry.name, schema: LedgerEntrySchema },
      { name: User.name, schema: UserSchema },
      { name: Team.name, schema: TeamSchema },
    ]),
  ],
  controllers: [DepositWithdrawalController],
  providers: [DepositWithdrawalService],
  exports: [DepositWithdrawalService],
})
export class DepositWithdrawalModule {}
