import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type ConversationDocument = HydratedDocument<Conversation>;

@Schema({ timestamps: true, collection: 'conversations' })
export class Conversation {
  @Prop({ type: Types.ObjectId, required: true, index: true, ref: 'User' }) customerId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'User', default: null, index: true }) assignedTo?: Types.ObjectId | null;
  @Prop({ required: true, enum: ['OPEN', 'PENDING', 'CLOSED'], default: 'OPEN', index: true }) status!: string;
  @Prop({ trim: true, maxlength: 200, default: '' }) subject!: string;
  @Prop() lastMessageAt?: Date;
  @Prop({ default: 0 }) unreadCount?: number;
  @Prop({ default: 0 }) unreadForCustomer?: number;
}

export const ConversationSchema = SchemaFactory.createForClass(Conversation);
ConversationSchema.index({ customerId: 1, updatedAt: -1 });
ConversationSchema.index({ assignedTo: 1, status: 1 });
