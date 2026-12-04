import { NextResponse } from "next/server";
import { z } from "zod";
import { consumeRouteAttempt } from "@/lib/server/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { apiError, groqErrorResponse, localRateLimitError } from "@/lib/server/api-error";
import { finalizeExam, isFinalizeFailure } from "@/lib/server/exam-finalize";

export const maxDuration = 180;

/**
 * « Rendre l'examen » : clôture (status ended, ended_at), correction de toutes les questions,
 * puis renvoi de la note et de la correction de chaque question. Idempotent : un double clic ou
 * une requête rejouée renvoie la même correction.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: auth, error } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(auth?.claims?.sub);
  const sessionId = z.uuid().safeParse((await params).id);
  if (error || !userId.success) return apiError("auth", "Authentification requise.", 401);
  if (!sessionId.success) return apiError("validation", "Séance invalide.", 400);
  const routeLimit = consumeRouteAttempt("exam-finalize", userId.data);
  if (!routeLimit.allowed) return localRateLimitError("rate-limit", "Trop de requêtes en peu de temps. Réessaie dans un instant.", routeLimit.retryAfterSeconds);
  const outcome = await finalizeExam(supabase, userId.data, sessionId.data);
  if (isFinalizeFailure(outcome)) {
    if (outcome.groqError) return groqErrorResponse(outcome.step, outcome.groqError);
    return apiError(outcome.step, outcome.message, outcome.status);
  }
  return NextResponse.json(outcome, { headers: { "Cache-Control": "no-store" } });
}
