import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type PositionDocument = HydratedDocument<Position>;

export type PositionStatus = 'PENDING' | 'OPEN' | 'PARTIALLY_CLOSED' | 'CLOSED' | 'CANCELLED' | 'REJECTED';
export type OrderType = 'MARKET' | 'LIMIT' | 'STOP';
export type PositionSide = 'LONG' | 'SHORT';
export type OpeningAction = 'BUY' | 'SELL';
export type PositionCategory = 'Crypto' | 'Forex' | 'Stocks' | 'ETFs' | 'Indices' | 'Precious Metals';
// Customer-facing label.
export type CustomerExecutionSource = 'CUSTOMER_INITIATED' | 'PLATFORM_PROCESSED' | 'AUTOMATICALLY_TRIGGERED';
// Administrative attribution in CRM.
export type ExecutionAttribution = 'CUSTOMER' | 'OPERATOR' | 'TEAM_LEADER' | 'MANAGER' | 'INTERNAL_AUTOMATED_PROCESS';

@Schema({ timestamps: true, collection: 'positions' })
export class Position {
  @Prop({ type: Types.ObjectId, required: true, index: true, ref: 'Account' }) accountId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'DemoSession', default: null, index: true }) demoSessionId?: Types.ObjectId | null;
  @Prop({ type: Types.ObjectId, required: true, index: true, ref: 'User' }) customerId!: Types.ObjectId;

  // Normalized instrument.
  @Prop({ required: true, trim: true, maxlength: 64, index: true }) instrumentId!: string;
  @Prop({ required: true, trim: true, uppercase: true, maxlength: 24, index: true }) symbol!: string;
  @Prop({ required: true, enum: ['Crypto', 'Forex', 'Stocks', 'ETFs', 'Indices', 'Precious Metals'], default: 'Crypto', index: true }) category!: PositionCategory;
  @Prop({ trim: true, maxlength: 80, default: '' }) instrumentName!: string;
  @Prop({ trim: true, maxlength: 80, default: 'CoinGecko' }) marketDataProvider!: string;

  // Direction + opening action.
  @Prop({ required: true, enum: ['LONG', 'SHORT'] }) side!: PositionSide;
  @Prop({ required: true, enum: ['BUY', 'SELL'], default: 'BUY' }) openingAction!: OpeningAction;
  @Prop({ required: true, enum: ['MARKET', 'LIMIT', 'STOP'], default: 'MARKET', index: true }) orderType!: OrderType;

  @Prop({ type: Types.Decimal128, required: true }) volume!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, required: true, default: '1' }) originalVolume!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, required: true }) leverage!: Types.Decimal128;

  // Entry price and current reference price.
  @Prop({ type: Types.Decimal128, required: true }) entryPrice!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, required: true }) currentPrice!: Types.Decimal128;
  @Prop({ type: Date, required: true }) entryAt!: Date;
  @Prop({ type: Date, default: null }) marketDataTimestamp?: Date | null;
  @Prop({ type: Date, default: null }) priceReceivedAt?: Date | null;
  @Prop({ trim: true, maxlength: 20, default: 'USD' }) quoteCurrency!: string;
  @Prop({ type: Types.Decimal128, default: '1' }) contractSize!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, default: '1' }) multiplier!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, default: '1' }) conversionRate!: Types.Decimal128;

  // Trigger price for LIMIT/STOP orders.
  @Prop({ type: Types.Decimal128, default: null }) triggerPrice?: Types.Decimal128 | null;
  @Prop({ type: Types.Decimal128, default: null }) stopLoss?: Types.Decimal128 | null;
  @Prop({ type: Types.Decimal128, default: null }) takeProfit?: Types.Decimal128 | null;

  // Margin / exposure.
  @Prop({ type: Types.Decimal128, default: '0' }) initialMargin!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, default: '0' }) usedMargin!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, default: '0' }) exposure!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, default: '0' }) unrealizedPnl!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, default: '0' }) realizedPnl!: Types.Decimal128;
  @Prop({ type: Types.Decimal128, default: '0' }) fees!: Types.Decimal128;

  @Prop({ required: true, enum: ['PENDING', 'OPEN', 'PARTIALLY_CLOSED', 'CLOSED', 'CANCELLED', 'REJECTED'], default: 'OPEN', index: true }) status!: PositionStatus;

  // Close.
  @Prop({ type: Types.Decimal128, default: null }) closePrice?: Types.Decimal128 | null;
  @Prop({ type: Types.Decimal128, default: null }) closingPrice?: Types.Decimal128 | null;
  @Prop({ type: Date, default: null }) closeAt?: Date | null;
  @Prop({ type: Date, default: null }) closingAt?: Date | null;
  @Prop({ type: Date, default: null }) closedAt?: Date | null;
  @Prop({ trim: true, maxlength: 500 }) closingReason?: string;
  @Prop({ trim: true, maxlength: 500 }) closeReason?: string;
  @Prop({ type: Types.ObjectId, default: null, ref: 'User' }) closedBy?: Types.ObjectId | null;
  @Prop({ trim: true, maxlength: 40 }) closedByRole?: string;
  @Prop({ type: Types.Decimal128, default: '0' }) closedVolume!: Types.Decimal128;

  // Attribution.
  @Prop({ type: Types.ObjectId, required: true, ref: 'User' }) openedBy!: Types.ObjectId;
  @Prop({ trim: true, maxlength: 40 }) openedByRole?: string;
  @Prop({ type: Types.ObjectId, default: null, ref: 'User' }) initiatedBy?: Types.ObjectId | null;
  @Prop({ trim: true, maxlength: 40, default: 'CUSTOMER' }) initiatedByRole!: string;
  @Prop({ type: String, trim: true, maxlength: 120, default: null }) initiatedByName?: string | null;
  @Prop({ required: true, enum: ['CUSTOMER_INITIATED', 'PLATFORM_PROCESSED', 'AUTOMATICALLY_TRIGGERED'], default: 'CUSTOMER_INITIATED' }) executionSource!: CustomerExecutionSource;
  @Prop({ trim: true, maxlength: 40, default: 'CUSTOMER' }) executionAttribution!: ExecutionAttribution;
  @Prop({ trim: true, maxlength: 80, default: 'CUSTOMER_INITIATED' }) executionSourceLabel!: string;

  @Prop({ trim: true, maxlength: 1000 }) administrativeNotes?: string;

  // Compatibilidad: `closePrice`/`closedAt` se mantienen.
  @Prop({ trim: true, maxlength: 500 }) closeReasonCompat?: string;
}

export const PositionSchema = SchemaFactory.createForClass(Position);
PositionSchema.index({ accountId: 1, status: 1, createdAt: -1 });
PositionSchema.index({ customerId: 1, createdAt: -1 });
PositionSchema.index({ customerId: 1, status: 1 });
PositionSchema.index({ status: 1, symbol: 1 });
PositionSchema.index({ status: 1, instrumentId: 1 });
PositionSchema.index({ executionAttribution: 1, createdAt: -1 });
