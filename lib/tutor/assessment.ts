import { z } from "zod";

const optionsSchema = z.object({
  A: z.string().trim().min(1),
  B: z.string().trim().min(1),
  C: z.string().trim().min(1),
  D: z.string().trim().min(1),
});
const criteriaSchema = z.array(z.object({
  id: z.string().trim().min(1),
  description: z.string().trim().min(1),
  maxPoints: z.number().positive().max(20),
})).min(3).max(5);
const common = {
  prompt: z.string().trim().min(8).max(1_200),
  conceptIds: z.array(z.uuid()).min(1).max(5),
};
export const generatedQuestionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("mcq"), ...common, options: optionsSchema, correctOption: z.enum(["A", "B", "C", "D"]), explanation: z.string().trim().min(1).max(1_000) }),
  z.object({ type: z.literal("open"), ...common, rubric: criteriaSchema }),
]);
export type GeneratedQuestion = z.infer<typeof generatedQuestionSchema>;
export type Criterion = z.infer<typeof criteriaSchema>[number];

export const gradeSchema = z.object({
  criteria: z.array(z.object({
    id: z.string().trim().min(1),
    points: z.number().finite(),
    justification: z.string().trim().min(1).max(600),
    evidence: z.string().trim().max(500),
  })).min(3).max(5),
});
export type Grade = z.infer<typeof gradeSchema>;

export function recognizeMcqAnswer(answer: string, options: Record<"A" | "B" | "C" | "D", string>): "A" | "B" | "C" | "D" | null {
  const normalized = answer.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr")
    .replace(/[’']/g, " ").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const exact = (Object.entries(options) as ["A" | "B" | "C" | "D", string][])
    .filter(([, value]) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim() === normalized)
    .map(([key]) => key);
  if (exact.length) return exact.length === 1 ? exact[0]! : null;
  const letter = normalized.match(/^(?:c est )?(?:la )?(?:reponse )?([abcd])$/);
  return letter ? letter[1]!.toUpperCase() as "A" | "B" | "C" | "D" : null;
}

export function calculateGrade(criteria: Criterion[], grade: Grade) {
  const byId = new Map(grade.criteria.map((entry) => [entry.id, entry]));
  if (byId.size !== criteria.length || criteria.some((criterion) => !byId.has(criterion.id))) {
    throw new Error("La grille de correction reçue ne correspond pas à la grille enregistrée.");
  }
  const details = criteria.map((criterion) => {
    const result = byId.get(criterion.id)!;
    return {
      id: criterion.id,
      description: criterion.description,
      maxPoints: criterion.maxPoints,
      points: Math.max(0, Math.min(criterion.maxPoints, result.points)),
      justification: result.justification,
      evidence: result.evidence,
    };
  });
  const max = details.reduce((sum, item) => sum + item.maxPoints, 0);
  const awarded = details.reduce((sum, item) => sum + item.points, 0);
  return { details, score: Math.round((awarded / max) * 10000) / 100 };
}
