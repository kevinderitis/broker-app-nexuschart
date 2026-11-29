import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsMongoId, IsNumber, IsOptional, IsString, Length, Max, MaxLength, Min } from 'class-validator';

export class CreatePositionDto {
  @IsMongoId() accountId!: string;
  @IsString() @Length(2, 24) symbol!: string;
  @IsIn(['LONG', 'SHORT']) side!: 'LONG' | 'SHORT';
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 8 }) @Min(0.00000001) volume!: number;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(1) @Max(1000) leverage!: number;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 8 }) @Min(0.00000001) entryPrice!: number;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 8 }) @Min(0.00000001) stopLoss?: number;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 8 }) @Min(0.00000001) takeProfit?: number;
}

export class UpdatePositionDto {
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 8 }) @Min(0.00000001) volume?: number;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(1) @Max(1000) leverage?: number;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 8 }) @Min(0.00000001) currentPrice?: number;
  @IsOptional() @Transform(({ value }) => value === null ? null : Number(value)) @IsNumber({ maxDecimalPlaces: 8 }) @Min(0.00000001) stopLoss?: number | null;
  @IsOptional() @Transform(({ value }) => value === null ? null : Number(value)) @IsNumber({ maxDecimalPlaces: 8 }) @Min(0.00000001) takeProfit?: number | null;
}

export class ClosePositionDto {
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 8 }) @Min(0.00000001) closePrice!: number;
  @IsString() @Length(3, 500) reason!: string;
}

export class PositionListQueryDto {
  @IsOptional() @IsIn(['OPEN', 'CLOSED']) status?: string;
  @IsOptional() @IsString() @MaxLength(24) symbol?: string;
  @IsOptional() @IsMongoId() customerId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 25;
}
