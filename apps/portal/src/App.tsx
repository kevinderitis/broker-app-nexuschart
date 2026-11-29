import axios from 'axios';
import { createChart, CandlestickSeries, ColorType } from 'lightweight-charts';
import { Activity, ArrowRight, CircleHelp, LogOut, ShieldCheck, WalletCards } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

interface SessionUser { id: string; email: string; role: string; }
interface AuthResponse { accessToken: string; user: SessionUser; }
interface LedgerItem { id: string; type: string; direction: string; amount: string; balanceAfter: string; currency: string; reason: string; createdAt: string; }
interface RiskSummary { status: string; equity: string; balance: string; usedMargin: string; freeMargin: string; marginLevelPercent: string | null; openPositions: number; thresholds: { marginWarningPercent: number; marginCallPercent: number; criticalMarginPercent: number }; calculatedAt: string; }
interface RiskAlertItem { id: string; previousStatus: string; status: string; marginLevelPercent: string | null; occurredAt: string; }
interface MarketAsset { id: string; symbol: string; name: string; currentPrice: number | null; }
interface MarketCandle { time: number; open: number; high: number; low: number; close: number; }
interface MarketOhlc { asset: string; provider: string; vsCurrency: string; days: number; granularity: string; candles: MarketCandle[]; }
interface PositionItem { id: string; symbol: string; side: 'LONG' | 'SHORT'; volume: string; leverage: string; entryPrice: string; currentPrice: string; currency: string | null; stopLoss: string | null; takeProfit: string | null; status: 'OPEN' | 'CLOSED'; pnl: string; createdAt: string; closedAt: string | null; }
interface CustomerAccount { id: string; email: string; firstName: string; lastName: string; status: string; account: { id: string; accountNumber: string; balance: string; currency: string; status: string; level: null | { name: string; description: string; badgeColor: string; benefits: string[]; limits: Record<string, unknown> | null }; individualLimits: Record<string, unknown> | null }; }
const api = axios.create({ baseURL: '/api/v1', withCredentials: true });
let accessToken: string | undefined;
api.interceptors.request.use((request) => { if (accessToken) request.headers.Authorization = `Bearer ${accessToken}`; return request; });

function requestErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    const response = error.response?.data as { message?: string | string[] } | undefined;
    const message = Array.isArray(response?.message) ? response.message.join(', ') : response?.message;
    return `No se pudo consultar la cuenta${error.response?.status ? ` (${error.response.status})` : ''}: ${message ?? error.message}`;
  }
  return error instanceof Error ? error.message : 'No se pudo consultar la cuenta.';
}

