import { ForbiddenException, HttpException, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Role, RolePermissions } from '../auth/roles';
import { User } from '../auth/user.schema';
import { DemoAccessSession } from './demo-access-session.schema';
import { DemoAuthService } from './demo-auth.service';
import { DemoConfigService } from './demo-config.service';
import { DemoLink } from './demo-link.schema';
import { DemoSession } from './demo-session.schema';
import { ExchangeDemoTokenDto } from './demo.dto';
import { generateDemoToken, hashDemoToken } from './demo-tokens';

export interface DemoRequestMeta { ip?: string; userAgent?: string; }

@Injectable()
export class DemoAccessService {
  private readonly attempts = new Map<string, number[]>();

  constructor(
    private readonly demoConfig: DemoConfigService,
    private readonly demoAuth: DemoAuthService,
    @InjectModel(DemoSession.name) private readonly demos: Model<DemoSession>,
    @InjectModel(DemoLink.name) private readonly links: Model<DemoLink>,
    @InjectModel(DemoAccessSession.name) private readonly accessSessions: Model<DemoAccessSession>,
    @InjectModel(User.name) private readonly users: Model<User>,
  ) {}

  async exchange(dto: ExchangeDemoTokenDto, meta: DemoRequestMeta = {}) {
    const config = this.demoConfig.get();
    if (!config.enabled) throw new ServiceUnavailableException({ code: 'DEMO_DISABLED', message: 'Demo environments are disabled' });
    this.checkRateLimit(meta.ip ?? 'unknown');
    const now = new Date();
    const tokenHash = hashDemoToken(dto.token.trim());
    const link = await this.links.findOne({ tokenHash });
    if (!link) throw new UnauthorizedException({ code: 'DEMO_LINK_INVALID', message: 'This demo link is not valid' });
    if (dto.kind && link.kind !== dto.kind) throw new UnauthorizedException({ code: 'DEMO_LINK_INVALID', message: 'This demo link belongs to another application' });
    if (link.revokedAt) throw new ForbiddenException({ code: 'DEMO_LINK_REVOKED', message: 'This demo link has been revoked' });

    let demo = await this.demos.findById(link.demoSessionId);
    if (!demo) throw new UnauthorizedException({ code: 'DEMO_LINK_INVALID', message: 'This demo link is not valid' });
    if (demo.status === 'REVOKED' || demo.status === 'CLEANING' || demo.status === 'CLEANED') throw new ForbiddenException({ code: 'DEMO_REVOKED', message: 'This demo has been revoked' });
    if (demo.status === 'EXPIRED') throw new UnauthorizedException({ code: 'DEMO_EXPIRED', message: 'This demo has ended' });

    // A demo starts on the first successful link use. Activation is atomic across concurrent browsers.
    if (demo.status === 'PENDING') {
      const activatedAt = now;
      const expiresAt = new Date(now.getTime() + demo.durationMinutes * 60_000);
      const activated = await this.demos.findOneAndUpdate(
        { _id: demo._id, status: 'PENDING' },
        { $set: { status: 'ACTIVE', activatedAt, expiresAt } },
        { returnDocument: 'after' },
      );
      if (activated) demo = activated;
      else { const reloaded = await this.demos.findById(demo._id); if (!reloaded) throw new UnauthorizedException({ code: 'DEMO_LINK_INVALID', message: 'This demo link is not valid' }); demo = reloaded; }
    }
    if (demo.status === 'REVOKED' || demo.status === 'CLEANING' || demo.status === 'CLEANED') throw new ForbiddenException({ code: 'DEMO_REVOKED', message: 'This demo has been revoked' });
    if (demo.status === 'EXPIRED') throw new UnauthorizedException({ code: 'DEMO_EXPIRED', message: 'This demo has ended' });
    if (demo.status !== 'ACTIVE' || !demo.expiresAt || demo.expiresAt.getTime() <= now.getTime()) {
      if (demo.status === 'ACTIVE') {
        await this.demos.updateOne({ _id: demo._id, status: 'ACTIVE' }, { $set: { status: 'EXPIRED', expiredAt: now } });
        await this.accessSessions.updateMany({ demoSessionId: demo._id, revokedAt: null }, { $set: { revokedAt: now, endedReason: 'EXPIRED' } });
      }
      throw new UnauthorizedException({ code: 'DEMO_EXPIRED', message: 'This demo has ended' });
    }

    const user = await this.users.findOne({ _id: link.userId, demoSessionId: demo._id, status: { $in: ['ACTIVE', 'PROVISIONING'] } }).select('_id email role tokenVersion status firstName lastName').lean();
    if (!user) throw new UnauthorizedException({ code: 'DEMO_LINK_INVALID', message: 'This demo link is not valid' });

    // A fresh independent access session for this browser; links are intentionally reusable.
    const accessSession = await this.accessSessions.create({
      demoSessionId: demo._id,
      linkId: link._id,
      linkKind: link.kind,
      userId: user._id,
      ip: meta.ip?.slice(0, 80) ?? null,
      userAgent: meta.userAgent?.slice(0, 500) ?? null,
      lastSeenAt: now,
    });
    await this.links.updateOne({ _id: link._id }, { $inc: { exchangeCount: 1 }, $set: { lastUsedAt: now } });

    const accessToken = this.demoAuth.issueToken({
      userId: user._id.toHexString(),
      role: user.role as Role,
      tokenVersion: user.tokenVersion ?? 0,
      demoSessionId: demo._id.toHexString(),
      accessSessionId: accessSession._id.toHexString(),
      kind: link.kind,
      expiresAt: demo.expiresAt,
    });
    return {
      accessToken,
      tokenType: 'Bearer',
      linkKind: link.kind,
      user: { id: user._id.toHexString(), email: user.email, role: user.role, permissions: RolePermissions[user.role as Role] },
      demo: {
        id: demo._id.toHexString(),
        name: demo.name,
        status: 'ACTIVE',
        durationMinutes: demo.durationMinutes,
        activatedAt: demo.activatedAt,
        expiresAt: demo.expiresAt,
        remainingSeconds: Math.max(0, Math.floor((demo.expiresAt.getTime() - now.getTime()) / 1000)),
      },
    };
  }

