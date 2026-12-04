/**
 * Miroir TypeScript de la règle de répétition espacée calculée en base
 * (public.compute_review_interval et public.refresh_review_schedule, migration 20261204005532).
 * Sert aux tests et à l'affichage ; la base reste la seule source qui écrit review_schedule.
 */
export const SUCCESS_THRESHOLD = 60;
export const INTERVAL_STEPS = [1, 3, 7, 14, 30] as const;
export const RECURRING_ERROR_CAP_DAYS = 3;
const DAY_MS = 86_400_000;

export function computeReviewInterval(lastScore: number, consecutiveSuccesses: number, recentFailures: number) {
  if (lastScore < SUCCESS_THRESHOLD) return 1;
  const step = INTERVAL_STEPS[Math.min(Math.max(consecutiveSuccesses, 1), INTERVAL_STEPS.length) - 1]!;
  return recentFailures >= 2 ? Math.min(step, RECURRING_ERROR_CAP_DAYS) : step;
}

export type ScoredEvaluation = { score: number; assessedAt: string };

/** Calcule l'échéance à partir de l'historique (comme refresh_review_schedule). */
export function scheduleFromHistory(history: ScoredEvaluation[]) {
  if (!history.length) return null;
  const sorted = [...history].sort((a, b) => Date.parse(b.assessedAt) - Date.parse(a.assessedAt));
  let consecutiveSuccesses = 0;
  for (const evaluation of sorted) {
    if (evaluation.score < SUCCESS_THRESHOLD) break;
    consecutiveSuccesses += 1;
  }
  const recentFailures = sorted.slice(0, 3).filter((evaluation) => evaluation.score < SUCCESS_THRESHOLD).length;
  const intervalDays = computeReviewInterval(sorted[0]!.score, consecutiveSuccesses, recentFailures);
  const last = new Date(sorted[0]!.assessedAt);
  const dayStart = Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), last.getUTCDate());
  return { intervalDays, consecutiveSuccesses, recentFailures, dueAt: new Date(dayStart + intervalDays * DAY_MS).toISOString() };
}

export type ScheduledConcept = { conceptId: string; dueAt: string };

/** Sépare les concepts dus aujourd'hui (ou en retard) et le planning des 7 prochains jours (UTC = heure d'Abidjan). */
export function splitSchedule<T extends ScheduledConcept>(items: T[], now = new Date()) {
  const todayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const tomorrowStart = todayStart + DAY_MS;
  const due = items.filter((item) => Date.parse(item.dueAt) < tomorrowStart)
    .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
  const days = Array.from({ length: 7 }, (_, index) => {
    const start = tomorrowStart + index * DAY_MS;
    return {
      date: new Date(start).toISOString().slice(0, 10),
      items: items.filter((item) => {
        const due = Date.parse(item.dueAt);
        return due >= start && due < start + DAY_MS;
      }),
    };
  });
  return { due, days };
}
