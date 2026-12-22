import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import type { DemoCleanupStatus, DemoStatus } from './demo.types';

export type DemoSessionDocument = HydratedDocument<DemoSession>;

@Schema({ timestamps: true, collection: 'demo_sessions' })
export class DemoSession {
  @Prop({ required: true, trim: true, minlength: 1, maxlength: 120 }) name!: string;
  @Prop({ required: true, enum: ['PENDING', 'ACTIVE', 'EXPIRED', 'REVOKED', 'CLEANING', 'CLEANED'], default: 'PENDING', index: true }) status!: DemoStatus;
  @Prop({ required: true, min: 1, max: 10080 }) durationMinutes!: number;
  @Prop({ type: Date, default: null }) activatedAt?: Date | null;
  @Prop({ type: Date, default: null, index: true }) expiresAt?: Date | null;
  @Prop({ type: Date, default: null }) expiredAt?: Date | null;
  @Prop({ type: Date, default: null }) revokedAt?: Date | null;
  @Prop({ type: Types.ObjectId, ref: 'User', default: null }) revokedBy?: Types.ObjectId | null;
  @Prop({ type: Types.ObjectId, required: true, ref: 'User', index: true }) createdBy!: Types.ObjectId;
  @Prop({ default: 0 }) extendCount!: number;
  @Prop({ type: Date, default: null }) lastExtendedAt?: Date | null;

  // Cleanup lifecycle. Only a verified, complete cleanup may mark the demo CLEANED.
  @Prop({ required: true, enum: ['IDLE', 'RUNNING', 'COMPLETED', 'FAILED'], default: 'IDLE', index: true }) cleanupStatus!: DemoCleanupStatus;
  @Prop({ type: Date, default: null }) cleanupStartedAt?: Date | null;
  @Prop({ type: Date, default: null }) cleanupHeartbeatAt?: Date | null;
  @Prop({ type: Date, default: null }) cleanupCompletedAt?: Date | null;
  @Prop({ type: String, maxlength: 500, default: null }) cleanupError?: string | null;
  @Prop({ default: 0 }) cleanupAttempts!: number;
  @Prop({ type: Date, default: null }) cleanedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export const DemoSessionSchema = SchemaFactory.createForClass(DemoSession);
DemoSessionSchema.index({ status: 1, cleanupStatus: 1 });
