import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type ImpersonationSessionDocument = HydratedDocument<ImpersonationSession>;

export type ImpersonationEndReason = 'MANUAL' | 'REVOKED' | 'EXPIRED' | 'SESSION_INVALID';

@Schema({ timestamps: true, collection: 'impersonation_sessions' })
export class ImpersonationSession {
  @Prop({ type: Types.ObjectId, required: true, ref: 'User', index: true }) adminId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'DemoSession', default: null, index: true }) demoSessionId?: Types.ObjectId | null;
  @Prop({ type: Types.ObjectId, required: true, ref: 'User', index: true }) customerId!: Types.ObjectId;

  // Required, traceable reason.
  @Prop({ required: true, trim: true, minlength: 3, maxlength: 500 }) reason!: string;

  // The customer's password is never exposed or reused. The session allows everything the customer can do.
  @Prop({ required: true, default: false, immutable: true }) readOnly!: boolean;

  @Prop({ required: true, index: true }) startedAt!: Date;
  @Prop({ required: true, index: true }) expiresAt!: Date;
  @Prop({ index: true }) endedAt?: Date;
  @Prop({ type: Types.ObjectId, ref: 'User' }) endedBy?: Types.ObjectId;
  @Prop({ enum: ['MANUAL', 'REVOKED', 'EXPIRED', 'SESSION_INVALID'] }) endReason?: ImpersonationEndReason;

  // Single-use handoff code to pass the session to the portal without exposing the token in the URL.
  @Prop({ select: false }) handoffHash?: string;
  @Prop({ select: false }) handoffExpiresAt?: Date;
  @Prop({ select: false }) handoffUsedAt?: Date;

  // Administrator token version at start; revalidated on every request.
  @Prop({ required: true, default: 0 }) adminTokenVersion!: number;
  // Customer token version at start; revalidated on every request.
  @Prop({ required: true, default: 0 }) customerTokenVersion!: number;

  @Prop() lastActionAt?: Date;
  @Prop({ default: 0 }) actionCount!: number;

  @Prop() adminIp?: string;
  @Prop({ maxlength: 500 }) userAgent?: string;
}

export const ImpersonationSessionSchema = SchemaFactory.createForClass(ImpersonationSession);

ImpersonationSessionSchema.index({ adminId: 1, customerId: 1, endedAt: 1 });
ImpersonationSessionSchema.index({ 'handoffHash': 1 });
