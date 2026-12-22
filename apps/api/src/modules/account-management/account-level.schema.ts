import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { AccountLimits, AccountLimitsSchema } from './account.schema';

export type AccountLevelDocument = HydratedDocument<AccountLevel>;

@Schema({ timestamps: true, collection: 'account_levels' })
export class AccountLevel {
  @Prop({ required: true, trim: true, minlength: 2, maxlength: 60, unique: true }) name!: string;
  @Prop({ type: Types.ObjectId, ref: 'DemoSession', default: null, index: true }) demoSessionId?: Types.ObjectId | null;
  @Prop({ trim: true, maxlength: 500, default: '' }) description!: string;
  @Prop({ required: true, min: 0, default: 0, index: true }) priority!: number;
  @Prop({ match: /^#[0-9A-Fa-f]{6}$/, default: '#64748b' }) badgeColor!: string;
  @Prop({ type: [String], default: [] }) benefits!: string[];
  @Prop({ type: AccountLimitsSchema, default: {} }) limits!: AccountLimits;
  @Prop({ required: true, default: true, index: true }) active!: boolean;
}

export const AccountLevelSchema = SchemaFactory.createForClass(AccountLevel);
