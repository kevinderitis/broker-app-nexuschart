import { CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { User } from './user.schema';
import { Role } from './roles';
import { ImpersonationSession } from './impersonation-session.schema';
import { ImpersonationClaims } from './impersonation.types';
import { AuditService } from '../audit/audit.service';
import type { DemoClaims } from '../demo-environments/demo.types';

export interface TokenClaims { sub: string; role: Role; ver: number; imp?: ImpersonationClaims; demo?: DemoClaims; }
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): TokenClaims => ctx.switchToHttp().getRequest().user);

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(ImpersonationSession.name) private readonly impersonations: Model<ImpersonationSession>,
    private readonly audit: AuditService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest();
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException();
    try {
      const claims = await this.jwt.verifyAsync<TokenClaims>(token);
      if (claims.demo) throw new UnauthorizedException();

      // Target user (impersonated customer or real user) must remain active with the same token version.
      const active = await this.users.exists({ _id: claims.sub, status: 'ACTIVE', role: claims.role, tokenVersion: claims.ver });
      // A customer whose profile is already created can sign in even without a trading account or assigned operator.
      const pendingCustomer = !active && claims.role === Role.CUSTOMER && await this.users.exists({ _id: claims.sub, status: 'PROVISIONING', role: Role.CUSTOMER, tokenVersion: claims.ver });
      if (!active && !pendingCustomer) throw new UnauthorizedException();

      if (claims.imp) await this.assertActiveImpersonation(claims);
      if (claims.imp) await this.auditImpersonation(request, claims);

      request.user = claims;
      return true;
    } catch (error) {
      if (error instanceof ForbiddenException) throw error;
      throw new UnauthorizedException();
    }
  }

  // Revalidate on every request that the impersonation session and administrator are still active.
  private async assertActiveImpersonation(claims: TokenClaims) {
    const imp = claims.imp!;
    if (!Types.ObjectId.isValid(imp.sessionId)) throw new UnauthorizedException();
    const session = await this.impersonations.findOne({
      _id: new Types.ObjectId(imp.sessionId),
      adminId: new Types.ObjectId(imp.adminId),
      customerId: new Types.ObjectId(claims.sub),
      endedAt: { $exists: false },
      expiresAt: { $gt: new Date() },
      adminTokenVersion: imp.adminVer,
      customerTokenVersion: claims.ver,
    }).select('_id').lean();
    if (!session) throw new UnauthorizedException();
    const admin = await this.users.exists({ _id: new Types.ObjectId(imp.adminId), status: 'ACTIVE', role: imp.adminRole, tokenVersion: imp.adminVer });
    if (!admin) throw new UnauthorizedException();
  }

  private async auditImpersonation(request: { method?: string; originalUrl?: string; url?: string; path?: string }, claims: TokenClaims) {
    const rawUrl = (request.originalUrl ?? request.url ?? request.path ?? '').split('?')[0];
    if (rawUrl.includes('/auth/impersonation/')) return; // do not audit the session management routes themselves
    const method = (request.method ?? 'GET').toUpperCase();
    await this.audit.append({
      actor: claims,
      action: 'impersonation.access',
      resourceType: 'http',
      resourceId: `${method} ${rawUrl}`.slice(0, 500),
      stage: 'SUCCEEDED',
      details: { method, url: rawUrl, impersonationSessionId: claims.imp!.sessionId, impersonatedCustomerId: claims.sub, impersonation: true },
    });
  }

}
