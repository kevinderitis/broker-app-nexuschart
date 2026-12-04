import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, ArrowRight, Bell, BriefcaseBusiness, Building2, ChartNoAxesCombined, CircleHelp, Eye, LogOut, Megaphone, Plus, Search, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { bootstrapManager, clearAccessToken, login, logout, refresh } from './auth';
import type { SessionUser } from './auth';
import { api } from './auth';
import Modal from './Modal';
import { mutationErrorMessage } from './lib';
export { mutationErrorMessage };
import ImpersonationStarter from './ImpersonationStarter';
import ImpersonationPage from './ImpersonationPage';
import LeadsPage from './LeadsPage';
import PositionsPage from './PositionsPage';
import RiskPage from './RiskPage';
import DashboardPage from './DashboardPage';
import CommunicationsPage from './CommunicationsPage';
import NotificationsPage from './NotificationsPage';
import MarketPage from './MarketPage';
import MarketingPage from './MarketingPage';

function SignIn() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const mutation = useMutation({ mutationFn: () => login(email, password), onSuccess: (user) => { if (user.role === 'CUSTOMER') { clearAccessToken(); setMessage('Esta cuenta pertenece al portal de clientes.'); return; } queryClient.setQueryData(['session'], user); navigate('/'); } });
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
    {done ? <><p className="subtle">La cuenta administradora quedó creada. El token de configuración ya no será válido al existir un usuario.</p><a className="primary-button link-button" href="/login">Continuar al acceso <ArrowRight size={16}/></a></> : <form onSubmit={submit} className="form-stack"><p className="subtle">Este paso solo funciona una vez y requiere el token configurado en el backend.</p><label>Token de configuración<input required minLength={24} value={token} onChange={(e) => setToken(e.target.value)}/></label><label>Correo de administrador<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}/></label><label>Contraseña (mínimo 8 caracteres)<input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)}/></label>{error && <p className="error-message">{error}</p>}<button className="primary-button">Crear cuenta administradora <ArrowRight size={16}/></button></form>}
    <p className="setup-hint"><a href="/login">Volver al inicio de sesión</a></p></section></main>;
}

type AccountLevel = { id: string; name: string; description: string; priority: number; badgeColor: string; benefits: string[]; active: boolean; limits?: Record<string, unknown> | null };
type LedgerRecord = { id: string; accountId: string; accountNumber: string; type: string; direction: string; amount: string; balanceAfter: string; currency: string; reason: string; actorRole: string; correctionOf: string | null; createdAt: string; customer?: { id: string; email: string; firstName: string; lastName: string } | null };
type CustomerNote = { id: string; authorId: string; authorRole: string; body: string; createdAt: string };
type CustomerNotePage = { items: CustomerNote[]; page: number; pages: number; total: number };
type CustomerActivity = { id: string; action: string; actorRole: string; occurredAt: string; details: Record<string, unknown> };
type CustomerRecord = { id: string; email: string; firstName: string; lastName: string; phone?: string; status: string; crmStatus: 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'DISQUALIFIED'; leadSource?: string | null; team?: { id: string; name: string | null } | null; owner?: { id: string; firstName?: string; lastName?: string } | null; createdAt: string; account: null | { id: string; accountNumber: string; balance: string; status: string; currency: string; level: AccountLevel | null; individualLimits?: Record<string, unknown> | null } };
const statusLabel: Record<string, string> = { ACTIVE: 'Activa', SUSPENDED: 'Suspendida', CLOSED: 'Cerrada', PROVISIONING: 'Lead sin cuenta' };
const crmStatusLabel: Record<CustomerRecord['crmStatus'], string> = { NEW: 'Nuevo', CONTACTED: 'Contactado', QUALIFIED: 'Calificado', DISQUALIFIED: 'Descartado' };

function CustomerNotesCard({ customerId }: { customerId: string }) {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [showForm, setShowForm] = useState(false);
  const [body, setBody] = useState('');
  const notes = useQuery({ queryKey: ['customer-notes', customerId, page], queryFn: async () => (await api.get<CustomerNotePage>(`/customers/${customerId}/notes`, { params: { page, pageSize: 5 } })).data });
  const addNote = useMutation({
    mutationFn: async () => (await api.post<CustomerNote>(`/customers/${customerId}/notes`, { body })).data,
    onSuccess: async () => {
      setBody('');
      setShowForm(false);
      setPage(1);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['customer-notes', customerId] }),
        queryClient.invalidateQueries({ queryKey: ['customer-activity', customerId] }),
      ]);
    },
  });
  const pages = Math.max(1, notes.data?.pages ?? 1);

  return <section className="management-panel customer-notes-card">
    <div className="detail-header"><div><p className="eyebrow">NOTAS INTERNAS</p><h2>Notas</h2><p className="subtle">Solo visible para el equipo interno.</p></div><button className="primary-button compact" onClick={() => setShowForm(true)}><Plus size={16}/>Crear nota</button></div>
    {notes.isLoading ? <p className="subtle">Consultando notas guardadas…</p> : notes.isError ? <p className="error-message">No se pudieron consultar las notas.</p> : notes.data?.items.length ? (
      <ol className="customer-note-list notes-list-scroll">{notes.data.items.map((note) => <li key={note.id}><div className="activity-heading"><strong>{note.authorRole}</strong><small>{new Date(note.createdAt).toLocaleString('es')}</small></div><p>{note.body}</p></li>)}</ol>
    ) : <p className="empty-note">El servidor no tiene notas guardadas para este cliente.</p>}
    {notes.data && notes.data.total > 0 && <div className="customer-pagination notes-pagination"><span>Página {page} de {pages} · {notes.data.total} notas</span><div><button className="secondary-button" disabled={page <= 1 || notes.isFetching} onClick={() => setPage((current) => Math.max(1, current - 1))}>Anterior</button><button className="secondary-button" disabled={page >= pages || notes.isFetching} onClick={() => setPage((current) => current + 1)}>Siguiente</button></div></div>}
    {showForm && <Modal title="Nueva nota interna" onClose={() => setShowForm(false)}><form className="management-panel level-form modal-form" onSubmit={(event) => { event.preventDefault(); addNote.mutate(); }}><p className="subtle">La nota queda registrada en la actividad del cliente y no es visible en el portal.</p><label>Nota<textarea required minLength={1} maxLength={2000} rows={4} value={body} onChange={(event) => setBody(event.target.value)} placeholder="Seguimiento, contexto o acuerdos internos…"/></label>{addNote.isError && <p className="error-message">{mutationErrorMessage(addNote.error, 'No se pudo guardar la nota')}</p>}<div className="form-actions"><button type="button" className="secondary-button" onClick={() => setShowForm(false)}>Cancelar</button><button className="primary-button compact" disabled={addNote.isPending || !body.trim()}>{addNote.isPending ? 'Guardando…' : 'Guardar nota'}</button></div></form></Modal>}
  </section>;
}

function CustomerActivityCard({ customerId }: { customerId: string }) {
  const activity = useQuery({ queryKey: ['customer-activity', customerId], queryFn: async () => (await api.get<CustomerActivity[]>(`/customers/${customerId}/activity`)).data });
  const auditEvents = (activity.data ?? []).filter((event) => event.action !== 'crm.note.create').map((event) => ({ ...event, label: event.action.replaceAll('.', ' · ') }));
  return <section className="management-panel customer-activity-card">
    <div className="detail-header"><div><p className="eyebrow">ACTIVIDAD</p><h2>Actividad reciente</h2><p className="subtle">Últimos eventos registrados para este cliente.</p></div></div>
    {activity.isLoading ? <p className="subtle">Cargando actividad…</p> : activity.isError ? <p className="error-message">No se pudo cargar la actividad del cliente.</p> : auditEvents.length ? <ol className="activity-timeline">{auditEvents.map((event) => <li key={event.id}><span className="activity-dot"/><div><div className="activity-heading"><strong>{event.label}</strong><small>{event.actorRole} · {new Date(event.occurredAt).toLocaleString('es')}</small></div></div></li>)}</ol> : <p className="empty-note">Todavía no hay actividad registrada.</p>}
  </section>;
}

