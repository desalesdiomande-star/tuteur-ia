import assert from "node:assert/strict";
import test from "node:test";
import { remainingExamQuestionIndexes } from "../lib/tutor/exam-preparation.ts";

test("resumes at the next unprepared question and ignores duplicate prepared ids", () => {
  assert.deepEqual(remainingExamQuestionIndexes(["a", "b", "c"], 5), [3, 4]);
  assert.deepEqual(remainingExamQuestionIndexes(["a", "b", "b"], 5), [2, 3, 4]);
  assert.deepEqual(remainingExamQuestionIndexes(["a", "b", "c"], 3), []);
});
