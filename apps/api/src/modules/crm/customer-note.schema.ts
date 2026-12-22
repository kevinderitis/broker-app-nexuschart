import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type CustomerNoteDocument = HydratedDocument<CustomerNote>;

@Schema({ timestamps: { createdAt: true, updatedAt: false }, collection: 'customer_notes', versionKey: false })
export class CustomerNote {
  createdAt?: Date;
  @Prop({ type: Types.ObjectId, required: true, immutable: true, index: true, ref: 'User' }) customerId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'DemoSession', default: null, immutable: true, index: true }) demoSessionId?: Types.ObjectId | null;
  @Prop({ type: Types.ObjectId, required: true, immutable: true, index: true }) authorId!: Types.ObjectId;
  @Prop({ required: true, immutable: true }) authorRole!: string;
  @Prop({ required: true, immutable: true, trim: true, maxlength: 2000 }) body!: string;
}

export const CustomerNoteSchema = SchemaFactory.createForClass(CustomerNote);
CustomerNoteSchema.index({ customerId: 1, createdAt: -1 });
