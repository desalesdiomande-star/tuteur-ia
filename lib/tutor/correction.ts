/**
 * Corrections montrées à l'étudiant et règles de confidentialité de l'examen (module pur, testable).
 */
import { earnedPointsOf } from "./exam-scale.ts";

type Letter = "A" | "B" | "C" | "D";

export type McqForCorrection = {
  options: Record<Letter, string>;
  correctOption: Letter;
  explanation: string;
  optionReasons?: Partial<Record<Letter, string>>;
  sources?: unknown[];
};

/** Raison générique pour les anciennes questions, enregistrées avant les raisons par option. */
export const GENERIC_WRONG_REASON = "Cette option ne correspond pas à ce que dit le cours sur ce point.";

/**
 * Résultat d'un QCM, dans l'ordre d'affichage : ta réponse et pourquoi elle est juste ou fausse,
 * puis la bonne réponse et pourquoi, puis les sources. La note suit le verdict (juste = maximum, faux = 0).
 */
export function mcqResult(question: McqForCorrection, selected: Letter) {
  const correct = selected === question.correctOption;
  return {
    type: "mcq" as const,
    selected,
    selectedText: question.options[selected],
    correct,
    selectedReason: correct ? question.explanation : question.optionReasons?.[selected] || GENERIC_WRONG_REASON,
    correctOption: question.correctOption,
    correctText: question.options[question.correctOption],
    explanation: question.explanation,
    sources: question.sources ?? [],
  };
}

export function mcqScore(result: { correct: boolean }) {
  return result.correct ? 100 : 0;
}

/** Question d'examen restée sans réponse (ou réponse illisible) : 0, avec la bonne réponse après la remise. */
export function unansweredResult(question: { type: "mcq" | "open"; sources?: unknown[] } & Partial<McqForCorrection>) {
  return {
    type: question.type,
    unanswered: true,
    sources: question.sources ?? [],
    ...(question.type === "mcq" && question.correctOption && question.options
      ? { correctOption: question.correctOption, correctText: question.options[question.correctOption], explanation: question.explanation }
      : {}),
  };
}

/** Message de réponse ambiguë : aucune note n'est attribuée. */
export const AMBIGUOUS_MCQ_MESSAGE = "Je n’ai pas compris quelle option tu choisis (plusieurs lettres, ou aucune). Précise une seule lettre : A, B, C ou D. Aucune note n’a été attribuée.";

/** Examen en cours : aucune note, bonne réponse, explication ni source ne doit sortir du serveur. */
export function isExamInProgress(session: { mode: string; status: string }) {
  return session.mode === "examen" && session.status === "active";
}

/** Vue publique d'une question pendant l'examen : énoncé, options et réponse enregistrée seulement. */
export function redactQuestionForExam<T extends Record<string, unknown>>(question: T) {
  const { result: _result, sources: _sources, ...rest } = question;
  void _result; void _sources;
  return { ...rest, sources: [] as unknown[] };
}

/** Messages d'une séance tels qu'envoyés au navigateur : expurgés tant que l'examen est en cours. */
export function redactMessagesForSession<M extends { assessment_question?: unknown; sources?: unknown }>(messages: M[], session: { mode: string; status: string }): M[] {
  if (!isExamInProgress(session)) return messages;
  return messages.map((message) => message.assessment_question && typeof message.assessment_question === "object"
    ? { ...message, sources: [], assessment_question: redactQuestionForExam(message.assessment_question as Record<string, unknown>) }
    : message);
}

/** Verdict d'une question d'examen, pour les pastilles et le récapitulatif (« pending » tant que l'examen n'est pas rendu). */
export type QuestionVerdict = "pending" | "correct" | "partial" | "wrong" | "unanswered";

export function questionVerdict(graded: { score: number; result: Record<string, unknown> } | null | undefined): QuestionVerdict {
  if (!graded) return "pending";
  if (graded.result.unanswered === true) return "unanswered";
  if (graded.score >= 100) return "correct";
  if (graded.score <= 0) return "wrong";
  return "partial";
}

export const VERDICT_LABELS: Record<QuestionVerdict, string> = {
  pending: "en attente de correction", correct: "juste", partial: "partiellement juste", wrong: "faux", unanswered: "sans réponse",
};

