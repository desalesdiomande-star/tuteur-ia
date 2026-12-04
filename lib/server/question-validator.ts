import { randomInt } from "node:crypto";
import { z } from "zod";
import { normalizeQuestionText } from "./question-guard.ts";
import { MCQ_POINTS, OPEN_QUESTION_POINTS } from "../tutor/exam.ts";
import type { GeneratedQuestion } from "../tutor/assessment.ts";

/**
 * Validateur déterministe des questions produites par le modèle : rien n'est enregistré ni montré
 * sans passer ici. Les refus sont renvoyés au modèle (un nouvel essai avec le motif) via superRefine.
 * Le modèle n'indique jamais la lettre de la bonne réponse : le serveur mélange les options
 * (crypto.randomInt) et recalcule la lettre.
 */
export const MIN_EVIDENCE_CHARS = 15;
export const MAX_OPTION_LENGTH_RATIO = 3;

const text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const modelMcqSchema = z.object({
  type: z.literal("mcq"),
  prompt: text(8, 600),
  options: z.array(z.object({
    text: text(1, 300),
    correct: z.boolean(),
    why: z.string().trim().max(300).default(""),
  })).length(4),
  explanation: text(1, 600),
  evidence: text(1, 400),
});
export const modelOpenSchema = z.object({
  type: z.literal("open"),
  prompt: text(8, 800),
  rubric: z.array(z.object({ description: text(3, 300), points: z.number() })).min(3).max(5),
  evidence: text(1, 400),
});
export const modelQuestionSchema = z.discriminatedUnion("type", [modelMcqSchema, modelOpenSchema]);
export type ModelQuestion = z.infer<typeof modelQuestionSchema>;

export type ValidationIssue = { path: (string | number)[]; message: string };

/** Options interdites : elles rendent la correction ambiguë. */
const FORBIDDEN_OPTION_PATTERNS = [
  /\b(toutes?|tous) (les|ces) (reponses|propositions|options|affirmations|reponses ci dessus)\b/,
  /\baucune (des|de ces) (reponses|propositions|options|affirmations)\b/,
  /\b(les )?reponses? [abcd] et [abcd]\b/,
  /^[abcd] (et|ou) [abcd]$/,
  /\b(les deux|aucune des deux|toutes les deux)\b/,
  /\bci dessus\b/,
];

/** La question doit porter sur le cours, jamais sur l'application, le tuteur ou les extraits eux-mêmes. */
const META_PATTERNS = [
  /\btuteur\b/, /\bcette application\b/, /\bl application\b/, /\banythingllm\b/, /\bgroq\b/, /\bjson\b/,
  /\bpassages? (fournis?|ci dessus|retrouves?|numero)\b/, /\b(selon|d apres|dans) (le|les|ce|ces) (passages?|extraits?)\b/,
  /\bdocuments? fournis?\b/, /\bprompt\b/, /\bmodele de langage\b/,
];

const FRENCH_WORDS = new Set([
  "le", "la", "les", "de", "des", "du", "un", "une", "est", "sont", "et", "ou", "en", "dans", "pour", "par", "sur", "au", "aux",
  "que", "qui", "quel", "quelle", "quels", "quelles", "ce", "cette", "ces", "comment", "pourquoi", "quoi", "il", "elle",
  "son", "sa", "ses", "leur", "entre", "avec", "sans", "on", "a", "l", "d", "qu", "se", "ne", "pas", "plus",
]);
const ENGLISH_WORDS = new Set(["the", "what", "which", "is", "are", "of", "and", "how", "why", "does", "do", "with", "for", "this", "that"]);
const INSTRUCTION_VERBS = /^(explique|expliquez|decris|decrivez|cite|citez|indique|indiquez|donne|donnez|justifie|justifiez|compare|comparez|definis|definissez|presente|presentez|montre|montrez|calcule|calculez|identifie|identifiez|precise|precisez|analyse|analysez|choisis|choisissez|complete|completez|enumere|enumerez|illustre|illustrez|resume|resumez|distingue|distinguez|propose|proposez|determine|determinez)\b/;

