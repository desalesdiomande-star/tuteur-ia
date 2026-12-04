/**
 * Plan des questions d'une séance : chaque emplacement fixe le concept et le type avant la génération.
 * Rotation entre les concepts (pondérée par la faiblesse en mode ciblé), jamais deux fois de suite
 * le même concept s'il en existe d'autres. Déterministe : même historique → même choix.
 */
export type QuestionKind = "mcq" | "open";
export type PlanConcept = { id: string; weight: number };
/** `points` : barème de la question (examen : la somme des barèmes du plan vaut 20). */
export type PlanSlot = { conceptId: string; type: QuestionKind; points?: number };

/** Poids d'un concept en mode ciblé : maîtrise 0 % → 5, 100 % → 1 (non mesuré → 1). */
export function weaknessWeight(mastery: number | null | undefined) {
  if (typeof mastery !== "number" || !Number.isFinite(mastery)) return 1;
  return 1 + (100 - Math.max(0, Math.min(100, mastery))) / 25;
}

/** Prochain concept à interroger, d'après les concepts déjà interrogés dans la séance (dans l'ordre). */
export function nextConcept(concepts: PlanConcept[], history: string[]) {
  if (!concepts.length) return null;
  const counts = new Map<string, number>();
  for (const id of history) counts.set(id, (counts.get(id) ?? 0) + 1);
  const last = history.at(-1);
  const candidates = concepts.length > 1 ? concepts.filter((concept) => concept.id !== last) : concepts;
  let best = candidates[0]!;
  let bestScore = -Infinity;
  for (const concept of candidates) {
    const score = Math.max(0.0001, concept.weight) / (1 + (counts.get(concept.id) ?? 0));
    if (score > bestScore + 1e-9) {
      best = concept;
      bestScore = score;
    }
  }
  return best.id;
}

/** Plan complet de `count` emplacements (examen), en poursuivant un historique éventuel. */
export function buildPlan(concepts: PlanConcept[], count: number, typeFor: (index: number) => QuestionKind, history: string[] = []): PlanSlot[] {
  const used = [...history];
  const slots: PlanSlot[] = [];
  for (let index = 0; index < count; index += 1) {
    const conceptId = nextConcept(concepts, used);
    if (!conceptId) break;
    used.push(conceptId);
    slots.push({ conceptId, type: typeFor(history.length + index) });
  }
  return slots;
}

/** Ordre de repli : autres concepts à essayer si l'emplacement n'a plus de passage neuf. */
export function fallbackConcepts(concepts: PlanConcept[], planned: string, limit = 2) {
  return concepts.filter((concept) => concept.id !== planned)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, limit)
    .map((concept) => concept.id);
}
