import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { MarketDataService } from './market-data.service';
import { MarketAssetsQueryDto, MarketOhlcQueryDto, MarketPriceQueryDto } from './market-data.dto';
import { MarketRateLimitGuard } from './market-rate-limit.guard';
import { MARKET_CATEGORIES, MarketCategory } from './market-data.provider';

@Controller('market')
@UseGuards(MarketRateLimitGuard)
export class MarketDataController {
  constructor(private readonly market: MarketDataService) {}

  @Get('categories') categories() { return MARKET_CATEGORIES; }

  @Get('instruments')
  instruments(@Query('category') category?: string, @Query('query') query?: string, @Query('limit') limit?: string) {
    const cat = category && (MARKET_CATEGORIES as string[]).includes(category) ? (category as MarketCategory) : undefined;
    return this.market.getInstruments(cat, query, limit ? Math.min(100, Math.max(1, Number(limit))) : 50);
  }

  @Get('instrument')
  instrument(@Query('id') id: string) { return this.market.getPrice(id); }

  @Get('assets')
  assets(@Query() query: MarketAssetsQueryDto) { return this.market.getAssets(query.limit); }

  @Get('price')
  price(@Query() query: MarketPriceQueryDto) { return this.market.getPrices(query.ids); }

  @Get('ohlc')
  ohlc(@Query() query: MarketOhlcQueryDto) { return this.market.getOhlc(query.asset, query.days); }

  @Get('status')
  status() { return this.market.status(); }
}
