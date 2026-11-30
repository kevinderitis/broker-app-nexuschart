import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MarketCategory, MarketDataProvider, NormalizedCandle, NormalizedInstrument, NormalizedPrice } from './market-data.provider';

interface CacheEntry { expires: number; data: unknown; }

const ALLOWED_DAYS = new Set([1, 7, 14, 30, 90, 180, 365]);
const DEFAULT_FRESHNESS_MS = 120_000;

import { TwelvedataProvider } from './twelvedata.provider';

@Injectable()
export class MarketDataService {
  private readonly logger = new Logger(MarketDataService.name);
  private readonly cache = new Map<string, CacheEntry>();
  private readonly providers: MarketDataProvider[];
  private readonly freshnessMs: number;

  constructor(config: ConfigService) {
    const base = config.get<string>('COINGECKO_BASE_URL') ?? 'https://api.coingecko.com/api/v3';
    const cgApiKey = config.get<string>('COINGECKO_API_KEY') ?? config.get<string>('COINGECKO_DEMO_API_KEY');
    this.freshnessMs = Number(config.get<string>('MARKET_DATA_FRESHNESS_MS', String(DEFAULT_FRESHNESS_MS))) || DEFAULT_FRESHNESS_MS;
    this.providers = [
      new CoinGeckoProvider(base, cgApiKey, this.freshnessMs),
      new TwelvedataProvider(config),
    ];
  }

  async getInstruments(category?: MarketCategory, query?: string, limit = 50): Promise<NormalizedInstrument[]> {
    const key = `instruments:${category ?? 'ALL'}:${query ?? ''}:${limit}`;
    const cached = this.getCache(key); if (cached) return cached as NormalizedInstrument[];
    const cats = category ? [category] : (['Crypto', 'Forex', 'Stocks', 'ETFs', 'Indices', 'Precious Metals'] as MarketCategory[]);
    const rows = (await Promise.all(cats.flatMap((cat) => this.providers.filter((p) => p.supports(cat)).map((p) => p.getInstruments(cat, query, limit).catch((e: unknown) => { this.logger.warn(`Provider ${p.name} instruments failed for ${cat}: ${String(e)}`); return []; }))))).flat();
    const normalizedQuery = (query ?? '').trim().toLowerCase();
    const filtered = normalizedQuery ? rows.filter((r) => `${r.symbol} ${r.name}`.toLowerCase().includes(normalizedQuery)) : rows;
    const result = filtered.slice(0, limit);
    this.setCache(key, result, 300_000); return result;
  }

  async getPrice(instrumentId: string): Promise<NormalizedPrice | null> {
    const id = instrumentId.trim(); if (!id) return null;
    const key = `price:${id}`; const cached = this.getCache(key); if (cached) return cached as NormalizedPrice;
    for (const provider of this.providers) {
      const price = await provider.getPrice(id).catch((e: unknown) => { this.logger.warn(`Provider ${provider.name} price failed for ${id}: ${String(e)}`); return null; });
      if (price) { this.setCache(key, price, Math.min(60_000, this.freshnessMs)); return price; }
    }
    return null;
  }

  async getOhlc(asset: string, daysRaw: string | number, granularity?: string) {
    if (!/^[a-zA-Z0-9\-/:]+$/.test(asset)) throw new HttpException('Activo inválido', HttpStatus.BAD_REQUEST);
    const days = Number(daysRaw); if (!ALLOWED_DAYS.has(days)) throw new HttpException('Temporalidad no soportada', HttpStatus.BAD_REQUEST);
    const key = `ohlc:${asset}:${days}:${granularity ?? ''}`; const cached = this.getCache(key); if (cached) return cached;
    for (const provider of this.providers) {
      const result = await provider.getOhlc(asset, days, granularity).catch((e: unknown) => { this.logger.warn(`Provider ${provider.name} OHLC failed for ${asset}: ${String(e)}`); return null; });
      if (result) { this.setCache(key, result, 300_000); return result; }
    }
    throw new HttpException('No se pudo consultar el proveedor de mercado', HttpStatus.BAD_GATEWAY);
  }

  // ---- Compatibilidad con endpoints existentes ----
  async getAssets(limit: number) { return (await this.getInstruments('Crypto', undefined, limit)).map((i) => ({ id: i.id, symbol: i.symbol, name: i.name, image: i.image ?? null, marketCapRank: i.marketCapRank ?? null, currentPrice: null })); }
  async getPrices(idsRaw: string) {
    const ids = idsRaw.split(',').map((v) => v.trim()).filter(Boolean);
    if (ids.length === 0 || ids.length > 50) throw new HttpException('Lista de activos inválida', HttpStatus.BAD_REQUEST);
    const rows = await Promise.all(ids.map((id) => this.getPrice(id)));
    return ids.map((id, index) => ({ id, price: rows[index]?.price ?? null, change24h: rows[index]?.change24h ?? null }));
  }

  async getFxRate(quoteCurrency: string, accountCurrency: string): Promise<string | null> {
    const q = quoteCurrency.toUpperCase(); const a = accountCurrency.toUpperCase(); if (q === a) return '1'; return null;
  }

  status() { return { provider: this.providers.map((p) => p.name).join(','), providers: this.providers.map((p) => p.name), freshnessMs: this.freshnessMs, cacheEntries: this.cache.size, cachedKeys: [...this.cache.keys()] }; }

