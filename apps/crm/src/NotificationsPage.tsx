import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from './auth';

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

export default function NotificationsPage() {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [type, setType] = useState('INFO');
  const [segment, setSegment] = useState('CUSTOMERS');
  const [action, setAction] = useState('');
  const [actionUrl, setActionUrl] = useState('');
  const campaigns = useQuery({ queryKey: ['notification-campaigns'], queryFn: async () => (await api.get('/notifications/campaigns')).data });

  const broadcast = useMutation({
    mutationFn: async () => (await api.post('/notifications/broadcast', { title, body, type, segment, action: action || undefined, actionUrl: actionUrl || undefined })).data,
    onSuccess: async () => { setTitle(''); setBody(''); setAction(''); setActionUrl(''); await queryClient.invalidateQueries({ queryKey: ['notification-campaigns'] }); },
  });

  return (
    <div className="data-page">
      <div className="data-heading"><div><p className="eyebrow">NOTIFICACIONES</p><h1>Promociones y notificaciones</h1></div></div>
      <section className="management-panel">
        <h2 className="panel-title">Enviar notificación masiva</h2>
        <div className="form-grid">
          <label>Título<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label>Tipo<select value={type} onChange={(e) => setType(e.target.value)}><option value="INFO">Info</option><option value="PROMOTION">Promoción</option><option value="SYSTEM">Sistema</option></select></label>
          <label>Segmento<select value={segment} onChange={(e) => setSegment(e.target.value)}><option value="ALL">Todos</option><option value="CUSTOMERS">Clientes</option><option value="OPERATORS">Operadores</option><option value="TEAM_LEADERS">Team leaders</option><option value="MANAGERS">Managers</option></select></label>
          <label>Acción (redirección)<select value={action} onChange={(e) => setAction(e.target.value)}>{LOCATIONS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</select></label>
          <label>URL externa (opcional)<input value={actionUrl} onChange={(e) => setActionUrl(e.target.value)} placeholder="https://..." /></label>
          <label style={{ gridColumn: '1 / -1' }}>Mensaje<textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} /></label>
          <button className="primary-button compact" disabled={broadcast.isPending || !title.trim() || !body.trim()} onClick={() => broadcast.mutate()}>{broadcast.isPending ? 'Enviando…' : 'Enviar'}</button>
          {broadcast.isError && <p className="error-message">No se pudo enviar la notificación.</p>}
        </div>
      </section>
      <section className="management-panel customer-detail" style={{ marginTop: 16 }}>
        <div className="detail-header"><div><p className="eyebrow">HISTORIAL</p><h2>Campañas enviadas</h2></div></div>
        {(campaigns.data ?? []).length ? (
          <div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Título</th><th>Tipo</th><th>Segmento</th><th>Enviados</th></tr></thead><tbody>
            {(campaigns.data ?? []).map((c: { id: string; title: string; type: string; segment: string; sentCount: number; createdAt: string }) => (
              <tr key={c.id}><td>{new Date(c.createdAt).toLocaleString('es')}</td><td>{c.title}</td><td>{c.type}</td><td>{c.segment}</td><td>{c.sentCount}</td></tr>
            ))}
          </tbody></table></div>
        ) : <p className="empty-note">Sin campañas enviadas.</p>}
      </section>
    </div>
  );
}
