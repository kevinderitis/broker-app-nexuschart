import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type PromoBannerDocument = HydratedDocument<PromoBanner>;

@Schema({ timestamps: true, collection: 'promo_banners' })
export class PromoBanner {
  @Prop({ type: Types.ObjectId, ref: 'DemoSession', default: null, index: true }) demoSessionId?: Types.ObjectId | null;
  @Prop({ required: true, trim: true, maxlength: 80 }) title!: string;
  @Prop({ trim: true, maxlength: 160, default: '' }) subtitle!: string;
  @Prop({ trim: true, maxlength: 40, default: '' }) eyebrow!: string;
  @Prop({ trim: true, maxlength: 16, default: '' }) assetSymbol!: string;
  @Prop({ trim: true, maxlength: 40, default: '' }) ctaLabel!: string;
  @Prop({ trim: true, maxlength: 500, default: '' }) ctaUrl!: string;
  @Prop({ trim: true, maxlength: 500, default: '' }) imageUrl!: string;
  @Prop({ required: true, min: 0, max: 10000, default: 0, index: true }) priority!: number;
  @Prop({ required: true, default: true, index: true }) active!: boolean;
}

export const PromoBannerSchema = SchemaFactory.createForClass(PromoBanner);
