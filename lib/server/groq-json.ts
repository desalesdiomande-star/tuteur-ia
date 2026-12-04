import "server-only";
import type { z } from "zod";
import { generateGroqJsonWith, type GroqJsonOptions } from "@/lib/server/groq-json-core";

export { GroqJsonError, GROQ_MAX_COMPLETION_TOKENS, compactPassages, type GroqJsonPurpose } from "@/lib/server/groq-json-core";

const sleep = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

export function generateGroqJson<T>(prompt: string, schema: z.ZodType<T>, options: GroqJsonOptions): Promise<T> {
  return generateGroqJsonWith(prompt, schema, options, {
    fetch,
    sleep,
    apiKey: process.env.GROQ_API_KEY,
    model: process.env.GROQ_MODEL,
    fallbackModel: process.env.GROQ_FALLBACK_MODEL,
    // Journal sans secret : modèle, type de limite, délai.
    log: (event, data) => console.error("[groq-json] " + event, data),
  });
}
