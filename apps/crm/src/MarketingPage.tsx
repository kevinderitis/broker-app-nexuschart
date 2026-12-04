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
  ctaLabel: 'Ver mercado',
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
      <div><p className="eyebrow">MARKETING DEL PORTAL</p><h1>Banners promocionales</h1><p className="subtle">La promo se muestra en el portal junto al nivel actual y los beneficios del siguiente nivel. Si no hay promos activas, el portal usa una promo genérica de mercado.</p></div>
      <button className="primary-button compact" onClick={() => { reset(); setShowForm(true); }}><Plus size={16}/>Nuevo banner</button>
    </div>

    {showForm && <Modal title={editing ? `Editar banner: ${editing.title}` : 'Nuevo banner promocional'} onClose={reset}>
      <form className="management-panel level-form modal-form" onSubmit={(event: FormEvent) => { event.preventDefault(); save.mutate(); }}>
        <p className="subtle">El lado izquierdo del banner muestra esta promo. El lado derecho se completa automáticamente con el nivel actual del cliente y los beneficios del siguiente nivel.</p>
        <label>Título<input required minLength={1} maxLength={80} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Ej. Potenciá tu cuenta con BTC"/></label>
        <label>Subtítulo<textarea maxLength={160} rows={2} value={form.subtitle} onChange={(event) => setForm({ ...form, subtitle: event.target.value })} placeholder="Texto breve de la promoción"/></label>
        <div className="detail-grid">
          <label>Etiqueta superior<input maxLength={40} value={form.eyebrow} onChange={(event) => setForm({ ...form, eyebrow: event.target.value })} placeholder="Ej. PROMO BTC"/></label>
          <label>Cripto / activo<input maxLength={16} value={form.assetSymbol} onChange={(event) => setForm({ ...form, assetSymbol: event.target.value })} placeholder="BTC"/></label>
        </div>
        <div className="detail-grid">
          <label>Texto del botón<input maxLength={40} value={form.ctaLabel} onChange={(event) => setForm({ ...form, ctaLabel: event.target.value })} placeholder="Ver mercado"/></label>
          <label>Enlace del botón (opcional)<input maxLength={500} value={form.ctaUrl} onChange={(event) => setForm({ ...form, ctaUrl: event.target.value })} placeholder="https://… o vacío para ir a Market"/></label>
        </div>
        <label>Imagen del banner (opcional)<input maxLength={500} value={form.imageUrl} onChange={(event) => setForm({ ...form, imageUrl: event.target.value })} placeholder="https://…/banner.png"/></label>
        <div className="detail-grid">
          <label>Prioridad<input type="number" min="0" max="10000" value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}/></label>
          <label className="checkbox-label"><input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })}/> Banner activo</label>
        </div>
        <p className="form-help">Si hay varias promos activas, el portal muestra primero la de menor prioridad. Más adelante la misma estructura admite imágenes de banner.</p>
        {save.isError && <p className="error-message">{mutationErrorMessage(save.error, 'No se pudo guardar el banner')}</p>}
        <div className="form-actions">
          <button type="button" className="secondary-button" onClick={reset}>Cancelar</button>
          <button type="submit" className="primary-button compact" disabled={save.isPending || !form.title.trim()}>{save.isPending ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear banner'}</button>
        </div>
      </form>
    </Modal>}

    <section className="levels-list">
      <h2 className="panel-title">Banners configurados</h2>
      {promos.isLoading ? <p className="subtle">Cargando banners…</p> : promos.isError ? <p className="error-message">No se pudieron cargar los banners promocionales.</p> : promos.data?.length ? promos.data.map((promo) => <article className="management-panel level-card promo-banner-card" key={promo.id}>
        <div className="level-card-heading">
          <span className="level-dot" style={{ background: promo.active ? '#31ad8d' : '#64748b' }}/>
          <div>
            <strong>{promo.title}</strong>
            <small>Prioridad {promo.priority} · {promo.active ? 'Activo' : 'Inactivo'}{promo.assetSymbol ? ` · ${promo.assetSymbol}` : ''}</small>
          </div>
          <button className="text-button" onClick={() => choose(promo)}><Pencil size={14}/>Editar</button>
          <button className="text-button danger" onClick={() => { if (window.confirm(`¿Eliminar el banner “${promo.title}”?`)) remove.mutate(promo.id); }} disabled={remove.isPending}><Trash2 size={14}/>Eliminar</button>
        </div>
        {promo.eyebrow && <span className="promo-preview-eyebrow">{promo.eyebrow}</span>}
        {promo.subtitle && <p>{promo.subtitle}</p>}
        <div className="promo-preview-meta">
          {promo.ctaLabel && <span className="promo-preview-chip"><Megaphone size={13}/>{promo.ctaLabel}</span>}
          {promo.ctaUrl && <span className="promo-preview-chip"><ExternalLink size={13}/>{promo.ctaUrl}</span>}
          {promo.imageUrl && <span className="promo-preview-chip"><Image size={13}/>Imagen cargada</span>}
        </div>
        {promo.imageUrl && <img className="promo-preview-image" src={promo.imageUrl} alt={`Vista previa de ${promo.title}`}/>} 
      </article>) : <div className="management-panel empty-state"><Megaphone size={22}/><strong>No hay banners configurados</strong><span>El portal mostrará una promo genérica de mercado hasta que crees uno.</span></div>}
      {remove.isError && <p className="error-message">{mutationErrorMessage(remove.error, 'No se pudo eliminar el banner')}</p>}
    </section>
  </div>;
}