function CustomersPage({ role }: { role: SessionUser['role'] }) {
  const manager = role === 'MANAGER';
  const queryClient = useQueryClient();
  const [search, setSearch] = useState(''); const [statusFilter, setStatusFilter] = useState(''); const [page, setPage] = useState(1);
  const [showCreate, setShowCreate] = useState(false); const [operatorAssignment, setOperatorAssignment] = useState('');
  const [firstName, setFirstName] = useState(''); const [lastName, setLastName] = useState(''); const [email, setEmail] = useState(''); const [phone, setPhone] = useState(''); const [password, setPassword] = useState(''); const [levelId, setLevelId] = useState('');
  const navigate = useNavigate();
  const customers = useQuery({ queryKey: ['customers', search, statusFilter, page], queryFn: async () => (await api.get<{ items: CustomerRecord[]; total: number; pages: number; page: number }>('/customers', { params: { q: search || undefined, status: statusFilter || undefined, page, pageSize: 10 } })).data });
  const levels = useQuery({ queryKey: ['account-levels'], enabled: manager, queryFn: async () => (await api.get<AccountLevel[]>('/account-levels')).data });
  const teams = useQuery({ queryKey: ['teams'], enabled: manager, queryFn: async () => (await api.get<Array<{ id: string; name: string; active: boolean; members: Array<{ id: string; firstName: string; lastName: string }> }>>('/teams')).data });
  const create = useMutation({ mutationFn: async () => { const [teamId, ownerId] = operatorAssignment ? operatorAssignment.split(':') : []; return (await api.post('/customers', { firstName, lastName, email, phone: phone || undefined, temporaryPassword: password, levelId, teamId, ownerId })).data; }, onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['customers'] }); await queryClient.invalidateQueries({ queryKey: ['unassigned-customers'] }); setShowCreate(false); setFirstName(''); setLastName(''); setEmail(''); setPhone(''); setPassword(''); setLevelId(''); setOperatorAssignment(''); } });
  function changeSearch(value: string) { setSearch(value); setPage(1); }
  function changeStatus(value: string) { setStatusFilter(value); setPage(1); }
  const pages = Math.max(1, customers.data?.pages ?? 1);

  return <div className="data-page customer-list-page"><div className="data-heading"><div><p className="eyebrow">GESTIÓN DE CLIENTES</p><h1>Clientes</h1></div>{manager && <button className="primary-button compact" onClick={() => setShowCreate(true)}><Plus size={16}/>Crear cliente</button>}</div>
    {manager && showCreate && <Modal title="Nuevo cliente con cuenta" onClose={() => setShowCreate(false)}><form className="management-panel form-grid modal-form" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}><label>Nombre<input required maxLength={80} value={firstName} onChange={(e) => setFirstName(e.target.value)}/></label><label>Apellido<input required maxLength={80} value={lastName} onChange={(e) => setLastName(e.target.value)}/></label><label>Correo<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)}/></label><label>Teléfono (opcional)<input value={phone} onChange={(e) => setPhone(e.target.value)}/></label><label>Contraseña temporal<input required type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)}/></label><label>Nivel de cuenta<select required value={levelId} onChange={(e) => setLevelId(e.target.value)}><option value="">Selecciona un nivel</option>{levels.data?.filter((level) => level.active).map((level) => <option key={level.id} value={level.id}>{level.name}</option>)}</select></label><label>Operador asignado (opcional)<select value={operatorAssignment} onChange={(event) => setOperatorAssignment(event.target.value)}><option value="">Sin asignar por ahora</option>{(teams.data ?? []).filter((team) => team.active).flatMap((team) => team.members.map((member) => <option key={`${team.id}:${member.id}`} value={`${team.id}:${member.id}`}>{member.firstName} {member.lastName} · {team.name}</option>))}</select></label><p className="form-help">Si no seleccionas un operador, el cliente aparecerá en la lista de clientes pendientes de asignación.</p><p className="form-help">La contraseña temporal se entrega al cliente fuera de la plataforma. Se guarda únicamente su hash.</p>{create.isError && <p className="error-message">No se pudo crear el cliente. Comprueba el correo, el nivel y el operador seleccionados.</p>}<button className="primary-button compact" disabled={create.isPending || !levelId}>{create.isPending ? 'Creando…' : 'Crear cuenta de cliente'} <ArrowRight size={15}/></button></form></Modal>}
    <section className="customer-list-panel management-panel"><div className="customer-list-toolbar"><div className="customer-filters"><div className="search-field"><Search size={16}/><input aria-label="Buscar clientes" placeholder="Buscar por nombre o correo" value={search} onChange={(e) => changeSearch(e.target.value)}/></div><select aria-label="Filtrar por estado" value={statusFilter} onChange={(event) => changeStatus(event.target.value)}><option value="">Todos los estados</option><option value="ACTIVE">Activos</option><option value="SUSPENDED">Suspendidos</option><option value="CLOSED">Cerrados</option><option value="PROVISIONING">Lead sin cuenta</option></select></div><span>{customers.data?.total ?? 0} clientes</span></div>
      {customers.isLoading ? <p className="empty-note">Cargando clientes…</p> : customers.isError ? <p className="error-message">No se pudieron cargar los clientes. Verifica que el API y MongoDB estén disponibles.</p> : customers.data?.items.length ? <div className="customer-table-scroll"><table><thead><tr><th>Cliente</th><th>Etapa CRM</th><th>Responsable</th><th>Cuenta</th><th>Saldo</th><th>Nivel</th><th>Estado</th><th>Alta</th></tr></thead><tbody>{customers.data.items.map((customer) => <tr key={customer.id} role="link" aria-label={`Ver perfil de ${customer.firstName} ${customer.lastName}`} onClick={() => navigate(`/customers/${customer.id}`)} tabIndex={0} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') navigate(`/customers/${customer.id}`); }}><td><strong>{customer.firstName} {customer.lastName}</strong><small>{customer.email}</small></td><td>{crmStatusLabel[customer.crmStatus]}</td><td>{customer.owner ? `${customer.owner.firstName ?? ''} ${customer.owner.lastName ?? ''}` : 'Sin asignar'}</td><td>{customer.account?.accountNumber ?? '—'}</td><td>{customer.account ? `${customer.account.balance} ${customer.account.currency}` : '—'}</td><td>{customer.account?.level?.name ?? 'Sin nivel'}</td><td><span className={`state-pill ${customer.status.toLowerCase()}`}>{statusLabel[customer.status] ?? customer.status}</span></td><td>{new Date(customer.createdAt).toLocaleDateString('es')}</td></tr>)}</tbody></table></div> : <div className="empty-state"><Users size={22}/><strong>No hay clientes todavía</strong><span>Crea un cliente para empezar a gestionar sus cuentas.</span></div>}
      <div className="customer-pagination"><span>Página {Math.min(page, pages)} de {pages} · {customers.data?.total ?? 0} clientes</span><div><button className="secondary-button" disabled={page <= 1 || customers.isLoading} onClick={() => setPage((current) => Math.max(1, current - 1))}>Anterior</button><button className="secondary-button" disabled={page >= pages || customers.isLoading} onClick={() => setPage((current) => Math.min(pages, current + 1))}>Siguiente</button></div></div>
    </section>
  </div>;
}

function CustomerProfilePage({ customerId, role }: { customerId: string; role: SessionUser['role'] }) {
  const queryClient = useQueryClient(); const navigate = useNavigate();
  const manager = role === 'MANAGER'; const canAssign = manager || role === 'TEAM_LEADER'; const canMoveFunds = manager || role === 'OPERATOR';
  const [page, setPage] = useState(1); const [movementType, setMovementType] = useState<'deposits' | 'withdrawals' | null>(null); const [movementAmount, setMovementAmount] = useState(''); const [movementReason, setMovementReason] = useState('');
  const [limitPositions, setLimitPositions] = useState(''); const [limitLeverage, setLimitLeverage] = useState(''); const [marginWarning, setMarginWarning] = useState(''); const [marginCall, setMarginCall] = useState(''); const [criticalMargin, setCriticalMargin] = useState(''); const [marginThresholdsTouched, setMarginThresholdsTouched] = useState(false); const [stopLossAllowed, setStopLossAllowed] = useState(true);
  const [teamId, setTeamId] = useState(''); const [ownerId, setOwnerId] = useState('');
  const [creatingAccount, setCreatingAccount] = useState(false); const [createAccountLevelId, setCreateAccountLevelId] = useState(''); const [createAccountCurrency, setCreateAccountCurrency] = useState('USD'); const [createAccountTeamId, setCreateAccountTeamId] = useState(''); const [createAccountOwnerId, setCreateAccountOwnerId] = useState('');
  const [editingProfile, setEditingProfile] = useState(false); const [editingAssignment, setEditingAssignment] = useState(false);
  const [profileFirstName, setProfileFirstName] = useState(''); const [profileLastName, setProfileLastName] = useState(''); const [profileEmail, setProfileEmail] = useState(''); const [profilePhone, setProfilePhone] = useState(''); const [profileCrmStatus, setProfileCrmStatus] = useState<CustomerRecord['crmStatus']>('NEW'); const [profileStatus, setProfileStatus] = useState('ACTIVE');
  const [customerPassword, setCustomerPassword] = useState(''); const [customerPasswordConfirm, setCustomerPasswordConfirm] = useState(''); const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const customerQuery = useQuery({ queryKey: ['customer', customerId], queryFn: async () => (await api.get<CustomerRecord>(`/customers/${customerId}`)).data });
  const customer = customerQuery.data;
  const levels = useQuery({ queryKey: ['account-levels'], enabled: canAssign, queryFn: async () => (await api.get<AccountLevel[]>('/account-levels')).data });
  const teams = useQuery({ queryKey: ['teams'], enabled: canAssign, queryFn: async () => (await api.get<Array<{ id: string; name: string; active: boolean; members: Array<{ id: string; firstName: string; lastName: string }> }>>('/teams')).data });
  const movements = useQuery({ queryKey: ['ledger', customer?.account?.id, page], enabled: Boolean(customer?.account?.id), queryFn: async () => (await api.get<{ items: LedgerRecord[]; page: number; pages: number; total: number }>(`/accounts/${customer!.account!.id}/transactions`, { params: { page, pageSize: 10 } })).data });
  const activeTeamId = teams.data?.find((team) => team.id === teamId)?.id ?? '';
  const selectedTeam = teams.data?.find((team) => team.id === activeTeamId);
  const ownerName = customer?.owner ? `${customer.owner.firstName ?? ''} ${customer.owner.lastName ?? ''}`.trim() : '';
  const assign = useMutation({ mutationFn: async () => (await api.patch(`/leads/${customerId}`, { teamId: teamId || null, ownerId: ownerId || null })).data, onSuccess: async () => { setEditingAssignment(false); await Promise.all([queryClient.invalidateQueries({ queryKey: ['customer', customerId] }), queryClient.invalidateQueries({ queryKey: ['customers'] }), queryClient.invalidateQueries({ queryKey: ['leads'] })]); } });
  const saveProfile = useMutation({ mutationFn: async () => {
    const requests: Promise<unknown>[] = [];
    if (manager) requests.push(api.patch(`/customers/${customerId}/profile`, { firstName: profileFirstName.trim(), lastName: profileLastName.trim(), email: profileEmail.trim(), phone: profilePhone.trim() }));
    if (profileCrmStatus !== customer?.crmStatus) requests.push(api.patch(`/leads/${customerId}`, { status: profileCrmStatus }));
    if (manager && profileStatus !== customer?.status) requests.push(api.patch(`/customers/${customerId}/status`, { status: profileStatus }));
    if (requests.length) await Promise.all(requests);
  }, onSuccess: async () => { setEditingProfile(false); await Promise.all([queryClient.invalidateQueries({ queryKey: ['customer', customerId] }), queryClient.invalidateQueries({ queryKey: ['customers'] }), queryClient.invalidateQueries({ queryKey: ['leads'] })]); } });
  const changeCustomerPassword = useMutation({ mutationFn: async () => (await api.patch(`/customers/${customerId}/password`, { password: customerPassword, confirmPassword: customerPasswordConfirm })).data, onSuccess: () => { setCustomerPassword(''); setCustomerPasswordConfirm(''); setPasswordModalOpen(false); } });
  const createAccount = useMutation({ mutationFn: async () => (await api.post(`/customers/${customerId}/account`, {
    levelId: createAccountLevelId,
    currency: createAccountCurrency.trim().toUpperCase() || undefined,
    teamId: createAccountTeamId || undefined,
    ownerId: createAccountOwnerId || undefined,
  })).data, onSuccess: async () => {
    setCreatingAccount(false); setCreateAccountLevelId(''); setCreateAccountCurrency('USD'); setCreateAccountTeamId(''); setCreateAccountOwnerId('');
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['customer', customerId] }),
      queryClient.invalidateQueries({ queryKey: ['customers'] }),
      queryClient.invalidateQueries({ queryKey: ['leads'] }),
      queryClient.invalidateQueries({ queryKey: ['unassigned-customers'] }),
      queryClient.invalidateQueries({ queryKey: ['teams'] }),
    ]);
  } });
  const assignLevel = useMutation({ mutationFn: async (levelId: string) => (await api.patch(`/customers/${customerId}/level`, { levelId })).data, onSuccess: async () => { await Promise.all([queryClient.invalidateQueries({ queryKey: ['customer', customerId] }), queryClient.invalidateQueries({ queryKey: ['customers'] })]); } });
  const moveFunds = useMutation({ mutationFn: async () => {
    if (!account?.id || !movementType) throw new Error('No hay una cuenta operativa activa seleccionada.');
    const endpoint = movementType === 'deposits' ? 'deposits' : 'withdrawals';
    return (await api.post(`/accounts/${account.id}/${endpoint}`, { amount: movementAmount.trim(), reason: movementReason.trim() }, { headers: { 'Idempotency-Key': crypto.randomUUID() } })).data;
  }, onSuccess: async () => { setMovementType(null); setMovementAmount(''); setMovementReason(''); await Promise.all([queryClient.invalidateQueries({ queryKey: ['customer', customerId] }), queryClient.invalidateQueries({ queryKey: ['customers'] }), queryClient.invalidateQueries({ queryKey: ['ledger', customer?.account?.id] }), queryClient.invalidateQueries({ queryKey: ['ledger-global'] })]); } });
  const saveLimits = useMutation({ mutationFn: async () => {
    const limits: Record<string, number | boolean | undefined> = {
      maxOpenPositions: limitPositions ? Number(limitPositions) : undefined,
      maxLeverage: limitLeverage ? Number(limitLeverage) : undefined,
      stopLossAllowed,
    };
    if (marginThresholdsTouched) {
      limits.marginWarningPercent = marginWarning ? Number(marginWarning) : undefined;
      limits.marginCallPercent = marginCall ? Number(marginCall) : undefined;
      limits.criticalMarginPercent = criticalMargin ? Number(criticalMargin) : undefined;
    }
    return (await api.patch(`/customers/${customerId}/limits`, { limits })).data;
  }, onSuccess: async () => { setMarginThresholdsTouched(false); await Promise.all([queryClient.invalidateQueries({ queryKey: ['customer', customerId] }), queryClient.invalidateQueries({ queryKey: ['customers'] })]); } });
  const correctEntry = useMutation({ mutationFn: async (entry: LedgerRecord) => { const reason = window.prompt('Motivo de la corrección (mínimo 3 caracteres):'); if (!reason) return null; return (await api.post(`/accounts/${entry.accountId}/transactions/${entry.id}/correction`, { reason }, { headers: { 'Idempotency-Key': crypto.randomUUID() } })).data; }, onSuccess: async (result) => { if (result) await Promise.all([queryClient.invalidateQueries({ queryKey: ['customer', customerId] }), queryClient.invalidateQueries({ queryKey: ['ledger', customer?.account?.id] }), queryClient.invalidateQueries({ queryKey: ['ledger-global'] })]); } });
  useEffect(() => { if (!customer) return; setTeamId(customer.team?.id ?? ''); setOwnerId(customer.owner?.id ?? ''); setProfileFirstName(customer.firstName ?? ''); setProfileLastName(customer.lastName ?? ''); setProfileEmail(customer.email ?? ''); setProfilePhone(customer.phone ?? ''); setProfileCrmStatus(customer.crmStatus); setProfileStatus(customer.status); setLimitPositions(String(customer.account?.individualLimits?.maxOpenPositions ?? '')); setLimitLeverage(String(customer.account?.individualLimits?.maxLeverage ?? '')); setMarginWarning(String(customer.account?.individualLimits?.marginWarningPercent ?? '')); setMarginCall(String(customer.account?.individualLimits?.marginCallPercent ?? '')); setCriticalMargin(String(customer.account?.individualLimits?.criticalMarginPercent ?? '')); setMarginThresholdsTouched(false); setStopLossAllowed(customer.account?.individualLimits?.stopLossAllowed !== false); setCreatingAccount(false); }, [customerId, customer?.id]);

  function startProfileEdit() {
    if (!customer) return;
    setProfileFirstName(customer.firstName ?? ''); setProfileLastName(customer.lastName ?? ''); setProfileEmail(customer.email ?? ''); setProfilePhone(customer.phone ?? ''); setProfileCrmStatus(customer.crmStatus); setProfileStatus(customer.status);
    setEditingProfile(true);
  }
  function cancelProfileEdit() {
    if (customer) { setProfileFirstName(customer.firstName ?? ''); setProfileLastName(customer.lastName ?? ''); setProfileEmail(customer.email ?? ''); setProfilePhone(customer.phone ?? ''); setProfileCrmStatus(customer.crmStatus); setProfileStatus(customer.status); }
    setEditingProfile(false);
  }
  function cancelAssignmentEdit() {
    setTeamId(customer?.team?.id ?? ''); setOwnerId(customer?.owner?.id ?? '');
    setEditingAssignment(false);
  }

  if (customerQuery.isLoading) return <div className="data-page"><button className="text-button" onClick={() => navigate('/customers')}>← Clientes</button><p className="empty-note">Cargando perfil…</p></div>;
  if (customerQuery.isError || !customer) return <div className="data-page"><button className="text-button" onClick={() => navigate('/customers')}>← Volver a clientes</button><p className="error-message">No se pudo cargar el perfil del cliente o no tienes acceso.</p></div>;
  const account = customer.account;
  const inheritedWarning = Number(account?.level?.limits?.marginWarningPercent ?? 150);
  const inheritedCall = Number(account?.level?.limits?.marginCallPercent ?? 100);
  const inheritedCritical = Number(account?.level?.limits?.criticalMarginPercent ?? 50);
  const effectiveWarning = marginWarning === '' ? inheritedWarning : Number(marginWarning);
  const effectiveCall = marginCall === '' ? inheritedCall : Number(marginCall);
  const effectiveCritical = criticalMargin === '' ? inheritedCritical : Number(criticalMargin);
  const marginThresholdError = marginThresholdsTouched && !(effectiveWarning > effectiveCall && effectiveCall > effectiveCritical && effectiveCritical >= 0);
  return <div className="data-page customer-profile-page"><button className="back-link" onClick={() => navigate('/customers')}>← Volver a clientes</button>
    <div className="profile-columns">
      <div className="profile-column">
      <section className="management-panel profile-identity-card">
        <div className="detail-header"><div><p className="eyebrow">PERFIL DEL CLIENTE</p><h2>{customer.firstName} {customer.lastName}</h2><p className="subtle">Datos de contacto y estado del cliente.</p></div><div className="profile-header-actions">{!editingProfile && <button className="secondary-button" onClick={startProfileEdit}>Editar</button>}{manager && customer.status === 'ACTIVE' && !editingProfile && <ImpersonationStarter customerId={customerId} customerName={`${customer.firstName} ${customer.lastName}`}/>}</div></div>
        {editingProfile ? <form className="profile-edit-form" onSubmit={(event) => { event.preventDefault(); saveProfile.mutate(); }}>
          <div className="detail-grid">
            <label>Nombre<input required maxLength={80} disabled={!manager} value={profileFirstName} onChange={(event) => setProfileFirstName(event.target.value)}/></label>
            <label>Apellido<input required maxLength={80} disabled={!manager} value={profileLastName} onChange={(event) => setProfileLastName(event.target.value)}/></label>
            <label>Correo<input required type="email" maxLength={254} disabled={!manager} value={profileEmail} onChange={(event) => setProfileEmail(event.target.value)}/></label>
            <label>Teléfono (opcional)<input maxLength={40} disabled={!manager} value={profilePhone} onChange={(event) => setProfilePhone(event.target.value)}/></label>
            <label>Etapa CRM<select value={profileCrmStatus} onChange={(event) => setProfileCrmStatus(event.target.value as CustomerRecord['crmStatus'])}>{Object.entries(crmStatusLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            {manager && <label>Estado de cuenta<select value={profileStatus} onChange={(event) => setProfileStatus(event.target.value)}>{['ACTIVE', 'SUSPENDED', 'CLOSED'].map((status) => <option key={status} value={status}>{statusLabel[status]}</option>)}{profileStatus === 'PROVISIONING' && <option value="PROVISIONING" disabled>{statusLabel.PROVISIONING}</option>}</select></label>}
          </div>
          {!manager && <p className="form-help">Solo un manager puede editar los datos personales y el estado de cuenta.</p>}
          {saveProfile.isError && <p className="error-message">{mutationErrorMessage(saveProfile.error, 'No se pudo guardar el perfil')}</p>}
          <div className="form-actions"><button type="button" className="secondary-button" onClick={cancelProfileEdit}>Cancelar</button>{manager && <button type="button" className="secondary-button" onClick={() => { setCustomerPassword(''); setCustomerPasswordConfirm(''); setPasswordModalOpen(true); }}>Cambiar contraseña</button>}<button type="submit" className="primary-button compact" disabled={saveProfile.isPending}>{saveProfile.isPending ? 'Guardando…' : 'Guardar cambios'}</button></div>
        </form> : <dl className="profile-fields">
          <div><dt>Nombre</dt><dd>{customer.firstName} {customer.lastName}</dd></div>
          <div><dt>Correo</dt><dd>{customer.email}</dd></div>
          <div><dt>Teléfono</dt><dd>{customer.phone || '—'}</dd></div>
          <div><dt>Etapa CRM</dt><dd>{crmStatusLabel[customer.crmStatus]}</dd></div>
          <div><dt>Estado de cuenta</dt><dd><span className={`state-pill ${customer.status.toLowerCase()}`}>{statusLabel[customer.status] ?? customer.status}</span></dd></div>
        </dl>}
      </section>
      {manager && passwordModalOpen && <Modal title="Cambiar contraseña" onClose={() => { setPasswordModalOpen(false); setCustomerPassword(''); setCustomerPasswordConfirm(''); }}><form className="management-panel level-form modal-form" onSubmit={(event) => { event.preventDefault(); changeCustomerPassword.mutate(); }}>
        <label>Nueva contraseña<input type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={customerPassword} onChange={(event) => setCustomerPassword(event.target.value)}/></label>
        <label>Confirmar contraseña<input type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={customerPasswordConfirm} onChange={(event) => setCustomerPasswordConfirm(event.target.value)}/></label>
        {customerPassword !== customerPasswordConfirm && customerPasswordConfirm && <p className="error-message">Las contraseñas no coinciden.</p>}
        {changeCustomerPassword.isError && <p className="error-message">{mutationErrorMessage(changeCustomerPassword.error, 'No se pudo cambiar la contraseña')}</p>}
        <div className="form-actions"><button type="button" className="secondary-button" onClick={() => { setPasswordModalOpen(false); setCustomerPassword(''); setCustomerPasswordConfirm(''); }}>Cancelar</button><button type="submit" className="primary-button compact" disabled={changeCustomerPassword.isPending || !customerPassword || !customerPasswordConfirm || customerPassword !== customerPasswordConfirm}>{changeCustomerPassword.isPending ? 'Guardando…' : 'Cambiar contraseña'}</button></div>
      </form></Modal>}

      <section className="management-panel profile-account-card">
        <div><p className="eyebrow">SALDO DE CUENTA</p><h2 className="profile-balance">{account ? `${account.balance} ${account.currency}` : 'Sin cuenta operativa'}</h2><p className="subtle">{account ? account.accountNumber : 'Este cliente aún no tiene una cuenta creada.'}</p></div>
        {account && <dl className="profile-fields compact">
          <div><dt>Estado</dt><dd><span className={`state-pill ${account.status.toLowerCase()}`}>{statusLabel[account.status] ?? account.status}</span></dd></div>
          <div><dt>Nivel actual</dt><dd>{account.level?.name ?? 'Sin nivel'}</dd></div>
        </dl>}
        {!account && canAssign && <div className="profile-account-create">
          {!creatingAccount ? <button type="button" className="primary-button compact" onClick={() => setCreatingAccount(true)}>Crear cuenta operativa</button> : <form className="profile-edit-form" onSubmit={(event) => { event.preventDefault(); createAccount.mutate(); }}>
            <label>Nivel de cuenta<select required value={createAccountLevelId} onChange={(event) => setCreateAccountLevelId(event.target.value)}><option value="">Selecciona un nivel</option>{levels.data?.filter((level) => level.active).map((level) => <option key={level.id} value={level.id}>{level.name}</option>)}</select></label>
            <label>Moneda<input required maxLength={3} pattern="[A-Za-z]{3}" value={createAccountCurrency} onChange={(event) => setCreateAccountCurrency(event.target.value.toUpperCase())}/></label>
            <label>Equipo<select value={createAccountTeamId} onChange={(event) => { setCreateAccountTeamId(event.target.value); setCreateAccountOwnerId(''); }}><option value="">Sin equipo</option>{(teams.data ?? []).filter((team) => team.active).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
            <label>Operador<select value={createAccountOwnerId} onChange={(event) => setCreateAccountOwnerId(event.target.value)} disabled={!createAccountTeamId}><option value="">Sin operador</option>{(teams.data ?? []).find((team) => team.id === createAccountTeamId)?.members.map((member) => <option key={member.id} value={member.id}>{member.firstName} {member.lastName}</option>)}</select></label>
            <p className="form-help">Sin operador seleccionado, la cuenta se crea sin asignar. El saldo inicial es 0; hay que acreditar fondos para operar.</p>
            {levels.isError && <p className="error-message">No se pudieron cargar los niveles de cuenta.</p>}
            {!levels.isLoading && !levels.data?.some((level) => level.active) && <p className="error-message">No hay niveles de cuenta activos.</p>}
            {createAccount.isError && <p className="error-message">{mutationErrorMessage(createAccount.error, 'No se pudo crear la cuenta operativa')}</p>}
            <div className="form-actions"><button type="button" className="secondary-button" onClick={() => setCreatingAccount(false)}>Cancelar</button><button type="submit" className="primary-button compact" disabled={createAccount.isPending || !createAccountLevelId || Boolean(createAccountTeamId) !== Boolean(createAccountOwnerId)}>{createAccount.isPending ? 'Creando…' : 'Crear cuenta operativa'}</button></div>
          </form>}
        </div>}
        {manager && <label className="profile-level">Nivel de cuenta<select value={account?.level?.id ?? ''} onChange={(event) => assignLevel.mutate(event.target.value)} disabled={!account || assignLevel.isPending}><option value="">Sin nivel</option>{levels.data?.filter((level) => level.active).map((level) => <option key={level.id} value={level.id}>{level.name}</option>)}</select></label>}
        {canMoveFunds && account && <div className="account-actions"><button className="primary-button compact" disabled={account.status !== 'ACTIVE'} onClick={() => setMovementType('deposits')}>Acreditar saldo</button><button className="secondary-button" disabled={account.status !== 'ACTIVE'} onClick={() => setMovementType('withdrawals')}>Debitar saldo</button></div>}
      </section>

      {canAssign && <section className="management-panel profile-assignment-card">
        <div className="detail-header"><div><p className="eyebrow">ASIGNACIÓN COMERCIAL</p><h2>Equipo y operador</h2></div>{!editingAssignment && <button className="secondary-button" onClick={() => setEditingAssignment(true)}>Editar</button>}</div>
        {editingAssignment ? <div className="profile-edit-form">
          <div className="detail-grid"><label>Equipo<select value={teamId} disabled={!manager} onChange={(event) => { setTeamId(event.target.value); setOwnerId(''); }}>{manager && <option value="">Sin equipo</option>}{(teams.data ?? []).filter((team) => team.active).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label><label>Operador<select value={ownerId} onChange={(event) => setOwnerId(event.target.value)} disabled={!selectedTeam}><option value="">Sin operador</option>{selectedTeam?.members.map((member) => <option key={member.id} value={member.id}>{member.firstName} {member.lastName}</option>)}</select></label></div>
          {assign.isError && <p className="error-message">No se pudo guardar la asignación. Verifica que el operador pertenezca al equipo.</p>}
          <div className="form-actions"><button type="button" className="secondary-button" onClick={cancelAssignmentEdit}>Cancelar</button><button type="button" className="primary-button compact" disabled={assign.isPending || Boolean(teamId) !== Boolean(ownerId) || (teamId === (customer.team?.id ?? '') && ownerId === (customer.owner?.id ?? ''))} onClick={() => assign.mutate()}>{assign.isPending ? 'Guardando…' : 'Guardar asignación'}</button></div>
        </div> : <dl className="profile-fields compact">
          <div><dt>Equipo</dt><dd>{customer.team?.name ?? 'Sin equipo'}</dd></div>
          <div><dt>Operador</dt><dd>{ownerName || 'Sin operador'}</dd></div>
        </dl>}
      </section>}
      </div>
      <div className="profile-column">
    {movementType && <Modal title={movementType === 'deposits' ? 'Acreditar saldo' : 'Debitar saldo'} onClose={() => setMovementType(null)}><form className="management-panel level-form modal-form" onSubmit={(event) => { event.preventDefault(); moveFunds.mutate(); }}><p className="subtle">Cuenta {account?.accountNumber} · Saldo actual {account?.balance} {account?.currency}</p><label>Monto ({account?.currency})<input inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,8})?" required value={movementAmount} onChange={(event) => setMovementAmount(event.target.value)}/></label><label>Motivo<input required minLength={3} maxLength={500} value={movementReason} onChange={(event) => setMovementReason(event.target.value)}/></label>{moveFunds.isError && <p className="error-message">{mutationErrorMessage(moveFunds.error, 'No se pudo registrar el movimiento')}</p>}<button className="primary-button compact" disabled={moveFunds.isPending}>{moveFunds.isPending ? 'Registrando…' : movementType === 'deposits' ? 'Confirmar acreditación' : 'Confirmar débito'}</button></form></Modal>}

    <section className="management-panel profile-movements"><div className="detail-header"><div><p className="eyebrow">LEDGER DE LA CUENTA</p><h2>Movimientos</h2><p className="subtle">{movements.data?.total ?? 0} movimientos · 10 por página</p></div></div>{!account ? <p className="empty-note">Todavía no hay una cuenta asociada a este cliente.</p> : movements.isLoading ? <p className="subtle">Cargando movimientos…</p> : movements.isError ? <p className="error-message">No se pudieron cargar los movimientos.</p> : movements.data?.items.length ? <div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Tipo</th><th>Monto</th><th>Saldo posterior</th><th>Motivo</th></tr></thead><tbody>{movements.data.items.map((entry) => <tr key={entry.id}><td>{new Date(entry.createdAt).toLocaleString('es')}</td><td>{entry.type === 'CORRECTION' ? 'Corrección' : entry.direction === 'CREDIT' ? 'Acreditación' : 'Débito'}</td><td>{entry.direction === 'DEBIT' ? '−' : '+'}{entry.amount} {entry.currency}</td><td>{entry.balanceAfter} {entry.currency}</td><td>{entry.reason}{manager && entry.type !== 'CORRECTION' && <button type="button" className="text-button" disabled={correctEntry.isPending} onClick={() => correctEntry.mutate(entry)}>Corregir</button>}</td></tr>)}</tbody></table></div> : <p className="empty-note">Todavía no hay movimientos financieros.</p>}{account && <div className="customer-pagination"><span>Página {movements.data?.page ?? page} de {movements.data?.pages ?? 1}</span><div><button className="secondary-button" disabled={page <= 1 || movements.isLoading} onClick={() => setPage((current) => Math.max(1, current - 1))}>Anterior</button><button className="secondary-button" disabled={page >= (movements.data?.pages ?? 1) || movements.isLoading} onClick={() => setPage((current) => current + 1)}>Siguiente</button></div></div>}</section>

      {manager && account && <section className="management-panel profile-limits"><div><p className="eyebrow">GESTIÓN DE RIESGO</p><h2>Límites individuales</h2><p className="subtle">Los campos vacíos heredan el límite del nivel de cuenta.</p></div><div className="detail-grid"><label>Máximo de posiciones<input type="number" min="1" max="500" placeholder="Heredar del nivel" value={limitPositions} onChange={(event) => setLimitPositions(event.target.value)}/></label><label>Apalancamiento máximo<input type="number" min="1" max="1000" placeholder="Heredar del nivel" value={limitLeverage} onChange={(event) => setLimitLeverage(event.target.value)}/></label><label>Margin Warning (%)<input type="number" min="0" step="0.01" placeholder="Heredar del nivel" value={marginWarning} onChange={(event) => { setMarginWarning(event.target.value); setMarginThresholdsTouched(true); }}/></label><label>Margin Call (%)<input type="number" min="0" step="0.01" placeholder="Heredar del nivel" value={marginCall} onChange={(event) => { setMarginCall(event.target.value); setMarginThresholdsTouched(true); }}/></label><label>Critical Margin (%)<input type="number" min="0" step="0.01" placeholder="Heredar del nivel" value={criticalMargin} onChange={(event) => { setCriticalMargin(event.target.value); setMarginThresholdsTouched(true); }}/></label><label className="checkbox-label"><input type="checkbox" checked={stopLossAllowed} onChange={(event) => setStopLossAllowed(event.target.checked)}/> Permitir Stop Loss</label></div>{marginThresholdError && <p className="error-message">Configura los umbrales en orden: Warning mayor que Call y Call mayor que Critical. Actualmente: {effectiveWarning} &gt; {effectiveCall} &gt; {effectiveCritical}.</p>}<button className="primary-button compact" onClick={() => saveLimits.mutate()} disabled={saveLimits.isPending || marginThresholdError}>{saveLimits.isPending ? 'Guardando…' : 'Guardar límites'}</button>{saveLimits.isError && <p className="error-message">{mutationErrorMessage(saveLimits.error, 'No se pudieron guardar los límites individuales')}</p>}</section>}
      <CustomerNotesCard customerId={customerId}/>
      <CustomerActivityCard customerId={customerId}/>
      </div>
    </div>
  </div>;
}
function AccountLevelsPage() {
  const queryClient = useQueryClient(); const [editing, setEditing] = useState<AccountLevel | null>(null); const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState(''); const [description, setDescription] = useState(''); const [priority, setPriority] = useState('0'); const [badgeColor, setBadgeColor] = useState('#64748b'); const [benefits, setBenefits] = useState(''); const [maxOpenPositions, setMaxOpenPositions] = useState(''); const [maxLeverage, setMaxLeverage] = useState(''); const [maxDailyLoss, setMaxDailyLoss] = useState(''); const [marginWarning, setMarginWarning] = useState('150'); const [marginCall, setMarginCall] = useState('100'); const [criticalMargin, setCriticalMargin] = useState('50'); const [stopLossAllowed, setStopLossAllowed] = useState(true);
  const levels = useQuery({ queryKey: ['account-levels'], queryFn: async () => (await api.get<AccountLevel[]>('/account-levels')).data });
  const levelThresholdsTouched = marginWarning !== '' || marginCall !== '' || criticalMargin !== '';
  const effectiveLevelWarning = marginWarning === '' ? 150 : Number(marginWarning);
  const effectiveLevelCall = marginCall === '' ? 100 : Number(marginCall);
  const effectiveLevelCritical = criticalMargin === '' ? 50 : Number(criticalMargin);
  const levelThresholdError = levelThresholdsTouched && !(effectiveLevelWarning > effectiveLevelCall && effectiveLevelCall > effectiveLevelCritical && effectiveLevelCritical >= 0);
  function reset() { setShowForm(false); setEditing(null); setName(''); setDescription(''); setPriority('0'); setBadgeColor('#64748b'); setBenefits(''); setMaxOpenPositions(''); setMaxLeverage(''); setMaxDailyLoss(''); setMarginWarning('150'); setMarginCall('100'); setCriticalMargin('50'); setStopLossAllowed(true); }
  function choose(level: AccountLevel) { setShowForm(true); setEditing(level); setName(level.name); setDescription(level.description ?? ''); setPriority(String(level.priority)); setBadgeColor(level.badgeColor); setBenefits(level.benefits.join('\n')); setMaxOpenPositions(String(level.limits?.maxOpenPositions ?? '')); setMaxLeverage(String(level.limits?.maxLeverage ?? '')); setMaxDailyLoss(String(level.limits?.maxDailyLoss ?? '')); setMarginWarning(String(level.limits?.marginWarningPercent ?? 150)); setMarginCall(String(level.limits?.marginCallPercent ?? 100)); setCriticalMargin(String(level.limits?.criticalMarginPercent ?? 50)); setStopLossAllowed(level.limits?.stopLossAllowed !== false); }
  const save = useMutation({ mutationFn: async () => { const body = { name, description, priority: Number(priority), badgeColor, benefits: benefits.split('\n').map((benefit) => benefit.trim()).filter(Boolean), active: editing?.active ?? true, limits: { maxOpenPositions: maxOpenPositions ? Number(maxOpenPositions) : undefined, maxLeverage: maxLeverage ? Number(maxLeverage) : undefined, maxDailyLoss: maxDailyLoss || undefined, marginWarningPercent: marginWarning ? Number(marginWarning) : undefined, marginCallPercent: marginCall ? Number(marginCall) : undefined, criticalMarginPercent: criticalMargin ? Number(criticalMargin) : undefined, stopLossAllowed } }; return editing ? (await api.patch(`/account-levels/${editing.id}`, body)).data : (await api.post('/account-levels', body)).data; }, onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['account-levels'] }); reset(); } });
  const remove = useMutation({ mutationFn: async (id: string) => (await api.delete(`/account-levels/${id}`)).data, onSuccess: () => queryClient.invalidateQueries({ queryKey: ['account-levels'] }) });
  return <div className="data-page levels-page"><div className="data-heading"><div><p className="eyebrow">CONFIGURACIÓN DE CUENTAS</p><h1>Niveles de cuenta</h1></div></div><div className="levels-layout"><div className="levels-toolbar"><button className="primary-button compact" onClick={() => { reset(); setShowForm(true); }}><Plus size={16}/>Nuevo nivel</button></div>{showForm && <Modal title={editing ? `Editar nivel: ${editing.name}` : "Nuevo nivel"} onClose={reset}><form className="management-panel level-form modal-form" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}><h2 className="panel-title">{editing ? 'Editar nivel' : 'Nuevo nivel'}</h2><label>Nombre<input required minLength={2} maxLength={60} value={name} onChange={(e) => setName(e.target.value)}/></label><label>Descripción<textarea maxLength={500} rows={2} value={description} onChange={(e) => setDescription(e.target.value)}/></label><div className="detail-grid"><label>Prioridad<input type="number" min="0" max="10000" value={priority} onChange={(e) => setPriority(e.target.value)}/></label><label>Color de insignia<input type="color" value={badgeColor} onChange={(e) => setBadgeColor(e.target.value)}/></label></div><label>Beneficios (uno por línea)<textarea rows={3} value={benefits} onChange={(e) => setBenefits(e.target.value)}/></label><h3>Límites predeterminados</h3><div className="detail-grid"><label>Posiciones máximas<input type="number" min="1" max="500" value={maxOpenPositions} onChange={(e) => setMaxOpenPositions(e.target.value)}/></label><label>Apalancamiento máximo<input type="number" min="1" max="1000" value={maxLeverage} onChange={(e) => setMaxLeverage(e.target.value)}/></label><label>Margin Warning (%)<input type="number" min="0" step="0.01" value={marginWarning} onChange={(e) => setMarginWarning(e.target.value)}/></label><label>Margin Call (%)<input type="number" min="0" step="0.01" value={marginCall} onChange={(e) => setMarginCall(e.target.value)}/></label><label>Critical Margin (%)<input type="number" min="0" step="0.01" value={criticalMargin} onChange={(e) => setCriticalMargin(e.target.value)}/></label></div><label>Pérdida diaria máxima (monto)<input inputMode="decimal" pattern="[0-9]+(\\.[0-9]{1,8})?" value={maxDailyLoss} onChange={(e) => setMaxDailyLoss(e.target.value)}/></label><label className="checkbox-label"><input type="checkbox" checked={stopLossAllowed} onChange={(e) => setStopLossAllowed(e.target.checked)}/> Permitir Stop Loss</label>{levelThresholdError && <p className="error-message">Configura los umbrales en orden: Warning mayor que Call y Call mayor que Critical. Actualmente: {effectiveLevelWarning} &gt; {effectiveLevelCall} &gt; {effectiveLevelCritical}.</p>}{save.isError && <p className="error-message">No se pudo guardar. Verifica el nombre único y los límites.</p>}<div className="form-actions"><button className="primary-button compact" disabled={save.isPending || levelThresholdError}>{save.isPending ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear nivel'}</button>{editing && <button type="button" className="secondary-button" onClick={reset}>Cancelar</button>}</div></form></Modal>}<section className="levels-list"><h2 className="panel-title">Niveles configurados</h2>{levels.isLoading ? <p className="subtle">Cargando niveles…</p> : levels.data?.length ? levels.data.map((level) => <article className="management-panel level-card" key={level.id}><div className="level-card-heading"><span className="level-dot" style={{ background: level.badgeColor }}/><div><strong>{level.name}</strong><small>Prioridad {level.priority} · {level.active ? 'Activo' : 'Inactivo'}</small></div><button className="text-button" onClick={() => choose(level)}>Editar</button><button className="text-button danger" onClick={() => remove.mutate(level.id)} disabled={remove.isPending}>Eliminar</button></div>{level.description && <p>{level.description}</p>}<div className="benefit-list">{level.benefits.map((benefit) => <span key={benefit}>{benefit}</span>)}</div>{level.limits && <small>Límites configurados: {Object.entries(level.limits).filter(([, value]) => value !== undefined && value !== null).length}</small>}</article>) : <div className="management-panel empty-state"><strong>No hay niveles configurados</strong><span>Crea un nivel antes de dar de alta a un cliente.</span></div>}{remove.isError && <p className="error-message">No se puede eliminar un nivel asociado a cuentas activas.</p>}</section></div></div>;
}

