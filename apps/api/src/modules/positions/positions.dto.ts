import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsISO8601, IsMongoId, IsNumber, IsOptional, IsString, Length, Max, MaxLength, Min } from 'class-validator';

const DECIMAL = { maxDecimalPlaces: 8 } as const;
const CATEGORIES = ['Crypto', 'Forex', 'Stocks', 'ETFs', 'Indices', 'Precious Metals'];
const STATUSES = ['PENDING', 'OPEN', 'PARTIALLY_CLOSED', 'CLOSED', 'CANCELLED', 'REJECTED'];
const ORDER_TYPES = ['MARKET', 'LIMIT', 'STOP'];
const EXEC_SOURCES = ['CUSTOMER_INITIATED', 'PLATFORM_PROCESSED', 'AUTOMATICALLY_TRIGGERED'];
const ATTRIBUTIONS = ['CUSTOMER', 'OPERATOR', 'TEAM_LEADER', 'MANAGER', 'INTERNAL_AUTOMATED_PROCESS'];

export class CreatePositionDto {
  @IsMongoId() accountId!: string;
  @IsOptional() @IsString() @Length(1, 64) instrumentId?: string;
  @IsString() @Length(1, 24) symbol!: string;
  @IsOptional() @IsIn(CATEGORIES) category?: string;
  @IsOptional() @IsString() @MaxLength(80) instrumentName?: string;
  // `side` or `openingAction`. BUY→LONG, SELL→SHORT.
  @IsOptional() @IsIn(['LONG', 'SHORT']) side?: 'LONG' | 'SHORT';
  @IsOptional() @IsIn(['BUY', 'SELL']) openingAction?: 'BUY' | 'SELL';
  @IsOptional() @IsIn(ORDER_TYPES) orderType?: 'MARKET' | 'LIMIT' | 'STOP';
  @Type(() => Number) @IsNumber(DECIMAL) @Min(0.00000001) volume!: number;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(1) @Max(1000) leverage!: number;
  // MARKET does not require entryPrice; LIMIT/STOP require triggerPrice. Legacy CRM compatibility: entryPrice.
  @IsOptional() @Type(() => Number) @IsNumber(DECIMAL) @Min(0.00000001) entryPrice?: number;
  @IsOptional() @Type(() => Number) @IsNumber(DECIMAL) @Min(0.00000001) triggerPrice?: number;
  @IsOptional() @Type(() => Number) @IsNumber(DECIMAL) @Min(0.00000001) stopLoss?: number;
  @IsOptional() @Type(() => Number) @IsNumber(DECIMAL) @Min(0.00000001) takeProfit?: number;
}

export class UpdatePositionDto {
  @IsOptional() @Type(() => Number) @IsNumber(DECIMAL) @Min(0.00000001) volume?: number;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(1) @Max(1000) leverage?: number;
  @IsOptional() @Type(() => Number) @IsNumber(DECIMAL) @Min(0.00000001) currentPrice?: number;
  @IsOptional() @Type(() => Number) @IsNumber(DECIMAL) @Min(0.00000001) entryPrice?: number;
  @IsOptional() @IsISO8601() entryAt?: string;
  @IsOptional() @IsISO8601() closedAt?: string;
  @IsOptional() @Type(() => Number) @IsNumber(DECIMAL) realizedPnl?: number;
  @IsOptional() @Transform(({ value }) => value === null ? null : Number(value)) @IsNumber(DECIMAL) @Min(0.00000001) stopLoss?: number | null;
  @IsOptional() @Transform(({ value }) => value === null ? null : Number(value)) @IsNumber(DECIMAL) @Min(0.00000001) takeProfit?: number | null;
}

export class ClosePositionDto {
  // Optional ClosePrice: if omitted, the current market price is used. Legacy CRM compatibility.
  @IsOptional() @Type(() => Number) @IsNumber(DECIMAL) @Min(0.00000001) closePrice?: number;
  @IsOptional() @Type(() => Number) @IsNumber(DECIMAL) @Min(0.00000001) closingPrice?: number;
  @IsOptional() @Type(() => Number) @IsNumber(DECIMAL) @Min(0.00000001) entryPrice?: number;
  @IsOptional() @IsISO8601() entryAt?: string;
  @IsOptional() @IsISO8601() closedAt?: string;
  @IsString() @Length(3, 500) reason!: string;
}

export class PartialCloseDto {
  @Type(() => Number) @IsNumber(DECIMAL) @Min(0.00000001) volume!: number;
  @IsOptional() @Type(() => Number) @IsNumber(DECIMAL) @Min(0.00000001) closePrice?: number;
  @IsString() @Length(3, 500) reason!: string;
}

export class CancelPositionDto { @IsString() @Length(3, 500) reason!: string; }

export class PositionListQueryDto {
  @IsOptional() @IsIn(STATUSES) status?: string;
  @IsOptional() @IsString() @MaxLength(24) symbol?: string;
  @IsOptional() @IsString() @MaxLength(64) instrumentId?: string;
  @IsOptional() @IsIn(CATEGORIES) category?: string;
  @IsOptional() @IsIn(['LONG', 'SHORT']) side?: string;
  @IsOptional() @IsMongoId() customerId?: string;
  @IsOptional() @IsMongoId() accountId?: string;
  @IsOptional() @IsMongoId() operatorId?: string;
  @IsOptional() @IsMongoId() teamLeaderId?: string;
  @IsOptional() @IsMongoId() initiatedBy?: string;
  @IsOptional() @IsIn(EXEC_SOURCES) executionSource?: string;
  @IsOptional() @IsIn(ATTRIBUTIONS) executionAttribution?: string;
  @IsOptional() @IsISO8601() dateFrom?: string;
  @IsOptional() @IsISO8601() dateTo?: string;
  @IsOptional() @Type(() => Number) @IsNumber() pnlMin?: number;
  @IsOptional() @Type(() => Number) @IsNumber() pnlMax?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 25;
}
