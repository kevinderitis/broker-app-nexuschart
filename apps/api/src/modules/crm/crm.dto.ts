import { IsString, Length } from 'class-validator';

export class CreateCustomerNoteDto {
  @IsString() @Length(1, 2000) body!: string;
}
