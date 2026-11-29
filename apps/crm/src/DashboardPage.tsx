import { useQuery } from '@tanstack/react-query';
import { api } from './auth';

type Summary = {
  scope: string;
  customers: { total: number; active: number; suspended: number };
  accounts: { total: number; active: number };
  totalBalance: number;
  positions: { open: number; closed: number };
  risk: { marginWarnings: number; marginCalls: number; alerts: number };
  recentAlerts: Array<{ id: string; previousStatus: string; status: string; occurredAt: string; accountNumber: string | null; customer: { id: string; firstName: string | null; lastName: string | null; email: string | null } | null }>;
  recentMovements: Array<{ id: string; type: string; direction: string; amount: string; balanceAfter: string; currency: string; reason: string; createdAt: string; accountId: string }>;
};

const riskLabel: Record<string, string> = { HEALTHY: 'Saludable', MARGIN_WARNING: 'Margin Warning', MARGIN_CALL: 'Margin Call', CRITICAL_MARGIN: 'Critical Margin' };

export default function DashboardPage() {
  const summary = useQuery({ queryKey: ['operations-summary'], queryFn: async () => (await api.get<Summary>('/operations/summary')).data, refetchInterval: 30_000 });

  if (summary.isLoading) return <div className="data-page"><p className="empty-note">Cargando dashboard…</p></div>;
  if (summary.isError || !summary.data) return <div className="data-page"><p className="error-message">No se pudo cargar el dashboard operativo.</p></div>;
  const data = summary.data;

  return (
    <div className="data-page">
      <div className="data-heading"><div><p className="eyebrow">CENTRO DE OPERACIONES</p><h1>Dashboard</h1></div><span className="role-pill">{data.scope}</span></div>
      <div className="dashboard-cards">
        <section className="management-panel dashboard-card"><span>Clientes</span><strong>{data.customers.total}</strong><small>{data.customers.active} activos · {data.customers.suspended} suspendidos</small></section>
        <section className="management-panel dashboard-card"><span>Cuentas activas</span><strong>{data.accounts.active}</strong><small>{data.accounts.total} totales</small></section>
        <section className="management-panel dashboard-card"><span>Saldo total</span><strong>{data.totalBalance.toLocaleString('es', { maximumFractionDigits: 2 })}</strong><small>Proyección de saldos</small></section>
        <section className="management-panel dashboard-card"><span>Posiciones abiertas</span><strong>{data.positions.open}</strong><small>{data.positions.closed} cerradas</small></section>
        <section className="management-panel dashboard-card"><span>Margin calls</span><strong>{data.risk.marginCalls}</strong><small>{data.risk.marginWarnings} warnings</small></section>
        <section className="management-panel dashboard-card"><span>Alertas de riesgo</span><strong>{data.risk.alerts}</strong><small>Transiciones registradas</small></section>
      </div>

      <div className="dashboard-grid">
        <section className="management-panel customer-detail">
          <div className="detail-header"><div><p className="eyebrow">RIESGO</p><h2>Alertas recientes</h2></div><span className="role-pill">{data.recentAlerts.length}</span></div>
          {data.recentAlerts.length ? (
            <div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Cliente</th><th>Cuenta</th><th>Cambio</th></tr></thead><tbody>
              {data.recentAlerts.map((alert) => (
                <tr key={alert.id}><td>{new Date(alert.occurredAt).toLocaleString('es')}</td><td>{alert.customer ? `${alert.customer.firstName ?? ''} ${alert.customer.lastName ?? ''}`.trim() || alert.customer.email : 'Cliente'}</td><td>{alert.accountNumber ?? '—'}</td><td>{riskLabel[alert.previousStatus]} → {riskLabel[alert.status]}</td></tr>
              ))}
            </tbody></table></div>
          ) : <p className="empty-note">Sin alertas recientes.</p>}
        </section>

        <section className="management-panel customer-detail">
          <div className="detail-header"><div><p className="eyebrow">LEDGER</p><h2>Movimientos recientes</h2></div><span className="role-pill">{data.recentMovements.length}</span></div>
          {data.recentMovements.length ? (
            <div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Tipo</th><th>Monto</th><th>Saldo</th></tr></thead><tbody>
              {data.recentMovements.map((entry) => (
                <tr key={entry.id}><td>{new Date(entry.createdAt).toLocaleString('es')}</td><td>{entry.type === 'CORRECTION' ? 'Corrección' : entry.direction === 'CREDIT' ? 'Acreditación' : 'Débito'}</td><td>{entry.direction === 'DEBIT' ? '−' : '+'}{entry.amount} {entry.currency}</td><td>{entry.balanceAfter} {entry.currency}</td></tr>
              ))}
            </tbody></table></div>
          ) : <p className="empty-note">Sin movimientos recientes.</p>}
        </section>
      </div>
    </div>
  );
}