/** Texte réellement récupéré des passages (le seul où la preuve peut être cherchée). */
export function passageTexts(passages: unknown[]) {
  return passages.map((source) => {
    if (!source || typeof source !== "object") return String(source ?? "");
    const value = source as Record<string, unknown>;
    return String(value.text ?? value.content ?? value.chunk ?? "");
  }).map(normalizeQuestionText).filter(Boolean);
}

export function isFrenchQuestion(prompt: string) {
  const tokens = normalizeQuestionText(prompt).split(" ").filter(Boolean);
  const french = tokens.filter((token) => FRENCH_WORDS.has(token)).length;
  const english = tokens.filter((token) => ENGLISH_WORDS.has(token)).length;
  return french >= 2 && french > english;
}

export function isQuestionOrInstruction(prompt: string) {
  const trimmed = prompt.trim();
  if (trimmed.endsWith("?")) return true;
  return INSTRUCTION_VERBS.test(normalizeQuestionText(trimmed)) && /[.:]$/.test(trimmed);
}

function checkCommon(question: ModelQuestion, passages: unknown[], issues: ValidationIssue[]) {
  if (!isFrenchQuestion(question.prompt)) issues.push({ path: ["prompt"], message: "L’énoncé doit être rédigé en français." });
  if (!isQuestionOrInstruction(question.prompt)) {
    issues.push({ path: ["prompt"], message: "L’énoncé doit finir par « ? » ou être une consigne claire (Explique…, Cite…, Décris…)." });
  }
  const promptNormalized = normalizeQuestionText(question.prompt);
  if (META_PATTERNS.some((pattern) => pattern.test(promptNormalized))) {
    issues.push({ path: ["prompt"], message: "La question doit porter sur le contenu du cours, pas sur l’application, le tuteur ni les passages eux-mêmes." });
  }
  const evidence = normalizeQuestionText(question.evidence);
  const texts = passageTexts(passages);
  if (evidence.length < MIN_EVIDENCE_CHARS) {
    issues.push({ path: ["evidence"], message: `La preuve doit citer mot pour mot au moins ${MIN_EVIDENCE_CHARS} caractères d’un passage.` });
  } else if (!texts.some((passage) => passage.includes(evidence))) {
    issues.push({ path: ["evidence"], message: "La preuve doit être recopiée mot pour mot depuis un des passages fournis ; celle-ci n’y figure pas." });
  }
}

/** Contrôles d'un QCM : 4 options distinctes, non vides, de longueurs comparables, une seule bonne réponse. */
export function validateMcq(question: z.infer<typeof modelMcqSchema>, passages: unknown[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  checkCommon(question, passages, issues);
  const normalized = question.options.map((option) => normalizeQuestionText(option.text));
  normalized.forEach((value, index) => {
    if (!value) issues.push({ path: ["options", index, "text"], message: "Une option est vide." });
    if (FORBIDDEN_OPTION_PATTERNS.some((pattern) => pattern.test(value))) {
      issues.push({ path: ["options", index, "text"], message: "Options interdites : « toutes les réponses », « aucune des réponses », « A et B », « les deux »." });
    }
  });
  if (new Set(normalized).size !== normalized.length) issues.push({ path: ["options"], message: "Les quatre options doivent être toutes différentes." });
  const lengths = question.options.map((option) => option.text.trim().length);
  const shortest = Math.max(1, Math.min(...lengths));
  if (Math.max(...lengths) > MAX_OPTION_LENGTH_RATIO * shortest) {
    issues.push({ path: ["options"], message: `Les options doivent avoir des longueurs comparables (aucune plus de ${MAX_OPTION_LENGTH_RATIO} fois plus longue que la plus courte).` });
  }
  const correct = question.options.filter((option) => option.correct).length;
  if (correct !== 1) issues.push({ path: ["options"], message: `Il faut exactement une option avec "correct": true (${correct} reçue${correct > 1 ? "s" : ""}).` });
  question.options.forEach((option, index) => {
    if (!option.correct && option.why.length < 3) issues.push({ path: ["options", index, "why"], message: "Chaque mauvaise option doit avoir une raison courte (« why ») expliquant pourquoi elle est fausse." });
  });
  return issues;
}

/** Contrôles d'une question ouverte : 3 à 5 critères distincts, points entiers positifs, somme = barème. */
export function validateOpen(question: z.infer<typeof modelOpenSchema>, passages: unknown[], scale = OPEN_QUESTION_POINTS): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  checkCommon(question, passages, issues);
  question.rubric.forEach((criterion, index) => {
    if (!Number.isInteger(criterion.points) || criterion.points <= 0) issues.push({ path: ["rubric", index, "points"], message: "Chaque critère vaut un nombre entier de points, au moins 1." });
  });
  const descriptions = question.rubric.map((criterion) => normalizeQuestionText(criterion.description));
  if (new Set(descriptions).size !== descriptions.length) issues.push({ path: ["rubric"], message: "Les critères de la grille doivent être distincts." });
  const total = question.rubric.reduce((sum, criterion) => sum + criterion.points, 0);
  if (total !== scale) issues.push({ path: ["rubric"], message: `La somme des points de la grille doit valoir ${scale} (reçu : ${total}).` });
  return issues;
}

