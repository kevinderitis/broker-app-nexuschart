import axios from 'axios';
import { Activity, ArrowRight, CircleHelp, LogOut, ShieldCheck, WalletCards } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';

interface SessionUser { id: string; email: string; role: string; }
interface AuthResponse { accessToken: string; user: SessionUser; }
interface CustomerAccount { id: string; email: string; firstName: string; lastName: string; status: string; account: { accountNumber: string; currency: string; status: string; level: null | { name: string; description: string; badgeColor: string; benefits: string[]; limits: Record<string, unknown> | null }; individualLimits: Record<string, unknown> | null }; }
const api = axios.create({ baseURL: '/api/v1', withCredentials: true });
let accessToken: string | undefined;
api.interceptors.request.use((request) => { if (accessToken) request.headers.Authorization = `Bearer ${accessToken}`; return request; });

export default function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [account, setAccount] = useState<CustomerAccount | null>(null);
  const [accountLoading, setAccountLoading] = useState(false);
  const [accountError, setAccountError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.post<AuthResponse>('/auth/refresh').then(({ data }) => {
      if (data.user.role === 'CUSTOMER') { accessToken = data.accessToken; setUser(data.user); }
      else void api.post('/auth/logout');
    }).catch(() => undefined).finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (!user) return;
    setAccountLoading(true);
    api.get<CustomerAccount>('/accounts/me').then(({ data }) => { setAccount(data); setAccountError(false); }).catch(() => { setAccountError(true); }).finally(() => setAccountLoading(false));
  }, [user]);
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const { data } = await api.post<AuthResponse>('/auth/login', { email, password });
      if (data.user.role !== 'CUSTOMER') { await api.post('/auth/logout'); throw new Error('Esta cuenta es de uso interno.'); }
      accessToken = data.accessToken; setUser(data.user);
    } catch (caught) {
      const serverMessage = axios.isAxiosError(caught) ? (caught.response?.data as { message?: string } | undefined)?.message : undefined;
      setError(serverMessage ?? (caught instanceof Error ? caught.message : 'No se pudo iniciar sesión. Revisa tus datos.'));
    } finally { setBusy(false); }
  }
  async function signout() { try { await api.post('/auth/logout'); } finally { accessToken = undefined; setUser(null); } }

  if (loading) return <div className="loading"><span/>Cargando sesión segura…</div>;
  if (!user) return <main className="login-shell"><section className="login-card"><a className="brand" href="/"><span className="mark"><Activity size={20}/></span>NEXUS<span>CHART</span></a><p className="eyebrow">PORTAL DE CLIENTES</p><h1>Tu cuenta, en un solo lugar.</h1><p className="muted">Consulta la información de tu cuenta y comunícate con nuestro equipo.</p><form onSubmit={submit}><label>Correo electrónico<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)}/></label><label>Contraseña<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)}/></label>{error && <p className="error" role="alert">{error}</p>}<button disabled={busy}>{busy ? 'Verificando…' : 'Iniciar sesión'}<ArrowRight size={16}/></button></form><p className="security"><ShieldCheck size={15}/> Acceso seguro y privado</p></section><p className="footnote">NEXUSCHART es una plataforma de gestión y simulación interna; no ejecuta operaciones en mercados.</p></main>;
  return <div className="portal"><header><a className="brand" href="/"><span className="mark"><Activity size={18}/></span>NEXUS<span>CHART</span></a><div className="header-actions"><span>{user.email}</span><button className="icon" aria-label="Cerrar sesión" onClick={() => void signout()}><LogOut size={18}/></button></div></header><main><p className="eyebrow">PORTAL DE CLIENTES</p><h1>Hola, {account?.firstName || user.email.split('@')[0]}</h1><p className="muted">Resumen de la cuenta asociada a tu perfil.</p>{accountLoading ? <p className="empty">Cargando información de la cuenta…</p> : accountError || !account ? <section className="portal-empty"><WalletCards/><h2>No hay información de cuenta disponible</h2><p>Contacta con tu representante para obtener ayuda.</p></section> : <><section className="account-summary"><div><span>NÚMERO DE CUENTA</span><strong>{account.account.accountNumber}</strong></div><div><span>ESTADO</span><strong className="account-status">{account.account.status === 'ACTIVE' ? 'Activa' : account.account.status}</strong></div><div><span>NIVEL</span><strong>{account.account.level?.name ?? 'Sin nivel asignado'}</strong></div><div><span>MONEDA</span><strong>{account.account.currency}</strong></div></section>{account.account.level?.benefits?.length ? <section className="benefit-card"><h2>Beneficios de tu nivel</h2><ul>{account.account.level.benefits.map((benefit) => <li key={benefit}>{benefit}</li>)}</ul></section> : null}</>}<section className="cards"><article><Activity/><h2>Actividad</h2><p>El historial de operaciones estará disponible cuando se implemente la gestión de posiciones.</p></article><article><CircleHelp/><h2>Ayuda</h2><p>El centro de comunicaciones se habilitará en la fase de chat y soporte.</p></article><article><WalletCards/><h2>Movimientos</h2><p>El historial de transacciones estará disponible al completar el ledger.</p></article></section><p className="empty">La plataforma no ejecuta operaciones en mercados financieros.</p></main></div>;
}
