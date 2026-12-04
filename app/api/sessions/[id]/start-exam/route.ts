import { NextResponse } from "next/server";
import { z } from "zod";
import { stepForStatus, localRateLimitError } from "@/lib/server/api-error";
import { consumeRouteAttempt } from "@/lib/server/rate-limit";
import { createClient } from "@/lib/supabase/server";

const bodySchema = z.object({ allowPartial: z.boolean().default(false) }).strict();

function errorJson(error: string, status: number) {
  return NextResponse.json({ step: stepForStatus(status), message: error, error }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(claims?.claims?.sub);
  const sessionId = z.uuid().safeParse((await params).id);
  const body = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (authError || !userId.success) return errorJson("Authentification requise.", 401);
  if (!sessionId.success || !body.success) return errorJson("Requête invalide.", 400);
  const routeLimit = consumeRouteAttempt("exam-start", userId.data);
  if (!routeLimit.allowed) return localRateLimitError("rate-limit", "Trop de requêtes en peu de temps. Réessaie dans un instant.", routeLimit.retryAfterSeconds);

  const { data: session } = await supabase.from("review_sessions")
    .select("id,status,mode,started_at,deadline,mode_settings")
    .eq("id", sessionId.data).eq("user_id", userId.data).maybeSingle();
  if (!session || session.mode !== "examen") return errorJson("Examen introuvable.", 404);
  if (session.status !== "active") return errorJson("Cet examen est terminé.", 409);
  if (session.started_at && session.deadline) {
    return NextResponse.json({ status: "started", startedAt: session.started_at, deadline: session.deadline, serverNow: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  }

  const [{ count, error: countError }, { count: readyCount, error: messageCountError }] = await Promise.all([
    supabase.from("assessments").select("id", { count: "exact", head: true })
    .eq("session_id", session.id).eq("user_id", userId.data),
    supabase.from("messages").select("id", { count: "exact", head: true })
      .eq("session_id", session.id).eq("user_id", userId.data).eq("role", "assistant").not("assessment_question", "is", null),
  ]);
  const settings = session.mode_settings as { questionCount?: number; durationMinutes?: number };
  const plannedCount = settings.questionCount ?? 10;
  if (countError || messageCountError) return errorJson("Les questions préparées n’ont pas pu être vérifiées.", 500);
  if (!readyCount || !count) return errorJson("Aucune question n’est prête. Réessaie la préparation.", 409);
  if (readyCount !== count) return errorJson("Une question préparée n’a pas pu être affichée. Actualise la séance avant de démarrer.", 409);
  if (readyCount < plannedCount && !body.data.allowPartial) {
    return errorJson("Certaines questions manquent. Réessaie la préparation ou choisis de commencer avec les questions prêtes.", 409);
  }

  const startedAt = new Date();
  const deadline = new Date(startedAt.getTime() + (settings.durationMinutes ?? 30) * 60_000);
  const finalCount = Math.min(readyCount, plannedCount);
  const nextSettings = { ...settings, questionCount: finalCount, preparationStatus: "started" };
  const { data: updated, error: updateError } = await supabase.from("review_sessions").update({
    started_at: startedAt.toISOString(),
    deadline: deadline.toISOString(),
    mode_settings: nextSettings,
  }).eq("id", session.id).eq("user_id", userId.data).eq("status", "active").is("started_at", null)
    .select("started_at,deadline").maybeSingle();
  if (updateError) return errorJson("L’examen n’a pas pu démarrer. Réessaie.", 500);
  if (updated) return NextResponse.json({ status: "started", startedAt: updated.started_at, deadline: updated.deadline, serverNow: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });

  const { data: current } = await supabase.from("review_sessions").select("started_at,deadline")
    .eq("id", session.id).eq("user_id", userId.data).maybeSingle();
  if (current?.started_at && current.deadline) return NextResponse.json({ status: "started", startedAt: current.started_at, deadline: current.deadline, serverNow: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  return errorJson("L’examen n’a pas pu démarrer. Actualise la page puis réessaie.", 409);
}
