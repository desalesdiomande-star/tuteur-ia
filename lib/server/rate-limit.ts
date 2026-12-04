type RateLimitState = typeof globalThis & {
  __pdfIngestAttempts?: Map<string, number[]>;
};

const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 3;
const MAX_SESSION_MESSAGES_PER_MINUTE = 10;
const MAX_TRANSCRIPTIONS_PER_MINUTE = 5;
const MAX_TTS_REQUESTS_PER_MINUTE = 5;
const MAX_ASSESSMENTS_PER_MINUTE = 8;
const MAX_EXAM_QUESTIONS_PER_MINUTE = 50;
const MAX_EXAM_ANSWERS_PER_MINUTE = 240;

export function consumePdfIngestAttempt(userId: string) {
  return consumeAttempt(`pdf:${userId}`, MAX_ATTEMPTS);
}

export function consumeSessionMessageAttempt(userId: string) {
  return consumeAttempt(`session:${userId}`, MAX_SESSION_MESSAGES_PER_MINUTE);
}

export function consumeTranscriptionAttempt(userId: string) {
  return consumeAttempt(`transcription:${userId}`, MAX_TRANSCRIPTIONS_PER_MINUTE);
}

export function consumeTtsAttempt(userId: string) {
  return consumeAttempt(`tts:${userId}`, MAX_TTS_REQUESTS_PER_MINUTE);
}

export function consumeAssessmentAttempt(userId: string) {
  return consumeAttempt(`assessment:${userId}`, MAX_ASSESSMENTS_PER_MINUTE);
}

export function consumeExamQuestionAttempt(userId: string) {
  return consumeAttempt(`exam-question:${userId}`, MAX_EXAM_QUESTIONS_PER_MINUTE);
}

export function consumeExamAnswerAttempt(userId: string) {
  return consumeAttempt(`exam-answer:${userId}`, MAX_EXAM_ANSWERS_PER_MINUTE);
}

/**
 * Limites par minute des autres routes (par utilisateur). Mémoire du processus :
 * suffisant pour un seul utilisateur, non partagé entre instances serverless.
 */
export const ROUTE_LIMITS_PER_MINUTE = {
  "session-create": 10,
  "session-end": 20,
  "session-resume": 20,
  "exam-start": 10,
  "exam-finalize": 6,
  "concept-save": 30,
  "signed-url": 30,
  "voice-consent": 20,
  "memory-delete": 20,
} as const;

export function consumeRouteAttempt(route: keyof typeof ROUTE_LIMITS_PER_MINUTE, userId: string) {
  return consumeAttempt(`${route}:${userId}`, ROUTE_LIMITS_PER_MINUTE[route]);
}

function consumeAttempt(key: string, maxAttempts: number) {
  const state = globalThis as RateLimitState;
  const attemptsByUser = state.__pdfIngestAttempts ??= new Map<string, number[]>();
  const now = Date.now();
  const recentAttempts = (attemptsByUser.get(key) ?? []).filter((time) => now - time < WINDOW_MS);

  if (recentAttempts.length >= maxAttempts) {
    attemptsByUser.set(key, recentAttempts);
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((WINDOW_MS - (now - recentAttempts[0]!)) / 1000)) };
  }

  recentAttempts.push(now);
  attemptsByUser.set(key, recentAttempts);

  if (attemptsByUser.size > 1000) {
    for (const [key, values] of attemptsByUser) {
      if (values.every((time) => now - time >= WINDOW_MS)) attemptsByUser.delete(key);
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}
