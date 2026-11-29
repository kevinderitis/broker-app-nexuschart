import { IsString, Length, Matches } from 'class-validator';

export class CreateLedgerMovementDto {
  @IsString() @Matches(/^(?:0|[1-9]\d{0,17})(?:\.\d{1,8})?$/) amount!: string;
  @IsString() @Length(3, 500) reason!: string;
}

export class CorrectLedgerEntryDto {
  @IsString() @Length(3, 500) reason!: string;
}
