import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type PositionDocument = HydratedDocument<Position>;

@Schema({ timestamps: true, collection: 'positions' })
export class Position {
  @Prop({ type: Types.ObjectId, required: true, index: true, ref: 'Account' }) accountId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true, index: true, ref: 'User' }) customerId!: Types.ObjectId;
  @Prop({ required: true, trim: true, uppercase: true, maxlength: 24, index: true }) symbol!: string;
  @Prop({ required: true, enum: ['LONG', 'SHORT'] }) side!: 'LONG' | 'SHORT';
  @Prop({ type: Types.Decimal128, required: true }) volume!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, required: true }) leverage!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, required: true }) entryPrice!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, required: true }) currentPrice!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, default: null }) stopLoss?: Types.Decimal128 | null;
  @Prop({ type: Types.Decimal128, default: null }) takeProfit?: Types.Decimal128 | null;
  @Prop({ required: true, enum: ['OPEN', 'CLOSED'], default: 'OPEN', index: true }) status!: 'OPEN' | 'CLOSED';
  @Prop({ type: Types.Decimal128, default: null }) closePrice?: Types.Decimal128 | null;
  @Prop({ type: Date, default: null }) closedAt?: Date | null;
  @Prop({ type: Types.ObjectId, required: true, ref: 'User' }) openedBy!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, default: null, ref: 'User' }) closedBy?: Types.ObjectId | null;
}

export const PositionSchema = SchemaFactory.createForClass(Position);
PositionSchema.index({ accountId:  1, status: 1, createdAt: -1 });
PositionSchema.index({ customerId: 1, createdAt: -1 });
