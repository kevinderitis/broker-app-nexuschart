import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { api } from './auth';
import type { PriceCandle } from './PriceChart';

const PriceChart = lazy(() => import('./PriceChart'));

type Asset = { id: string; symbol: string; name: string; marketCapRank: number | null; currentPrice: number | null };
type OhlcResponse = { asset: string; provider: string; vsCurrency: string; days: number; granularity: string; candles: PriceCandle[] };
type MarketPrice = { id: string; price: number | null; change24h: number | null };

const PERIODS = [
  { label: '24H', days: '1' },
  { label: '7D', days: '7' },
  { label: '14D', days: '14' },
  { label: '30D', days: '30' },
  { label: '90D', days: '90' },
  { label: '1Y', days: '365' },
] as const;

const formatPrice = (value: number | null | undefined, currency = 'USD') => value == null
  ? '—'
  : new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: value < 1 ? 6 : 2 }).format(value);

export default function MarketPage() {
  const [asset, setAsset] = useState('bitcoin');
  const [days, setDays] = useState<(typeof PERIODS)[number]['days']>('30');

  const assets = useQuery({
    queryKey: ['market-assets'],
    queryFn: async () => (await api.get<Asset[]>('/market/assets', { params: { limit: 25 } })).data,
    staleTime: 300_000,
  });
  const selectedAsset = assets.data?.find((item) => item.id === asset);
  const ohlc = useQuery({
    queryKey: ['market-ohlc', asset, days],
    queryFn: async () => (await api.get<OhlcResponse>('/market/ohlc', { params: { asset, days } })).data,
    enabled: Boolean(asset),
    staleTime: 60_000,
  });
  const prices = useQuery({
    queryKey: ['market-price', asset],
    queryFn: async () => (await api.get<MarketPrice[]>('/market/price', { params: { ids: asset } })).data,
    enabled: Boolean(asset),
    refetchInterval: 60_000,
  });
  const price = prices.data?.[0]?.price ?? selectedAsset?.currentPrice ?? null;
  const change = prices.data?.[0]?.change24h;
  const candles = ohlc.data?.candles ?? [];
  const lastCandle = candles.at(-1);

  return (
    <div className="data-page market-page">
      <div className="data-heading market-page-heading">
        <div><p className="eyebrow">MERCADO</p><h1>Charts</h1><p className="subtle">Gráficos propios con datos de mercado del proveedor.</p></div>
        <span className="role-pill">Solo lectura · {ohlc.data?.provider ?? 'CoinGecko'}</span>
      </div>

      <section className="management-panel market-terminal">
        <header className="market-instrument-header">
          <label className="market-asset-select">Instrumento
            <select value={asset} onChange={(event) => setAsset(event.target.value)} disabled={assets.isLoading}>
              {(assets.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.symbol} · {item.name}</option>)}
            </select>
          </label>
          <div className="market-instrument-quote">
            <strong>{formatPrice(price)}</strong>
            <span className={change == null ? '' : change >= 0 ? 'quote-positive' : 'quote-negative'}>
              {change == null ? 'Cambio 24 h no disponible' : `${change >= 0 ? '+' : ''}${change.toFixed(2)}% · 24 h`}
            </span>
          </div>
          {lastCandle && <div className="market-ohlc-strip">
            <span><small>O</small>{formatPrice(lastCandle.open)}</span>
            <span><small>H</small>{formatPrice(lastCandle.high)}</span>
            <span><small>L</small>{formatPrice(lastCandle.low)}</span>
            <span><small>C</small>{formatPrice(lastCandle.close)}</span>
          </div>}
        </header>

        <div className="market-chart-toolbar">
          <div className="market-periods" role="group" aria-label="Período del gráfico">
            {PERIODS.map((period) => <button key={period.days} type="button" className={days === period.days ? 'active' : ''} aria-pressed={days === period.days} onClick={() => setDays(period.days)}>{period.label}</button>)}
          </div>
          <span>{ohlc.data ? `${ohlc.data.candles.length} velas · ${ohlc.data.granularity}` : 'Granularidad según disponibilidad del proveedor'}</span>
        </div>

        {assets.isError && <p className="error-message market-inline-error">No se pudo cargar la lista de activos.</p>}
        <Suspense fallback={<div className="price-chart-frame"><div className="price-chart-state">Preparando gráfico…</div></div>}>
          <PriceChart candles={candles} loading={ohlc.isLoading} error={ohlc.isError} currency={ohlc.data?.vsCurrency ?? 'USD'} granularity={ohlc.data?.granularity ?? ''} />
        </Suspense>
        <footer className="market-chart-footer"><span>Fuente: {ohlc.data?.provider ?? 'CoinGecko'}</span><span>Las velas y períodos reflejan los datos disponibles del proveedor.</span></footer>
      </section>
    </div>
  );
}
