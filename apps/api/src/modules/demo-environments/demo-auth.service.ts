import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Role } from '../auth/roles';
import { User } from '../auth/user.schema';
import { DemoAccessSession } from './demo-access-session.schema';
import { DemoSession } from './demo-session.schema';
import { DemoClaims, DemoLinkKind } from './demo.types';
import { signDemoToken, verifyDemoToken, DemoTokenPayload } from './demo-tokens';

export interface DemoAuthenticatedUser {
  sub: string;
  role: Role;
  ver: number;
  demo: DemoClaims;
}

@Injectable()
export class DemoAuthService {
  constructor(
    private readonly config: ConfigService,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(DemoSession.name) private readonly demos: Model<DemoSession>,
    @InjectModel(DemoAccessSession.name) private readonly accessSessions: Model<DemoAccessSession>,
  ) {}

  private jwtSecret(): string {
    const secret = this.config.get<string>('JWT_ACCESS_SECRET');
    if (!secret) throw new Error('JWT_ACCESS_SECRET is not configured');
    return secret;
  }

  issueToken(input: { userId: string; role: Role; tokenVersion: number; demoSessionId: string; accessSessionId: string; kind: DemoLinkKind; expiresAt: Date }): string {
    const now = Math.floor(Date.now() / 1000);
    const payload: DemoTokenPayload = {
      sub: input.userId,
      role: input.role,
      ver: input.tokenVersion,
      demo: { demoSessionId: input.demoSessionId, sessionId: input.accessSessionId, kind: input.kind },
      iat: now,
      exp: Math.max(now + 60, Math.floor(input.expiresAt.getTime() / 1000)),
    };
    return signDemoToken(payload, this.jwtSecret());
  }

  verifySignature(token: string, ignoreExpiration = true): DemoTokenPayload | null {
    const result = verifyDemoToken(token, this.jwtSecret(), { ignoreExpiration });
    return result.payload ?? null;
  }

  // Called by SessionAuthGuard. Demo tokens are verified with the derived demo key and
  // every request revalidates demo expiry, revocation, access session and user state.
  async authenticate(request: { headers?: Record<string, string | undefined>; user?: unknown }, token: string): Promise<boolean> {
    const payload = this.verifySignature(token, true);
    if (!payload) return false;
    const demoId = payload.demo.demoSessionId;
    const sessionId = payload.demo.sessionId;
    if (!Types.ObjectId.isValid(demoId) || !Types.ObjectId.isValid(sessionId) || !Types.ObjectId.isValid(payload.sub)) {
      throw new UnauthorizedException({ code: 'DEMO_SESSION_INVALID', message: 'Demo session is not valid' });
    }
    const now = new Date();
    const demo = await this.demos.findById(demoId).lean();
    if (!demo) throw new UnauthorizedException({ code: 'DEMO_REVOKED', message: 'This demo is no longer available' });
    if (demo.status === 'REVOKED' || demo.status === 'CLEANING' || demo.status === 'CLEANED') {
      await this.accessSessions.updateMany({ demoSessionId: new Types.ObjectId(demoId), revokedAt: null }, { $set: { revokedAt: now, endedReason: 'DEMO_REVOKED' } });
      throw new UnauthorizedException({ code: 'DEMO_REVOKED', message: 'This demo has been revoked' });
    }
    if (demo.status === 'EXPIRED') throw new UnauthorizedException({ code: 'DEMO_EXPIRED', message: 'This demo has ended' });
    if (demo.status !== 'ACTIVE' || !demo.expiresAt || demo.expiresAt.getTime() <= now.getTime()) {
      if (demo.status === 'ACTIVE' && demo.expiresAt && demo.expiresAt.getTime() <= now.getTime()) {
        await this.demos.updateOne({ _id: demo._id, status: 'ACTIVE' }, { $set: { status: 'EXPIRED', expiredAt: now } });
        await this.accessSessions.updateMany({ demoSessionId: demo._id, revokedAt: null }, { $set: { revokedAt: now, endedReason: 'EXPIRED' } });
      }
      throw new UnauthorizedException({ code: 'DEMO_EXPIRED', message: 'This demo has ended' });
    }
    const accessSession = await this.accessSessions.findOne({ _id: new Types.ObjectId(sessionId), demoSessionId: demo._id, revokedAt: null }).select('_id userId linkKind').lean();
    if (!accessSession || String(accessSession.userId) !== payload.sub || accessSession.linkKind !== payload.demo.kind) throw new UnauthorizedException({ code: 'DEMO_SESSION_INVALID', message: 'Demo session is not valid' });
    const user = await this.users.findOne({ _id: new Types.ObjectId(payload.sub), demoSessionId: demo._id, role: payload.role as Role, status: { $in: ['ACTIVE', 'PROVISIONING'] } }).select('_id role tokenVersion status').lean();
    if (!user || (user.tokenVersion ?? 0) !== payload.ver) throw new UnauthorizedException({ code: 'DEMO_SESSION_INVALID', message: 'Demo session is not valid' });

    await this.accessSessions.updateOne({ _id: accessSession._id }, { $set: { lastSeenAt: now } });
    const authenticated: DemoAuthenticatedUser = {
      sub: payload.sub,
      role: payload.role as Role,
      ver: payload.ver,
      demo: { demoSessionId: demoId, sessionId, kind: payload.demo.kind },
    };
    request.user = authenticated;
    return true;
  }

  async inspectStatus(token: string) {
    const payload = this.verifySignature(token, true);
    if (!payload) throw new UnauthorizedException({ code: 'DEMO_SESSION_INVALID', message: 'Demo session is not valid' });
    if (!Types.ObjectId.isValid(payload.demo.demoSessionId) || !Types.ObjectId.isValid(payload.demo.sessionId)) {
      throw new UnauthorizedException({ code: 'DEMO_SESSION_INVALID', message: 'Demo session is not valid' });
    }
    const demoId = new Types.ObjectId(payload.demo.demoSessionId);
    const [demo, access] = await Promise.all([
      this.demos.findById(demoId).select('name status durationMinutes activatedAt expiresAt').lean(),
      this.accessSessions.findOne({ _id: new Types.ObjectId(payload.demo.sessionId), demoSessionId: demoId }).select('revokedAt userId linkKind lastSeenAt').lean(),
    ]);
    if (!demo || !access || String(access.userId) !== payload.sub || access.linkKind !== payload.demo.kind) throw new UnauthorizedException({ code: 'DEMO_SESSION_INVALID', message: 'Demo session is not valid' });
    const now = Date.now();
    const expiresAtMs = demo.expiresAt ? new Date(demo.expiresAt).getTime() : null;
    const expired = !expiresAtMs || expiresAtMs <= now || demo.status === 'EXPIRED' || demo.status === 'REVOKED' || demo.status === 'CLEANING' || demo.status === 'CLEANED';
    const status = demo.status === 'REVOKED' || demo.status === 'CLEANING' || demo.status === 'CLEANED' ? demo.status : expired ? 'EXPIRED' : demo.status;
    return {
      name: demo.name,
      status,
      linkKind: payload.demo.kind,
      activatedAt: demo.activatedAt ?? null,
      expiresAt: demo.expiresAt ?? null,
      remainingSeconds: expired ? 0 : Math.max(0, Math.floor((expiresAtMs! - now) / 1000)),
      expired: expired || Boolean(access.revokedAt),
      sessionActive: !access.revokedAt && !expired,
    };
  }
}
