import { IsString, IsDecimal, IsEnum, IsInt, IsOptional, Length, Matches } from 'class-validator';
import { Type } from 'class-transformer';

const DECIMAL = { maxDecimalPlaces: 8 } as const;

export class CreateDepositWithdrawalRequestDto {
  @IsEnum(['DEPOSIT', 'WITHDRAWAL']) type!: 'DEPOSIT' | 'WITHDRAWAL';
  @IsEnum(['BANK_TRANSFER', 'CRYPTO']) method!: 'BANK_TRANSFER' | 'CRYPTO';
  @Type(() => String)
  @IsString() @Matches(/^(?:0|[1-9]\d{0,17})(?:\.\d{1,8})?$/) amount!: string;
  @IsOptional() @IsString() @Length(3, 500) reason?: string;
  @IsOptional() @IsString() @Length(1, 200) reference?: string;
}

export class ApproveDepositWithdrawalRequestDto {
  @IsOptional() @IsString() @Length(3, 500) reason?: string;
}

export class RejectDepositWithdrawalRequestDto {
  @IsString() @Length(3, 500) rejectionReason!: string;
}

export class DepositWithdrawalQueryDto {
  @IsOptional() @IsEnum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']) status?: string;
  @IsOptional() @Type(() => Number) @IsInt() page?: number;
  @IsOptional() @Type(() => Number) @IsInt() pageSize?: number;
}

export class DepositWithdrawalView {
  id!: string;
  accountId!: string;
  accountNumber!: string;
  customerId!: string;
  customerEmail!: string;
  customerName!: string;
  type!: string;
  method!: string;
  amount!: string;
  currency!: string;
  status!: string;
  reason?: string;
  reference?: string;
  processedBy?: string;
  processedAt?: Date;
  rejectionReason?: string;
  ledgerEntryId?: string | null;
  createdAt!: Date;
}
