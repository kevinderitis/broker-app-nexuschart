import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MarketCategory, MarketDataProvider, NormalizedCandle, NormalizedInstrument, NormalizedPrice } from './market-data.provider';

@Injectable()
export class TwelvedataProvider implements MarketDataProvider {
  private readonly logger = new Logger(TwelvedataProvider.name);
  readonly name = 'Twelve Data';
  private readonly base: string;
  private readonly apiKey: string | undefined;

  constructor(config: ConfigService) {
    this.base = config.get<string>('TWELVEDATA_BASE_URL') ?? 'https://api.twelvedata.com';
    this.apiKey = config.get<string>('TWELVEDATA_API_KEY');
  }

  supports(category: MarketCategory): boolean {
    return category !== 'Crypto';
  }

  async getInstruments(category: MarketCategory, query?: string, limit = 50): Promise<NormalizedInstrument[]> {
    if (!this.supports(category)) return [];
    const symbols = this.symbolsByCategory(category);
    const q = (query ?? '').trim().toLowerCase();
    const filtered = symbols.filter((s) => !q || `${s.symbol} ${s.name}`.toLowerCase().includes(q));
    return filtered.slice(0, limit);
  }

  async getPrice(instrumentId: string): Promise<NormalizedPrice | null> {
    const symbol = instrumentId.toUpperCase();
    if (!/^[A-Z]{1,12}[\/:\-]?[A-Z]{0,12}$/.test(symbol)) return null;
    const url = `${this.base}/price?symbol=${encodeURIComponent(symbol)}&apikey=${this.apiKey}`;
    try {
      const data = await this.fetchJson(url);
      if (!data || typeof data !== 'object') {
        this.logger.warn(`Twelve Data price response invalid for ${symbol}: ${JSON.stringify(data).slice(0, 200)}`);
        return null;
      }
      const row = data as Record<string, unknown>;
      const price = typeof row.price === 'number' ? row.price : typeof row.price === 'string' ? Number(row.price) : null;
      if (!price || !Number.isFinite(price)) {
        this.logger.warn(`Twelve Data price invalid for ${symbol}: price=${row.price}`);
        return null;
      }
      const receivedAt = new Date().toISOString();
      return {
        instrumentId: symbol,
        symbol,
        name: String(row.name ?? symbol),
        category: this.categoryBySymbol(symbol),
        price,
        change24h: typeof row.percent_change === 'number' ? row.percent_change : null,
        high24h: typeof row.high === 'number' ? row.high : null,
        low24h: typeof row.low === 'number' ? row.low : null,
        volume: typeof row.volume === 'number' ? row.volume : null,
        marketStatus: null,
        quoteCurrency: this.quoteCurrencyBySymbol(symbol),
        provider: this.name,
        providerTimestamp: null,
        receivedAt,
        fresh: true,
        contractSize: 1,
        multiplier: 1,
      };
    } catch (error) {
      if (error instanceof HttpException) {
        this.logger.warn(`Twelve Data price HTTP ${error.getStatus()} for ${symbol}`);
      } else {
        this.logger.warn(`Twelve Data price error for ${symbol}: ${error instanceof Error ? error.message : String(error)}`);
      }
      return null;
    }
  }

