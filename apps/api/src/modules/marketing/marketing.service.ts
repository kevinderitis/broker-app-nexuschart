import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { PromoBanner, PromoBannerDocument } from './promo-banner.schema';
import { UpsertPromoBannerDto } from './marketing.dto';

@Injectable()
export class MarketingService {
  constructor(@InjectModel(PromoBanner.name) private readonly banners: Model<PromoBanner>) {}

  async list() {
    const banners = await this.banners.find().sort({ priority: 1, createdAt: -1 }).lean();
    return banners.map((banner) => this.view(banner as PromoBanner & { _id: Types.ObjectId }));
  }

  async active() {
    const banners = await this.banners.find({ active: true }).sort({ priority: 1, createdAt: -1 }).lean();
    return banners.map((banner) => this.view(banner as PromoBanner & { _id: Types.ObjectId }));
  }

  async create(dto: UpsertPromoBannerDto) {
    const banner = await this.banners.create({
      ...dto,
      priority: dto.priority ?? 0,
      active: dto.active ?? true,
    });
    return this.view(banner.toObject() as PromoBanner & { _id: Types.ObjectId });
  }

  async update(id: string, dto: UpsertPromoBannerDto) {
    this.ensureObjectId(id);
    const banner = await this.banners.findByIdAndUpdate(id, { ...dto }, { new: true, runValidators: true }).lean();
    if (!banner) throw new NotFoundException('Promo no encontrada');
    return this.view(banner as PromoBanner & { _id: Types.ObjectId });
  }

  async remove(id: string) {
    this.ensureObjectId(id);
    const banner = await this.banners.findByIdAndDelete(id).lean();
    if (!banner) throw new NotFoundException('Promo no encontrada');
    return { id, removed: true };
  }

  private view(banner: PromoBannerDocument | (PromoBanner & { _id: Types.ObjectId })) {
    return {
      id: String(banner._id),
      title: banner.title,
      subtitle: banner.subtitle ?? '',
      eyebrow: banner.eyebrow ?? '',
      assetSymbol: banner.assetSymbol ?? '',
      ctaLabel: banner.ctaLabel ?? '',
      ctaUrl: banner.ctaUrl ?? '',
      imageUrl: banner.imageUrl ?? '',
      priority: banner.priority,
      active: banner.active,
      createdAt: (banner as { createdAt?: Date }).createdAt,
      updatedAt: (banner as { updatedAt?: Date }).updatedAt,
    };
  }

  private ensureObjectId(id: string) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Promo no encontrada');
  }
}
