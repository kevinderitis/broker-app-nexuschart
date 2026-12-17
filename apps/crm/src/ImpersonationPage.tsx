import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from './auth';
import type { ImpersonationSessionView } from './ImpersonationStarter';

type SessionList = { items: ImpersonationSessionView[]; active: number; total: number; pages: number; page: number };

const statusLabel: Record<string, string> = { ACTIVE: 'Active', ENDED: 'Ended', EXPIRED: 'Expired' };
const endReasonLabel: Record<string, string> = { MANUAL: 'Ended', REVOKED: 'Revoked', EXPIRED: 'Expired', SESSION_INVALID: 'Invalid session' };

export default function ImpersonationPage() {
  const queryClient = useQueryClient();
  const sessions = useQuery({ queryKey: ['impersonation-sessions'], queryFn: async () => (await api.get<SessionList>('/impersonation/sessions')).data, refetchInterval: 15_000 });
  const end = useMutation({
    mutationFn: async (id: string) => (await api.post(`/impersonation/sessions/${id}/end`)).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['impersonation-sessions'] }),
  });

  const items = sessions.data?.items ?? [];

  return <div className="data-page impersonation-page">
    <div className="data-heading"><div><p className="eyebrow">ADMIN ACCESS</p><h1>Audited impersonation</h1><p className="subtle">Temporary sessions. They allow doing everything the customer can do. They record administrator, customer, reason, start, end, duration and actions. Revocable at any time.</p></div></div>
    <section className="management-panel impersonation-summary">
      <div><strong>{sessions.data?.active ?? 0}</strong><span>Active sessions</span></div>
      <div><strong>{sessions.data?.total ?? 0}</strong><span>Total recorded</span></div>
    </section>

    <section className="management-panel">
      {sessions.isLoading ? <p className="subtle">Loading sessions…</p> : sessions.isError ? <p className="error-message">Could not load sessions.</p> : items.length ? <div className="table-wrap"><table>
        <thead><tr><th>Status</th><th>Customer</th><th>Administrator</th><th>Reason</th><th>Start</th><th>End / expires</th><th>Duration</th><th>Actions</th><th></th></tr></thead>
        <tbody>{items.map((s) => <tr key={s.id}>
          <td><span className={`state-pill ${s.status === 'ACTIVE' ? 'active' : s.status === 'ENDED' ? 'closed' : 'suspended'}`}>{statusLabel[s.status] ?? s.status}</span>{s.endReason && <small>{endReasonLabel[s.endReason] ?? s.endReason}</small>}</td>
          <td><strong>{s.customer ? `${s.customer.firstName ?? ''} ${s.customer.lastName ?? ''}`.trim() || s.customer.email : '—'}</strong><small>{s.customer?.email ?? ''}</small></td>
          <td><strong>{s.admin ? `${s.admin.firstName ?? ''} ${s.admin.lastName ?? ''}`.trim() || s.admin.email : '—'}</strong><small>{s.admin?.email ?? ''}</small></td>
          <td title={s.reason}>{s.reason}</td>
          <td>{new Date(s.startedAt).toLocaleString('en-US')}</td>
          <td>{s.endedAt ? new Date(s.endedAt).toLocaleString('en-US') : new Date(s.expiresAt).toLocaleString('en-US')}</td>
          <td>{s.durationMinutes} min</td>
          <td>{s.actionCount}</td>
          <td>{s.status === 'ACTIVE' ? <button className="text-button danger" disabled={end.isPending} onClick={() => end.mutate(s.id)}>Revoke</button> : <span className="subtle">—</span>}</td>
        </tr>)}</tbody>
      </table></div> : <div className="empty-state"><strong>No impersonation sessions yet</strong><span>Access an account from a customer profile with a recorded reason.</span></div>}
      {end.isError && <p className="error-message">Could not end the session.</p>}
    </section>
  </div>;
}
