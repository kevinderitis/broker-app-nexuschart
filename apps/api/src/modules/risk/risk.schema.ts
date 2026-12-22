import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type RiskSnapshotDocument = HydratedDocument<RiskSnapshot>;
export type RiskStatus = 'HEALTHY' | 'MARGIN_WARNING' | 'MARGIN_CALL' | 'CRITICAL_MARGIN';

@Schema({ timestamps: true, collection: 'risk_snapshots' })
export class RiskSnapshot {
  @Prop({ type: Types.ObjectId, required: true, unique: true, index: true, ref: 'Account' }) accountId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'DemoSession', default: null, index: true }) demoSessionId?: Types.ObjectId | null;
  @Prop({ type: Types.ObjectId, required: true, index: true, ref: 'User' }) customerId!: Types.ObjectId;
  @Prop({ required: true, enum: ['HEALTHY', 'MARGIN_WARNING', 'MARGIN_CALL', 'CRITICAL_MARGIN'], default: 'HEALTHY', index: true }) status!: RiskStatus;
  @Prop({ type: Types.Decimal128, required: true }) equity!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, required: true }) usedMargin!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, required: true }) freeMargin!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, default: null }) marginLevelPercent?: Types.Decimal128 | null;
  @Prop({ required: true }) calculatedAt!: Date;
}
export const RiskSnapshotSchema = SchemaFactory.createForClass(RiskSnapshot);

@Schema({ timestamps: { createdAt: 'occurredAt', updatedAt: false }, collection: 'risk_alerts', versionKey: false })
export class RiskAlert {
  @Prop({ type: Types.ObjectId, required: true, immutable: true, index: true, ref: 'Account' }) accountId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'DemoSession', default: null, immutable: true, index: true }) demoSessionId?: Types.ObjectId | null;
  @Prop({ type: Types.ObjectId, required: true, immutable: true, index: true, ref: 'User' }) customerId!: Types.ObjectId;
  @Prop({ required: true, immutable: true, enum: ['HEALTHY', 'MARGIN_WARNING', 'MARGIN_CALL', 'CRITICAL_MARGIN'] }) previousStatus!: RiskStatus;
  @Prop({ required: true, immutable: true, enum: ['HEALTHY', 'MARGIN_WARNING', 'MARGIN_CALL', 'CRITICAL_MARGIN'], index: true }) status!: RiskStatus;
  @Prop({ type: Types.Decimal128, required: true, immutable: true }) equity!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, required: true, immutable: true }) usedMargin!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, required: true, immutable: true }) freeMargin!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, default: null, immutable: true }) marginLevelPercent?: Types.Decimal128 | null;
}
export const RiskAlertSchema = SchemaFactory.createForClass(RiskAlert);
RiskAlertSchema.index({ accountId: 1, occurredAt: -1 });
RiskAlertSchema.index({ customerId: 1, occurredAt: -1 });
