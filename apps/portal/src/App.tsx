import axios from 'axios';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Activity, Bell, ChartCandlestick, LayoutDashboard, ScrollText, WalletCards } from 'lucide-react';
import { io, Socket } from 'socket.io-client';
import type { BalancePoint } from './BalanceChart';
import type { PriceCandle } from './PriceChart';

const BalanceChart = lazy(() => import('./BalanceChart'));
const PriceChart = lazy(() => import('./PriceChart'));

interface SessionUser { id: string; email: string; role: string; }
interface AuthResponse { accessToken: string; user: SessionUser; }
interface ImpersonationContext {
  id: string; status: string; readOnly: boolean; reason: string; startedAt: string; expiresAt: string; endedAt: string | null; endReason: string | null;
  durationMinutes: number; actionCount: number; lastActionAt: string | null;
  admin: { id: string; email: string; firstName: string | null; lastName: string | null; role: string } | null;
  customer: { id: string; email: string; firstName: string | null; lastName: string | null; status: string | null } | null;
}
interface ImpersonationExchangeResponse { accessToken: string; tokenType: string; expiresAt: string; session: ImpersonationContext; user: SessionUser; }
const IMPERSONATION_KEY = 'nexus_impersonation';
interface LedgerItem { id: string; type: string; direction: string; amount: string; balanceAfter: string; currency: string; reason: string; createdAt: string; actorId?: string; actorRole?: string; }
interface RiskSummary { status: string; equity: string; balance: string; usedMargin: string; freeMargin: string; marginLevelPercent: string | null; openPositions: number; thresholds: { marginWarningPercent: number; marginCallPercent: number; criticalMarginPercent: number }; calculatedAt: string; }
interface RiskAlertItem { id: string; previousStatus: string; status: string; marginLevelPercent: string | null; occurredAt: string; }
interface PositionItem { id: string; symbol: string; side: 'LONG' | 'SHORT'; volume: string; leverage: string; entryPrice: string; currentPrice: string; currency: string | null; stopLoss: string | null; takeProfit: string | null; status: 'OPEN' | 'CLOSED'; pnl: string; createdAt: string; closedAt: string | null; }
interface CustomerAccount { id: string; email: string; firstName: string; lastName: string; status: string; account: { id: string; accountNumber: string; balance: string; currency: string; status: string; level: null | { name: string; description: string; badgeColor: string; benefits: string[]; limits: Record<string, unknown> | null }; individualLimits: Record<string, unknown> | null }; }
interface MarketAsset { id: string; symbol: string; name: string; currentPrice: number | null; }
interface MarketOhlc { asset: string; provider: string; vsCurrency: string; days: number; granularity: string; candles: PriceCandle[]; }
interface PortalNotification { id: string; type: string; title: string; body: string; action: string; actionUrl: string; status: string; createdAt: string; }
interface MarketPrice { id: string; price: number | null; change24h: number | null; }

type Section = 'dashboard' | 'chart' | 'positions' | 'trades' | 'deposits';

const SECTION_NAMES: Record<Section, string> = {
  dashboard: 'Dashboard',
  chart: 'Charts',
  positions: 'Open Positions',
  trades: 'Trade History',
  deposits: 'Deposits & Withdrawals',
};

const SECTION_ICONS = {
  dashboard: LayoutDashboard,
  chart: ChartCandlestick,
  positions: Activity,
  trades: ScrollText,
  deposits: WalletCards,
} satisfies Record<Section, typeof LayoutDashboard>;

const formatMoney = (value: number | string, currency = 'USD') => new Intl.NumberFormat('es', {
  maximumFractionDigits: 2,
}).format(Number(value)) + ` ${currency}`;

const formatPrice = (value: number | string | null | undefined) => value == null
  ? '—'
  : new Intl.NumberFormat('es', { maximumFractionDigits: 8 }).format(Number(value));

const api = axios.create({ baseURL: '/api/v1', withCredentials: true });
let accessToken: string | undefined;
api.interceptors.request.use((request) => { if (accessToken) request.headers.Authorization = `Bearer ${accessToken}`; return request; });

