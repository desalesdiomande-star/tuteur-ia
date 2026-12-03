export type ExamQuestionScore = {
  type: "mcq" | "open";
  answered: boolean;
  result?: Record<string, unknown> | null;
  maxPoints?: number;
  criterionMaxPoints?: Record<string, number>;
};

export function calculateExamScore(questions: ExamQuestionScore[]) {
  let earnedPoints = 0;
  let possiblePoints = 0;
  let answeredCount = 0;

  for (const question of questions) {
    const maximum = question.type === "mcq" ? 1 : Math.max(0, question.maxPoints ?? 0);
    possiblePoints += maximum;
    if (!question.answered) continue;
    answeredCount += 1;
    const result = question.result ?? {};
    if (question.type === "mcq") {
      if (result.selected === result.correctOption) earnedPoints += 1;
      continue;
    }
    const criteria = Array.isArray(result.criteria) ? result.criteria : [];
    earnedPoints += criteria.reduce((sum, item) => {
      if (!item || typeof item !== "object") return sum;
      const entry = item as { id?: unknown; points?: unknown };
      const points = entry.points;
      if (typeof points !== "number" || !Number.isFinite(points)) return sum;
      const maximumForCriterion = typeof entry.id === "string" ? question.criterionMaxPoints?.[entry.id] : undefined;
      return sum + Math.max(0, Math.min(maximumForCriterion ?? question.maxPoints ?? 0, points));
    }, 0);
  }

  return {
    earnedPoints,
    possiblePoints,
    answeredCount,
    score: possiblePoints ? Math.round((earnedPoints / possiblePoints) * 10_000) / 100 : 0,
  };
}

export function isPastDeadline(deadline: string | null, now = Date.now()) {
  if (!deadline) return false;
  const timestamp = Date.parse(deadline);
  return !Number.isFinite(timestamp) || now >= timestamp;
}
