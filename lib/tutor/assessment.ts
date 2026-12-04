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
  z.object({
    type: z.literal("mcq"), ...common, options: optionsSchema, correctOption: z.enum(["A", "B", "C", "D"]), explanation: z.string().trim().min(1).max(1_000),
    optionReasons: z.partialRecord(z.enum(["A", "B", "C", "D"]), z.string()).optional(), evidence: z.string().optional(), points: z.number().positive().optional(),
  }),
  z.object({ type: z.literal("open"), ...common, rubric: criteriaSchema, evidence: z.string().optional(), points: z.number().positive().optional() }),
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

type OptionKey = "A" | "B" | "C" | "D";

function normalizeAnswerText(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr")
    .replace(/[’']/g, " ").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

/** Mots qui entourent souvent une lettre dite à l'oral (« je pense que c'est la B »). */
const LETTER_FILLERS = new Set([
  "la", "le", "l", "reponse", "option", "choix", "lettre", "proposition", "je", "j", "pense", "crois", "dirais", "choisis",
  "prends", "que", "qu", "ma", "mon", "il", "s", "agit", "de", "du", "plutot", "donc", "alors", "est", "ce", "sera",
  "bonne", "finale", "numero",
]);

/**
 * Reconnaît l'option choisie : lettre seule ou dans une phrase courte (« B », « la B », « c'est la B »,
 * « réponse : b »), ou texte de l'option. Renvoie null si la réponse est absente ou ambiguë
 * (plusieurs lettres, plusieurs options) : le serveur demande alors une précision sans noter.
 */
export function recognizeMcqAnswer(answer: string, options: Record<OptionKey, string>): OptionKey | null {
  const normalized = normalizeAnswerText(answer);
  if (!normalized) return null;
  const entries = (Object.entries(options) as [OptionKey, string][]).map(([key, value]) => [key, normalizeAnswerText(value)] as const);

  const exact = entries.filter(([, value]) => value === normalized).map(([key]) => key);
  if (exact.length) return exact.length === 1 ? exact[0]! : null;

  // « c est » est retiré avant l'analyse pour ne pas confondre le « c » de « c'est » avec l'option C.
  const tokens = normalized.replace(/\bc est\b/g, " ").split(" ").filter(Boolean);
  const meaningful = tokens.filter((token) => !LETTER_FILLERS.has(token));
  if (meaningful.length === 1 && /^[abcd]$/.test(meaningful[0]!)) return meaningful[0]!.toUpperCase() as OptionKey;
  if (meaningful.length && meaningful.every((token) => /^[abcd]$/.test(token))) return null;

  // Texte de l'option cité dans une phrase : une seule option doit correspondre.
  const contained = entries.filter(([, value]) => value.length >= 3 && ` ${normalized} `.includes(` ${value} `)).map(([key]) => key);
  return contained.length === 1 ? contained[0]! : null;
}

/** Une preuve compte si elle figure (normalisée, au moins 3 caractères) dans la réponse de l'étudiant. */
export function evidenceInAnswer(evidence: string, answer: string) {
  const needle = normalizeAnswerText(evidence);
  return needle.length >= 3 && ` ${normalizeAnswerText(answer)} `.includes(` ${needle} `);
}

export const NO_EVIDENCE_NOTE = "Aucun extrait de ta réponse ne justifie ce critère : 0 point.";

/**
 * Total recalculé par le serveur : chaque critère est borné à [0, max] ; un critère sans preuve
 * réellement présente dans la réponse vaut 0 (pas de points de politesse).
 */
export function calculateGrade(criteria: Criterion[], grade: Grade, answer: string) {
  const byId = new Map(grade.criteria.map((entry) => [entry.id, entry]));
  if (byId.size !== criteria.length || criteria.some((criterion) => !byId.has(criterion.id))) {
    throw new Error("La grille de correction reçue ne correspond pas à la grille enregistrée.");
  }
  const details = criteria.map((criterion) => {
    const result = byId.get(criterion.id)!;
    const proven = evidenceInAnswer(result.evidence, answer);
    const points = proven ? Math.max(0, Math.min(criterion.maxPoints, result.points)) : 0;
    return {
      id: criterion.id,
      description: criterion.description,
      maxPoints: criterion.maxPoints,
      points,
      justification: !proven && result.points > 0 ? `${result.justification} ${NO_EVIDENCE_NOTE}` : result.justification,
      evidence: proven ? result.evidence : "",
    };
  });
  const max = details.reduce((sum, item) => sum + item.maxPoints, 0);
  const awarded = details.reduce((sum, item) => sum + item.points, 0);
  return { details, score: max ? Math.round((awarded / max) * 10000) / 100 : 0 };
}

/** Correction à 0 sans appel au modèle (réponse vide ou hors sujet), avec l'explication pour chaque critère. */
export function zeroGrade(criteria: Criterion[], reason: string) {
  return {
    details: criteria.map((criterion) => ({ id: criterion.id, description: criterion.description, maxPoints: criterion.maxPoints, points: 0, justification: reason, evidence: "" })),
    score: 0,
  };
}

export { normalizeAnswerText };
