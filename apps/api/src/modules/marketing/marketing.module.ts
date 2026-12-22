import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { User, UserSchema } from '../auth/user.schema';
import { MarketingController } from './marketing.controller';
import { MarketingService } from './marketing.service';
import { PromoBanner, PromoBannerSchema } from './promo-banner.schema';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([
      { name: PromoBanner.name, schema: PromoBannerSchema },
      // JwtAuthGuard uses the User model within this module's context.
      { name: User.name, schema: UserSchema },
    ]),
  ],
  controllers: [MarketingController],
  providers: [MarketingService],
  exports: [MarketingService],
})
export class MarketingModule {}
