import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type AccountDocument = HydratedDocument<Account>;

@Schema({ _id: false })
export class AccountLimits {
  @Prop({ min: 1, max: 500 }) maxOpenPositions?: number;
  @Prop({ type: Types.Decimal128 }) maxPositionVolume?: Types.Decimal128;
  @Prop({ type: Types.Decimal128 }) maxDailyLoss?: Types.Decimal128;
  @Prop({ type: Types.Decimal128 }) maxTotalLoss?: Types.Decimal128;
  @Prop({ min: 0, max: 100 }) maxDrawdownPercent?: number;
  @Prop({ min: 1, max: 1000 }) maxLeverage?: number;
  @Prop({ min: 0 }) minMarginLevel?: number;
  @Prop({ min: 0, max: 100000 }) marginWarningPercent?: number;
  @Prop({ min: 0, max: 100000 }) marginCallPercent?: number;
  @Prop({ min: 0, max: 100000 }) criticalMarginPercent?: number;
  @Prop({ default: true }) stopLossAllowed?: boolean;
}
export const AccountLimitsSchema = SchemaFactory.createForClass(AccountLimits);

@Schema({ timestamps: true, collection: 'accounts' })
export class Account {
  @Prop({ required: true, unique: true, index: true }) accountNumber!: string;
  @Prop({ type: Types.ObjectId, ref: 'DemoSession', default: null, index: true }) demoSessionId?: Types.ObjectId | null;
  @Prop({ type: Types.ObjectId, required: true, unique: true, index: true, ref: 'User' }) userId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'AccountLevel', default: null, index: true }) levelId?: Types.ObjectId | null;
  @Prop({ required: true, enum: ['ACTIVE', 'SUSPENDED', 'CLOSED'], default: 'ACTIVE', index: true }) status!: string;
  @Prop({ type: Types.Decimal128, required: true, default: '0' }) balance!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, default: '0' }) usedMargin!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, default: '0' }) availableMargin!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, default: '0' }) equity!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, default: '0' }) unrealizedPnl!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, default: '0' }) marginLevelPercent!: Types.Decimal128;
  @Prop() balanceUpdatedAt?: Date;
  @Prop({ type: AccountLimitsSchema, default: null }) individualLimits?: AccountLimits | null;
  @Prop({ default: 'USD', uppercase: true, minlength: 3, maxlength: 3 }) currency!: string;
}

export const AccountSchema = SchemaFactory.createForClass(Account);
