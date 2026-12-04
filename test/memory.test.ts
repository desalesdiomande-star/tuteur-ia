import assert from "node:assert/strict";
import test from "node:test";
import { buildConceptMemory, memoryContext, memoryNeedsRefresh, type MemoryEvaluation } from "../lib/tutor/memory.ts";

const mcqWrong: MemoryEvaluation = {
  assessmentId: "a1", assessedAt: "2026-12-01T10:00:00Z", conceptScore: 0,
  result: { type: "mcq", selected: "B", correctOption: "C", correctText: "La mitochondrie" },
};
const openPartial: MemoryEvaluation = {
  assessmentId: "a2", assessedAt: "2026-12-02T10:00:00Z", conceptScore: 50,
  result: { type: "open", criteria: [
    { description: "Définit la respiration", points: 2, maxPoints: 2, justification: "Correct" },
    { description: "Cite l'ATP", points: 0, maxPoints: 2, justification: "ATP absent" },
  ] },
};
const mcqRight: MemoryEvaluation = {
  assessmentId: "a3", assessedAt: "2026-12-03T10:00:00Z", conceptScore: 100,
  result: { type: "mcq", selected: "A", correctOption: "A", correctText: "Le glucose" },
};

test("no memory below two evaluations", () => {
  assert.equal(buildConceptMemory([]), null);
  assert.equal(buildConceptMemory([mcqWrong]), null);
  // La même évaluation répétée ne compte qu'une fois.
  assert.equal(buildConceptMemory([mcqWrong, mcqWrong]), null);
});

test("memory cites the source evaluations and only observed facts", () => {
  const memory = buildConceptMemory([mcqWrong, openPartial, mcqRight])!;
  assert.equal(memory.assessmentCount, 3);
  assert.deepEqual(memory.sourceAssessmentIds, ["a3", "a2", "a1"]);
  assert.match(memory.content, /^3 évaluations, moyenne 10\/20 · 2 sous 12\/20 · difficulté récurrente/);
  assert.match(memory.content, /Dernière évaluation le 3 décembre 2026 : 20\/20\.$/);
  assert.deepEqual(memory.recurringErrors.map((item) => item.assessmentId), ["a2", "a1"]);
  assert.match(memory.recurringErrors[0]!.text, /Cite l'ATP.*0\/2.*ATP absent/);
  assert.match(memory.recurringErrors[1]!.text, /bonne réponse était « La mitochondrie » \(réponse donnée : B\)/);
  assert.deepEqual(memory.acquiredPoints.map((item) => item.assessmentId), ["a3", "a2"]);
});

test("unanswered exam question is recorded as such", () => {
  const memory = buildConceptMemory([
    { assessmentId: "x", assessedAt: "2026-12-01T00:00:00Z", conceptScore: 0, result: { type: "open", unanswered: true } },
    { assessmentId: "y", assessedAt: "2026-12-02T00:00:00Z", conceptScore: 70, result: null },
  ])!;
  assert.deepEqual(memory.recurringErrors.map((item) => item.text), ["Question laissée sans réponse."]);
  assert.deepEqual(memory.acquiredPoints.map((item) => item.text), ["Évaluation réussie (14/20)."]);
  assert.doesNotMatch(memory.content, /récurrente/);
});

test("refresh only when the set of source evaluations changes", () => {
  assert.equal(memoryNeedsRefresh(["a", "b"], ["b", "a"]), false);
  assert.equal(memoryNeedsRefresh(["a", "b"], ["a", "b", "c"]), true);
  assert.equal(memoryNeedsRefresh(null, ["a", "b"]), true);
});

test("compact context stays under the character budget", () => {
  const memory = buildConceptMemory([mcqWrong, openPartial])!;
  const context = memoryContext([{ conceptTitle: "Respiration", ...memory }], 900);
  assert.match(context, /^Mémoire pédagogique/);
  assert.match(context, /Respiration/);
  assert.ok(context.length <= 900);
  assert.equal(memoryContext([]), "");
  assert.equal(memoryContext([{ conceptTitle: "X", ...memory }], 20), "");
});
