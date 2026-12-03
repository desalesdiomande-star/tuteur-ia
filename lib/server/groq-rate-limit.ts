export type GroqLimitType = "tokens/minute" | "requests/day" | "unknown";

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
  const retryAfterSeconds = parseRetryAfter(headers.get("retry-after"));
  const limitRequests = parseNumber(headers.get("x-ratelimit-limit-requests"));
  const limitTokens = parseNumber(headers.get("x-ratelimit-limit-tokens"));
  const remainingRequests = parseNumber(headers.get("x-ratelimit-remaining-requests"));
  const remainingTokens = parseNumber(headers.get("x-ratelimit-remaining-tokens"));
  const resetRequestsSeconds = parseRateDuration(headers.get("x-ratelimit-reset-requests"));
  const resetTokensSeconds = parseRateDuration(headers.get("x-ratelimit-reset-tokens"));
  const type: GroqLimitType = remainingTokens === 0
    ? "tokens/minute"
    : remainingRequests === 0 || (resetRequestsSeconds !== null && resetTokensSeconds === null)
      ? "requests/day"
      : resetTokensSeconds !== null && resetRequestsSeconds === null
        ? "tokens/minute"
        : "unknown";
  const retrySeconds = retryAfterSeconds ?? (type === "requests/day" ? resetRequestsSeconds : type === "tokens/minute" ? resetTokensSeconds : null);
  return {
    type,
    retryAfterSeconds: retrySeconds === null ? null : Math.max(0, Math.ceil(retrySeconds)),
    limitRequests,
    limitTokens,
    remainingRequests,
    remainingTokens,
    resetRequestsSeconds,
    resetTokensSeconds,
  };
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

export function formatGroqRateLimitError(limit: GroqRateLimit) {
  const label = limit.type === "requests/day"
    ? "La limite quotidienne de requêtes Groq est atteinte."
    : limit.type === "tokens/minute"
      ? "La limite de jetons par minute Groq est atteinte."
      : "Une limite de débit Groq est atteinte.";
  return `${label} ${formatGroqRetryDelay(limit.retryAfterSeconds)}`;
}
