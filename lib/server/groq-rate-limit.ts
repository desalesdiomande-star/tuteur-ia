/**
 * Lecture des en-têtes de limitation de Groq (réponse 429).
 *
 * Groq envoie `retry-after` (secondes) et `x-ratelimit-*` :
 * - `*-requests` décrit le quota de requêtes par JOUR (RPD) ;
 * - `*-tokens` décrit le quota de jetons par MINUTE (TPM).
 * Les autres limites (requêtes/minute, jetons/jour) ne sont visibles qu'à travers `retry-after`.
 */
export type GroqLimitType = "tokens/minute" | "requests/minute" | "daily" | "unknown";

export type GroqRateLimit = {
  type: GroqLimitType;
  retryAfterSeconds: number | null;
  limitRequests: number | null;
  limitTokens: number | null;
  remainingRequests: number | null;
  remainingTokens: number | null;
  resetRequestsSeconds: number | null;
  resetTokensSeconds: number | null;
};

/** Au-delà de ce délai, l'attente n'est plus une limite « par minute » : on parle de limite journalière. */
export const DAILY_LIMIT_THRESHOLD_SECONDS = 120;

function parseNumber(value: string | null) {
  if (value === null || !/^\d+(?:\.\d+)?$/.test(value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function parseRateDuration(value: string | null) {
  if (!value) return null;
  const simple = parseNumber(value);
  if (simple !== null) return simple;
  const parts = [...value.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h|d)/gi)];
  if (!parts.length || parts.map((part) => part[0]).join("").length !== value.replace(/[\s,]/g, "").length) return null;
  const factors: Record<string, number> = { ms: 0.001, s: 1, m: 60, h: 3600, d: 86400 };
  return parts.reduce((sum, part) => sum + Number(part[1]) * factors[part[2]!.toLowerCase()]!, 0);
}

export function parseRetryAfter(value: string | null, now = Date.now()) {
  const duration = parseRateDuration(value);
  if (duration !== null) return Math.max(0, Math.ceil(duration));
  if (!value) return null;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - now) / 1000)) : null;
}

export function parseGroqRateLimit(headers: Pick<Headers, "get">): GroqRateLimit {
  const retryAfter = parseRetryAfter(headers.get("retry-after"));
  const limitRequests = parseNumber(headers.get("x-ratelimit-limit-requests"));
  const limitTokens = parseNumber(headers.get("x-ratelimit-limit-tokens"));
  const remainingRequests = parseNumber(headers.get("x-ratelimit-remaining-requests"));
  const remainingTokens = parseNumber(headers.get("x-ratelimit-remaining-tokens"));
  const resetRequestsSeconds = parseRateDuration(headers.get("x-ratelimit-reset-requests"));
  const resetTokensSeconds = parseRateDuration(headers.get("x-ratelimit-reset-tokens"));

  // 1. Quota explicitement épuisé d'après les compteurs restants.
  let type: GroqLimitType = remainingRequests === 0 ? "daily" : remainingTokens === 0 ? "tokens/minute" : "unknown";
  // 2. Délai : retry-after en priorité, sinon la remise à zéro du quota concerné.
  const reset = type === "daily" ? resetRequestsSeconds
    : type === "tokens/minute" ? resetTokensSeconds
      : resetRequestsSeconds ?? resetTokensSeconds;
  const delay = retryAfter ?? reset;
  const retryAfterSeconds = delay === null ? null : Math.max(0, Math.ceil(delay));
  // 3. Sans compteur épuisé, le délai seul indique la nature de la limite.
  if (type === "unknown" && retryAfterSeconds !== null) {
    type = retryAfterSeconds > DAILY_LIMIT_THRESHOLD_SECONDS ? "daily" : "requests/minute";
  }
  if (type === "tokens/minute" && retryAfterSeconds !== null && retryAfterSeconds > DAILY_LIMIT_THRESHOLD_SECONDS) type = "daily";

  return { type, retryAfterSeconds, limitRequests, limitTokens, remainingRequests, remainingTokens, resetRequestsSeconds, resetTokensSeconds };
}

export function formatGroqRetryDelay(seconds: number | null) {
  if (seconds === null) return "Réessaie un peu plus tard.";
  if (seconds < 60) return `Réessaie dans ${seconds} s.`;
  if (seconds < 3600) {
    const minutes = Math.floor(seconds / 60);
    const remainder = seconds % 60;
    return remainder ? `Réessaie dans ${minutes} min ${remainder} s.` : `Réessaie dans ${minutes} min.`;
  }
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return minutes ? `Réessaie dans ${hours} h ${minutes} min.` : `Réessaie dans ${hours} h.`;
}

export function formatGroqRateLimitError(limit: Pick<GroqRateLimit, "type" | "retryAfterSeconds">) {
  const label = limit.type === "daily"
    ? "Limite journalière Groq atteinte."
    : limit.type === "tokens/minute"
      ? "La limite de jetons par minute de Groq est atteinte."
      : limit.type === "requests/minute"
        ? "La limite de requêtes par minute de Groq est atteinte."
        : "Une limite de débit Groq est atteinte.";
  return `${label} ${formatGroqRetryDelay(limit.retryAfterSeconds)}`;
}

/** Vrai si une attente automatique côté serveur est raisonnable (une seule fois, ≤ 20 s). */
export function canAutoRetry(limit: Pick<GroqRateLimit, "type" | "retryAfterSeconds">, maxSeconds = 20) {
  return limit.type !== "daily" && limit.retryAfterSeconds !== null && limit.retryAfterSeconds <= maxSeconds;
}
