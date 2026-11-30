export type MarketCategory = 'Crypto' | 'Forex' | 'Stocks' | 'ETFs' | 'Indices' | 'Precious Metals';

export const MARKET_CATEGORIES: MarketCategory[] = ['Crypto', 'Forex', 'Stocks', 'ETFs', 'Indices', 'Precious Metals'];

export interface NormalizedInstrument {
  id: string;
  symbol: string;
  name: string;
  category: MarketCategory;
  provider: string;
  quoteCurrency: string;
  image?: string | null;
  marketCapRank?: number | null;
  marketStatus?: string | null;
  contractSize?: number;
  multiplier?: number;
}

export interface NormalizedPrice {
  instrumentId: string;
  symbol: string;
  name?: string | null;
  category?: MarketCategory;
  price: number | null;
  change24h: number | null;
  high24h?: number | null;
  low24h?: number | null;
  volume?: number | null;
  marketStatus?: string | null;
  quoteCurrency: string;
  provider: string;
  providerTimestamp: string | null;
  receivedAt: string;
  fresh: boolean;
  contractSize?: number;
  multiplier?: number;
}

export interface NormalizedCandle { time: number; open: number; high: number; low: number; close: number; volume?: number | null; }

export interface MarketDataProvider {
  readonly name: string;
  supports(category: MarketCategory): boolean;
  getInstruments(category: MarketCategory, query?: string, limit?: number): Promise<NormalizedInstrument[]>;
  getPrice(instrumentId: string): Promise<NormalizedPrice | null>;
  getOhlc(instrumentId: string, days: number, granularity?: string): Promise<{ instrumentId: string; provider: string; vsCurrency: string; days: number; granularity: string; candles: NormalizedCandle[] }>;
}
