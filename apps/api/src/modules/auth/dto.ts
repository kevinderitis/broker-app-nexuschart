import { IsEmail, IsEnum, IsString, Length, MaxLength, MinLength } from 'class-validator';
import { Role } from './roles';

export class LoginDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MinLength(1) @MaxLength(128) password!: string;
}

export class RegisterCustomerDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @Length(12, 128) password!: string;
  @IsString() @Length(12, 128) confirmPassword!: string;
  @IsString() @Length(1, 80) firstName!: string;
  @IsString() @Length(1, 80) lastName!: string;
}

export class BootstrapDto {
  @IsString() @MinLength(24) setupToken!: string;
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @Length(12, 128) password!: string;
}

export class InviteUserDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @Length(12, 128) temporaryPassword!: string;
  @IsEnum([Role.MANAGER, Role.TEAM_LEADER, Role.OPERATOR]) role!: Role;
}
