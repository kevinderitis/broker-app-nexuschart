import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { resolve } from 'node:path';
import { AuthModule } from './auth/auth.module';
import { HealthModule } from './health/health.module';
import { AccountManagementModule } from './account-management/account-management.module';
import { LedgerModule } from './ledger/ledger.module';
import { CrmModule } from './crm/crm.module';
import { LeadsModule } from './leads/leads.module';
import { PositionsModule } from './positions/positions.module';
import { RiskModule } from './risk/risk.module';
import { MarketDataModule } from './market-data/market-data.module';
import { OperationsModule } from './operations/operations.module';
import { CommunicationsModule } from './communications/communications.module';
import { NotificationsModule } from './notifications/notifications.module';
import { MarketingModule } from './marketing/marketing.module';
import { DemoEnvironmentsModule } from './demo-environments/demo-environments.module';
import { DepositWithdrawalModule } from './deposit-withdrawal/deposit-withdrawal.module';
import { validateEnv } from './demo-environments/demo.config';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      envFilePath: [
        resolve(__dirname, '../../../.env'),
        resolve(__dirname, '../../../../.env'),
      ],
    }),
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        uri: config.get<string>('MONGODB_URI') ?? 'mongodb://127.0.0.1:27017/nexuschart',
      }),
    }),
    AuthModule,
    AccountManagementModule,
    LedgerModule,
    CrmModule,
    LeadsModule,
    PositionsModule,
    RiskModule,
    MarketDataModule,
    OperationsModule,
    CommunicationsModule,
    NotificationsModule,
    MarketingModule,
    DemoEnvironmentsModule,
    DepositWithdrawalModule,
    HealthModule,
  ],
})
export class AppModule {}
