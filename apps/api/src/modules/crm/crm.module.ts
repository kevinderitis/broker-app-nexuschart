import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Account, AccountSchema } from '../account-management/account.schema';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { User, UserSchema } from '../auth/user.schema';
import { CrmController } from './crm.controller';
import { CrmService } from './crm.service';
import { CustomerNote, CustomerNoteSchema } from './customer-note.schema';
import { Team, TeamSchema } from '../leads/team.schema';

@Module({
  imports: [AuthModule, AuditModule, MongooseModule.forFeature([
    { name: User.name, schema: UserSchema },
    { name: Account.name, schema: AccountSchema },
    { name: CustomerNote.name, schema: CustomerNoteSchema },
    { name: Team.name, schema: TeamSchema },
  ])],
  controllers: [CrmController],
  providers: [CrmService],
  exports: [CrmService],
})
export class CrmModule {}
