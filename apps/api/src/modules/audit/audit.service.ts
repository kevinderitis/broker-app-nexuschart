import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { Role } from '../auth/roles';
import { ImpersonationClaims } from '../auth/impersonation.types';
import { demoScope, demoSessionIdOf, type DemoScopedActor } from '../demo-environments/demo-scope';
import { AuditEvent } from './audit-event.schema';

export interface AuditActor extends DemoScopedActor { sub: string; role: Role; imp?: ImpersonationClaims; }
export interface AuditEntry { actor: AuditActor; action: string; resourceType: string; resourceId: string; stage: 'REQUESTED' | 'SUCCEEDED' | 'FAILED'; correlationId?: string; details?: Record<string, unknown>; }

export interface ImpersonationActionSummary { count: number; lastActionAt?: Date; }

@Injectable()
export class AuditService {
  constructor(@InjectModel(AuditEvent.name) private readonly events: Model<AuditEvent>) {}

  async listForCustomer(customerId: string, accountId: string, actor?: DemoScopedActor) {
    const events = await this.events.find({
      ...demoScope(actor),
      stage: 'SUCCEEDED',
      $or: [
        { resourceType: 'customer', resourceId: customerId },
        { 'details.accountId': accountId },
      ],
    }).sort({ occurredAt: -1 }).limit(100).lean();
    return events.map((event) => ({
      id: String(event._id),
      action: event.action,
      resourceType: event.resourceType,
      resourceId: event.resourceId,
      actorId: String(event.actorId),
      actorRole: event.actorRole,
      occurredAt: event.occurredAt,
      details: event.details,
    }));
  }

  async append(entry: AuditEntry, session?: ClientSession) {
    const correlationId = entry.correlationId ?? new Types.ObjectId().toHexString();
    const imp = entry.actor.imp;
    // In impersonation, the action is ALWAYS attributed to the administrator; the impersonated customer is stored in details.
    const actorId = imp ? new Types.ObjectId(imp.adminId) : new Types.ObjectId(entry.actor.sub);
    const actorRole = imp ? imp.adminRole : entry.actor.role;
    const details: Record<string, unknown> = { ...(entry.details ?? {}) };
    if (imp) {
      details.impersonation = true;
      details.impersonationSessionId = imp.sessionId;
      details.impersonatedCustomerId = entry.actor.sub;
      details.impersonatedRole = entry.actor.role;
    }
    const event = {
      actorId,
      demoSessionId: demoSessionIdOf(entry.actor),
      actorRole,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      correlationId,
      stage: entry.stage,
      details,
    };
    if (session) await this.events.create([event], { session });
    else await this.events.create(event);
    return correlationId;
  }

  async impersonationSummary(sessionIds: string[], actor?: DemoScopedActor): Promise<Map<string, ImpersonationActionSummary>> {
    const map = new Map<string, ImpersonationActionSummary>();
    const ids = sessionIds.filter(Boolean);
    if (!ids.length) return map;
    const rows = await this.events.aggregate<{ _id: string; count: number; lastActionAt?: Date }>([
      { $match: { ...demoScope(actor), stage: 'SUCCEEDED', 'details.impersonationSessionId': { $in: ids } } },
      { $group: { _id: '$details.impersonationSessionId', count: { $sum: 1 }, lastActionAt: { $max: '$occurredAt' } } },
    ]);
    for (const row of rows) map.set(String(row._id), { count: row.count, lastActionAt: row.lastActionAt });
    return map;
  }

  async listImpersonationActions(sessionId: string, limit = 200, actor?: DemoScopedActor) {
    const events = await this.events.find({ ...demoScope(actor), stage: 'SUCCEEDED', 'details.impersonationSessionId': sessionId }).sort({ occurredAt: -1 }).limit(limit).lean();
    return events.map((event) => ({
      id: String(event._id),
      action: event.action,
      resourceType: event.resourceType,
      resourceId: event.resourceId,
      actorId: String(event.actorId),
      actorRole: event.actorRole,
      occurredAt: event.occurredAt,
      details: event.details,
    }));
  }
}
