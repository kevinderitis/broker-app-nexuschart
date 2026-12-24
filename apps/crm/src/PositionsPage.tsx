import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, useEffect } from 'react';
import { api } from './auth';
import Modal from './Modal';

type CustomerOption = { id: string; firstName: string; lastName: string; email: string; account: null | { id: string; accountNumber: string; currency: string; status: string } };
type MarketInstrument = { id: string; symbol: string; name: string; category: string; price?: number | null };
type Position = { id: string; accountId: string; accountNumber: string | null; currency: string | null; customer: { id: string; firstName?: string; lastName?: string; email?: string }; symbol: string; side: 'LONG' | 'SHORT'; volume: string; leverage: string; entryPrice: string; currentPrice: string; stopLoss: string | null; takeProfit: string | null; status: 'OPEN' | 'CLOSED' | 'PARTIALLY_CLOSED'; pnl: string; realizedPnl?: string; closedAt: string | null; entryAt?: string | null; createdAt: string };
type PositionEvent = { id: string; action: string; actorRole: string; occurredAt: string; details: Record<string, unknown> };
type Page<T> = { items: T[]; total: number; page: number; pages: number };
type DwRequest = { id: string; accountId: string; accountNumber: string; customerId: string; customerEmail: string; customerName: string; type: string; method: string; amount: string; currency: string; status: string; reason?: string | null; reference?: string | null; processedBy?: string | null; processedAt?: Date | null; rejectionReason?: string | null; ledgerEntryId?: string | null; createdAt: Date };

const money = (value: string) => Number(value).toLocaleString('en-US', { maximumFractionDigits: 8 });

