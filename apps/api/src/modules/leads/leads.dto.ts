import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsMongoId, IsOptional, IsString, Length, Max, MaxLength, Min } from 'class-validator';

export class CreateStaffDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @Length(12, 128) temporaryPassword!: string;
  @IsString() @Length(1, 80) firstName!: string;
  @IsString() @Length(1, 80) lastName!: string;
  @IsIn(['TEAM_LEADER', 'OPERATOR']) role!: 'TEAM_LEADER' | 'OPERATOR';
}

export class CreateTeamDto {
  @IsString() @Length(2, 80) name!: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsMongoId() leaderId!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsMongoId({ each: true }) memberIds?: string[];
  @IsOptional() @IsBoolean() active?: boolean;
}

export class UpdateTeamDto {
  @IsOptional() @IsString() @Length(2, 80) name?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsMongoId() leaderId?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsMongoId({ each: true }) memberIds?: string[];
  @IsOptional() @IsBoolean() active?: boolean;
}

export class CreateLeadDto {
  @IsString() @Length(1, 80) firstName!: string;
  @IsString() @Length(1, 80) lastName!: string;
  @IsEmail() @MaxLength(254) email!: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsString() @Length(1, 80) source!: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsMongoId() teamId?: string;
  @IsOptional() @IsMongoId() ownerId?: string;
}

export class UpdateLeadDto {
  @IsOptional() @IsIn(['NEW', 'CONTACTED', 'QUALIFIED', 'DISQUALIFIED']) status?: 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'DISQUALIFIED';
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsMongoId() teamId?: string | null;
  @IsOptional() @IsMongoId() ownerId?: string | null;
}

export class LeadQueryDto {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsIn(['NEW', 'CONTACTED', 'QUALIFIED', 'DISQUALIFIED']) status?: string;
  @IsOptional() @IsMongoId() teamId?: string;
  @IsOptional() @IsIn(['true']) unassigned?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 50;
}
