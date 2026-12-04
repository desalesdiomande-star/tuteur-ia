import assert from "node:assert/strict";
import test from "node:test";
import { MODE_RULES, TUTOR_MODES, isTutorMode, questionTypeFor, rulesFor, weakestConcepts } from "../lib/tutor/modes.ts";

test("five modes with consistent rules", () => {
  assert.deepEqual([...TUTOR_MODES], ["comprendre", "réviser", "quiz", "examen", "ciblé"]);
  assert.equal(MODE_RULES.comprendre.graded, false);
  assert.equal(MODE_RULES.examen.freeChat, false);
  for (const mode of TUTOR_MODES) {
    const rules = MODE_RULES[mode];
    assert.equal(rules.graded, rules.questionTypes.length > 0, mode);
    assert.equal(rules.graded, rules.assessmentType !== null, mode);
  }
});

test("question types: quiz and exam alternate, revise and targeted ask open questions", () => {
  assert.deepEqual([0, 1, 2, 3].map((count) => questionTypeFor("quiz", count)), ["mcq", "open", "mcq", "open"]);
  assert.deepEqual([0, 1].map((count) => questionTypeFor("examen", count)), ["mcq", "open"]);
  assert.equal(questionTypeFor("réviser", 3), "open");
  assert.equal(questionTypeFor("ciblé", 0), "open");
  assert.equal(questionTypeFor("comprendre", 0), null);
});

test("unknown modes fall back to comprendre", () => {
  assert.equal(isTutorMode("libre"), false);
  assert.equal(rulesFor("libre").label, "Comprendre");
});

test("targeted mode keeps only measured concepts, weakest first, never invents a measure", () => {
  const concepts = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
  const progress = [{ concept_id: "a", mastery_score: "80" }, { concept_id: "c", mastery_score: 20 }, { concept_id: "b", mastery_score: 55.5 }];
  assert.deepEqual(weakestConcepts(concepts, progress).map((concept) => concept.id), ["c", "b", "a"]);
  assert.deepEqual(weakestConcepts(concepts, progress, 1).map((concept) => concept.id), ["c"]);
  assert.deepEqual(weakestConcepts(concepts, []), []);
});