export default function PositionsPage({ role }: { role: string }) {
  const cache = useQueryClient();
  const manager = role === 'MANAGER';
  const [status, setStatus] = useState('OPEN');
  const [page, setPage] = useState(1);
  const [customerSearch, setCustomerSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Position | null>(null);
  const [closing, setClosing] = useState<Position | null>(null);
  const [historyPosition, setHistoryPosition] = useState<Position | null>(null);
  const [accountId, setAccountId] = useState(''); const [instrumentId, setInstrumentId] = useState(''); const [symbol, setSymbol] = useState(''); const [category, setCategory] = useState('Crypto'); const [side, setSide] = useState<'LONG' | 'SHORT'>('LONG');
  const [volume, setVolume] = useState('1'); const [leverage, setLeverage] = useState('1'); const [entryPrice, setEntryPrice] = useState(''); const [stopLoss, setStopLoss] = useState(''); const [takeProfit, setTakeProfit] = useState('');
  const [assetQuery, setAssetQuery] = useState('');
  const [currentPrice, setCurrentPrice] = useState(''); const [closePrice, setClosePrice] = useState(''); const [closeReason, setCloseReason] = useState('');
  const [closeEntryAt, setCloseEntryAt] = useState(''); const [closeClosedAt, setCloseClosedAt] = useState(''); const [closeEntryPrice, setCloseEntryPrice] = useState('');
  const [closeEntryDateChanged, setCloseEntryDateChanged] = useState(false); const [closePriceLoading, setClosePriceLoading] = useState(false);
  const [editVolume, setEditVolume] = useState(''); const [editLeverage, setEditLeverage] = useState('');
  const [editEntryPrice, setEditEntryPrice] = useState(''); const [editEntryAt, setEditEntryAt] = useState(''); const [editClosedAt, setEditClosedAt] = useState(''); const [editRealizedPnl, setEditRealizedPnl] = useState('');

  // Deposits & withdrawals tab state.
  const [financeTab, setFinanceTab] = useState<'positions' | 'deposits'>('positions');
  const [dwRequests, setDwRequests] = useState<DwRequest[]>([]);
  const [dwPage, setDwPage] = useState(1);
  const [dwLoading, setDwLoading] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [approveReason, setApproveReason] = useState('');
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const positions = useQuery({ queryKey: ['positions', status, page], queryFn: async () => (await api.get<Page<Position>>('/positions', { params: { status, page, pageSize: 25 } })).data });
  const customers = useQuery({ queryKey: ['position-customers', customerSearch], enabled: showCreate, queryFn: async () => (await api.get<Page<CustomerOption>>('/customers', { params: { page: 1, pageSize: 100, q: customerSearch || undefined } })).data });
  const instruments = useQuery({ queryKey: ['position-instruments', assetQuery], enabled: showCreate, queryFn: async () => (await api.get<MarketInstrument[]>('/market/instruments', { params: { query: assetQuery || undefined, limit: 100 } })).data });
  const history = useQuery({ queryKey: ['position-history', historyPosition?.id], enabled: Boolean(historyPosition), queryFn: async () => (await api.get<PositionEvent[]>(`/positions/${historyPosition!.id}/history`)).data });
  const create = useMutation({ mutationFn: async () => (await api.post('/positions', { accountId, instrumentId: instrumentId || undefined, symbol, category, side, volume: Number(volume), leverage: Number(leverage), entryPrice: Number(entryPrice), stopLoss: stopLoss ? Number(stopLoss) : undefined, takeProfit: takeProfit ? Number(takeProfit) : undefined })).data, onSuccess: async () => { setShowCreate(false); resetCreate(); await cache.invalidateQueries({ queryKey: ['positions'] }); } });
  const update = useMutation({ mutationFn: async () => (await api.patch(`/positions/${editing!.id}`, {
    currentPrice: manager && currentPrice ? Number(currentPrice) : undefined,
    entryPrice: manager && editEntryPrice ? Number(editEntryPrice) : undefined,
    entryAt: manager && editEntryAt ? new Date(editEntryAt).toISOString() : undefined,
    closedAt: manager && editClosedAt ? new Date(editClosedAt).toISOString() : undefined,
    realizedPnl: manager && editRealizedPnl !== '' ? Number(editRealizedPnl) : undefined,
    volume: Number(editVolume), leverage: Number(editLeverage),
    stopLoss: stopLoss === '' ? null : Number(stopLoss),
    takeProfit: takeProfit === '' ? null : Number(takeProfit),
  })).data, onSuccess: async () => { setEditing(null); await cache.invalidateQueries({ queryKey: ['positions'] }); } });
  const close = useMutation({ mutationFn: async () => (await api.post(`/positions/${closing!.id}/close`, {
    closePrice: Number(closePrice),
    entryPrice: closeEntryPrice ? Number(closeEntryPrice) : undefined,
    entryAt: closeEntryAt ? new Date(closeEntryAt).toISOString() : undefined,
    closedAt: closeClosedAt ? new Date(closeClosedAt).toISOString() : undefined,
    reason: closeReason,
  })).data, onSuccess: async () => { setClosing(null); setClosePrice(''); setCloseReason(''); setCloseEntryAt(''); setCloseClosedAt(''); setCloseEntryPrice(''); setCloseEntryDateChanged(false); await cache.invalidateQueries({ queryKey: ['positions'] }); } });
  const approveDw = useMutation({ mutationFn: async ({ id, reason }: { id: string; reason?: string }) => (await api.patch(`/deposit-withdrawal/requests/${id}/approve`, { reason })).data, onSuccess: async () => { setApprovingId(null); setApproveReason(''); await loadDwRequests(); } });
  const rejectDw = useMutation({ mutationFn: async ({ id, reason }: { id: string; reason: string }) => (await api.patch(`/deposit-withdrawal/requests/${id}/reject`, { rejectionReason: reason })).data, onSuccess: async () => { setRejectingId(null); setRejectReason(''); await loadDwRequests(); } });

  async function loadDwRequests() {
    setDwLoading(true);
    try { const data = await api.get<{ items: DwRequest[]; total: number; page: number; pages: number }>('/deposit-withdrawal/requests', { params: { status: 'PENDING', page: dwPage, pageSize: 50 } }); setDwRequests(data.items); } catch { setDwRequests([]); } finally { setDwLoading(false); }
  }
  useEffect(() => { if (financeTab === 'deposits') void loadDwRequests(); }, [financeTab]);

  function resetCreate() { setAccountId(''); setInstrumentId(''); setSymbol(''); setCategory('Crypto'); setAssetQuery(''); setSide('LONG'); setVolume('1'); setLeverage('1'); setEntryPrice(''); setStopLoss(''); setTakeProfit(''); }
  function toLocalInput(value?: string | null) { if (!value) return ''; const d = new Date(value); if (Number.isNaN(d.getTime())) return ''; const pad = (n:number)=>String(n).padStart(2,'0'); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  function editPosition(position: Position) { setEditing(position); setCurrentPrice(position.currentPrice); setEditVolume(position.volume); setEditLeverage(position.leverage); setStopLoss(position.stopLoss ?? ''); setTakeProfit(position.takeProfit ?? ''); setEditEntryPrice(position.entryPrice ?? ''); setEditEntryAt(toLocalInput(position.entryAt ?? position.createdAt)); setEditClosedAt(toLocalInput(position.closedAt)); setEditRealizedPnl(String(position.realizedPnl ?? position.pnl ?? '')); }
  async function openClose(position: Position) {
    setClosing(position);
    setCloseReason('');
    setCloseEntryDateChanged(false);
    setCloseEntryAt(toLocalInput((position as any).entryAt ?? position.createdAt));
    setCloseClosedAt(toLocalInput(new Date().toISOString()));
    setCloseEntryPrice(position.entryPrice ?? '');
    setClosePrice('');
    setClosePriceLoading(true);
    try {
      const { data } = await api.get<any[]>('/market/price', { params: { ids: (position as any).instrumentId ?? position.symbol } });
      const price = data?.[0]?.price;
      if (price != null) setClosePrice(String(price));
    } catch {
      // leave empty so user can confirm manually
    } finally { setClosePriceLoading(false); }
  }
  async function fetchMarketPriceForPosition(position: Position): Promise<string | null> {
    try {
      const { data } = await api.get<any[]>('/market/price', { params: { ids: (position as any).instrumentId ?? position.symbol } });
      const price = data?.[0]?.price;
      return price != null ? String(price) : null;
    } catch {
      return null;
    }
  }
  async function onCloseEntryDateChange(value: string) {
    setCloseEntryAt(value);
    setCloseEntryDateChanged(true);
    if (!closing) return;
    const price = await fetchMarketPriceForPosition(closing);
    if (price != null) setCloseEntryPrice(price);
  }
  async function onCloseDateChange(value: string) {
    setCloseClosedAt(value);
    if (!closing) return;
    const price = await fetchMarketPriceForPosition(closing);
    if (price != null) setClosePrice(price);
  }
  const activeCustomers = (customers.data?.items ?? []).filter((customer) => customer.account?.status === 'ACTIVE');

  const pendingDw = dwRequests.filter((r) => r.status === 'PENDING');

  function approveDwClick(id: string) { setApprovingId(id); setApproveReason(''); }
  function rejectDwClick(id: string) { setRejectingId(id); setRejectReason(''); }

  return <div className="data-page positions-page"><div className="data-heading"><div><p className="eyebrow">INTERNAL SIMULATION</p><h1>Operations</h1></div><div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginLeft: 'auto' }}>
    <button className={`tab-btn ${financeTab === 'positions' ? 'active' : ''}`} onClick={() => setFinanceTab('positions')}>Positions</button>
    <button className={`tab-btn ${financeTab === 'deposits' ? 'active' : ''}`} onClick={() => setFinanceTab('deposits')}>Deposits &amp; Withdrawals</button>{pendingDw.length && <span className="nav-badge">{pendingDw.length} pending</span>}
    <button className="primary-button compact" onClick={() => setShowCreate(true)}>New position</button>
  </div></div>
    {financeTab === 'positions' ? (
      <section className="management-panel customer-detail positions-panel"><div className="customer-list-toolbar"><div className="customer-filters"><select aria-label="Position status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="OPEN">Open</option><option value="CLOSED">Closed</option></select></div><span>{positions.data?.total ?? 0} positions</span></div>
        {positions.isLoading ? <p className="empty-note">Loading positions…</p> : positions.isError ? <p className="error-message">Could not load positions.</p> : positions.data?.items.length ? <div className="table-wrap"><table><thead><tr><th>Customer</th><th>Account</th><th>Asset</th><th>Side</th><th>Volume</th><th>Entry</th><th>Reference</th><th>P/L</th><th>Stop / Take</th><th></th></tr></thead><tbody>{positions.data.items.map((position) => <tr key={position.id}><td><strong>{position.customer.firstName} {position.customer.lastName}</strong><small>{position.customer.email}</small></td><td>{position.accountNumber ?? '—'}</td><td>{position.symbol}</td><td>{position.side === 'LONG' ? 'Buy' : 'Sell'}</td><td>{position.volume} × {position.leverage}</td><td>{position.entryPrice}</td><td>{position.currentPrice}</td><td className={Number(position.pnl) >= 0 ? 'position-profit' : 'position-loss'}>{money(position.pnl)} {position.currency}</td><td>{position.stopLoss ?? '—'} / {position.takeProfit ?? '—'}</td><td><div className="form-actions"><button className="text-button" onClick={() => setHistoryPosition(position)}>History</button>{(position.status === 'OPEN' || (manager && position.status === 'CLOSED')) && <button className="text-button" onClick={() => editPosition(position)}>Edit</button>}{position.status === 'OPEN' && <button className="text-button danger" onClick={() => { void openClose(position); }}>Close</button>}</div></td></tr>)}</tbody></table></div> : <p className="empty-note">No {status === 'OPEN' ? 'open' : 'closed'} positions.</p>}
        <div className="customer-pagination"><span>Page {positions.data?.page ?? page} of {positions.data?.pages ?? 1}</span><div><button className="secondary-button" disabled={page <= 1 || positions.isLoading} onClick={() => setPage((current) => Math.max(1, current - 1))}>Previous</button><button className="secondary-button" disabled={page >= (positions.data?.pages ?? 1) || positions.isLoading} onClick={() => setPage((current) => current + 1)}>Next</button></div></div>
      </section>
    ) : (
      <section className="management-panel customer-detail positions-panel"><div className="customer-list-toolbar"><span>{dwRequests.length} deposit / withdrawal requests</span></div>
        {dwLoading ? <p className="empty-note">Loading requests…</p> : dwRequests.length ? <div className="table-wrap"><table><thead><tr><th>Customer</th><th>Account</th><th>Type</th><th>Method</th><th>Amount</th><th>Reference</th><th>Status</th><th>Created</th><th></th></tr></thead><tbody>{dwRequests.map((req) => <tr key={req.id}><td><strong>{req.customerName}</strong><small>{req.customerEmail}</small></td><td>{req.accountNumber}</td><td>{req.type === 'DEPOSIT' ? 'Deposit' : 'Withdrawal'}</td><td>{req.method === 'BANK_TRANSFER' ? 'Bank transfer' : 'Crypto'}</td><td className={req.type === 'DEPOSIT' ? 'pos' : 'neg'}>+{money(req.amount)} {req.currency}</td><td className="mono">{req.reference ?? '—'}</td><td><span className={`state-pill ${req.status === 'PENDING' ? 'pending' : req.status === 'APPROVED' ? 'active' : 'closed'}`}>{req.status}</span></td><td className="mono">{new Date(req.createdAt).toLocaleString('en-US')}</td><td><div className="form-actions">{req.status === 'PENDING' ? (<div className="dw-actions"><button className="text-button" onClick={() => approveDwClick(req.id)}>Approve</button> <button className="text-button danger" onClick={() => rejectDwClick(req.id)}>Reject</button></div>) : <span className="subtle">{req.status === 'APPROVED' ? 'Approved' : 'Rejected'}</span>}</div></td></tr>)}</tbody></table></div> : <p className="empty-note">No deposit or withdrawal requests.</p>}
      </section>
    )}
    {showCreate && <Modal title="Open internal position" onClose={() => setShowCreate(false)}><form className="management-panel level-form modal-form" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}><label>Search customer<input value={customerSearch} onChange={(event) => setCustomerSearch(event.target.value)} placeholder="Name or email"/></label><label>Customer and account<select required value={accountId} onChange={(event) => setAccountId(event.target.value)}><option value="">Select an account</option>{activeCustomers.map((customer) => <option key={customer.id} value={customer.account!.id}>{customer.firstName} {customer.lastName} · {customer.account!.accountNumber}</option>)}</select></label><label>Search asset<input value={assetQuery} onChange={(event) => setAssetQuery(event.target.value)} placeholder="BTC, EURUSD, AAPL..."/></label><label>Asset<select required value={instrumentId} onChange={(event) => { const id = event.target.value; setInstrumentId(id); const found = (instruments.data ?? []).find((i) => i.id === id); if (found) { setSymbol(found.symbol); setCategory(found.category || 'Crypto'); } }}><option value="">{instruments.isLoading ? 'Loading assets…' : 'Select an asset'}</option>{(instruments.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.symbol} · {item.name} ({item.category})</option>)}</select></label><div className="detail-grid"><label>Side<select value={side} onChange={(event) => setSide(event.target.value as typeof side)}><option value="LONG">Buy (LONG)</option><option value="SHORT">Sell (SHORT)</option></select></label><label>Volume<input required type="number" min="0.00000001" step="any" value={volume} onChange={(event) => setVolume(event.target.value)}/></label><label>Leverage<input required type="number" min="1" max="1000" step="any" value={leverage} onChange={(event) => setLeverage(event.target.value)}/></label><label>Entry price<input required type="number" min="0.00000001" step="any" value={entryPrice} onChange={(event) => setEntryPrice(event.target.value)}/></label><label>Stop Loss (optional)<input type="number" min="0.00000001" step="any" value={stopLoss} onChange={(event) => setStopLoss(event.target.value)}/></label><label>Take Profit (optional)<input type="number" min="0.00000001" step="any" value={takeProfit} onChange={(event) => setTakeProfit(event.target.value)}/></label></div>{create.isError && <p className="error-message">Could not open the position. Check limits, account and prices.</p>}<div className="form-actions"><button className="secondary-button" type="button" onClick={() => setShowCreate(false)}>Cancel</button><button className="primary-button compact" disabled={create.isPending || !customers.data || !instrumentId}>{create.isPending ? 'Opening…' : 'Open position'}</button></div></form></Modal>}
    {editing && <Modal title={`Edit ${editing.symbol}`} onClose={() => setEditing(null)}><form className="management-panel level-form modal-form" onSubmit={(event) => { event.preventDefault(); update.mutate(); }}>
      {manager && <div className="detail-grid">
        <label>Entry date/time<input type="datetime-local" value={editEntryAt} onChange={(event) => setEditEntryAt(event.target.value)}/></label>
        <label>Entry price (amount)<input type="number" min="0.00000001" step="any" value={editEntryPrice} onChange={(event) => setEditEntryPrice(event.target.value)}/></label>
        <label>Reference price<input type="number" min="0.00000001" step="any" value={currentPrice} onChange={(event) => setCurrentPrice(event.target.value)}/></label>
        {editing.status === 'CLOSED' && <label>Closed date/time<input type="datetime-local" value={editClosedAt} onChange={(event) => setEditClosedAt(event.target.value)}/></label>}
        {editing.status === 'CLOSED' && <label>Realized PnL (amount)<input type="number" step="any" value={editRealizedPnl} onChange={(event) => setEditRealizedPnl(event.target.value)}/></label>}
      </div>}
      <div className="detail-grid"><label>Volume<input required type="number" min="0.00000001" step="any" value={editVolume} onChange={(event) => setEditVolume(event.target.value)}/></label><label>Leverage<input required type="number" min="1" max="1000" step="any" value={editLeverage} onChange={(event) => setEditLeverage(event.target.value)}/></label><label>Stop Loss<input type="number" min="0.00000001" step="any" value={stopLoss} onChange={(event) => setStopLoss(event.target.value)}/></label><label>Take Profit<input type="number" min="0.00000001" step="any" value={takeProfit} onChange={(event) => setTakeProfit(event.target.value)}/></label></div>
      {update.isError && <p className="error-message">Could not update the position. Check the account limits.</p>}
      <button className="primary-button compact" disabled={update.isPending}>{update.isPending ? 'Saving…' : 'Save changes'}</button>
    </form></Modal>}
    {closing && <Modal title={`Close ${closing.symbol}`} onClose={() => setClosing(null)}><form className="management-panel level-form modal-form" onSubmit={(event) => { event.preventDefault(); close.mutate(); }}>
      <div className="detail-grid">
        <label>Opening date/time<input required type="datetime-local" value={closeEntryAt} onChange={(event) => { void onCloseEntryDateChange(event.target.value); }}/></label>
        <label>Closing date/time<input required type="datetime-local" value={closeClosedAt} onChange={(event) => { void onCloseDateChange(event.target.value); }}/></label>
        <label>Opening price<input required type="number" min="0.00000001" step="any" value={closeEntryPrice} onChange={(event) => setCloseEntryPrice(event.target.value)}/></label>
        <label>Close price<input required type="number" min="0.00000001" step="any" value={closePrice} onChange={(event) => setClosePrice(event.target.value)} placeholder={closePriceLoading ? 'Loading market price...' : ''}/></label>
      </div>
      <p className="subtle" style={{ marginTop: 8 }}>{closePriceLoading ? 'Fetching current market price…' : (closeEntryDateChanged ? 'Opening date changed: opening price was refreshed from market price. Closing date changes refresh close price.' : 'Prices auto-filled from market price. If you change a date, the corresponding price is refreshed.')}</p>
      <label>Reason<input required minLength={3} maxLength={500} value={closeReason} onChange={(event) => setCloseReason(event.target.value)}/></label>
      {close.isError && <p className="error-message">Could not close the position.</p>}
      <div className="form-actions"><button className="secondary-button" type="button" onClick={() => setClosing(null)}>Cancel</button><button className="primary-button compact" disabled={close.isPending || closePriceLoading}>{close.isPending ? 'Closing…' : 'Confirm close'}</button></div>
    </form></Modal>}
    {approvingId && <Modal title={`Approve ${dwRequests.find((r) => r.id === approvingId)?.type === 'DEPOSIT' ? 'Deposit' : 'Withdrawal'}`} onClose={() => setApprovingId(null)}><form className="management-panel level-form modal-form" onSubmit={(event) => { event.preventDefault(); approveDw.mutate({ id: approvingId, reason: approveReason.trim() || undefined }); }}>
      <label>Reason (optional)<input minLength={3} maxLength={500} value={approveReason} onChange={(event) => setApproveReason(event.target.value)} placeholder="Why this request is approved"/></label>
      {approveDw.isError && <p className="error-message">Could not approve the request.</p>}
      <div className="form-actions"><button className="secondary-button" type="button" onClick={() => setApprovingId(null)} disabled={approveDw.isPending}>Cancel</button><button className="primary-button compact" disabled={approveDw.isPending}>{approveDw.isPending ? 'Approving…' : 'Approve'}</button></div>
    </form></Modal>}
    {rejectingId && <Modal title={`Reject ${dwRequests.find((r) => r.id === rejectingId)?.type === 'DEPOSIT' ? 'Deposit' : 'Withdrawal'}`} onClose={() => setRejectingId(null)}><form className="management-panel level-form modal-form" onSubmit={(event) => { event.preventDefault(); rejectDw.mutate({ id: rejectingId, reason: rejectReason.trim() }); }}>
      <label required>Reason (required)<input minLength={3} maxLength={500} value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} placeholder="Why this request is rejected"/></label>
      {rejectDw.isError && <p className="error-message">Could not reject the request.</p>}
      <div className="form-actions"><button className="secondary-button" type="button" onClick={() => setRejectingId(null)} disabled={rejectDw.isPending}>Cancel</button><button className="primary-button compact" disabled={rejectDw.isPending || !rejectReason.trim()}>{rejectDw.isPending ? 'Rejecting…' : 'Reject'}</button></div>
    </form></Modal>}
    {historyPosition && <Modal title={`History · ${historyPosition.symbol}`} onClose={() => setHistoryPosition(null)}>{history.isLoading ? <p className="subtle">Loading history…</p> : history.isError ? <p className="error-message">Could not load history.</p> : history.data?.length ? <ol className="activity-timeline">{history.data.map((event) => <li key={event.id}><span className="activity-dot"/><div><div className="activity-heading"><strong>{event.action.replaceAll('.', ' · ')}</strong><small>{event.actorRole} · {new Date(event.occurredAt).toLocaleString('en-US')}</small></div><p>{Object.entries(event.details).map(([key, value]) => `${key}: ${value ?? '—'}`).join(' · ')}</p></div></li>)}</ol> : <p className="empty-note">No changes recorded.</p>}</Modal>}
  </div>;
}
