import axios from 'axios';
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
interface PositionItem { id: string; symbol: string; side: 'LONG' | 'SHORT'; openingAction: 'BUY' | 'SELL'; orderType: string; volume: string; leverage: string; entryPrice: string; currentPrice: string; currency: string | null; stopLoss: string | null; takeProfit: string | null; status: 'PENDING' | 'OPEN' | 'PARTIALLY_CLOSED' | 'CLOSED' | 'CANCELLED' | 'REJECTED'; pnl: string; pnlPercent: string; createdAt: string; closedAt: string | null; executionSource: string; executionSourceLabel: string; instrumentId: string; category: string; initialMargin: string; usedMargin: string; exposure: string; realizedPnl: string; closedVolume: string; }
interface CustomerAccount { id: string; email: string; firstName: string; lastName: string; status: string; account: { id: string; accountNumber: string; balance: string; currency: string; status: string; level: null | { name: string; description: string; badgeColor: string; benefits: string[]; limits: Record<string, unknown> | null }; individualLimits: Record<string, unknown> | null; usedMargin?: string; availableMargin?: string; equity?: string; marginLevelPercent?: string; }; }
interface MarketAsset { id: string; symbol: string; name: string; category: string; currentPrice: number | null; marketCapRank: number | null; image?: string | null; }
interface MarketOhlc { asset: string; provider: string; vsCurrency: string; days: number; granularity: string; candles: PriceCandle[]; }
interface PortalNotification { id: string; type: string; title: string; body: string; action: string; actionUrl: string; status: string; createdAt: string; }
interface MarketPrice { id: string; price: number | null; change24h: number | null; high24h?: number | null; low24h?: number | null; }
interface OrderPanelState {
  open: boolean;
  instrumentId: string;
  symbol: string;
  name: string;
  price: number | null;
  category: string;
  direction: 'BUY' | 'SELL';
  orderType: 'MARKET' | 'LIMIT' | 'STOP';
  volume: string;
  leverage: string;
  stopLoss: string;
  takeProfit: string;
  triggerPrice: string;
  requiredMargin: string | null;
  availableMargin: string | null;
  exposure: string | null;
  fees: string | null;
  computing: boolean;
  error: string | null;
}
interface OrderConfirmState {
  open: boolean;
  instrumentId: string;
  symbol: string;
  name: string;
  direction: 'BUY' | 'SELL';
  openingAction: 'BUY' | 'SELL';
  orderType: 'MARKET' | 'LIMIT' | 'STOP';
  volume: string;
  leverage: string;
  entryPrice: string | null;
  triggerPrice: string | null;
  stopLoss: string | null;
  takeProfit: string | null;
  requiredMargin: string | null;
  availableMargin: string | null;
  exposure: string | null;
  fees: string | null;
  computing: boolean;
  submitting: boolean;
  error: string | null;
}

type Section = 'dashboard' | 'market' | 'positions' | 'trades' | 'deposits';

const SECTION_NAMES: Record<Section, string> = {
  dashboard: 'Dashboard',
  market: 'Market',
  positions: 'Open Positions',
  trades: 'Trade History',
  deposits: 'Deposits & Withdrawals',
};

