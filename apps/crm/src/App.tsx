import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, ArrowRight, BriefcaseBusiness, Building2, ChartNoAxesCombined, CircleHelp, LogOut, ShieldCheck, Users } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { bootstrapManager, login, logout, refresh } from './auth';
import type { SessionUser } from './auth';

function SignIn() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const mutation = useMutation({ mutationFn: () => login(email, password), onSuccess: async (user) => { if (user.role === 'CUSTOMER') { await logout(); setMessage('Esta cuenta pertenece al portal de clientes.'); return; } queryClient.setQueryData(['session'], user); navigate('/'); } });
  function submit(event: FormEvent) { event.preventDefault(); setMessage(''); mutation.mutate(); }
  return <main className="auth-screen"><section className="auth-card">
    <div className="brand-mark"><Activity size={20}/></div><p className="eyebrow">PLATAFORMA DE OPERACIONES</p><h1>Acceso seguro</h1><p className="subtle">Inicia sesión en tu espacio de trabajo NEXUSCHART.</p>
    <form onSubmit={submit} className="form-stack"><label>Correo electrónico<input autoComplete="username" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@empresa.com"/></label><label>Contraseña<input autoComplete="current-password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)}/></label>
      {(mutation.isError || message) && <p className="error-message" role="alert">{message || 'No se pudo iniciar sesión. Revisa tus datos e inténtalo de nuevo.'}</p>}
      <button className="primary-button" disabled={mutation.isPending}>{mutation.isPending ? 'Verificando…' : 'Iniciar sesión'} <ArrowRight size={16}/></button>
    </form><div className="secure-note"><ShieldCheck size={15}/> Sesión protegida con credenciales cifradas</div>
    <p className="setup-hint">¿Primer acceso? <a href="/setup">Configurar cuenta administradora</a></p>
  </section><p className="disclaimer">Plataforma de gestión y simulación interna. No ejecuta operaciones en mercados financieros.</p></main>;
}

function Setup() {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [token, setToken] = useState(''); const [done, setDone] = useState(false); const [error, setError] = useState('');
  async function submit(event: FormEvent) { event.preventDefault(); setError(''); try { await bootstrapManager(email, password, token); setDone(true); } catch { setError('No se pudo completar la configuración. El token puede ser inválido o ya existe un administrador.'); } }
  return <main className="auth-screen"><section className="auth-card"><div className="brand-mark"><ShieldCheck size={20}/></div><p className="eyebrow">CONFIGURACIÓN INICIAL</p><h1>Crear administrador</h1>
    {done ? <><p className="subtle">La cuenta administradora quedó creada. El token de configuración ya no será válido al existir un usuario.</p><a className="primary-button link-button" href="/login">Continuar al acceso <ArrowRight size={16}/></a></> : <form onSubmit={submit} className="form-stack"><p className="subtle">Este paso solo funciona una vez y requiere el token configurado en el backend.</p><label>Token de configuración<input required minLength={24} value={token} onChange={(e) => setToken(e.target.value)}/></label><label>Correo de administrador<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}/></label><label>Contraseña (mínimo 12 caracteres)<input type="password" required minLength={12} value={password} onChange={(e) => setPassword(e.target.value)}/></label>{error && <p className="error-message">{error}</p>}<button className="primary-button">Crear cuenta administradora <ArrowRight size={16}/></button></form>}
    <p className="setup-hint"><a href="/login">Volver al inicio de sesión</a></p></section></main>;
}

function Dashboard({ user }: { user: SessionUser }) {
  const queryClient = useQueryClient(); const navigate = useNavigate();
  const signout = useMutation({ mutationFn: logout, onSuccess: () => { queryClient.clear(); navigate('/login'); } });
  const navigation = [{ label: 'Resumen', icon: ChartNoAxesCombined }, { label: 'Clientes', icon: Users }, { label: 'Operaciones', icon: BriefcaseBusiness }, { label: 'Cuentas', icon: Building2 }, { label: 'Comunicaciones', icon: CircleHelp }];
  return <div className="app-shell"><aside className="sidebar"><a className="brand" href="/"><span className="brand-mark"><Activity size={18}/></span><span>NEXUS<span className="brand-accent">CHART</span></span></a><div className="workspace"><span className="workspace-dot"/> Workspace interno <span className="chevron">⌄</span></div><p className="nav-label">ESPACIO DE TRABAJO</p><nav>{navigation.map(({ label, icon: Icon }, i) => <div key={label} className={`nav-item ${i === 0 ? 'active' : ''}`} aria-current={i === 0 ? 'page' : undefined}><Icon size={17}/>{label}{i > 0 && <span className="soon">Fase</span>}</div>)}</nav><div className="sidebar-footer"><div className="avatar">{user.email[0]?.toUpperCase()}</div><div className="user-label"><strong>{user.email}</strong><span>{user.role.replace('_', ' ')}</span></div><button className="icon-button" title="Cerrar sesión" onClick={() => signout.mutate()}><LogOut size={17}/></button></div></aside>
    <main className="main-area"><header className="topbar"><div><span className="breadcrumb">NEXUSCHART <span>/</span> Resumen</span></div><div className="top-actions"><span className="environment"><i/> Entorno de desarrollo</span></div></header><div className="page-content"><div className="welcome-row"><div><p className="eyebrow">CENTRO DE OPERACIONES</p><h1>Resumen</h1><p className="subtle">Bienvenido, {user.email}. La plataforma está lista para configurar los siguientes módulos.</p></div><span className="role-pill"><ShieldCheck size={15}/>{user.role.replace('_', ' ')}</span></div>
      <section className="notice-card"><div className="notice-icon"><ShieldCheck size={20}/></div><div><h2>Fundación segura activa</h2><p>Autenticación, sesiones revocables y control de acceso por rol están conectados al backend.</p></div><span className="status-chip">CONECTADO</span></section>
      <div className="section-heading"><div><h2>Espacios de trabajo</h2><p>Los módulos se habilitarán al completar sus fases de desarrollo.</p></div></div><section className="module-grid">{navigation.slice(1).map(({ label, icon: Icon }, i) => <article className="module-card" key={label}><div className="module-icon"><Icon size={19}/></div><span className="module-state">FASE {i + 2}</span><h3>{label}</h3><p>Disponible cuando se implemente esta fase del roadmap.</p></article>)}</section><p className="empty-note">No hay datos operativos todavía.</p>
    </div></main></div>;
}

export default function App() {
  const session = useQuery({ queryKey: ['session'], queryFn: async () => { try { return (await refresh()).user; } catch { return null; } }, staleTime: Infinity, retry: false });
  if (session.isLoading) return <div className="loading-screen"><span className="spinner"/>Cargando sesión segura…</div>;
  const user = session.data as SessionUser | null;
  return <Routes><Route path="/login" element={user ? <Navigate to="/" replace/> : <SignIn/>}/><Route path="/setup" element={user ? <Navigate to="/" replace/> : <Setup/>}/><Route path="/" element={user ? <Dashboard user={user}/> : <Navigate to="/login" replace/>}/><Route path="*" element={<Navigate to={user ? '/' : '/login'} replace/>}/></Routes>;
}