type CrmNotification = { id: string; type: string; title: string; body: string; action: string; actionUrl: string; status: string; createdAt: string };

function Dashboard({ user }: { user: SessionUser }) {
  const queryClient = useQueryClient(); const navigate = useNavigate();
  const location = useLocation();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => window.matchMedia('(min-width: 761px) and (max-width: 1376px)').matches);
  useEffect(() => {
    const checkWidth = () => {
      if (window.matchMedia('(min-width: 761px) and (max-width: 1376px)').matches) {
        setSidebarCollapsed(true);
      }
    };
    checkWidth();
  }, []);
  const signout = useMutation({ mutationFn: logout, onSettled: () => { queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'session' }); queryClient.setQueryData(['session'], null); navigate('/login', { replace: true }); } });
  const manager = user.role === 'MANAGER';
  const notifications = useQuery({ queryKey: ['notifications-received'], queryFn: async () => (await api.get<CrmNotification[]>('/notifications')).data, refetchInterval: 30_000 });
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const notificationsPanelRef = useRef<HTMLDivElement | null>(null);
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
  const markNotificationRead = (id: string) => {
    queryClient.setQueryData<CrmNotification[]>(['notifications-received'], (current) => (current ?? []).map((n) => n.id === id ? { ...n, status: 'READ' } : n));
    void api.post(`/notifications/${id}/read`).catch(() => undefined);
  };
  const dismissNotification = (id: string) => {
    queryClient.setQueryData<CrmNotification[]>(['notifications-received'], (current) => (current ?? []).filter((n) => n.id !== id));
    void api.post(`/notifications/${id}/dismiss`).catch(() => undefined);
  };
  const openNotification = (notification: CrmNotification) => {
    if (notification.status === 'UNREAD') markNotificationRead(notification.id);
    if (notification.actionUrl) window.open(notification.actionUrl, '_blank', 'noopener,noreferrer');
    setNotificationsOpen(false);
  };
  const unreadNotifications = (notifications.data ?? []).filter((n) => n.status === 'UNREAD').length;
  const navigation = [
    { label: 'Dashboard', icon: ChartNoAxesCombined, path: '/', enabled: true },
    { label: 'Clientes', icon: Users, path: '/customers', enabled: manager || user.role === 'TEAM_LEADER' || user.role === 'OPERATOR' },
    { label: 'Equipos', icon: Users, path: '/teams', enabled: manager || user.role === 'TEAM_LEADER' },
    { label: 'Operaciones', icon: BriefcaseBusiness, path: '/operations', enabled: manager || user.role === 'TEAM_LEADER' || user.role === 'OPERATOR' },
    { label: 'Risk Management', icon: ShieldCheck, path: '/risk', enabled: manager || user.role === 'TEAM_LEADER' || user.role === 'OPERATOR' },
    { label: 'Mercado', icon: ChartNoAxesCombined, path: '/market', enabled: true },
    { label: 'Niveles de cuenta', icon: Building2, path: '/account-levels', enabled: manager },
    { label: 'Marketing', icon: Sparkles, path: '/marketing', enabled: manager },
    { label: 'Chat', icon: CircleHelp, path: '/communications', enabled: true },
    { label: 'Campañas', icon: Megaphone, path: '/notifications/send', enabled: true },
    { label: 'Accesos', icon: Eye, path: '/access', enabled: manager },
  ];
  const customerProfileId = location.pathname.match(/^\/customers\/([^/]+)$/)?.[1];
  let pageContent;
  if (customerProfileId && (manager || user.role === 'TEAM_LEADER' || user.role === 'OPERATOR')) pageContent = <CustomerProfilePage customerId={customerProfileId} role={user.role}/>;
  else if (location.pathname === '/customers' && (manager || user.role === 'TEAM_LEADER' || user.role === 'OPERATOR')) pageContent = <CustomersPage role={user.role}/>;
  else if (location.pathname === '/teams' && (manager || user.role === 'TEAM_LEADER')) pageContent = <LeadsPage role={user.role} section="teams"/>;
  else if (location.pathname === '/operations' && (manager || user.role === 'TEAM_LEADER' || user.role === 'OPERATOR')) pageContent = <PositionsPage role={user.role}/>;
  else if (location.pathname === '/risk' && (manager || user.role === 'TEAM_LEADER' || user.role === 'OPERATOR')) pageContent = <RiskPage/>;
  else if (location.pathname === '/market') pageContent = <MarketPage/>;
  else if (location.pathname === '/communications') pageContent = <CommunicationsPage/>;
  else if (location.pathname === '/notifications') pageContent = <DashboardPage/>;
  else if (location.pathname === '/notifications/send') pageContent = <NotificationsPage mode="send"/>;
  else if (location.pathname === '/account-levels' && manager) pageContent = <AccountLevelsPage/>;
  else if (location.pathname === '/marketing' && manager) pageContent = <MarketingPage/>;
  else if (location.pathname === '/access' && manager) pageContent = <ImpersonationPage/>;
  else pageContent = <DashboardPage/>;
  const visibleNavigation = navigation.filter(({ path, enabled }) => Boolean(path && enabled) && path !== '/notifications');
  return <div className="app-shell"><aside className={`sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}><div className="brand-row"><a className="brand" href="/"><span className="brand-mark"><Activity size={18}/></span><span>NEXUS<span className="brand-accent">CHART</span></span></a>{!sidebarCollapsed && <button type="button" className="crm-sidebar-toggle-inline" onClick={() => setSidebarCollapsed((v) => !v)} aria-label={sidebarCollapsed ? 'Expandir sidebar' : 'Colapsar sidebar'} aria-expanded={!sidebarCollapsed}>‹</button>}</div>{!sidebarCollapsed && <p className="nav-label">ESPACIO DE TRABAJO</p>}{sidebarCollapsed && <button type="button" className="crm-sidebar-toggle-solapa" onClick={() => setSidebarCollapsed((v) => !v)} aria-label={sidebarCollapsed ? 'Expandir sidebar' : 'Colapsar sidebar'} aria-expanded={!sidebarCollapsed}>›</button>}<nav>{visibleNavigation.map(({ label, icon: Icon, path }) => { const active = location.pathname === path || (path === '/customers' && Boolean(customerProfileId)); return <Link key={label} to={path!} className={`nav-item ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined} title={sidebarCollapsed ? label : undefined} data-tooltip={sidebarCollapsed ? label : undefined}><Icon size={17}/>{!sidebarCollapsed && label}</Link>; })}
      <button type="button" data-notifications-toggle className={`nav-item notification-toggle ${notificationsOpen ? 'active' : ''}`} onClick={() => { setNotificationsOpen((v) => !v); if (!notificationsOpen) void notifications.refetch(); }} aria-label="Notificaciones" title={sidebarCollapsed ? 'Notificaciones' : undefined} data-tooltip={sidebarCollapsed ? 'Notificaciones' : undefined} aria-expanded={notificationsOpen}>
        <Bell size={17} aria-hidden="true"/>{!sidebarCollapsed && 'Notificaciones'}{unreadNotifications > 0 && <span className="nav-badge">{unreadNotifications}</span>}
      </button>
    </nav><div className="sidebar-footer"><div className="avatar">{user.email[0]?.toUpperCase()}</div><div className="user-label"><strong>{user.email}</strong><span>{user.role.replace('_', ' ')}</span></div><button className="icon-button" title="Cerrar sesión" onClick={() => signout.mutate()}><LogOut size={17}/></button></div></aside>
    <main className={`main-area ${location.pathname === '/communications' ? 'chat-mode' : ''}`}><div className="page-content">{pageContent}</div></main>
    {notificationsOpen && (
      <div className="crm-notif-panel" ref={notificationsPanelRef}>
        <div className="crm-notif-header"><strong>Notificaciones</strong><button type="button" onClick={() => setNotificationsOpen(false)}>×</button></div>
        <div className="crm-notif-list">
          {(notifications.data ?? []).map((n) => (
            <div key={n.id} className={`crm-notif-item ${n.status === 'UNREAD' ? 'unread' : ''}`} onClick={() => openNotification(n)} style={{ cursor: (n.actionUrl ? 'pointer' : 'default') }}>
              <div className="crm-notif-top">
                <strong>{n.title}</strong>
                <button type="button" className="crm-notif-close" onClick={(e) => { e.stopPropagation(); dismissNotification(n.id); }} aria-label="Eliminar">×</button>
              </div>
              <p>{n.body}</p>
              <small>{new Date(n.createdAt).toLocaleString('es')}</small>
            </div>
          ))}
          {!(notifications.data ?? []).length && <p className="empty-note">Sin notificaciones.</p>}
        </div>
      </div>
    )}
  </div>;
}

