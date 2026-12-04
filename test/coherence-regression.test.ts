import assert from "node:assert/strict";
import test from "node:test";
import { parseModelJson } from "../lib/server/json-extraction.ts";
import { finalizeQuestion, validatedQuestionSchema } from "../lib/server/question-validator.ts";
import { recognizeMcqAnswer } from "../lib/tutor/assessment.ts";
import { mcqResult, mcqScore } from "../lib/tutor/correction.ts";
import { formatScoreOn20 } from "../lib/tutor/score.ts";

/**
 * Non-régression de bout en bout (sans appel réseau) : sortie brute du modèle → extraction →
 * validateur → mélange serveur → reconnaissance de la réponse → correction et note sur 20.
 */
const passages = [{ id: "p1", text: "Le noyau contient l’ADN et contrôle l’activité de la cellule eucaryote." }];
const modelJson = JSON.stringify({
  type: "mcq",
  prompt: "Quel organite contient l’ADN dans une cellule eucaryote ?",
  options: [
    { text: "Le noyau", correct: true, why: "" },
    { text: "La mitochondrie", correct: false, why: "Elle produit l’énergie." },
    { text: "Le ribosome", correct: false, why: "Il fabrique les protéines." },
    { text: "Le lysosome", correct: false, why: "Il digère les déchets." },
  ],
  explanation: "Le noyau contient l’ADN de la cellule.",
  evidence: "Le noyau contient l’ADN et contrôle l’activité",
});
const rawOutput = `<think>Je dois mettre la bonne réponse en premier…</think>\nVoici la question demandée :\n\`\`\`json\n${modelJson}\n\`\`\`\nBonne révision !`;

test("model output with <think>, ``` fences and surrounding text is extracted and validated", () => {
  const parsed = parseModelJson(rawOutput, validatedQuestionSchema("mcq", passages));
  assert.equal(parsed.success, true);
});

test("same raw output (correct answer always first) → varied letters, recognized and graded after shuffle", () => {
  const parsed = parseModelJson(rawOutput, validatedQuestionSchema("mcq", passages));
  if (!parsed.success) throw new Error(parsed.error);
  const letters = new Set<string>();
  for (let run = 0; run < 60; run += 1) {
    const stored = finalizeQuestion(parsed.data, "concept-noyau");
    if (stored.type !== "mcq") throw new Error("QCM attendu");
    letters.add(stored.correctOption);
    const said = `c'est la ${stored.correctOption}`;
    const selected = recognizeMcqAnswer(said, stored.options);
    assert.equal(selected, stored.correctOption);
    const result = mcqResult({ ...stored, sources: passages }, selected!);
    assert.equal(formatScoreOn20(mcqScore(result)), "20/20");
    const wrong = (["A", "B", "C", "D"] as const).find((letter) => letter !== stored.correctOption)!;
    const wrongResult = mcqResult({ ...stored, sources: passages }, wrong);
    assert.equal(formatScoreOn20(mcqScore(wrongResult)), "0/20");
    assert.notEqual(wrongResult.selectedReason, "");
  }
  assert.ok(letters.size >= 3, "la bonne réponse doit changer de lettre");
});

test("evidence invented by the model is refused even when the JSON is clean", () => {
  const invented = modelJson.replace("Le noyau contient l’ADN et contrôle l’activité", "Le noyau est la centrale énergétique de la cellule");
  const parsed = parseModelJson(invented, validatedQuestionSchema("mcq", passages));
  assert.equal(parsed.success, false);
});
