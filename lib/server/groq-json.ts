import "server-only";
import type { z } from "zod";
import { generateGroqJsonWith, type GroqJsonOptions } from "@/lib/server/groq-json-core";
import { createGroqPacer } from "@/lib/server/groq-pacer";

export { GroqJsonError, GROQ_MAX_COMPLETION_TOKENS, compactPassages, type GroqJsonPurpose } from "@/lib/server/groq-json-core";

const sleep = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

/** File par utilisateur : 2,5 s au moins entre deux appels Groq, jamais en parallèle. */
const pacer = createGroqPacer();

/**
 * Appel JSON Groq validé par Zod, cadencé par utilisateur (`userId`).
 * Les attentes automatiques sur 429 se font dans la file : l'appel suivant attend leur fin.
 */
export function generateGroqJson<T>(prompt: string, schema: z.ZodType<T>, options: GroqJsonOptions & { userId: string }): Promise<T> {
  return pacer.run(options.userId, () => generateGroqJsonWith(prompt, schema, options, {
    fetch,
    sleep,
    apiKey: process.env.GROQ_API_KEY,
    model: process.env.GROQ_MODEL,
    fallbackModel: process.env.GROQ_FALLBACK_MODEL,
    // Journal sans secret : modèle, type de limite, délai.
    log: (event, data) => console.error("[groq-json] " + event, data),
  }));
}

/** Même file pour les autres appels Groq de l'utilisateur (transcription Whisper). */
export function runPacedGroqCall<T>(userId: string, task: () => Promise<T>): Promise<T> {
  return pacer.run(userId, task);
}
