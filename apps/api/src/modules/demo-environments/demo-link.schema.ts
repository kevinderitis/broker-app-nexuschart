import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import type { DemoLinkKind } from './demo.types';

export type DemoLinkDocument = HydratedDocument<DemoLink>;

@Schema({ timestamps: true, collection: 'demo_links' })
export class DemoLink {
  @Prop({ type: Types.ObjectId, required: true, ref: 'DemoSession', index: true }) demoSessionId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true, ref: 'User', index: true }) userId!: Types.ObjectId;
  @Prop({ required: true, enum: ['CRM', 'PORTAL'] }) kind!: DemoLinkKind;
  // Only a cryptographic hash of the reusable link token is stored.
  @Prop({ required: true, unique: true, select: false }) tokenHash!: string;
  @Prop({ default: 0 }) exchangeCount!: number;
  @Prop({ type: Date, default: null }) lastUsedAt?: Date | null;
  @Prop({ type: Date, default: null }) revokedAt?: Date | null;
  @Prop({ type: Types.ObjectId, ref: 'User', default: null }) revokedBy?: Types.ObjectId | null;
  @Prop({ type: Date, default: null }) rotatedAt?: Date | null;
}

export const DemoLinkSchema = SchemaFactory.createForClass(DemoLink);
DemoLinkSchema.index({ demoSessionId: 1, kind: 1 }, { unique: true });
