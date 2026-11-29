import axios from 'axios';
import { Activity, ArrowRight, CircleHelp, LogOut, ShieldCheck, WalletCards } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';

interface SessionUser { id: string; email: string; role: string; }
interface AuthResponse { accessToken: string; user: SessionUser; }
const api = axios.create({ baseURL: '/api/v1', withCredentials: true });
let accessToken: string | undefined;
api.interceptors.request.use((request) => { if (accessToken) request.headers.Authorization = `Bearer ${accessToken}`; return request; });

export default function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.post<AuthResponse>('/auth/refresh').then(({ data }) => {
      if (data.user.role === 'CUSTOMER') { accessToken = data.accessToken; setUser(data.user); }
      else void api.post('/auth/logout');
    }).catch(() => undefined).finally(() => setLoading(false));
  }, []);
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
  return <div className="portal"><header><a className="brand" href="/"><span className="mark"><Activity size={18}/></span>NEXUS<span>CHART</span></a><div className="header-actions"><span>{user.email}</span><button className="icon" aria-label="Cerrar sesión" onClick={() => void signout()}><LogOut size={18}/></button></div></header><main><p className="eyebrow">PORTAL DE CLIENTES</p><h1>Hola, {user.email.split('@')[0]}</h1><p className="muted">Aquí encontrarás la información de tu cuenta.</p><section className="cards"><article><WalletCards/><h2>Resumen de cuenta</h2><p>La información de saldo y nivel estará disponible al completar la fase de cuentas.</p></article><article><Activity/><h2>Actividad</h2><p>El historial de operaciones y transacciones aparecerá aquí cuando esté disponible.</p></article><article><CircleHelp/><h2>Ayuda</h2><p>El centro de comunicaciones se habilitará en la fase de chat y soporte.</p></article></section><p className="empty">No hay datos de cuenta disponibles todavía.</p></main></div>;
}
