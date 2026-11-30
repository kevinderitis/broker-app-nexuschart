import { Type } from 'class-transformer';
import { IsArray, IsIn, IsMongoId, IsNumber, IsOptional, IsString, Length, Max, Min, ValidateNested } from 'class-validator';

export class BroadcastNotificationDto {
  @IsString() @Length(1, 120) title!: string;
  @IsString() @Length(1, 2000) body!: string;
  @IsIn(['INFO', 'PROMOTION', 'SYSTEM']) type!: string;
  @IsIn(['ALL', 'CUSTOMERS', 'OPERATORS', 'TEAM_LEADERS', 'MANAGERS', 'LEVEL', 'CUSTOMER']) segment!: string;
  @IsOptional() @IsMongoId() levelId?: string;
  @IsOptional() @IsArray() @IsMongoId({ each: true }) customerIds?: string[];
  @IsOptional() @IsString() @IsIn(['USD', 'EUR']) benefitCurrency?: string;
  @IsOptional() @IsString() benefitAmount?: string;
}
