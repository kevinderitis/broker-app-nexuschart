import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Length, Max, MaxLength, Min } from 'class-validator';

export class UpsertPromoBannerDto {
  @IsString() @Length(1, 80) title!: string;
  @IsOptional() @IsString() @MaxLength(160) subtitle?: string;
  @IsOptional() @IsString() @MaxLength(40) eyebrow?: string;
  @IsOptional() @IsString() @MaxLength(16) assetSymbol?: string;
  @IsOptional() @IsString() @MaxLength(40) ctaLabel?: string;
  @IsOptional() @IsString() @MaxLength(500) ctaUrl?: string;
  @IsOptional() @IsString() @MaxLength(500) imageUrl?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(10000) priority?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}
