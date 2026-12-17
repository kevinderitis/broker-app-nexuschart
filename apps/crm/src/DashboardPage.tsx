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

const riskLabel: Record<string, string> = { HEALTHY: 'Healthy', MARGIN_WARNING: 'Margin Warning', MARGIN_CALL: 'Margin Call', CRITICAL_MARGIN: 'Critical Margin' };

const MIN_ROWS = 3;
const MAX_ROWS = 8;
const ROW_HEIGHT = 46;
// Approximate space used by the header, cards and panel headers.
const CHROME_HEIGHT = 470;

function computeRowsPerPage() {
  if (typeof window === 'undefined') return MIN_ROWS;
  const available = window.innerHeight - CHROME_HEIGHT;
  return Math.min(MAX_ROWS, Math.max(MIN_ROWS, Math.floor(available / ROW_HEIGHT)));
}

// Number of visible rows according to screen height.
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
    <div className="panel-pager" role="group" aria-label="Pagination">
      <button type="button" className="pager-arrow" onClick={() => onChange(page - 1)} disabled={page <= 0} aria-label="Previous page">←</button>
      <span>Page {page + 1} of {pages}</span>
      <button type="button" className="pager-arrow" onClick={() => onChange(page + 1)} disabled={page >= pages - 1} aria-label="Next page">→</button>
    </div>
  );
}

export default function DashboardPage() {
  const summary = useQuery({ queryKey: ['operations-summary'], queryFn: async () => (await api.get<Summary>('/operations/summary')).data, refetchInterval: 30_000 });
  const rowsPerPage = useRowsPerPage();
  const [alertPage, setAlertPage] = useState(0);
  const [movementPage, setMovementPage] = useState(0);

  if (summary.isLoading) return <div className="data-page"><p className="empty-note">Loading dashboard…</p></div>;
  if (summary.isError || !summary.data) return <div className="data-page"><p className="error-message">Could not load the operations dashboard.</p></div>;
  const data = summary.data;

  const alertPages = Math.max(1, Math.ceil(data.recentAlerts.length / rowsPerPage));
  const safeAlertPage = Math.min(alertPage, alertPages - 1);
  const visibleAlerts = data.recentAlerts.slice(safeAlertPage * rowsPerPage, safeAlertPage * rowsPerPage + rowsPerPage);

  const movementPages = Math.max(1, Math.ceil(data.recentMovements.length / rowsPerPage));
  const safeMovementPage = Math.min(movementPage, movementPages - 1);
  const visibleMovements = data.recentMovements.slice(safeMovementPage * rowsPerPage, safeMovementPage * rowsPerPage + rowsPerPage);

  return (
    <div className="data-page dashboard-page">
      <div className="data-heading"><div><p className="eyebrow">OPERATIONS CENTER</p><h1>Dashboard</h1></div><span className="role-pill">{data.scope}</span></div>
      <div className="dashboard-cards">
        <section className="management-panel dashboard-card"><span>Customers</span><strong>{data.customers.total}</strong><small>{data.customers.active} active · {data.customers.suspended} suspended</small></section>
        <section className="management-panel dashboard-card"><span>Active accounts</span><strong>{data.accounts.active}</strong><small>{data.accounts.total} total</small></section>
        <section className="management-panel dashboard-card"><span>Total balance</span><strong>{data.totalBalance.toLocaleString('en-US', { maximumFractionDigits: 2 })}</strong><small>Balance projection</small></section>
        <section className="management-panel dashboard-card"><span>Open positions</span><strong>{data.positions.open}</strong><small>{data.positions.closed} closed</small></section>
        <section className="management-panel dashboard-card"><span>Margin calls</span><strong>{data.risk.marginCalls}</strong><small>{data.risk.marginWarnings} warnings</small></section>
        <section className="management-panel dashboard-card"><span>Risk alerts</span><strong>{data.risk.alerts}</strong><small>Recorded transitions</small></section>
      </div>

      <div className="dashboard-grid">
        <section className="management-panel customer-detail dashboard-list-panel" style={{ '--rows-per-page': rowsPerPage } as CSSProperties}>
          <div className="detail-header"><div><p className="eyebrow">RISK</p><h2 className="dashboard-list-title">Recent alerts <span className="count-pill">{data.recentAlerts.length}</span></h2></div><Pager page={safeAlertPage} pages={alertPages} onChange={setAlertPage} /></div>
          {visibleAlerts.length ? (
            <div className="table-wrap"><table><thead><tr><th>Date</th><th>Customer</th><th>Account</th><th>Change</th></tr></thead><tbody>
              {visibleAlerts.map((alert) => (
                <tr key={alert.id}><td>{new Date(alert.occurredAt).toLocaleString('en-US')}</td><td>{alert.customer ? `${alert.customer.firstName ?? ''} ${alert.customer.lastName ?? ''}`.trim() || alert.customer.email : 'Customer'}</td><td>{alert.accountNumber ?? '—'}</td><td>{riskLabel[alert.previousStatus]} → {riskLabel[alert.status]}</td></tr>
              ))}
            </tbody></table></div>
          ) : <p className="empty-note">No recent alerts.</p>}
        </section>

        <section className="management-panel customer-detail dashboard-list-panel" style={{ '--rows-per-page': rowsPerPage } as CSSProperties}>
          <div className="detail-header"><div><p className="eyebrow">LEDGER</p><h2 className="dashboard-list-title">Recent movements <span className="count-pill">{data.recentMovements.length}</span></h2></div><Pager page={safeMovementPage} pages={movementPages} onChange={setMovementPage} /></div>
          {visibleMovements.length ? (
            <div className="table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Amount</th><th>Balance</th></tr></thead><tbody>
              {visibleMovements.map((entry) => (
                <tr key={entry.id}><td>{new Date(entry.createdAt).toLocaleString('en-US')}</td><td>{entry.type === 'CORRECTION' ? 'Correction' : entry.direction === 'CREDIT' ? 'Credit' : 'Debit'}</td><td>{entry.direction === 'DEBIT' ? '−' : '+'}{entry.amount} {entry.currency}</td><td>{entry.balanceAfter} {entry.currency}</td></tr>
              ))}
            </tbody></table></div>
          ) : <p className="empty-note">No recent movements.</p>}
        </section>
      </div>
    </div>
  );
}
