import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type AuditEventDocument = HydratedDocument<AuditEvent>;

@Schema({ timestamps: { createdAt: 'occurredAt', updatedAt: false }, collection: 'audit_events', versionKey: false })
export class AuditEvent {
  occurredAt?: Date;
  @Prop({ type: Types.ObjectId, required: true, immutable: true, index: true }) actorId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'DemoSession', default: null, immutable: true, index: true }) demoSessionId?: Types.ObjectId | null;
  @Prop({ required: true, immutable: true }) actorRole!: string;
  @Prop({ required: true, immutable: true, index: true }) action!: string;
  @Prop({ required: true, immutable: true, index: true }) resourceType!: string;
  @Prop({ required: true, immutable: true, index: true }) resourceId!: string;
  @Prop({ required: true, immutable: true, index: true }) correlationId!: string;
  @Prop({ required: true, immutable: true, enum: ['REQUESTED', 'SUCCEEDED', 'FAILED'] }) stage!: 'REQUESTED' | 'SUCCEEDED' | 'FAILED';
  @Prop({ type: MongooseSchema.Types.Mixed, default: {}, immutable: true }) details!: Record<string, unknown>;
}

export const AuditEventSchema = SchemaFactory.createForClass(AuditEvent);
