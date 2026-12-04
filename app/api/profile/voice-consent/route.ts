import { NextResponse } from "next/server";
import { z } from "zod";
import { localRateLimitError, stepForStatus } from "@/lib/server/api-error";
import { consumeRouteAttempt } from "@/lib/server/rate-limit";
import { createClient } from "@/lib/supabase/server";

const userIdSchema = z.uuid();

function jsonError(message: string, status: number) {
  return NextResponse.json({ step: stepForStatus(status), message, error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

async function authenticatedClient() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const userId = userIdSchema.safeParse(data?.claims?.sub);
  if (error || !userId.success) return { error: jsonError("Authentification requise.", 401) };
  const routeLimit = consumeRouteAttempt("voice-consent", userId.data);
  if (!routeLimit.allowed) return { error: localRateLimitError("rate-limit", "Trop de requêtes en peu de temps. Réessaie dans un instant.", routeLimit.retryAfterSeconds) };
  return { supabase, userId: userId.data };
}

export async function GET() {
  const auth = await authenticatedClient();
  if ("error" in auth) return auth.error;

  const { data, error } = await auth.supabase.from("profiles")
    .select("voice_transcription_consent")
    .eq("user_id", auth.userId)
    .maybeSingle();
  if (error) return jsonError("Le réglage de confidentialité n’a pas pu être lu.", 500);
  return NextResponse.json({ consent: data?.voice_transcription_consent === true }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request) {
  const auth = await authenticatedClient();
  if ("error" in auth) return auth.error;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.", 400);
  }
  const input = z.object({ consent: z.boolean() }).safeParse(body);
  if (!input.success) return jsonError("Valeur de consentement invalide.", 400);

  const { error } = await auth.supabase.from("profiles").upsert({
    user_id: auth.userId,
    voice_transcription_consent: input.data.consent,
  }, { onConflict: "user_id" });
  if (error) return jsonError("Le réglage de confidentialité n’a pas pu être enregistré.", 500);
  return NextResponse.json({ consent: input.data.consent }, { headers: { "Cache-Control": "no-store" } });
}
