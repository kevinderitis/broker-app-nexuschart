import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuditActor, AuditService } from '../audit/audit.service';
import { Role } from '../auth/roles';
import { User } from '../auth/user.schema';
import { DemoAccessSession } from './demo-access-session.schema';
import { DemoCleanupService } from './demo-cleanup.service';
import { DemoConfigService } from './demo-config.service';
import { DemoLink } from './demo-link.schema';
import { DemoSeedService } from './demo-seed.service';
import { DemoSession } from './demo-session.schema';
import { CreateDemoSessionDto, ExtendDemoSessionDto } from './demo.dto';
import { generateDemoToken, hashDemoToken } from './demo-tokens';

@Injectable()
export class DemoAdminService {
  constructor(
    private readonly demoConfig: DemoConfigService,
    private readonly seed: DemoSeedService,
    private readonly cleanup: DemoCleanupService,
    private readonly audit: AuditService,
    @InjectModel(DemoSession.name) private readonly demos: Model<DemoSession>,
    @InjectModel(DemoLink.name) private readonly links: Model<DemoLink>,
    @InjectModel(DemoAccessSession.name) private readonly accessSessions: Model<DemoAccessSession>,
    @InjectModel(User.name) private readonly users: Model<User>,
  ) {}

  async list(actor: AuditActor) {
    const rows = await this.demos.find({}).sort({ createdAt: -1 }).limit(200).lean();
    const ids = rows.map((row) => row._id);
    const [links, participants] = await Promise.all([
      ids.length ? this.links.find({ demoSessionId: { $in: ids } }).sort({ kind: 1, createdAt: 1 }).lean() : [],
      ids.length ? this.accessSessions.find({ demoSessionId: { $in: ids } }).select('demoSessionId revokedAt lastSeenAt createdAt').lean() : [],
    ]);
    const now = Date.now();
    const linksByDemo = new Map<string, typeof links>();
    for (const link of links) { const key = String(link.demoSessionId); linksByDemo.set(key, [...(linksByDemo.get(key) ?? []), link]); }
    const partsByDemo = new Map<string, typeof participants>();
    for (const part of participants) { const key = String(part.demoSessionId); partsByDemo.set(key, [...(partsByDemo.get(key) ?? []), part]); }
    const items = rows.map((row) => {
      const demoParts = partsByDemo.get(String(row._id)) ?? [];
      const demoLinks = linksByDemo.get(String(row._id)) ?? [];
      return {
        ...this.sessionView(row as Record<string, any>, now),
        links: demoLinks.map((link) => this.linkView(link as Record<string, any>)),
        participants: {
          total: demoParts.length,
          active: row.status === 'ACTIVE' && row.expiresAt && new Date(row.expiresAt).getTime() > now ? demoParts.filter((part) => !part.revokedAt).length : 0,
          lastSeenAt: demoParts.reduce<Date | null>((latest, part) => { const value = part.lastSeenAt ?? part.createdAt; return value && (!latest || new Date(value) > latest) ? new Date(value) : latest; }, null),
        },
      };
    });
    return { items, total: items.length };
  }

  async get(id: string, actor?: AuditActor) {
    this.ensureId(id);
    const session = await this.demos.findById(id).lean();
    if (!session) throw new NotFoundException('Demo session not found');
    return this.detailView(session as Record<string, any>, actor);
  }