export function validateModelQuestion(question: ModelQuestion, passages: unknown[], scale = OPEN_QUESTION_POINTS) {
  return question.type === "mcq" ? validateMcq(question, passages) : validateOpen(question, passages, scale);
}

/** Schéma complet pour la génération : forme, type imposé et validateur déterministe. */
export function validatedQuestionSchema(type: "mcq" | "open", passages: unknown[], scale = OPEN_QUESTION_POINTS) {
  return modelQuestionSchema.superRefine((value, context) => {
    if (value.type !== type) {
      context.addIssue({ code: "custom", path: ["type"], message: "Le type doit être " + type + "." });
      return;
    }
    for (const issue of validateModelQuestion(value, passages, scale)) context.addIssue({ code: "custom", path: issue.path, message: issue.message });
  });
}

type Letter = "A" | "B" | "C" | "D";
const LETTERS: Letter[] = ["A", "B", "C", "D"];

/** Mélange de Fisher-Yates ; `rng(n)` renvoie un entier dans [0, n). */
export function shuffle<T>(items: T[], rng: (max: number) => number = randomInt) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = rng(index + 1);
    [copy[index], copy[other]] = [copy[other]!, copy[index]!];
  }
  return copy;
}

export type StoredQuestionFields = GeneratedQuestion & {
  /** Pourquoi chaque mauvaise option est fausse (QCM), par lettre après mélange. */
  optionReasons?: Partial<Record<Letter, string>>;
  evidence?: string;
  /** Barème de la question. */
  points?: number;
};

/** Question enregistrée : options mélangées côté serveur, lettre correcte recalculée, concept imposé. */
export function finalizeQuestion(question: ModelQuestion, conceptId: string, rng: (max: number) => number = randomInt, points?: number): StoredQuestionFields {
  if (question.type === "open") {
    // Barème = somme de la grille (le validateur a vérifié qu'elle vaut le barème demandé).
    return {
      type: "open", prompt: question.prompt, conceptIds: [conceptId], evidence: question.evidence,
      points: question.rubric.reduce((sum, criterion) => sum + criterion.points, 0),
      rubric: question.rubric.map((criterion, index) => ({ id: "c" + (index + 1), description: criterion.description, maxPoints: criterion.points })),
    };
  }
  const shuffled = shuffle(question.options, rng);
  const options = Object.fromEntries(shuffled.map((option, index) => [LETTERS[index]!, option.text])) as Record<Letter, string>;
  const correctIndex = shuffled.findIndex((option) => option.correct);
  if (correctIndex < 0) throw new Error("QCM sans bonne réponse : refusé.");
  const optionReasons = Object.fromEntries(shuffled.flatMap((option, index) => option.correct ? [] : [[LETTERS[index]!, option.why]])) as Partial<Record<Letter, string>>;
  return {
    type: "mcq", prompt: question.prompt, conceptIds: [conceptId], options, correctOption: LETTERS[correctIndex]!,
    explanation: question.explanation, optionReasons, evidence: question.evidence, points: points ?? MCQ_POINTS,
  };
}
