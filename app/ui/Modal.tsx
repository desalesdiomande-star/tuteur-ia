"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * Fenêtre modale accessible fondée sur <dialog> : fond assombri, focus piégé par le navigateur,
 * fermeture par le bouton ou la touche Échap. Rien n'est rendu tant qu'elle est fermée.
 */
export function Modal({ open, title, description, onClose, children, size = "medium", role = "dialog" }: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  size?: "small" | "medium" | "large";
  role?: "dialog" | "alertdialog";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`modal modal-${size}`}
      role={role}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      // Échap : le navigateur annule le dialogue ; on garde la main sur l'état React.
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      {open ? <div className="modal-content">
        <header className="modal-header">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description ? <p id={descriptionId}>{description}</p> : null}
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Fermer">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </div> : null}
    </dialog>
  );
}

/** Seconde fenêtre de confirmation : rien n'est enregistré avant « Confirmer ». */
export function ConfirmDialog({ open, title, message, confirmLabel = "Confirmer", busy = false, error, onCancel, onConfirm }: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  busy?: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal open={open} title={title} description={message} onClose={() => { if (!busy) onCancel(); }} size="small" role="alertdialog">
      {error ? <p className="form-message form-error" role="alert">{error}</p> : null}
      <div className="modal-actions">
        <button type="button" className="button button-secondary" onClick={onCancel} disabled={busy}>Annuler</button>
        <button type="button" className="button button-primary" onClick={onConfirm} disabled={busy} autoFocus>{busy ? "Enregistrement…" : confirmLabel}</button>
      </div>
    </Modal>
  );
}
