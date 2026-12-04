/**
 * Mémoire pédagogique par concept, calculée de façon déterministe à partir des évaluations réelles.
 * Règles :
 * - une mémoire n'existe qu'à partir de MIN_EVALUATIONS_FOR_MEMORY évaluations notées du concept ;
 * - chaque erreur ou point acquis cite l'évaluation dont il provient ;
 * - aucun niveau, trait ou jugement n'est inventé : seulement des faits observés (scores, critères, QCM).
 * Aucun appel à Groq : coût de quota nul, recalcul seulement si l'ensemble des évaluations change.
 */
export const MIN_EVALUATIONS_FOR_MEMORY = 2;
export const FAILURE_THRESHOLD = 60;
const MAX_ITEMS = 6;

export type MemoryEvaluation = {
  assessmentId: string;
  assessedAt: string;
  /** Score (0–100) attribué au concept pour cette évaluation. */
  conceptScore: number;
  result: Record<string, unknown> | null;
};

export type MemoryItem = { text: string; assessmentId: string; assessedAt: string };

export type ConceptMemory = {
  content: string;
  recurringErrors: MemoryItem[];
  acquiredPoints: MemoryItem[];
  sourceAssessmentIds: string[];
  assessmentCount: number;
};

function shorten(text: string, length = 180) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= length ? clean : clean.slice(0, length - 1).trimEnd() + "…";
}

function observations(evaluation: MemoryEvaluation): { errors: string[]; acquired: string[] } {
  const result = evaluation.result ?? {};
  if (result.unanswered === true) return { errors: ["Question laissée sans réponse."], acquired: [] };
  if (result.type === "mcq") {
    const correctText = typeof result.correctText === "string" ? shorten(result.correctText, 120) : String(result.correctOption ?? "");
    if (result.selected && result.selected === result.correctOption) return { errors: [], acquired: [`QCM réussi : « ${correctText} ».`] };
    const given = typeof result.selected === "string" ? ` (réponse donnée : ${result.selected})` : "";
    return { errors: [`QCM manqué : la bonne réponse était « ${correctText} »${given}.`], acquired: [] };
  }
  if (result.type === "open" && Array.isArray(result.criteria)) {
    const errors: string[] = [];
    const acquired: string[] = [];
    for (const item of result.criteria) {
      if (!item || typeof item !== "object") continue;
      const criterion = item as { description?: unknown; points?: unknown; maxPoints?: unknown; justification?: unknown };
      const points = Number(criterion.points);
      const max = Number(criterion.maxPoints);
      if (typeof criterion.description !== "string" || !Number.isFinite(points) || !Number.isFinite(max) || max <= 0) continue;
      const ratio = points / max;
      const description = shorten(criterion.description, 120);
      if (ratio < 0.5) {
        const justification = typeof criterion.justification === "string" && criterion.justification.trim() ? ` — ${shorten(criterion.justification, 140)}` : "";
        errors.push(`Critère non atteint « ${description} » (${points}/${max})${justification}`);
      } else if (ratio >= 0.8) {
        acquired.push(`Critère maîtrisé « ${description} » (${points}/${max}).`);
      }
    }
    return { errors, acquired };
  }
  // Résultat sans détail exploitable : on s'en tient au score réellement attribué.
  return evaluation.conceptScore < FAILURE_THRESHOLD
    ? { errors: [`Évaluation sous le seuil (${Math.round(evaluation.conceptScore)} %).`], acquired: [] }
    : { errors: [], acquired: [`Évaluation réussie (${Math.round(evaluation.conceptScore)} %).`] };
}

function collect(evaluations: MemoryEvaluation[], pick: "errors" | "acquired") {
  const seen = new Set<string>();
  const items: MemoryItem[] = [];
  for (const evaluation of evaluations) {
    for (const text of observations(evaluation)[pick]) {
      if (seen.has(text)) continue;
      seen.add(text);
      items.push({ text, assessmentId: evaluation.assessmentId, assessedAt: evaluation.assessedAt });
    }
  }
  return items.slice(0, MAX_ITEMS);
}

export function formatScore(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(".", ",");
}

/** Construit la mémoire d'un concept, ou null s'il a moins de deux évaluations notées. */
export function buildConceptMemory(evaluations: MemoryEvaluation[]): ConceptMemory | null {
  const unique = [...new Map(evaluations.map((evaluation) => [evaluation.assessmentId, evaluation])).values()];
  if (unique.length < MIN_EVALUATIONS_FOR_MEMORY) return null;
  // Plus récente d'abord.
  const sorted = unique.sort((a, b) => Date.parse(b.assessedAt) - Date.parse(a.assessedAt));
  const scores = sorted.map((evaluation) => Math.max(0, Math.min(100, evaluation.conceptScore)));
  const average = Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 10) / 10;
  const failures = scores.filter((score) => score < FAILURE_THRESHOLD).length;
  const recentFailures = scores.slice(0, 3).filter((score) => score < FAILURE_THRESHOLD).length;
  const last = sorted[0]!;
  const lastDate = new Date(last.assessedAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const parts = [
    `${sorted.length} évaluations, moyenne ${formatScore(average)} %`,
    failures ? `${failures} sous ${FAILURE_THRESHOLD} %` : `aucune sous ${FAILURE_THRESHOLD} %`,
  ];
  if (recentFailures >= 2) parts.push("difficulté récurrente sur les 3 dernières évaluations");
  const content = `${parts.join(" · ")}. Dernière évaluation le ${lastDate} : ${formatScore(scores[0]!)} %.`;
  return {
    content,
    recurringErrors: collect(sorted, "errors"),
    acquiredPoints: collect(sorted, "acquired"),
    sourceAssessmentIds: sorted.map((evaluation) => evaluation.assessmentId),
    assessmentCount: sorted.length,
  };
}

/** Vrai si l'ensemble des évaluations sources a changé (nouvelle évaluation ou suppression). */
export function memoryNeedsRefresh(storedIds: string[] | null | undefined, currentIds: string[]) {
  const stored = new Set(storedIds ?? []);
  const current = new Set(currentIds);
  return stored.size !== current.size || [...current].some((id) => !stored.has(id));
}

export type MemoryForContext = { conceptTitle: string; content: string; recurringErrors: { text: string }[]; acquiredPoints: { text: string }[] };

/** Contexte compact injecté dans les séances : faits observés, jamais des consignes. */
export function memoryContext(memories: MemoryForContext[], maxChars = 900) {
  if (!memories.length) return "";
  const lines: string[] = [];
  for (const memory of memories) {
    const errors = memory.recurringErrors.slice(0, 2).map((item) => item.text).join(" ; ");
    const acquired = memory.acquiredPoints.slice(0, 1).map((item) => item.text).join(" ; ");
    lines.push(`- ${memory.conceptTitle} : ${memory.content}${errors ? ` Erreurs observées : ${errors}` : ""}${acquired ? ` Acquis : ${acquired}` : ""}`);
  }
  const header = "Mémoire pédagogique (faits observés lors des évaluations précédentes, à utiliser pour cibler les explications ; n'invente rien d'autre) :";
  let text = header;
  for (const line of lines) {
    if ((text + "\n" + line).length > maxChars) break;
    text += "\n" + line;
  }
  return text === header ? "" : text;
}
