import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from './auth';
import type { ImpersonationSessionView } from './ImpersonationStarter';

type SessionList = { items: ImpersonationSessionView[]; active: number; total: number; pages: number; page: number };

const statusLabel: Record<string, string> = { ACTIVE: 'Activa', ENDED: 'Finalizada', EXPIRED: 'Expirada' };
const endReasonLabel: Record<string, string> = { MANUAL: 'Finalizada', REVOKED: 'Revocada', EXPIRED: 'Expirada', SESSION_INVALID: 'Sesión inválida' };

export default function ImpersonationPage() {
  const queryClient = useQueryClient();
  const sessions = useQuery({ queryKey: ['impersonation-sessions'], queryFn: async () => (await api.get<SessionList>('/impersonation/sessions')).data, refetchInterval: 15_000 });
  const end = useMutation({
    mutationFn: async (id: string) => (await api.post(`/impersonation/sessions/${id}/end`)).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['impersonation-sessions'] }),
  });

  const items = sessions.data?.items ?? [];

  return <div className="data-page impersonation-page">
    <div className="data-heading"><div><p className="eyebrow">ACCESO ADMINISTRATIVO</p><h1>Impersonación auditada</h1><p className="subtle">Sesiones temporales. Permiten hacer todo lo que el cliente puede hacer. Registran administrador, cliente, motivo, inicio, fin, duración y acciones. Revocables en cualquier momento.</p></div></div>
    <section className="management-panel impersonation-summary">
      <div><strong>{sessions.data?.active ?? 0}</strong><span>Sesiones activas</span></div>
      <div><strong>{sessions.data?.total ?? 0}</strong><span>Total registrado</span></div>
    </section>

    <section className="management-panel">
      {sessions.isLoading ? <p className="subtle">Cargando sesiones…</p> : sessions.isError ? <p className="error-message">No se pudieron cargar las sesiones.</p> : items.length ? <div className="table-wrap"><table>
        <thead><tr><th>Estado</th><th>Cliente</th><th>Administrador</th><th>Motivo</th><th>Inicio</th><th>Fin / vence</th><th>Duración</th><th>Acciones</th><th></th></tr></thead>
        <tbody>{items.map((s) => <tr key={s.id}>
          <td><span className={`state-pill ${s.status === 'ACTIVE' ? 'active' : s.status === 'ENDED' ? 'closed' : 'suspended'}`}>{statusLabel[s.status] ?? s.status}</span>{s.endReason && <small>{endReasonLabel[s.endReason] ?? s.endReason}</small>}</td>
          <td><strong>{s.customer ? `${s.customer.firstName ?? ''} ${s.customer.lastName ?? ''}`.trim() || s.customer.email : '—'}</strong><small>{s.customer?.email ?? ''}</small></td>
          <td><strong>{s.admin ? `${s.admin.firstName ?? ''} ${s.admin.lastName ?? ''}`.trim() || s.admin.email : '—'}</strong><small>{s.admin?.email ?? ''}</small></td>
          <td title={s.reason}>{s.reason}</td>
          <td>{new Date(s.startedAt).toLocaleString('es')}</td>
          <td>{s.endedAt ? new Date(s.endedAt).toLocaleString('es') : new Date(s.expiresAt).toLocaleString('es')}</td>
          <td>{s.durationMinutes} min</td>
          <td>{s.actionCount}</td>
          <td>{s.status === 'ACTIVE' ? <button className="text-button danger" disabled={end.isPending} onClick={() => end.mutate(s.id)}>Revocar</button> : <span className="subtle">—</span>}</td>
        </tr>)}</tbody>
      </table></div> : <div className="empty-state"><strong>Todavía no hay sesiones de impersonación</strong><span>Accede a una cuenta desde el perfil de un cliente con un motivo registrado.</span></div>}
      {end.isError && <p className="error-message">No se pudo finalizar la sesión.</p>}
    </section>
  </div>;
}
