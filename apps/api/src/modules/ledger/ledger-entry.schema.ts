import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type LedgerEntryDocument = HydratedDocument<LedgerEntry>;

@Schema({ timestamps: { createdAt: true, updatedAt: false }, collection: 'ledger_entries', versionKey: false })
export class LedgerEntry {
  @Prop({ type: Types.ObjectId, required: true, immutable: true, index: true, ref: 'Account' }) accountId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'DemoSession', default: null, immutable: true, index: true }) demoSessionId?: Types.ObjectId | null;
  @Prop({ required: true, immutable: true }) accountNumber!: string;
  @Prop({ required: true, immutable: true, enum: ['DEPOSIT', 'WITHDRAWAL', 'CORRECTION', 'REALIZED_PNL'], index: true }) type!: string;
  @Prop({ required: true, immutable: true, enum: ['CREDIT', 'DEBIT'] }) direction!: string;
  @Prop({ type: Types.Decimal128, required: true, immutable: true }) amount!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, required: true, immutable: true }) balanceAfter!: Types.Decimal128;
  @Prop({ required: true, immutable: true }) currency!: string;
  @Prop({ required: true, immutable: true, maxlength: 500 }) reason!: string;
  @Prop({ type: Types.ObjectId, required: true, immutable: true, index: true }) actorId!: Types.ObjectId;
  @Prop({ required: true, immutable: true }) actorRole!: string;
  // Leave this field absent on ordinary movements. A sparse unique index still
  // indexes an explicit `null`, which would allow only one uncorrected entry.
  @Prop({ type: Types.ObjectId, immutable: true, unique: true, sparse: true, ref: 'LedgerEntry' }) correctionOf?: Types.ObjectId;
  @Prop({ required: true, immutable: true, unique: true, sparse: true }) idempotencyKey!: string;
}

export const LedgerEntrySchema = SchemaFactory.createForClass(LedgerEntry);
LedgerEntrySchema.index({ accountId: 1, createdAt: -1 });
LedgerEntrySchema.index({ createdAt: -1 });
