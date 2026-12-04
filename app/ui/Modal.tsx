"use client";

import { useEffect, useId, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

/**
 * Fenêtre modale (PC) / panneau qui monte du bas (smartphone, ≤ 560 px, en CSS), fondée sur <dialog> :
 * - aria-modal, titre annoncé (aria-labelledby), description (aria-describedby) ;
 * - focus piégé (fond inerte + boucle Tab / Maj+Tab), retour du focus au bouton d'origine à la fermeture ;
 * - fermeture par le bouton, Échap ou un clic à l'extérieur (fond assombri).
 * Le contenu n'est rendu que lorsque la fenêtre est ouverte.
 */
export function Modal({ open, title, description, onClose, children, size = "medium", role = "dialog", footer }: {
  open: boolean;
  title: string;
  description?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  size?: "small" | "medium" | "large";
  role?: "dialog" | "alertdialog";
  /** Barre d'actions fixée en bas de la fenêtre. */
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const pressedOnBackdrop = useRef(false);
  const openRef = useRef(open);
  const onCloseRef = useRef(onClose);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    openRef.current = open;
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
    }
    if (!open && dialog.open) {
      dialog.close();
      const target = returnFocus.current;
      if (target?.isConnected) target.focus();
    }
  }, [open]);

  // Fermeture à la destruction du composant : rendre le focus.
  useEffect(() => () => {
    const target = returnFocus.current;
    if (openRef.current && target?.isConnected) target.focus();
  }, []);

  function trapFocus(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab") return;
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => item.offsetParent !== null || item === document.activeElement);
    if (!items.length) return;
    const first = items[0]!;
    const last = items.at(-1)!;
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  return (
    <dialog
      ref={ref}
      className={`modal modal-${size}`}
      role={role}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      // Échap : le navigateur annule le dialogue ; on garde la main sur l'état React.
      onCancel={(event) => { event.preventDefault(); onCloseRef.current(); }}
      // Fermeture forcée par le navigateur (Échap répété) : l'état React suit.
      onClose={() => { if (openRef.current) onCloseRef.current(); }}
      onKeyDown={trapFocus}
      onMouseDown={(event: MouseEvent<HTMLDialogElement>) => { pressedOnBackdrop.current = event.target === event.currentTarget; }}
      onClick={(event: MouseEvent<HTMLDialogElement>) => {
        // Clic à l'extérieur : le fond appartient au <dialog> lui-même, pas à son contenu.
        if (event.target === event.currentTarget && pressedOnBackdrop.current) onCloseRef.current();
        pressedOnBackdrop.current = false;
      }}
    >
      {open ? <div className="modal-content">
        <header className="modal-header">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description ? <div className="modal-description" id={descriptionId}>{description}</div> : null}
          </div>
          <button type="button" className="modal-close" onClick={() => onCloseRef.current()} aria-label="Fermer">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div> : null}
    </dialog>
  );
}

/**
 * Fenêtre de confirmation (modification, abandon, suppression) : rien n'est fait avant « Confirmer ».
 * `confirmDisabled` sert par exemple à exiger la saisie du nom avant une suppression.
 */
export function ConfirmDialog({ open, title, message, children, confirmLabel = "Confirmer", cancelLabel = "Annuler", busyLabel = "Enregistrement…", busy = false, confirmDisabled = false, tone = "default", error, onCancel, onConfirm }: {
  open: boolean;
  title: string;
  message?: ReactNode;
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  busyLabel?: string;
  busy?: boolean;
  confirmDisabled?: boolean;
  tone?: "default" | "danger";
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal open={open} title={title} description={message} onClose={() => { if (!busy) onCancel(); }} size="small" role="alertdialog"
      footer={<div className="modal-actions">
        <button type="button" className="button button-secondary" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
        <button type="button" className={`button ${tone === "danger" ? "button-danger" : "button-primary"}`} onClick={onConfirm} disabled={busy || confirmDisabled} aria-busy={busy} autoFocus={!children}>
          {busy ? busyLabel : confirmLabel}
        </button>
      </div>}>
      {children}
      {error ? <p className="form-message form-error" role="alert">{error}</p> : null}
    </Modal>
  );
}
