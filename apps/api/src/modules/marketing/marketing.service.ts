import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { PromoBanner, PromoBannerDocument } from './promo-banner.schema';
import { UpsertPromoBannerDto } from './marketing.dto';
import { demoScope, type DemoScopedActor } from '../demo-environments/demo-scope';

@Injectable()
export class MarketingService {
  constructor(@InjectModel(PromoBanner.name) private readonly banners: Model<PromoBanner>) {}

  async list(actor?: DemoScopedActor) {
    const banners = await this.banners.find({ ...demoScope(actor) }).sort({ priority: 1, createdAt: -1 }).lean();
    return banners.map((banner) => this.view(banner as PromoBanner & { _id: Types.ObjectId }));
  }

  async active(actor?: DemoScopedActor) {
    const banners = await this.banners.find({ active: true, ...demoScope(actor) }).sort({ priority: 1, createdAt: -1 }).lean();
    return banners.map((banner) => this.view(banner as PromoBanner & { _id: Types.ObjectId }));
  }

  async create(dto: UpsertPromoBannerDto, actor?: DemoScopedActor) {
    const banner = await this.banners.create({
      ...dto,
      ...demoScope(actor),
      priority: dto.priority ?? 0,
      active: dto.active ?? true,
    });
    return this.view(banner.toObject() as PromoBanner & { _id: Types.ObjectId });
  }

  async update(id: string, dto: UpsertPromoBannerDto, actor?: DemoScopedActor) {
    this.ensureObjectId(id);
    const banner = await this.banners.findOneAndUpdate({ _id: id, ...demoScope(actor) }, { ...dto }, { new: true, runValidators: true }).lean();
    if (!banner) throw new NotFoundException('Promo not found');
    return this.view(banner as PromoBanner & { _id: Types.ObjectId });
  }

  async remove(id: string, actor?: DemoScopedActor) {
    this.ensureObjectId(id);
    const banner = await this.banners.findOneAndDelete({ _id: id, ...demoScope(actor) }).lean();
    if (!banner) throw new NotFoundException('Promo not found');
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
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Promo not found');
  }
}
