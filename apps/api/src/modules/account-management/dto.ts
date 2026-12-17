import { Type } from 'class-transformer';
import { IsBoolean, IsEmail, IsInt, IsMongoId, IsNumber, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class AccountLimitsDto {
  @IsOptional() @IsInt() @Min(1) @Max(500) maxOpenPositions?: number;
  @IsOptional() @IsString() @Matches(/^\d+(\.\d{1,8})?$/) maxPositionVolume?: string;
  @IsOptional() @IsString() @Matches(/^\d+(\.\d{1,8})?$/) maxDailyLoss?: string;
  @IsOptional() @IsString() @Matches(/^\d+(\.\d{1,8})?$/) maxTotalLoss?: string;
  @IsOptional() @Type(() => Number) @Min(0) @Max(100) maxDrawdownPercent?: number;
  @IsOptional() @Type(() => Number) @Min(1) @Max(1000) maxLeverage?: number;
  @IsOptional() @Type(() => Number) @Min(0) minMarginLevel?: number;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100000) marginWarningPercent?: number;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100000) marginCallPercent?: number;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100000) criticalMarginPercent?: number;
  @IsOptional() @IsBoolean() stopLossAllowed?: boolean;
}

export class CreateAccountLevelDto {
  @IsString() @Length(2, 60) name!: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(10000) priority!: number;
  @IsOptional() @IsString() @Matches(/^#[0-9A-Fa-f]{6}$/) badgeColor?: string;
  @IsOptional() @IsString({ each: true }) @MaxLength(120, { each: true }) benefits?: string[];
  @IsOptional() @ValidateNested() @Type(() => AccountLimitsDto) limits?: AccountLimitsDto;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class CreateCustomerDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @Length(8, 128) temporaryPassword!: string;
  @IsString() @Length(1, 80) firstName!: string;
  @IsString() @Length(1, 80) lastName!: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsMongoId() levelId!: string;
  @IsOptional() @IsMongoId() teamId?: string;
  @IsOptional() @IsMongoId() ownerId?: string;
  @IsOptional() @IsString() @Matches(/^[A-Z]{3}$/) currency?: string;
}

export class CreateCustomerAccountDto {
  @IsMongoId() levelId!: string;
  @IsOptional() @IsString() @Matches(/^[A-Z]{3}$/) currency?: string;
  @IsOptional() @IsMongoId() teamId?: string;
  @IsOptional() @IsMongoId() ownerId?: string;
}

export class UpdateCustomerProfileDto {
  @IsOptional() @IsString() @Length(1, 80) firstName?: string;
  @IsOptional() @IsString() @Length(1, 80) lastName?: string;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
}

export class ChangeCustomerPasswordDto {
  @IsString() @Length(8, 128) password!: string;
  @IsString() @Length(8, 128) confirmPassword!: string;
}

export class UpdateOwnProfileDto {
  @IsOptional() @IsString() @Length(1, 80) firstName?: string;
  @IsOptional() @IsString() @Length(1, 80) lastName?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
}

export class ChangeOwnPasswordDto {
  @IsString() @MinLength(1) @MaxLength(128) currentPassword!: string;
  @IsString() @Length(8, 128) newPassword!: string;
  @IsString() @Length(8, 128) confirmPassword!: string;
}

export class UpdateCustomerStatusDto {
  @IsString() @Matches(/^(ACTIVE|SUSPENDED|CLOSED)$/) status!: 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
}

export class AssignLevelDto {
  @IsMongoId() levelId!: string;
}

export class UpdateIndividualLimitsDto {
  @ValidateNested() @Type(() => AccountLimitsDto) limits!: AccountLimitsDto;
}

export class CustomerListQueryDto {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsString() @Matches(/^(ACTIVE|SUSPENDED|CLOSED|PROVISIONING)$/) status?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 25;
}
