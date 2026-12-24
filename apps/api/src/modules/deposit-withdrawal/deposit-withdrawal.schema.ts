import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type DepositWithdrawalRequestDocument = HydratedDocument<DepositWithdrawalRequest>;

@Schema({ timestamps: { createdAt: true, updatedAt: false }, collection: 'deposit_withdrawal_requests', versionKey: false })
export class DepositWithdrawalRequest {
  @Prop({ type: Types.ObjectId, required: true, index: true, ref: 'Account' }) accountId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'DemoSession', default: null, index: true }) demoSessionId?: Types.ObjectId | null;
  @Prop({ type: Types.ObjectId, required: true, index: true, ref: 'User' }) customerId!: Types.ObjectId;
  @Prop({ required: true, enum: ['DEPOSIT', 'WITHDRAWAL'], index: true }) type!: string;
  @Prop({ required: true, enum: ['BANK_TRANSFER', 'CRYPTO'], index: true }) method!: string;
  @Prop({ type: Types.Decimal128, required: true }) amount!: Types.Decimal128;
  @Prop({ required: true, enum: ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'], default: 'PENDING', index: true }) status!: string;
  @Prop({ maxlength: 500 }) reason?: string;
  // Bank transfer reference / identifier or crypto transaction id.
  @Prop({ maxlength: 200 }) reference?: string;
  @Prop({ type: Types.ObjectId, ref: 'User', default: null, index: true }) processedBy?: Types.ObjectId | null;
  @Prop() processedAt?: Date;
  @Prop({ maxlength: 500 }) rejectionReason?: string;
  @Prop({ type: Types.ObjectId, ref: 'LedgerEntry', default: null }) ledgerEntryId?: Types.ObjectId | null;
}

export const DepositWithdrawalRequestSchema = SchemaFactory.createForClass(DepositWithdrawalRequest);
DepositWithdrawalRequestSchema.index({ customerId: 1, status: 1, createdAt: -1 });
DepositWithdrawalRequestSchema.index({ accountId: 1, createdAt: -1 });