const SECTION_ICONS = {
  dashboard: LayoutDashboard,
  market: ChartCandlestick,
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

const API_ORIGIN = (import.meta.env.VITE_API_URL ?? import.meta.env.VITE_SOCKET_URL ?? 'https://api-nexus-j6in.onrender.com')
  .replace(/\/api\/v1\/?$/, '')
  .replace(/\/+$/, '');
const api = axios.create({ baseURL: '/api/v1', withCredentials: true });
let accessToken: string | undefined;
api.interceptors.request.use((request) => { if (accessToken) request.headers.Authorization = `Bearer ${accessToken}`; return request; });

function readStoredImpersonation(): { token: string; context: ImpersonationContext } | null {
  try { const raw = sessionStorage.getItem(IMPERSONATION_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function clearStoredImpersonation() { try { sessionStorage.removeItem(IMPERSONATION_KEY); } catch { /* ignore */ } }

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

const PENDING_ACCOUNT_MESSAGE = 'La creación de tu cuenta está en proceso y todavía no hay una cuenta creada. Contacta a tu representante para obtener ayuda o habla por el chat de soporte.';

function requestErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    if (error.response?.status === 401 || error.response?.status === 404) return PENDING_ACCOUNT_MESSAGE;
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
  const [riskError, setRiskError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [impersonation, setImpersonation] = useState<ImpersonationContext | null>(null);
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [confirmPassword, setConfirmPassword] = useState(''); const [firstName, setFirstName] = useState(''); const [lastName, setLastName] = useState(''); const [registering, setRegistering] = useState(false); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);

  const [marketAssets, setMarketAssets] = useState<MarketAsset[]>([]);
  const [marketAsset, setMarketAsset] = useState('bitcoin');
  const [marketDays, setMarketDays] = useState('30');
  const [marketOhlc, setMarketOhlc] = useState<MarketOhlc | null>(null);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketError, setMarketError] = useState(false);
  const [marketPrice, setMarketPrice] = useState<MarketPrice | null>(null);

  const [marketCategory, setMarketCategory] = useState<string>('Crypto');
  const [marketSearch, setMarketSearch] = useState('');
  const [marketSearchOpen, setMarketSearchOpen] = useState(false);
  const marketSearchRef = useRef<HTMLDivElement | null>(null);
  // Desktop: ticket a la derecha. Tablet vertical con espacio: ticket debajo del gráfico.
  const isDesktop = useMediaQuery('(min-width: 1377px)');
  const isTabletInline = useMediaQuery('(min-width: 761px) and (max-width: 1376px) and (min-height: 800px)');
  const inlineOrderTicket = isDesktop || isTabletInline;

  const [orderPanel, setOrderPanel] = useState<OrderPanelState>({
    open: false, instrumentId: '', symbol: '', name: '', price: null, category: '', direction: 'BUY',
    orderType: 'MARKET', volume: '', leverage: '1', stopLoss: '', takeProfit: '', triggerPrice: '',
    requiredMargin: null, availableMargin: null, exposure: null, fees: null, computing: false, error: null,
  });
  const [orderConfirm, setOrderConfirm] = useState<OrderConfirmState>({
    open: false, instrumentId: '', symbol: '', name: '', direction: 'BUY', openingAction: 'BUY',
    orderType: 'MARKET', volume: '', leverage: '', entryPrice: null, triggerPrice: null,
    stopLoss: null, takeProfit: null, requiredMargin: null, availableMargin: null, exposure: null,
    fees: null, computing: false, submitting: false, error: null,
  });

  const [section, setSection] = useState<Section>('dashboard');
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const isTabletWidth = () => window.innerWidth >= 761 && window.innerWidth <= 1376;
  const [sidebarCollapsed, setSidebarCollapsed] = useState(isTabletWidth);
  const [portalRowsPerPage, setPortalRowsPerPage] = useState(2);
  const [dashboardPositionsVisible, setDashboardPositionsVisible] = useState(false);
  const dashboardSectionRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    // En tablet el sidebar siempre arranca colapsado y se vuelve a colapsar al girar la pantalla.
    const tabletQuery = window.matchMedia('(min-width: 761px) and (max-width: 1376px)');
    const collapseForTablet = () => {
      if (!tabletQuery.matches) return;
      setSidebarCollapsed(true);
      setSidebarOpen(false);
    };
    collapseForTablet();
    tabletQuery.addEventListener('change', collapseForTablet);
    window.addEventListener('orientationchange', collapseForTablet);
    const orientation = window.screen?.orientation;
    orientation?.addEventListener?.('change', collapseForTablet);
    return () => {
      tabletQuery.removeEventListener('change', collapseForTablet);
      window.removeEventListener('orientationchange', collapseForTablet);
      orientation?.removeEventListener?.('change', collapseForTablet);
    };
  }, []);
  useLayoutEffect(() => {
    if (section !== 'dashboard') return;
    const el = dashboardSectionRef.current;
    if (!el) return;
    const ROW_HEIGHT = 46;
    const TABLE_HEADER = 37;
    const PANEL_HEADER = 48;
    // Incluye el margen inferior de la grilla + margen superior del panel y el espacio inferior.
    const POSITIONS_GAP = 15 + 12;
    const BOTTOM_GUTTER = 32;
    const computeRows = () => {
      // Medir contra la grilla superior: si no queda alto para el panel, no se muestra en el dashboard.
      const grid = el.querySelector<HTMLElement>('.portal-dashboard-grid');
      if (!grid) { setDashboardPositionsVisible(false); return; }
      const sectionRect = el.getBoundingClientRect();
      const gridRect = grid.getBoundingClientRect();
      const sectionBottom = Math.min(sectionRect.bottom, window.innerHeight - BOTTOM_GUTTER);
      const available = sectionBottom - gridRect.bottom - POSITIONS_GAP - BOTTOM_GUTTER;
      if (available < PANEL_HEADER + TABLE_HEADER + ROW_HEIGHT) {
        setDashboardPositionsVisible(false);
        return;
      }
      const rows = Math.floor((available - PANEL_HEADER - TABLE_HEADER) / ROW_HEIGHT);
      setPortalRowsPerPage(Math.max(1, rows));
      setDashboardPositionsVisible(true);
    };
    let raf = 0;
    const frame = () => { window.cancelAnimationFrame(raf); raf = window.requestAnimationFrame(computeRows); };
    const observer = new ResizeObserver(frame);
    observer.observe(el);
    const gridEl = el.querySelector<HTMLElement>('.portal-dashboard-grid');
    if (gridEl) observer.observe(gridEl);
    window.addEventListener('resize', frame);
    frame();
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', frame);
    };
  }, [section, accountLoading, positions.length]);
  useEffect(() => {
    if (!userMenuOpen) return;
    const handler = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (userMenuRef.current?.contains(target)) return;
      setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [userMenuOpen]);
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
  const notificationsPanelRef = useRef<HTMLDivElement | null>(null);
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
  useEffect(() => { if (!chatOpen) return; chatTextareaRef.current?.focus({ preventScroll: true }); }, [chatOpen]);
  useEffect(() => { chatConvIdRef.current = chatConvId; }, [chatConvId]);
  const [chatSending, setChatSending] = useState(false);
  const chatSocketRef = useRef<Socket | null>(null);
  const chatMessagesRef = useRef<HTMLDivElement | null>(null);
  const chatTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => { if (user && (section === 'trades' || section === 'deposits')) void refreshMovements(); }, [section, user]);
  const [clock, setClock] = useState('');

  function closeChat() {
    chatTextareaRef.current?.blur();
    setChatOpen(false);
    setChatConvId(null);
    setChatMessages([]);
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      if (document.scrollingElement) { document.scrollingElement.scrollTop = 0; document.scrollingElement.scrollLeft = 0; }
      document.documentElement.scrollTop = 0;
      document.documentElement.scrollLeft = 0;
      document.body.scrollTop = 0;
      document.body.scrollLeft = 0;
      document.querySelector('.portal-main')?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      document.querySelector('.portal-content')?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      document.querySelector('.portal-chat-panel')?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    });
  }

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
      try { const result = await api.get<RiskSummary>('/risk/me'); setRiskSummary(result.data); setRiskError(false); } catch { setRiskError(true); }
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

  // chat: load messages when opened; closed conversations are hidden from customer
  useEffect(() => {
    if (!chatOpen || !user) return;
    let cancelled = false;
    const conversationsUrl = '/conversations';
    const currentId = chatConvIdRef.current;
    api.get<Array<{ id: string; subject: string; status: string; unreadForCustomer?: number }>>(conversationsUrl).then(async ({ data }) => {
      if (cancelled) return;
      setUnreadCount(data.reduce((sum, c) => sum + (c.unreadForCustomer ?? 0), 0));
      const current = data.find((c) => c.id === currentId && c.status !== 'CLOSED');
      const active = current ?? data.find((c) => c.status !== 'CLOSED') ?? null;
      if (!active) {
        setChatConvId(null);
        setChatMessages([]);
        setHasMoreMessages(false);
        setUnreadCount(0);
        return;
      }
      if (active.id !== currentId) setChatConvId(active.id);
      try {
        const result = await api.get<Array<{ id: string; senderRole: string; body: string; createdAt: string; internal: boolean }>>(`/conversations/${active.id}/messages`);
        if (cancelled) return;
        setChatMessages(result.data);
        setHasMoreMessages(result.data.length === 10);
        setUnreadCount(0);
      } catch {
        if (cancelled) return;
        setChatMessages([]);
        setHasMoreMessages(false);
      }
    }).catch(() => {
      if (cancelled) return;
      setChatConvId(null);
      setChatMessages([]);
      setHasMoreMessages(false);
      setUnreadCount(0);
    });
    return () => { cancelled = true; };
  }, [chatOpen, user]);

  useEffect(() => {
    let cancelled = false;
    const categories = ['Crypto', 'Forex', 'Stocks', 'ETFs', 'Indices', 'Precious Metals'];
    const loadAll = async () => {
      const all: MarketAsset[] = [];
      for (const cat of categories) {
        try {
          const { data } = await api.get<MarketAsset[]>(`/market/instruments?category=${cat}&limit=100`);
          all.push(...data);
        } catch { /* ignore category errors */ }
      }
      if (cancelled) return;
      setMarketAssets(all);
      // Mantener el instrumento actual si sigue existiendo; si no, tomar el primero de la categoría activa.
      setMarketAsset((current) => {
        if (current && all.some((item) => item.id === current)) return current;
        const first = all.find((item) => item.category === marketCategory) ?? all[0];
        return first ? first.id : '';
      });
    };
    void loadAll();
    return () => { cancelled = true; };
  }, []);

  const computeOrderValues = () => {
    const price = orderPanel.price;
    const volume = Number(orderPanel.volume);
    const leverage = Number(orderPanel.leverage);
    const balance = Number(account?.account.balance ?? '0');
    const usedMargin = Number(account?.account.usedMargin ?? '0');
    const available = Math.max(0, balance - usedMargin);
    if (!price || !volume || !leverage) {
      setOrderPanel(prev => ({ ...prev, requiredMargin: null, exposure: null, fees: null }));
      return;
    }
    const exposure = price * volume;
    const requiredMargin = exposure / leverage;
    setOrderPanel(prev => ({
      ...prev,
      requiredMargin: requiredMargin.toFixed(2),
      exposure: exposure.toFixed(2),
      availableMargin: available.toFixed(2),
      fees: null,
      error: requiredMargin > available ? 'Margen insuficiente' : null,
    }));
  };

  useEffect(() => {
    // El saldo del ledger manda: availableMargin puede quedar desactualizado tras un depósito.
    const balance = Number(account?.account.balance ?? '0');
    const usedMargin = Number(account?.account.usedMargin ?? '0');
    const available = Math.max(0, balance - usedMargin);
    setOrderPanel(prev => ({ ...prev, availableMargin: available.toFixed(2) }));
    void computeOrderValues();
  }, [orderPanel.price, orderPanel.volume, orderPanel.leverage, account]);

  // Desktop/tablet con espacio: el ticket de orden sigue siempre al instrumento activo.
  useEffect(() => {
    if (!inlineOrderTicket) return;
    const asset = marketAssets.find((item) => item.id === marketAsset);
    if (!asset) return;
    // Ignorar una cotización que todavía pertenece al instrumento anterior.
    const reference = marketPrice?.id === asset.id ? marketPrice.price : asset.currentPrice ?? null;
    setOrderPanel(prev => {
      const sameInstrument = prev.instrumentId === asset.id;
      const nextPrice = sameInstrument ? reference ?? prev.price : reference;
      if (sameInstrument && prev.symbol === asset.symbol && prev.name === asset.name && prev.category === asset.category && prev.price === nextPrice) return prev;
      return {
        ...prev,
        open: true,
        instrumentId: asset.id,
        symbol: asset.symbol,
        name: asset.name,
        category: asset.category,
        price: nextPrice,
        ...(sameInstrument ? {} : {
          orderType: 'MARKET', volume: '', leverage: '1', stopLoss: '', takeProfit: '', triggerPrice: '',
          requiredMargin: null, availableMargin: null, exposure: null, fees: null, computing: false, error: null,
        }),
      };
    });
  }, [inlineOrderTicket, marketAsset, marketAssets, marketPrice]);

  // Sin ticket inline (tablet horizontal/móvil) no debe reaparecer como modal abierto al cambiar de tamaño.
  useEffect(() => {
    if (inlineOrderTicket) return;
    setOrderPanel(prev => (prev.open ? { ...prev, open: false } : prev));
  }, [inlineOrderTicket]);

  useEffect(() => {
    let cancelled = false;
    if (!marketAsset) { setMarketOhlc(null); setMarketLoading(false); setMarketError(false); return; }
    setMarketOhlc(null);
    setMarketLoading(true); setMarketError(false);
    api.get<MarketOhlc>('/market/ohlc', { params: { asset: marketAsset, days: marketDays } }).then(({ data }) => { if (!cancelled) setMarketOhlc(data); }).catch(() => { if (!cancelled) setMarketError(true); }).finally(() => { if (!cancelled) setMarketLoading(false); });
    return () => { cancelled = true; };
  }, [marketAsset, marketDays]);

  useEffect(() => {
    let cancelled = false;
    if (!marketAsset) { setMarketPrice(null); return; }
    setMarketPrice(null);
    api.get<MarketPrice[]>('/market/price', { params: { ids: marketAsset } }).then(({ data }) => {
      if (!cancelled) setMarketPrice(data[0] ?? null);
    }).catch(() => { if (!cancelled) setMarketPrice(null); });
    const timer = window.setInterval(() => {
      api.get<MarketPrice[]>('/market/price', { params: { ids: marketAsset } }).then(({ data }) => {
        if (!cancelled) setMarketPrice(data[0] ?? null);
        if (!cancelled && orderPanel.open && orderPanel.instrumentId === marketAsset && data[0]?.price != null) {
          setOrderPanel(prev => ({ ...prev, price: data[0].price }));
        }
      }).catch(() => undefined);
    }, 60_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [marketAsset, orderPanel.open, orderPanel.instrumentId]);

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
    const socket = io(`${API_ORIGIN}/chat`, { auth: { token: accessToken }, transports: ['websocket', 'polling'] });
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
        const currentId = chatConvIdRef.current;
        const current = data.find((c) => c.id === currentId && c.status !== 'CLOSED');
        const active = current ?? data.find((c) => c.status !== 'CLOSED') ?? null;
        if (!active) {
          setChatConvId(null);
          setChatMessages([]);
          setHasMoreMessages(false);
          setUnreadCount(0);
          return;
        }
        if (active.id !== currentId) {
          setChatConvId(active.id);
          setChatMessages([]);
          setHasMoreMessages(false);
        }
      }).catch(() => undefined);
    });
    return () => { socket.disconnect(); chatSocketRef.current = null; };
  }, [user]);

  // position: real-time updates from backend
  useEffect(() => {
    if (!user) return;
    const socket = io(`${API_ORIGIN}/chat`, { auth: { token: accessToken }, transports: ['websocket', 'polling'] });
    socket.on('position', (position: PositionItem) => {
      setPositions((prev) => {
        const idx = prev.findIndex((p) => p.id === position.id);
        if (idx >= 0) { const next = [...prev]; next[idx] = position; return next; }
        return [...prev, position];
      });
    });
    return () => { socket.disconnect(); };
  }, [user]);

  useEffect(() => {
    if (chatConvId && chatSocketRef.current) chatSocketRef.current.emit('join', { conversationId: chatConvId });
  }, [chatConvId]);

  // Cerrar la lista de resultados del buscador al hacer clic fuera.
  useEffect(() => {
    if (!marketSearchOpen) return;
    const handler = (event: MouseEvent) => {
      if (marketSearchRef.current && !marketSearchRef.current.contains(event.target as Node)) setMarketSearchOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [marketSearchOpen]);

  // Cerrar el panel de notificaciones al tocar cualquier otra parte de la pantalla.
  useEffect(() => {
    if (!notificationsOpen) return;
    const handler = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (notificationsPanelRef.current?.contains(target)) return;
      if (target?.closest?.('[data-notifications-toggle]')) return;
      setNotificationsOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [notificationsOpen]);

  async function sendChat() {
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
    event.preventDefault(); setError('');
    if (registering && password !== confirmPassword) { setError('Las contraseñas no coinciden.'); return; }
    setBusy(true);
    try {
      const { data } = await api.post<AuthResponse>(registering ? '/auth/register' : '/auth/login', registering ? { firstName, lastName, email, password, confirmPassword } : { email, password });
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

  async function openOrderPanel(instrument: MarketAsset, direction: 'BUY' | 'SELL') {
    // Obtener precio actual del instrumento antes de abrir el panel
    let currentPrice: number | null = instrument.currentPrice ?? null;
    try {
      const response = await api.get<MarketPrice>('/market/instrument', { params: { id: instrument.id } });
      if (response.data?.price != null) currentPrice = response.data.price;
    } catch { /* usar el precio en caché si falla */ }

    setOrderPanel({
      open: true, instrumentId: instrument.id, symbol: instrument.symbol, name: instrument.name,
      price: currentPrice, category: instrument.category, direction,
      orderType: 'MARKET', volume: '', leverage: '1', stopLoss: '', takeProfit: '', triggerPrice: '',
      requiredMargin: null, availableMargin: null, exposure: null, fees: null, computing: false, error: null,
    });
    setOrderConfirm({ open: false, instrumentId: '', symbol: '', name: '', direction: 'BUY', openingAction: 'BUY', orderType: 'MARKET', volume: '', leverage: '', entryPrice: null, triggerPrice: null, stopLoss: null, takeProfit: null, requiredMargin: null, availableMargin: null, exposure: null, fees: null, computing: false, submitting: false, error: null });
  }

  async function submitOrder(directionOverride?: 'BUY' | 'SELL') {
    const direction = directionOverride ?? orderPanel.direction;
    console.log('[submitOrder] Iniciando', {
      instrumentId: orderPanel.instrumentId,
      symbol: orderPanel.symbol,
      volume: orderPanel.volume,
      leverage: orderPanel.leverage,
      orderType: orderPanel.orderType,
      direction,
      accountId: account?.account?.id,
    });

    if (!orderPanel.instrumentId || !orderPanel.price || !orderPanel.volume || !orderPanel.leverage) {
      console.log('[submitOrder] Datos incompletos');
      return;
    }
    // Refrescar precio de mercado justo antes de crear la orden
    let referencePrice = orderPanel.price;
    try {
      const { data } = await api.get<MarketPrice[]>('/market/price', { params: { ids: orderPanel.instrumentId } });
      if (data?.[0]?.price != null) {
        referencePrice = data[0].price;
        setOrderPanel(prev => ({ ...prev, price: referencePrice }));
      }
    } catch { /* ignorar, se usa el precio en caché */ }
    setOrderConfirm(prev => ({ ...prev, submitting: false, error: null, open: true,
      instrumentId: orderPanel.instrumentId, symbol: orderPanel.symbol, name: orderPanel.name,
      direction, openingAction: direction,
      orderType: orderPanel.orderType, volume: orderPanel.volume, leverage: orderPanel.leverage,
      entryPrice: orderPanel.orderType === 'MARKET' ? String(referencePrice) : null,
      triggerPrice: orderPanel.orderType !== 'MARKET' ? orderPanel.triggerPrice || null : null,
      stopLoss: orderPanel.stopLoss || null, takeProfit: orderPanel.takeProfit || null,
      requiredMargin: orderPanel.requiredMargin, availableMargin: orderPanel.availableMargin,
      exposure: orderPanel.exposure, fees: orderPanel.fees }));
    // Con ticket inline permanece visible; en tablet horizontal/móvil se cierra el modal.
    setOrderPanel(prev => ({ ...prev, open: !inlineOrderTicket, direction }));
  }

    async function confirmOrder() {
    console.log('[confirmOrder] Iniciando', {
      instrumentId: orderConfirm.instrumentId,
      symbol: orderConfirm.symbol,
      accountId: account?.account?.id,
      orderType: orderConfirm.orderType,
      volume: orderConfirm.volume,
      leverage: orderConfirm.leverage,
    });

    if (!orderConfirm.instrumentId) {
      setOrderConfirm(prev => ({ ...prev, submitting: false, error: 'No hay instrumento seleccionado.' }));
      return;
    }
    if (!account?.account?.id) {
      setOrderConfirm(prev => ({ ...prev, submitting: false, error: 'No hay una cuenta asociada a este cliente. Intenta recargar la página.' }));
      return;
    }
    setOrderConfirm(prev => ({ ...prev, submitting: true, error: null }));

    const dto: any = {
      accountId: account.account.id,
      instrumentId: orderConfirm.instrumentId,
      symbol: orderConfirm.symbol,
      category: orderPanel.category,
      openingAction: orderConfirm.openingAction,
      orderType: orderConfirm.orderType,
      volume: Number(orderConfirm.volume),
      leverage: Number(orderConfirm.leverage),
    };
    if (orderConfirm.orderType === 'MARKET' && orderConfirm.entryPrice != null) dto.entryPrice = Number(orderConfirm.entryPrice);
    if (orderConfirm.orderType !== 'MARKET' && orderConfirm.triggerPrice != null) dto.triggerPrice = Number(orderConfirm.triggerPrice);
    if (orderConfirm.stopLoss) dto.stopLoss = Number(orderConfirm.stopLoss);
    if (orderConfirm.takeProfit) dto.takeProfit = Number(orderConfirm.takeProfit);

    console.log('[confirmOrder] Enviando POST /api/v1/positions', JSON.stringify(dto, null, 2));

    try {
      const response = await api.post('/positions', dto);
      console.log('[confirmOrder] Respuesta del servidor:', response.status, response.data);

      setOrderConfirm(prev => ({ ...prev, open: false, submitting: false }));
      void refreshPositions();
    } catch (caught: any) {
      const status = caught.response?.status;
      const data = caught.response?.data;
      const msg = data?.message || caught.message || 'No se pudo crear la orden';
      console.error('[confirmOrder] Error HTTP', status, data, caught.message);
      setOrderConfirm(prev => ({ ...prev, submitting: false, error: msg }));
    } finally {
      setTimeout(() => setOrderConfirm(prev => ({ ...prev, submitting: false })), 15000);
    }
  }

  async function refreshPositions() {
    try { const result = await api.get<{ items: PositionItem[] }>('/positions/me', { params: { page: 1, pageSize: 50 } }); setPositions(result.data.items); setPositionsError(false); } catch { setPositionsError(true); }
  }

  if (loading) return <div className="loading"><span/>Cargando sesión segura…</div>;
  if (!user) return <main className="login-shell"><section className="login-card"><a className="brand" href="/"><span className="mark"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 3v18h18"/><path d="M7 14l3-3 3 2 4-5"/></svg></span>NEXUS<span>CHART</span></a><p className="eyebrow">PORTAL DE CLIENTES</p><h1>{registering ? 'Crea tu perfil.' : 'Tu cuenta, en un solo lugar.'}</h1><p className="muted">{registering ? 'Regístrate con tu correo para crear tu perfil de cliente.' : 'Consulta la información de tu cuenta y comunícate con nuestro equipo.'}</p><form onSubmit={submit}>{registering && <div className="name-row"><label>Nombre<input autoComplete="given-name" required maxLength={80} value={firstName} onChange={(event) => setFirstName(event.target.value)}/></label><label>Apellido<input autoComplete="family-name" required maxLength={80} value={lastName} onChange={(event) => setLastName(event.target.value)}/></label></div>}<label>Correo electrónico<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)}/></label><label>Contraseña<input type="password" autoComplete={registering ? 'new-password' : 'current-password'} minLength={registering ? 8 : undefined} required value={password} onChange={(event) => setPassword(event.target.value)}/></label>{registering && <label>Confirmar contraseña<input type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)}/></label>}{error && <p className="error" role="alert">{error}</p>}<button disabled={busy}>{busy ? (registering ? 'Creando perfil…' : 'Verificando…') : registering ? 'Crear perfil' : 'Iniciar sesión'}<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg></button></form><button className="mode-toggle" type="button" onClick={() => { setRegistering((current) => !current); setConfirmPassword(''); setError(''); }}>{registering ? 'Ya tengo una cuenta · Iniciar sesión' : '¿Eres nuevo? Crear perfil'}</button><p className="security"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg> Acceso seguro y privado</p></section></main>;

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
  const matchMarketSearch = (item: MarketAsset, query: string) => {
    const q = query.trim().toLowerCase();
    return q === '' || item.symbol.toLowerCase().includes(q) || item.name.toLowerCase().includes(q);
  };
  // Resultados del buscador: global, en todas las categorías. No cambia la selección por sí solo.
  const searchResults = marketSearch.trim() === '' ? [] : marketAssets.filter((item) => matchMarketSearch(item, marketSearch)).slice(0, 20);
  // El dropdown muestra el instrumento activo dentro de su categoría.
  const filteredMarketAssets = marketAssets.filter((item) => marketCategory === '' || item.category === marketCategory);
  const dropdownMarketAssets = selectedMarketAsset && !filteredMarketAssets.some((item) => item.id === selectedMarketAsset.id)
    ? [selectedMarketAsset, ...filteredMarketAssets]
    : filteredMarketAssets;
  const applyMarketCategory = (category: string) => {
    setMarketCategory(category);
    setMarketSearch('');
    setMarketSearchOpen(false);
    const list = marketAssets.filter((item) => category === '' || item.category === category);
    const next = list.find((item) => item.id === marketAsset) ?? list[0];
    setMarketAsset(next ? next.id : '');
  };
  // Elegir un resultado del buscador: lo fija en el dropdown y pasa a su categoría.
  const selectMarketAsset = (item: MarketAsset) => {
    setMarketAsset(item.id);
    setMarketCategory(item.category);
    setMarketSearch('');
    setMarketSearchOpen(false);
  };

  const currency = account?.account.currency ?? 'USD';

  const renderSection = () => {
    switch (section) {
      case 'dashboard':
        return (
          <div className="portal-dashboard-section" ref={dashboardSectionRef}>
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
                  {riskError && <p className="portal-panel-hint">No se pudo consultar el estado actualizado del margen.</p>}
                </section>
              </div>

              {dashboardPositionsVisible && (
                <section className="portal-panel portal-dashboard-positions">
                  <header className="portal-panel-header"><h2 className="portal-panel-title">Open Positions</h2><button className="portal-tab-btn" onClick={() => setSection('positions')}>Ver todas →</button></header>
                  {positionsError ? <p className="portal-panel-hint">No se pudo cargar el historial de posiciones.</p> : openPositions.length ? <div className="portal-table-scroll"><table className="portal-table"><thead><tr><th>Instrumento</th><th>Tipo</th><th>Volumen</th><th>Entrada</th><th>Precio actual</th><th>Stop Loss</th><th>Take Profit</th><th>P&amp;L</th></tr></thead><tbody>
                    {openPositions.slice(0, portalRowsPerPage).map((position) => <tr key={position.id}><td className="primary">{position.symbol}</td><td><span className={`portal-badge ${position.side === 'LONG' ? 'portal-badge-buy' : 'portal-badge-sell'}`}>{position.side}</span></td><td className="mono">{position.volume} · {position.leverage}×</td><td className="mono">{formatPrice(position.entryPrice)}</td><td className="mono">{formatPrice(position.currentPrice)}</td><td className="mono">{formatPrice(position.stopLoss)}</td><td className="mono">{formatPrice(position.takeProfit)}</td><td className={Number(position.pnl) >= 0 ? 'pos' : 'neg'}>{formatMoney(position.pnl, position.currency ?? currency)}</td></tr>)}
                  </tbody></table></div> : <p className="portal-panel-hint">No hay posiciones abiertas.</p>}
                </section>
              )}
            </>}
          </div>
        );
      case 'market':
        return (
          <div className="portal-market-section">
            <div className="portal-page-header portal-market-header">
              <div><p className="eyebrow">MERCADO</p><h1>Market</h1></div>
            </div>
            <section className="portal-panel portal-market-terminal">
              <div className="portal-market-top">
                <div className="portal-market-category-tabs">
                  {[
                    { key: 'Crypto', label: 'Crypto' },
                    { key: 'Forex', label: 'Forex' },
                    { key: 'Stocks', label: 'Stocks' },
                    { key: 'ETFs', label: 'ETFs' },
                    { key: 'Indices', label: 'Indices' },
                    { key: 'Precious Metals', label: 'Metales' },
                  ].map((cat) => (
                    <button key={cat.key} type="button" className={`portal-market-cat-btn${marketCategory === cat.key ? ' active' : ''}`} onClick={() => applyMarketCategory(cat.key)}>{cat.label}</button>
                  ))}
                </div>
              </div>
              <header className="portal-market-instrument">
                <div className="portal-market-filter-row">
                <label className="portal-market-category-select">Categoría
                  <select value={marketCategory} onChange={(event) => applyMarketCategory(event.target.value)}>
                    <option value="">Todas</option>
                    {[
                      { key: 'Crypto', label: 'Crypto' },
                      { key: 'Forex', label: 'Forex' },
                      { key: 'Stocks', label: 'Stocks' },
                      { key: 'ETFs', label: 'ETFs' },
                      { key: 'Indices', label: 'Indices' },
                      { key: 'Precious Metals', label: 'Metales' },
                    ].map((cat) => <option key={cat.key} value={cat.key}>{cat.label}</option>)}
                  </select>
                </label>
                <div className="portal-market-search" ref={marketSearchRef}>
                  <span className="portal-market-field-label">Buscar</span>
                  <input
                    type="text"
                    placeholder="Buscar instrumento…"
                    value={marketSearch}
                    onChange={(e) => { setMarketSearch(e.target.value); setMarketSearchOpen(true); }}
                    onFocus={() => { if (marketSearch.trim() !== '') setMarketSearchOpen(true); }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setMarketSearchOpen(false);
                      if (e.key === 'Enter') { e.preventDefault(); const first = searchResults[0]; if (first) selectMarketAsset(first); }
                    }}
                    disabled={marketAssets.length === 0}
                    aria-expanded={marketSearchOpen && marketSearch.trim() !== ''}
                    aria-controls="portal-market-results"
                  />
                  {marketSearchOpen && marketSearch.trim() !== '' && (
                    <ul className="portal-market-results" id="portal-market-results" role="listbox" aria-label="Resultados de búsqueda">
                      {searchResults.length === 0 && <li className="portal-market-results-empty">Sin coincidencias</li>}
                      {searchResults.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={item.id === marketAsset}
                            className={`portal-market-result${item.id === marketAsset ? ' active' : ''}`}
                            onClick={() => selectMarketAsset(item)}
                          >
                            <span className="portal-market-result-symbol">{item.symbol}</span>
                            <span className="portal-market-result-name">{item.name}</span>
                            <span className="portal-market-result-cat">{item.category}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <label className="portal-market-select">Instrumento
                  <select value={marketAsset} onChange={(event) => setMarketAsset(event.target.value)} disabled={dropdownMarketAssets.length === 0}>
                    {dropdownMarketAssets.length === 0 && <option value="">Sin resultados</option>}
                    {dropdownMarketAssets.map((item) => (
                      <option key={item.id} value={item.id}>{item.symbol} · {item.name}</option>
                    ))}
                  </select>
                </label>
                </div>
                <div className="portal-market-quote">
                  <strong>{currentMarketPrice == null ? '—' : formatMoney(currentMarketPrice, 'USD')}</strong>
                  <span className={marketPrice?.change24h == null ? '' : marketPrice.change24h >= 0 ? 'quote-positive' : 'quote-negative'}>
                    {marketPrice?.change24h == null ? 'Cambio 24 h no disponible' : `${marketPrice.change24h >= 0 ? '+' : ''}${marketPrice.change24h.toFixed(2)}% · 24 h`}
                  </span>
                </div>
                {marketPrice?.high24h != null && marketPrice?.low24h != null && (
                  <div className="portal-market-ohlc">
                    <span><small>H</small>{formatPrice(marketPrice.high24h)}</span>
                    <span><small>L</small>{formatPrice(marketPrice.low24h)}</span>
                    <span><small>C</small>{formatPrice(marketPrice.price)}</span>
                  </div>
                )}
              </header>
              <div className="portal-market-workspace">
                <div className="portal-market-chart">
                  <div className="portal-market-toolbar">
                    <div className="portal-periods" role="group" aria-label="Período del gráfico">
                      {[{ label: '24H', days: '1' }, { label: '7D', days: '7' }, { label: '14D', days: '14' }, { label: '30D', days: '30' }, { label: '90D', days: '90' }, { label: '1Y', days: '365' }].map((period) => (
                        <button key={period.days} type="button" className={marketDays === period.days ? 'active' : ''} aria-pressed={marketDays === period.days} onClick={() => setMarketDays(period.days)}>{period.label}</button>
                      ))}
                    </div>
                    <span>{marketOhlc ? `${marketOhlc.candles.length} velas · ${marketOhlc.granularity}` : 'Granularidad según proveedor'}</span>
                  </div>
                  <Suspense fallback={<div className="price-chart-frame"><div className="price-chart-state">Preparando gráfico…</div></div>}>
                    <PriceChart candles={marketOhlc?.candles ?? []} loading={marketLoading} error={marketError} currency={marketOhlc?.vsCurrency ?? 'USD'} granularity={marketOhlc?.granularity ?? ''} />
                  </Suspense>
                </div>
                {inlineOrderTicket && (
                  <aside className="portal-order-ticket" aria-label="Ticket de orden">
                    <div className="portal-order-ticket-body">
                      <div className="portal-order-row">
                        <div className="portal-order-field"><label>Instrumento</label><span className="portal-order-static" title={orderPanel.name}>{orderPanel.symbol || '—'}{orderPanel.name ? ` · ${orderPanel.name}` : ''}</span></div>
                        <div className="portal-order-field"><label>Categoría</label><span className="portal-order-static">{orderPanel.category || '—'}</span></div>
                      </div>
                      <div className="portal-order-field"><label>Precio de referencia</label><span className="portal-order-static portal-order-price">{orderPanel.price == null ? '—' : formatMoney(orderPanel.price, 'USD')}</span></div>
                      <div className="portal-order-field">
                        <label>Tipo de orden</label>
                        <select value={orderPanel.orderType} onChange={(e) => setOrderPanel(prev => ({ ...prev, orderType: e.target.value as 'MARKET' | 'LIMIT' | 'STOP' }))}>
                          <option value="MARKET">Market</option>
                          <option value="LIMIT">Limit</option>
                          <option value="STOP">Stop</option>
                        </select>
                      </div>
                      <div className="portal-order-row">
                        <div className="portal-order-field"><label>Volumen</label><input type="number" step="0.00000001" value={orderPanel.volume} onChange={(e) => setOrderPanel(prev => ({ ...prev, volume: e.target.value }))} /></div>
                        <div className="portal-order-field"><label>Apalancamiento</label><input type="number" min="1" max="1000" value={orderPanel.leverage} onChange={(e) => setOrderPanel(prev => ({ ...prev, leverage: e.target.value }))} /></div>
                      </div>
                      <div className="portal-order-row">
                        <div className="portal-order-field"><label>Stop Loss <span className="portal-order-optional">opcional</span></label><input type="number" step="0.00000001" placeholder="Sin Stop Loss" value={orderPanel.stopLoss} onChange={(e) => setOrderPanel(prev => ({ ...prev, stopLoss: e.target.value }))} /></div>
                        <div className="portal-order-field"><label>Take Profit <span className="portal-order-optional">opcional</span></label><input type="number" step="0.00000001" placeholder="Sin Take Profit" value={orderPanel.takeProfit} onChange={(e) => setOrderPanel(prev => ({ ...prev, takeProfit: e.target.value }))} /></div>
                      </div>
                      {orderPanel.orderType !== 'MARKET' && (
                        <div className="portal-order-field"><label>Precio de activación</label><input type="number" step="0.00000001" value={orderPanel.triggerPrice} onChange={(e) => setOrderPanel(prev => ({ ...prev, triggerPrice: e.target.value }))} /></div>
                      )}
                      <div className="portal-order-summary">
                        <div className="portal-summary-row"><span>Exposición</span><strong>{orderPanel.exposure == null ? '—' : formatMoney(orderPanel.exposure, 'USD')}</strong></div>
                        <div className="portal-summary-row"><span>Margen requerido</span><strong>{orderPanel.requiredMargin == null ? '—' : formatMoney(orderPanel.requiredMargin, 'USD')}</strong></div>
                        <div className="portal-summary-row"><span>Margen disponible</span><strong>{orderPanel.availableMargin == null ? '—' : formatMoney(orderPanel.availableMargin, 'USD')}</strong></div>
                      </div>
                      {orderPanel.error && <p className="portal-error">{orderPanel.error}</p>}
                    </div>
                    <div className="portal-order-ticket-actions">
                      <button className="portal-btn-buy" onClick={() => void submitOrder('BUY')} disabled={!orderPanel.price || !orderPanel.volume || !orderPanel.leverage || orderPanel.computing || !!orderPanel.error || !account?.account?.id}>BUY</button>
                      <button className="portal-btn-sell" onClick={() => void submitOrder('SELL')} disabled={!orderPanel.price || !orderPanel.volume || !orderPanel.leverage || orderPanel.computing || !!orderPanel.error || !account?.account?.id}>SELL</button>
                    </div>
                  </aside>
                )}
              </div>
              {!inlineOrderTicket && (
                <div className="portal-market-actions-bottom">
                  <button className="portal-btn-buy" onClick={() => { const item = marketAssets.find((a) => a.id === marketAsset); if (item) openOrderPanel(item, 'BUY'); }} disabled={!marketAsset || marketLoading || orderPanel.open}>
                    <span>BUY</span>
                  </button>
                  <button className="portal-btn-sell" onClick={() => { const item = marketAssets.find((a) => a.id === marketAsset); if (item) openOrderPanel(item, 'SELL'); }} disabled={!marketAsset || marketLoading || orderPanel.open}>
                    <span>SELL</span>
                  </button>
                </div>
              )}
            </section>
          </div>
        );
      case 'positions':
        return (
          <>
            <div className="portal-page-header">
              <div><p className="eyebrow">TRADING</p><h1>Open Positions</h1><p className="muted">Posiciones internas abiertas en tu cuenta.</p></div>
            </div>
            <div className="portal-summary-grid portal-summary-grid-three">
              <article className="portal-summary-card green"><span className="portal-card-label">Floating P&amp;L</span><strong className={`portal-card-value ${totalFloatingPnl >= 0 ? 'pos' : 'neg'}`}>{formatMoney(totalFloatingPnl, currency)}</strong><small className="portal-card-sub">{openPositions.filter((position) => Number(position.pnl) > 0).length} rentables</small></article>
              <article className="portal-summary-card red"><span className="portal-card-label">Floating Loss</span><strong className="portal-card-value neg">{formatMoney(openPositions.reduce((sum, position) => sum + Math.min(Number(position.pnl), 0), 0), currency)}</strong><small className="portal-card-sub">{openPositions.filter((position) => Number(position.pnl) < 0).length} en pérdida</small></article>
              <article className="portal-summary-card blue"><span className="portal-card-label">Posiciones abiertas</span><strong className="portal-card-value">{openPositions.length}</strong><small className="portal-card-sub">Volumen {openPositions.reduce((sum, position) => sum + Number(position.volume), 0).toLocaleString('es', { maximumFractionDigits: 4 })}</small></article>
            </div>
            <section className="portal-panel">
              <header className="portal-panel-header"><h2 className="portal-panel-title">Open Positions</h2></header>
              {positionsError ? <p className="portal-panel-hint">No se pudo cargar el historial de posiciones.</p> : openPositions.length ? (
                <div className="portal-table-scroll">
                  <table className="portal-table">
                    <thead><tr><th>Instrumento</th><th>Tipo</th><th>Fecha</th><th>Volumen</th><th>Entrada</th><th>Actual</th><th>Stop Loss</th><th>Take Profit</th><th>P&amp;L</th><th>Acciones</th></tr></thead>
                    <tbody>
                    {openPositions.map((position) => {
                      const slDisabled = position.stopLoss != null && position.stopLoss !== '';
                      const tpDisabled = position.takeProfit != null && position.takeProfit !== '';
                      return (
                        <tr key={position.id}>
                          <td className="primary">{position.symbol}</td>
                          <td><span className={`portal-badge ${position.side === 'LONG' ? 'portal-badge-buy' : 'portal-badge-sell'}`}>{position.side} · {position.orderType}</span></td>
                          <td className="mono">{new Date(position.createdAt).toLocaleString('es')}</td>
                          <td className="mono">{position.volume} · {position.leverage}×</td>
                          <td className="mono">{formatPrice(position.entryPrice)}</td>
                          <td className="mono">{formatPrice(position.currentPrice)}</td>
                          <td className="mono">{formatPrice(position.stopLoss)}</td>
                          <td className="mono">{formatPrice(position.takeProfit)}</td>
                          <td className={Number(position.pnl) >= 0 ? 'pos' : 'neg'}>{formatMoney(position.pnl, position.currency ?? currency)}</td>
                          <td>
                            <div className="portal-table-actions">
                              <button className="portal-text-btn" onClick={() => {
                                const nextSL = window.prompt('Nuevo Stop Loss', position.stopLoss ?? '');
                                if (nextSL !== null) api.patch(`/positions/${position.id}`, { stopLoss: nextSL === '' ? null : Number(nextSL) }).then(() => void refreshPositions()).catch(() => setPositionsError(true));
                              }} disabled={slDisabled}>SL</button>
                              <button className="portal-text-btn" onClick={() => {
                                const nextTP = window.prompt('Nuevo Take Profit', position.takeProfit ?? '');
                                if (nextTP !== null) api.patch(`/positions/${position.id}`, { takeProfit: nextTP === '' ? null : Number(nextTP) }).then(() => void refreshPositions()).catch(() => setPositionsError(true));
                              }} disabled={tpDisabled}>TP</button>
                              <button className="portal-text-btn portal-text-btn-danger" onClick={() => {
                                const price = window.prompt('Precio de cierre', position.currentPrice);
                                const reason = window.prompt('Motivo del cierre', 'Cierre manual');
                                if (price !== null && reason !== null) api.post(`/positions/${position.id}/close`, { closePrice: Number(price), reason }).then(() => void refreshPositions()).catch(() => setPositionsError(true));
                              }}>Cerrar</button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    </tbody>
                  </table>
                </div>
              ) : <p className="portal-panel-hint">No hay posiciones abiertas.</p>}
            </section>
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
      <aside className={`portal-sidebar ${sidebarOpen ? 'open' : ''} ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <div className="portal-sidebar-logo">
          <div className="portal-logo-mark"><Activity size={34} aria-hidden="true" /></div>
          <div>
            <div className="portal-logo-text">NEXUSCHART</div>
            <div className="portal-logo-sub">Workspace</div>
          </div>
          {!sidebarCollapsed && (
            <button type="button" className="portal-sidebar-toggle-inline" onClick={() => setSidebarCollapsed((v) => !v)} aria-label={sidebarCollapsed ? 'Expandir sidebar' : 'Colapsar sidebar'} aria-expanded={!sidebarCollapsed}>
              ‹
            </button>
          )}
        </div>
        {sidebarCollapsed && (
          <button type="button" className="portal-sidebar-toggle-solapa" onClick={() => setSidebarCollapsed((v) => !v)} aria-label={sidebarCollapsed ? 'Expandir sidebar' : 'Colapsar sidebar'} aria-expanded={!sidebarCollapsed}>
            ›
          </button>
        )}
        <nav className="portal-nav" aria-label="Navegación del portal">
          {(Object.keys(SECTION_NAMES) as Section[]).map((key) => {
            const Icon = SECTION_ICONS[key];
            return <button key={key} type="button" className={`portal-nav-item ${section === key ? 'active' : ''}`} aria-current={section === key ? 'page' : undefined} aria-label={SECTION_NAMES[key]} data-tooltip={sidebarCollapsed ? SECTION_NAMES[key] : undefined} title={sidebarCollapsed ? SECTION_NAMES[key] : undefined} onClick={() => { setSection(key); setSidebarOpen(false); }}>
              <Icon size={17} aria-hidden="true" />
              <span>{SECTION_NAMES[key]}</span>
            </button>;
          })}
          <button type="button" data-notifications-toggle className={`portal-nav-item ${notificationsOpen ? 'active' : ''}`} aria-label="Notificaciones" data-tooltip={sidebarCollapsed ? 'Notificaciones' : undefined} title={sidebarCollapsed ? 'Notificaciones' : undefined} onClick={() => { setNotificationsOpen((v) => !v); setSidebarOpen(false); if (!notificationsOpen) { api.get<PortalNotification[]>('/notifications').then(({ data }) => applyNotifications(data)).catch(() => undefined); } }}>
            <Bell size={17} aria-hidden="true" />
            <span>Notificaciones</span>
            {unreadNotifications > 0 && <span className="portal-nav-badge">{unreadNotifications}</span>}
          </button>
        </nav>
        <div className="portal-sidebar-user" ref={userMenuRef} onClick={(e) => { e.stopPropagation(); setUserMenuOpen((v) => !v); }} style={{ cursor: 'pointer', position: 'relative', overflow: 'visible' }}>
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
              <strong>Modo administrador</strong>
              <span>
                Estás viendo la cuenta como {impersonation.customer ? (`${impersonation.customer.firstName ?? ''} ${impersonation.customer.lastName ?? ''}`.trim() || impersonation.customer.email) : 'cliente'}.
                {' '}Administrador: {impersonation.admin ? (`${impersonation.admin.firstName ?? ''} ${impersonation.admin.lastName ?? ''}`.trim() || impersonation.admin.email) : '—'}.
                {' '}Motivo: {impersonation.reason}.
                {' '}Vence {new Date(impersonation.expiresAt).toLocaleString('es')}.

              </span>
            </div>
            <button type="button" className="portal-impersonation-exit" onClick={() => void signout()}>Salir</button>
          </div>
        )}
        {sidebarCollapsed && (
          <div className="portal-topbar tablet-topbar">
            <div className="portal-topbar-title">{SECTION_NAMES[section]}</div>
            <div className="portal-topbar-time">{clock}</div>
          </div>
        )}
        <div className="portal-topbar mobile-only">
          <div className="portal-breadcrumb" aria-hidden="true"></div>
          <div className="portal-topbar-time">{clock}</div>
        </div>
        <div className="portal-content">{renderSection()}</div>
        {notificationsOpen && (
          <div className="portal-notif-panel left" ref={notificationsPanelRef}>
            <div className="portal-notif-header"><strong>Notificaciones</strong><button onClick={() => setNotificationsOpen(false)}>×</button></div>
            <div className="portal-notif-list">
              {notifications.map((n) => (
                <div key={n.id} className={`portal-notif-item ${n.status === 'UNREAD' ? 'unread' : ''}`} onClick={() => { if (n.actionUrl) { window.open(n.actionUrl, '_blank', 'noopener,noreferrer'); } else if (n.action) { const target = n.action === 'market' || n.action === 'chart' ? 'market' : n.action === 'positions' ? 'positions' : n.action === 'trades' ? 'trades' : n.action === 'deposits' ? 'deposits' : 'dashboard'; setSection(target as Section); } readNotificationIds.current.add(n.id); if (n.status === 'UNREAD') setUnreadNotifications((c) => Math.max(0, c - 1)); setNotifications((prev) => prev.map((x) => x.id === n.id ? { ...x, status: 'READ' } : x)); void api.post(`/notifications/${n.id}/read`).catch(() => undefined); setNotificationsOpen(false); }} style={{ cursor: (n.action || n.actionUrl) ? 'pointer' : 'default' }}>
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
        <button className="portal-chat-toggle" onClick={() => { if (chatOpen) { closeChat(); return; } api.get<Array<{ id: string; subject: string; status: string; unreadForCustomer?: number }>>('/conversations').then(({ data }) => { const latest = data.find((c) => c.status !== 'CLOSED') ?? null; setChatConvId(latest?.id ?? null); setChatMessages([]); setHasMoreMessages(false); if (!latest) setUnreadCount(0); }).catch(() => undefined); setChatOpen(true); }} aria-label="Chat de soporte">💬{unreadCount > 0 && <span className="portal-chat-badge">{unreadCount}</span>}</button>
        {chatOpen && (
          <div className="portal-chat-panel">
            <div className="portal-chat-header">
              <strong>Soporte</strong>
              <button onClick={closeChat}>×</button>
            </div>
            <div className="portal-chat-messages" ref={chatMessagesRef} onScroll={(e) => { const el = e.currentTarget; if (el.scrollTop === 0 && hasMoreMessages && !loadingMoreMessages && chatMessages.length > 0) { setLoadingMoreMessages(true); const before = chatMessages[0].createdAt; api.get<Array<{ id: string; senderRole: string; body: string; createdAt: string; internal: boolean }>>(`/conversations/${chatConvId}/messages`, { params: { limit: 10, before } }).then(({ data }) => { if (data.length) { const prevHeight = chatMessagesRef.current?.scrollHeight ?? 0; setChatMessages((cur) => [...data, ...cur]); setHasMoreMessages(data.length === 10); requestAnimationFrame(() => { if (chatMessagesRef.current) chatMessagesRef.current.scrollTop = chatMessagesRef.current.scrollHeight - prevHeight; }); } else { setHasMoreMessages(false); } }).finally(() => setLoadingMoreMessages(false)); } }}>
              {chatMessages.map((m) => (
                <div key={m.id} className={`portal-chat-msg ${m.senderRole === 'CUSTOMER' ? 'from-customer' : 'from-staff'}`}>
                  <div className="portal-chat-meta">{m.senderRole === 'CUSTOMER' ? 'Tú' : m.senderRole} · {new Date(m.createdAt).toLocaleTimeString('es')}</div>
                  <div>{m.body}</div>
                </div>
              ))}
              {!chatMessages.length && (
                <div className="portal-chat-empty" role="status">
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"/>
                    <path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.6-2.5 1.8-2.5 3.2"/>
                    <path d="M12 16h.01"/>
                  </svg>
                  <strong>Inicia una conversación con soporte.</strong>
                  <span>Estamos aquí para ayudarte. Escribe tu consulta y te responderemos.</span>
                </div>
              )}
            </div>
            <div className="portal-chat-composer">
              <div className="portal-chat-input-row">
                <textarea ref={chatTextareaRef} autoFocus value={chatBody} onChange={(e) => setChatBody(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendChat(); } }} placeholder="Escribe un mensaje…" rows={1} />
                <button className="portal-chat-send" disabled={chatSending || !chatBody.trim()} onClick={() => void sendChat()} aria-label="Enviar">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>
                </button>
              </div>
            </div>
          </div>
        )}
        {orderPanel.open && !inlineOrderTicket && (
          <div className="portal-modal-overlay" onClick={() => setOrderPanel(prev => ({ ...prev, open: false }))}>
            <div className="portal-modal portal-order-panel" onClick={(e) => e.stopPropagation()}>
              <div className="portal-modal-header">
                <h3>Orden de {orderPanel.direction === 'BUY' ? 'Compra' : 'Venta'}</h3>
                <button className="portal-modal-close" onClick={() => setOrderPanel(prev => ({ ...prev, open: false }))}>×</button>
              </div>
              <div className="portal-modal-body">
                <div className="portal-order-field"><label>Instrumento</label><span>{orderPanel.symbol} · {orderPanel.name}</span></div>
                <div className="portal-order-field"><label>Categoría</label><span>{orderPanel.category}</span></div>
                <div className="portal-order-field"><label>Precio de referencia</label><span>{orderPanel.price == null ? '—' : formatMoney(orderPanel.price, 'USD')}</span></div>
                <div className="portal-order-row">
                  <div className="portal-order-field"><label>Dirección</label><select value={orderPanel.direction} onChange={(e) => setOrderPanel(prev => ({ ...prev, direction: e.target.value as 'BUY' | 'SELL' }))}><option value="BUY">Compra (LONG)</option><option value="SELL">Venta (SHORT)</option></select></div>
                  <div className="portal-order-field"><label>Tipo de orden</label><select value={orderPanel.orderType} onChange={(e) => setOrderPanel(prev => ({ ...prev, orderType: e.target.value as 'MARKET' | 'LIMIT' | 'STOP' }))}><option value="MARKET">Market</option><option value="LIMIT">Limit</option><option value="STOP">Stop</option></select></div>
                </div>
                <div className="portal-order-row">
                  <div className="portal-order-field"><label>Volumen</label><input type="number" step="0.00000001" value={orderPanel.volume} onChange={(e) => setOrderPanel(prev => ({ ...prev, volume: e.target.value }))} /></div>
                  <div className="portal-order-field"><label>Apalancamiento</label><input type="number" min="1" max="1000" value={orderPanel.leverage} onChange={(e) => setOrderPanel(prev => ({ ...prev, leverage: e.target.value }))} /></div>
                </div>
                <div className="portal-order-row">
                  <div className="portal-order-field"><label>Stop Loss</label><input type="number" step="0.00000001" value={orderPanel.stopLoss} onChange={(e) => setOrderPanel(prev => ({ ...prev, stopLoss: e.target.value }))} /></div>
                  <div className="portal-order-field"><label>Take Profit</label><input type="number" step="0.00000001" value={orderPanel.takeProfit} onChange={(e) => setOrderPanel(prev => ({ ...prev, takeProfit: e.target.value }))} /></div>
                </div>
                {orderPanel.orderType !== 'MARKET' && (
                  <div className="portal-order-field"><label>Precio de activación</label><input type="number" step="0.00000001" value={orderPanel.triggerPrice} onChange={(e) => setOrderPanel(prev => ({ ...prev, triggerPrice: e.target.value }))} /></div>
                )}
                <div className="portal-order-summary">
                  <div className="portal-summary-row"><span>Exposición</span><strong>{orderPanel.exposure == null ? '—' : formatMoney(orderPanel.exposure, 'USD')}</strong></div>
                  <div className="portal-summary-row"><span>Margen requerido</span><strong>{orderPanel.requiredMargin == null ? '—' : formatMoney(orderPanel.requiredMargin, 'USD')}</strong></div>
                  <div className="portal-summary-row"><span>Margen disponible</span><strong>{orderPanel.availableMargin == null ? '—' : formatMoney(orderPanel.availableMargin, 'USD')}</strong></div>
                </div>
                {orderPanel.error && <p className="portal-error">{orderPanel.error}</p>}
                <div className="portal-modal-actions">
                  <button className="portal-btn-secondary" onClick={() => setOrderPanel(prev => ({ ...prev, open: false }))}>Cancelar</button>
                  <button className="portal-btn-primary" onClick={() => void submitOrder()} disabled={orderPanel.computing || !!orderPanel.error || !orderPanel.volume || !orderPanel.leverage || !account?.account?.id}>{orderPanel.computing ? 'Calculando…' : 'Continuar'}</button>
                </div>
              </div>
            </div>
          </div>
        )}
        {orderConfirm.open && (
          <div className="portal-modal-overlay" onClick={() => setOrderConfirm(prev => ({ ...prev, open: false }))}>
            <div className="portal-modal portal-order-confirm" onClick={(e) => e.stopPropagation()}>
              <div className="portal-modal-header">
                <h3>Confirmar orden</h3>
                <button className="portal-modal-close" onClick={() => setOrderConfirm(prev => ({ ...prev, open: false }))}>×</button>
              </div>
              <div className="portal-modal-body">
                <div className="portal-order-field"><label>Instrumento</label><span>{orderConfirm.symbol} · {orderConfirm.name}</span></div>
                <div className="portal-order-field"><label>Dirección</label><span>{orderConfirm.direction === 'BUY' ? 'Compra (LONG)' : 'Venta (SHORT)'}</span></div>
                <div className="portal-order-field"><label>Tipo</label><span>{orderConfirm.orderType}</span></div>
                <div className="portal-order-field"><label>Volumen</label><span>{orderConfirm.volume}</span></div>
                <div className="portal-order-field"><label>Apalancamiento</label><span>{orderConfirm.leverage}×</span></div>
                {orderConfirm.entryPrice != null && (<div className="portal-order-field"><label>Precio de entrada</label><span>{formatMoney(Number(orderConfirm.entryPrice), 'USD')}</span></div>)}
                {orderConfirm.triggerPrice != null && (<div className="portal-order-field"><label>Precio de activación</label><span>{formatMoney(Number(orderConfirm.triggerPrice), 'USD')}</span></div>)}
                {orderConfirm.stopLoss != null && (<div className="portal-order-field"><label>Stop Loss</label><span>{formatMoney(Number(orderConfirm.stopLoss), 'USD')}</span></div>)}
                {orderConfirm.takeProfit != null && (<div className="portal-order-field"><label>Take Profit</label><span>{formatMoney(Number(orderConfirm.takeProfit), 'USD')}</span></div>)}
                <div className="portal-order-summary">
                  <div className="portal-summary-row"><span>Margen requerido</span><strong>{orderConfirm.requiredMargin == null ? '—' : formatMoney(orderConfirm.requiredMargin, 'USD')}</strong></div>
                  <div className="portal-summary-row"><span>Exposición</span><strong>{orderConfirm.exposure == null ? '—' : formatMoney(orderConfirm.exposure, 'USD')}</strong></div>
                </div>
                {orderConfirm.error && <p className="portal-error">{orderConfirm.error}</p>}
                <div className="portal-modal-actions">
                  <button className="portal-btn-secondary" onClick={() => setOrderConfirm(prev => ({ ...prev, open: false }))}>Cancelar</button>
                  <button className="portal-btn-primary" onClick={confirmOrder} disabled={orderConfirm.submitting || !!orderConfirm.error || !account?.account?.id}>{orderConfirm.submitting ? 'Enviando…' : 'Confirmar orden'}</button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
