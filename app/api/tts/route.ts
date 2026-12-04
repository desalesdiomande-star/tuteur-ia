import { NextResponse } from "next/server";
import { z } from "zod";
import { stepForStatus } from "@/lib/server/api-error";
import { segmentSpeechText } from "@/lib/tutor/speech-text";
import { consumeTtsAttempt } from "@/lib/server/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 120;

const MAX_TEXT_LENGTH = 5_000;
const REQUEST_TIMEOUT_MS = 20_000;
const requestSchema = z.object({ text: z.string().trim().min(1).max(MAX_TEXT_LENGTH) });
const geminiResponseSchema = z.object({
  steps: z.array(z.object({
    type: z.string().optional(),
    content: z.array(z.object({
      type: z.string().optional(),
      data: z.string().min(1).max(12_000_000).optional(),
      mime_type: z.string().optional(),
    }).passthrough()).optional(),
  }).passthrough()).min(1),
});

function jsonError(message: string, status: number, headers?: HeadersInit) {
  return NextResponse.json({ step: stepForStatus(status), message, error: message }, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(claims?.claims?.sub);
  if (claimsError || !userId.success) return jsonError("Authentification requise.", 401);

  const rate = consumeTtsAttempt(userId.data);
  if (!rate.allowed) {
    return jsonError("Trop de lectures vocales. Réessaie dans une minute.", 429, {
      "Retry-After": String(rate.retryAfterSeconds),
    });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Requête invalide.", 400);
  }
  const input = requestSchema.safeParse(rawBody);
  if (!input.success) return jsonError("Le texte est vide ou trop long.", 400);

  const textSegments = segmentSpeechText(input.data.text, 1_100);
  if (!textSegments.length) return jsonError("Aucun texte lisible à prononcer.", 400);
  if (textSegments.length > 6) return jsonError("La réponse est trop longue pour la lecture vocale.", 413);

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return jsonError("La lecture vocale Gemini n'est pas configurée côté serveur.", 503);

  const audioChunks: { data: string; mimeType: string }[] = [];
  for (const text of textSegments) {
    let response: Response;
    try {
      response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          model: "gemini-3.8-flash-lite-tts",
          input: [{ type: "user_input", content: [{ type: "text", text }] }],
          response_format: { type: "audio" },
          generation_config: { speech_config: [{ voice: "Kore" }] },
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      const message = error instanceof Error && error.name === "TimeoutError"
        ? "La lecture vocale a dépassé le délai. Réessaie."
        : "Le service de lecture vocale est injoignable.";
      return jsonError(message, error instanceof Error && error.name === "TimeoutError" ? 504 : 502);
    }

    if (response.status === 429) return jsonError("Le quota Gemini est temporairement atteint.", 429);
    if (response.status >= 500) return jsonError("Le service de lecture vocale rencontre une erreur.", 502);
    if (!response.ok) return jsonError("Gemini n'a pas pu générer la lecture vocale.", 502);

    let rawResponse: unknown;
    try {
      rawResponse = await response.json();
    } catch {
      return jsonError("La réponse audio de Gemini est invalide.", 502);
    }
    const parsed = geminiResponseSchema.safeParse(rawResponse);
    if (!parsed.success) return jsonError("La réponse audio de Gemini est invalide.", 502);

    const parts = parsed.data.steps.flatMap((step) => step.content ?? [])
      .filter((part) => part.type === "audio" && part.data)
      .map((part) => ({ data: part.data!, mimeType: part.mime_type ?? "audio/wav" }));
    if (!parts.length) return jsonError("Gemini n'a renvoyé aucun audio.", 502);
    audioChunks.push(...parts);
  }

  return NextResponse.json({ audioChunks }, { headers: { "Cache-Control": "no-store" } });
}
