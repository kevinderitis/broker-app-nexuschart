import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Role } from '../auth/roles';
import { AuditEvent } from './audit-event.schema';

export interface AuditActor { sub: string; role: Role; }
export interface AuditEntry { actor: AuditActor; action: string; resourceType: string; resourceId: string; stage: 'REQUESTED' | 'SUCCEEDED' | 'FAILED'; correlationId?: string; details?: Record<string, unknown>; }

@Injectable()
export class AuditService {
  constructor(@InjectModel(AuditEvent.name) private readonly events: Model<AuditEvent>) {}

  async append(entry: AuditEntry) {
    const correlationId = entry.correlationId ?? new Types.ObjectId().toHexString();
    await this.events.create({
      actorId: new Types.ObjectId(entry.actor.sub),
      actorRole: entry.actor.role,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      correlationId,
      stage: entry.stage,
      details: entry.details ?? {},
    });
    return correlationId;
  }
}
