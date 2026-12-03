import assert from "node:assert/strict";
import test from "node:test";
import { calculateExamScore, isPastDeadline } from "../lib/tutor/exam.ts";

test("calculates the weighted exam score including unanswered questions", () => {
  const result = calculateExamScore([
    { type: "mcq", answered: true, result: { selected: "A", correctOption: "A" } },
    { type: "open", answered: true, maxPoints: 5, criterionMaxPoints: { a: 2, b: 3 }, result: { criteria: [{ id: "a", points: 2 }, { id: "b", points: 1 }] } },
    { type: "open", answered: false, maxPoints: 4 },
  ]);
  assert.deepEqual(result, { earnedPoints: 4, possiblePoints: 10, answeredCount: 2, score: 40 });
});

test("bounds each open answer criterion against the stored rubric", () => {
  const result = calculateExamScore([{ type: "open", answered: true, maxPoints: 5, criterionMaxPoints: { c1: 2, c2: 3 }, result: { criteria: [{ id: "c1", points: 9 }, { id: "c2", points: -4 }] } }]);
  assert.equal(result.earnedPoints, 2);
  assert.equal(result.score, 40);
});

test("refuses answers at or after the server deadline", () => {
  const deadline = "2030-01-01T00:00:00.000Z";
  assert.equal(isPastDeadline(deadline, Date.parse("2029-12-31T23:59:59.999Z")), false);
  assert.equal(isPastDeadline(deadline, Date.parse(deadline)), true);
  assert.equal(isPastDeadline(deadline, Date.parse("2030-01-01T00:00:01.000Z")), true);
});
