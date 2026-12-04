/** Barème d'une question : un QCM vaut 2 points ; une question ouverte 5 points (somme de sa grille). */
export const MCQ_POINTS = 2;
export const OPEN_QUESTION_POINTS = 5;

export type ExamQuestionScore = {
  type: "mcq" | "open";
  answered: boolean;
  result?: Record<string, unknown> | null;
  /** Points prévus pour la question (barème). */
  maxPoints?: number;
  criterionMaxPoints?: Record<string, number>;
};

/** Barème d'une question enregistrée (anciennes questions : somme de leur grille, ou 2 pour un QCM). */
export function questionMaxPoints(question: { type: "mcq" | "open"; points?: number; rubric?: { maxPoints: number }[] }) {
  if (typeof question.points === "number" && question.points > 0) return question.points;
  if (question.type === "mcq") return MCQ_POINTS;
  const total = (question.rubric ?? []).reduce((sum, criterion) => sum + Math.max(0, criterion.maxPoints), 0);
  return total > 0 ? total : OPEN_QUESTION_POINTS;
}

/** Points obtenus à une question, bornés par son barème ; 0 si elle est sans réponse. */
export function questionEarnedPoints(question: ExamQuestionScore) {
  const maximum = Math.max(0, question.maxPoints ?? (question.type === "mcq" ? MCQ_POINTS : OPEN_QUESTION_POINTS));
  if (!question.answered || !maximum) return 0;
  const result = question.result ?? {};
  // Points enregistrés à la correction : la source de vérité (bornés par le barème).
  if (typeof result.points === "number" && Number.isFinite(result.points)) return Math.max(0, Math.min(maximum, result.points));
  if (result.unanswered === true || result.ambiguous === true) return 0;
  if (question.type === "mcq") return result.selected && result.selected === result.correctOption ? maximum : 0;
  const criteria = Array.isArray(result.criteria) ? result.criteria : [];
  const earned = criteria.reduce((sum: number, item) => {
    if (!item || typeof item !== "object") return sum;
    const entry = item as { id?: unknown; points?: unknown };
    if (typeof entry.points !== "number" || !Number.isFinite(entry.points)) return sum;
    const maximumForCriterion = typeof entry.id === "string" ? question.criterionMaxPoints?.[entry.id] : undefined;
    return sum + Math.max(0, Math.min(maximumForCriterion ?? maximum, entry.points));
  }, 0);
  return Math.min(maximum, earned);
}

/** Pourcentage (0–100) obtenu à une question. */
export function questionPercent(question: ExamQuestionScore) {
  const maximum = Math.max(0, question.maxPoints ?? (question.type === "mcq" ? MCQ_POINTS : OPEN_QUESTION_POINTS));
  return maximum ? (questionEarnedPoints(question) / maximum) * 100 : 0;
}

/**
 * Note de l'examen : somme des points obtenus / somme des points prévus de TOUTES les questions
 * (sans réponse comprises). Une question prévue mais jamais générée compte avec le barème moyen.
 * `score` est un pourcentage (stockage) ; l'affichage passe par formatScoreOn20.
 */
export function calculateExamScore(questions: ExamQuestionScore[], plannedCount = questions.length) {
  const questionCount = Math.max(plannedCount, questions.length);
  const maxima = questions.map((question) => Math.max(0, question.maxPoints ?? (question.type === "mcq" ? MCQ_POINTS : OPEN_QUESTION_POINTS)));
  const averageMaximum = maxima.length ? maxima.reduce((sum, value) => sum + value, 0) / maxima.length : MCQ_POINTS;
  const totalPoints = maxima.reduce((sum, value) => sum + value, 0) + (questionCount - questions.length) * averageMaximum;
  const earnedPoints = questions.reduce((sum, question) => sum + questionEarnedPoints(question), 0);
  return {
    questionCount,
    answeredCount: questions.filter((question) => question.answered).length,
    earnedPoints,
    totalPoints,
    score: totalPoints ? Math.round((earnedPoints / totalPoints) * 10_000) / 100 : 0,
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
