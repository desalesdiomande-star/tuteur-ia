import { NextResponse } from "next/server";
import { GroqJsonError } from "@/lib/server/groq-json-core";

export type ApiErrorExtra = {
  retryAfterSeconds?: number | null;
  limitType?: string;
  /** Champ du formulaire concerné (message affiché sous ce champ). */
  field?: string;
};

/**
 * Erreur JSON uniforme : `{ step, message }` (+ `error`, copie de `message`, pour les anciens clients).
 * Ajoute l'en-tête `Retry-After` quand un délai est connu.
 */
export function apiError(step: string, message: string, status: number, extra: ApiErrorExtra = {}) {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (typeof extra.retryAfterSeconds === "number") headers["Retry-After"] = String(Math.max(0, Math.ceil(extra.retryAfterSeconds)));
  return NextResponse.json({ step, message, error: message, ...extra }, { status, headers });
}

/** Réponse d'erreur pour un échec Groq, avec le délai réel et le type de limite en cas de 429. */
export function groqErrorResponse(step: string, error: GroqJsonError) {
  if (error.status === 429 && error.rateLimit) {
    return apiError(step, error.message, 429, { retryAfterSeconds: error.rateLimit.retryAfterSeconds, limitType: error.rateLimit.type });
  }
  return apiError(step, error.message, error.status);
}

/** Réponse 429 de la limitation interne par utilisateur. */
export function localRateLimitError(step: string, message: string, retryAfterSeconds: number) {
  return apiError(step, message, 429, { retryAfterSeconds, limitType: "local" });
}

/** Étape par défaut déduite du code HTTP, pour les erreurs sans étape plus précise. */
export function stepForStatus(status: number) {
  switch (status) {
    case 400: return "validation";
    case 401: return "auth";
    case 403: return "forbidden";
    case 404: return "not-found";
    case 409: return "state";
    case 413: return "validation";
    case 422: return "retrieval";
    case 429: return "rate-limit";
    case 502: case 503: case 504: return "upstream";
    default: return "server";
  }
}
