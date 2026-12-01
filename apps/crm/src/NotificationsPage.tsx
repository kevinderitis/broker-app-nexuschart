import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from './auth';
import Modal from './Modal';

const LOCATIONS = [
  { key: '', label: 'Sin acción' },
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'customers', label: 'Clientes' },
  { key: 'positions', label: 'Operaciones' },
  { key: 'risk', label: 'Risk Management' },
  { key: 'market', label: 'Mercado' },
  { key: 'chat', label: 'Chat' },
  { key: 'notifications', label: 'Notificaciones' },
  { key: 'levels', label: 'Niveles de cuenta' },
];

type ReceivedNotification = { id: string; type: string; title: string; body: string; action: string; actionUrl: string; status: string; createdAt: string };
const typeLabel: Record<string, string> = { INFO: 'Info', PROMOTION: 'Promoción', SYSTEM: 'Sistema' };

export default function NotificationsPage({ mode }: { mode: 'inbox' | 'send' }) {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [type, setType] = useState('INFO');
  const [segment, setSegment] = useState('CUSTOMERS');
  const [action, setAction] = useState('');
  const [actionUrl, setActionUrl] = useState('');
  const campaigns = useQuery({ queryKey: ['notification-campaigns'], queryFn: async () => (await api.get('/notifications/campaigns')).data });
  const received = useQuery({ queryKey: ['notifications-received'], queryFn: async () => (await api.get<ReceivedNotification[]>('/notifications')).data, refetchInterval: 20_000 });
  const unread = (received.data ?? []).filter((n) => n.status === 'UNREAD').length;

  const broadcast = useMutation({
    mutationFn: async () => (await api.post('/notifications/broadcast', { title, body, type, segment, action: action || undefined, actionUrl: actionUrl || undefined })).data,
    onSuccess: async () => {
      setShowForm(false);
      setTitle('');
      setBody('');
      setAction('');
      setActionUrl('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['notification-campaigns'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications-received'] }),
      ]);
    },
  });

  const markRead = useMutation({
    mutationFn: async (id: string) => (await api.post(`/notifications/${id}/read`)).data,
    onSuccess: (_data, id) => {
      queryClient.setQueryData<ReceivedNotification[]>(['notifications-received'], (current) => (current ?? []).map((n) => n.id === id ? { ...n, status: 'READ' } : n));
    },
  });

  const dismiss = useMutation({
    mutationFn: async (id: string) => (await api.post(`/notifications/${id}/dismiss`)).data,
    onSuccess: (_data, id) => {
      queryClient.setQueryData<ReceivedNotification[]>(['notifications-received'], (current) => (current ?? []).filter((n) => n.id !== id));
    },
  });

  function openNotification(notification: ReceivedNotification) {
    if (notification.status === 'UNREAD') markRead.mutate(notification.id);
    if (notification.actionUrl) window.open(notification.actionUrl, '_blank', 'noopener,noreferrer');
  }

  if (mode === 'inbox') {
    return (
      <div className="data-page notifications-page">
        <div className="data-heading"><div><p className="eyebrow">BANDEJA</p><h1>Notificaciones recibidas</h1><p className="subtle">Mensajes del sistema y comunicaciones internas dirigidas a tu usuario.</p></div>{unread > 0 && <span className="notification-unread-pill">{unread} sin leer</span>}</div>
        <section className="management-panel notification-inbox">
          {received.isLoading ? <p className="empty-note">Cargando notificaciones…</p> : received.isError ? <p className="error-message">No se pudieron cargar las notificaciones.</p> : (received.data ?? []).length ? (
            <div className="notification-list">
              {(received.data ?? []).map((notification) => (
                <article key={notification.id} className={`notification-card ${notification.status === 'UNREAD' ? 'unread' : ''}`} onClick={() => openNotification(notification)} style={{ cursor: notification.actionUrl ? 'pointer' : 'default' }}>
                  <div className="notification-card-heading">
                    <div>
                      <span className={`notification-type ${notification.type.toLowerCase()}`}>{typeLabel[notification.type] ?? notification.type}</span>
                      <strong>{notification.title}</strong>
                    </div>
                    <button className="text-button danger" onClick={(e) => { e.stopPropagation(); dismiss.mutate(notification.id); }} aria-label="Descartar">Descartar</button>
                  </div>
                  <p>{notification.body}</p>
                  <small>{new Date(notification.createdAt).toLocaleString('es')}</small>
                </article>
              ))}
            </div>
          ) : <p className="empty-note">No tenés notificaciones recibidas.</p>}
        </section>
      </div>
    );
  }

  return (
    <div className="data-page notifications-page">
      <div className="data-heading"><div><p className="eyebrow">COMUNICACIONES</p><h1>Campañas y notificaciones</h1><p className="subtle">Envía comunicaciones masivas a los distintos segmentos.</p></div><button className="primary-button compact" onClick={() => setShowForm(true)}>Crear campaña</button></div>
      <section className="management-panel customer-detail" style={{ marginTop: 0 }}>
        <div className="detail-header"><div><p className="eyebrow">HISTORIAL</p><h2>Campañas enviadas</h2></div></div>
        {(campaigns.data ?? []).length ? (
          <div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Título</th><th>Tipo</th><th>Segmento</th><th>Enviados</th></tr></thead><tbody>
            {(campaigns.data ?? []).map((c: { id: string; title: string; type: string; segment: string; sentCount: number; createdAt: string }) => (
              <tr key={c.id}><td>{new Date(c.createdAt).toLocaleString('es')}</td><td>{c.title}</td><td>{c.type}</td><td>{c.segment}</td><td>{c.sentCount}</td></tr>
            ))}
          </tbody></table></div>
        ) : <p className="empty-note">Sin campañas enviadas.</p>}
      </section>

      {showForm && (
        <Modal title="Nueva campaña / notificación" onClose={() => setShowForm(false)}>
          <form className="management-panel form-grid modal-form" onSubmit={(event) => { event.preventDefault(); broadcast.mutate(); }}>
            <label>Título<input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            <label>Tipo<select value={type} onChange={(e) => setType(e.target.value)}><option value="INFO">Info</option><option value="PROMOTION">Promoción</option><option value="SYSTEM">Sistema</option></select></label>
            <label>Segmento<select value={segment} onChange={(e) => setSegment(e.target.value)}><option value="ALL">Todos</option><option value="CUSTOMERS">Clientes</option><option value="OPERATORS">Operadores</option><option value="TEAM_LEADERS">Team leaders</option><option value="MANAGERS">Managers</option></select></label>
            <label>Acción (redirección)<select value={action} onChange={(e) => setAction(e.target.value)}>{LOCATIONS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</select></label>
            <label>URL externa (opcional)<input value={actionUrl} onChange={(e) => setActionUrl(e.target.value)} placeholder="https://..." /></label>
            <label style={{ gridColumn: '1 / -1' }}>Mensaje<textarea required maxLength={2000} rows={4} value={body} onChange={(e) => setBody(e.target.value)} /></label>
            {broadcast.isError && <p className="error-message">No se pudo enviar la notificación.</p>}
            <div className="form-actions">
              <button type="button" className="secondary-button" onClick={() => setShowForm(false)}>Cancelar</button>
              <button type="submit" className="primary-button compact" disabled={broadcast.isPending || !title.trim() || !body.trim()}>{broadcast.isPending ? 'Enviando…' : 'Enviar'}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
