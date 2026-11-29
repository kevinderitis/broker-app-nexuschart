import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { MarketDataService } from './market-data.service';
import { MarketAssetsQueryDto, MarketOhlcQueryDto, MarketPriceQueryDto } from './market-data.dto';
import { MarketRateLimitGuard } from './market-rate-limit.guard';

@Controller('market')
@UseGuards(MarketRateLimitGuard)
export class MarketDataController {
  constructor(private readonly market: MarketDataService) {}

  @Get('assets')
  assets(@Query() query: MarketAssetsQueryDto) {
    return this.market.getAssets(query.limit);
  }

  @Get('price')
  price(@Query() query: MarketPriceQueryDto) {
    return this.market.getPrices(query.ids);
  }

  @Get('ohlc')
  ohlc(@Query() query: MarketOhlcQueryDto) {
    return this.market.getOhlc(query.asset, query.days);
  }

  @Get('status')
  status() {
    return this.market.status();
  }
}
