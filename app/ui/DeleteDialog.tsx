"use client";

import { useId, useImperativeHandle, useState, type ReactNode, type Ref } from "react";
import type { DialogControl } from "@/app/ui/EntityFormDialog";
import { useRouter } from "next/navigation";
import type { MutationState } from "@/app/actions/subjects";
import { ConfirmDialog } from "@/app/ui/Modal";
import { useToast } from "@/app/ui/Toast";
import { TrashIcon } from "@/app/ui/icons";

/** Vrai quand la saisie correspond exactement au texte à retaper (espaces de bord ignorés). */
export function typedConfirmationMatches(typed: string, expected: string) {
  return typed.trim() === expected.trim() && expected.trim().length > 0;
}

/**
 * Suppression (ou archivage) jamais en un clic : bouton → fenêtre qui explique les conséquences →
 * « Supprimer » (désactivé tant que le nom n'est pas retapé si `requireText` est fourni).
 * Succès : toast, liste actualisée (ou redirection). Échec : fenêtre ouverte, erreur précise.
 */
export function DeleteDialog({ title, consequences, action, triggerLabel = "Supprimer", triggerAriaLabel, triggerClassName = "button button-danger-outline button-small", confirmLabel = "Supprimer définitivement", busyLabel = "Suppression…", requireText, successMessage, redirectTo, icon = <TrashIcon />, controlRef, showTrigger = true }: {
  title: string;
  consequences: ReactNode[];
  action: () => Promise<MutationState>;
  triggerLabel?: string;
  triggerAriaLabel?: string;
  triggerClassName?: string;
  confirmLabel?: string;
  busyLabel?: string;
  /** Texte à retaper (le nom de la matière) avant de pouvoir confirmer. */
  requireText?: string;
  successMessage: string;
  redirectTo?: string;
  icon?: ReactNode;
  controlRef?: Ref<DialogControl>;
  showTrigger?: boolean;
}) {
  const router = useRouter();
  const notify = useToast();
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const openDialog = () => { setTyped(""); setError(""); setOpen(true); };
  useImperativeHandle(controlRef, () => ({ open: openDialog }));
  const allowed = requireText === undefined || typedConfirmationMatches(typed, requireText);

  async function confirm() {
    if (busy || !allowed) return;
    setBusy(true); setError("");
    try {
      const result = await action();
      if (result.error) { setError(result.error); notify("error", result.error); return; }
      setOpen(false);
      notify("success", result.success ?? successMessage);
      if (redirectTo) router.push(redirectTo);
      else router.refresh();
    } catch {
      const message = "L’opération a échoué (connexion interrompue ?). Rien n’a été supprimé : réessayez.";
      setError(message); notify("error", message);
    } finally { setBusy(false); }
  }

  return <>
    {showTrigger ? <button type="button" className={triggerClassName} aria-label={triggerAriaLabel} aria-haspopup="dialog" onClick={openDialog}>{icon}{triggerLabel}</button> : null}
    <ConfirmDialog
      open={open}
      title={title}
      tone="danger"
      confirmLabel={confirmLabel}
      busyLabel={busyLabel}
      busy={busy}
      confirmDisabled={!allowed}
      error={error}
      onCancel={() => setOpen(false)}
      onConfirm={() => void confirm()}
    >
      <ul className="consequence-list">{consequences.map((line, index) => <li key={index}>{line}</li>)}</ul>
      {requireText !== undefined ? <label className="field" htmlFor={inputId}>
        <span>Pour confirmer, tapez le nom de la matière : <strong className="typed-name">{requireText}</strong></span>
        <input id={inputId} value={typed} autoComplete="off" autoFocus onChange={(event) => setTyped(event.currentTarget.value)}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void confirm(); } }} />
      </label> : null}
    </ConfirmDialog>
  </>;
}