export type RecapQuestion = {
  clientAssessmentId: string;
  type: "mcq" | "open";
  options?: Record<Letter, string>;
  answer?: string;
  /** Barème de la question (points). */
  points?: number;
  result?: { score: number; result: Record<string, unknown> };
};

export type RecapRow = {
  index: number;
  clientAssessmentId: string;
  typeLabel: string;
  yourAnswer: string;
  correctAnswer: string;
  score: number | null;
  /** Barème de la question et points obtenus (null tant que la question n'est pas corrigée). */
  maxPoints: number;
  earnedPoints: number | null;
  verdict: QuestionVerdict;
};

/** Barème d'une question : enregistré dans la correction, sinon dans la question, sinon barème historique. */
export function questionScale(question: RecapQuestion) {
  const fromResult = question.result?.result.maxPoints;
  if (typeof fromResult === "number" && fromResult > 0) return fromResult;
  if (typeof question.points === "number" && question.points > 0) return question.points;
  return question.type === "mcq" ? 2 : 5;
}

/** Totaux du récapitulatif : note finale = somme des points obtenus, sur la somme des barèmes. */
export function recapTotals(rows: RecapRow[]) {
  const total = Math.round(rows.reduce((sum, row) => sum + row.maxPoints, 0) * 100) / 100;
  const earned = Math.round(rows.reduce((sum, row) => sum + (row.earnedPoints ?? 0), 0) * 100) / 100;
  return { earned, total, complete: rows.every((row) => row.earnedPoints !== null) };
}

function shorten(text: string, max = 90) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? clean.slice(0, max - 1) + "…" : clean;
}

/** Récapitulatif de la correction finale : une ligne par question, dans l'ordre de l'examen. */
export function examRecap(questions: RecapQuestion[]): RecapRow[] {
  return questions.map((question, index) => {
    const result = question.result?.result ?? {};
    const verdict = questionVerdict(question.result);
    const selected = typeof result.selected === "string" ? result.selected as Letter : null;
    const answerText = question.answer?.trim() ?? "";
    const yourAnswer = verdict === "unanswered" || (!answerText && !selected)
      ? "Sans réponse"
      : question.type === "mcq" && selected
        ? `${selected} — ${shorten(question.options?.[selected] ?? String(result.selectedText ?? ""))}`
        : result.ambiguous === true ? "Réponse non reconnue" : shorten(answerText);
    const correctOption = typeof result.correctOption === "string" ? result.correctOption as Letter : null;
    const correctAnswer = question.type === "mcq"
      ? correctOption ? `${correctOption} — ${shorten(question.options?.[correctOption] ?? String(result.correctText ?? ""))}` : "—"
      : "Voir la grille";
    return {
      index, clientAssessmentId: question.clientAssessmentId, typeLabel: question.type === "mcq" ? "QCM" : "Question ouverte",
      yourAnswer, correctAnswer, score: question.result ? question.result.score : null, verdict,
      maxPoints: questionScale(question), earnedPoints: earnedPointsOf(question.result, questionScale(question)),
    };
  });
}

/** Message de confirmation de « Rendre l'examen ». */
export function submitConfirmation(unanswered: number) {
  if (unanswered <= 0) return "Rendre l’examen maintenant ? Tes réponses ne pourront plus être modifiées.";
  return unanswered === 1
    ? "1 question sans réponse comptera 0. Rendre quand même ?"
    : `${unanswered} questions sans réponse compteront 0. Rendre quand même ?`;
}

/** Ajoute à chaque question d'examen sa correction renvoyée par le serveur après la remise. */
export function mergeExamResults<M extends { assessment_question?: { clientAssessmentId: string; result?: unknown } | null }>(
  messages: M[], results: { clientAssessmentId: string; score: number; result: Record<string, unknown> }[],
): M[] {
  const byId = new Map(results.map((item) => [item.clientAssessmentId, item]));
  return messages.map((message) => {
    const graded = message.assessment_question ? byId.get(message.assessment_question.clientAssessmentId) : undefined;
    return graded && message.assessment_question
      ? { ...message, assessment_question: { ...message.assessment_question, result: { score: graded.score, result: graded.result } } }
      : message;
  });
}
