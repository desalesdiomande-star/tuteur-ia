import assert from "node:assert/strict";
import test from "node:test";
import { findDuplicate, jaccard, normalizeQuestionText, passageKey, pickFreshPassages, questionHash, wordShingles } from "../lib/server/question-guard.ts";
import { buildPlan, nextConcept, weaknessWeight } from "../lib/tutor/question-plan.ts";
import { generateDistinctQuestion, type GenerationDeps, type GenerationRequest } from "../lib/server/question-generation-core.ts";

test("normalization: lowercase, no accents, no punctuation, collapsed spaces; stable SHA-256", () => {
  assert.equal(normalizeQuestionText("  Qu’est-ce que   la MITOCHONDRIE ?! "), "qu est ce que la mitochondrie");
  assert.equal(questionHash("Qu’est-ce que la mitochondrie ?"), questionHash("qu'est ce que la Mitochondrie"));
  assert.match(questionHash("x"), /^[0-9a-f]{64}$/);
});

test("Jaccard on word trigrams: reformulations above 0.6 are duplicates, other questions are not", () => {
  const a = wordShingles(normalizeQuestionText("Quel est le rôle principal de la mitochondrie dans la cellule ?"));
  assert.equal(jaccard(a, a), 1);
  const previous = [{ normalized: "Quel est le rôle principal de la mitochondrie dans la cellule ?", origin: "session" as const }];
  assert.equal(findDuplicate("Quel est le rôle principal de la mitochondrie dans la cellule animale ?", previous)?.kind, "similar");
  assert.equal(findDuplicate("QUEL est le rôle principal de la mitochondrie, dans la cellule", previous)?.kind, "exact");
  assert.equal(findDuplicate("Quelle molécule transporte l’oxygène dans le sang ?", previous), null);
});

test("fresh passages exclude those already used in the session", () => {
  const sources = [{ id: "p1", text: "a" }, { id: "p2", text: "b" }, { id: "p3", text: "c" }, { text: "sans identifiant" }];
  const first = pickFreshPassages(sources, ["id:p1"], 2);
  assert.deepEqual(first.keys, ["id:p2", "id:p3"]);
  const other = pickFreshPassages(sources, ["id:p1"], 2, 2);
  assert.deepEqual(other.passages, [{ text: "sans identifiant" }]);
  assert.equal(passageKey({ text: "Même  TEXTE" }), passageKey({ text: "même texte" }));
});

test("plan rotates between concepts and never repeats one twice in a row when others exist", () => {
  const plan = buildPlan([{ id: "a", weight: 1 }, { id: "b", weight: 1 }, { id: "c", weight: 1 }], 6, (index) => (index % 2 ? "open" : "mcq"));
  assert.deepEqual(plan.map((slot) => slot.conceptId), ["a", "b", "c", "a", "b", "c"]);
  assert.deepEqual(plan.map((slot) => slot.type), ["mcq", "open", "mcq", "open", "mcq", "open"]);
  // Ciblé : le concept le plus faible revient plus souvent, sans jamais être répété deux fois de suite.
  const weighted = buildPlan([{ id: "faible", weight: weaknessWeight(0) }, { id: "moyen", weight: weaknessWeight(50) }, { id: "fort", weight: weaknessWeight(90) }], 8, () => "open");
  const ids = weighted.map((slot) => slot.conceptId);
  assert.ok(ids.filter((id) => id === "faible").length > ids.filter((id) => id === "fort").length);
  for (let index = 1; index < ids.length; index += 1) assert.notEqual(ids[index], ids[index - 1]);
  assert.equal(nextConcept([{ id: "seul", weight: 1 }], ["seul"]), "seul");
});

/** Modèle simulé qui renvoie toujours la même question. */
function stubbornDeps(session: string[], calls: GenerationRequest[]): GenerationDeps<{ prompt: string }> {
  return {
    retrieve: async () => Array.from({ length: 8 }, (_, index) => ({ id: "p" + index, text: "passage " + index })),
    generate: async (request) => { calls.push(request); return { prompt: "Quel est le rôle de la mitochondrie ?" }; },
    promptOf: (question) => question.prompt,
    usedSourceKeys: [],
    sessionQuestions: session,
    recentQuestions: async () => [],
  };
}

test("model returning the same question 5 times: only one kept, regeneration triggered, clear failure", async () => {
  const kept: string[] = [];
  const calls: GenerationRequest[] = [];
  const outcomes = [];
  for (let slot = 0; slot < 5; slot += 1) {
    const outcome = await generateDistinctQuestion({ conceptId: "c1", type: "mcq" }, [], stubbornDeps([...kept], calls));
    outcomes.push(outcome);
    if (outcome.ok) kept.push(outcome.question.prompt);
  }
  assert.equal(kept.length, 1);
  assert.deepEqual(outcomes.slice(1).map((outcome) => outcome.ok ? "ok" : outcome.reason), ["duplicate", "duplicate", "duplicate", "duplicate"]);
  // 1 génération pour la première question, puis 2 par emplacement (première + une seule régénération).
  assert.equal(calls.length, 1 + 4 * 2);
  const regeneration = calls[2]!;
  assert.equal(regeneration.attempt, "regeneration");
  assert.ok(regeneration.avoid.includes("Quel est le rôle de la mitochondrie ?"));
  // La régénération utilise d'autres passages que le premier essai.
  assert.notDeepEqual(regeneration.passages, calls[1]!.passages);
});

test("a duplicate followed by a distinct regenerated question is accepted", async () => {
  const prompts = ["Quel est le rôle de la mitochondrie ?", "Quelle molécule la mitochondrie produit-elle pour la cellule ?"];
  const deps = stubbornDeps(["Quel est le rôle de la mitochondrie ?"], []);
  deps.generate = async () => ({ prompt: prompts.shift()! });
  const outcome = await generateDistinctQuestion({ conceptId: "c1", type: "open" }, [], deps);
  assert.ok(outcome.ok && outcome.regenerated);
});

test("questions asked in the last 7 days on the same concept are also refused", async () => {
  const deps = stubbornDeps([], []);
  deps.recentQuestions = async () => ["Quel est le rôle de la mitochondrie ?"];
  const outcome = await generateDistinctQuestion({ conceptId: "c1", type: "mcq" }, [], deps);
  assert.deepEqual(outcome, { ok: false, reason: "duplicate" });
});

test("no fresh passage left for the concept: falls back to another concept, then reports clearly", async () => {
  const deps = stubbornDeps([], []);
  deps.usedSourceKeys = Array.from({ length: 8 }, (_, index) => "id:p" + index);
  const retrieved: string[] = [];
  deps.retrieve = async (conceptId) => { retrieved.push(conceptId); return Array.from({ length: 8 }, (_, index) => ({ id: "p" + index, text: "x" })); };
  assert.deepEqual(await generateDistinctQuestion({ conceptId: "c1", type: "mcq" }, ["c2"], deps), { ok: false, reason: "no-fresh-passages" });
  assert.deepEqual(retrieved, ["c1", "c2"]);
});
