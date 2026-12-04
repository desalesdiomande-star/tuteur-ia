import assert from "node:assert/strict";
import test from "node:test";
import { MCQ_POINTS, OPEN_QUESTION_POINTS, calculateExamScore, isPastDeadline, plural, questionMaxPoints, questionPercent } from "../lib/tutor/exam.ts";
import { formatScoreOn20 } from "../lib/tutor/score.ts";

test("exam score = points earned / points planned for ALL questions, including unanswered", () => {
  const result = calculateExamScore([
    { type: "mcq", answered: true, maxPoints: 2, result: { selected: "A", correctOption: "A" } },
    { type: "open", answered: true, maxPoints: 5, criterionMaxPoints: { a: 2, b: 3 }, result: { criteria: [{ id: "a", points: 2 }, { id: "b", points: 1 }] } },
    { type: "open", answered: false, maxPoints: 5 },
  ]);
  // (2 + 3 + 0) / (2 + 5 + 5) = 5/12 → 41,67 % → 8,33/20 → 8,5/20 au demi-point
  assert.equal(result.earnedPoints, 5);
  assert.equal(result.totalPoints, 12);
  assert.equal(result.score, 41.67);
  assert.equal(result.answeredCount, 2);
  assert.equal(formatScoreOn20(result.score), "8,5/20");
});

test("an exam where nothing is answered scores 0/20", () => {
  const result = calculateExamScore([{ type: "mcq", answered: false, maxPoints: 2 }, { type: "open", answered: false, maxPoints: 5 }]);
  assert.equal(result.score, 0);
  assert.equal(formatScoreOn20(result.score), "0/20");
});

test("planned but never generated questions count with the average scale", () => {
  const result = calculateExamScore([{ type: "mcq", answered: true, maxPoints: 2, result: { selected: "B", correctOption: "B" } }], 4);
  assert.deepEqual({ questionCount: result.questionCount, score: result.score }, { questionCount: 4, score: 25 });
});

test("wrong or unrecognized MCQ answer scores 0", () => {
  assert.equal(questionPercent({ type: "mcq", answered: true, maxPoints: 2, result: { selected: "C", correctOption: "B" } }), 0);
  assert.equal(questionPercent({ type: "mcq", answered: true, maxPoints: 2, result: { selected: null, correctOption: "B" } }), 0);
});

test("bounds each open answer criterion against the stored rubric", () => {
  const result = calculateExamScore([{ type: "open", answered: true, maxPoints: 5, criterionMaxPoints: { c1: 2, c2: 3 }, result: { criteria: [{ id: "c1", points: 9 }, { id: "c2", points: -4 }] } }]);
  assert.equal(result.score, 40);
});

test("question scale: MCQ 2 points, open question = sum of its rubric", () => {
  assert.equal(questionMaxPoints({ type: "mcq" }), MCQ_POINTS);
  assert.equal(questionMaxPoints({ type: "open", rubric: [{ maxPoints: 2 }, { maxPoints: 2 }, { maxPoints: 1 }] }), OPEN_QUESTION_POINTS);
  assert.equal(questionMaxPoints({ type: "open", rubric: [{ maxPoints: 2 }, { maxPoints: 2 }, { maxPoints: 2 }] }), 6);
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