  private getCache(key: string): unknown | null { const e = this.cache.get(key); if (!e) return null; if (Date.now() > e.expires) { this.cache.delete(key); return null; } return e.data; }
  private setCache(key: string, data: unknown, ttlMs: number) { this.cache.set(key, { expires: Date.now() + ttlMs, data }); }
}

class CoinGeckoProvider implements MarketDataProvider {
  readonly name = 'CoinGecko';
  constructor(private readonly base: string, private readonly apiKey: string | undefined, private readonly freshnessMs: number) {}

  supports(category: MarketCategory): boolean { return category === 'Crypto'; }

  async getInstruments(category: MarketCategory, query?: string, limit = 50): Promise<NormalizedInstrument[]> {
    // No fabricar instrumentos: solo lo que CoinGecko soporta. Categorías no soportadas → [].
    if (!this.supports(category)) return [];
    const perPage = Math.min(250, Math.max(limit, 25));
    const url = `${this.base}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=${perPage}&page=1&sparkline=false&price_change_percentage=24h`;
    const data = await this.fetchJson(url); if (!Array.isArray(data)) throw new HttpException('Respuesta inválida del proveedor de mercado', HttpStatus.BAD_GATEWAY);
    const q = (query ?? '').trim().toLowerCase();
    return (data as Array<Record<string, unknown>>).filter((row) => !q || `${row.symbol} ${row.name}`.toLowerCase().includes(q)).slice(0, limit).map((row) => ({ id: String(row.id), symbol: `${String(row.symbol ?? '').toUpperCase()}/USD`, name: String(row.name ?? ''), category, provider: this.name, quoteCurrency: 'USD', image: row.image ? String(row.image) : null, marketCapRank: typeof row.market_cap_rank === 'number' ? row.market_cap_rank : null, marketStatus: null, contractSize: 1, multiplier: 1 })).filter((i) => i.symbol !== '/USD');
  }

  async getPrice(instrumentId: string): Promise<NormalizedPrice | null> {
    const id = instrumentId.trim().toLowerCase(); if (!/^[a-z0-9-]+$/.test(id)) return null;
    const url = `${this.base}/coins/markets?vs_currency=usd&ids=${id}&sparkline=false&price_change_percentage=24h`;
    const data = await this.fetchJson(url); if (!Array.isArray(data)) return null; const row = (data as Array<Record<string, unknown>>)[0]; if (!row) return null;
    const receivedAt = new Date().toISOString(); const price = typeof row.current_price === 'number' ? row.current_price : null;
    return { instrumentId: String(row.id ?? id), symbol: `${String(row.symbol ?? '').toUpperCase()}/USD`, name: String(row.name ?? ''), category: 'Crypto', price, change24h: typeof row.price_change_percentage_24h === 'number' ? row.price_change_percentage_24h : null, high24h: typeof row.high_24h === 'number' ? row.high_24h : null, low24h: typeof row.low_24h === 'number' ? row.low_24h : null, volume: typeof row.total_volume === 'number' ? row.total_volume : null, marketStatus: null, quoteCurrency: 'USD', provider: this.name, providerTimestamp: typeof row.last_updated === 'string' ? row.last_updated : null, receivedAt, fresh: price != null && (row.last_updated ? Date.now() - new Date(String(row.last_updated)).getTime() <= this.freshnessMs : true), contractSize: 1, multiplier: 1 };
  }

  async getOhlc(instrumentId: string, days: number, _granularity?: string) {
    const data = await this.fetchJson(`${this.base}/coins/${instrumentId}/ohlc?vs_currency=usd&days=${days}`); if (!Array.isArray(data)) throw new HttpException('Respuesta inválida del proveedor de mercado', HttpStatus.BAD_GATEWAY);
    const candles = (data as Array<Array<number>>).filter((r) => Array.isArray(r) && r.length >= 5).map((r) => ({ time: Math.floor(Number(r[0]) / 1000), open: Number(r[1]), high: Number(r[2]), low: Number(r[3]), close: Number(r[4]) })).filter((c) => Number.isFinite(c.time) && Number.isFinite(c.open) && Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close));
    return { instrumentId, provider: this.name, vsCurrency: 'USD', days, granularity: this.deriveGranularity(candles), candles };
  }

  private deriveGranularity(candles: Array<{ time: number }>): string { if (candles.length < 2) return 'desconocida'; const d = candles[1].time - candles[0].time; if (d < 3600) return `${Math.round(d / 60)}m`; if (d < 86400) return `${Math.round(d / 3600)}h`; return `${Math.round(d / 86400)}d`; }

  private async fetchJson(url: string): Promise<unknown> {
    const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 12_000);
    try { const headers: Record<string, string> = { Accept: 'application/json' }; if (this.apiKey) headers['x-cg-demo-api-key'] = this.apiKey; const response = await fetch(url, { headers, signal: controller.signal }); if (response.status === 429) throw new HttpException('Límite de solicitudes del proveedor de mercado alcanzado. Intenta más tarde.', HttpStatus.TOO_MANY_REQUESTS); if (!response.ok) throw new HttpException(`Error del proveedor de mercado (${response.status})`, HttpStatus.BAD_GATEWAY); return await response.json(); }
    catch (error) { if (error instanceof HttpException) throw error; throw new HttpException('No se pudo consultar el proveedor de mercado', HttpStatus.BAD_GATEWAY); } finally { clearTimeout(timeout); }
  }
}

export type { NormalizedCandle, NormalizedInstrument, NormalizedPrice };
