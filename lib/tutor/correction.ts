/**
 * Corrections montrées à l'étudiant et règles de confidentialité de l'examen (module pur, testable).
 */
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
