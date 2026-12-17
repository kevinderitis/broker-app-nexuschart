import { IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';

export class StartImpersonationDto {
  // Required, traceable reason.
  @IsString() @Length(3, 500) reason!: string;
  // Maximum session duration in minutes. Bounded by server configuration.
  @IsOptional() @IsInt() @Min(5) @Max(120) ttlMinutes?: number;
}

export class StartImpersonationSessionDto extends StartImpersonationDto {
  @IsString() @Length(1, 64) customerId!: string;
}

export class ExchangeImpersonationDto {
  @IsString() @Length(16, 256) code!: string;
}
