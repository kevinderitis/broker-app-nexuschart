import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from './auth';
import { createChart, CandlestickSeries, ColorType } from 'lightweight-charts';

type Asset = { id: string; symbol: string; name: string; marketCapRank: number | null; currentPrice: number | null };
type OhlcResponse = { asset: string; provider: string; vsCurrency: string; days: number; granularity: string; candles: Array<{ time: number; open: number; high: number; low: number; close: number }> };

const DAYS_OPTIONS = ['1', '7', '30', '90', '365'] as const;

export default function MarketPage() {
  const [asset, setAsset] = useState('bitcoin');
  const [days, setDays] = useState('30');
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<ReturnType<typeof createChart> | null>(null);
  const seriesRef = useRef<ReturnType<ReturnType<typeof createChart>['addSeries']> | null>(null);

  const assets = useQuery({ queryKey: ['market-assets'], queryFn: async () => (await api.get<Asset[]>('/market/assets', { params: { limit: 25 } })).data, staleTime: 300_000 });
  const ohlc = useQuery({ queryKey: ['market-ohlc', asset, days], queryFn: async () => (await api.get<OhlcResponse>('/market/ohlc', { params: { asset, days } })).data, enabled: Boolean(asset) });

  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;
    const chart = createChart(container, {
      layout: { background: { type: ColorType.Solid, color: '#131722' }, textColor: '#d1d4dc', attributionLogo: true },
      grid: { vertLines: { color: '#1e222d' }, horzLines: { color: '#1e222d' } },
      crosshair: { mode: 1 },
      rightPriceScale: { borderColor: '#2a2e39' },
      timeScale: { borderColor: '#2a2e39', timeVisible: true, secondsVisible: false },
      handleScroll: true,
      handleScale: true,
    });
    const series = chart.addSeries(CandlestickSeries, { upColor: '#26a69a', downColor: '#ef5350', borderVisible: false, wickUpColor: '#26a69a', wickDownColor: '#ef5350' });
    chartRef.current = chart;
    seriesRef.current = series;

    const ro = new ResizeObserver(() => {
      if (container && chartRef.current) {
        chartRef.current.applyOptions({ width: container.clientWidth });
      }
    });
    ro.observe(container);
    chart.applyOptions({ width: container.clientWidth, height: 420 });

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!seriesRef.current || !ohlc.data?.candles?.length) return;
    seriesRef.current.setData(ohlc.data.candles.map((candle) => ({
      time: candle.time as unknown as any,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
    })));
    chartRef.current?.timeScale().fitContent();
  }, [ohlc.data]);

  return (
    <div className="data-page">
      <div className="data-heading"><div><p className="eyebrow">DATOS DE MERCADO</p><h1>Mercado</h1></div><span className="role-pill">Proveedor: CoinGecko · Solo lectura</span></div>
      <section className="management-panel market-controls">
        <div className="detail-grid">
          <label>Activo
            <select value={asset} onChange={(event) => setAsset(event.target.value)}>
              {(assets.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.name} ({item.symbol})</option>)}
            </select>
          </label>
          <label>Temporalidad
            <select value={days} onChange={(event) => setDays(event.target.value)}>
              {DAYS_OPTIONS.map((option) => <option key={option} value={option}>{option} día{option === '1' ? '' : 's'}</option>)}
            </select>
          </label>
        </div>
        {ohlc.data && <p className="subtle">Granularidad real entregada por el proveedor: <strong>{ohlc.data.granularity}</strong> · {ohlc.data.candles.length} velas · {ohlc.data.provider}</p>}
        {ohlc.isError && <p className="error-message">No se pudieron cargar los datos de mercado. Verifica la conexión o el límite del proveedor.</p>}
      </section>
      <section className="management-panel market-chart-panel">
        <div ref={chartContainerRef} className="market-chart" />
        {ohlc.isLoading && <p className="subtle">Cargando velas…</p>}
      </section>
      <p className="subtle market-attribution">
        Gráfico por <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView</a> (Lightweight Charts, Apache 2.0). Datos de mercado por CoinGecko. Plataforma de simulación interna; no ejecuta operaciones en mercados.
      </p>
    </div>
  );
}
