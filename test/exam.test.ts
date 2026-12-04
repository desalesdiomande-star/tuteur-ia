import assert from "node:assert/strict";
import test from "node:test";
import { calculateExamScore, isPastDeadline, plural, questionPercent } from "../lib/tutor/exam.ts";

test("each question has the same weight and unanswered questions count as 0", () => {
  const result = calculateExamScore([
    { type: "mcq", answered: true, result: { selected: "A", correctOption: "A" } },
    { type: "open", answered: true, maxPoints: 5, criterionMaxPoints: { a: 2, b: 3 }, result: { criteria: [{ id: "a", points: 2 }, { id: "b", points: 1 }] } },
    { type: "open", answered: false, maxPoints: 4 },
  ]);
  // (100 + 60 + 0) / 3
  assert.deepEqual(result, { questionCount: 3, answeredCount: 2, score: 53.33 });
});

test("scores over all planned questions, even if some were never generated", () => {
  const result = calculateExamScore([{ type: "mcq", answered: true, result: { selected: "B", correctOption: "B" } }], 4);
  assert.deepEqual(result, { questionCount: 4, answeredCount: 1, score: 25 });
});

test("wrong MCQ answer scores 0", () => {
  assert.equal(questionPercent({ type: "mcq", answered: true, result: { selected: "C", correctOption: "B" } }), 0);
  assert.equal(questionPercent({ type: "mcq", answered: true, result: { selected: null, correctOption: "B" } }), 0);
});

test("bounds each open answer criterion against the stored rubric", () => {
  const result = calculateExamScore([{ type: "open", answered: true, maxPoints: 5, criterionMaxPoints: { c1: 2, c2: 3 }, result: { criteria: [{ id: "c1", points: 9 }, { id: "c2", points: -4 }] } }]);
  assert.equal(result.score, 40);
});

test("refuses answers at or after the server deadline", () => {
  const deadline = "2030-01-01T00:00:00.000Z";
  assert.equal(isPastDeadline(deadline, Date.parse("2029-12-31T23:59:59.999Z")), false);
  assert.equal(isPastDeadline(deadline, Date.parse(deadline)), true);
  assert.equal(isPastDeadline(deadline, Date.parse("2030-01-01T00:00:01.000Z")), true);
  assert.equal(isPastDeadline("pas une date"), true);
});

test("singular and plural agreement", () => {
  assert.equal(plural(0, "question"), "0 question");
  assert.equal(plural(1, "question"), "1 question");
  assert.equal(plural(3, "question"), "3 questions");
  assert.equal(plural(2, "réponse enregistrée", "réponses enregistrées"), "2 réponses enregistrées");
});
