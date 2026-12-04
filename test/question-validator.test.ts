import assert from "node:assert/strict";
import test from "node:test";
import { finalizeQuestion, isFrenchQuestion, modelQuestionSchema, shuffle, validateModelQuestion, validatedQuestionSchema, type ModelQuestion } from "../lib/server/question-validator.ts";
import { recognizeMcqAnswer } from "../lib/tutor/assessment.ts";

const passages = [
  { id: "p1", text: "La mitochondrie produit l’ATP, la principale source d’énergie de la cellule, par la respiration cellulaire." },
  { id: "p2", text: "Le noyau contient l’ADN et contrôle l’activité de la cellule." },
];

function mcq(overrides: Partial<Extract<ModelQuestion, { type: "mcq" }>> = {}): Extract<ModelQuestion, { type: "mcq" }> {
  return {
    type: "mcq",
    prompt: "Quel est le rôle principal de la mitochondrie dans la cellule ?",
    options: [
      { text: "Produire l’énergie (ATP)", correct: true, why: "" },
      { text: "Stocker l’ADN du noyau", correct: false, why: "C’est le rôle du noyau." },
      { text: "Synthétiser les protéines", correct: false, why: "C’est le rôle des ribosomes." },
      { text: "Digérer les déchets", correct: false, why: "C’est le rôle des lysosomes." },
    ],
    explanation: "La mitochondrie produit l’ATP par la respiration cellulaire.",
    evidence: "La mitochondrie produit l’ATP, la principale source d’énergie",
    ...overrides,
  };
}

const messages = (question: ModelQuestion) => validateModelQuestion(question, passages).map((issue) => issue.message).join(" | ");

test("a well-formed MCQ grounded in the passages is accepted", () => {
  assert.deepEqual(validateModelQuestion(mcq(), passages), []);
});

test("MCQ rejected: duplicated options (after normalization)", () => {
  const question = mcq();
  question.options[2] = { text: "produire l’ÉNERGIE (atp) ", correct: false, why: "x y z" };
  assert.match(messages(question), /toutes différentes/);
});

test("MCQ rejected: two correct answers, or none", () => {
  const two = mcq();
  two.options[1] = { ...two.options[1]!, correct: true };
  assert.match(messages(two), /exactement une option/);
  const none = mcq();
  none.options[0] = { ...none.options[0]!, correct: false, why: "faux" };
  assert.match(messages(none), /exactement une option/);
});

test("MCQ rejected: evidence absent from the retrieved passages", () => {
  assert.match(messages(mcq({ evidence: "La mitochondrie est le cerveau de la cellule selon le cours" })), /mot pour mot/);
  assert.match(messages(mcq({ evidence: "ATP" })), /au moins 15/);
});

test("MCQ rejected: forbidden options, empty option, unbalanced lengths, missing reason", () => {
  const forbidden = mcq();
  forbidden.options[3] = { text: "Toutes les réponses", correct: false, why: "Ambigu." };
  assert.match(messages(forbidden), /Options interdites/);
  const ab = mcq();
  ab.options[3] = { text: "A et B", correct: false, why: "Ambigu." };
  assert.match(messages(ab), /Options interdites/);
  const long = mcq();
  long.options[0] = { text: "Produire l’énergie de la cellule sous forme d’ATP grâce à la respiration cellulaire aérobie", correct: true, why: "" };
  assert.match(messages(long), /longueurs comparables/);
  const noReason = mcq();
  noReason.options[1] = { ...noReason.options[1]!, why: "" };
  assert.match(messages(noReason), /raison courte/);
  assert.equal(modelQuestionSchema.safeParse({ ...mcq(), options: mcq().options.slice(0, 3) }).success, false);
  assert.equal(modelQuestionSchema.safeParse({ ...mcq(), options: [...mcq().options.slice(0, 3), { text: "  ", correct: false, why: "x" }] }).success, false);
});

test("question rejected: not French, no question mark or instruction, about the app instead of the course", () => {
  assert.equal(isFrenchQuestion("What is the main role of the mitochondria in the cell?"), false);
  assert.match(messages(mcq({ prompt: "What is the main role of the mitochondria in the cell?" })), /français/);
  assert.match(messages(mcq({ prompt: "Le rôle principal de la mitochondrie dans la cellule" })), /consigne claire/);
  assert.equal(messages(mcq({ prompt: "Explique le rôle de la mitochondrie dans la cellule." })).includes("consigne"), false);
  assert.match(messages(mcq({ prompt: "Selon le passage fourni, que fait le tuteur de la mitochondrie ?" })), /contenu du cours/);
});

test("validator errors are sent back through the schema (the model gets a second chance with the reason)", () => {
  const result = validatedQuestionSchema("mcq", passages).safeParse(mcq({ evidence: "phrase inventée qui n’est nulle part" }));
  assert.equal(result.success, false);
  assert.match(result.error!.issues.map((issue) => issue.message).join(" "), /mot pour mot/);
  assert.equal(validatedQuestionSchema("open", passages).safeParse(mcq()).success, false);
});

test("shuffle: correct answer always first from the model → balanced letters over 400 shuffles (15–35 % each)", () => {
  const counts = { A: 0, B: 0, C: 0, D: 0 };
  for (let run = 0; run < 400; run += 1) {
    const stored = finalizeQuestion(mcq(), "c1");
    if (stored.type === "mcq") counts[stored.correctOption] += 1;
  }
  for (const [letter, count] of Object.entries(counts)) {
    const share = count / 400;
    assert.ok(share >= 0.15 && share <= 0.35, `${letter} correcte dans ${Math.round(share * 100)} % des cas`);
  }
});

test("after shuffle the correct letter is recomputed, reasons follow their options, « c'est la C » is recognized", () => {
  // rng déterministe : mélange qui place la bonne réponse (première) en C.
  const sequence = [3, 0, 1];
  const stored = finalizeQuestion(mcq(), "concept-1", () => sequence.shift()!);
  assert.equal(stored.type, "mcq");
  if (stored.type !== "mcq") return;
  assert.equal(stored.options[stored.correctOption], "Produire l’énergie (ATP)");
  assert.equal(stored.correctOption, "C");
  assert.deepEqual(stored.conceptIds, ["concept-1"]);
  assert.equal(stored.points, 2);
  assert.equal(stored.optionReasons?.C, undefined);
  for (const [letter, reason] of Object.entries(stored.optionReasons ?? {})) {
    const shown: string = stored.options[letter as "A"];
    const option = mcq().options.find((item) => item.text === shown);
    assert.equal(option?.why, reason);
  }
  assert.equal(recognizeMcqAnswer("c'est la C", stored.options), "C");
  assert.equal(recognizeMcqAnswer("produire l’énergie (ATP)", stored.options), "C");
});

test("shuffle keeps every element exactly once", () => {
  const items = [1, 2, 3, 4];
  assert.deepEqual([...shuffle(items)].sort(), items);
});
