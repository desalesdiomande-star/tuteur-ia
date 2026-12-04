import assert from "node:assert/strict";
import test from "node:test";
import { EMPTY_ANSWER_REASON, OFF_TOPIC_REASON, answerRelevance, constrainedGradeSchema, gradeOpenAnswer } from "../lib/server/open-grading-core.ts";
import { validateOpen, type ModelQuestion } from "../lib/server/question-validator.ts";
import type { Grade } from "../lib/tutor/assessment.ts";

const question = {
  prompt: "Explique le rôle de la mitochondrie dans la production d’énergie de la cellule.",
  rubric: [
    { id: "c1", description: "Cite la production d’ATP", maxPoints: 2 },
    { id: "c2", description: "Mentionne la respiration cellulaire", maxPoints: 2 },
    { id: "c3", description: "Relie à l’énergie de la cellule", maxPoints: 1 },
  ],
  sources: [{ text: "La mitochondrie produit l’ATP, la principale source d’énergie de la cellule, par la respiration cellulaire." }],
};

const passages = question.sources;
function open(rubric: { description: string; points: number }[]): Extract<ModelQuestion, { type: "open" }> {
  return { type: "open", prompt: question.prompt, rubric, evidence: "La mitochondrie produit l’ATP, la principale source d’énergie" };
}

test("rubric accepted: 3 distinct integer criteria summing to the scale (5)", () => {
  assert.deepEqual(validateOpen(open([{ description: "ATP", points: 2 }, { description: "Respiration", points: 2 }, { description: "Énergie", points: 1 }]), passages), []);
});

test("rubric rejected: sum different from the scale, non-integer points, duplicate criteria", () => {
  const messages = (rubric: { description: string; points: number }[]) => validateOpen(open(rubric), passages).map((issue) => issue.message).join(" | ");
  assert.match(messages([{ description: "ATP", points: 2 }, { description: "Respiration", points: 2 }, { description: "Énergie", points: 2 }]), /doit valoir 5 \(reçu : 6\)/);
  assert.match(messages([{ description: "ATP", points: 2.5 }, { description: "Respiration", points: 1.5 }, { description: "Énergie", points: 1 }]), /nombre entier/);
  assert.match(messages([{ description: "ATP", points: 0 }, { description: "Respiration", points: 4 }, { description: "Énergie", points: 1 }]), /nombre entier de points, au moins 1/);
  assert.match(messages([{ description: "Cite l’ATP", points: 2 }, { description: "cite l ATP", points: 2 }, { description: "Énergie", points: 1 }]), /distincts/);
});

test("empty or non-answers score 0 with an explanation, without calling the model", async () => {
  let called = false;
  const generate = async (): Promise<Grade> => { called = true; throw new Error("ne doit pas être appelé"); };
  for (const answer of ["", "   ", "je sais pas", "Je ne sais pas", "?", "aucune idée"]) {
    const result = await gradeOpenAnswer(question, answer, generate);
    assert.equal(result.score, 0, answer);
    assert.ok(result.details.every((criterion) => criterion.points === 0 && criterion.justification === EMPTY_ANSWER_REASON));
  }
  assert.equal(called, false);
});

test("off-topic answer scores 0 without courtesy points", async () => {
  assert.equal(answerRelevance(question, "Le football se joue avec onze joueurs sur un terrain gazonné."), "off-topic");
  const result = await gradeOpenAnswer(question, "Le football se joue avec onze joueurs sur un terrain gazonné.", async () => { throw new Error("non"); });
  assert.equal(result.score, 0);
  assert.equal(result.details[0]!.justification, OFF_TOPIC_REASON);
});

test("criterion without evidence actually present in the answer scores 0; total recomputed by the server", async () => {
  const answer = "La mitochondrie fabrique de l’ATP grâce à la respiration cellulaire.";
  const result = await gradeOpenAnswer(question, answer, async () => ({ criteria: [
    { id: "c1", points: 2, justification: "ATP cité.", evidence: "fabrique de l’ATP" },
    { id: "c2", points: 2, justification: "Respiration mentionnée.", evidence: "respiration cellulaire" },
    // Preuve inventée : absente de la réponse → 0.
    { id: "c3", points: 1, justification: "Lien avec l’énergie.", evidence: "source d’énergie de la cellule" },
  ] }));
  assert.deepEqual(result.details.map((criterion) => criterion.points), [2, 2, 0]);
  assert.match(result.details[2]!.justification, /0 point/);
  assert.equal(result.score, 80);
});

test("grading schema rejects points outside [0, max] and unknown or missing criteria", () => {
  const schema = constrainedGradeSchema(question.rubric);
  const base = [
    { id: "c1", points: 2, justification: "ok", evidence: "" },
    { id: "c2", points: 1, justification: "ok", evidence: "" },
    { id: "c3", points: 1, justification: "ok", evidence: "" },
  ];
  assert.equal(schema.safeParse({ criteria: base }).success, true);
  assert.equal(schema.safeParse({ criteria: [{ ...base[0]!, points: 3 }, base[1], base[2]] }).success, false);
  assert.equal(schema.safeParse({ criteria: [{ ...base[0]!, points: -1 }, base[1], base[2]] }).success, false);
  assert.equal(schema.safeParse({ criteria: [{ ...base[0]!, id: "c9" }, base[1], base[2]] }).success, false);
  assert.equal(schema.safeParse({ criteria: [{ ...base[0]!, justification: "" }, base[1], base[2]] }).success, false);
});
