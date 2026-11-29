import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from './auth/auth.module';
import { HealthModule } from './health/health.module';
import { AccountManagementModule } from './account-management/account-management.module';
import { LedgerModule } from './ledger/ledger.module';
import { CrmModule } from './crm/crm.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', 'apps/api/.env'] }),
    MongooseModule.forRoot(process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/nexuschart'),
    AuthModule,
    AccountManagementModule,
    LedgerModule,
    CrmModule,
    HealthModule,
  ],
})
export class AppModule {}
