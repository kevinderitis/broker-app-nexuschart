import axios from 'axios';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Activity, Bell, ChartCandlestick, LayoutDashboard, ScrollText, WalletCards } from 'lucide-react';
import { io, Socket } from 'socket.io-client';
import type { BalancePoint } from './BalanceChart';
import type { PriceCandle } from './PriceChart';
import PromoBanner from './PromoBanner';
import type { PromoBannerData } from './PromoBanner';
import SpaceAwareSection from './SpaceAwareSection';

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
const DEMO_KEY = 'nexus_demo_portal';
function readStoredDemo(): { token: string; demoSessionId: string; name: string; expiresAt: string | null } | null {
  try { const raw = localStorage.getItem(DEMO_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function storeDemo(meta: { token: string; demoSessionId: string; name: string; expiresAt: string | null } | null) {
  try { if (!meta) localStorage.removeItem(DEMO_KEY); else localStorage.setItem(DEMO_KEY, JSON.stringify(meta)); } catch { /* ignore */ }
}
interface LedgerItem { id: string; type: string; direction: string; amount: string; balanceAfter: string; currency: string; reason: string; createdAt: string; actorId?: string; actorRole?: string; }
interface RiskSummary { status: string; equity: string; balance: string; usedMargin: string; freeMargin: string; marginLevelPercent: string | null; openPositions: number; thresholds: { marginWarningPercent: number; marginCallPercent: number; criticalMarginPercent: number }; calculatedAt: string; }
interface PositionItem { id: string; symbol: string; side: 'LONG' | 'SHORT'; openingAction: 'BUY' | 'SELL'; orderType: string; volume: string; leverage: string; entryPrice: string; currentPrice: string; currency: string | null; stopLoss: string | null; takeProfit: string | null; status: 'PENDING' | 'OPEN' | 'PARTIALLY_CLOSED' | 'CLOSED' | 'CANCELLED' | 'REJECTED'; pnl: string; pnlPercent: string; createdAt: string; closedAt: string | null; executionSource: string; executionSourceLabel: string; instrumentId: string; category: string; initialMargin: string; usedMargin: string; exposure: string; realizedPnl: string; closedVolume: string; closingPrice?: string | null; closePrice?: string | null; closingReason?: string | null; closeReason?: string | null; }
interface AccountLevelInfo { id?: string; name: string; description: string; priority: number; badgeColor: string; benefits: string[]; limits: Record<string, unknown> | null; }
interface CustomerAccount { id: string; email: string; firstName: string; lastName: string; status: string; account: { id: string; accountNumber: string; balance: string; currency: string; status: string; level: AccountLevelInfo | null; individualLimits: Record<string, unknown> | null; usedMargin?: string; availableMargin?: string; equity?: string; marginLevelPercent?: string; unrealizedPnl?: string; }; nextLevel?: AccountLevelInfo | null; }
interface CustomerProfile {
  id: string; email: string; firstName: string | null; lastName: string | null; phone: string | null; status: string;
  crmStatus: string | null; leadSource: string | null;
  team: { id: string; name: string | null } | null;
  owner: { id: string; email: string; firstName?: string | null; lastName?: string | null } | null;
  createdAt: string | null; lastLoginAt: string | null;
  account: CustomerAccount['account'] | null;
}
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

type Section = 'dashboard' | 'market' | 'positions' | 'trades' | 'deposits' | 'profile';

const SECTION_NAMES: Record<Section, string> = {
  dashboard: 'Dashboard',
  market: 'Market',
  positions: 'Open Positions',
  trades: 'Trade History',
  deposits: 'Deposits & Withdrawals',
  profile: 'Profile',
};

const NAV_SECTIONS: Section[] = ['dashboard', 'market', 'positions', 'trades', 'deposits'];

const SECTION_ICONS = {
  dashboard: LayoutDashboard,
  market: ChartCandlestick,
  positions: Activity,
  trades: ScrollText,
  deposits: WalletCards,
} satisfies Record<Exclude<Section, 'profile'>, typeof LayoutDashboard>;

const formatMoney = (value: number | string, currency = 'USD') => new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 2,
}).format(Number(value)) + ` ${currency}`;

const formatPrice = (value: number | string | null | undefined) => value == null
  ? '—'
  : new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 }).format(Number(value));

const formatDateTime = (value: string | null | undefined) => value ? new Date(value).toLocaleString('en-US') : '—';

const formatStatusLabel = (value: string | null | undefined) => value
  ? value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase())
  : '—';

const formatLimitLabel = (key: string) => key.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase());

const formatLimitValue = (value: unknown) => typeof value === 'boolean'
  ? (value ? 'Yes' : 'No')
  : value == null || value === '' ? '—' : String(value);

