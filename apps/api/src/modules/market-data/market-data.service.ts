import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface CacheEntry { expires: number; data: unknown; }

const ALLOWED_DAYS = new Set(['1', '7', '14', '30', '90', '180', '365']);

@Injectable()
export class MarketDataService {
  private readonly logger = new Logger(MarketDataService.name);
  private readonly cache = new Map<string, CacheEntry>();
  private readonly base: string;
  private readonly apiKey: string | undefined;

  constructor(config: ConfigService) {
    this.base = config.get<string>('COINGECKO_BASE_URL') ?? 'https://api.coingecko.com/api/v3';
    this.apiKey = config.get<string>('COINGECKO_API_KEY') ?? config.get<string>('COINGECKO_DEMO_API_KEY');
  }

  async getAssets(limit: number) {
    const key = `assets:${limit}`;
    const cached = this.getCache(key);
    if (cached) return cached;
    const url = `${this.base}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=${limit}&page=1&sparkline=false`;
    const data = await this.fetchJson(url);
    if (!Array.isArray(data)) throw new HttpException('Respuesta inválida del proveedor de mercado', HttpStatus.BAD_GATEWAY);
    const mapped = (data as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id),
      symbol: String(row.symbol ?? '').toUpperCase(),
      name: String(row.name ?? ''),
      image: row.image ? String(row.image) : null,
      marketCapRank: typeof row.market_cap_rank === 'number' ? row.market_cap_rank : null,
      currentPrice: typeof row.current_price === 'number' ? row.current_price : null,
    }));
    this.setCache(key, mapped, 300_000);
    return mapped;
  }

  async getPrices(idsRaw: string) {
    const ids = idsRaw.split(',').map((value) => value.trim().toLowerCase()).filter(Boolean);
    if (ids.length === 0 || ids.length > 50) throw new HttpException('Lista de activos inválida', HttpStatus.BAD_REQUEST);
    if (ids.some((id) => !/^[a-z0-9-]+$/.test(id))) throw new HttpException('Identificador de activo inválido', HttpStatus.BAD_REQUEST);
    const key = `prices:${ids.join(',')}`;
    const cached = this.getCache(key);
    if (cached) return cached;
    const url = `${this.base}/simple/price?ids=${ids.join(',')}&vs_currencies=usd&include_24hr_change=true`;
    const data = await this.fetchJson(url);
    if (!data || typeof data !== 'object') throw new HttpException('Respuesta inválida del proveedor de mercado', HttpStatus.BAD_GATEWAY);
    const mapped = ids.map((id) => {
      const row = (data as Record<string, Record<string, number>>)[id] ?? {};
      return { id, price: typeof row.usd === 'number' ? row.usd : null, change24h: typeof row.usd_24h_change === 'number' ? row.usd_24h_change : null };
    });
    this.setCache(key, mapped, 60_000);
    return mapped;
  }

  async getOhlc(asset: string, daysRaw: string) {
    if (!/^[a-z0-9-]+$/.test(asset)) throw new HttpException('Activo inválido', HttpStatus.BAD_REQUEST);
    if (!ALLOWED_DAYS.has(daysRaw)) throw new HttpException('Temporalidad no soportada', HttpStatus.BAD_REQUEST);
    const days = Number(daysRaw);
    const key = `ohlc:${asset}:${days}`;
    const cached = this.getCache(key);
    if (cached) return cached;
    const url = `${this.base}/coins/${asset}/ohlc?vs_currency=usd&days=${days}`;
    const data = await this.fetchJson(url);
    if (!Array.isArray(data)) throw new HttpException('Respuesta inválida del proveedor de mercado', HttpStatus.BAD_GATEWAY);
    const candles = (data as Array<Array<number>>)
      .filter((row) => Array.isArray(row) && row.length >= 5)
      .map((row) => ({
        time: Math.floor(Number(row[0]) / 1000),
        open: Number(row[1]),
        high: Number(row[2]),
        low: Number(row[3]),
        close: Number(row[4]),
      }))
      .filter((candle) => Number.isFinite(candle.time) && Number.isFinite(candle.open) && Number.isFinite(candle.high) && Number.isFinite(candle.low) && Number.isFinite(candle.close));
    const granularity = this.deriveGranularity(candles);
    const result = { asset, provider: 'CoinGecko', vsCurrency: 'USD', days, granularity, candles };
    this.setCache(key, result, 300_000);
    return result;
  }

  status() {
    return { provider: 'CoinGecko', base: this.base, cacheEntries: this.cache.size, cachedKeys: [...this.cache.keys()] };
  }

  private deriveGranularity(candles: Array<{ time: number }>): string {
    if (candles.length < 2) return 'desconocida';
    const diffSeconds = candles[1].time - candles[0].time;
    if (diffSeconds < 3600) return `${Math.round(diffSeconds / 60)}m`;
    if (diffSeconds < 86400) return `${Math.round(diffSeconds / 3600)}h`;
    return `${Math.round(diffSeconds / 86400)}d`;
  }

  private getCache(key: string): unknown | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expires) {
      this.cache.delete(key);
      return null;
    }
    return entry.data;
  }

  private setCache(key: string, data: unknown, ttlMs: number) {
    this.cache.set(key, { expires: Date.now() + ttlMs, data });
  }

  private async fetchJson(url: string): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (this.apiKey) headers['x-cg-demo-api-key'] = this.apiKey;
      const response = await fetch(url, { headers, signal: controller.signal });
      if (response.status === 429) throw new HttpException('Límite de solicitudes del proveedor de mercado alcanzado. Intenta más tarde.', HttpStatus.TOO_MANY_REQUESTS);
      if (!response.ok) throw new HttpException(`Error del proveedor de mercado (${response.status})`, HttpStatus.BAD_GATEWAY);
      return await response.json();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error('Market data fetch failed', error instanceof Error ? error.stack : undefined);
      throw new HttpException('No se pudo consultar el proveedor de mercado', HttpStatus.BAD_GATEWAY);
    } finally {
      clearTimeout(timeout);
    }
  }
}
