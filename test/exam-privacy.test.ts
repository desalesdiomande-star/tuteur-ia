import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { AMBIGUOUS_MCQ_MESSAGE, GENERIC_WRONG_REASON, isExamInProgress, mcqResult, mcqScore, redactMessagesForSession } from "../lib/tutor/correction.ts";
import { gradeExamCopy, type ExamCopyItem } from "../lib/server/exam-finalize-core.ts";
import { calculateExamScore } from "../lib/tutor/exam.ts";
import { formatScoreOn20 } from "../lib/tutor/score.ts";
import { recognizeMcqAnswer } from "../lib/tutor/assessment.ts";

const options = { A: "Le noyau", B: "La mitochondrie", C: "Le ribosome", D: "Le lysosome" };
const mcq = { type: "mcq" as const, conceptIds: ["k1"], options, correctOption: "B" as const, explanation: "La mitochondrie produit l’ATP.", optionReasons: { A: "Le noyau contient l’ADN.", C: "Le ribosome fabrique les protéines.", D: "Le lysosome digère les déchets." }, points: 2, sources: [{ text: "passage" }] };
const open = { type: "open" as const, prompt: "Explique le rôle de la mitochondrie.", conceptIds: ["k2"], rubric: [{ id: "c1", description: "ATP", maxPoints: 2 }, { id: "c2", description: "Respiration", maxPoints: 2 }, { id: "c3", description: "Énergie", maxPoints: 1 }], points: 5, sources: [] };

test("MCQ correction: your answer and why it is wrong, then the right answer and why; note follows the verdict", () => {
  const wrong = mcqResult(mcq, "C");
  assert.deepEqual([wrong.selected, wrong.selectedText, wrong.correct, wrong.selectedReason], ["C", "Le ribosome", false, "Le ribosome fabrique les protéines."]);
  assert.deepEqual([wrong.correctOption, wrong.correctText, wrong.explanation], ["B", "La mitochondrie", "La mitochondrie produit l’ATP."]);
  assert.equal(mcqScore(wrong), 0);
  const right = mcqResult(mcq, "B");
  assert.equal(right.correct, true);
  assert.equal(mcqScore(right), 100);
  assert.equal(formatScoreOn20(mcqScore(right)), "20/20");
  // Ancienne question sans raisons enregistrées.
  assert.equal(mcqResult({ ...mcq, optionReasons: undefined }, "A").selectedReason, GENERIC_WRONG_REASON);
});

test("ambiguous answers (« B ou C », « je sais pas ») get no note but a request for precision", () => {
  assert.equal(recognizeMcqAnswer("B ou C", options), null);
  assert.equal(recognizeMcqAnswer("je sais pas", options), null);
  assert.match(AMBIGUOUS_MCQ_MESSAGE, /Précise une seule lettre/);
  assert.match(AMBIGUOUS_MCQ_MESSAGE, /Aucune note/);
});

test("exam in progress: messages sent to the browser carry no result, no sources", () => {
  const messages = [
    { id: "1", sources: [{ text: "indice" }], assessment_question: { prompt: "Q ?", options, sources: [{ text: "indice" }], answer: "B", result: { score: 100, result: { correctOption: "B" } } } },
    { id: "2", sources: [], assessment_question: null },
  ];
  const redacted = redactMessagesForSession(messages, { mode: "examen", status: "active" });
  const question = redacted[0]!.assessment_question as Record<string, unknown>;
  assert.equal("result" in question, false);
  assert.deepEqual(question.sources, []);
  assert.deepEqual(redacted[0]!.sources, []);
  assert.equal(question.answer, "B");
  assert.equal(JSON.stringify(redacted).includes("correctOption"), false);
  // Après la remise (ou hors examen), tout est visible.
  assert.equal(redactMessagesForSession(messages, { mode: "examen", status: "ended" }), messages);
  assert.equal(isExamInProgress({ mode: "quiz", status: "active" }), false);
});

test("exam API: the assess route checks the exam before returning any stored result", () => {
  const source = readFileSync("app/api/sessions/[id]/assess/route.ts", "utf8");
  const examBranch = source.search(/if \(session\.mode === "examen"\) \{\r?\n/);
  const storedResult = source.indexOf("result: assessment.assessment_result");
  assert.ok(examBranch > 0 && storedResult > examBranch, "le mode examen doit être traité avant tout renvoi de résultat");
  // Fin de la branche examen (CRLF ou LF selon le poste).
  const branchEnd = source.slice(examBranch).search(/\r?\n {2}\}\r?\n/) + examBranch;
  const branch = source.slice(examBranch, branchEnd);
  assert.ok(branch.includes("saved_for_exam"));
  assert.equal(/score|correctOption|explanation|sources/.test(branch.replace(/assessment_result/g, "")), false);
});

const items = (): ExamCopyItem[] => [
  { assessmentId: "a1", answer: "c'est la B", question: mcq },
  { assessmentId: "a2", answer: "La mitochondrie produit de l’ATP par respiration.", question: open },
  { assessmentId: "a3", answer: null, question: { ...mcq, conceptIds: ["k3"] } },
];

test("finalize: a grading failure midway publishes nothing; the retry reuses the corrections put aside", async () => {
  const pending = new Map<string, { score: number; result: Record<string, unknown> }>();
  let openCalls = 0;
  await assert.rejects(gradeExamCopy(items(), {
    gradeOpen: async () => { openCalls += 1; throw new Error("429"); },
    savePending: async (id, graded) => { pending.set(id, graded); },
  }));
  // Seule la correction du QCM a été mise de côté (chiffrée côté route) ; rien n'est publié.
  assert.deepEqual([...pending.keys()], ["a1"]);
  const retried = await gradeExamCopy(items().map((item) => ({ ...item, existing: pending.get(item.assessmentId) ?? null })), {
    gradeOpen: async () => { openCalls += 1; return { score: 80, details: [{ id: "c1", points: 2 }, { id: "c2", points: 2 }, { id: "c3", points: 0 }] }; },
    savePending: async (id, graded) => { pending.set(id, graded); },
  });
  assert.equal(openCalls, 2);
  assert.deepEqual(retried.map((item) => item.score), [100, 80, 0]);
});

test("exam note is computed on all questions, unanswered included, and shown on 20", async () => {
  const details = [{ id: "c1", points: 2 }, { id: "c2", points: 2 }, { id: "c3", points: 0 }];
  const graded = await gradeExamCopy(items(), { gradeOpen: async () => ({ score: 80, details }), savePending: async () => {} });
  const final = calculateExamScore(graded.map((item) => ({ ...item })), 3);
  // MCQ 2/2 + ouverte 4/5 + MCQ sans réponse 0/2 → 6/9 → 13,33/20 → 13,5/20
  assert.equal(final.earnedPoints, 6);
  assert.equal(final.totalPoints, 9);
  assert.equal(final.answeredCount, 2);
  assert.equal(formatScoreOn20(final.score), "13,5/20");
});
