import assert from "node:assert/strict";
import test from "node:test";
import { createSingleFlight, gradeExamCopy, type ExamCopyItem } from "../lib/server/exam-finalize-core.ts";
import { examRecap, mergeExamResults, questionVerdict, redactMessagesForSession, submitConfirmation } from "../lib/tutor/correction.ts";
import { calculateExamScore } from "../lib/tutor/exam.ts";
import { formatScoreOn20 } from "../lib/tutor/score.ts";

const options = { A: "Le noyau", B: "La mitochondrie", C: "Le ribosome", D: "Le lysosome" };
const mcq = (id: string) => ({ type: "mcq" as const, conceptIds: [id], options, correctOption: "B" as const, explanation: "La mitochondrie produit l’ATP.", optionReasons: { A: "Le noyau contient l’ADN.", C: "Fabrique les protéines.", D: "Digère les déchets." }, points: 2, sources: [{ text: "passage" }] });
const open = { type: "open" as const, prompt: "Explique le rôle de la mitochondrie.", conceptIds: ["k-open"], rubric: [{ id: "c1", description: "ATP", maxPoints: 2 }, { id: "c2", description: "Respiration", maxPoints: 2 }, { id: "c3", description: "Énergie", maxPoints: 1 }], points: 5, sources: [] };

/** Messages d'examen tels que la page les construit (question publique + éventuelle correction). */
function examMessages(ids: string[], answers: Record<string, string>) {
  return ids.map((id, index) => ({
    id: "m" + index, sources: [] as unknown[],
    assessment_question: { clientAssessmentId: id, type: (id === "q-open" ? "open" : "mcq") as "mcq" | "open", prompt: "Question " + (index + 1) + " ?", options, sources: [] as unknown[], answer: answers[id] ?? "" } as {
      clientAssessmentId: string; type: "mcq" | "open"; prompt: string; options: typeof options; sources: unknown[]; answer: string; result?: { score: number; result: Record<string, unknown> };
    },
  }));
}

async function gradeAll(items: ExamCopyItem[]) {
  return gradeExamCopy(items, {
    gradeOpen: async () => ({ score: 60, details: [{ id: "c1", points: 2 }, { id: "c2", points: 1 }, { id: "c3", points: 0 }] }),
    savePending: async () => {},
  });
}

test("ended exam of 3 questions: every question is reachable and shows its own correction", async () => {
  const ids = ["q1", "q-open", "q3"];
  const answers = { q1: "c'est la B", "q-open": "La mitochondrie produit de l’ATP par la respiration.", q3: "" };
  const graded = await gradeAll([
    { assessmentId: "q1", answer: answers.q1, question: mcq("k1") },
    { assessmentId: "q-open", answer: answers["q-open"], question: open },
    { assessmentId: "q3", answer: null, question: mcq("k3") },
  ]);
  // Réponse du serveur après la remise : la correction de TOUTES les questions.
  const results = graded.map((item) => ({ clientAssessmentId: item.assessmentId, score: item.score, result: item.result }));
  assert.equal(results.length, 3);
  const ended = mergeExamResults(examMessages(ids, answers), results);
  for (const message of ended) assert.ok(message.assessment_question.result, "correction présente pour " + message.assessment_question.clientAssessmentId);
  assert.deepEqual(ended.map((message) => questionVerdict(message.assessment_question.result)), ["correct", "partial", "unanswered"]);

  const recap = examRecap(ended.map((message) => message.assessment_question));
  assert.deepEqual(recap.map((row) => row.index), [0, 1, 2]);
  assert.deepEqual(recap.map((row) => row.typeLabel), ["QCM", "Question ouverte", "QCM"]);
  assert.equal(recap[0]!.yourAnswer, "B — La mitochondrie");
  assert.equal(recap[0]!.correctAnswer, "B — La mitochondrie");
  assert.equal(recap[2]!.yourAnswer, "Sans réponse");
  assert.deepEqual(recap.map((row) => formatScoreOn20(row.score ?? 0)), ["20/20", "12/20", "0/20"]);
  // Une session terminée n'est plus expurgée : la page renvoie toutes les corrections.
  assert.equal(redactMessagesForSession(ended, { mode: "examen", status: "ended" }), ended);
});

test("during the exam no correction is reachable: redacted messages, neutral verdicts, recap without grade", () => {
  const leaked = mergeExamResults(examMessages(["q1", "q2", "q3"], { q1: "B" }), [{ clientAssessmentId: "q1", score: 100, result: { correctOption: "B", explanation: "x" } }]);
  const visible = redactMessagesForSession(leaked, { mode: "examen", status: "active" });
  for (const message of visible) {
    const question = message.assessment_question as Record<string, unknown>;
    assert.equal("result" in question, false);
    assert.equal(questionVerdict(question.result as never), "pending");
  }
  assert.equal(JSON.stringify(visible).includes("correctOption"), false);
  assert.equal(JSON.stringify(visible).includes("explanation"), false);
});

test("submit: confirmation counts unanswered questions", () => {
  assert.equal(submitConfirmation(1), "1 question sans réponse comptera 0. Rendre quand même ?");
  assert.equal(submitConfirmation(3), "3 questions sans réponse compteront 0. Rendre quand même ?");
  assert.match(submitConfirmation(0), /Rendre l’examen maintenant/);
});

test("exam of 2 questions, only 1 answered, submitted: immediate correction on 2 questions, both reachable", async () => {
  const graded = await gradeAll([
    { assessmentId: "q1", answer: "B", question: mcq("k1") },
    { assessmentId: "q2", answer: "", question: mcq("k2") },
  ]);
  const final = calculateExamScore(graded, 2);
  assert.equal(final.questionCount, 2);
  assert.equal(final.answeredCount, 1);
  assert.equal(formatScoreOn20(final.score), "10/20"); // 2 points sur 4
  const ended = mergeExamResults(examMessages(["q1", "q2"], { q1: "B" }), graded.map((item) => ({ clientAssessmentId: item.assessmentId, score: item.score, result: item.result })));
  assert.deepEqual(ended.map((message) => questionVerdict(message.assessment_question.result)), ["correct", "unanswered"]);
  assert.equal((ended[1]!.assessment_question.result!.result as { correctOption?: string }).correctOption, "B");
});

test("double click / replayed request: a single correction runs, both callers get the same result", async () => {
  const singleFlight = createSingleFlight<{ score: number }>();
  let runs = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const run = async () => { runs += 1; await gate; return { score: 50 }; };
  const first = singleFlight("user:exam", run);
  const second = singleFlight("user:exam", run);
  release();
  assert.deepEqual(await Promise.all([first, second]), [{ score: 50 }, { score: 50 }]);
  assert.equal(runs, 1);
  // Une fois terminée, une nouvelle demande relance (elle lira alors l'examen déjà clôturé).
  await singleFlight("user:exam", run);
  assert.equal(runs, 2);
});
