/**
 * Déroulé d'un formulaire en fenêtre modale (pur, testable sans navigateur).
 * closed → form → (modification : confirm →) saving → closed, ou retour à form avec l'erreur.
 * Règle : en modification, l'enregistrement ne démarre JAMAIS sans l'événement « confirm ».
 */
export type FlowMode = "create" | "edit";
export type FlowPhase = "closed" | "form" | "confirm" | "saving";
export type FlowState = { phase: FlowPhase; error: string; success: string };
export type FlowEvent =
  | { type: "open" }
  | { type: "close" }
  | { type: "submit"; mode: FlowMode }
  | { type: "cancel-confirm" }
  | { type: "confirm" }
  | { type: "saved"; message: string }
  | { type: "failed"; message: string }
  | { type: "dismiss-success" };

export const initialFlow: FlowState = { phase: "closed", error: "", success: "" };

export function flowReducer(state: FlowState, event: FlowEvent): FlowState {
  switch (event.type) {
    case "open": return { phase: "form", error: "", success: state.success };
    case "close": return state.phase === "saving" ? state : { ...state, phase: "closed", error: "" };
    case "submit":
      if (state.phase !== "form") return state;
      return event.mode === "edit" ? { ...state, phase: "confirm", error: "" } : { ...state, phase: "saving", error: "" };
    // « Annuler » dans la confirmation : retour au formulaire, saisie conservée, rien d'enregistré.
    case "cancel-confirm": return state.phase === "confirm" ? { ...state, phase: "form" } : state;
    case "confirm": return state.phase === "confirm" ? { ...state, phase: "saving" } : state;
    case "saved": return state.phase === "saving" ? { phase: "closed", error: "", success: event.message } : state;
    // Échec : le formulaire reste ouvert (saisie conservée) avec une erreur explicite.
    case "failed": return state.phase === "saving" ? { ...state, phase: "form", error: event.message } : state;
    case "dismiss-success": return { ...state, success: "" };
  }
}

/** L'enregistrement est lancé exactement quand on entre dans la phase « saving ». */
export function startsSaving(before: FlowState, after: FlowState) {
  return before.phase !== "saving" && after.phase === "saving";
}
