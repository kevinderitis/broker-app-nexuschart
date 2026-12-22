import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from './user.schema';
import { RefreshSession, RefreshSessionSchema } from './refresh-session.schema';
import { ImpersonationSessionModule } from './impersonation-session.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';
import { ImpersonationController, ImpersonationAuthController } from './impersonation.controller';
import { ImpersonationService } from './impersonation.service';
import { AuditModule } from '../audit/audit.module';
import { DemoCoreModule } from '../demo-environments/demo-core.module';
import { SessionAuthGuard } from './session-auth.guard';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: RefreshSession.name, schema: RefreshSessionSchema },
    ]),
    JwtModule.registerAsync({ global: true, inject: [ConfigService], useFactory: (config: ConfigService) => ({
      secret: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      signOptions: { expiresIn: config.get<string>('JWT_ACCESS_TTL', '10m') as `${number}${'s'|'m'|'h'|'d'}` },
    }) }),
    AuditModule,
    ImpersonationSessionModule,
    DemoCoreModule,
  ],
  controllers: [AuthController, ImpersonationController, ImpersonationAuthController],
  providers: [AuthService, JwtAuthGuard, RolesGuard, SessionAuthGuard, ImpersonationService],
  exports: [AuthService, JwtAuthGuard, RolesGuard, SessionAuthGuard, ImpersonationService, AuditModule],
})
export class AuthModule {}
