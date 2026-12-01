import { useEffect, useRef } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  createChart,
  type IChartApi,
  type UTCTimestamp,
} from 'lightweight-charts';

export interface PriceCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

function formatMobilePrice(price: number) {
  if (!Number.isFinite(price)) return '';
  const abs = Math.abs(price);
  if (abs >= 1_000_000_000) return `${(price / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${(price / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(price / 1_000).toFixed(1)}K`;
  if (abs >= 100) return price.toFixed(0);
  if (abs >= 1) return price.toFixed(1);
  return price.toFixed(3);
}

interface PriceChartProps {
  candles: PriceCandle[];
  loading: boolean;
  error: boolean;
  currency: string;
  granularity: string;
}

export default function PriceChart({ candles, loading, error, currency, granularity }: PriceChartProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ReturnType<IChartApi['addSeries']> | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const isMobile = window.matchMedia('(max-width: 760px)').matches;
    const chart = createChart(host, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: '#131722' }, textColor: '#8997aa', attributionLogo: false },
      grid: { vertLines: { color: '#1c2730' }, horzLines: { color: '#1c2730' } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: '#718096', style: 2, labelBackgroundColor: '#26384a' }, horzLine: { color: '#718096', style: 2, labelBackgroundColor: '#26384a' } },
      rightPriceScale: {
        borderColor: '#263344',
        scaleMargins: { top: 0.12, bottom: 0.08 },
        minimumWidth: isMobile ? 48 : 0,
        borderVisible: !isMobile,
        ticksVisible: !isMobile,
        entireTextOnly: isMobile,
      },
      localization: isMobile ? { priceFormatter: formatMobilePrice } : undefined,
      timeScale: { borderColor: '#263344', timeVisible: true, secondsVisible: false, rightOffset: 4, barSpacing: 9, minBarSpacing: 4 },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
    });
    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#26a69a', downColor: '#ef5350', borderVisible: false,
      wickUpColor: '#26a69a', wickDownColor: '#ef5350',
    });
    chartRef.current = chart;
    seriesRef.current = series;

    return () => {
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart) return;
    series.setData(candles.map((candle) => ({
      time: candle.time as UTCTimestamp,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
    })));
    if (candles.length) chart.timeScale().fitContent();
  }, [candles]);

  return (
    <div className="price-chart-frame" role="img" aria-label={`Gráfico de velas en ${currency}`}>
      <div ref={hostRef} className="price-chart-canvas" />
      {loading && <div className="price-chart-state" role="status">Cargando datos de mercado…</div>}
      {!loading && error && <div className="price-chart-state price-chart-error" role="alert">No se pudo cargar el gráfico. Intenta nuevamente más tarde.</div>}
      {!loading && !error && candles.length === 0 && <div className="price-chart-state">No hay velas disponibles para este período.</div>}
      <span className="chart-source-badge">{granularity || 'Datos del proveedor'}</span>
    </div>
  );
}
