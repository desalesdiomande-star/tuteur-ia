/**
 * Déroulé d'un formulaire en fenêtre modale (pur, testable sans navigateur).
 *
 * closed → form → saving → closed                      (ajout)
 * closed → form → review → saving → closed             (modification : récapitulatif ancien → nouveau)
 * form → discard → closed | form                       (fermeture avec des changements non enregistrés)
 * saving → form (erreur, saisie conservée)
 *
 * Règles : en modification, l'enregistrement ne démarre JAMAIS sans « confirm » depuis le récapitulatif,
 * et jamais sans au moins un champ modifié. Aucune fermeture pendant l'envoi (pas de double envoi).
 */
export type FlowMode = "create" | "edit";
export type FlowPhase = "closed" | "form" | "review" | "discard" | "saving";
export type FieldErrors = Record<string, string>;
export type FlowState = { phase: FlowPhase; error: string; fieldErrors: FieldErrors };
export type FlowEvent =
  | { type: "open" }
  | { type: "request-close"; dirty: boolean }
  | { type: "discard-cancel" }
  | { type: "discard-confirm" }
  | { type: "submit"; mode: FlowMode; changeCount: number }
  | { type: "back" }
  | { type: "confirm" }
  | { type: "saved" }
  | { type: "failed"; message: string; fieldErrors?: FieldErrors };

export const initialFlow: FlowState = { phase: "closed", error: "", fieldErrors: {} };
export const NO_CHANGE_MESSAGE = "Aucune modification à enregistrer.";

export function flowReducer(state: FlowState, event: FlowEvent): FlowState {
  switch (event.type) {
    case "open": return state.phase === "closed" ? { phase: "form", error: "", fieldErrors: {} } : state;
    case "request-close":
      if (state.phase !== "form") return state;
      return event.dirty ? { ...state, phase: "discard" } : initialFlow;
    case "discard-cancel": return state.phase === "discard" ? { ...state, phase: "form" } : state;
    case "discard-confirm": return state.phase === "discard" ? initialFlow : state;
    case "submit":
      if (state.phase !== "form") return state;
      if (event.mode === "create") return { phase: "saving", error: "", fieldErrors: {} };
      return event.changeCount > 0
        ? { phase: "review", error: "", fieldErrors: {} }
        : { ...state, error: NO_CHANGE_MESSAGE };
    // « Revenir » : retour au formulaire, saisie conservée, rien d'enregistré.
    case "back": return state.phase === "review" ? { ...state, phase: "form" } : state;
    case "confirm": return state.phase === "review" ? { ...state, phase: "saving" } : state;
    case "saved": return state.phase === "saving" ? initialFlow : state;
    // Échec : le formulaire reste ouvert (saisie conservée), erreurs sous les champs concernés.
    case "failed": return state.phase === "saving" ? { phase: "form", error: event.message, fieldErrors: event.fieldErrors ?? {} } : state;
  }
}

/** L'enregistrement est lancé exactement quand on entre dans la phase « saving ». */
export function startsSaving(before: FlowState, after: FlowState) {
  return before.phase !== "saving" && after.phase === "saving";
}

/** Valeurs lisibles d'un formulaire : nom du champ → libellé et valeur affichée. */
export type FieldSnapshot = Record<string, { label: string; value: string }>;
export type FieldChange = { name: string; label: string; before: string; after: string };

const normalize = (value: string) => value.trim().replace(/\s+/g, " ");

/** Champs réellement modifiés (espaces ignorés, comme côté serveur), dans l'ordre du formulaire. */
export function diffSnapshots(before: FieldSnapshot, after: FieldSnapshot): FieldChange[] {
  return Object.entries(after).flatMap(([name, field]) => {
    const previous = before[name]?.value ?? "";
    return normalize(previous) === normalize(field.value) ? [] : [{ name, label: field.label, before: normalize(previous), after: normalize(field.value) }];
  });
}

/** Valeur affichée dans le récapitulatif. */
export function displayValue(value: string) {
  return value ? value : "(vide)";
}
