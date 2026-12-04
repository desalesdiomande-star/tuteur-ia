"use client";

import { createContext, useContext, useEffect, useId, useImperativeHandle, useReducer, useRef, useState, type FormEvent, type ReactNode, type Ref } from "react";
import { useRouter } from "next/navigation";
import type { MutationState } from "@/app/actions/subjects";
import { ConfirmDialog, Modal } from "@/app/ui/Modal";
import { useToast } from "@/app/ui/Toast";
import { diffSnapshots, displayValue, flowReducer, initialFlow, type FieldChange, type FieldErrors, type FieldSnapshot } from "@/app/ui/entity-form-flow";

/** Ouverture d'une fenêtre depuis l'extérieur (menu « ⋯ »). */
export type DialogControl = { open: () => void };

export type FormAction = (state: MutationState, formData: FormData) => Promise<MutationState>;

export const EDIT_CONFIRM_TITLE = "Confirmer les modifications ?";
export const EDIT_CONFIRM_MESSAGE = "Vous êtes sur le point de modifier les informations de cet élément. Voulez-vous réellement enregistrer ces changements ?";
export const DISCARD_TITLE = "Abandonner les modifications ?";

const FieldErrorsContext = createContext<{ errors: FieldErrors; formId: string }>({ errors: {}, formId: "" });

/** Message d'erreur affiché sous le champ concerné (renvoyé par la validation Zod du serveur). */
export function FieldError({ name }: { name: string }) {
  const { errors, formId } = useContext(FieldErrorsContext);
  const message = errors[name];
  return message ? <p className="field-error" id={`${formId}-${name}-error`} role="alert">{message}</p> : null;
}

/**
 * Lecture des champs du formulaire porteurs d'un `data-label` (les champs cachés sont ignorés).
 * Liste déroulante : texte de l'option ; cases à cocher d'un même nom : `data-display` des cases cochées.
 */
function readSnapshot(form: HTMLFormElement): FieldSnapshot {
  const snapshot: FieldSnapshot = {};
  const groups = new Map<string, { label: string; values: string[] }>();
  for (const element of Array.from(form.elements)) {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement)) continue;
    const label = element.dataset.label;
    if (!label || !element.name) continue;
    if (element instanceof HTMLInputElement && element.type === "checkbox") {
      const group = groups.get(element.name) ?? { label, values: [] };
      if (element.checked) group.values.push(element.dataset.display ?? element.value);
      groups.set(element.name, group);
      continue;
    }
    snapshot[element.name] = {
      label,
      value: element instanceof HTMLSelectElement ? (element.value ? element.selectedOptions[0]?.text ?? element.value : "") : element.value,
    };
  }
  for (const [name, group] of groups) snapshot[name] = { label: group.label, value: [...group.values].sort().join(", ") };
  return snapshot;
}

/**
 * Bouton + formulaire en fenêtre modale (ajout ou modification). Déroulé pur : `entity-form-flow.ts`.
 * - Ajout : « Enregistrer » envoie directement.
 * - Modification : « Enregistrer les modifications » est désactivé tant que rien n'a changé ; il ouvre un
 *   récapitulatif (ancienne valeur → nouvelle valeur, champs modifiés seulement) avec « Revenir » / « Confirmer ».
 * - Fermeture avec des changements non enregistrés : « Abandonner les modifications ? ».
 * - Succès : fenêtres fermées, toast, liste actualisée sans recharger la page. Échec : saisie conservée,
 *   erreurs sous les champs, toast d'erreur. Bouton en chargement pendant l'envoi (pas de double envoi).
 */