  async logout(token?: string) {
    if (token) {
      const payload = this.demoAuth.verifySignature(token, true);
      if (payload && Types.ObjectId.isValid(payload.demo.sessionId) && Types.ObjectId.isValid(payload.demo.demoSessionId)) {
        await this.accessSessions.updateOne(
          { _id: new Types.ObjectId(payload.demo.sessionId), demoSessionId: new Types.ObjectId(payload.demo.demoSessionId), userId: new Types.ObjectId(payload.sub) },
          { $set: { revokedAt: new Date(), endedReason: 'LOGOUT' } },
        );
      }
    }
    return { status: 'ok' };
  }

  async status(token?: string) {
    if (!token) throw new UnauthorizedException({ code: 'DEMO_SESSION_INVALID', message: 'Demo session is not valid' });
    const result = await this.demoAuth.inspectStatus(token);
    return { ...result, demoEnabled: this.demoConfig.get().enabled };
  }

  // Basic per-IP sliding-window rate limit for token exchange attempts (including failures).
  private checkRateLimit(ip: string) {
    const now = Date.now();
    const windowStart = now - 60_000;
    const recent = (this.attempts.get(ip) ?? []).filter((timestamp) => timestamp > windowStart);
    if (recent.length >= 30) {
      this.attempts.set(ip, recent);
      throw new HttpException({ code: 'DEMO_RATE_LIMITED', message: 'Too many demo access attempts. Please wait a minute.' }, 429);
    }
    recent.push(now);
    this.attempts.set(ip, recent);
    if (this.attempts.size > 5000) {
      for (const [key, values] of this.attempts) {
        if (!values.some((timestamp) => timestamp > windowStart)) this.attempts.delete(key);
      }
    }
  }
}
