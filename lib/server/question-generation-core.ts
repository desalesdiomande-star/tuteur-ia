import { findDuplicate, pickFreshPassages, type PreviousQuestion } from "./question-guard.ts";
import type { QuestionKind } from "../tutor/question-plan.ts";

/**
 * Orchestration d'une question distincte (pure, testable avec un modèle simulé) :
 * 1. passages neufs du concept prévu (jamais utilisés dans la séance) ; à défaut, concepts de repli ;
 * 2. génération (sortie du modèle déjà validée par le validateur déterministe) ;
 * 3. contrôle de doublon (empreinte et similarité) ; en cas de doublon, UNE régénération avec d'autres passages
 *    et la liste des énoncés déjà posés ; si le doublon persiste, un essai par concept de repli (au plus 2) ;
 *    en dernier recours, échec explicite : jamais de doublon enregistré.
 */
export const PASSAGES_PER_QUESTION = 2;
export const AVOID_LIST_LIMIT = 12;

export type GenerationRequest = {
  conceptId: string;
  type: QuestionKind;
  passages: unknown[];
  /** Énoncés déjà posés : le modèle ne doit en reposer aucun. */
  avoid: string[];
  attempt: "first" | "regeneration";
};

export type GenerationDeps<Q> = {
  retrieve: (conceptId: string) => Promise<unknown[]>;
  generate: (request: GenerationRequest) => Promise<Q>;
  promptOf: (question: Q) => string;
  usedSourceKeys: string[];
  /** Questions de la séance (tous concepts). */
  sessionQuestions: string[];
  /** Questions des 7 derniers jours pour un concept (autres séances). */
  recentQuestions: (conceptId: string) => Promise<string[]>;
  log?: (event: string, data: Record<string, unknown>) => void;
};

export type GenerationOutcome<Q> =
  | { ok: true; question: Q; conceptId: string; passages: unknown[]; sourceKeys: string[]; regenerated: boolean }
  | { ok: false; reason: "duplicate" | "no-fresh-passages" };

export async function generateDistinctQuestion<Q>(slot: { conceptId: string; type: QuestionKind }, fallbackConceptIds: string[], deps: GenerationDeps<Q>): Promise<GenerationOutcome<Q>> {
  // Énoncés refusés pendant cet appel : jamais reproposés, même sur un concept de repli.
  const rejected: string[] = [];
  let sawDuplicate = false;
  for (const [position, conceptId] of [slot.conceptId, ...fallbackConceptIds].entries()) {
    const planned = position === 0;
    const sources = await deps.retrieve(conceptId);
    const first = pickFreshPassages(sources, deps.usedSourceKeys, PASSAGES_PER_QUESTION, 0);
    if (!first.passages.length) {
      deps.log?.("no-fresh-passages", { conceptId, retrieved: sources.length });
      continue;
    }
    const recent = await deps.recentQuestions(conceptId);
    const previous: PreviousQuestion[] = [
      ...deps.sessionQuestions.map((normalized) => ({ normalized, origin: "session" as const })),
      ...recent.map((normalized) => ({ normalized, origin: "recent" as const })),
      ...rejected.map((normalized) => ({ normalized, origin: "session" as const })),
    ];
    const avoid = [...deps.sessionQuestions, ...recent, ...rejected].slice(-AVOID_LIST_LIMIT);

    const question = await deps.generate({ conceptId, type: slot.type, passages: first.passages, avoid, attempt: rejected.length ? "regeneration" : "first" });
    const duplicate = findDuplicate(deps.promptOf(question), previous);
    if (!duplicate) return { ok: true, question, conceptId, passages: first.passages, sourceKeys: first.keys, regenerated: rejected.length > 0 };
    sawDuplicate = true;
    rejected.push(deps.promptOf(question));
    deps.log?.("duplicate", { conceptId, kind: duplicate.kind, similarity: Math.round(duplicate.similarity * 100) / 100, origin: duplicate.origin });
    // Concept de repli : un seul essai (quota Groq). Concept prévu : une régénération sur d'autres passages.
    if (!planned) continue;

    const other = pickFreshPassages(sources, deps.usedSourceKeys, PASSAGES_PER_QUESTION, PASSAGES_PER_QUESTION);
    const retry = other.passages.length ? other : first;
    const regenerated = await deps.generate({
      conceptId, type: slot.type, passages: retry.passages,
      avoid: [...avoid, ...rejected].slice(-AVOID_LIST_LIMIT), attempt: "regeneration",
    });
    const againDuplicate = findDuplicate(deps.promptOf(regenerated), [...previous, ...rejected.map((normalized) => ({ normalized, origin: "session" as const }))]);
    if (!againDuplicate) return { ok: true, question: regenerated, conceptId, passages: retry.passages, sourceKeys: retry.keys, regenerated: true };
    rejected.push(deps.promptOf(regenerated));
    deps.log?.("duplicate-after-regeneration", { conceptId, kind: againDuplicate.kind, fallbackConcepts: fallbackConceptIds.length });
  }
  return { ok: false, reason: sawDuplicate ? "duplicate" : "no-fresh-passages" };
}
