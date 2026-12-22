import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type MessageDocument = HydratedDocument<Message>;

@Schema({ timestamps: { createdAt: 'createdAt', updatedAt: false }, collection: 'messages', versionKey: false })
export class Message {
  @Prop({ type: Types.ObjectId, required: true, index: true, ref: 'Conversation' }) conversationId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'DemoSession', default: null, index: true }) demoSessionId?: Types.ObjectId | null;
  @Prop({ type: Types.ObjectId, required: true, index: true, ref: 'User' }) senderId!: Types.ObjectId;
  @Prop({ required: true }) senderRole!: string;
  @Prop({ required: true, trim: true, maxlength: 4000 }) body!: string;
  @Prop({ default: false }) internal!: boolean;
}

export const MessageSchema = SchemaFactory.createForClass(Message);
MessageSchema.index({ conversationId: 1, createdAt: 1 });
