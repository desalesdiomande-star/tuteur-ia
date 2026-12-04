export type ExamQuestionScore = {
  type: "mcq" | "open";
  answered: boolean;
  result?: Record<string, unknown> | null;
  maxPoints?: number;
  criterionMaxPoints?: Record<string, number>;
};

/** Pourcentage (0–100) obtenu à une question ; 0 si elle est sans réponse. */
export function questionPercent(question: ExamQuestionScore) {
  if (!question.answered) return 0;
  const result = question.result ?? {};
  if (question.type === "mcq") return result.selected === result.correctOption ? 100 : 0;
  const maximum = Math.max(0, question.maxPoints ?? 0);
  if (!maximum) return 0;
  const criteria = Array.isArray(result.criteria) ? result.criteria : [];
  const earned = criteria.reduce((sum: number, item) => {
    if (!item || typeof item !== "object") return sum;
    const entry = item as { id?: unknown; points?: unknown };
    if (typeof entry.points !== "number" || !Number.isFinite(entry.points)) return sum;
    const maximumForCriterion = typeof entry.id === "string" ? question.criterionMaxPoints?.[entry.id] : undefined;
    return sum + Math.max(0, Math.min(maximumForCriterion ?? maximum, entry.points));
  }, 0);
  return Math.min(100, (earned / maximum) * 100);
}

/**
 * Note de l'examen sur 100 : moyenne des pourcentages de TOUTES les questions prévues,
 * chaque question ayant le même poids. Une question sans réponse (ou jamais générée) vaut 0.
 */
export function calculateExamScore(questions: ExamQuestionScore[], plannedCount = questions.length) {
  const questionCount = Math.max(plannedCount, questions.length);
  const total = questions.reduce((sum, question) => sum + questionPercent(question), 0);
  return {
    questionCount,
    answeredCount: questions.filter((question) => question.answered).length,
    score: questionCount ? Math.round((total / questionCount) * 100) / 100 : 0,
  };
}

export function isPastDeadline(deadline: string | null, now = Date.now()) {
  if (!deadline) return false;
  const timestamp = Date.parse(deadline);
  return !Number.isFinite(timestamp) || now >= timestamp;
}

/** Accord simple : « 1 question », « 3 questions ». */
export function plural(count: number, singular: string, pluralForm = singular + "s") {
  return `${count} ${Math.abs(count) <= 1 ? singular : pluralForm}`;
}
