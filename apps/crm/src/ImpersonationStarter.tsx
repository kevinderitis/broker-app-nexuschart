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
  { value: 15, label: '15 minutes' },
  { value: 30, label: '30 minutes' },
  { value: 60, label: '1 hour' },
  { value: 120, label: '2 hours' },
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
    onError: () => { /* error shown in the form */ },
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    // Open the window synchronously to avoid pop-up blockers; then redirect after obtaining the code.
    const win = window.open('', '_blank');
    start.mutate(win);
  }

  return <>
    <button type="button" className="secondary-button" onClick={() => setOpen(true)}>Access as customer</button>
    {open && <Modal title={`Access as customer${customerName ? `: ${customerName}` : ''}`} onClose={() => setOpen(false)}>
      <form className="management-panel level-form modal-form" onSubmit={submit}>
        <p className="subtle">A <strong>temporary session</strong> will be created. The customer's password is not known or used. The session lets you do everything the customer can do; it always identifies the administrator and is recorded with reason, start, end, duration and actions. The customer portal will open in a new tab.</p>
        <label>Reason (required)<textarea required minLength={3} maxLength={500} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. review account status reported by the customer"/></label>
        <label>Duration<select value={ttlMinutes} onChange={(event) => setTtlMinutes(Number(event.target.value))}>{TTL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
        <p className="form-help">The session allows everything the customer can do; actions are audited and attributed to the administrator.</p>
        {start.isError && <p className="error-message">{mutationErrorMessage(start.error, 'Could not start impersonation')}</p>}
        <div className="form-actions">
          <button type="button" className="secondary-button" onClick={() => setOpen(false)}>Cancel</button>
          <button type="submit" className="primary-button compact" disabled={start.isPending || reason.trim().length < 3}>{start.isPending ? 'Creating session…' : 'Access as customer'}</button>
        </div>
      </form>
    </Modal>}
  </>;
}
