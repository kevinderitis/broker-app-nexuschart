import { CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { User } from './user.schema';
import { Role } from './roles';
import { ImpersonationSession } from './impersonation-session.schema';
import { ImpersonationClaims, IMPERSONATION_READ_ONLY_MESSAGE } from './impersonation.types';
import { AuditService } from '../audit/audit.service';

export interface TokenClaims { sub: string; role: Role; ver: number; imp?: ImpersonationClaims; }
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): TokenClaims => ctx.switchToHttp().getRequest().user);

// Rutas que una sesión de impersonación (solo lectura) puede invocar con métodos no-GET.
const IMPERSONATION_WRITE_ALLOWLIST = [
  '/auth/impersonation/end',
];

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

      // Usuario objetivo (cliente impersonado o usuario real) debe seguir activo con la misma versión de token.
      const active = await this.users.exists({ _id: claims.sub, status: 'ACTIVE', role: claims.role, tokenVersion: claims.ver });
      if (!active) throw new UnauthorizedException();

      if (claims.imp) await this.assertActiveImpersonation(claims);
      this.assertReadOnly(request, claims);
      if (claims.imp) await this.auditImpersonation(request, claims);

      request.user = claims;
      return true;
    } catch (error) {
      if (error instanceof ForbiddenException) throw error;
      throw new UnauthorizedException();
    }
  }

  // Revalidar en cada request que la sesión de impersonación sigue activa y el administrador sigue activo.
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
    if (rawUrl.includes('/auth/impersonation/')) return; // no auditar las propias rutas de gestión de la sesión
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

  // Sesión de impersonación = solo lectura. Bloquear toda operación mutante salvo fin explícito.
  private assertReadOnly(request: { method?: string; originalUrl?: string; url?: string; baseUrl?: string; path?: string }, claims: TokenClaims) {
    if (!claims.imp) return;
    const method = (request.method ?? 'GET').toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
    const rawUrl = (request.originalUrl ?? request.url ?? request.path ?? '').split('?')[0];
    const url = rawUrl.replace(/^\/api\/v1/, '');
    if (IMPERSONATION_WRITE_ALLOWLIST.some((route) => url === route || url.endsWith(route))) return;
    throw new ForbiddenException(IMPERSONATION_READ_ONLY_MESSAGE);
  }
}
