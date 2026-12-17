import { useEffect, useRef } from 'react';
import {
  AreaSeries,
  ColorType,
  CrosshairMode,
  createChart,
  type IChartApi,
  type UTCTimestamp,
} from 'lightweight-charts';

export interface BalancePoint {
  time: number;
  value: number;
}

export default function BalanceChart({ points, currency }: { points: BalancePoint[]; currency: string }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ReturnType<IChartApi['addSeries']> | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const chart = createChart(host, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: '#131722' }, textColor: '#8997aa', attributionLogo: false },
      grid: { vertLines: { color: '#1c2730' }, horzLines: { color: '#1c2730' } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: '#718096', style: 2, labelBackgroundColor: '#26384a' }, horzLine: { color: '#718096', style: 2, labelBackgroundColor: '#26384a' } },
      rightPriceScale: { borderColor: '#263344', scaleMargins: { top: 0.12, bottom: 0.08 } },
      timeScale: { borderColor: '#263344', timeVisible: false, rightOffset: 3 },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
      localization: { priceFormatter: (price: number) => `${currency} ${price.toLocaleString('en-US', { maximumFractionDigits: 2 })}` },
    });
    const series = chart.addSeries(AreaSeries, {
      lineColor: '#26a69a', topColor: 'rgba(38, 166, 154, 0.32)', bottomColor: 'rgba(38, 166, 154, 0.015)',
      lineWidth: 2, priceLineVisible: false, lastValueVisible: true,
    });
    chartRef.current = chart;
    seriesRef.current = series;
    return () => {
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [currency]);

  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart) return;
    series.setData(points.map((point) => ({ time: point.time as UTCTimestamp, value: point.value })));
    if (points.length) chart.timeScale().fitContent();
  }, [points]);

  return <div className="balance-chart" ref={hostRef} role="img" aria-label={`Balance evolution in ${currency}`} />;
}
