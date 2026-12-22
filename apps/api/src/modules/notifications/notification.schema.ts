import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type NotificationDocument = HydratedDocument<Notification>;

@Schema({ timestamps: true, collection: 'notifications' })
export class Notification {
  @Prop({ type: Types.ObjectId, required: true, index: true, ref: 'User' }) recipientId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'DemoSession', default: null, index: true }) demoSessionId?: Types.ObjectId | null;
  @Prop({ required: true, enum: ['INFO', 'PROMOTION', 'SYSTEM', 'POSITION', 'ORDER', 'MARGIN'], default: 'SYSTEM' }) type!: string;
  @Prop({ required: true, trim: true, maxlength: 120 }) title!: string;
  @Prop({ required: true, trim: true, maxlength: 2000 }) body!: string;
  @Prop({ trim: true, maxlength: 60, default: '' }) action!: string;
  @Prop({ trim: true, maxlength: 500, default: '' }) actionUrl!: string;
  @Prop({ required: true, enum: ['UNREAD', 'READ', 'DISMISSED'], default: 'UNREAD', index: true }) status!: string;
  @Prop({ type: Types.ObjectId, ref: 'Campaign', default: null }) campaignId?: Types.ObjectId | null;
  @Prop() expiresAt?: Date;
}

export const NotificationSchema = SchemaFactory.createForClass(Notification);
NotificationSchema.index({ recipientId: 1, status: 1, createdAt: -1 });

@Schema({ timestamps: true, collection: 'campaigns' })
export class Campaign {
  @Prop({ required: true, trim: true, maxlength: 120 }) name!: string;
  @Prop({ type: Types.ObjectId, ref: 'DemoSession', default: null, index: true }) demoSessionId?: Types.ObjectId | null;
  @Prop({ required: true, trim: true, maxlength: 120 }) title!: string;
  @Prop({ required: true, trim: true, maxlength: 2000 }) body!: string;
  @Prop({ required: true, enum: ['INFO', 'PROMOTION', 'SYSTEM', 'POSITION', 'ORDER', 'MARGIN'], default: 'SYSTEM' }) type!: string;
  @Prop({ trim: true, maxlength: 60, default: '' }) action!: string;
  @Prop({ trim: true, maxlength: 500, default: '' }) actionUrl!: string;
  @Prop({ required: true, enum: ['ALL', 'CUSTOMERS', 'OPERATORS', 'TEAM_LEADERS', 'MANAGERS', 'LEVEL', 'CUSTOMER'] }) segment!: string;
  @Prop({ type: Types.ObjectId, ref: 'AccountLevel', default: null }) levelId?: Types.ObjectId | null;
  @Prop({ type: [Types.ObjectId], default: [] }) customerIds!: Types.ObjectId[];
  @Prop({ type: Types.ObjectId, required: true, ref: 'User' }) createdBy!: Types.ObjectId;
  @Prop({ default: 0 }) sentCount!: number;
}

export const CampaignSchema = SchemaFactory.createForClass(Campaign);
