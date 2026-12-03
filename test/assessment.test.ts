import assert from "node:assert/strict";
import test from "node:test";
import { calculateGrade, generatedQuestionSchema, gradeSchema, recognizeMcqAnswer } from "../lib/tutor/assessment.ts";

const options = { A: "alpha", B: "bêta", C: "gamma", D: "delta" };

test("recognizes French spoken or written MCQ labels and option text", () => {
  assert.equal(recognizeMcqAnswer("c'est la B", options), "B");
  assert.equal(recognizeMcqAnswer("la B", options), "B");
  assert.equal(recognizeMcqAnswer("réponse b", options), "B");
  assert.equal(recognizeMcqAnswer("bêta", options), "B");
  assert.equal(recognizeMcqAnswer("A ou B", options), null);
});

test("validates strict question and open-grading JSON", () => {
  assert.equal(generatedQuestionSchema.safeParse({ type: "mcq", prompt: "Question suffisamment longue ?", conceptIds: ["11111111-1111-4111-8111-111111111111"], options, correctOption: "B", explanation: "Réponse B." }).success, true);
  assert.equal(gradeSchema.safeParse({ criteria: [{ id: "c1", points: 1, justification: "Bien", evidence: "preuve" }] }).success, false);
});

test("recalculates grade and clamps every criterion to its stored maximum", () => {
  const rubric = [
    { id: "c1", description: "Exactitude", maxPoints: 2 },
    { id: "c2", description: "Raisonnement", maxPoints: 3 },
    { id: "c3", description: "Exemple", maxPoints: 1 },
  ];
  const result = calculateGrade(rubric, { criteria: [
    { id: "c1", points: 8, justification: "Bien", evidence: "preuve" },
    { id: "c2", points: -4, justification: "À revoir", evidence: "" },
    { id: "c3", points: 1, justification: "Bien", evidence: "exemple" },
  ] });
  assert.equal(result.score, 50);
  assert.deepEqual(result.details.map((criterion) => criterion.points), [2, 0, 1]);
  assert.throws(() => calculateGrade(rubric, { criteria: [
    { id: "other", points: 1, justification: "Non", evidence: "" },
    { id: "c2", points: 1, justification: "Oui", evidence: "" },
    { id: "c3", points: 1, justification: "Oui", evidence: "" },
  ] }));
});
