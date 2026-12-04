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
      // JwtAuthGuard usa el modelo User dentro del contexto de este módulo.
      { name: User.name, schema: UserSchema },
    ]),
  ],
  controllers: [MarketingController],
  providers: [MarketingService],
})
export class MarketingModule {}
