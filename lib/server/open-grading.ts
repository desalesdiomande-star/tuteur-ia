import "server-only";
import { GROQ_MAX_COMPLETION_TOKENS, generateGroqJson } from "@/lib/server/groq-json";
import { gradeOpenAnswer, type OpenQuestion } from "@/lib/server/open-grading-core";

/** Notation d'une question ouverte via Groq (réponse vide ou hors sujet : 0 sans appel). */
export function gradeOpen(question: OpenQuestion, answer: string, userId: string) {
  return gradeOpenAnswer(question, answer, (prompt, schema) =>
    generateGroqJson(prompt, schema, { purpose: "grading", maxCompletionTokens: GROQ_MAX_COMPLETION_TOKENS.grading, userId }));
}