  async getOhlc(instrumentId: string, days: number, _granularity?: string) {
    const symbol = instrumentId.toUpperCase();
    const url = `${this.base}/time_series?symbol=${encodeURIComponent(symbol)}&interval=1day&outputsize=${days}&apikey=${this.apiKey}`;
    try {
      const data = await this.fetchJson(url);
      if (!data || typeof data !== 'object') throw new HttpException('Respuesta inválida del proveedor de mercado', HttpStatus.BAD_GATEWAY);
      const row = data as Record<string, unknown>;
      const values = row.values as Array<Record<string, unknown>> | undefined;
      if (!Array.isArray(values)) throw new HttpException('Respuesta inválida del proveedor de mercado', HttpStatus.BAD_GATEWAY);
      const candles = values
        .map((v) => ({
          time: new Date(String(v.datetime)).getTime() / 1000,
          open: Number(v.open),
          high: Number(v.high),
          low: Number(v.low),
          close: Number(v.close),
          volume: Number(v.volume) || undefined,
        }))
        .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.open) && Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close))
        .sort((a, b) => a.time - b.time); // Ordenar ascendentemente por tiempo para el gráfico
      return {
        instrumentId: symbol,
        provider: this.name,
        vsCurrency: 'USD',
        days,
        granularity: '1d',
        candles,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new HttpException('No se pudo consultar el proveedor de mercado', HttpStatus.BAD_GATEWAY);
    }
  }

  private async fetchJson(url: string): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    try {
      const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal });
      if (response.status === 429) throw new HttpException('Límite de solicitudes del proveedor de mercado alcanzado. Intenta más tarde.', HttpStatus.TOO_MANY_REQUESTS);
      if (!response.ok) throw new HttpException(`Error del proveedor de mercado (${response.status})`, HttpStatus.BAD_GATEWAY);
      return await response.json();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new HttpException('No se pudo consultar el proveedor de mercado', HttpStatus.BAD_GATEWAY);
    } finally {
      clearTimeout(timeout);
    }
  }

  private symbolsByCategory(category: MarketCategory): NormalizedInstrument[] {
    const map: Record<MarketCategory, NormalizedInstrument[]> = {
      Crypto: [],
      Forex: [
        { id: 'EUR/USD', symbol: 'EUR/USD', name: 'Euro / US Dollar', category: 'Forex', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'GBP/USD', symbol: 'GBP/USD', name: 'British Pound / US Dollar', category: 'Forex', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'USD/JPY', symbol: 'USD/JPY', name: 'US Dollar / Japanese Yen', category: 'Forex', provider: 'Twelve Data', quoteCurrency: 'JPY', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'AUD/USD', symbol: 'AUD/USD', name: 'Australian Dollar / US Dollar', category: 'Forex', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'USD/CAD', symbol: 'USD/CAD', name: 'US Dollar / Canadian Dollar', category: 'Forex', provider: 'Twelve Data', quoteCurrency: 'CAD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'USD/CHF', symbol: 'USD/CHF', name: 'US Dollar / Swiss Franc', category: 'Forex', provider: 'Twelve Data', quoteCurrency: 'CHF', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'NZD/USD', symbol: 'NZD/USD', name: 'New Zealand Dollar / US Dollar', category: 'Forex', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'EUR/GBP', symbol: 'EUR/GBP', name: 'Euro / British Pound', category: 'Forex', provider: 'Twelve Data', quoteCurrency: 'GBP', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
      ],
      Stocks: [
        { id: 'AAPL', symbol: 'AAPL', name: 'Apple Inc.', category: 'Stocks', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'TSLA', symbol: 'TSLA', name: 'Tesla Inc.', category: 'Stocks', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'NVDA', symbol: 'NVDA', name: 'NVIDIA Corp.', category: 'Stocks', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'AMZN', symbol: 'AMZN', name: 'Amazon.com Inc.', category: 'Stocks', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'MSFT', symbol: 'MSFT', name: 'Microsoft Corp.', category: 'Stocks', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'GOOGL', symbol: 'GOOGL', name: 'Alphabet Inc.', category: 'Stocks', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'META', symbol: 'META', name: 'Meta Platforms Inc.', category: 'Stocks', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
      ],
      ETFs: [
        { id: 'SPY', symbol: 'SPY', name: 'SPDR S&P 500 ETF Trust', category: 'ETFs', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'QQQ', symbol: 'QQQ', name: 'Invesco QQQ Trust', category: 'ETFs', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'GLD', symbol: 'GLD', name: 'SPDR Gold Shares', category: 'ETFs', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'SLV', symbol: 'SLV', name: 'iShares Silver Trust', category: 'ETFs', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'EEM', symbol: 'EEM', name: 'iShares MSCI Emerging Markets ETF', category: 'ETFs', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
      ],
      Indices: [
        { id: 'SPX', symbol: 'SPX', name: 'S&P 500 Index', category: 'Indices', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'NDX', symbol: 'NDX', name: 'Nasdaq 100 Index', category: 'Indices', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'DJI', symbol: 'DJI', name: 'Dow Jones Industrial Average', category: 'Indices', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'RUT', symbol: 'RUT', name: 'Russell 2000 Index', category: 'Indices', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
      ],
      'Precious Metals': [
        { id: 'XAU/USD', symbol: 'XAU/USD', name: 'Gold / US Dollar', category: 'Precious Metals', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'XAG/USD', symbol: 'XAG/USD', name: 'Silver / US Dollar', category: 'Precious Metals', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
        { id: 'XPT/USD', symbol: 'XPT/USD', name: 'Platinum / US Dollar', category: 'Precious Metals', provider: 'Twelve Data', quoteCurrency: 'USD', marketCapRank: null, image: null, marketStatus: null, contractSize: 1, multiplier: 1 },
      ],
    };
    return map[category];
  }

  private categoryBySymbol(symbol: string): MarketCategory {
    const s = symbol.toUpperCase();
    if (s.includes('/USD') || s.includes('/JPY') || s.includes('/GBP') || s.includes('/CHF') || s.includes('/CAD') || s.includes('/AUD') || s.includes('/NZD')) return 'Forex';
    if (s.includes('/') && (s.includes('XAU') || s.includes('XAG') || s.includes('XPT'))) return 'Precious Metals';
    const stocks = ['AAPL', 'TSLA', 'NVDA', 'AMZN', 'MSFT', 'GOOGL', 'META'];
    if (stocks.includes(s)) return 'Stocks';
    const etfs = ['SPY', 'QQQ', 'GLD', 'SLV', 'EEM'];
    if (etfs.includes(s)) return 'ETFs';
    const indices = ['SPX', 'NDX', 'DJI', 'RUT'];
    if (indices.includes(s)) return 'Indices';
    return 'Forex';
  }

  private quoteCurrencyBySymbol(symbol: string): string {
    const s = symbol.toUpperCase();
    if (s.endsWith('/JPY')) return 'JPY';
    if (s.endsWith('/GBP')) return 'GBP';
    if (s.endsWith('/CHF')) return 'CHF';
    if (s.endsWith('/CAD')) return 'CAD';
    if (s.endsWith('/AUD')) return 'AUD';
    if (s.endsWith('/NZD')) return 'NZD';
    return 'USD';
  }
}
