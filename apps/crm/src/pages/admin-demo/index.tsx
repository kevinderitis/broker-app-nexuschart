import { useEffect, useState } from 'react';
import { api } from '../../auth';
import Modal from '../../Modal';

type DemoLink = { id: string; kind: 'CRM' | 'PORTAL'; active: boolean; lastUsedAt?: string | null; revokedAt?: string | null; rotatedAt?: string | null; exchangeCount: number };
type DemoRow = {
  id: string; name: string; status: string; durationMinutes: number;
  activatedAt?: string | null; expiresAt?: string | null; createdAt: string;
  links: DemoLink[];
  participants: { total: number; active: number; lastSeenAt?: string | null };
};
type FreshLink = { kind: 'CRM' | 'PORTAL'; url: string; linkId?: string };

export default function AdminDemoPage() {
  const [demos, setDemos] = useState<DemoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(120);
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [freshLinks, setFreshLinks] = useState<Record<string, FreshLink[]>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function load() {
    try {
      setLoading(true);
      const res = await api.get('/demo/admin/sessions');
      setDemos(res.data.items ?? []);
      setError(null);
    } catch (e: any) {
      setError(e?.response?.data?.message || 'No se pudieron cargar los demos');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); } catch { window.prompt('Copiá el link:', text); }
  }

  const selected = demos.find((d) => d.id === selectedId) || null;

  async function createDemo() {
    if (!name.trim()) return;
    try {
      setCreating(true); setError(null);
      const res = await api.post('/demo/admin/sessions', { name: name.trim(), durationMinutes });
      const data = res.data;
      const demoId = data.session?.id || data.id;
      const links = (data.links || []).map((l: any) => ({ kind: l.kind as 'CRM' | 'PORTAL', url: l.url as string, linkId: l.id || l.link?.id }));
      setName('');
      await load();
      if (demoId) {
        setFreshLinks((prev) => ({ ...prev, [demoId]: links }));
        setSelectedId(demoId);
      }
    } catch (e: any) {
      setError(e?.response?.data?.message || 'No se pudo crear el demo');
    } finally { setCreating(false); }
  }

  async function rotateAndCopy(demoId: string, linkId: string, kind: 'CRM' | 'PORTAL') {
    try {
      setBusy(linkId); setError(null);
      const res = await api.post(`/demo/admin/sessions/${demoId}/links/${linkId}/rotate`, {});
      const url = res.data?.url;
      if (url) {
        setFreshLinks((prev) => {
          const existing = (prev[demoId] || []).filter((l) => l.kind !== kind);
          return { ...prev, [demoId]: [...existing, { kind, url, linkId }] };
        });
        await copy(url);
      }
      await load();
    } catch (e: any) { setError(e?.response?.data?.message || 'No se pudo rotar el link'); }
    finally { setBusy(null); }
  }

  async function revokeLink(demoId: string, linkId: string, kind: string) {
    if (!confirm(`Revocar el link ${kind} de este demo?`)) return;
    try { setBusy(linkId); await api.post(`/demo/admin/sessions/${demoId}/links/${linkId}/revoke`, {}); await load(); }
    catch (e: any) { setError(e?.response?.data?.message || 'No se pudo revocar el link'); }
    finally { setBusy(null); }
  }

  async function revokeDemo(demoId: string) {
    if (!confirm('Revocar todo el demo? Se invalidan links y sesiones.')) return;
    try { setBusy(demoId); await api.post(`/demo/admin/sessions/${demoId}/revoke`, {}); await load(); }
    catch (e: any) { setError(e?.response?.data?.message || 'No se pudo revocar el demo'); }
    finally { setBusy(null); }
  }

  async function extend(demoId: string, minutes: number) {
    try { setBusy(demoId + ':' + minutes); await api.patch(`/demo/admin/sessions/${demoId}/extend`, { minutes }); await load(); }
    catch (e: any) { setError(e?.response?.data?.message || 'No se pudo extender el demo'); }
    finally { setBusy(null); }
  }

  function remainingLabel(demo: DemoRow) {
    const now = Date.now();
    const expiresAt = demo.expiresAt ? new Date(demo.expiresAt).getTime() : null;
    const remaining = expiresAt ? Math.max(0, Math.floor((expiresAt - now) / 1000)) : 0;
    const mm = Math.floor(remaining / 60);
    const ss = remaining % 60;
    return `${mm}:${String(ss).padStart(2, '0')}`;
  }

  return <div className="data-page">
    <div className="data-heading">
      <div>
        <p className="eyebrow">ADMIN</p>
        <h1>Demo environments</h1>
        <p className="subtle">Entornos demo aislados con links reutilizables para CRM y Portal. Hacé click en una sesión para ver/gestionar sus links.</p>
      </div>
      <button className="secondary-button" onClick={() => void load()} disabled={loading}>Refresh</button>
    </div>

    <section className="management-panel">
      <div className="panel-header"><div><p className="eyebrow">NEW DEMO</p><h2>Crear sesión demo</h2></div></div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 6 }}>
          <span className="subtle">Nombre</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Demo cliente X" style={{ height: 40, borderRadius: 7, border: '1px solid #2a2e39', background: '#1e222d', color: '#e8edf6', padding: '0 12px', minWidth: 240 }} />
        </label>
        <label style={{ display: 'grid', gap: 6 }}>
          <span className="subtle">Duración (min)</span>
          <input type="number" min={1} max={1440} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value || 120))} style={{ height: 40, borderRadius: 7, border: '1px solid #2a2e39', background: '#1e222d', color: '#e8edf6', padding: '0 12px', width: 140 }} />
        </label>
        <button className="primary-button" style={{ width: 'auto', padding: '0 18px' }} onClick={() => void createDemo()} disabled={creating || !name.trim()}>
          {creating ? 'Creando demo…' : '+ CREATE NEW DEMO'}
        </button>
      </div>
      {creating && <p className="subtle" style={{ marginTop: 10 }}>Creando entorno demo (seed de datos). Puede tardar unos segundos…</p>}
      {error && <p className="error-message" style={{ marginTop: 10 }}>{error}</p>}
    </section>

    <section className="management-panel">
      <div className="panel-header"><div><p className="eyebrow">SESSIONS</p><h2>Sesiones demo</h2></div></div>
      {loading ? <p className="subtle">Cargando demos…</p> : demos.length === 0 ? <div className="empty-state"><strong>No hay demos</strong><span>Creá uno para generar los links de CRM y Portal.</span></div> : (
        <div style={{ display: 'grid', gap: 10 }}>
          {demos.map((demo) => {
            const isExpired = demo.expiresAt ? new Date(demo.expiresAt).getTime() <= Date.now() : false;
            return (
              <button key={demo.id} type="button" onClick={() => setSelectedId(demo.id)} style={{ textAlign: 'left', border: '1px solid #2a2e39', background: '#131722', borderRadius: 8, padding: 14, cursor: 'pointer', color: 'inherit' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ display: 'block', color: '#dce4ee' }}>{demo.name}</strong>
                    <span className="subtle">Creado {new Date(demo.createdAt).toLocaleString()}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span className={`state-pill ${demo.status === 'ACTIVE' ? 'active' : demo.status === 'PENDING' ? 'pending' : demo.status === 'EXPIRED' ? 'suspended' : 'closed'}`}>{demo.status}</span>
                    <span className="subtle">Restante: {remainingLabel(demo)}</span>
                    <span className="subtle">Participantes: {demo.participants?.active ?? 0}/{demo.participants?.total ?? 0}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>

    {selected && (
      <Modal title={`Demo: ${selected.name}`} onClose={() => setSelectedId(null)}>
        <div style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className={`state-pill ${selected.status === 'ACTIVE' ? 'active' : selected.status === 'PENDING' ? 'pending' : selected.status === 'EXPIRED' ? 'suspended' : 'closed'}`}>{selected.status}</span>
            <span className="subtle">Restante: {remainingLabel(selected)}</span>
            <span className="subtle">CRM: {selected.participants?.total ?? 0} sesiones</span>
          </div>

          <div>
            <p className="eyebrow">LINKS</p>
            <p className="subtle" style={{ marginTop: 4 }}>Los links son reutilizables. El token completo solo se muestra al crear o al rotar (se copia automáticamente al rotar).</p>
            <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
              {(['CRM', 'PORTAL'] as const).map((kind) => {
                const link = selected.links.find((l) => l.kind === kind);
                const fresh = (freshLinks[selected.id] || []).find((l) => l.kind === kind);
                return (
                  <div key={kind} style={{ border: '1px solid #2a2e39', borderRadius: 8, padding: 12, display: 'grid', gap: 8 }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span className={`state-pill ${kind === 'CRM' ? 'active' : 'pending'}`}>{kind}</span>
                      <span className="subtle">{link?.active ? 'activo' : 'revocado/no disponible'} · usos {link?.exchangeCount ?? 0}</span>
                    </div>
                    {fresh?.url && (
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <input readOnly value={fresh.url} style={{ flex: 1, minWidth: 220, height: 38, borderRadius: 7, border: '1px solid #2a2e39', background: '#1e222d', color: '#e8edf6', padding: '0 12px' }} />
                        <button className="secondary-button" onClick={() => void copy(fresh.url)}>Copiar link</button>
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {link && <button className="secondary-button" disabled={busy === link.id || (selected.status !== 'ACTIVE' && selected.status !== 'PENDING')} onClick={() => void rotateAndCopy(selected.id, link.id, kind)}>Rotar y copiar</button>}
                      {link && <button className="text-button danger" disabled={busy === link.id || !link.active} onClick={() => void revokeLink(selected.id, link.id, kind)}>Revocar link</button>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="secondary-button" disabled={busy === selected.id + ':60' || selected.status !== 'ACTIVE'} onClick={() => void extend(selected.id, 60)}>+60 min</button>
            <button className="text-button danger" disabled={busy === selected.id || (selected.status !== 'ACTIVE' && selected.status !== 'PENDING')} onClick={() => void revokeDemo(selected.id)}>Revocar demo</button>
          </div>
        </div>
      </Modal>
    )}
  </div>;
}
