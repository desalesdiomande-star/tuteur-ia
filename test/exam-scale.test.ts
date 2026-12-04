import assert from "node:assert/strict";
import test from "node:test";
import { EXAM_TOTAL_POINTS, allocateExamPoints, earnedPointsOf, examQuestionTypes, examTotalError, formatPoints, formatQuestionPoints, isExamTotalValid, rebalanceExamPoints, sumPoints } from "../lib/tutor/exam-scale.ts";
import { calculateExamScore } from "../lib/tutor/exam.ts";
import { examRecap, recapTotals } from "../lib/tutor/correction.ts";
import { gradeExamCopy } from "../lib/server/exam-finalize-core.ts";
import { validateOpen } from "../lib/server/question-validator.ts";

test("example from the brief: 4/5 + 3/5 + 2/4 + 5/6 = 14/20 (sum of points, never an average)", () => {
  const questions = [
    { max: 5, earned: 4 }, { max: 5, earned: 3 }, { max: 4, earned: 2 }, { max: 6, earned: 5 },
  ].map((item) => ({ type: "open" as const, answered: true, maxPoints: item.max, result: { points: item.earned, maxPoints: item.max } }));
  const final = calculateExamScore(questions);
  assert.equal(final.totalPoints, 20);
  assert.equal(final.earnedPoints, 14);
  assert.equal(`${formatPoints(final.earnedPoints)}/${formatPoints(final.totalPoints)}`, "14/20");
  // Une moyenne des notes par question (16, 12, 10, 16,67 sur 20) donnerait 13,67 : ce n'est pas la règle.
  assert.notEqual(final.earnedPoints, 13.67);
  // Chaque question s'affiche sur son propre barème.
  assert.deepEqual(questions.map((item) => formatQuestionPoints(item.result.points, item.maxPoints)), ["4/5", "3/5", "2/4", "5/6"]);
});

test("planned scale always totals exactly 20 points, whatever the number of questions (1 to 20)", () => {
  for (let count = 1; count <= 20; count += 1) {
    const types = examQuestionTypes(count);
    const points = allocateExamPoints(types);
    assert.ok(points, `barème impossible pour ${count} questions`);
    assert.equal(sumPoints(points!), EXAM_TOTAL_POINTS, `${count} questions`);
    types.forEach((type, index) => assert.ok(points![index]! >= (type === "open" ? 3 : 1)));
  }
  assert.deepEqual(allocateExamPoints(["mcq", "open", "mcq", "open"]), [3, 7, 3, 7]);
  assert.equal(allocateExamPoints(Array.from({ length: 21 }, () => "mcq" as const)), null);
});

test("partial start: MCQs are rebalanced to reach 20; impossible scale is refused with an explanation", () => {
  const balanced = rebalanceExamPoints([{ type: "mcq", points: 3 }, { type: "open", points: 7 }, { type: "mcq", points: 3 }]);
  assert.ok(balanced);
  assert.equal(sumPoints(balanced!), 20);
  assert.equal(balanced![1], 7);
  assert.equal(rebalanceExamPoints([{ type: "open", points: 7 }]), null);
  assert.equal(isExamTotalValid([7, 7, 3]), false);
  assert.match(examTotalError([7, 7, 3]), /vaut 17 points au lieu de 20 : l’examen ne peut pas être validé/);
});

test("an open question rubric must sum to its own scale", () => {
  const open = (points: number[]) => ({ type: "open" as const, prompt: "Explique le rôle de la mitochondrie dans la cellule.", evidence: "La mitochondrie produit l’ATP de la cellule", rubric: points.map((value, index) => ({ description: "Critère " + "abcde"[index], points: value })) });
  const passages = [{ text: "La mitochondrie produit l’ATP de la cellule par la respiration." }];
  assert.deepEqual(validateOpen(open([3, 2, 2]), passages, 7), []);
  assert.match(validateOpen(open([2, 2, 1]), passages, 7).map((issue) => issue.message).join(" "), /doit valoir 7/);
});

test("unanswered or ungraded questions never earn points automatically", async () => {
  const options = { A: "a", B: "b", C: "c", D: "d" };
  const graded = await gradeExamCopy([
    { assessmentId: "q1", answer: "B", maxPoints: 4, question: { type: "mcq", conceptIds: ["k"], options, correctOption: "B", explanation: "x", sources: [] } },
    { assessmentId: "q2", answer: null, maxPoints: 6, question: { type: "mcq", conceptIds: ["k"], options, correctOption: "A", explanation: "x", sources: [] } },
    { assessmentId: "q3", answer: "B ou C", maxPoints: 5, question: { type: "mcq", conceptIds: ["k"], options, correctOption: "B", explanation: "x", sources: [] } },
    { assessmentId: "q4", answer: "La mitochondrie produit l’ATP.", maxPoints: 5, question: { type: "open", prompt: "Explique.", conceptIds: ["k"], rubric: [{ id: "c1", description: "ATP", maxPoints: 3 }, { id: "c2", description: "Rôle", maxPoints: 1 }, { id: "c3", description: "Lien", maxPoints: 1 }], sources: [] } },
  ], {
    gradeOpen: async () => ({ score: 80, details: [{ id: "c1", points: 3 }, { id: "c2", points: 1 }, { id: "c3", points: 0 }] }),
    savePending: async () => {},
  });
  assert.deepEqual(graded.map((item) => [item.earnedPoints, item.maxPoints]), [[4, 4], [0, 6], [0, 5], [4, 5]]);
  assert.equal(sumPoints(graded.map((item) => item.earnedPoints)), 8);
  assert.equal(sumPoints(graded.map((item) => item.maxPoints)), 20);
  // Une question non corrigée n'a pas de points (null), pas « juste » par défaut.
  assert.equal(earnedPointsOf(null, 5), null);
});

test("recap separates earned points, scale and final note", () => {
  const recap = examRecap([
    { clientAssessmentId: "q1", type: "mcq", points: 4, answer: "B", options: { A: "a", B: "b", C: "c", D: "d" }, result: { score: 100, result: { selected: "B", correctOption: "B", points: 4, maxPoints: 4 } } },
    { clientAssessmentId: "q2", type: "open", points: 16, answer: "texte", result: { score: 62.5, result: { points: 10, maxPoints: 16 } } },
  ]);
  assert.deepEqual(recap.map((row) => [row.earnedPoints, row.maxPoints]), [[4, 4], [10, 16]]);
  assert.deepEqual(recapTotals(recap), { earned: 14, total: 20, complete: true });
});
