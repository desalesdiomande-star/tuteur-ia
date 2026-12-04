import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, stepForStatus } from "@/lib/server/api-error";
import { consumeTranscriptionAttempt } from "@/lib/server/rate-limit";
import { formatGroqRateLimitError, parseGroqRateLimit } from "@/lib/server/groq-rate-limit";
import { runPacedGroqCall } from "@/lib/server/groq-json";
import { createClient } from "@/lib/supabase/server";
import { isRejectedTranscription } from "@/lib/server/transcription-filter";

export const maxDuration = 60;

// Vercel's function request body ceiling is 4.5 MB; keep multipart overhead below it.
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const TRANSCRIPTION_TIMEOUT_MS = 45_000;
const resultSchema = z.object({
  text: z.string(),
  segments: z.array(z.object({
    no_speech_prob: z.number().min(0).max(1).optional(),
    avg_logprob: z.number().optional(),
    text: z.string().optional(),
  }).passthrough()).optional(),
});

function fail(message: string, status: number, headers?: HeadersInit) {
  return NextResponse.json({ step: stepForStatus(status), message, error: message }, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(claims?.claims?.sub);
  if (claimsError || !userId.success) return fail("Authentification requise.", 401);

  const { data: profile, error: profileError } = await supabase.from("profiles")
    .select("voice_transcription_consent").eq("user_id", userId.data).maybeSingle();
  if (profileError) return fail("Le consentement vocal n’a pas pu être vérifié.", 500);
  if (profile?.voice_transcription_consent !== true) return fail("Donne ton accord dans les paramètres avant d’utiliser la saisie vocale.", 403);

  const rate = consumeTranscriptionAttempt(userId.data);
  if (!rate.allowed) return fail("Trop de transcriptions en peu de temps. Réessaie dans une minute.", 429, { "Retry-After": String(rate.retryAfterSeconds) });

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_AUDIO_BYTES + 64 * 1024) return fail("L’audio dépasse la taille maximale de 4 Mo.", 413);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("Le fichier audio n’a pas pu être lu.", 400);
  }
  const file = form.get("audio");
  if (!(file instanceof File)) return fail("Fichier audio manquant.", 400);
  if (file.size < 1) return fail("Le fichier audio est vide.", 400);
  if (file.size > MAX_AUDIO_BYTES) return fail("L’audio dépasse la taille maximale de 4 Mo.", 413);

  const mime = file.type.split(";")[0]?.trim().toLowerCase();
  const allowedMime = mime === "audio/webm" || mime === "audio/mp4";
  if (!allowedMime) return fail("Format audio non pris en charge. Utilise WebM/Opus ou MP4.", 415);

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return fail("Le service de transcription n’est pas configuré côté serveur.", 503);

  const upstream = new FormData();
  upstream.append("file", file, mime === "audio/mp4" ? "recording.mp4" : "recording.webm");
  upstream.append("model", "whisper-large-v3-turbo");
  upstream.append("language", "fr");
  upstream.append("response_format", "verbose_json");
  upstream.append("temperature", "0");

  let response: Response;
  try {
    response = await runPacedGroqCall(userId.data, () => fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: upstream,
      cache: "no-store",
      signal: AbortSignal.timeout(TRANSCRIPTION_TIMEOUT_MS),
    }));
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") return fail("La transcription a dépassé le délai. Réessaie.", 504);
    return fail("Le service de transcription est injoignable. Réessaie plus tard.", 502);
  }

  if (response.status === 429) {
    const rateLimit = parseGroqRateLimit(response.headers);
    return apiError("groq-rate-limit", "Transcription — " + formatGroqRateLimitError(rateLimit), 429, { retryAfterSeconds: rateLimit.retryAfterSeconds, limitType: rateLimit.type });
  }
  if (response.status >= 500) return fail("Le service de transcription rencontre une erreur. Réessaie plus tard.", 502);
  if (!response.ok) return fail("La transcription a été refusée. Vérifie le fichier puis réessaie.", 502);

  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    return fail("La réponse de transcription est invalide.", 502);
  }
  const parsed = resultSchema.safeParse(raw);
  if (!parsed.success) return fail("La réponse de transcription est invalide.", 502);

  const text = parsed.data.text.trim();
  const segments = parsed.data.segments ?? [];
  if (isRejectedTranscription(text, segments)) {
    return NextResponse.json({ step: "transcription", message: "Aucune parole d\u00e9tect\u00e9e, r\u00e9essaie." }, { status: 422, headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json({ text }, { headers: { "Cache-Control": "no-store" } });
}
