import { recognizeMcqAnswer, type Criterion } from "../tutor/assessment.ts";
import { mcqResult, mcqScore, unansweredResult } from "../tutor/correction.ts";
import { questionMaxPoints } from "../tutor/exam.ts";

/**
 * Correction d'une copie d'examen en deux temps (pur, testable) :
 * 1. toutes les questions sont corrigées en mémoire ; chaque correction est mise de côté chiffrée
 *    (`savePending`) pour ne pas re-solliciter le modèle si un appel échoue en cours de route ;
 * 2. rien n'est publié (note, bonne réponse, explication) tant que TOUTE la copie n'est pas corrigée.
 */
type Letter = "A" | "B" | "C" | "D";
export type ExamQuestion =
  | { type: "mcq"; conceptIds: string[]; options: Record<Letter, string>; correctOption: Letter; explanation: string; optionReasons?: Partial<Record<Letter, string>>; points?: number; sources: unknown[] }
  | { type: "open"; prompt: string; conceptIds: string[]; rubric: Criterion[]; evidence?: string; points?: number; sources: unknown[] };

export type ExamCopyItem = {
  assessmentId: string;
  answer: string | null;
  question: ExamQuestion;
  /** Correction déjà publiée (ancienne copie) ou mise de côté lors d'un essai précédent. */
  existing?: { score: number; result: Record<string, unknown> } | null;
};

export type GradedExamItem = {
  assessmentId: string;
  score: number;
  result: Record<string, unknown>;
  conceptIds: string[];
  type: "mcq" | "open";
  maxPoints: number;
  criterionMaxPoints?: Record<string, number>;
  answered: boolean;
};

export type ExamGradingDeps = {
  gradeOpen: (question: Extract<ExamQuestion, { type: "open" }>, answer: string) => Promise<{ score: number; details: unknown[] }>;
  savePending: (assessmentId: string, graded: { score: number; result: Record<string, unknown> }) => Promise<void>;
};

export async function gradeExamCopy(items: ExamCopyItem[], deps: ExamGradingDeps): Promise<GradedExamItem[]> {
  const graded: GradedExamItem[] = [];
  for (const item of items) {
    const { question } = item;
    let outcome = item.existing ?? null;
    if (!outcome) {
      const answer = item.answer?.trim() ?? "";
      if (!answer) outcome = { score: 0, result: unansweredResult(question) };
      else if (question.type === "mcq") {
        const selected = recognizeMcqAnswer(answer, question.options);
        // Réponse illisible à la remise (« B ou C ») : 0, sans deviner l'intention.
        if (!selected) outcome = { score: 0, result: { ...unansweredResult(question), unanswered: false, ambiguous: true, answerText: answer } };
        else {
          const result = mcqResult(question, selected);
          outcome = { score: mcqScore(result), result };
        }
      } else {
        const open = await deps.gradeOpen(question, answer);
        outcome = { score: open.score, result: { type: "open", criteria: open.details, sources: question.sources } };
      }
      await deps.savePending(item.assessmentId, outcome);
    }
    graded.push({
      assessmentId: item.assessmentId,
      score: outcome.score,
      result: outcome.result,
      conceptIds: question.conceptIds,
      type: question.type,
      maxPoints: questionMaxPoints(question),
      ...(question.type === "open" ? { criterionMaxPoints: Object.fromEntries(question.rubric.map((criterion) => [criterion.id, criterion.maxPoints])) } : {}),
      answered: Boolean(item.answer?.trim()),
    });
  }
  return graded;
}

/**
 * Une seule exécution à la fois par clé : les appels concurrents (double clic, requête rejouée)
 * reçoivent la même promesse au lieu de lancer une seconde correction.
 */
export function createSingleFlight<T>() {
  const running = new Map<string, Promise<T>>();
  return (key: string, run: () => Promise<T>) => {
    const current = running.get(key);
    if (current) return current;
    const promise = run().finally(() => running.delete(key));
    running.set(key, promise);
    return promise;
  };
}