const CRM_MOBILE_QUERY = '(max-width: 767px)';

export default function App() {
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(CRM_MOBILE_QUERY).matches);
  useEffect(() => {
    const media = window.matchMedia(CRM_MOBILE_QUERY);
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const session = useQuery({ queryKey: ['session'], queryFn: async () => { try { const user = (await refresh()).user; if (user.role === 'CUSTOMER') { clearAccessToken(); return null; } return user; } catch { return null; } }, staleTime: Infinity, retry: false });
  if (isMobile) return <main className="crm-mobile-not-supported"><section><p className="eyebrow">CRM</p><h1>Abre el CRM desde una PC o tablet</h1><p>Este panel no está disponible en dispositivos móviles. Por favor, ingresa desde una computadora o tablet.</p></section></main>;
  if (session.isLoading) return <div className="loading-screen"><span className="spinner"/>Cargando sesión segura…</div>;
  const user = session.data as SessionUser | null;
  return <Routes><Route path="/login" element={user ? <Navigate to="/" replace/> : <SignIn/>}/><Route path="/setup" element={user ? <Navigate to="/" replace/> : <Setup/>}/><Route path="/*" element={user ? <Dashboard user={user}/> : <Navigate to="/login" replace/>}/><Route path="*" element={<Navigate to={user ? '/' : '/login'} replace/>}/></Routes>;
}