function readStoredImpersonation(): { token: string; context: ImpersonationContext } | null {
  try { const raw = sessionStorage.getItem(IMPERSONATION_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function clearStoredImpersonation() { try { sessionStorage.removeItem(IMPERSONATION_KEY); } catch { /* ignore */ } }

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
  const [loading, setLoading] = useState(true);
  const [impersonation, setImpersonation] = useState<ImpersonationContext | null>(null);
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [firstName, setFirstName] = useState(''); const [lastName, setLastName] = useState(''); const [registering, setRegistering] = useState(false); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);

  const [marketAssets, setMarketAssets] = useState<MarketAsset[]>([]);
  const [marketAsset, setMarketAsset] = useState('bitcoin');
  const [marketDays, setMarketDays] = useState('30');
  const [marketOhlc, setMarketOhlc] = useState<MarketOhlc | null>(null);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketError, setMarketError] = useState(false);
  const [marketPrice, setMarketPrice] = useState<MarketPrice | null>(null);

  const [section, setSection] = useState<Section>('dashboard');
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  useEffect(() => { if (!userMenuOpen) return; const handler = () => setUserMenuOpen(false); window.addEventListener('click', handler); return () => window.removeEventListener('click', handler); }, [userMenuOpen]);
  const [chatOpen, setChatOpen] = useState(() => { try { return sessionStorage.getItem('chatOpen') === '1'; } catch { return false; } });
  const [chatConvId, setChatConvId] = useState<string | null>(() => { try { return sessionStorage.getItem('chatConvId'); } catch { return null; } });
  const chatConvIdRef = useRef<string | null>(null);
  const [chatMessages, setChatMessages] = useState<Array<{ id: string; senderRole: string; body: string; createdAt: string; internal: boolean }>>([]);
  const [chatBody, setChatBody] = useState('');
  const [loadingMoreMessages, setLoadingMoreMessages] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  useEffect(() => { try { sessionStorage.setItem('chatOpen', chatOpen ? '1' : '0'); } catch {} }, [chatOpen]);
  useEffect(() => { try { if (chatConvId) sessionStorage.setItem('chatConvId', chatConvId); else sessionStorage.removeItem('chatConvId'); } catch {} }, [chatConvId]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<PortalNotification[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const readNotificationIds = useRef<Set<string>>(new Set());
  const applyNotifications = (data: PortalNotification[]) => {
    const visible = data
      .filter((n) => n.status !== 'DISMISSED')
      .map((n) => readNotificationIds.current.has(n.id) ? { ...n, status: 'READ' } : n);
    setNotifications(visible);
    setUnreadNotifications(visible.filter((n) => n.status === 'UNREAD').length);
  };
  useEffect(() => { if (chatMessagesRef.current) chatMessagesRef.current.scrollTop = chatMessagesRef.current.scrollHeight; }, [chatMessages, chatOpen]);
  useEffect(() => { chatConvIdRef.current = chatConvId; }, [chatConvId]);
  const [chatSending, setChatSending] = useState(false);
  const chatSocketRef = useRef<Socket | null>(null);
  const chatMessagesRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { if (user && (section === 'trades' || section === 'deposits')) void refreshMovements(); }, [section, user]);
  const [clock, setClock] = useState('');

  useEffect(() => {
    let cancelled = false;
    const finish = () => { if (!cancelled) setLoading(false); };
    const params = new URLSearchParams(window.location.search);
    const impersonationCode = params.get('impersonation');

    // Fase 12: entrada por código de un solo uso. No usa refresh ni contraseña del cliente.
    if (impersonationCode) {
      api.post<ImpersonationExchangeResponse>('/auth/impersonation/exchange', { code: impersonationCode }).then(({ data }) => {
        if (cancelled) return;
        accessToken = data.accessToken;
        try { sessionStorage.setItem(IMPERSONATION_KEY, JSON.stringify({ token: data.accessToken, context: data.session })); } catch { /* ignore */ }
        setUser({ id: data.user.id, email: data.user.email, role: 'CUSTOMER' });
        setImpersonation(data.session);
        window.history.replaceState({}, '', window.location.pathname);
      }).catch(() => { if (!cancelled) setError('No se pudo iniciar la sesión de impersonación. El código es inválido o expiró.'); }).finally(finish);
      return () => { cancelled = true; };
    }

    // Rehidratar impersonación activa (recarga) sin usar refresh normal.
    const stored = readStoredImpersonation();
    if (stored) {
      accessToken = stored.token;
      api.get<ImpersonationContext>('/auth/impersonation/context').then(({ data }) => {
        if (cancelled) return;
        setUser({ id: data.customer?.id ?? stored.context.customer?.id ?? '', email: data.customer?.email ?? stored.context.customer?.email ?? '', role: 'CUSTOMER' });
        setImpersonation(data);
      }).catch(() => { if (cancelled) return; accessToken = undefined; clearStoredImpersonation(); setImpersonation(null); }).finally(finish);
      return () => { cancelled = true; };
    }

    api.post<AuthResponse>('/auth/refresh').then(({ data }) => {
      if (data.user.role === 'CUSTOMER') { accessToken = data.accessToken; setUser(data.user); }
      else void api.post('/auth/logout');
    }).catch(() => undefined).finally(finish);
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!user) return;
    setAccountLoading(true);
    api.get<CustomerAccount>('/accounts/me').then(async ({ data }) => { setAccount(data); setAccountError(null); try { const result = await api.get<{ items: LedgerItem[] }>('/transactions/me', { params: { page: 1, pageSize: 50 } }); setMovements(result.data.items); } catch { setMovementsError(true); } try { const result = await api.get<{ items: PositionItem[] }>('/positions/me', { params: { page: 1, pageSize: 50 } }); setPositions(result.data.items); } catch { setPositionsError(true); } }).catch((caught: unknown) => { setAccountError(requestErrorMessage(caught)); }).finally(() => setAccountLoading(false));
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const refreshRisk = async () => {
      try { const result = await api.get<RiskSummary>('/risk/me'); setRiskSummary(result.data); const alertResult = await api.get<{ items: RiskAlertItem[] }>('/risk/alerts/me', { params: { page: 1, pageSize: 10 } }); setRiskAlerts(alertResult.data.items); setRiskError(false); } catch { setRiskError(true); }
    };
    void refreshRisk();
    const timer = window.setInterval(() => void refreshRisk(), 60_000);
    return () => window.clearInterval(timer);
  }, [user]);

  useEffect(() => {
    const tick = () => setClock(new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);


  // chat: initial conversation id + unread count
  useEffect(() => {
    if (!user) return;
    api.get<Array<{ id: string; subject: string; status: string; unreadForCustomer?: number }>>('/conversations').then(({ data }) => {
      setUnreadCount(data.reduce((sum, c) => sum + (c.unreadForCustomer ?? 0), 0));
    }).catch(() => undefined);
    const loadNotifs = () => api.get<PortalNotification[]>('/notifications').then(({ data }) => applyNotifications(data)).catch(() => undefined);
    loadNotifs();
    const t = setInterval(loadNotifs, 10_000);
    return () => clearInterval(t);
  }, [user]);

  // chat: load messages when opened
  useEffect(() => {
    if (!chatOpen) return;
    if (!chatConvId) { setChatMessages([]); return; }
    api.get<Array<{ id: string; senderRole: string; body: string; createdAt: string; internal: boolean }>>(`/conversations/${chatConvId}/messages`).then(({ data }) => { setChatMessages(data); setHasMoreMessages(data.length === 10); }).catch(() => undefined);
    setUnreadCount(0);
  }, [chatOpen, chatConvId, user]);

  useEffect(() => {
    let cancelled = false;
    api.get<MarketAsset[]>('/market/assets', { params: { limit: 25 } }).then(({ data }) => { if (!cancelled) setMarketAssets(data); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!marketAsset) return;
    setMarketOhlc(null);
    setMarketLoading(true); setMarketError(false);
    api.get<MarketOhlc>('/market/ohlc', { params: { asset: marketAsset, days: marketDays } }).then(({ data }) => { if (!cancelled) setMarketOhlc(data); }).catch(() => { if (!cancelled) setMarketError(true); }).finally(() => { if (!cancelled) setMarketLoading(false); });
    return () => { cancelled = true; };
  }, [marketAsset, marketDays]);

  useEffect(() => {
    let cancelled = false;
    if (!marketAsset) return;
    setMarketPrice(null);
    api.get<MarketPrice[]>('/market/price', { params: { ids: marketAsset } }).then(({ data }) => {
      if (!cancelled) setMarketPrice(data[0] ?? null);
    }).catch(() => { if (!cancelled) setMarketPrice(null); });
    const timer = window.setInterval(() => {
      api.get<MarketPrice[]>('/market/price', { params: { ids: marketAsset } }).then(({ data }) => {
        if (!cancelled) setMarketPrice(data[0] ?? null);
      }).catch(() => undefined);
    }, 60_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [marketAsset]);

  // chat: load conversations
  useEffect(() => {
    if (!chatOpen || !user) return;
    api.get<Array<{ id: string; subject: string; status: string; unreadForCustomer?: number }>>('/conversations').then(() => undefined).catch(() => undefined);
  }, [chatOpen, user]);

  // chat: load messages
  useEffect(() => {
    if (!chatConvId) return;
    api.get<Array<{ id: string; senderRole: string; body: string; createdAt: string; internal: boolean }>>(`/conversations/${chatConvId}/messages`).then(({ data }) => { setChatMessages(data); setHasMoreMessages(data.length === 10); }).catch(() => undefined);
  }, [chatConvId]);

  // chat: socket
  useEffect(() => {
    if (!user) return;
    const socket = io('/chat', { auth: { token: accessToken }, transports: ['websocket', 'polling'] });
    chatSocketRef.current = socket;
    socket.on('message', (msg: { id: string; conversationId: string; senderRole: string; body: string; createdAt: string; internal: boolean }) => {
      if (msg.conversationId === chatConvIdRef.current) {
        setChatMessages((prev) => prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]);
      } else {
        setUnreadCount((n) => n + 1);
      }
    });
    socket.on('notification', () => {
      api.get<Array<{ id: string; subject: string; status: string; unreadForCustomer?: number }>>('/conversations').then(({ data }) => {
        setUnreadCount(data.reduce((sum, c) => sum + (c.unreadForCustomer ?? 0), 0));
      }).catch(() => undefined);
    });
    return () => { socket.disconnect(); chatSocketRef.current = null; };
  }, [user]);

  useEffect(() => {
    if (chatConvId && chatSocketRef.current) chatSocketRef.current.emit('join', { conversationId: chatConvId });
  }, [chatConvId]);

  async function sendChat() {
    if (impersonation) return;
    if (!chatBody.trim()) return;
    setChatSending(true);
    try {
      let targetId = chatConvId;
      if (!targetId) {
        const { data } = await api.post<{ id: string }>('/conversations', { subject: 'Soporte' });
        targetId = data.id;
        setChatConvId(data.id);
      }
      if (!targetId) return;
      chatSocketRef.current?.emit('join', { conversationId: targetId });
      const { data } = await api.post<{ id: string; senderRole: string; body: string; createdAt: string; internal: boolean; reopened?: boolean }>(`/conversations/${targetId}/messages`, { body: chatBody.trim(), internal: false });
      if (data.reopened) {
        setChatMessages([data]);
        setHasMoreMessages(false);
      } else {
        setChatMessages((prev) => prev.some((m) => m.id === data.id) ? prev : [...prev, data]);
      }
      setChatBody('');
    } catch {
      // ignore
    } finally {
      setChatSending(false);
    }
  }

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
  async function signout() {
    try {
      if (impersonation) await api.post('/auth/impersonation/end');
      else await api.post('/auth/logout');
    } catch { /* salir igual */ }
    finally {
      accessToken = undefined;
      setImpersonation(null);
      clearStoredImpersonation();
      setUser(null);
    }
  }
  async function refreshMovements() {
    try { const result = await api.get<{ items: LedgerItem[] }>('/transactions/me', { params: { page: 1, pageSize: 50 } }); setMovements(result.data.items); setMovementsError(false); } catch { setMovementsError(true); }
  }

  if (loading) return <div className="loading"><span/>Cargando sesión segura…</div>;
  if (!user) return <main className="login-shell"><section className="login-card"><a className="brand" href="/"><span className="mark"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 3v18h18"/><path d="M7 14l3-3 3 2 4-5"/></svg></span>NEXUS<span>CHART</span></a><p className="eyebrow">PORTAL DE CLIENTES</p><h1>{registering ? 'Crea tu perfil.' : 'Tu cuenta, en un solo lugar.'}</h1><p className="muted">{registering ? 'Regístrate con tu correo para crear tu perfil de cliente.' : 'Consulta la información de tu cuenta y comunícate con nuestro equipo.'}</p><form onSubmit={submit}>{registering && <><label>Nombre<input autoComplete="given-name" required maxLength={80} value={firstName} onChange={(event) => setFirstName(event.target.value)}/></label><label>Apellido<input autoComplete="family-name" required maxLength={80} value={lastName} onChange={(event) => setLastName(event.target.value)}/></label></>}<label>Correo electrónico<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)}/></label><label>Contraseña<input type="password" autoComplete={registering ? 'new-password' : 'current-password'} minLength={registering ? 12 : undefined} required value={password} onChange={(event) => setPassword(event.target.value)}/></label>{error && <p className="error" role="alert">{error}</p>}<button disabled={busy}>{busy ? (registering ? 'Creando perfil…' : 'Verificando…') : registering ? 'Crear perfil' : 'Iniciar sesión'}<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg></button></form><button className="mode-toggle" type="button" onClick={() => { setRegistering((current) => !current); setError(''); }}>{registering ? 'Ya tengo una cuenta · Iniciar sesión' : '¿Eres nuevo? Crear perfil'}</button><p className="security"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg> Acceso seguro y privado</p></section><p className="footnote">NEXUSCHART es una plataforma de gestión y simulación interna; no ejecuta operaciones en mercados.</p></main>;

  const openPositions = positions.filter((position) => position.status === 'OPEN');
  const closedPositions = positions.filter((position) => position.status === 'CLOSED');
  const totalFloatingPnl = openPositions.reduce((sum, position) => sum + Number(position.pnl), 0);
  const realizedProfit = closedPositions.reduce((sum, position) => sum + Math.max(Number(position.pnl), 0), 0);
  const realizedLoss = closedPositions.reduce((sum, position) => sum + Math.min(Number(position.pnl), 0), 0);
  const balancePoints: BalancePoint[] = [...movements]
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .reduce<BalancePoint[]>((points, movement) => {
      const time = Math.floor(new Date(movement.createdAt).getTime() / 1000);
      const value = Number(movement.balanceAfter);
      if (!Number.isFinite(time) || !Number.isFinite(value)) return points;
      const lastPoint = points.at(-1);
      if (lastPoint?.time === time) lastPoint.value = value;
      else points.push({ time, value });
      return points;
    }, []);
  const selectedMarketAsset = marketAssets.find((item) => item.id === marketAsset);
  const currentMarketPrice = marketPrice?.price ?? selectedMarketAsset?.currentPrice ?? null;
  const currency = account?.account.currency ?? 'USD';

  const renderSection = () => {
    switch (section) {
      case 'dashboard':
        return (
          <>
            <div className="portal-page-header">
              <div><p className="eyebrow">PORTAL DE CLIENTES</p><h1>Hola, {account?.firstName || user.email.split('@')[0]}</h1><p className="muted">Resumen de la cuenta · Actualizado {clock}</p></div>
              {account?.account && <span className="portal-account-pill">Cuenta {account.account.accountNumber} · {account.account.status === 'ACTIVE' ? 'Activa' : account.account.status}</span>}
            </div>
            {accountLoading ? <p className="empty">Cargando información de la cuenta…</p> : accountError || !account ? <section className="portal-empty"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4h-4z"/></svg><h2>No hay información de cuenta disponible</h2><p>{accountError ?? 'Tu perfil todavía no tiene una cuenta operativa asociada.'}</p><p>Contacta con tu representante para obtener ayuda.</p></section> : <>
              <div className="portal-summary-grid">
                <article className="portal-summary-card gold"><span className="portal-card-label">Balance</span><strong className="portal-card-value">{formatMoney(account.account.balance, currency)}</strong><small className="portal-card-sub">Saldo de ledger</small></article>
                <article className="portal-summary-card green"><span className="portal-card-label">Floating P&amp;L</span><strong className={`portal-card-value ${totalFloatingPnl >= 0 ? 'pos' : 'neg'}`}>{formatMoney(totalFloatingPnl, currency)}</strong><small className="portal-card-sub">{openPositions.length} posiciones abiertas</small></article>
                <article className="portal-summary-card blue"><span className="portal-card-label">Used Margin</span><strong className="portal-card-value">{riskSummary ? formatMoney(riskSummary.usedMargin, currency) : '—'}</strong><small className="portal-card-sub">Free: {riskSummary ? formatMoney(riskSummary.freeMargin, currency) : '—'}</small></article>
                <article className="portal-summary-card red"><span className="portal-card-label">Open Positions</span><strong className="portal-card-value">{openPositions.length}</strong><small className="portal-card-sub">{openPositions.filter((position) => Number(position.pnl) < 0).length} en pérdida</small></article>
              </div>

              <div className="portal-dashboard-grid">
                <section className="portal-panel">
                  <header className="portal-panel-header"><h2 className="portal-panel-title">Balance Evolution</h2><span className="portal-panel-meta">Últimos movimientos · {currency}</span></header>
                  {balancePoints.length >= 2 ? <Suspense fallback={<div className="portal-chart-empty">Preparando gráfico…</div>}><BalanceChart points={balancePoints} currency={currency} /></Suspense> : <div className="portal-chart-empty">El gráfico aparecerá cuando haya al menos dos movimientos de saldo registrados.</div>}
                </section>
                <section className="portal-panel portal-account-panel">
                  <header className="portal-panel-header"><h2 className="portal-panel-title">Account Summary</h2><span className={`portal-risk-status ${riskSummary?.status.toLowerCase() ?? 'healthy'}`}>{riskSummary?.status === 'HEALTHY' ? 'Healthy' : riskSummary?.status?.replaceAll('_', ' ') ?? '—'}</span></header>
                  <div className="portal-panel-body">
                    <div className="portal-account-level"><span>Account Level</span><strong>{account.account.level?.name ?? 'Sin nivel asignado'}</strong></div>
                    <div className="portal-info-row"><span className="portal-info-label">Equity</span><strong className="portal-info-value">{riskSummary ? formatMoney(riskSummary.equity, currency) : '—'}</strong></div>
                    <div className="portal-info-row"><span className="portal-info-label">Free Margin</span><strong className="portal-info-value">{riskSummary ? formatMoney(riskSummary.freeMargin, currency) : '—'}</strong></div>
                    <div className="portal-info-row"><span className="portal-info-label">Margin Level</span><strong className="portal-info-value">{riskSummary?.marginLevelPercent ? `${Number(riskSummary.marginLevelPercent).toLocaleString('es', { maximumFractionDigits: 2 })}%` : '—'}</strong></div>
                    <div className="portal-info-row"><span className="portal-info-label">Estado</span><strong className="portal-info-value">{account.account.status === 'ACTIVE' ? 'Activa' : account.account.status}</strong></div>
                  </div>
                  {riskAlerts.length > 0 && <div className="portal-risk-alerts"><h3>Alertas recientes</h3>{riskAlerts.slice(0, 3).map((alert) => <p key={alert.id}>{alert.status === 'HEALTHY' ? 'Recuperación' : alert.status.replaceAll('_', ' ')} · {alert.marginLevelPercent ? `${alert.marginLevelPercent}%` : '—'} · {new Date(alert.occurredAt).toLocaleString('es')}</p>)}</div>}
                  {riskError && <p className="portal-panel-hint">No se pudo consultar el estado actualizado del margen.</p>}
                </section>
              </div>

              <section className="portal-panel portal-dashboard-positions">
                <header className="portal-panel-header"><h2 className="portal-panel-title">Open Positions</h2><button className="portal-tab-btn" onClick={() => setSection('positions')}>Ver todas →</button></header>
                {positionsError ? <p className="portal-panel-hint">No se pudo cargar el historial de posiciones.</p> : openPositions.length ? <div className="portal-table-scroll"><table className="portal-table"><thead><tr><th>Instrumento</th><th>Tipo</th><th>Volumen</th><th>Entrada</th><th>Precio actual</th><th>Stop Loss</th><th>Take Profit</th><th>P&amp;L</th></tr></thead><tbody>
                  {openPositions.slice(0, 5).map((position) => <tr key={position.id}><td className="primary">{position.symbol}</td><td><span className={`portal-badge ${position.side === 'LONG' ? 'portal-badge-buy' : 'portal-badge-sell'}`}>{position.side}</span></td><td className="mono">{position.volume} · {position.leverage}×</td><td className="mono">{formatPrice(position.entryPrice)}</td><td className="mono">{formatPrice(position.currentPrice)}</td><td className="mono">{formatPrice(position.stopLoss)}</td><td className="mono">{formatPrice(position.takeProfit)}</td><td className={Number(position.pnl) >= 0 ? 'pos' : 'neg'}>{formatMoney(position.pnl, position.currency ?? currency)}</td></tr>)}
                </tbody></table></div> : <p className="portal-panel-hint">No hay posiciones abiertas.</p>}
              </section>
            </>}
          </>
        );
      case 'chart':
        return (
          <>
            <div className="portal-page-header"><div><p className="eyebrow">MERCADO</p><h1>Charts</h1><p className="muted">Precios y velas disponibles del proveedor de mercado.</p></div></div>
            <section className="portal-panel portal-market-terminal">
              <header className="portal-market-instrument">
                <label>Instrumento<select value={marketAsset} onChange={(event) => setMarketAsset(event.target.value)} disabled={!marketAssets.length}><option value="bitcoin">BTC · Bitcoin</option>{marketAssets.filter((item) => item.id !== 'bitcoin').map((item) => <option key={item.id} value={item.id}>{item.symbol} · {item.name}</option>)}</select></label>
                <div className="portal-market-quote"><strong>{currentMarketPrice == null ? '—' : formatMoney(currentMarketPrice, 'USD')}</strong><span className={marketPrice?.change24h == null ? '' : marketPrice.change24h >= 0 ? 'quote-positive' : 'quote-negative'}>{marketPrice?.change24h == null ? 'Cambio 24 h no disponible' : `${marketPrice.change24h >= 0 ? '+' : ''}${marketPrice.change24h.toFixed(2)}% · 24 h`}</span></div>
                {marketOhlc?.candles.length ? <div className="portal-market-ohlc">{(['open', 'high', 'low', 'close'] as const).map((key) => <span key={key}><small>{key[0].toUpperCase()}</small>{formatPrice(marketOhlc.candles.at(-1)?.[key])}</span>)}</div> : null}
              </header>
              <div className="portal-market-toolbar"><div className="portal-periods" role="group" aria-label="Período del gráfico">{[{ label: '24H', days: '1' }, { label: '7D', days: '7' }, { label: '14D', days: '14' }, { label: '30D', days: '30' }, { label: '90D', days: '90' }, { label: '1Y', days: '365' }].map((period) => <button key={period.days} type="button" className={marketDays === period.days ? 'active' : ''} aria-pressed={marketDays === period.days} onClick={() => setMarketDays(period.days)}>{period.label}</button>)}</div><span>{marketOhlc ? `${marketOhlc.candles.length} velas · ${marketOhlc.granularity}` : 'Granularidad según proveedor'}</span></div>
              <Suspense fallback={<div className="price-chart-frame"><div className="price-chart-state">Preparando gráfico…</div></div>}><PriceChart candles={marketOhlc?.candles ?? []} loading={marketLoading} error={marketError} currency={marketOhlc?.vsCurrency ?? 'USD'} granularity={marketOhlc?.granularity ?? ''} /></Suspense>
            </section>
          </>
        );
      case 'positions':
        return (
          <>
            <div className="portal-page-header"><div><p className="eyebrow">TRADING</p><h1>Open Positions</h1><p className="muted">Posiciones internas abiertas en tu cuenta.</p></div></div>
            <div className="portal-summary-grid portal-summary-grid-three"><article className="portal-summary-card green"><span className="portal-card-label">Floating P&amp;L</span><strong className={`portal-card-value ${totalFloatingPnl >= 0 ? 'pos' : 'neg'}`}>{formatMoney(totalFloatingPnl, currency)}</strong><small className="portal-card-sub">{openPositions.filter((position) => Number(position.pnl) > 0).length} rentables</small></article><article className="portal-summary-card red"><span className="portal-card-label">Floating Loss</span><strong className="portal-card-value neg">{formatMoney(openPositions.reduce((sum, position) => sum + Math.min(Number(position.pnl), 0), 0), currency)}</strong><small className="portal-card-sub">{openPositions.filter((position) => Number(position.pnl) < 0).length} en pérdida</small></article><article className="portal-summary-card blue"><span className="portal-card-label">Posiciones abiertas</span><strong className="portal-card-value">{openPositions.length}</strong><small className="portal-card-sub">Volumen {openPositions.reduce((sum, position) => sum + Number(position.volume), 0).toLocaleString('es', { maximumFractionDigits: 4 })}</small></article></div>
            <section className="portal-panel"><header className="portal-panel-header"><h2 className="portal-panel-title">Open Orders</h2></header>{positionsError ? <p className="portal-panel-hint">No se pudo cargar el historial de posiciones.</p> : openPositions.length ? <div className="portal-table-scroll"><table className="portal-table"><thead><tr><th>Instrumento</th><th>Tipo</th><th>Fecha</th><th>Volumen</th><th>Entrada</th><th>Actual</th><th>Stop Loss</th><th>Take Profit</th><th>P&amp;L</th></tr></thead><tbody>{openPositions.map((position) => <tr key={position.id}><td className="primary">{position.symbol}</td><td><span className={`portal-badge ${position.side === 'LONG' ? 'portal-badge-buy' : 'portal-badge-sell'}`}>{position.side}</span></td><td className="mono">{new Date(position.createdAt).toLocaleString('es')}</td><td className="mono">{position.volume} · {position.leverage}×</td><td className="mono">{formatPrice(position.entryPrice)}</td><td className="mono">{formatPrice(position.currentPrice)}</td><td className="mono">{formatPrice(position.stopLoss)}</td><td className="mono">{formatPrice(position.takeProfit)}</td><td className={Number(position.pnl) >= 0 ? 'pos' : 'neg'}>{formatMoney(position.pnl, position.currency ?? currency)}</td></tr>)}</tbody></table></div> : <p className="portal-panel-hint">No hay posiciones abiertas.</p>}</section>
          </>
        );
      case 'trades':
        return (
          <>
            <div className="portal-page-header"><div><p className="eyebrow">TRADING</p><h1>Trade History</h1><p className="muted">Posiciones internas cerradas.</p></div></div>
            <div className="portal-summary-grid"><article className="portal-summary-card green"><span className="portal-card-label">Total Profit</span><strong className="portal-card-value pos">{formatMoney(realizedProfit, currency)}</strong><small className="portal-card-sub">{closedPositions.filter((position) => Number(position.pnl) > 0).length} operaciones positivas</small></article><article className="portal-summary-card red"><span className="portal-card-label">Total Loss</span><strong className="portal-card-value neg">{formatMoney(realizedLoss, currency)}</strong><small className="portal-card-sub">{closedPositions.filter((position) => Number(position.pnl) < 0).length} operaciones negativas</small></article><article className="portal-summary-card gold"><span className="portal-card-label">Net P&amp;L</span><strong className={`portal-card-value ${realizedProfit + realizedLoss >= 0 ? 'pos' : 'neg'}`}>{formatMoney(realizedProfit + realizedLoss, currency)}</strong><small className="portal-card-sub">{closedPositions.length} operaciones cerradas</small></article><article className="portal-summary-card blue"><span className="portal-card-label">Win Rate</span><strong className="portal-card-value">{closedPositions.length ? `${Math.round(closedPositions.filter((position) => Number(position.pnl) > 0).length / closedPositions.length * 100)}%` : '—'}</strong><small className="portal-card-sub">Sobre operaciones cerradas cargadas</small></article></div>
            <section className="portal-panel"><header className="portal-panel-header"><h2 className="portal-panel-title">Closed Trades</h2><span className="portal-panel-meta">{closedPositions.length} operaciones</span></header>{positionsError ? <p className="portal-panel-hint">No se pudo cargar el historial de operaciones.</p> : closedPositions.length ? <div className="portal-table-scroll"><table className="portal-table"><thead><tr><th>Instrumento</th><th>Tipo</th><th>Apertura</th><th>Cierre</th><th>Volumen</th><th>Precio entrada</th><th>Precio salida</th><th>Duración</th><th>P&amp;L</th></tr></thead><tbody>{closedPositions.map((position) => { const closedAt = position.closedAt ? new Date(position.closedAt) : null; const duration = closedAt ? Math.max(0, closedAt.getTime() - new Date(position.createdAt).getTime()) : 0; return <tr key={position.id}><td className="primary">{position.symbol}</td><td><span className={`portal-badge ${position.side === 'LONG' ? 'portal-badge-buy' : 'portal-badge-sell'}`}>{position.side}</span></td><td className="mono">{new Date(position.createdAt).toLocaleString('es')}</td><td className="mono">{closedAt?.toLocaleString('es') ?? '—'}</td><td className="mono">{position.volume}</td><td className="mono">{formatPrice(position.entryPrice)}</td><td className="mono">{formatPrice(position.currentPrice)}</td><td className="mono">{closedAt ? `${Math.floor(duration / 3_600_000)}h ${Math.floor((duration % 3_600_000) / 60_000)}m` : '—'}</td><td className={Number(position.pnl) >= 0 ? 'pos' : 'neg'}>{formatMoney(position.pnl, position.currency ?? currency)}</td></tr>; })}</tbody></table></div> : <p className="portal-panel-hint">Todavía no hay operaciones cerradas.</p>}</section>
          </>
        );
      case 'deposits':
        return (
          <>
            <div className="portal-page-header"><div><p className="eyebrow">FINANZAS</p><h1>Deposits &amp; Withdrawals</h1><p className="muted">Movimientos contabilizados en el ledger de tu cuenta.</p></div></div>
            {(() => {
              const deposits = movements.filter((item) => item.type === 'DEPOSIT');
              const withdrawals = movements.filter((item) => item.type === 'WITHDRAWAL');
              const depositTotal = deposits.reduce((sum, item) => sum + Number(item.amount), 0);
              const withdrawalTotal = withdrawals.reduce((sum, item) => sum + Number(item.amount), 0);
              return <>
                <div className="portal-summary-grid portal-summary-grid-three"><article className="portal-summary-card green"><span className="portal-card-label">Total Deposited</span><strong className="portal-card-value">{formatMoney(depositTotal, currency)}</strong><small className="portal-card-sub">{deposits.length} depósitos en el historial cargado</small></article><article className="portal-summary-card red"><span className="portal-card-label">Total Withdrawn</span><strong className="portal-card-value">{formatMoney(withdrawalTotal, currency)}</strong><small className="portal-card-sub">{withdrawals.length} retiros en el historial cargado</small></article><article className="portal-summary-card gold"><span className="portal-card-label">Net Movement</span><strong className="portal-card-value">{formatMoney(depositTotal - withdrawalTotal, currency)}</strong><small className="portal-card-sub">Sin incluir movimientos correctivos</small></article></div>
                <section className="portal-panel"><header className="portal-panel-header"><h2 className="portal-panel-title">Transactions</h2><span className="portal-panel-meta">Últimos {movements.length} movimientos</span></header>{movementsError ? <p className="portal-panel-hint">No se pudo cargar el historial financiero.</p> : movements.length ? <div className="portal-table-scroll"><table className="portal-table"><thead><tr><th>Fecha</th><th>Tipo</th><th>Descripción</th><th>Cargado por</th><th>Estado</th><th>Valor</th><th>Saldo posterior</th></tr></thead><tbody>{movements.map((item) => { const isDeposit = item.direction === 'CREDIT'; const label = item.type === 'CORRECTION' ? 'Corrección' : item.type === 'DEPOSIT' ? 'Depósito' : 'Retiro'; return <tr key={item.id}><td className="mono">{new Date(item.createdAt).toLocaleString('es')}</td><td><span className={`portal-badge ${isDeposit ? 'portal-badge-buy' : 'portal-badge-sell'}`}>{label}</span></td><td>{item.reason}</td><td>{item.actorRole ?? '—'}</td><td><span className="portal-badge portal-badge-completed">Contabilizado</span></td><td className={isDeposit ? 'pos' : 'neg'}>{isDeposit ? '+' : '−'}{formatMoney(item.amount, item.currency)}</td><td className="mono">{formatMoney(item.balanceAfter, item.currency)}</td></tr>; })}</tbody></table></div> : <p className="portal-panel-hint">Todavía no hay movimientos registrados.</p>}</section>
              </>;
            })()}
          </>
        );
      default:
        return null;
    }
  };

  return (
    <div className="portal-shell">
      {!sidebarOpen && (
        <button className="portal-hamburger" onClick={() => setSidebarOpen(true)} aria-label="Menú">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 12h18M3 6h18M3 18h18"/></svg>
          {unreadNotifications > 0 && <span className="portal-nav-badge">{unreadNotifications}</span>}
        </button>
      )}
      <aside className={`portal-sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="portal-sidebar-logo">
          <div className="portal-logo-mark"><Activity size={18} aria-hidden="true" /></div>
          <div>
            <div className="portal-logo-text">NEXUSCHART</div>
            <div className="portal-logo-sub">Client workspace</div>
          </div>
        </div>
        <nav className="portal-nav" aria-label="Navegación del portal">
          {(Object.keys(SECTION_NAMES) as Section[]).map((key) => {
            const Icon = SECTION_ICONS[key];
            return <button key={key} type="button" className={`portal-nav-item ${section === key ? 'active' : ''}`} aria-current={section === key ? 'page' : undefined} onClick={() => { setSection(key); setSidebarOpen(false); }}>
              <Icon size={17} aria-hidden="true" />
              <span>{SECTION_NAMES[key]}</span>
            </button>;
          })}
          <button type="button" className={`portal-nav-item ${notificationsOpen ? 'active' : ''}`} onClick={() => { setNotificationsOpen((v) => !v); setSidebarOpen(false); if (!notificationsOpen) { api.get<PortalNotification[]>('/notifications').then(({ data }) => applyNotifications(data)).catch(() => undefined); } }} aria-label="Notificaciones">
            <Bell size={17} aria-hidden="true" />
            <span>Notificaciones</span>
            {unreadNotifications > 0 && <span className="portal-nav-badge">{unreadNotifications}</span>}
          </button>
        </nav>
        <div className="portal-sidebar-user" onClick={(e) => { e.stopPropagation(); setUserMenuOpen((v) => !v); }} style={{ cursor: 'pointer', position: 'relative' }}>
          <div className="portal-user-avatar">{user.email[0]?.toUpperCase()}</div>
          <div>
            <div className="portal-user-name">{account?.firstName ? `${account.firstName} ${account.lastName}` : user.email}</div>
            <div className="portal-user-id">{account?.account?.accountNumber ?? user.id.slice(0, 8)}</div>
          </div>
          {userMenuOpen && (
            <div className="portal-user-menu">
              <button type="button" onClick={(e) => { e.stopPropagation(); setUserMenuOpen(false); }}>Perfil</button>
              <button type="button" onClick={(e) => { e.stopPropagation(); setUserMenuOpen(false); void signout(); }}>Cerrar sesión</button>
            </div>
          )}
        </div>
      </aside>
      {sidebarOpen && <div className="portal-sidebar-backdrop" onClick={() => setSidebarOpen(false)} />}
      <main className="portal-main">
        {impersonation && (
          <div className="portal-impersonation-banner" role="status">
            <div className="portal-impersonation-text">
              <strong>Modo administrador · solo lectura</strong>
              <span>
                Estás viendo la cuenta como {impersonation.customer ? (`${impersonation.customer.firstName ?? ''} ${impersonation.customer.lastName ?? ''}`.trim() || impersonation.customer.email) : 'cliente'}.
                {' '}Administrador: {impersonation.admin ? (`${impersonation.admin.firstName ?? ''} ${impersonation.admin.lastName ?? ''}`.trim() || impersonation.admin.email) : '—'}.
                {' '}Motivo: {impersonation.reason}.
                {' '}Vence {new Date(impersonation.expiresAt).toLocaleString('es')}.
                {' '}Operaciones sensibles restringidas.
              </span>
            </div>
            <button type="button" className="portal-impersonation-exit" onClick={() => void signout()}>Salir</button>
          </div>
        )}
        <div className="portal-topbar mobile-only">
          <div className="portal-breadcrumb" aria-hidden="true"></div>
          <div className="portal-topbar-time">{clock}</div>
        </div>
        <div className="portal-content">{renderSection()}</div>
        {notificationsOpen && (
          <div className="portal-notif-panel left">
            <div className="portal-notif-header"><strong>Notificaciones</strong><button onClick={() => setNotificationsOpen(false)}>×</button></div>
            <div className="portal-notif-list">
              {notifications.map((n) => (
                <div key={n.id} className={`portal-notif-item ${n.status === 'UNREAD' ? 'unread' : ''}`} onClick={() => { if (n.actionUrl) { window.open(n.actionUrl, '_blank', 'noopener,noreferrer'); } else if (n.action) { const target = n.action === 'chart' || n.action === 'market' ? 'chart' : n.action === 'positions' ? 'positions' : n.action === 'trades' ? 'trades' : n.action === 'deposits' ? 'deposits' : 'dashboard'; setSection(target as Section); } readNotificationIds.current.add(n.id); if (n.status === 'UNREAD') setUnreadNotifications((c) => Math.max(0, c - 1)); setNotifications((prev) => prev.map((x) => x.id === n.id ? { ...x, status: 'READ' } : x)); void api.post(`/notifications/${n.id}/read`).catch(() => undefined); setNotificationsOpen(false); }} style={{ cursor: (n.action || n.actionUrl) ? 'pointer' : 'default' }}>
                  <div className="portal-notif-top">
                    <strong>{n.title}</strong>
                    <button className="portal-notif-close" onClick={(e) => { e.stopPropagation(); api.post(`/notifications/${n.id}/dismiss`).catch(() => undefined); setNotifications((prev) => prev.filter((x) => x.id !== n.id)); setUnreadNotifications((c) => Math.max(0, c - (n.status === 'UNREAD' ? 1 : 0))); }} aria-label="Eliminar">×</button>
                  </div>
                  <p>{n.body}</p>

                  <small>{new Date(n.createdAt).toLocaleString('es')}</small>
                </div>
              ))}
              {!notifications.length && <p className="muted">Sin notificaciones.</p>}
            </div>
          </div>
        )}
      </main>
      <div className="portal-chat-widget">
        <button className="portal-chat-toggle" onClick={() => { setChatOpen((v) => { const next = !v; if (next) { api.get<Array<{ id: string; status: string }>>('/conversations').then(({ data }) => { const latest = data[0]; if (latest) setChatConvId(latest.id); }).catch(() => undefined); } return next; }); }} aria-label="Chat de soporte">💬{unreadCount > 0 && <span className="portal-chat-badge">{unreadCount}</span>}</button>
        {chatOpen && (
          <div className="portal-chat-panel">
            <div className="portal-chat-header">
              <strong>Soporte</strong>
              <button onClick={() => { setChatOpen(false); setChatConvId(null); setChatMessages([]); }}>×</button>
            </div>
            <div className="portal-chat-messages" ref={chatMessagesRef} onScroll={(e) => { const el = e.currentTarget; if (el.scrollTop === 0 && hasMoreMessages && !loadingMoreMessages && chatMessages.length > 0) { setLoadingMoreMessages(true); const before = chatMessages[0].createdAt; api.get<Array<{ id: string; senderRole: string; body: string; createdAt: string; internal: boolean }>>(`/conversations/${chatConvId}/messages`, { params: { limit: 10, before } }).then(({ data }) => { if (data.length) { const prevHeight = chatMessagesRef.current?.scrollHeight ?? 0; setChatMessages((cur) => [...data, ...cur]); setHasMoreMessages(data.length === 10); requestAnimationFrame(() => { if (chatMessagesRef.current) chatMessagesRef.current.scrollTop = chatMessagesRef.current.scrollHeight - prevHeight; }); } else { setHasMoreMessages(false); } }).finally(() => setLoadingMoreMessages(false)); } }}>
              {chatMessages.map((m) => (
                <div key={m.id} className={`portal-chat-msg ${m.senderRole === 'CUSTOMER' ? 'from-customer' : 'from-staff'}`}>
                  <div className="portal-chat-meta">{m.senderRole === 'CUSTOMER' ? 'Tú' : m.senderRole} · {new Date(m.createdAt).toLocaleTimeString('es')}</div>
                  <div>{m.body}</div>
                </div>
              ))}
              {!chatMessages.length && <p className="muted">Inicia una conversación con soporte.</p>}
            </div>
            {impersonation ? <p className="muted portal-chat-readonly">Solo lectura: no se pueden enviar mensajes en una sesión de impersonación.</p> : <div className="portal-chat-composer">
              <div className="portal-chat-input-row">
                <textarea value={chatBody} onChange={(e) => setChatBody(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendChat(); } }} placeholder="Escribe un mensaje…" rows={1} />
                <button className="portal-chat-send" disabled={chatSending || !chatBody.trim()} onClick={() => void sendChat()} aria-label="Enviar">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>
                </button>
              </div>
            </div>}
          </div>
        )}
      </div>
    </div>
  );
}
