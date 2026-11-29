import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';

export default function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  return <dialog ref={dialogRef} className="app-modal" aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="app-modal-header"><h2 id={titleId}>{title}</h2><button type="button" className="icon-button modal-close" aria-label="Cerrar ventana" onClick={onClose}><X size={18}/></button></div>
    <div className="app-modal-content">{children}</div>
  </dialog>;
}
