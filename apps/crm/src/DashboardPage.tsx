import { useEffect, useState, type CSSProperties } from 'react';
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

const MIN_ROWS = 3;
const MAX_ROWS = 8;
const ROW_HEIGHT = 46;
// Espacio aproximado que ocupan encabezado, tarjetas y cabeceras de panel.
const CHROME_HEIGHT = 470;

function computeRowsPerPage() {
  if (typeof window === 'undefined') return MIN_ROWS;
  const available = window.innerHeight - CHROME_HEIGHT;
  return Math.min(MAX_ROWS, Math.max(MIN_ROWS, Math.floor(available / ROW_HEIGHT)));
}

// Cantidad de filas visibles según el alto de la pantalla.
function useRowsPerPage() {
  const [rows, setRows] = useState(computeRowsPerPage);
  useEffect(() => {
    const onResize = () => setRows(computeRowsPerPage());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return rows;
}

function Pager({ page, pages, onChange }: { page: number; pages: number; onChange: (page: number) => void }) {
  return (
    <div className="panel-pager" role="group" aria-label="Paginación">
      <button type="button" className="pager-arrow" onClick={() => onChange(page - 1)} disabled={page <= 0} aria-label="Página anterior">←</button>
      <span>Página {page + 1} de {pages}</span>
      <button type="button" className="pager-arrow" onClick={() => onChange(page + 1)} disabled={page >= pages - 1} aria-label="Página siguiente">→</button>
    </div>
  );
}

export default function DashboardPage() {
  const summary = useQuery({ queryKey: ['operations-summary'], queryFn: async () => (await api.get<Summary>('/operations/summary')).data, refetchInterval: 30_000 });
  const rowsPerPage = useRowsPerPage();
  const [alertPage, setAlertPage] = useState(0);
  const [movementPage, setMovementPage] = useState(0);

  if (summary.isLoading) return <div className="data-page"><p className="empty-note">Cargando dashboard…</p></div>;
  if (summary.isError || !summary.data) return <div className="data-page"><p className="error-message">No se pudo cargar el dashboard operativo.</p></div>;
  const data = summary.data;

  const alertPages = Math.max(1, Math.ceil(data.recentAlerts.length / rowsPerPage));
  const safeAlertPage = Math.min(alertPage, alertPages - 1);
  const visibleAlerts = data.recentAlerts.slice(safeAlertPage * rowsPerPage, safeAlertPage * rowsPerPage + rowsPerPage);

  const movementPages = Math.max(1, Math.ceil(data.recentMovements.length / rowsPerPage));
  const safeMovementPage = Math.min(movementPage, movementPages - 1);
  const visibleMovements = data.recentMovements.slice(safeMovementPage * rowsPerPage, safeMovementPage * rowsPerPage + rowsPerPage);

  return (
    <div className="data-page dashboard-page">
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
        <section className="management-panel customer-detail dashboard-list-panel" style={{ '--rows-per-page': rowsPerPage } as CSSProperties}>
          <div className="detail-header"><div><p className="eyebrow">RIESGO</p><h2 className="dashboard-list-title">Alertas recientes <span className="count-pill">{data.recentAlerts.length}</span></h2></div><Pager page={safeAlertPage} pages={alertPages} onChange={setAlertPage} /></div>
          {visibleAlerts.length ? (
            <div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Cliente</th><th>Cuenta</th><th>Cambio</th></tr></thead><tbody>
              {visibleAlerts.map((alert) => (
                <tr key={alert.id}><td>{new Date(alert.occurredAt).toLocaleString('es')}</td><td>{alert.customer ? `${alert.customer.firstName ?? ''} ${alert.customer.lastName ?? ''}`.trim() || alert.customer.email : 'Cliente'}</td><td>{alert.accountNumber ?? '—'}</td><td>{riskLabel[alert.previousStatus]} → {riskLabel[alert.status]}</td></tr>
              ))}
            </tbody></table></div>
          ) : <p className="empty-note">Sin alertas recientes.</p>}
        </section>

        <section className="management-panel customer-detail dashboard-list-panel" style={{ '--rows-per-page': rowsPerPage } as CSSProperties}>
          <div className="detail-header"><div><p className="eyebrow">LEDGER</p><h2 className="dashboard-list-title">Movimientos recientes <span className="count-pill">{data.recentMovements.length}</span></h2></div><Pager page={safeMovementPage} pages={movementPages} onChange={setMovementPage} /></div>
          {visibleMovements.length ? (
            <div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Tipo</th><th>Monto</th><th>Saldo</th></tr></thead><tbody>
              {visibleMovements.map((entry) => (
                <tr key={entry.id}><td>{new Date(entry.createdAt).toLocaleString('es')}</td><td>{entry.type === 'CORRECTION' ? 'Corrección' : entry.direction === 'CREDIT' ? 'Acreditación' : 'Débito'}</td><td>{entry.direction === 'DEBIT' ? '−' : '+'}{entry.amount} {entry.currency}</td><td>{entry.balanceAfter} {entry.currency}</td></tr>
              ))}
            </tbody></table></div>
          ) : <p className="empty-note">Sin movimientos recientes.</p>}
        </section>
      </div>
    </div>
  );
}