  async create(dto: CreateDemoSessionDto, actor: AuditActor) {
    const config = this.demoConfig.get();
    if (!config.enabled) throw new ServiceUnavailableException({ code: 'DEMO_DISABLED', message: 'Demo environments are disabled' });
    const name = (dto.name?.trim() || `Demo ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`).slice(0, 120);
    const durationMinutes = dto.durationMinutes ?? config.defaultDurationMinutes;
    if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > config.maxDurationMinutes) {
      throw new UnprocessableEntityException(`durationMinutes must be between 1 and ${config.maxDurationMinutes}`);
    }
    if (!Types.ObjectId.isValid(actor.sub)) throw new BadRequestException('Invalid administrator');
    const session = await this.demos.create({
      name, durationMinutes, status: 'PENDING', createdBy: new Types.ObjectId(actor.sub), cleanupStatus: 'IDLE',
    });
    const correlationId = await this.audit.append({ actor, action: 'demo.create', resourceType: 'demo_session', resourceId: session._id.toHexString(), stage: 'REQUESTED', details: { name, durationMinutes } });
    let linksWithUrl: Array<Record<string, unknown>> = [];
    try {
      const seeded = await this.seed.seed(session._id as Types.ObjectId);
      const crmRaw = generateDemoToken(config.tokenLengthBytes);
      const portalRaw = generateDemoToken(config.tokenLengthBytes);
      const [crmLink, portalLink] = await this.links.create([
        { demoSessionId: session._id, kind: 'CRM', userId: seeded.managerId, tokenHash: hashDemoToken(crmRaw) },
        { demoSessionId: session._id, kind: 'PORTAL', userId: seeded.portalCustomerId, tokenHash: hashDemoToken(portalRaw) },
      ]);
      linksWithUrl = [
        { ...this.linkView(crmLink.toObject() as Record<string, any>), url: `${config.crmUrl}/demo/${crmRaw}` },
        { ...this.linkView(portalLink.toObject() as Record<string, any>), url: `${config.portalUrl}/demo/${portalRaw}` },
      ];
      await this.audit.append({ actor, action: 'demo.create', resourceType: 'demo_session', resourceId: session._id.toHexString(), stage: 'SUCCEEDED', correlationId, details: { name, durationMinutes, linkKinds: ['CRM', 'PORTAL'] } });
      return { session: await this.detailView((await this.demos.findById(session._id).lean()) as Record<string, any>, actor), links: linksWithUrl };
    } catch (error) {
      await this.audit.append({ actor, action: 'demo.create', resourceType: 'demo_session', resourceId: session._id.toHexString(), stage: 'FAILED', correlationId, details: { outcome: 'failed' } }).catch(() => undefined);
      const now = new Date();
      await this.demos.updateOne({ _id: session._id }, { $set: { status: 'REVOKED', revokedAt: now, revokedBy: new Types.ObjectId(actor.sub) } }).catch(() => undefined);
      await Promise.all([
        this.links.updateMany({ demoSessionId: session._id, revokedAt: null }, { $set: { revokedAt: now, revokedBy: new Types.ObjectId(actor.sub) } }),
        this.accessSessions.updateMany({ demoSessionId: session._id, revokedAt: null }, { $set: { revokedAt: now, endedReason: 'REVOKED' } }),
      ]).catch(() => undefined);
      await this.cleanup.cleanupNow(session._id as Types.ObjectId).catch(() => undefined);
      throw error;
    }
  }

  async extend(id: string, dto: ExtendDemoSessionDto, actor: AuditActor) {
    this.ensureId(id);
    const config = this.demoConfig.get();
    const session = await this.demos.findById(id);
    if (!session) throw new NotFoundException('Demo session not found');
    if (session.status === 'EXPIRED' || session.status === 'REVOKED' || session.status === 'CLEANING' || session.status === 'CLEANED') {
      throw new ConflictException('Only pending or active demos can be extended');
    }
    const minutes = dto.minutes;
    if (!Number.isInteger(minutes) || minutes < 1) throw new BadRequestException('minutes must be a positive integer');
    const now = new Date();
    if (session.status === 'PENDING') {
      const total = session.durationMinutes + minutes;
      if (total > config.maxDurationMinutes) throw new UnprocessableEntityException(`Extension exceeds maximum demo duration of ${config.maxDurationMinutes} minutes`);
      await this.demos.updateOne({ _id: session._id, status: 'PENDING' }, { $set: { durationMinutes: total, lastExtendedAt: now }, $inc: { extendCount: 1 } });
    } else {
      if (!session.expiresAt || session.expiresAt.getTime() <= now.getTime()) {
        const marked = await this.demos.findOneAndUpdate(
          { _id: session._id, status: 'ACTIVE', expiresAt: { $lte: now } },
          { $set: { status: 'EXPIRED', expiredAt: now } },
        );
        if (marked) {
          await Promise.all([
            this.accessSessions.updateMany({ demoSessionId: session._id, revokedAt: null }, { $set: { revokedAt: now, endedReason: 'EXPIRED' } }),
            this.links.updateMany({ demoSessionId: session._id, revokedAt: null }, { $set: { revokedAt: now, revokedBy: null } }),
          ]);
          this.cleanup.trigger();
        }
        throw new ConflictException('This demo has already expired');
      }
      const anchor = session.activatedAt ?? session.createdAt ?? now;
      const nextExpires = new Date(session.expiresAt.getTime() + minutes * 60_000);
      const totalMinutes = Math.ceil((nextExpires.getTime() - new Date(anchor).getTime()) / 60_000);
      if (totalMinutes > config.maxDurationMinutes) throw new UnprocessableEntityException(`Extension exceeds maximum demo duration of ${config.maxDurationMinutes} minutes`);
      await this.demos.updateOne({ _id: session._id, status: 'ACTIVE' }, { $set: { expiresAt: nextExpires, durationMinutes: totalMinutes, lastExtendedAt: now }, $inc: { extendCount: 1 } });
    }
    await this.audit.append({ actor, action: 'demo.extend', resourceType: 'demo_session', resourceId: id, stage: 'SUCCEEDED', details: { minutes } });
    return this.detailView((await this.demos.findById(id).lean()) as Record<string, any>, actor);
  }

  async revokeLink(sessionId: string, linkId: string, actor: AuditActor) {
    this.ensureId(sessionId); this.ensureId(linkId, 'Demo link not found');
    const session = await this.demos.findById(sessionId).select('_id status').lean();
    if (!session) throw new NotFoundException('Demo session not found');
    const link = await this.links.findOne({ _id: linkId, demoSessionId: sessionId });
    if (!link) throw new NotFoundException('Demo link not found');
    if (!link.revokedAt) {
      const now = new Date();
      await this.links.updateOne({ _id: link._id, demoSessionId: sessionId }, { $set: { revokedAt: now, revokedBy: Types.ObjectId.isValid(actor.sub) ? new Types.ObjectId(actor.sub) : null } });
      await this.audit.append({ actor, action: 'demo.link.revoke', resourceType: 'demo_session', resourceId: sessionId, stage: 'SUCCEEDED', details: { linkId, kind: link.kind } });
    }
    return this.linkView((await this.links.findById(link._id).lean()) as Record<string, any>);
  }

  async rotateLink(sessionId: string, linkId: string, actor: AuditActor) {
    this.ensureId(sessionId); this.ensureId(linkId, 'Demo link not found');
    const config = this.demoConfig.get();
    const session = await this.demos.findById(sessionId).select('_id status').lean();
    if (!session) throw new NotFoundException('Demo session not found');
    if (session.status === 'REVOKED' || session.status === 'CLEANING' || session.status === 'CLEANED' || session.status === 'EXPIRED') throw new ConflictException('Links can only be rotated for pending or active demos');
    const link = await this.links.findOne({ _id: linkId, demoSessionId: sessionId });
    if (!link) throw new NotFoundException('Demo link not found');
    const raw = generateDemoToken(config.tokenLengthBytes);
    const now = new Date();
    await this.links.updateOne(
      { _id: link._id, demoSessionId: sessionId },
      { $set: { tokenHash: hashDemoToken(raw), rotatedAt: now, revokedAt: null, revokedBy: null, exchangeCount: 0, lastUsedAt: null } },
    );
    await this.audit.append({ actor, action: 'demo.link.rotate', resourceType: 'demo_session', resourceId: sessionId, stage: 'SUCCEEDED', details: { linkId, kind: link.kind } });
    const updated = (await this.links.findById(link._id).lean()) as Record<string, any>;
    return { link: this.linkView(updated), url: `${link.kind === 'CRM' ? config.crmUrl : config.portalUrl}/demo/${raw}` };
  }

  async revokeDemo(id: string, actor: AuditActor) {
    this.ensureId(id);
    const session = await this.demos.findById(id);
    if (!session) throw new NotFoundException('Demo session not found');
    if (session.status === 'CLEANED' || session.status === 'CLEANING') return this.detailView(session.toObject() as Record<string, any>, actor);
    const now = new Date();
    const actorId = Types.ObjectId.isValid(actor.sub) ? new Types.ObjectId(actor.sub) : null;
    await this.demos.updateOne({ _id: session._id }, { $set: { status: 'REVOKED', revokedAt: session.revokedAt ?? now, revokedBy: session.revokedBy ?? actorId } });
    await Promise.all([
      this.accessSessions.updateMany({ demoSessionId: session._id, revokedAt: null }, { $set: { revokedAt: now, endedReason: 'REVOKED' } }),
      this.links.updateMany({ demoSessionId: session._id, revokedAt: null }, { $set: { revokedAt: now, revokedBy: actorId } }),
    ]);
    await this.audit.append({ actor, action: 'demo.revoke', resourceType: 'demo_session', resourceId: id, stage: 'SUCCEEDED', details: { name: session.name } });
    this.cleanup.trigger();
    return this.detailView((await this.demos.findById(id).lean()) as Record<string, any>, actor);
  }

  async deleteDemo(id: string, actor: AuditActor) {
    this.ensureId(id);
    const session = await this.demos.findById(id);
    if (!session) throw new NotFoundException('Demo session not found');
    if (session.status === 'CLEANED') {
      await Promise.all([
        this.accessSessions.deleteMany({ demoSessionId: session._id }),
        this.links.deleteMany({ demoSessionId: session._id }),
        this.demos.deleteOne({ _id: session._id }),
      ]);
      return { id, deleted: true };
    }
    const now = new Date();
    const actorId = Types.ObjectId.isValid(actor.sub) ? new Types.ObjectId(actor.sub) : null;
    if (session.status !== 'CLEANING') {
      // Revocation wins over activation, but never interrupts a cleanup already in progress.
      await this.demos.updateOne(
        { _id: session._id, status: { $nin: ['CLEANING', 'CLEANED'] } },
        { $set: { status: 'REVOKED', revokedAt: session.revokedAt ?? now, revokedBy: session.revokedBy ?? actorId } },
      );
      await Promise.all([
        this.accessSessions.updateMany({ demoSessionId: session._id, revokedAt: null }, { $set: { revokedAt: now, endedReason: 'REVOKED' } }),
        this.links.updateMany({ demoSessionId: session._id, revokedAt: null }, { $set: { revokedAt: now, revokedBy: actorId } }),
      ]);
      await this.audit.append({ actor, action: 'demo.delete', resourceType: 'demo_session', resourceId: id, stage: 'SUCCEEDED', details: { name: session.name } });
    }
    await this.cleanup.cleanupNow(session._id as Types.ObjectId);
    const cleaned = await this.demos.findById(id).lean();
    if (cleaned?.status === 'CLEANED') {
      await Promise.all([
        this.accessSessions.deleteMany({ demoSessionId: session._id }),
        this.links.deleteMany({ demoSessionId: session._id }),
        this.demos.deleteOne({ _id: session._id }),
      ]);
      return { id, deleted: true };
    }
    return this.detailView((cleaned ?? session.toObject()) as Record<string, any>, actor);
  }

  private async detailView(session: Record<string, any>, _actor?: AuditActor) {
    const [links, participantsRaw] = await Promise.all([
      this.links.find({ demoSessionId: session._id }).sort({ kind: 1, createdAt: 1 }).lean(),
      this.accessSessions.find({ demoSessionId: session._id }).sort({ createdAt: -1 }).limit(200).lean(),
    ]);
    const userIds = [...new Set(participantsRaw.map((row) => String(row.userId)))].filter((value) => Types.ObjectId.isValid(value)).map((value) => new Types.ObjectId(value));
    const users = userIds.length ? await this.users.find({ _id: { $in: userIds } }).select('email firstName lastName role').lean() : [];
    const userById = new Map(users.map((user) => [String(user._id), user]));
    const now = Date.now();
    const activeDemo = session.status === 'ACTIVE' && session.expiresAt && new Date(session.expiresAt).getTime() > now;
    const participants = participantsRaw.map((row) => {
      const user = userById.get(String(row.userId));
      return {
        id: String(row._id), linkId: String(row.linkId), linkKind: row.linkKind, userId: String(row.userId),
        email: user?.email ?? null, firstName: user?.firstName ?? null, lastName: user?.lastName ?? null,
        ip: row.ip ?? null, userAgent: row.userAgent ?? null, createdAt: row.createdAt, lastSeenAt: row.lastSeenAt ?? null,
        revokedAt: row.revokedAt ?? null, endedReason: row.endedReason ?? null,
        active: Boolean(activeDemo && !row.revokedAt),
      };
    });
    return {
      ...this.sessionView(session, now),
      links: links.map((link) => this.linkView(link as Record<string, any>)),
      participants,
      participantSummary: { total: participants.length, active: participants.filter((part) => part.active).length },
    };
  }

  private sessionView(row: Record<string, any>, now = Date.now()) {
    const expiresMs = row.expiresAt ? new Date(row.expiresAt).getTime() : null;
    const remainingSeconds = row.status === 'ACTIVE' && expiresMs && expiresMs > now ? Math.floor((expiresMs - now) / 1000) : 0;
    return {
      id: String(row._id), name: row.name, status: row.status, durationMinutes: row.durationMinutes,
      activatedAt: row.activatedAt ?? null, expiresAt: row.expiresAt ?? null, expiredAt: row.expiredAt ?? null,
      revokedAt: row.revokedAt ?? null, revokedBy: row.revokedBy ? String(row.revokedBy) : null,
      createdBy: String(row.createdBy), createdAt: row.createdAt, updatedAt: row.updatedAt,
      extendCount: row.extendCount ?? 0, lastExtendedAt: row.lastExtendedAt ?? null,
      remainingSeconds,
      cleanup: {
        status: row.cleanupStatus, startedAt: row.cleanupStartedAt ?? null, heartbeatAt: row.cleanupHeartbeatAt ?? null,
        completedAt: row.cleanupCompletedAt ?? null, cleanedAt: row.cleanedAt ?? null, error: row.cleanupError ?? null,
        attempts: row.cleanupAttempts ?? 0,
      },
    };
  }

  private linkView(link: Record<string, any>) {
    return {
      id: String(link._id), kind: link.kind, status: link.revokedAt ? 'REVOKED' : 'ACTIVE',
      createdAt: link.createdAt, updatedAt: link.updatedAt, lastUsedAt: link.lastUsedAt ?? null,
      revokedAt: link.revokedAt ?? null, revokedBy: link.revokedBy ? String(link.revokedBy) : null,
      rotatedAt: link.rotatedAt ?? null, exchangeCount: link.exchangeCount ?? 0,
    };
  }

  private ensureId(id: string, message = 'Demo session not found') {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException(message);
  }
}