function OpenPositionsPanel({ positions, currency, onViewAll, error = false, limit = 2 }: { positions: PositionItem[]; currency: string; onViewAll: () => void; error?: boolean; limit?: number }) {
  if (!positions.length && !error) return null;
  return <section className="portal-panel portal-dashboard-positions">
    <header className="portal-panel-header"><h2 className="portal-panel-title">Open Positions</h2><button type="button" className="portal-tab-btn" onClick={onViewAll}>View all →</button></header>
    {error ? <p className="portal-panel-hint">Could not load position history.</p> : <div className="portal-table-scroll">
      <table className="portal-table">
        <thead><tr><th>Instrument</th><th>Type</th><th>Volume</th><th>Entry</th><th>Current price</th><th>Stop Loss</th><th>Take Profit</th><th>P&amp;L</th></tr></thead>
        <tbody>
          {positions.slice(0, limit).map((position) => <tr key={position.id}>
            <td className="primary">{position.symbol}</td>
            <td><span className={`portal-badge ${position.side === 'LONG' ? 'portal-badge-buy' : 'portal-badge-sell'}`}>{position.side}</span></td>
            <td className="mono">{position.volume} · {position.leverage}×</td>
            <td className="mono">{formatPrice(position.entryPrice)}</td>
            <td className="mono">{formatPrice(position.currentPrice)}</td>
            <td className="mono">{formatPrice(position.stopLoss)}</td>
            <td className="mono">{formatPrice(position.takeProfit)}</td>
            <td className={Number(position.pnl) >= 0 ? 'pos' : 'neg'}>{formatMoney(position.pnl, position.currency ?? currency)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>}
  </section>;
}

const API_ORIGIN = (import.meta.env.VITE_API_URL ?? import.meta.env.VITE_SOCKET_URL ?? 'https://api-nexus-j6in.onrender.com')
  .replace(/\/api\/v1\/?$/, '')
  .replace(/\/+$/, '');
const SOCKET_URL = import.meta.env.DEV ? `${window.location.origin}/chat` : `${API_ORIGIN}/chat`;
const API_BASE = import.meta.env.DEV ? '/api/v1' : `${API_ORIGIN.replace(/\/+$/, '')}/api/v1`;
const api = axios.create({ baseURL: API_BASE, withCredentials: true });
let accessToken: string | undefined;
api.interceptors.request.use((request) => { if (accessToken) request.headers.Authorization = `Bearer ${accessToken}`; return request; });
api.interceptors.response.use((response) => response, (error: unknown) => {
  if (axios.isAxiosError(error) && error.response?.status === 401) {
    const code = (error.response.data as any)?.code;
    if (code === 'DEMO_EXPIRED' || code === 'DEMO_REVOKED' || code === 'DEMO_SESSION_INVALID' || code === 'DEMO_DISABLED') {
      accessToken = undefined;
      try { localStorage.removeItem('nexus_demo_portal'); } catch {}
      if (window.location.pathname !== '/') window.location.replace('/');
      else window.location.reload();
    }
  }
  return Promise.reject(error);
});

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

const PENDING_ACCOUNT_MESSAGE = 'Your account is being created and there is no account yet. Contact your representative for assistance or use the support chat.';

function requestErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    if (error.response?.status === 401 || error.response?.status === 404) return PENDING_ACCOUNT_MESSAGE;
    const response = error.response?.data as { message?: string | string[] } | undefined;
    const message = Array.isArray(response?.message) ? response.message.join(', ') : response?.message;
    return `Could not load the account${error.response?.status ? ` (${error.response.status})` : ''}: ${message ?? error.message}`;
  }
  return error instanceof Error ? error.message : 'Could not load the account.';
}

function apiErrorMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    const response = error.response?.data as { message?: string | string[] } | undefined;
    const message = Array.isArray(response?.message) ? response.message.join(', ') : response?.message;
    return message ?? fallback;
  }
  return error instanceof Error ? error.message : fallback;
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
  const [promoBanner, setPromoBanner] = useState<PromoBannerData | null>(null);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileReloadKey, setProfileReloadKey] = useState(0);
  const [profileForm, setProfileForm] = useState({ firstName: '', lastName: '', phone: '' });
  const [profileEditOpen, setProfileEditOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSaveError, setProfileSaveError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSaved, setPasswordSaved] = useState(false);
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
  // The inline order ticket exists on desktop and tablet; mobile uses the modal with buttons.
  const isMobile = useMediaQuery('(max-width: 760px)');
  const inlineOrderTicket = !isMobile;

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
  const [closeConfirm, setCloseConfirm] = useState<{ open: boolean; position: PositionItem | null; submitting: boolean; error: string | null }>({ open: false, position: null, submitting: false, error: null });
  const [closeResult, setCloseResult] = useState<{ open: boolean; position: PositionItem | null }>({ open: false, position: null });

  const [section, setSection] = useState<Section>('dashboard');
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const isTabletWidth = () => window.innerWidth >= 761 && window.innerWidth <= 1376;
  const tabletLargeLandscape = useMediaQuery('(min-width: 1100px) and (max-width: 1376px) and (orientation: landscape)');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(isTabletWidth);
  useEffect(() => {
    // On tablet the sidebar always starts collapsed and collapses again when the screen rotates.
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
  // Deposit / withdrawal request modals.
  const [depositOpen, setDepositOpen] = useState(false);
  const [depositMethod, setDepositMethod] = useState<'BANK_TRANSFER' | 'CRYPTO' | null>(null);
  const [depositAmount, setDepositAmount] = useState('');
  const [depositReference, setDepositReference] = useState('');
  const [depositStep, setDepositStep] = useState(1);
  const [depositSubmitting, setDepositSubmitting] = useState(false);
  const [depositError, setDepositError] = useState<string | null>(null);
  const [depositSuccess, setDepositSuccess] = useState(false);
  const TEST_WALLET_ADDRESS = 'TAbC123def456Ghi789jkl012Mno345Pqr';
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawReason, setWithdrawReason] = useState('');
  const [withdrawSubmitting, setWithdrawSubmitting] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const chatSocketRef = useRef<Socket | null>(null);
  const chatMessagesRef = useRef<HTMLDivElement | null>(null);
  const chatTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => { if (user && (section === 'trades' || section === 'deposits')) void refreshMovements(); }, [section, user]);
  useEffect(() => {
    if (!user || section !== 'profile') return;
    let cancelled = false;
    setProfileLoading(true);
    setProfileError(null);
    api.get<CustomerProfile>('/accounts/me/profile').then(({ data }) => {
      if (cancelled) return;
      setProfile(data);
      setProfileForm({ firstName: data.firstName ?? '', lastName: data.lastName ?? '', phone: data.phone ?? '' });
      setProfileSaveError(null);
      setProfileSaved(false);
      setAccount((prev) => prev ? { ...prev, firstName: data.firstName ?? '', lastName: data.lastName ?? '', email: data.email, status: data.status } : prev);
    }).catch((caught: unknown) => {
      if (!cancelled) setProfileError(apiErrorMessage(caught, 'Could not load your profile.'));
    }).finally(() => {
      if (!cancelled) setProfileLoading(false);
    });
    return () => { cancelled = true; };
  }, [user, section, profileReloadKey]);
  useEffect(() => {
    if (section === 'profile') return;
    setProfileEditOpen(false);
    setPasswordModalOpen(false);
    setProfileSaved(false);
    setPasswordSaved(false);
  }, [section]);
  useEffect(() => {
    if (!profileEditOpen && !passwordModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setProfileEditOpen(false);
        setPasswordModalOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [profileEditOpen, passwordModalOpen]);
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
    const demoMatch = window.location.pathname.match(/^\/demo\/([^/]+)\/?$/);
    const demoToken = demoMatch?.[1] || params.get('demo') || undefined;

    // Demo environment access: exchange reusable link token and skip normal login.
    if (demoToken) {
      api.post('/demo/access/exchange', { token: demoToken, kind: 'PORTAL' }).then(({ data }) => {
        if (cancelled) return;
        accessToken = data.accessToken;
        storeDemo({ token: data.accessToken, demoSessionId: data.demo.id, name: data.demo.name, expiresAt: data.demo.expiresAt ?? null });
        try {
          const payload = JSON.parse(atob(data.accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
          setUser({ id: String(payload?.sub || 'demo'), email: 'demo.customer@nexuschart.local', role: 'CUSTOMER' });
        } catch {
          setUser({ id: 'demo', email: 'demo.customer@nexuschart.local', role: 'CUSTOMER' });
        }
        window.history.replaceState({}, '', '/');
      }).catch((e: any) => {
        if (cancelled) return;
        const code = e?.response?.data?.code || 'DEMO_LINK_INVALID';
        const messages: Record<string, string> = { DEMO_EXPIRED: 'This demo has expired.', DEMO_REVOKED: 'This demo was revoked.', DEMO_LINK_REVOKED: 'This demo link was revoked.', DEMO_LINK_INVALID: 'This demo link is invalid.', DEMO_DISABLED: 'Demos are disabled.' };
        setError(messages[code] || 'Could not open demo.');
      }).finally(finish);
      return () => { cancelled = true; };
    }

    // Restore demo session on reload.
    const storedDemo = readStoredDemo();
    if (storedDemo?.token) {
      accessToken = storedDemo.token;
      api.get('/demo/access/status').then(() => {
        if (cancelled) return;
        try {
          const payload = JSON.parse(atob(storedDemo.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
          setUser({ id: String(payload?.sub || 'demo'), email: 'demo.customer@nexuschart.local', role: 'CUSTOMER' });
        } catch {
          setUser({ id: 'demo', email: 'demo.customer@nexuschart.local', role: 'CUSTOMER' });
        }
      }).catch(() => {
        if (cancelled) return;
        accessToken = undefined;
        storeDemo(null);
        setUser(null);
      }).finally(finish);
      return () => { cancelled = true; };
    }

    // Phase 12: single-use code login. It does not use refresh or the customer password.
    if (impersonationCode) {
      api.post<ImpersonationExchangeResponse>('/auth/impersonation/exchange', { code: impersonationCode }).then(({ data }) => {
        if (cancelled) return;
        accessToken = data.accessToken;
        try { sessionStorage.setItem(IMPERSONATION_KEY, JSON.stringify({ token: data.accessToken, context: data.session })); } catch { /* ignore */ }
        setUser({ id: data.user.id, email: data.user.email, role: 'CUSTOMER' });
        setImpersonation(data.session);
        window.history.replaceState({}, '', window.location.pathname);
      }).catch(() => { if (!cancelled) setError('Could not start the impersonation session. The code is invalid or expired.'); }).finally(finish);
      return () => { cancelled = true; };
    }

    // Rehydrate an active impersonation (reload) without using the normal refresh.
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
    // The CRM manages the active promo; if it fails, the banner uses a generic promo.
    api.get<PromoBannerData[]>('/marketing/promos/active')
      .then(({ data }) => setPromoBanner(data[0] ?? null))
      .catch(() => setPromoBanner(null));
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
    const tick = () => setClock(new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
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
      // Keep the current instrument if it still exists; otherwise take the first one in the active category.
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
      error: requiredMargin > available ? 'Insufficient margin' : null,
    }));
  };

  useEffect(() => {
    // The ledger balance is authoritative: availableMargin may be stale after a deposit.
    const balance = Number(account?.account.balance ?? '0');
    const usedMargin = Number(account?.account.usedMargin ?? '0');
    const available = Math.max(0, balance - usedMargin);
    setOrderPanel(prev => ({ ...prev, availableMargin: available.toFixed(2) }));
    void computeOrderValues();
  }, [orderPanel.price, orderPanel.volume, orderPanel.leverage, account]);

  // Desktop/tablet with room: the order ticket always follows the active instrument.
  useEffect(() => {
    if (!inlineOrderTicket) return;
    const asset = marketAssets.find((item) => item.id === marketAsset);
    if (!asset) return;
    // Ignore a quote that still belongs to the previous instrument.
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

  // On mobile, an open modal must not reappear when resizing.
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
    const socket = io(SOCKET_URL, { auth: { token: accessToken }, transports: ['websocket', 'polling'] });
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
    const socket = io(SOCKET_URL, { auth: { token: accessToken }, transports: ['websocket', 'polling'] });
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

  // Close the search results list when clicking outside.
  useEffect(() => {
    if (!marketSearchOpen) return;
    const handler = (event: MouseEvent) => {
      if (marketSearchRef.current && !marketSearchRef.current.contains(event.target as Node)) setMarketSearchOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [marketSearchOpen]);

  // Close the notifications panel when touching any other part of the screen.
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
        const { data } = await api.post<{ id: string }>('/conversations', { subject: 'Support' });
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
    if (registering && password !== confirmPassword) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try {
      const { data } = await api.post<AuthResponse>(registering ? '/auth/register' : '/auth/login', registering ? { firstName, lastName, email, password, confirmPassword } : { email, password });
      if (data.user.role !== 'CUSTOMER') { await api.post('/auth/logout'); throw new Error('This account is for internal use.'); }
      accessToken = data.accessToken; setUser(data.user);
    } catch (caught) {
      const serverMessage = axios.isAxiosError(caught) ? (caught.response?.data as { message?: string } | undefined)?.message : undefined;
      setError(serverMessage ?? (caught instanceof Error ? caught.message : 'Could not sign in. Check your details.'));
    } finally { setBusy(false); }
  }
  async function signout() {
    const storedDemo = readStoredDemo();
    try {
      if (impersonation) await api.post('/auth/impersonation/end');
      else if (storedDemo?.token) await api.post('/demo/access/logout').catch(() => undefined);
      else await api.post('/auth/logout');
    } catch { /* sign out anyway */ }
    finally {
      accessToken = undefined;
      setImpersonation(null);
      clearStoredImpersonation();
      storeDemo(null);
      setUser(null);
    }
  }
  async function refreshMovements() {
    try { const result = await api.get<{ items: LedgerItem[] }>('/transactions/me', { params: { page: 1, pageSize: 50 } }); setMovements(result.data.items); setMovementsError(false); } catch { setMovementsError(true); }
  }

  // ---- Deposit / withdrawal requests ----
  async function submitDeposit() {
    setDepositError(null);
    if (depositStep === 1) {
      if (!depositMethod) { setDepositError('Select a deposit method.'); return; }
      if (!depositAmount || !/^(?:0|[1-9]\d{0,17})(?:\.\d{1,8})?$/.test(depositAmount) || Number(depositAmount) <= 0) { setDepositError('Enter a valid amount.'); return; }
      setDepositStep(2);
      return;
    }
    // step 2: submit request
    setDepositSubmitting(true);
    try {
      await api.post('/deposit-withdrawal/requests', {
        type: 'DEPOSIT',
        method: depositMethod!,
        amount: depositAmount,
        reference: depositReference?.trim() || undefined,
        reason: `Deposit via ${depositMethod === 'BANK_TRANSFER' ? 'Bank transfer' : 'Crypto'} ${depositReference?.trim() ? '(ref: ' + depositReference.trim() + ')' : ''}`.trim(),
      });
      setDepositSubmitting(false);
      setDepositSuccess(true);
      setDepositStep(1);
      setDepositMethod(null);
      setDepositAmount('');
      setDepositReference('');
      void refreshMovements();
    } catch (e: any) {
      setDepositSubmitting(false);
      setDepositError(e?.response?.data?.message || 'Could not request the deposit.');
    }
  }
  function closeDeposit() { setDepositOpen(false); setDepositStep(1); setDepositMethod(null); setDepositAmount(''); setDepositReference(''); setDepositError(null); setDepositSuccess(false); }
  function copyWalletAddress(address?: string) {
    const text = address ?? depositReference;
    if (!text) return;
    navigator.clipboard.writeText(text).then(() => {
      setDepositError('Address copied to clipboard.');
      setTimeout(() => setDepositError(null), 2000);
    }).catch(() => setDepositError('Could not copy address.'));
  }

  async function submitWithdraw() {
    setWithdrawError(null);
    if (!withdrawAmount || !/^(?:0|[1-9]\d{0,17})(?:\.\d{1,8})?$/.test(withdrawAmount) || Number(withdrawAmount) <= 0) { setWithdrawError('Enter a valid amount.'); return; }
    if (!account?.account?.id) { setWithdrawError('No account associated.'); return; }
    const balance = Number((account.account as any)?.balance ?? 0);
    if (Number(withdrawAmount) > balance) { setWithdrawError('Insufficient balance.'); return; }
    setWithdrawSubmitting(true);
    try {
      await api.post('/deposit-withdrawal/requests', {
        type: 'WITHDRAWAL',
        method: 'BANK_TRANSFER',
        amount: withdrawAmount,
        reference: undefined,
        reason: `Withdrawal request${withdrawReason?.trim() ? ': ' + withdrawReason.trim() : ''}`.trim(),
      });
      setWithdrawSubmitting(false);
      setWithdrawOpen(false);
      setWithdrawAmount('');
      setWithdrawReason('');
      void refreshMovements();
    } catch (e: any) {
      setWithdrawSubmitting(false);
      setWithdrawError(e?.response?.data?.message || 'Could not request the withdrawal.');
    }
  }
  function closeWithdraw() { setWithdrawOpen(false); setWithdrawAmount(''); setWithdrawReason(''); setWithdrawError(null); }

  function openProfileEditor() {
    if (!profile) return;
    setProfileForm({ firstName: profile.firstName ?? '', lastName: profile.lastName ?? '', phone: profile.phone ?? '' });
    setProfileSaveError(null);
    setProfileSaved(false);
    setProfileEditOpen(true);
  }

  function openPasswordModal() {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setPasswordError(null);
    setPasswordSaved(false);
    setPasswordModalOpen(true);
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    setProfileSaveError(null);
    setProfileSaved(false);
    const firstName = profileForm.firstName.trim();
    const lastName = profileForm.lastName.trim();
    const phone = profileForm.phone.trim();
    if (!firstName || !lastName) {
      setProfileSaveError('First name and last name are required.');
      return;
    }
    setProfileSaving(true);
    try {
      const { data } = await api.patch<CustomerProfile>('/accounts/me/profile', { firstName, lastName, phone });
      setProfile(data);
      setProfileForm({ firstName: data.firstName ?? '', lastName: data.lastName ?? '', phone: data.phone ?? '' });
      setAccount((prev) => prev ? { ...prev, firstName: data.firstName ?? '', lastName: data.lastName ?? '', email: data.email, status: data.status } : prev);
      setProfileEditOpen(false);
      setProfileSaved(true);
    } catch (caught) {
      setProfileSaveError(apiErrorMessage(caught, 'Could not save your profile.'));
    } finally {
      setProfileSaving(false);
    }
  }

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    setPasswordError(null);
    setPasswordSaved(false);
    if (!currentPassword) {
      setPasswordError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }
    setPasswordSaving(true);
    try {
      const { data } = await api.patch<{ status: string; accessToken?: string }>('/accounts/me/password', {
        currentPassword,
        newPassword,
        confirmPassword: confirmNewPassword,
      });
      if (data.accessToken) accessToken = data.accessToken;
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordModalOpen(false);
      setPasswordSaved(true);
    } catch (caught) {
      setPasswordError(apiErrorMessage(caught, 'Could not update your password.'));
    } finally {
      setPasswordSaving(false);
    }
  }

  async function openOrderPanel(instrument: MarketAsset, direction: 'BUY' | 'SELL') {
    // Get the current instrument price before opening the panel
    let currentPrice: number | null = instrument.currentPrice ?? null;
    try {
      const response = await api.get<MarketPrice>('/market/instrument', { params: { id: instrument.id } });
      if (response.data?.price != null) currentPrice = response.data.price;
    } catch { /* use the cached price if it fails */ }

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
    console.log('[submitOrder] Starting', {
      instrumentId: orderPanel.instrumentId,
      symbol: orderPanel.symbol,
      volume: orderPanel.volume,
      leverage: orderPanel.leverage,
      orderType: orderPanel.orderType,
      direction,
      accountId: account?.account?.id,
    });

    if (!orderPanel.instrumentId || !orderPanel.price || !orderPanel.volume || !orderPanel.leverage) {
      console.log('[submitOrder] Incomplete data');
      return;
    }
    // Refresh the market price right before creating the order
    let referencePrice = orderPanel.price;
    try {
      const { data } = await api.get<MarketPrice[]>('/market/price', { params: { ids: orderPanel.instrumentId } });
      if (data?.[0]?.price != null) {
        referencePrice = data[0].price;
        setOrderPanel(prev => ({ ...prev, price: referencePrice }));
      }
    } catch { /* ignore, the cached price is used */ }
    setOrderConfirm(prev => ({ ...prev, submitting: false, error: null, open: true,
      instrumentId: orderPanel.instrumentId, symbol: orderPanel.symbol, name: orderPanel.name,
      direction, openingAction: direction,
      orderType: orderPanel.orderType, volume: orderPanel.volume, leverage: orderPanel.leverage,
      entryPrice: orderPanel.orderType === 'MARKET' ? String(referencePrice) : null,
      triggerPrice: orderPanel.orderType !== 'MARKET' ? orderPanel.triggerPrice || null : null,
      stopLoss: orderPanel.stopLoss || null, takeProfit: orderPanel.takeProfit || null,
      requiredMargin: orderPanel.requiredMargin, availableMargin: orderPanel.availableMargin,
      exposure: orderPanel.exposure, fees: orderPanel.fees }));
    // With the inline ticket it stays visible; on mobile the modal closes.
    setOrderPanel(prev => ({ ...prev, open: !inlineOrderTicket, direction }));
  }

    async function confirmOrder() {
    console.log('[confirmOrder] Starting', {
      instrumentId: orderConfirm.instrumentId,
      symbol: orderConfirm.symbol,
      accountId: account?.account?.id,
      orderType: orderConfirm.orderType,
      volume: orderConfirm.volume,
      leverage: orderConfirm.leverage,
    });

    if (!orderConfirm.instrumentId) {
      setOrderConfirm(prev => ({ ...prev, submitting: false, error: 'No instrument selected.' }));
      return;
    }
    if (!account?.account?.id) {
      setOrderConfirm(prev => ({ ...prev, submitting: false, error: 'No account is associated with this customer. Try reloading the page.' }));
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

    console.log('[confirmOrder] Sending POST /api/v1/positions', JSON.stringify(dto, null, 2));

    try {
      const response = await api.post('/positions', dto);
      console.log('[confirmOrder] Server response:', response.status, response.data);

      setOrderConfirm(prev => ({ ...prev, open: false, submitting: false }));
      void refreshPositions();
    } catch (caught: any) {
      const status = caught.response?.status;
      const data = caught.response?.data;
      const msg = data?.message || caught.message || 'Could not create the order';
      console.error('[confirmOrder] Error HTTP', status, data, caught.message);
      setOrderConfirm(prev => ({ ...prev, submitting: false, error: msg }));
    } finally {
      setTimeout(() => setOrderConfirm(prev => ({ ...prev, submitting: false })), 15000);
    }
  }

  async function refreshPositions() {
    try { const result = await api.get<{ items: PositionItem[] }>('/positions/me', { params: { page: 1, pageSize: 50 } }); setPositions(result.data.items); setPositionsError(false); } catch { setPositionsError(true); }
  }

  async function confirmClosePosition() {
    const position = closeConfirm.position;
    if (!position) return;
    try {
      setCloseConfirm((prev) => ({ ...prev, submitting: true, error: null }));
      const { data } = await api.post<PositionItem>(`/positions/${position.id}/close`, { reason: 'Manual close' });
      setCloseConfirm({ open: false, position: null, submitting: false, error: null });
      setCloseResult({ open: true, position: data });
      void refreshPositions();
    } catch (e: any) {
      const msg = e?.response?.data?.message || 'Could not close the position';
      setCloseConfirm((prev) => ({ ...prev, submitting: false, error: msg }));
    }
  }

  if (loading) return <div className="loading"><span/>Loading secure session…</div>;
  if (!user) return <main className="login-shell"><section className="login-card"><a className="brand" href="/"><span className="mark"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 3v18h18"/><path d="M7 14l3-3 3 2 4-5"/></svg></span>NEXUS<span>CHART</span></a><p className="eyebrow">CLIENT PORTAL</p><h1>{registering ? 'Create your profile.' : 'Your account, all in one place.'}</h1><p className="muted">{registering ? 'Sign up with your email to create your client profile.' : 'View your account information and get in touch with our team.'}</p><form onSubmit={submit}>{registering && <div className="name-row"><label>First name<input autoComplete="given-name" required maxLength={80} value={firstName} onChange={(event) => setFirstName(event.target.value)}/></label><label>Last name<input autoComplete="family-name" required maxLength={80} value={lastName} onChange={(event) => setLastName(event.target.value)}/></label></div>}<label>Email address<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)}/></label><label>Password<input type="password" autoComplete={registering ? 'new-password' : 'current-password'} minLength={registering ? 8 : undefined} required value={password} onChange={(event) => setPassword(event.target.value)}/></label>{registering && <label>Confirm password<input type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)}/></label>}{error && <p className="error" role="alert">{error}</p>}<button disabled={busy}>{busy ? (registering ? 'Creating profile…' : 'Verifying…') : registering ? 'Create profile' : 'Sign in'}<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg></button></form><button className="mode-toggle" type="button" onClick={() => { setRegistering((current) => !current); setConfirmPassword(''); setError(''); }}>{registering ? 'I already have an account · Sign in' : 'New here? Create profile'}</button><p className="security"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg> Secure, private access</p></section></main>;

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
  // Search results: global, across all categories. They do not change the selection by themselves.
  const searchResults = marketSearch.trim() === '' ? [] : marketAssets.filter((item) => matchMarketSearch(item, marketSearch)).slice(0, 20);
  // The dropdown shows the active instrument within its category.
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
  // Choose a search result: it is fixed in the dropdown and switches to its category.
  const selectMarketAsset = (item: MarketAsset) => {
    setMarketAsset(item.id);
    setMarketCategory(item.category);
    setMarketSearch('');
    setMarketSearchOpen(false);
  };

  const currency = account?.account.currency ?? 'USD';
  const promoBannerFooter = account && !accountError ? <PromoBanner
    promo={promoBanner}
    currentLevel={account.account.level}
    nextLevel={account.nextLevel ?? null}
    onExploreMarket={() => setSection('market')}
  /> : null;

  const renderSection = () => {
    switch (section) {
      case 'dashboard':
        return (
          <SpaceAwareSection className="portal-dashboard-section" contentClassName="portal-dashboard-space-content" footer={promoBannerFooter}>
            <div className="portal-page-header">
              <div><p className="eyebrow">CLIENT PORTAL</p><h1>Hello, {account?.firstName || user.email.split('@')[0]}</h1><p className="muted">Account overview · Updated {clock}</p></div>
              {account?.account && <span className="portal-account-pill">Account {account.account.accountNumber} · {account.account.status === 'ACTIVE' ? 'Active' : account.account.status}</span>}
            </div>
            {accountLoading ? <p className="empty">Loading account information…</p> : accountError || !account ? <section className="portal-empty"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4h-4z"/></svg><h2>No account information available</h2><p>{accountError ?? 'Your profile does not have an active trading account yet.'}</p><p>Contact your representative for assistance.</p></section> : <>
              <div className="portal-summary-grid">
                <article className="portal-summary-card gold"><span className="portal-card-label">Balance</span><strong className="portal-card-value">{formatMoney(account.account.balance, currency)}</strong><small className="portal-card-sub">Ledger balance</small></article>
                <article className="portal-summary-card green"><span className="portal-card-label">Floating P&amp;L</span><strong className={`portal-card-value ${totalFloatingPnl >= 0 ? 'pos' : 'neg'}`}>{formatMoney(totalFloatingPnl, currency)}</strong><small className="portal-card-sub">{openPositions.length} open positions</small></article>
                <article className="portal-summary-card blue"><span className="portal-card-label">Used Margin</span><strong className="portal-card-value">{riskSummary ? formatMoney(riskSummary.usedMargin, currency) : '—'}</strong><small className="portal-card-sub">Free: {riskSummary ? formatMoney(riskSummary.freeMargin, currency) : '—'}</small></article>
                <article className="portal-summary-card red"><span className="portal-card-label">Open Positions</span><strong className="portal-card-value">{openPositions.length}</strong><small className="portal-card-sub">{openPositions.filter((position) => Number(position.pnl) < 0).length} in loss</small></article>
              </div>

              <div className="portal-dashboard-grid">
                <section className="portal-panel">
                  <header className="portal-panel-header"><h2 className="portal-panel-title">Balance Evolution</h2><span className="portal-panel-meta">Latest movements · {currency}</span></header>
                  {balancePoints.length >= 2 ? <Suspense fallback={<div className="portal-chart-empty">Preparing chart…</div>}><BalanceChart points={balancePoints} currency={currency} /></Suspense> : <div className="portal-chart-empty">The chart will appear once at least two balance movements are recorded.</div>}
                </section>
                <section className="portal-panel portal-account-panel">
                  <header className="portal-panel-header"><h2 className="portal-panel-title">Account Summary</h2><span className={`portal-risk-status ${riskSummary?.status.toLowerCase() ?? 'healthy'}`}>{riskSummary?.status === 'HEALTHY' ? 'Healthy' : riskSummary?.status?.replaceAll('_', ' ') ?? '—'}</span></header>
                  <div className="portal-panel-body">
                    <div className="portal-account-level"><span>Account Level</span><strong>{account.account.level?.name ?? 'No level assigned'}</strong></div>
                    <div className="portal-info-row"><span className="portal-info-label">Equity</span><strong className="portal-info-value">{riskSummary ? formatMoney(riskSummary.equity, currency) : '—'}</strong></div>
                    <div className="portal-info-row"><span className="portal-info-label">Free Margin</span><strong className="portal-info-value">{riskSummary ? formatMoney(riskSummary.freeMargin, currency) : '—'}</strong></div>
                    <div className="portal-info-row"><span className="portal-info-label">Margin Level</span><strong className="portal-info-value">{riskSummary?.marginLevelPercent ? `${Number(riskSummary.marginLevelPercent).toLocaleString('en-US', { maximumFractionDigits: 2 })}%` : '—'}</strong></div>
                    <div className="portal-info-row"><span className="portal-info-label">Status</span><strong className="portal-info-value">{account.account.status === 'ACTIVE' ? 'Active' : account.account.status}</strong></div>
                  </div>
                  {riskError && <p className="portal-panel-hint">Could not retrieve the updated margin status.</p>}
                </section>
              </div>

            </>}
          </SpaceAwareSection>
        );
      case 'market':
        return (
          <SpaceAwareSection className="portal-market-section" contentClassName="portal-market-space-content" alwaysShowFooter={!isMobile} footer={!isMobile && (openPositions.length || positionsError) ? <OpenPositionsPanel positions={openPositions} currency={currency} error={positionsError} onViewAll={() => setSection('positions')} limit={tabletLargeLandscape ? 4 : 2} /> : null}>
            <div className="portal-page-header portal-market-header">
              <div><p className="eyebrow">MARKET</p><h1>Market</h1></div>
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
                    { key: 'Precious Metals', label: 'Precious Metals' },
                  ].map((cat) => (
                    <button key={cat.key} type="button" className={`portal-market-cat-btn${marketCategory === cat.key ? ' active' : ''}`} onClick={() => applyMarketCategory(cat.key)}>{cat.label}</button>
                  ))}
                </div>
              </div>
              <header className="portal-market-instrument">
                <div className="portal-market-filter-row">
                <label className="portal-market-category-select">Category
                  <select value={marketCategory} onChange={(event) => applyMarketCategory(event.target.value)}>
                    <option value="">All</option>
                    {[
                      { key: 'Crypto', label: 'Crypto' },
                      { key: 'Forex', label: 'Forex' },
                      { key: 'Stocks', label: 'Stocks' },
                      { key: 'ETFs', label: 'ETFs' },
                      { key: 'Indices', label: 'Indices' },
                      { key: 'Precious Metals', label: 'Precious Metals' },
                    ].map((cat) => <option key={cat.key} value={cat.key}>{cat.label}</option>)}
                  </select>
                </label>
                <div className="portal-market-search" ref={marketSearchRef}>
                  <span className="portal-market-field-label">Search</span>
                  <input
                    type="text"
                    placeholder="Search instrument…"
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
                    <ul className="portal-market-results" id="portal-market-results" role="listbox" aria-label="Search results">
                      {searchResults.length === 0 && <li className="portal-market-results-empty">No matches</li>}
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
                <label className="portal-market-select">Instrument
                  <select value={marketAsset} onChange={(event) => setMarketAsset(event.target.value)} disabled={dropdownMarketAssets.length === 0}>
                    {dropdownMarketAssets.length === 0 && <option value="">No results</option>}
                    {dropdownMarketAssets.map((item) => (
                      <option key={item.id} value={item.id}>{item.symbol} · {item.name}</option>
                    ))}
                  </select>
                </label>
                </div>
                <div className="portal-market-quote">
                  <strong>{currentMarketPrice == null ? '—' : formatMoney(currentMarketPrice, 'USD')}</strong>
                  <span className={marketPrice?.change24h == null ? '' : marketPrice.change24h >= 0 ? 'quote-positive' : 'quote-negative'}>
                    {marketPrice?.change24h == null ? '24h change unavailable' : `${marketPrice.change24h >= 0 ? '+' : ''}${marketPrice.change24h.toFixed(2)}% · 24 h`}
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
                    <div className="portal-periods" role="group" aria-label="Chart period">
                      {[{ label: '24H', days: '1' }, { label: '7D', days: '7' }, { label: '14D', days: '14' }, { label: '30D', days: '30' }, { label: '90D', days: '90' }, { label: '1Y', days: '365' }].map((period) => (
                        <button key={period.days} type="button" className={marketDays === period.days ? 'active' : ''} aria-pressed={marketDays === period.days} onClick={() => setMarketDays(period.days)}>{period.label}</button>
                      ))}
                    </div>
                    <span>{marketOhlc ? `${marketOhlc.candles.length} candles · ${marketOhlc.granularity}` : 'Granularity by provider'}</span>
                  </div>
                  <Suspense fallback={<div className="price-chart-frame"><div className="price-chart-state">Preparing chart…</div></div>}>
                    <PriceChart candles={marketOhlc?.candles ?? []} loading={marketLoading} error={marketError} currency={marketOhlc?.vsCurrency ?? 'USD'} granularity={marketOhlc?.granularity ?? ''} />
                  </Suspense>
                </div>
                {inlineOrderTicket && (
                  <aside className="portal-order-ticket" aria-label="Order ticket">
                    <div className="portal-order-ticket-body">
                      <div className="portal-order-row">
                        <div className="portal-order-field"><label>Instrument</label><span className="portal-order-static" title={orderPanel.name}>{orderPanel.symbol || '—'}{orderPanel.name ? ` · ${orderPanel.name}` : ''}</span></div>
                        <div className="portal-order-field"><label>Category</label><span className="portal-order-static">{orderPanel.category || '—'}</span></div>
                      </div>
                      <div className="portal-order-field"><label>Reference price</label><span className="portal-order-static portal-order-price">{orderPanel.price == null ? '—' : formatMoney(orderPanel.price, 'USD')}</span></div>
                      <div className="portal-order-field">
                        <label>Order type</label>
                        <select value={orderPanel.orderType} onChange={(e) => setOrderPanel(prev => ({ ...prev, orderType: e.target.value as 'MARKET' | 'LIMIT' | 'STOP' }))}>
                          <option value="MARKET">Market</option>
                          <option value="LIMIT">Limit</option>
                          <option value="STOP">Stop</option>
                        </select>
                      </div>
                      <div className="portal-order-row">
                        <div className="portal-order-field"><label>Volume</label><input type="number" step="0.00000001" value={orderPanel.volume} onChange={(e) => setOrderPanel(prev => ({ ...prev, volume: e.target.value }))} /></div>
                        <div className="portal-order-field"><label>Leverage</label><input type="number" min="1" max="1000" value={orderPanel.leverage} onChange={(e) => setOrderPanel(prev => ({ ...prev, leverage: e.target.value }))} /></div>
                      </div>
                      <div className="portal-order-row">
                        <div className="portal-order-field"><label>Stop Loss <span className="portal-order-optional">optional</span></label><input type="number" step="0.00000001" placeholder="No Stop Loss" value={orderPanel.stopLoss} onChange={(e) => setOrderPanel(prev => ({ ...prev, stopLoss: e.target.value }))} /></div>
                        <div className="portal-order-field"><label>Take Profit <span className="portal-order-optional">optional</span></label><input type="number" step="0.00000001" placeholder="No Take Profit" value={orderPanel.takeProfit} onChange={(e) => setOrderPanel(prev => ({ ...prev, takeProfit: e.target.value }))} /></div>
                      </div>
                      {orderPanel.orderType !== 'MARKET' && (
                        <div className="portal-order-field"><label>Trigger price</label><input type="number" step="0.00000001" value={orderPanel.triggerPrice} onChange={(e) => setOrderPanel(prev => ({ ...prev, triggerPrice: e.target.value }))} /></div>
                      )}
                      <div className="portal-order-summary">
                        <div className="portal-summary-row"><span>Exposure</span><strong>{orderPanel.exposure == null ? '—' : formatMoney(orderPanel.exposure, 'USD')}</strong></div>
                        <div className="portal-summary-row"><span>Required margin</span><strong>{orderPanel.requiredMargin == null ? '—' : formatMoney(orderPanel.requiredMargin, 'USD')}</strong></div>
                        <div className="portal-summary-row"><span>Available margin</span><strong>{orderPanel.availableMargin == null ? '—' : formatMoney(orderPanel.availableMargin, 'USD')}</strong></div>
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
          </SpaceAwareSection>
        );
      case 'positions':
        return (
          <SpaceAwareSection className="portal-page-section" footer={promoBannerFooter}>
            <div className="portal-page-header">
              <div><p className="eyebrow">TRADING</p><h1>Open Positions</h1><p className="muted">Open internal positions in your account.</p></div>
            </div>
            <div className="portal-summary-grid portal-summary-grid-three">
              <article className="portal-summary-card green"><span className="portal-card-label">Floating P&amp;L</span><strong className={`portal-card-value ${totalFloatingPnl >= 0 ? 'pos' : 'neg'}`}>{formatMoney(totalFloatingPnl, currency)}</strong><small className="portal-card-sub">{openPositions.filter((position) => Number(position.pnl) > 0).length} profitable</small></article>
              <article className="portal-summary-card red"><span className="portal-card-label">Floating Loss</span><strong className="portal-card-value neg">{formatMoney(openPositions.reduce((sum, position) => sum + Math.min(Number(position.pnl), 0), 0), currency)}</strong><small className="portal-card-sub">{openPositions.filter((position) => Number(position.pnl) < 0).length} in loss</small></article>
              <article className="portal-summary-card blue"><span className="portal-card-label">Open Positions</span><strong className="portal-card-value">{openPositions.length}</strong><small className="portal-card-sub">Volume {openPositions.reduce((sum, position) => sum + Number(position.volume), 0).toLocaleString('en-US', { maximumFractionDigits: 4 })}</small></article>
            </div>
            <section className="portal-panel">
              <header className="portal-panel-header"><h2 className="portal-panel-title">Open Positions</h2></header>
              {positionsError ? <p className="portal-panel-hint">Could not load position history.</p> : openPositions.length ? (
                <div className="portal-table-scroll">
                  <table className="portal-table">
                    <thead><tr><th>Instrument</th><th>Type</th><th>Date</th><th>Volume</th><th>Entry</th><th>Current</th><th>Stop Loss</th><th>Take Profit</th><th>P&amp;L</th><th>Actions</th></tr></thead>
                    <tbody>
                    {openPositions.map((position) => {
                      const slDisabled = position.stopLoss != null && position.stopLoss !== '';
                      const tpDisabled = position.takeProfit != null && position.takeProfit !== '';
                      return (
                        <tr key={position.id}>
                          <td className="primary">{position.symbol}</td>
                          <td><span className={`portal-badge ${position.side === 'LONG' ? 'portal-badge-buy' : 'portal-badge-sell'}`}>{position.side} · {position.orderType}</span></td>
                          <td className="mono">{new Date(position.createdAt).toLocaleString('en-US')}</td>
                          <td className="mono">{position.volume} · {position.leverage}×</td>
                          <td className="mono">{formatPrice(position.entryPrice)}</td>
                          <td className="mono">{formatPrice(position.currentPrice)}</td>
                          <td className="mono">{formatPrice(position.stopLoss)}</td>
                          <td className="mono">{formatPrice(position.takeProfit)}</td>
                          <td className={Number(position.pnl) >= 0 ? 'pos' : 'neg'}>{formatMoney(position.pnl, position.currency ?? currency)}</td>
                          <td>
                            <div className="portal-table-actions">
                              <button className="portal-text-btn" onClick={() => {
                                const nextSL = window.prompt('New Stop Loss', position.stopLoss ?? '');
                                if (nextSL !== null) api.patch(`/positions/${position.id}`, { stopLoss: nextSL === '' ? null : Number(nextSL) }).then(() => void refreshPositions()).catch(() => setPositionsError(true));
                              }} disabled={slDisabled}>SL</button>
                              <button className="portal-text-btn" onClick={() => {
                                const nextTP = window.prompt('New Take Profit', position.takeProfit ?? '');
                                if (nextTP !== null) api.patch(`/positions/${position.id}`, { takeProfit: nextTP === '' ? null : Number(nextTP) }).then(() => void refreshPositions()).catch(() => setPositionsError(true));
                              }} disabled={tpDisabled}>TP</button>
                              <button className="portal-text-btn portal-text-btn-danger" onClick={() => setCloseConfirm({ open: true, position, submitting: false, error: null })}>Close</button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    </tbody>
                  </table>
                </div>
              ) : <p className="portal-panel-hint">No open positions.</p>}
            </section>
          </SpaceAwareSection>
        );
      case 'trades':
        return (
          <SpaceAwareSection className="portal-page-section portal-trades-section" footer={promoBannerFooter}>
            <div className="portal-page-header"><div><p className="eyebrow">TRADING</p><h1>Trade History</h1><p className="muted">Closed internal positions.</p></div></div>
            <div className="portal-summary-grid"><article className="portal-summary-card green"><span className="portal-card-label">Total Profit</span><strong className="portal-card-value pos">{formatMoney(realizedProfit, currency)}</strong><small className="portal-card-sub">{closedPositions.filter((position) => Number(position.pnl) > 0).length} winning trades</small></article><article className="portal-summary-card red"><span className="portal-card-label">Total Loss</span><strong className="portal-card-value neg">{formatMoney(realizedLoss, currency)}</strong><small className="portal-card-sub">{closedPositions.filter((position) => Number(position.pnl) < 0).length} losing trades</small></article><article className="portal-summary-card gold"><span className="portal-card-label">Net P&amp;L</span><strong className={`portal-card-value ${realizedProfit + realizedLoss >= 0 ? 'pos' : 'neg'}`}>{formatMoney(realizedProfit + realizedLoss, currency)}</strong><small className="portal-card-sub">{closedPositions.length} closed trades</small></article><article className="portal-summary-card blue"><span className="portal-card-label">Win Rate</span><strong className="portal-card-value">{closedPositions.length ? `${Math.round(closedPositions.filter((position) => Number(position.pnl) > 0).length / closedPositions.length * 100)}%` : '—'}</strong><small className="portal-card-sub">Based on loaded closed trades</small></article></div>
            <section className="portal-panel portal-trades-panel"><header className="portal-panel-header"><h2 className="portal-panel-title">Closed Trades</h2><span className="portal-panel-meta">{closedPositions.length} trades</span></header>{positionsError ? <p className="portal-panel-hint">Could not load trade history.</p> : closedPositions.length ? <div className="portal-table-scroll"><table className="portal-table"><thead><tr><th>Instrument</th><th>Type</th><th>Open</th><th>Close</th><th>Volume</th><th>Entry price</th><th>Exit price</th><th>Duration</th><th>P&amp;L</th></tr></thead><tbody>{closedPositions.map((position) => { const closedAt = position.closedAt ? new Date(position.closedAt) : null; const duration = closedAt ? Math.max(0, closedAt.getTime() - new Date(position.createdAt).getTime()) : 0; return <tr key={position.id}><td className="primary">{position.symbol}</td><td><span className={`portal-badge ${position.side === 'LONG' ? 'portal-badge-buy' : 'portal-badge-sell'}`}>{position.side}</span></td><td className="mono">{new Date(position.createdAt).toLocaleString('en-US')}</td><td className="mono">{closedAt?.toLocaleString('en-US') ?? '—'}</td><td className="mono">{position.volume}</td><td className="mono">{formatPrice(position.entryPrice)}</td><td className="mono">{formatPrice(position.currentPrice)}</td><td className="mono">{closedAt ? `${Math.floor(duration / 3_600_000)}h ${Math.floor((duration % 3_600_000) / 60_000)}m` : '—'}</td><td className={Number(position.pnl) >= 0 ? 'pos' : 'neg'}>{formatMoney(position.pnl, position.currency ?? currency)}</td></tr>; })}</tbody></table></div> : <p className="portal-panel-hint">No closed trades yet.</p>}</section>
          </SpaceAwareSection>
        );
      case 'deposits':
        return (
          <SpaceAwareSection className="portal-page-section portal-deposits-section" footer={promoBannerFooter}>
            <div className="portal-page-header">
              <div><p className="eyebrow">FINANCE</p><h1>Deposits &amp; Withdrawals</h1><p className="muted">Movements recorded in your account ledger.</p></div>
              <div className="portal-header-actions">
                <button className="portal-btn-secondary" onClick={() => { setDepositOpen(true); setDepositStep(1); setDepositMethod(null); setDepositAmount(''); setDepositReference(''); setDepositError(null); setDepositSuccess(false); }} disabled={depositSubmitting}>Request Deposit</button>
                <button className="portal-btn-secondary" onClick={() => { setWithdrawOpen(true); setWithdrawAmount(''); setWithdrawReason(''); setWithdrawError(null); }} disabled={withdrawSubmitting}>Request Withdrawal</button>
              </div>
            </div>
            {(() => {
              const deposits = movements.filter((item) => item.type === 'DEPOSIT');
              const withdrawals = movements.filter((item) => item.type === 'WITHDRAWAL');
              const depositTotal = deposits.reduce((sum, item) => sum + Number(item.amount), 0);
              const withdrawalTotal = withdrawals.reduce((sum, item) => sum + Number(item.amount), 0);
              return <>
                <div className="portal-summary-grid portal-summary-grid-three"><article className="portal-summary-card green"><span className="portal-card-label">Total Deposited</span><strong className="portal-card-value">{formatMoney(depositTotal, currency)}</strong><small className="portal-card-sub">{deposits.length} deposits in loaded history</small></article><article className="portal-summary-card red"><span className="portal-card-label">Total Withdrawn</span><strong className="portal-card-value">{formatMoney(withdrawalTotal, currency)}</strong><small className="portal-card-sub">{withdrawals.length} withdrawals in loaded history</small></article><article className="portal-summary-card gold"><span className="portal-card-label">Net Movement</span><strong className="portal-card-value">{formatMoney(depositTotal - withdrawalTotal, currency)}</strong><small className="portal-card-sub">Excluding corrective movements</small></article></div>
                <section className="portal-panel portal-transactions-panel"><header className="portal-panel-header"><h2 className="portal-panel-title">Transactions</h2><span className="portal-panel-meta">Latest {movements.length} movements</span></header>{movementsError ? <p className="portal-panel-hint">Could not load financial history.</p> : movements.length ? <div className="portal-table-scroll"><table className="portal-table"><thead><tr><th>Date</th><th>Type</th><th>Description</th><th>Loaded by</th><th>Status</th><th>Value</th><th>Balance after</th></tr></thead><tbody>{movements.map((item) => { const isDeposit = item.direction === 'CREDIT'; const label = item.type === 'CORRECTION' ? 'Correction' : item.type === 'DEPOSIT' ? 'Deposit' : 'Withdrawal'; return <tr key={item.id}><td className="mono">{new Date(item.createdAt).toLocaleString('en-US')}</td><td><span className={`portal-badge ${isDeposit ? 'portal-badge-buy' : 'portal-badge-sell'}`}>{label}</span></td><td>{item.reason}</td><td>{item.actorRole ?? '—'}</td><td><span className="portal-badge portal-badge-completed">Recorded</span></td><td className={isDeposit ? 'pos' : 'neg'}>{isDeposit ? '+' : '−'}{formatMoney(item.amount, item.currency)}</td><td className="mono">{formatMoney(item.balanceAfter, item.currency)}</td></tr>; })}</tbody></table></div> : <p className="portal-panel-hint">No movements recorded yet.</p>}</section>
              </>;
            })()}
          </SpaceAwareSection>
        );
      case 'profile':
        return (
          <div className="portal-profile-page">
            <div className="portal-page-header portal-profile-header">
              <div><p className="eyebrow">ACCOUNT</p><h1>Profile</h1><p className="muted">View your account information and manage your personal details.</p></div>
              {profile && (
                <div className="portal-profile-header-actions">
                  <span className="portal-account-pill">Customer since {profile.createdAt ? new Date(profile.createdAt).toLocaleDateString('en-US') : '—'}</span>
                  <button type="button" className="portal-profile-edit-btn" onClick={openProfileEditor}>Edit profile</button>
                  <button type="button" className="portal-profile-secondary-btn" onClick={openPasswordModal} disabled={!!impersonation} title={impersonation ? 'Password changes are unavailable while an administrator is viewing the account.' : undefined}>Change password</button>
                </div>
              )}
            </div>
            {profileSaved && <p className="portal-profile-banner success" role="status">Profile updated successfully.</p>}
            {passwordSaved && <p className="portal-profile-banner success" role="status">Password updated successfully.</p>}
            {profileLoading && !profile ? <p className="empty">Loading profile…</p> : profileError && !profile ? (
              <section className="portal-empty">
                <h2>Could not load profile</h2>
                <p>{profileError}</p>
                <button type="button" className="portal-profile-save" onClick={() => setProfileReloadKey((key) => key + 1)}>Try again</button>
              </section>
            ) : profile ? (
              <div className="portal-profile-layout">
                <div className="portal-profile-column">
                  <section className="portal-panel">
                    <header className="portal-panel-header"><h2 className="portal-panel-title">Personal information</h2><span className="portal-panel-meta">Read-only</span></header>
                    <dl className="portal-profile-details portal-profile-details-flat">
                      <div className="portal-profile-detail"><dt>First name</dt><dd>{profile.firstName || '—'}</dd></div>
                      <div className="portal-profile-detail"><dt>Last name</dt><dd>{profile.lastName || '—'}</dd></div>
                      <div className="portal-profile-detail"><dt>Email address</dt><dd>{profile.email}</dd></div>
                      <div className="portal-profile-detail"><dt>Phone</dt><dd>{profile.phone || 'Not provided'}</dd></div>
                    </dl>
                    <p className="portal-profile-note">Email address cannot be changed from the portal. Contact your representative if you need to update it.</p>
                  </section>

                  <section className="portal-panel">
                    <header className="portal-panel-header"><h2 className="portal-panel-title">Profile details</h2><span className="portal-panel-meta">Read-only</span></header>
                    <dl className="portal-profile-details">
                      <div className="portal-profile-detail"><dt>Customer ID</dt><dd>{profile.id}</dd></div>
                      <div className="portal-profile-detail"><dt>Status</dt><dd>{formatStatusLabel(profile.status)}</dd></div>
                      <div className="portal-profile-detail"><dt>CRM stage</dt><dd>{formatStatusLabel(profile.crmStatus)}</dd></div>
                      <div className="portal-profile-detail"><dt>Lead source</dt><dd>{profile.leadSource || '—'}</dd></div>
                      <div className="portal-profile-detail"><dt>Team</dt><dd>{profile.team?.name || '—'}</dd></div>
                      <div className="portal-profile-detail"><dt>Representative</dt><dd>{profile.owner ? `${([profile.owner.firstName, profile.owner.lastName].filter(Boolean).join(' ') || '—')}${profile.owner.email ? ` · ${profile.owner.email}` : ''}` : '—'}</dd></div>
                      <div className="portal-profile-detail"><dt>Created at</dt><dd>{formatDateTime(profile.createdAt)}</dd></div>
                      <div className="portal-profile-detail"><dt>Last sign-in</dt><dd>{formatDateTime(profile.lastLoginAt)}</dd></div>
                    </dl>
                  </section>
                </div>

                <div className="portal-profile-column">
                  <section className="portal-panel">
                    <header className="portal-panel-header"><h2 className="portal-panel-title">Trading account</h2><span className="portal-panel-meta">Read-only</span></header>
                    {profile.account ? <>
                      <dl className="portal-profile-details">
                        <div className="portal-profile-detail"><dt>Account number</dt><dd>{profile.account.accountNumber}</dd></div>
                        <div className="portal-profile-detail"><dt>Account status</dt><dd>{formatStatusLabel(profile.account.status)}</dd></div>
                        <div className="portal-profile-detail"><dt>Account level</dt><dd>{profile.account.level?.name ?? '—'}</dd></div>
                        <div className="portal-profile-detail"><dt>Currency</dt><dd>{profile.account.currency}</dd></div>
                        <div className="portal-profile-detail"><dt>Balance</dt><dd>{formatMoney(profile.account.balance, profile.account.currency)}</dd></div>
                        <div className="portal-profile-detail"><dt>Equity</dt><dd>{formatMoney(riskSummary?.equity ?? profile.account.equity ?? '0', profile.account.currency)}</dd></div>
                        <div className="portal-profile-detail"><dt>Used margin</dt><dd>{formatMoney(riskSummary?.usedMargin ?? profile.account.usedMargin ?? '0', profile.account.currency)}</dd></div>
                        <div className="portal-profile-detail"><dt>Free margin</dt><dd>{formatMoney(riskSummary?.freeMargin ?? profile.account.availableMargin ?? '0', profile.account.currency)}</dd></div>
                        <div className="portal-profile-detail"><dt>Unrealized P&amp;L</dt><dd>{formatMoney(profile.account.unrealizedPnl ?? '0', profile.account.currency)}</dd></div>
                        <div className="portal-profile-detail"><dt>Margin level</dt><dd>{(riskSummary?.marginLevelPercent ?? profile.account.marginLevelPercent) ? `${Number(riskSummary?.marginLevelPercent ?? profile.account.marginLevelPercent).toLocaleString('en-US', { maximumFractionDigits: 2 })}%` : '—'}</dd></div>
                      </dl>
                      {profile.account.level?.description && <p className="portal-profile-note">{profile.account.level.description}</p>}
                      {profile.account.individualLimits && Object.keys(profile.account.individualLimits).length > 0 && (
                        <div className="portal-profile-subsection">
                          <h3>Individual limits</h3>
                          <dl className="portal-profile-details portal-profile-details-flat">
                            {Object.entries(profile.account.individualLimits).map(([key, value]) => (
                              <div className="portal-profile-detail" key={key}><dt>{formatLimitLabel(key)}</dt><dd>{formatLimitValue(value)}</dd></div>
                            ))}
                          </dl>
                        </div>
                      )}
                    </> : <p className="portal-panel-hint">Your profile does not have a trading account yet. Contact your representative for assistance.</p>}
                  </section>
                </div>
              </div>
            ) : null}

            {profileEditOpen && profile && (
              <div className="portal-modal-overlay" onClick={() => setProfileEditOpen(false)}>
                <div className="portal-modal portal-profile-modal" role="dialog" aria-modal="true" aria-labelledby="profile-edit-title" onClick={(event) => event.stopPropagation()}>
                  <div className="portal-modal-header">
                    <h3 id="profile-edit-title">Edit profile</h3>
                    <button type="button" className="portal-modal-close" onClick={() => setProfileEditOpen(false)} aria-label="Close">×</button>
                  </div>
                  <form className="portal-profile-modal-form" onSubmit={(event) => { void saveProfile(event); }}>
                    <div className="portal-modal-body">
                      <div className="portal-profile-grid">
                        <label className="portal-profile-field">First name<input autoComplete="given-name" required maxLength={80} value={profileForm.firstName} onChange={(event) => setProfileForm((prev) => ({ ...prev, firstName: event.target.value }))}/></label>
                        <label className="portal-profile-field">Last name<input autoComplete="family-name" required maxLength={80} value={profileForm.lastName} onChange={(event) => setProfileForm((prev) => ({ ...prev, lastName: event.target.value }))}/></label>
                        <label className="portal-profile-field">Email address <span className="portal-profile-field-note">Read-only</span><input type="email" autoComplete="email" value={profile.email} readOnly aria-readonly="true"/></label>
                        <label className="portal-profile-field">Phone <span className="portal-order-optional">optional</span><input autoComplete="tel" maxLength={40} value={profileForm.phone} onChange={(event) => setProfileForm((prev) => ({ ...prev, phone: event.target.value }))}/></label>
                      </div>
                      {profileSaveError && <p className="portal-profile-message error" role="alert">{profileSaveError}</p>}
                    </div>
                    <div className="portal-modal-actions">
                      <button type="button" className="portal-btn-secondary" onClick={() => setProfileEditOpen(false)}>Cancel</button>
                      <button type="submit" className="portal-profile-save" disabled={profileSaving}>{profileSaving ? 'Saving…' : 'Save changes'}</button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {passwordModalOpen && profile && (
              <div className="portal-modal-overlay" onClick={() => setPasswordModalOpen(false)}>
                <div className="portal-modal portal-profile-modal" role="dialog" aria-modal="true" aria-labelledby="password-modal-title" onClick={(event) => event.stopPropagation()}>
                  <div className="portal-modal-header">
                    <h3 id="password-modal-title">Change password</h3>
                    <button type="button" className="portal-modal-close" onClick={() => setPasswordModalOpen(false)} aria-label="Close">×</button>
                  </div>
                  <form className="portal-profile-modal-form" onSubmit={(event) => { void changePassword(event); }}>
                    <div className="portal-modal-body">
                      <div className="portal-profile-grid">
                        <label className="portal-profile-field portal-profile-field-wide">Current password<input type="password" autoComplete="current-password" required maxLength={128} value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)}/></label>
                        <label className="portal-profile-field">New password<input type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)}/></label>
                        <label className="portal-profile-field">Confirm new password<input type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={confirmNewPassword} onChange={(event) => setConfirmNewPassword(event.target.value)}/></label>
                      </div>
                      <p className="portal-profile-hint">Enter your current password, then the new password twice. Use at least 8 characters.</p>
                      {passwordError && <p className="portal-profile-message error" role="alert">{passwordError}</p>}
                    </div>
                    <div className="portal-modal-actions">
                      <button type="button" className="portal-btn-secondary" onClick={() => setPasswordModalOpen(false)}>Cancel</button>
                      <button type="submit" className="portal-profile-save" disabled={passwordSaving}>{passwordSaving ? 'Updating…' : 'Update password'}</button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div className="portal-shell">
      {!sidebarOpen && (
        <button className="portal-hamburger" onClick={() => setSidebarOpen(true)} aria-label="Menu">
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
            <button type="button" className="portal-sidebar-toggle-inline" onClick={() => setSidebarCollapsed((v) => !v)} aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!sidebarCollapsed}>
              ‹
            </button>
          )}
        </div>
        {sidebarCollapsed && (
          <button type="button" className="portal-sidebar-toggle-solapa" onClick={() => setSidebarCollapsed((v) => !v)} aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!sidebarCollapsed}>
            ›
          </button>
        )}
        <nav className="portal-nav" aria-label="Portal navigation">
          {NAV_SECTIONS.map((key) => {
            const Icon = SECTION_ICONS[key as Exclude<Section, 'profile'>];
            return <button key={key} type="button" className={`portal-nav-item ${section === key ? 'active' : ''}`} aria-current={section === key ? 'page' : undefined} aria-label={SECTION_NAMES[key]} data-tooltip={sidebarCollapsed ? SECTION_NAMES[key] : undefined} title={sidebarCollapsed ? SECTION_NAMES[key] : undefined} onClick={() => { setSection(key); setSidebarOpen(false); }}>
              <Icon size={17} aria-hidden="true" />
              <span>{SECTION_NAMES[key]}</span>
            </button>;
          })}
          <button type="button" data-notifications-toggle className={`portal-nav-item ${notificationsOpen ? 'active' : ''}`} aria-label="Notifications" data-tooltip={sidebarCollapsed ? 'Notifications' : undefined} title={sidebarCollapsed ? 'Notifications' : undefined} onClick={() => { setNotificationsOpen((v) => !v); setSidebarOpen(false); if (!notificationsOpen) { api.get<PortalNotification[]>('/notifications').then(({ data }) => applyNotifications(data)).catch(() => undefined); } }}>
            <Bell size={17} aria-hidden="true" />
            <span>Notifications</span>
            {unreadNotifications > 0 && <span className="portal-nav-badge">{unreadNotifications}</span>}
          </button>
        </nav>
        <div className="portal-sidebar-user" ref={userMenuRef} onClick={(e) => { e.stopPropagation(); setUserMenuOpen((v) => !v); }} style={{ cursor: 'pointer', position: 'relative', overflow: 'visible' }}>
          <div className="portal-user-avatar">{user.email[0]?.toUpperCase()}</div>
          <div>
            <div className="portal-user-name">{(account?.firstName || profile?.firstName) ? `${account?.firstName || profile?.firstName} ${account?.lastName || profile?.lastName || ''}`.trim() : user.email}</div>
            <div className="portal-user-id">{account?.account?.accountNumber ?? user.id.slice(0, 8)}</div>
          </div>
          {userMenuOpen && (
            <div className="portal-user-menu">
              <button type="button" onClick={(e) => { e.stopPropagation(); setUserMenuOpen(false); setSection('profile'); setSidebarOpen(false); }}>Profile</button>
              <button type="button" onClick={(e) => { e.stopPropagation(); setUserMenuOpen(false); void signout(); }}>Sign out</button>
            </div>
          )}
        </div>
      </aside>
      {sidebarOpen && <div className="portal-sidebar-backdrop" onClick={() => setSidebarOpen(false)} />}
      <main className="portal-main">
        {impersonation && (
          <div className="portal-impersonation-banner" role="status">
            <div className="portal-impersonation-text">
              <strong>Administrator mode</strong>
              <span>
                You are viewing the account as {impersonation.customer ? (`${impersonation.customer.firstName ?? ''} ${impersonation.customer.lastName ?? ''}`.trim() || impersonation.customer.email) : 'customer'}.
                {' '}Administrator: {impersonation.admin ? (`${impersonation.admin.firstName ?? ''} ${impersonation.admin.lastName ?? ''}`.trim() || impersonation.admin.email) : '—'}.
                {' '}Reason: {impersonation.reason}.
                {' '}Expires {new Date(impersonation.expiresAt).toLocaleString('en-US')}.

              </span>
            </div>
            <button type="button" className="portal-impersonation-exit" onClick={() => void signout()}>Exit</button>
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
            <div className="portal-notif-header"><strong>Notifications</strong><button onClick={() => setNotificationsOpen(false)}>×</button></div>
            <div className="portal-notif-list">
              {notifications.map((n) => (
                <div key={n.id} className={`portal-notif-item ${n.status === 'UNREAD' ? 'unread' : ''}`} onClick={() => { if (n.actionUrl) { window.open(n.actionUrl, '_blank', 'noopener,noreferrer'); } else if (n.action) { const target = n.action === 'market' || n.action === 'chart' ? 'market' : n.action === 'positions' ? 'positions' : n.action === 'trades' ? 'trades' : n.action === 'deposits' ? 'deposits' : 'dashboard'; setSection(target as Section); } readNotificationIds.current.add(n.id); if (n.status === 'UNREAD') setUnreadNotifications((c) => Math.max(0, c - 1)); setNotifications((prev) => prev.map((x) => x.id === n.id ? { ...x, status: 'READ' } : x)); void api.post(`/notifications/${n.id}/read`).catch(() => undefined); setNotificationsOpen(false); }} style={{ cursor: (n.action || n.actionUrl) ? 'pointer' : 'default' }}>
                  <div className="portal-notif-top">
                    <strong>{n.title}</strong>
                    <button className="portal-notif-close" onClick={(e) => { e.stopPropagation(); api.post(`/notifications/${n.id}/dismiss`).catch(() => undefined); setNotifications((prev) => prev.filter((x) => x.id !== n.id)); setUnreadNotifications((c) => Math.max(0, c - (n.status === 'UNREAD' ? 1 : 0))); }} aria-label="Dismiss">×</button>
                  </div>
                  <p>{n.body}</p>

                  <small>{new Date(n.createdAt).toLocaleString('en-US')}</small>
                </div>
              ))}
              {!notifications.length && <p className="muted">No notifications.</p>}
            </div>
          </div>
        )}
      </main>
      <div className="portal-chat-widget">
        <button className="portal-chat-toggle" onClick={() => { if (chatOpen) { closeChat(); return; } api.get<Array<{ id: string; subject: string; status: string; unreadForCustomer?: number }>>('/conversations').then(({ data }) => { const latest = data.find((c) => c.status !== 'CLOSED') ?? null; setChatConvId(latest?.id ?? null); setChatMessages([]); setHasMoreMessages(false); if (!latest) setUnreadCount(0); }).catch(() => undefined); setChatOpen(true); }} aria-label="Support chat">💬{unreadCount > 0 && <span className="portal-chat-badge">{unreadCount}</span>}</button>
        {chatOpen && (
          <div className="portal-chat-panel">
            <div className="portal-chat-header">
              <strong>Support</strong>
              <button onClick={closeChat}>×</button>
            </div>
            <div className="portal-chat-messages" ref={chatMessagesRef} onScroll={(e) => { const el = e.currentTarget; if (el.scrollTop === 0 && hasMoreMessages && !loadingMoreMessages && chatMessages.length > 0) { setLoadingMoreMessages(true); const before = chatMessages[0].createdAt; api.get<Array<{ id: string; senderRole: string; body: string; createdAt: string; internal: boolean }>>(`/conversations/${chatConvId}/messages`, { params: { limit: 10, before } }).then(({ data }) => { if (data.length) { const prevHeight = chatMessagesRef.current?.scrollHeight ?? 0; setChatMessages((cur) => [...data, ...cur]); setHasMoreMessages(data.length === 10); requestAnimationFrame(() => { if (chatMessagesRef.current) chatMessagesRef.current.scrollTop = chatMessagesRef.current.scrollHeight - prevHeight; }); } else { setHasMoreMessages(false); } }).finally(() => setLoadingMoreMessages(false)); } }}>
              {chatMessages.map((m) => (
                <div key={m.id} className={`portal-chat-msg ${m.senderRole === 'CUSTOMER' ? 'from-customer' : 'from-staff'}`}>
                  <div className="portal-chat-meta">{m.senderRole === 'CUSTOMER' ? 'You' : m.senderRole} · {new Date(m.createdAt).toLocaleTimeString('en-US')}</div>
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
                  <strong>Start a conversation with support.</strong>
                  <span>We are here to help. Write your question and we will reply.</span>
                </div>
              )}
            </div>
            <div className="portal-chat-composer">
              <div className="portal-chat-input-row">
                <textarea ref={chatTextareaRef} autoFocus value={chatBody} onChange={(e) => setChatBody(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendChat(); } }} placeholder="Write a message…" rows={1} />
                <button className="portal-chat-send" disabled={chatSending || !chatBody.trim()} onClick={() => void sendChat()} aria-label="Send">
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
                <h3>{orderPanel.direction === 'BUY' ? 'Buy order' : 'Sell order'}</h3>
                <button className="portal-modal-close" onClick={() => setOrderPanel(prev => ({ ...prev, open: false }))}>×</button>
              </div>
              <div className="portal-modal-body">
                <div className="portal-order-field"><label>Instrument</label><span>{orderPanel.symbol} · {orderPanel.name}</span></div>
                <div className="portal-order-field"><label>Category</label><span>{orderPanel.category}</span></div>
                <div className="portal-order-field"><label>Reference price</label><span>{orderPanel.price == null ? '—' : formatMoney(orderPanel.price, 'USD')}</span></div>
                <div className="portal-order-row">
                  <div className="portal-order-field"><label>Direction</label><select value={orderPanel.direction} onChange={(e) => setOrderPanel(prev => ({ ...prev, direction: e.target.value as 'BUY' | 'SELL' }))}><option value="BUY">Buy (LONG)</option><option value="SELL">Sell (SHORT)</option></select></div>
                  <div className="portal-order-field"><label>Order type</label><select value={orderPanel.orderType} onChange={(e) => setOrderPanel(prev => ({ ...prev, orderType: e.target.value as 'MARKET' | 'LIMIT' | 'STOP' }))}><option value="MARKET">Market</option><option value="LIMIT">Limit</option><option value="STOP">Stop</option></select></div>
                </div>
                <div className="portal-order-row">
                  <div className="portal-order-field"><label>Volume</label><input type="number" step="0.00000001" value={orderPanel.volume} onChange={(e) => setOrderPanel(prev => ({ ...prev, volume: e.target.value }))} /></div>
                  <div className="portal-order-field"><label>Leverage</label><input type="number" min="1" max="1000" value={orderPanel.leverage} onChange={(e) => setOrderPanel(prev => ({ ...prev, leverage: e.target.value }))} /></div>
                </div>
                <div className="portal-order-row">
                  <div className="portal-order-field"><label>Stop Loss</label><input type="number" step="0.00000001" value={orderPanel.stopLoss} onChange={(e) => setOrderPanel(prev => ({ ...prev, stopLoss: e.target.value }))} /></div>
                  <div className="portal-order-field"><label>Take Profit</label><input type="number" step="0.00000001" value={orderPanel.takeProfit} onChange={(e) => setOrderPanel(prev => ({ ...prev, takeProfit: e.target.value }))} /></div>
                </div>
                {orderPanel.orderType !== 'MARKET' && (
                  <div className="portal-order-field"><label>Trigger price</label><input type="number" step="0.00000001" value={orderPanel.triggerPrice} onChange={(e) => setOrderPanel(prev => ({ ...prev, triggerPrice: e.target.value }))} /></div>
                )}
                <div className="portal-order-summary">
                  <div className="portal-summary-row"><span>Exposure</span><strong>{orderPanel.exposure == null ? '—' : formatMoney(orderPanel.exposure, 'USD')}</strong></div>
                  <div className="portal-summary-row"><span>Required margin</span><strong>{orderPanel.requiredMargin == null ? '—' : formatMoney(orderPanel.requiredMargin, 'USD')}</strong></div>
                  <div className="portal-summary-row"><span>Available margin</span><strong>{orderPanel.availableMargin == null ? '—' : formatMoney(orderPanel.availableMargin, 'USD')}</strong></div>
                </div>
                {orderPanel.error && <p className="portal-error">{orderPanel.error}</p>}
                <div className="portal-modal-actions">
                  <button className="portal-btn-secondary" onClick={() => setOrderPanel(prev => ({ ...prev, open: false }))}>Cancel</button>
                  <button className="portal-btn-primary" onClick={() => void submitOrder()} disabled={orderPanel.computing || !!orderPanel.error || !orderPanel.volume || !orderPanel.leverage || !account?.account?.id}>{orderPanel.computing ? 'Calculating…' : 'Continue'}</button>
                </div>
              </div>
            </div>
          </div>
        )}
        {orderConfirm.open && (
          <div className="portal-modal-overlay" onClick={() => setOrderConfirm(prev => ({ ...prev, open: false }))}>
            <div className="portal-modal portal-order-confirm" onClick={(e) => e.stopPropagation()}>
              <div className="portal-modal-header">
                <h3>Confirm order</h3>
                <button className="portal-modal-close" onClick={() => setOrderConfirm(prev => ({ ...prev, open: false }))}>×</button>
              </div>
              <div className="portal-modal-body">
                <div className="portal-order-field"><label>Instrument</label><span>{orderConfirm.symbol} · {orderConfirm.name}</span></div>
                <div className="portal-order-field"><label>Direction</label><span>{orderConfirm.direction === 'BUY' ? 'Buy (LONG)' : 'Sell (SHORT)'}</span></div>
                <div className="portal-order-field"><label>Type</label><span>{orderConfirm.orderType}</span></div>
                <div className="portal-order-field"><label>Volume</label><span>{orderConfirm.volume}</span></div>
                <div className="portal-order-field"><label>Leverage</label><span>{orderConfirm.leverage}×</span></div>
                {orderConfirm.entryPrice != null && (<div className="portal-order-field"><label>Entry price</label><span>{formatMoney(Number(orderConfirm.entryPrice), 'USD')}</span></div>)}
                {orderConfirm.triggerPrice != null && (<div className="portal-order-field"><label>Trigger price</label><span>{formatMoney(Number(orderConfirm.triggerPrice), 'USD')}</span></div>)}
                {orderConfirm.stopLoss != null && (<div className="portal-order-field"><label>Stop Loss</label><span>{formatMoney(Number(orderConfirm.stopLoss), 'USD')}</span></div>)}
                {orderConfirm.takeProfit != null && (<div className="portal-order-field"><label>Take Profit</label><span>{formatMoney(Number(orderConfirm.takeProfit), 'USD')}</span></div>)}
                <div className="portal-order-summary">
                  <div className="portal-summary-row"><span>Required margin</span><strong>{orderConfirm.requiredMargin == null ? '—' : formatMoney(orderConfirm.requiredMargin, 'USD')}</strong></div>
                  <div className="portal-summary-row"><span>Exposure</span><strong>{orderConfirm.exposure == null ? '—' : formatMoney(orderConfirm.exposure, 'USD')}</strong></div>
                </div>
                {orderConfirm.error && <p className="portal-error">{orderConfirm.error}</p>}
                <div className="portal-modal-actions">
                  <button className="portal-btn-secondary" onClick={() => setOrderConfirm(prev => ({ ...prev, open: false }))}>Cancel</button>
                  <button className="portal-btn-primary" onClick={confirmOrder} disabled={orderConfirm.submitting || !!orderConfirm.error || !account?.account?.id}>{orderConfirm.submitting ? 'Sending…' : 'Confirm order'}</button>
                </div>
              </div>
            </div>
          </div>
        )}
        {closeConfirm.open && closeConfirm.position && (
          <div className="portal-modal-overlay" onClick={() => { if (!closeConfirm.submitting) setCloseConfirm({ open: false, position: null, submitting: false, error: null }); }}>
            <div className="portal-modal portal-order-confirm" onClick={(e) => e.stopPropagation()}>
              <div className="portal-modal-header">
                <h3>Close position</h3>
                <button className="portal-modal-close" onClick={() => { if (!closeConfirm.submitting) setCloseConfirm({ open: false, position: null, submitting: false, error: null }); }}>×</button>
              </div>
              <div className="portal-modal-body">
                <div className="portal-order-field"><label>Instrument</label><span>{closeConfirm.position.symbol}</span></div>
                <div className="portal-order-field"><label>Side</label><span>{closeConfirm.position.side}</span></div>
                <div className="portal-order-field"><label>Volume</label><span>{closeConfirm.position.volume}</span></div>
                <div className="portal-order-field"><label>Entry price</label><span>{formatPrice(closeConfirm.position.entryPrice)}</span></div>
                <div className="portal-order-field"><label>Current price</label><span>{formatPrice(closeConfirm.position.currentPrice)}</span></div>
                <div className="portal-order-field"><label>Floating P&L</label><span className={Number(closeConfirm.position.pnl) >= 0 ? 'pos' : 'neg'}>{formatMoney(closeConfirm.position.pnl, closeConfirm.position.currency ?? currency)}</span></div>
                <p className="portal-panel-hint" style={{ margin: 0 }}>The position will be closed at the current market price.</p>
                {closeConfirm.error && <p className="portal-error">{closeConfirm.error}</p>}
                <div className="portal-modal-actions">
                  <button className="portal-btn-secondary" onClick={() => setCloseConfirm({ open: false, position: null, submitting: false, error: null })} disabled={closeConfirm.submitting}>Cancel</button>
                  <button className="portal-btn-primary" onClick={() => void confirmClosePosition()} disabled={closeConfirm.submitting}>{closeConfirm.submitting ? 'Closing…' : 'Confirm close'}</button>
                </div>
              </div>
            </div>
          </div>
        )}
        {closeResult.open && closeResult.position && (
          <div className="portal-modal-overlay" onClick={() => setCloseResult({ open: false, position: null })}>
            <div className="portal-modal portal-order-confirm" onClick={(e) => e.stopPropagation()}>
              <div className="portal-modal-header">
                <h3>Position closed</h3>
                <button className="portal-modal-close" onClick={() => setCloseResult({ open: false, position: null })}>×</button>
              </div>
              <div className="portal-modal-body">
                <div className="portal-order-field"><label>Instrument</label><span>{closeResult.position.symbol}</span></div>
                <div className="portal-order-field"><label>Side</label><span>{closeResult.position.side}</span></div>
                <div className="portal-order-field"><label>Volume</label><span>{closeResult.position.volume}</span></div>
                <div className="portal-order-field"><label>Entry price</label><span>{formatPrice(closeResult.position.entryPrice)}</span></div>
                <div className="portal-order-field"><label>Close price</label><span>{formatPrice((closeResult.position as any).closingPrice ?? (closeResult.position as any).closePrice ?? closeResult.position.currentPrice)}</span></div>
                <div className="portal-order-field"><label>Closed at</label><span>{closeResult.position.closedAt ? new Date(closeResult.position.closedAt).toLocaleString('en-US') : '—'}</span></div>
                <div className="portal-order-field"><label>Close reason</label><span>{(closeResult.position as any).closingReason ?? (closeResult.position as any).closeReason ?? 'Manual close'}</span></div>
                <div className="portal-order-summary">
                  <div className="portal-summary-row"><span>Realized P&L</span><strong className={Number((closeResult.position as any).realizedPnl ?? closeResult.position.pnl) >= 0 ? 'pos' : 'neg'}>{formatMoney((closeResult.position as any).realizedPnl ?? closeResult.position.pnl, closeResult.position.currency ?? currency)}</strong></div>
                </div>
                <div className="portal-modal-actions">
                  <button className="portal-btn-primary" onClick={() => setCloseResult({ open: false, position: null })}>Done</button>
                </div>
              </div>
            </div>
          </div>
        )}
        {depositOpen && (
          <div className="portal-modal-overlay" onClick={() => closeDeposit()}>
            <div className="portal-modal portal-order-confirm" onClick={(e) => e.stopPropagation()}>
              <div className="portal-modal-header">
                <h3>Request Deposit</h3>
                <button className="portal-modal-close" onClick={closeDeposit}>×</button>
              </div>
              <div className="portal-modal-body">
                {depositSuccess ? (
                  <div style={{ textAlign: 'center', padding: 20 }}>
                    <p style={{ color: '#7fe0c5', fontWeight: 700 }}>Deposit requested.</p>
                    <p className="portal-panel-hint" style={{ marginTop: 8 }}>Your deposit is pending approval by an administrator. It will be credited to your account once approved.</p>
                  </div>
                ) : depositStep === 1 ? (
                  <>
                    <p className="portal-panel-hint" style={{ margin: 0 }}>Choose how you want to fund your account and the amount.</p>
                    <div className="portal-order-field"><label>Method</label><select value={depositMethod ?? ''} onChange={(e) => setDepositMethod(e.target.value === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : 'CRYPTO') as any}><option value="">Select method</option><option value="BANK_TRANSFER">Bank transfer</option><option value="CRYPTO">Cryptocurrency</option></select></div>
                    <div className="portal-order-field"><label>Amount (USD)</label><input type="number" min="0.00000001" step="any" value={depositAmount} onChange={(e) => setDepositAmount(e.target.value)} placeholder="0.00"/></div>
                    {depositError && <p className="portal-error">{depositError}</p>}
                  </>
                ) : (
                  <>
                    <div className="portal-order-field" style={{ background: '#1e222d', borderRadius: 8, padding: 12, marginBottom: 12 }}>
                      <label style={{ fontSize: 10, color: '#7f8da1', textTransform: 'uppercase', letterSpacing: '.08em', fontWeight: 700 }}>Amount to deposit</label>
                      <span style={{ fontSize: 16, fontWeight: 700, color: '#f1f5fb' }}>{depositAmount} USD</span>
                    </div>

                    {depositMethod === 'BANK_TRANSFER' ? (
                      <>
                        <div style={{ marginBottom: 12 }}>
                          <p style={{ fontSize: 11, color: '#7f8da1', textTransform: 'uppercase', letterSpacing: '.08em', fontWeight: 700, margin: '0 0 8px 0' }}>Step 1 · Bank transfer details</p>
                          <div style={{ background: '#131722', border: '1px solid #2a2e39', borderRadius: 8, padding: 14 }}>
                            <div style={{ display: 'grid', gap: 6, marginBottom: 10 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#a2b2c5' }}><span>Bank</span><span>NexusChart Bank</span></div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#a2b2c5' }}><span>Account holder</span><span>NEXUSCHART OPERATIONS S.A.</span></div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#a2b2c5' }}><span>Account type</span><span>Checking account</span></div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#a2b2c5' }}><span>Account number</span><span style={{ fontWeight: 700, color: '#f1f5fb' }}>1234567890</span></div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#a2b2c5' }}><span>CBU / CLABE</span><span style={{ fontWeight: 700, color: '#f1f5fb', wordBreak: 'break-all' }}>0123456789012345678901</span></div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#a2b2c5' }}><span>Branch</span><span>001 - Capital City</span></div>
                            </div>
                          </div>
                          <div className="portal-order-field">
                            <label>Reference / identifier</label>
                            <input type="text" value={depositReference} onChange={(e) => setDepositReference(e.target.value)} placeholder="Reference to identify your transfer" />
                            <p className="portal-panel-hint" style={{ marginTop: 4 }}>Include this reference in the transfer concept so we can identify your payment.</p>
                          </div>
                          <div style={{ background: '#3c3020', border: '1px dashed #e6bd6a', borderRadius: 6, padding: 10, marginTop: 10 }}>
                            <p style={{ margin: '0 0 6px 0', fontSize: 10, color: '#e6bd6a', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.05em' }}>⚠ Important</p>
                            <ul style={{ margin: 0, paddingLeft: 14, fontSize: 10, color: '#b8c4d2', lineHeight: 1.5 }}>
                              <li>Include the reference in the concept so we can identify your payment.</li>
                              <li>Funds are credited after bank verification (1-2 business days).</li>
                              <li>Banking hours apply.</li>
                            </ul>
                          </div>
                        </div>
                      </>
                    ) : (
                      <>
                        <div style={{ marginBottom: 12 }}>
                          <p style={{ fontSize: 11, color: '#7f8da1', textTransform: 'uppercase', letterSpacing: '.08em', fontWeight: 700, margin: '0 0 8px 0' }}>Step 1 · Crypto deposit (USDT on TRON)</p>
                          <div style={{ background: '#131722', border: '1px solid #2a2e39', borderRadius: 8, padding: 14 }}>
                            <div style={{ display: 'grid', gap: 6, marginBottom: 10 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#a2b2c5' }}><span>Token</span><span style={{ fontWeight: 700, color: '#f1f5fb' }}>USDT</span></div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#a2b2c5' }}><span>Network</span><span style={{ fontWeight: 700, color: '#f1f5fb' }}>TRON (TRC20)</span></div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 11, color: '#a2b2c5' }}>
                                <span>Wallet address</span>
                                <span style={{ fontWeight: 700, color: '#f1f5fb', wordBreak: 'break-all', flex: 1 }}>{TEST_WALLET_ADDRESS}</span>
                                <button className="portal-btn-secondary" style={{ padding: '4px 10px', fontSize: 10 }} onClick={() => copyWalletAddress(TEST_WALLET_ADDRESS)}>Copy</button>
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#a2b2c5' }}><span>Memo / Tag</span><span>Not required</span></div>
                            </div>
                          </div>
                          <div style={{ background: '#3c2020', border: '1px dashed #e68e8e', borderRadius: 6, padding: 10, marginTop: 10 }}>
                            <p style={{ margin: '0 0 6px 0', fontSize: 10, color: '#e68e8e', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.05em' }}>⚠ Warnings - read before sending</p>
                            <ul style={{ margin: 0, paddingLeft: 14, fontSize: 10, color: '#b8c4d2', lineHeight: 1.5 }}>
                              <li>Send <strong>only USDT on the TRON (TRC20) network</strong>. Other tokens or networks will be lost permanently.</li>
                              <li>Double-check the address before sending. Blockchain transactions are <strong>irreversible</strong>.</li>
                              <li>Do not use exchanges that do not support direct deposits to personal addresses.</li>
                              <li>Once the transaction is confirmed on-chain, paste the Transaction ID (hash) above and request the deposit.</li>
                            </ul>
                          </div>
                        </div>
                        <div className="portal-order-field">
                          <label>Transaction ID (hash)</label>
                          <input type="text" value={depositReference} onChange={(e) => setDepositReference(e.target.value)} placeholder="Crypto transaction hash / ID" />
                          <p className="portal-panel-hint" style={{ marginTop: 4 }}>Paste the transaction hash after you send the USDT.</p>
                        </div>
                      </>
                    )}
                    {depositError && <p className="portal-error">{depositError}</p>}
                  </>
                )}
              </div>
              <div className="portal-modal-actions">
                {depositSuccess ? (
                  <button className="portal-btn-primary" onClick={closeDeposit}>Done</button>
                ) : depositStep === 1 ? (
                  <>
                    <button className="portal-btn-secondary" onClick={closeDeposit}>Cancel</button>
                    <button className="portal-btn-primary" onClick={() => void submitDeposit()} disabled={depositSubmitting || !depositMethod || !depositAmount}>{depositSubmitting ? 'Sending…' : 'Next →'}</button>
                  </>
                ) : (
                  <>
                    <button className="portal-btn-secondary" onClick={() => setDepositStep(1)}>← Back</button>
                    <button className="portal-btn-primary" onClick={() => void submitDeposit()} disabled={depositSubmitting}>{depositSubmitting ? 'Requesting…' : 'Request deposit'}</button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
        {withdrawOpen && (
          <div className="portal-modal-overlay" onClick={() => closeWithdraw()}>
            <div className="portal-modal portal-order-confirm" onClick={(e) => e.stopPropagation()}>
              <div className="portal-modal-header">
                <h3>Request Withdrawal</h3>
                <button className="portal-modal-close" onClick={closeWithdraw}>×</button>
              </div>
              <div className="portal-modal-body">
                <p className="portal-panel-hint" style={{ margin: 0 }}>Your withdrawal will remain pending until an administrator approves it.</p>
                <div className="portal-order-field"><label>Amount (USD)</label><input type="number" min="0.00000001" step="any" value={withdrawAmount} onChange={(e) => setWithdrawAmount(e.target.value)} placeholder="0.00"/></div>
                <div className="portal-order-field"><label>Reason (optional)</label><textarea value={withdrawReason} onChange={(e) => setWithdrawReason(e.target.value)} placeholder="Reason for withdrawal" rows={2}/></div>
                <div style={{ fontSize: 12, color: '#a2b2c5', marginTop: 6 }}>Available balance: {account?.account ? formatMoney(Number((account.account as any)?.balance ?? 0), (account.account as any)?.currency ?? 'USD') : '—'}</div>
                {withdrawError && <p className="portal-error">{withdrawError}</p>}
              </div>
              <div className="portal-modal-actions">
                <button className="portal-btn-secondary" onClick={closeWithdraw}>Cancel</button>
                <button className="portal-btn-primary" onClick={() => void submitWithdraw()} disabled={withdrawSubmitting || !withdrawAmount}>{withdrawSubmitting ? 'Requesting…' : 'Request withdrawal'}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
