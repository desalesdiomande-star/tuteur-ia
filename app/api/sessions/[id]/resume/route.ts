import { NextResponse } from "next/server";
import { z } from "zod";
import { stepForStatus, localRateLimitError } from "@/lib/server/api-error";
import { AnythingLLMThreadError, anythingLLMErrorResponseInfo, userFacingThreadError } from "@/lib/anythingllm/threads";
import { consumeRouteAttempt } from "@/lib/server/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { resumeThread, type SessionContextMessage, type SessionThreadRecord } from "@/lib/server/session-threads";

export const maxDuration = 180;

const idSchema = z.uuid();

function errorJson(error: string, status: number) {
  return NextResponse.json({ step: stepForStatus(status), message: error, error }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(claims?.claims?.sub);
  if (claimsError || !userId.success) return errorJson("Authentification requise.", 401);

  const parsedId = idSchema.safeParse((await params).id);
  if (!parsedId.success) return errorJson("Identifiant de séance invalide.", 400);
  const routeLimit = consumeRouteAttempt("session-resume", userId.data);
  if (!routeLimit.allowed) return localRateLimitError("rate-limit", "Trop de requêtes en peu de temps. Réessaie dans un instant.", routeLimit.retryAfterSeconds);

  const { data: rawSession, error: sessionError } = await supabase.from("review_sessions")
    .select("id,user_id,subject_id,status,anythingllm_thread_id")
    .eq("id", parsedId.data)
    .eq("user_id", userId.data)
    .maybeSingle();
  if (sessionError || !rawSession) return errorJson("Séance introuvable.", 404);
  if (rawSession.status !== "active") return NextResponse.json({ status: "ended" }, { headers: { "Cache-Control": "no-store" } });

  const session = rawSession as SessionThreadRecord;
  const [{ data: subject, error: subjectError }, { data: rows, error: messagesError }] = await Promise.all([
    supabase.from("subjects").select("anythingllm_workspace_slug").eq("id", session.subject_id).eq("user_id", userId.data).maybeSingle(),
    supabase.from("messages").select("sequence_no,role,content,client_message_id")
      .eq("session_id", session.id).eq("user_id", userId.data)
      .order("sequence_no", { ascending: false }).limit(8),
  ]);
  if (subjectError || !subject?.anythingllm_workspace_slug) return errorJson("L’espace AnythingLLM de cette matière est introuvable.", 409);
  if (messagesError) return errorJson("L’historique de la séance n’a pas pu être chargé.", 500);

  const contextMessages = (rows ?? []).reverse() as SessionContextMessage[];
  try {
    const result = await resumeThread(supabase, session, subject.anythingllm_workspace_slug, contextMessages);
    if (result.pending) {
      return NextResponse.json({ status: "pending", error: "Le fil est en cours de préparation. Réessaie dans un instant." }, {
        status: 202,
        headers: { "Cache-Control": "no-store" },
      });
    }
    return NextResponse.json({ status: "ready" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof AnythingLLMThreadError
      ? userFacingThreadError(error)
      : error instanceof Error
        ? error.message
        : "Le fil de la séance n’a pas pu être repris.";
    if (error instanceof AnythingLLMThreadError) {
      const info = anythingLLMErrorResponseInfo(error);
      return NextResponse.json({ step: info.step, message, error: message }, { status: info.status, headers: { "Cache-Control": "no-store" } });
    }
    return errorJson(message, 502);
  }
}
