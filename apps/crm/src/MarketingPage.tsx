import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Image, Megaphone, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { api } from './auth';
import { mutationErrorMessage } from './lib';
import Modal from './Modal';

type PromoBanner = {
  id: string;
  title: string;
  subtitle: string;
  eyebrow: string;
  assetSymbol: string;
  ctaLabel: string;
  ctaUrl: string;
  imageUrl: string;
  priority: number;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
};

const emptyForm = {
  title: '',
  subtitle: '',
  eyebrow: '',
  assetSymbol: 'BTC',
  ctaLabel: 'View market',
  ctaUrl: '',
  imageUrl: '',
  priority: '0',
  active: true,
};

export default function MarketingPage() {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<PromoBanner | null>(null);
  const [form, setForm] = useState(emptyForm);

  const promos = useQuery({
    queryKey: ['promo-banners'],
    queryFn: async () => (await api.get<PromoBanner[]>('/marketing/promos')).data,
  });

  function reset() {
    setShowForm(false);
    setEditing(null);
    setForm(emptyForm);
  }

  function choose(promo: PromoBanner) {
    setEditing(promo);
    setForm({
      title: promo.title,
      subtitle: promo.subtitle,
      eyebrow: promo.eyebrow,
      assetSymbol: promo.assetSymbol,
      ctaLabel: promo.ctaLabel,
      ctaUrl: promo.ctaUrl,
      imageUrl: promo.imageUrl,
      priority: String(promo.priority),
      active: promo.active,
    });
    setShowForm(true);
  }

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        title: form.title.trim(),
        subtitle: form.subtitle.trim(),
        eyebrow: form.eyebrow.trim(),
        assetSymbol: form.assetSymbol.trim(),
        ctaLabel: form.ctaLabel.trim(),
        ctaUrl: form.ctaUrl.trim(),
        imageUrl: form.imageUrl.trim(),
        priority: Number(form.priority) || 0,
        active: form.active,
      };
      return editing
        ? (await api.patch(`/marketing/promos/${editing.id}`, body)).data
        : (await api.post('/marketing/promos', body)).data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['promo-banners'] });
      reset();
    },
  });

  const remove = useMutation({
    mutationFn: async (id: string) => (await api.delete(`/marketing/promos/${id}`)).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['promo-banners'] }),
  });

  return <div className="data-page levels-page">
    <div className="data-heading">
      <div><p className="eyebrow">PORTAL MARKETING</p><h1>Promotional banners</h1><p className="subtle">The promo is shown in the portal next to the current level and the next level's benefits. If there are no active promos, the portal uses a generic market promo.</p></div>
      <button className="primary-button compact" onClick={() => { reset(); setShowForm(true); }}><Plus size={16}/>New banner</button>
    </div>

    {showForm && <Modal title={editing ? `Edit banner: ${editing.title}` : 'New promotional banner'} onClose={reset}>
      <form className="management-panel level-form modal-form" onSubmit={(event: FormEvent) => { event.preventDefault(); save.mutate(); }}>
        <p className="subtle">The left side of the banner shows this promo. The right side is automatically filled with the customer's current level and the next level's benefits.</p>
        <label>Title<input required minLength={1} maxLength={80} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="e.g. Boost your account with BTC"/></label>
        <label>Subtitle<textarea maxLength={160} rows={2} value={form.subtitle} onChange={(event) => setForm({ ...form, subtitle: event.target.value })} placeholder="Short promo text"/></label>
        <div className="detail-grid">
          <label>Top label<input maxLength={40} value={form.eyebrow} onChange={(event) => setForm({ ...form, eyebrow: event.target.value })} placeholder="e.g. BTC PROMO"/></label>
          <label>Crypto / asset<input maxLength={16} value={form.assetSymbol} onChange={(event) => setForm({ ...form, assetSymbol: event.target.value })} placeholder="BTC"/></label>
        </div>
        <div className="detail-grid">
          <label>Button text<input maxLength={40} value={form.ctaLabel} onChange={(event) => setForm({ ...form, ctaLabel: event.target.value })} placeholder="View market"/></label>
          <label>Button link (optional)<input maxLength={500} value={form.ctaUrl} onChange={(event) => setForm({ ...form, ctaUrl: event.target.value })} placeholder="https://… or empty to go to Market"/></label>
        </div>
        <label>Banner image (optional)<input maxLength={500} value={form.imageUrl} onChange={(event) => setForm({ ...form, imageUrl: event.target.value })} placeholder="https://…/banner.png"/></label>
        <div className="detail-grid">
          <label>Priority<input type="number" min="0" max="10000" value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}/></label>
          <label className="checkbox-label"><input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })}/> Active banner</label>
        </div>
        <p className="form-help">If multiple promos are active, the portal shows the lowest priority first. The same structure supports banner images later.</p>
        {save.isError && <p className="error-message">{mutationErrorMessage(save.error, 'Could not save the banner')}</p>}
        <div className="form-actions">
          <button type="button" className="secondary-button" onClick={reset}>Cancel</button>
          <button type="submit" className="primary-button compact" disabled={save.isPending || !form.title.trim()}>{save.isPending ? 'Saving…' : editing ? 'Save changes' : 'Create banner'}</button>
        </div>
      </form>
    </Modal>}

    <section className="levels-list">
      <h2 className="panel-title">Configured banners</h2>
      {promos.isLoading ? <p className="subtle">Loading banners…</p> : promos.isError ? <p className="error-message">Could not load promotional banners.</p> : promos.data?.length ? promos.data.map((promo) => <article className="management-panel level-card promo-banner-card" key={promo.id}>
        <div className="level-card-heading">
          <span className="level-dot" style={{ background: promo.active ? '#31ad8d' : '#64748b' }}/>
          <div>
            <strong>{promo.title}</strong>
            <small>Priority {promo.priority} · {promo.active ? 'Active' : 'Inactive'}{promo.assetSymbol ? ` · ${promo.assetSymbol}` : ''}</small>
          </div>
          <button className="text-button" onClick={() => choose(promo)}><Pencil size={14}/>Edit</button>
          <button className="text-button danger" onClick={() => { if (window.confirm(`Delete banner “${promo.title}”?`)) remove.mutate(promo.id); }} disabled={remove.isPending}><Trash2 size={14}/>Delete</button>
        </div>
        {promo.eyebrow && <span className="promo-preview-eyebrow">{promo.eyebrow}</span>}
        {promo.subtitle && <p>{promo.subtitle}</p>}
        <div className="promo-preview-meta">
          {promo.ctaLabel && <span className="promo-preview-chip"><Megaphone size={13}/>{promo.ctaLabel}</span>}
          {promo.ctaUrl && <span className="promo-preview-chip"><ExternalLink size={13}/>{promo.ctaUrl}</span>}
          {promo.imageUrl && <span className="promo-preview-chip"><Image size={13}/>Image loaded</span>}
        </div>
        {promo.imageUrl && <img className="promo-preview-image" src={promo.imageUrl} alt={`Preview of ${promo.title}`}/>}
      </article>) : <div className="management-panel empty-state"><Megaphone size={22}/><strong>No banners configured</strong><span>The portal will show a generic market promo until you create one.</span></div>}
      {remove.isError && <p className="error-message">{mutationErrorMessage(remove.error, 'Could not delete the banner')}</p>}
    </section>
  </div>;
}
