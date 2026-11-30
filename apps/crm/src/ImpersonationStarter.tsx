import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from './auth';
import Modal from './Modal';
import { mutationErrorMessage } from './lib';

export type ImpersonationSessionView = {
  id: string;
  status: 'ACTIVE' | 'ENDED' | 'EXPIRED';
  readOnly: boolean;
  reason: string;
  startedAt: string;
  expiresAt: string;
  endedAt: string | null;
  endReason: string | null;
  durationMinutes: number;
  actionCount: number;
  lastActionAt: string | null;
  admin: { id: string; email: string; firstName: string | null; lastName: string | null; role: string } | null;
  customer: { id: string; email: string; firstName: string | null; lastName: string | null; status: string | null } | null;
};

export type StartImpersonationResponse = {
  session: ImpersonationSessionView;
  handoffCode: string;
  handoffExpiresAt: string;
  portalUrl: string;
};

const TTL_OPTIONS = [
  { value: 15, label: '15 minutos' },
  { value: 30, label: '30 minutos' },
  { value: 60, label: '1 hora' },
  { value: 120, label: '2 horas' },
];

export default function ImpersonationStarter({ customerId, customerName }: { customerId: string; customerName?: string }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [ttlMinutes, setTtlMinutes] = useState(30);

  const start = useMutation({
    mutationFn: async (win: Window | null) => {
      const { data } = await api.post<StartImpersonationResponse>('/impersonation/sessions', { customerId, reason: reason.trim(), ttlMinutes });
      return { win, data };
    },
    onSuccess: ({ win, data }) => {
      const url = `${data.portalUrl.replace(/\/$/, '')}/?impersonation=${encodeURIComponent(data.handoffCode)}`;
      if (win) win.location.href = url;
      else window.open(url, '_blank', 'noopener,noreferrer');
      setOpen(false);
      setReason('');
      setTtlMinutes(30);
      void queryClient.invalidateQueries({ queryKey: ['impersonation-sessions'] });
    },
    onError: () => { /* error mostrado en el formulario */ },
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    // Abrir la ventana sincrónicamente para evitar bloqueos de pop-up; luego redirigir tras obtener el código.
    const win = window.open('', '_blank');
    start.mutate(win);
  }

  return <>
    <button type="button" className="secondary-button" onClick={() => setOpen(true)}>Acceder como cliente</button>
    {open && <Modal title={`Acceder como cliente${customerName ? `: ${customerName}` : ''}`} onClose={() => setOpen(false)}>
      <form className="management-panel level-form modal-form" onSubmit={submit}>
        <p className="subtle">Se creará una <strong>sesión temporal</strong>. No se conoce ni se usa la contraseña del cliente. El acceso permite hacer todo lo que ese cliente puede hacer; la sesión siempre identifica al administrador y queda registrada con motivo, inicio, fin, duración y acciones. Se abrirá el portal del cliente en una pestaña nueva.</p>
        <label>Motivo (obligatorio)<textarea required minLength={3} maxLength={500} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Ej.: revisar estado de cuenta reportado por el cliente"/></label>
        <label>Duración<select value={ttlMinutes} onChange={(event) => setTtlMinutes(Number(event.target.value))}>{TTL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
        <p className="form-help">La sesión permite todo lo que el cliente puede hacer; las acciones quedan auditadas y atribuidas al administrador.</p>
        {start.isError && <p className="error-message">{mutationErrorMessage(start.error, 'No se pudo iniciar la impersonación')}</p>}
        <div className="form-actions">
          <button type="button" className="secondary-button" onClick={() => setOpen(false)}>Cancelar</button>
          <button type="submit" className="primary-button compact" disabled={start.isPending || reason.trim().length < 3}>{start.isPending ? 'Creando sesión…' : 'Acceder como cliente'}</button>
        </div>
      </form>
    </Modal>}
  </>;
}