export function EntityFormDialog({ mode, triggerLabel, triggerClassName = "button button-secondary", triggerIcon, triggerAriaLabel, title, description, action, hidden, children, successMessage, size, controlRef, showTrigger = true }: {
  mode: "create" | "edit";
  triggerLabel: string;
  triggerClassName?: string;
  triggerIcon?: ReactNode;
  triggerAriaLabel?: string;
  title: string;
  description?: string;
  action: FormAction;
  /** Champs cachés (identifiants). */
  hidden?: Record<string, string>;
  /** Champs non contrôlés, préremplis avec defaultValue, avec un `data-label` pour le récapitulatif. */
  children: ReactNode;
  successMessage?: string;
  size?: "small" | "medium" | "large";
  /** Pilotage externe : `controlRef.current.open()`. */
  controlRef?: Ref<DialogControl>;
  /** false : pas de bouton (ouverture par un menu). */
  showTrigger?: boolean;
}) {
  const router = useRouter();
  const notify = useToast();
  const formId = useId();
  const [flow, dispatch] = useReducer(flowReducer, initialFlow);
  const [changes, setChanges] = useState<FieldChange[]>([]);
  const initial = useRef<FieldSnapshot>({});
  const form = useRef<HTMLFormElement | null>(null);
  const pending = useRef<FormData | null>(null);
  const openDialog = () => { setChanges([]); dispatch({ type: "open" }); };
  useImperativeHandle(controlRef, () => ({ open: openDialog }));
  const saving = flow.phase === "saving";
  // Action et messages lus dans une ref : un nouveau rendu pendant l'envoi ne relance jamais l'enregistrement.
  const latest = useRef({ action, successMessage, notify, router });
  useEffect(() => { latest.current = { action, successMessage, notify, router }; });

  // L'envoi au serveur part uniquement en phase « saving » (après « Confirmer » pour une modification),
  // une seule fois : les données en attente sont consommées avant l'appel.
  useEffect(() => {
    if (!saving || !pending.current) return;
    const formData = pending.current;
    pending.current = null;
    const { action, successMessage, notify, router } = latest.current;
    void (async () => {
      try {
        const result = await action({}, formData);
        if (result.error) {
          dispatch({ type: "failed", message: result.error, fieldErrors: result.fieldErrors });
          notify("error", result.error);
        } else {
          dispatch({ type: "saved" });
          notify("success", result.success ?? successMessage ?? "Enregistré.");
          router.refresh();
        }
      } catch {
        const message = "L’enregistrement a échoué (connexion interrompue ?). Vos saisies sont conservées : réessayez.";
        dispatch({ type: "failed", message });
        notify("error", message);
      }
    })();
  }, [saving]);

  // Après un échec, focus sur le premier champ en erreur.
  useEffect(() => {
    const first = Object.keys(flow.fieldErrors)[0];
    if (first) form.current?.querySelector<HTMLElement>(`[name="${CSS.escape(first)}"]`)?.focus();
  }, [flow.fieldErrors]);

  function attachForm(node: HTMLFormElement | null) {
    form.current = node;
    if (node) initial.current = readSnapshot(node);
  }

  function refreshChanges() {
    if (form.current) setChanges(diffSnapshots(initial.current, readSnapshot(form.current)));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const diff = diffSnapshots(initial.current, readSnapshot(event.currentTarget));
    setChanges(diff);
    pending.current = new FormData(event.currentTarget);
    dispatch({ type: "submit", mode, changeCount: diff.length });
  }

  const requestClose = () => dispatch({ type: "request-close", dirty: changes.length > 0 });
  const showGeneralError = flow.error && !Object.keys(flow.fieldErrors).length;
  const submitLabel = saving ? "Enregistrement…" : mode === "edit" ? "Enregistrer les modifications" : "Enregistrer";

  return <>
    {showTrigger ? <button type="button" className={triggerClassName} aria-label={triggerAriaLabel} aria-haspopup="dialog"
      onClick={openDialog}>{triggerIcon}{triggerLabel}</button> : null}
    <Modal open={flow.phase !== "closed"} title={title} description={description} onClose={() => { if (!saving) requestClose(); }} size={size}
      footer={<div className="modal-actions">
        <button type="button" className="button button-secondary" onClick={requestClose} disabled={saving}>Annuler</button>
        <button type="submit" form={formId} className="button button-primary" disabled={saving || (mode === "edit" && !changes.length)} aria-busy={saving}>{submitLabel}</button>
      </div>}>
      <FieldErrorsContext.Provider value={{ errors: flow.fieldErrors, formId }}>
        <form id={formId} ref={attachForm} className="form-stack modal-form" onSubmit={submit} onChange={refreshChanges}>
          {Object.entries(hidden ?? {}).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
          <fieldset className="modal-fieldset" disabled={saving}>{children}</fieldset>
          {mode === "edit" && !changes.length && !flow.error ? <p className="form-hint">Modifiez au moins un champ pour pouvoir enregistrer.</p> : null}
          {showGeneralError ? <p className="form-message form-error" role="alert">{flow.error}</p> : null}
        </form>
      </FieldErrorsContext.Provider>
    </Modal>
    <ConfirmDialog
      open={mode === "edit" && (flow.phase === "review" || saving)}
      title={EDIT_CONFIRM_TITLE}
      message={EDIT_CONFIRM_MESSAGE}
      cancelLabel="Revenir"
      busy={saving}
      onCancel={() => dispatch({ type: "back" })}
      onConfirm={() => dispatch({ type: "confirm" })}
    >
      <ChangeSummary changes={changes} />
    </ConfirmDialog>
    <ConfirmDialog
      open={flow.phase === "discard"}
      title={DISCARD_TITLE}
      message="Les changements que vous avez saisis ne seront pas enregistrés."
      cancelLabel="Continuer la saisie"
      confirmLabel="Abandonner"
      tone="danger"
      onCancel={() => dispatch({ type: "discard-cancel" })}
      onConfirm={() => dispatch({ type: "discard-confirm" })}
    />
  </>;
}

/** Récapitulatif : uniquement les champs modifiés, ancienne valeur → nouvelle valeur. */
export function ChangeSummary({ changes }: { changes: FieldChange[] }) {
  return <dl className="change-summary">
    {changes.map((change) => <div className="change-row" key={change.name}>
      <dt>{change.label}</dt>
      <dd>
        <span className="change-before"><span className="visually-hidden">Ancienne valeur : </span>{displayValue(change.before)}</span>
        <svg className="change-arrow" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
        <span className="change-after"><span className="visually-hidden">Nouvelle valeur : </span>{displayValue(change.after)}</span>
      </dd>
    </div>)}
  </dl>;
}
