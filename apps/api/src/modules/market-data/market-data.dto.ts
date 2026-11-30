import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min, Matches } from 'class-validator';

export class MarketAssetsQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 25;
}

export class MarketPriceQueryDto {
  @IsString() @Matches(/^[A-Za-z0-9\-/:,]+$/) ids!: string;
}

export class MarketOhlcQueryDto {
  @IsString() @Matches(/^[A-Za-z0-9\-/:]+$/) asset!: string;
  @IsIn(['1', '7', '14', '30', '90', '180', '365']) days!: string;
}
