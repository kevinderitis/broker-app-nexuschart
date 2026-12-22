import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import type { DemoLinkKind } from './demo.types';

export type DemoAccessSessionDocument = HydratedDocument<DemoAccessSession>;

// One independent browser/participant session created per link exchange. No shared refresh token exists.
@Schema({ timestamps: true, collection: 'demo_access_sessions' })
export class DemoAccessSession {
  @Prop({ type: Types.ObjectId, required: true, ref: 'DemoSession', index: true }) demoSessionId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true, ref: 'DemoLink', index: true }) linkId!: Types.ObjectId;
  @Prop({ required: true, enum: ['CRM', 'PORTAL'], index: true }) linkKind!: DemoLinkKind;
  @Prop({ type: Types.ObjectId, required: true, ref: 'User', index: true }) userId!: Types.ObjectId;
  @Prop({ type: Date, default: null }) revokedAt?: Date | null;
  @Prop({ type: String, trim: true, maxlength: 40, default: null }) endedReason?: string | null;
  @Prop({ type: Date, default: null }) lastSeenAt?: Date | null;
  @Prop({ type: String, trim: true, maxlength: 80, default: null }) ip?: string | null;
  @Prop({ type: String, trim: true, maxlength: 500, default: null }) userAgent?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export const DemoAccessSessionSchema = SchemaFactory.createForClass(DemoAccessSession);
DemoAccessSessionSchema.index({ demoSessionId: 1, createdAt: -1 });