export default function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [account, setAccount] = useState<CustomerAccount | null>(null);
  const [accountLoading, setAccountLoading] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [movements, setMovements] = useState<LedgerItem[]>([]);
  const [movementsError, setMovementsError] = useState(false);
  const [positions, setPositions] = useState<PositionItem[]>([]);
  const [positionsError, setPositionsError] = useState(false);
  const [riskSummary, setRiskSummary] = useState<RiskSummary | null>(null);
  const [riskAlerts, setRiskAlerts] = useState<RiskAlertItem[]>([]);
  const [riskError, setRiskError] = useState(false);
  const [marketAssets, setMarketAssets] = useState<MarketAsset[]>([]);
  const [marketAsset, setMarketAsset] = useState('bitcoin');
  const [marketDays, setMarketDays] = useState('30');
  const [marketOhlc, setMarketOhlc] = useState<MarketOhlc | null>(null);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketError, setMarketError] = useState(false);
  const marketChartRef = useRef<HTMLDivElement | null>(null);
  const marketChartInstance = useRef<ReturnType<typeof createChart> | null>(null);
  const marketSeriesInstance = useRef<ReturnType<ReturnType<typeof createChart>['addSeries']> | null>(null);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [firstName, setFirstName] = useState(''); const [lastName, setLastName] = useState(''); const [registering, setRegistering] = useState(false); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.post<AuthResponse>('/auth/refresh').then(({ data }) => {
      if (data.user.role === 'CUSTOMER') { accessToken = data.accessToken; setUser(data.user); }
      else void api.post('/auth/logout');
    }).catch(() => undefined).finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (!user) return;
    setAccountLoading(true);
    api.get<CustomerAccount>('/accounts/me').then(async ({ data }) => { setAccount(data); setAccountError(null); try { const result = await api.get<{ items: LedgerItem[] }>('/transactions/me', { params: { page: 1, pageSize: 50 } }); setMovements(result.data.items); } catch { setMovementsError(true); } try { const result = await api.get<{ items: PositionItem[] }>('/positions/me', { params: { page: 1, pageSize: 50 } }); setPositions(result.data.items); } catch { setPositionsError(true); } }).catch((caught: unknown) => { setAccountError(requestErrorMessage(caught)); }).finally(() => setAccountLoading(false));
  }, [user]);
  useEffect(() => {
    let cancelled = false;
    api.get<MarketAsset[]>('/market/assets', { params: { limit: 25 } }).then(({ data }) => { if (!cancelled) setMarketAssets(data); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!marketAsset) return;
    setMarketLoading(true); setMarketError(false);
    api.get<MarketOhlc>('/market/ohlc', { params: { asset: marketAsset, days: marketDays } }).then(({ data }) => { setMarketOhlc(data); }).catch(() => { setMarketError(true); }).finally(() => setMarketLoading(false));
  }, [marketAsset, marketDays]);
  useEffect(() => {
    const container = marketChartRef.current;
    if (!container || marketChartInstance.current) return;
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
    marketChartInstance.current = chart;
    marketSeriesInstance.current = series;
    const ro = new ResizeObserver(() => {
      if (container && marketChartInstance.current) {
        marketChartInstance.current.applyOptions({ width: container.clientWidth });
      }
    });
    ro.observe(container);
    chart.applyOptions({ width: container.clientWidth, height: 360 });
    return () => {
      ro.disconnect();
      chart.remove();
      marketChartInstance.current = null;
      marketSeriesInstance.current = null;
    };
  }, []);
  useEffect(() => {
    if (!marketSeriesInstance.current || !marketOhlc?.candles?.length) return;
    marketSeriesInstance.current.setData(marketOhlc.candles.map((candle) => ({ time: candle.time as unknown as any, open: candle.open, high: candle.high, low: candle.low, close: candle.close })));
    marketChartInstance.current?.timeScale().fitContent();
  }, [marketOhlc]);
  useEffect(() => {
    if (!user) return;
    const refreshRisk = async () => {
      try { const result = await api.get<RiskSummary>('/risk/me'); setRiskSummary(result.data); const alertResult = await api.get<{ items: RiskAlertItem[] }>('/risk/alerts/me', { params: { page: 1, pageSize: 10 } }); setRiskAlerts(alertResult.data.items); setRiskError(false); } catch { setRiskError(true); }
    };
    void refreshRisk();
    const timer = window.setInterval(() => void refreshRisk(), 60_000);
    return () => window.clearInterval(timer);
  }, [user]);
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const { data } = await api.post<AuthResponse>(registering ? '/auth/register' : '/auth/login', registering ? { firstName, lastName, email, password } : { email, password });
      if (data.user.role !== 'CUSTOMER') { await api.post('/auth/logout'); throw new Error('Esta cuenta es de uso interno.'); }
      accessToken = data.accessToken; setUser(data.user);
    } catch (caught) {
      const serverMessage = axios.isAxiosError(caught) ? (caught.response?.data as { message?: string } | undefined)?.message : undefined;
      setError(serverMessage ?? (caught instanceof Error ? caught.message : 'No se pudo iniciar sesión. Revisa tus datos.'));
    } finally { setBusy(false); }
  }
  async function signout() { try { await api.post('/auth/logout'); } finally { accessToken = undefined; setUser(null); } }

  if (loading) return <div className="loading"><span/>Cargando sesión segura…</div>;
  if (!user) return <main className="login-shell"><section className="login-card"><a className="brand" href="/"><span className="mark"><Activity size={20}/></span>NEXUS<span>CHART</span></a><p className="eyebrow">PORTAL DE CLIENTES</p><h1>{registering ? 'Crea tu perfil.' : 'Tu cuenta, en un solo lugar.'}</h1><p className="muted">{registering ? 'Regístrate con tu correo para crear tu perfil de cliente.' : 'Consulta la información de tu cuenta y comunícate con nuestro equipo.'}</p><form onSubmit={submit}>{registering && <><label>Nombre<input autoComplete="given-name" required maxLength={80} value={firstName} onChange={(event) => setFirstName(event.target.value)}/></label><label>Apellido<input autoComplete="family-name" required maxLength={80} value={lastName} onChange={(event) => setLastName(event.target.value)}/></label></>}<label>Correo electrónico<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)}/></label><label>Contraseña<input type="password" autoComplete={registering ? 'new-password' : 'current-password'} minLength={registering ? 12 : undefined} required value={password} onChange={(event) => setPassword(event.target.value)}/></label>{error && <p className="error" role="alert">{error}</p>}<button disabled={busy}>{busy ? (registering ? 'Creando perfil…' : 'Verificando…') : registering ? 'Crear perfil' : 'Iniciar sesión'}<ArrowRight size={16}/></button></form><button className="mode-toggle" type="button" onClick={() => { setRegistering((current) => !current); setError(''); }}>{registering ? 'Ya tengo una cuenta · Iniciar sesión' : '¿Eres nuevo? Crear perfil'}</button><p className="security"><ShieldCheck size={15}/> Acceso seguro y privado</p></section><p className="footnote">NEXUSCHART es una plataforma de gestión y simulación interna; no ejecuta operaciones en mercados.</p></main>;
  return <div className="portal"><header><a className="brand" href="/"><span className="mark"><Activity size={18}/></span>NEXUS<span>CHART</span></a><div className="header-actions"><span>{user.email}</span><button className="icon" aria-label="Cerrar sesión" onClick={() => void signout()}><LogOut size={18}/></button></div></header><main><p className="eyebrow">PORTAL DE CLIENTES</p><h1>Hola, {account?.firstName || user.email.split('@')[0]}</h1><p className="muted">Resumen de la cuenta asociada a tu perfil.</p>{accountLoading ? <p className="empty">Cargando información de la cuenta…</p> : accountError || !account ? <section className="portal-empty"><WalletCards/><h2>No hay información de cuenta disponible</h2><p>{accountError ?? 'Tu perfil todavía no tiene una cuenta operativa asociada.'}</p><p>Contacta con tu representante para obtener ayuda.</p></section> : <><section className="account-summary"><div><span>NÚMERO DE CUENTA</span><strong>{account.account.accountNumber}</strong></div><div><span>SALDO DISPONIBLE</span><strong>{account.account.balance} {account.account.currency}</strong></div><div><span>ESTADO</span><strong className="account-status">{account.account.status === 'ACTIVE' ? 'Activa' : account.account.status}</strong></div><div><span>NIVEL</span><strong>{account.account.level?.name ?? 'Sin nivel asignado'}</strong></div></section>{account.account.level?.benefits?.length ? <section className="benefit-card"><h2>Beneficios de tu nivel</h2><ul>{account.account.level.benefits.map((benefit) => <li key={benefit}>{benefit}</li>)}</ul></section> : null}<section className="benefit-card risk-summary"><h2>Riesgo de cuenta</h2>{riskError || !riskSummary ? <p className="muted">No se pudo consultar el estado de margen.</p> : <><span className={`portal-risk-status ${riskSummary.status.toLowerCase()}`}>{riskSummary.status === 'HEALTHY' ? 'Saludable' : riskSummary.status.replaceAll('_', ' ')}</span><div className="portal-risk-metrics"><div><span>Equity</span><strong>{riskSummary.equity} {account.account.currency}</strong></div><div><span>Margen usado</span><strong>{riskSummary.usedMargin} {account.account.currency}</strong></div><div><span>Margen libre</span><strong>{riskSummary.freeMargin} {account.account.currency}</strong></div><div><span>Nivel de margen</span><strong>{riskSummary.marginLevelPercent ? `${Number(riskSummary.marginLevelPercent).toLocaleString('es', { maximumFractionDigits: 2 })}%` : '—'}</strong></div></div>{riskAlerts.length > 0 && <div className="portal-risk-alerts"><h3>Alertas recientes</h3>{riskAlerts.map((alert) => <p key={alert.id}>{alert.status === 'HEALTHY' ? 'Recuperación' : alert.status.replaceAll('_', ' ')} · {alert.marginLevelPercent ? `${alert.marginLevelPercent}%` : '—'} · {new Date(alert.occurredAt).toLocaleString('es')}</p>)}</div>}<small>Umbrales: warning {riskSummary.thresholds.marginWarningPercent}% · call {riskSummary.thresholds.marginCallPercent}% · critical {riskSummary.thresholds.criticalMarginPercent}%</small></>}</section><section className="benefit-card"><h2>Mis posiciones</h2>{positionsError ? <p className="muted">No se pudo cargar el historial de posiciones.</p> : positions.length ? <div className="movement-list">{positions.map((position) => <article key={position.id}><div><strong>{position.symbol} · {position.side === 'LONG' ? 'Compra' : 'Venta'} · {position.status === 'OPEN' ? 'Abierta' : 'Cerrada'}</strong><span>Volumen {position.volume} · Apalancamiento {position.leverage}× · Entrada {position.entryPrice} · Referencia {position.currentPrice}</span><span>Stop Loss {position.stopLoss ?? '—'} · Take Profit {position.takeProfit ?? '—'}</span></div><div className="movement-amount"><strong>{Number(position.pnl).toLocaleString('es', { maximumFractionDigits: 8 })} {position.currency}</strong><span>{position.status === 'OPEN' ? 'P/L estimado' : 'P/L al cierre'}</span></div></article>)}</div> : <p className="muted">Todavía no hay posiciones registradas.</p>}</section><section className="benefit-card"><h2>Mercado</h2><div className="market-controls"><label>Activo<select value={marketAsset} onChange={(event) => setMarketAsset(event.target.value)}>{marketAssets.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.symbol})</option>)}</select></label><label>Temporalidad<select value={marketDays} onChange={(event) => setMarketDays(event.target.value)}><option value="1">1 día</option><option value="7">7 días</option><option value="30">30 días</option><option value="90">90 días</option><option value="365">365 días</option></select></label></div>{marketOhlc && <p className="muted">Granularidad real: {marketOhlc.granularity} · {marketOhlc.candles.length} velas · {marketOhlc.provider}</p>}{marketError && <p className="error" role="alert">No se pudieron cargar los datos de mercado.</p>}{marketLoading && <p className="muted">Cargando velas…</p>}<div ref={marketChartRef} className="market-chart"/><p className="muted market-attribution">Gráfico por <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView</a> (Lightweight Charts, Apache 2.0). Datos por CoinGecko.</p></section>
<section className="benefit-card"><h2>Movimientos de saldo</h2>{movementsError ? <p className="muted">No se pudo cargar el historial de movimientos.</p> : movements.length ? <div className="movement-list">{movements.map((item) => <article key={item.id}><div><strong>{item.type === 'CORRECTION' ? 'Corrección' : item.direction === 'CREDIT' ? 'Acreditación' : 'Débito'}</strong><span>{item.reason} · {new Date(item.createdAt).toLocaleString('es')}</span></div><div className="movement-amount"><strong>{item.direction === 'DEBIT' ? '−' : '+'}{item.amount} {item.currency}</strong><span>Saldo: {item.balanceAfter} {item.currency}</span></div></article>)}</div> : <p className="muted">Todavía no hay movimientos registrados.</p>}</section></>}<section className="cards"><article><CircleHelp/><h2>Ayuda</h2><p>El centro de comunicaciones se habilitará en la fase de chat y soporte.</p></article></section><p className="empty">La plataforma no ejecuta operaciones en mercados financieros.</p></main></div>;
}
