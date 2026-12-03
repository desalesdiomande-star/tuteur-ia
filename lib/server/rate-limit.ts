type RateLimitState = typeof globalThis & {
  __pdfIngestAttempts?: Map<string, number[]>;
};

const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 3;

export function consumePdfIngestAttempt(userId: string) {
  const state = globalThis as RateLimitState;
  const attemptsByUser = state.__pdfIngestAttempts ??= new Map<string, number[]>();
  const now = Date.now();
  const recentAttempts = (attemptsByUser.get(userId) ?? []).filter((time) => now - time < WINDOW_MS);

  if (recentAttempts.length >= MAX_ATTEMPTS) {
    attemptsByUser.set(userId, recentAttempts);
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((WINDOW_MS - (now - recentAttempts[0]!)) / 1000)) };
  }

  recentAttempts.push(now);
  attemptsByUser.set(userId, recentAttempts);

  if (attemptsByUser.size > 1000) {
    for (const [key, values] of attemptsByUser) {
      if (values.every((time) => now - time >= WINDOW_MS)) attemptsByUser.delete(key);
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}
