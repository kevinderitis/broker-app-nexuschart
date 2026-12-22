import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Length, MaxLength, Min } from 'class-validator';

export class CreateDemoSessionDto {
  @IsOptional() @IsString() @Length(1, 120) name?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) durationMinutes?: number;
}

export class ExtendDemoSessionDto {
  @Type(() => Number) @IsInt() @Min(1) minutes!: number;
}

export class ExchangeDemoTokenDto {
  @IsString() @Length(20, 512) token!: string;
  @IsOptional() @IsIn(['CRM', 'PORTAL']) kind?: 'CRM' | 'PORTAL';
}
