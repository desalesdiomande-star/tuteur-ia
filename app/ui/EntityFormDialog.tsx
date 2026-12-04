"use client";

import { useEffect, useReducer, useRef, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { MutationState } from "@/app/actions/subjects";
import { ConfirmDialog, Modal } from "@/app/ui/Modal";
import { flowReducer, initialFlow } from "@/app/ui/entity-form-flow";

type Action = (state: MutationState, formData: FormData) => Promise<MutationState>;

export const EDIT_CONFIRM_TITLE = "Confirmer les modifications ?";
export const EDIT_CONFIRM_MESSAGE = "Vous êtes sur le point de modifier les informations de cet élément. Voulez-vous réellement enregistrer ces changements ?";

/**
 * Bouton + formulaire en fenêtre modale (ajout ou modification), déroulé dans `entity-form-flow.ts`.
 * - Ajout : « Enregistrer » envoie directement.
 * - Modification : « Enregistrer les modifications » ouvre une confirmation ; rien n'est envoyé avant « Confirmer ».
 *   « Annuler » revient au formulaire, saisie conservée.
 * Succès : fenêtres fermées, message de succès, page actualisée. Échec : saisie conservée, erreur affichée.
 */
export function EntityFormDialog({ mode, triggerLabel, triggerClassName = "button button-secondary", triggerIcon, title, description, action, hidden, children, successMessage }: {
  mode: "create" | "edit";
  triggerLabel: string;
  triggerClassName?: string;
  triggerIcon?: ReactNode;
  title: string;
  description?: string;
  action: Action;
  /** Champs cachés (identifiants). */
  hidden?: Record<string, string>;
  /** Champs du formulaire, non contrôlés, préremplis avec defaultValue. */
  children: ReactNode;
  successMessage?: string;
}) {
  const router = useRouter();
  const [flow, dispatch] = useReducer(flowReducer, initialFlow);
  const pending = useRef<FormData | null>(null);
  const saving = flow.phase === "saving";

  useEffect(() => {
    if (!flow.success) return;
    const timer = setTimeout(() => dispatch({ type: "dismiss-success" }), 4_000);
    return () => clearTimeout(timer);
  }, [flow.success]);

  // L'envoi au serveur part uniquement en phase « saving » (après « Confirmer » pour une modification).
  useEffect(() => {
    if (!saving || !pending.current) return;
    const formData = pending.current;
    let cancelled = false;
    void (async () => {
      try {
        const result = await action({}, formData);
        if (cancelled) return;
        if (result.error) dispatch({ type: "failed", message: result.error });
        else {
          pending.current = null;
          dispatch({ type: "saved", message: result.success ?? successMessage ?? "Enregistré." });
          router.refresh();
        }
      } catch {
        if (!cancelled) dispatch({ type: "failed", message: "L’enregistrement a échoué (connexion interrompue ?). Vos saisies sont conservées : réessayez." });
      }
    })();
    return () => { cancelled = true; };
  }, [saving, action, router, successMessage]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    pending.current = new FormData(event.currentTarget);
    dispatch({ type: "submit", mode });
  }

  const formOpen = flow.phase !== "closed";
  return <>
    <button type="button" className={triggerClassName} onClick={() => dispatch({ type: "open" })}>{triggerIcon}{triggerLabel}</button>
    <Modal open={formOpen} title={title} description={description} onClose={() => dispatch({ type: "close" })}>
      <form className="form-stack modal-form" onSubmit={submit}>
        {Object.entries(hidden ?? {}).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <fieldset className="modal-fieldset" disabled={saving}>{children}</fieldset>
        {flow.error ? <p className="form-message form-error" role="alert">{flow.error}</p> : null}
        <div className="modal-actions">
          <button type="button" className="button button-secondary" onClick={() => dispatch({ type: "close" })} disabled={saving}>Annuler</button>
          <button type="submit" className="button button-primary" disabled={saving}>{saving && mode === "create" ? "Enregistrement…" : mode === "edit" ? "Enregistrer les modifications" : "Enregistrer"}</button>
        </div>
      </form>
    </Modal>
    <ConfirmDialog
      open={flow.phase === "confirm" || (saving && mode === "edit")}
      title={EDIT_CONFIRM_TITLE}
      message={EDIT_CONFIRM_MESSAGE}
      busy={saving}
      onCancel={() => dispatch({ type: "cancel-confirm" })}
      onConfirm={() => dispatch({ type: "confirm" })}
    />
    {flow.success ? <p className="toast" role="status">{flow.success}</p> : null}
  </>;
}
