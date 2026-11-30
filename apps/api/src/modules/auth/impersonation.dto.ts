import { IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';

export class StartImpersonationDto {
  // Motivo obligatorio y trazable.
  @IsString() @Length(3, 500) reason!: string;
  // Duración máxima de la sesión en minutos. Se acota por configuración en el servidor.
  @IsOptional() @IsInt() @Min(5) @Max(120) ttlMinutes?: number;
}

export class StartImpersonationSessionDto extends StartImpersonationDto {
  @IsString() @Length(1, 64) customerId!: string;
}

export class ExchangeImpersonationDto {
  @IsString() @Length(16, 256) code!: string;
}
