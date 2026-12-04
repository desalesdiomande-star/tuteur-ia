import { NextResponse } from "next/server";
import { z } from "zod";
import { createThread, userFacingThreadError } from "@/lib/anythingllm/threads";
import { createClient } from "@/lib/supabase/server";
import { apiError, localRateLimitError } from "@/lib/server/api-error";
import { consumeRouteAttempt } from "@/lib/server/rate-limit";
import { TUTOR_MODES } from "@/lib/tutor/modes";

export const maxDuration = 120;

const inputSchema = z.object({
  subjectId: z.uuid(),
  mode: z.enum(TUTOR_MODES),
  // Au plus 20 questions : le barème total d'un examen vaut 20 points, au moins 1 point par question.
  questionCount: z.number().int().min(1).max(20).optional(),
  durationMinutes: z.number().int().min(1).max(240).optional(),
  /** Concepts imposés (séance ciblée lancée depuis « À réviser aujourd'hui »). */
  conceptIds: z.array(z.uuid()).min(1).max(20).optional(),
  /** Titre facultatif de la séance. */
  title: z.string().trim().max(120).optional(),
});

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(claims?.claims?.sub);
  if (claimsError || !userId.success) return apiError("auth", "Authentification requise.", 401);
  const limit = consumeRouteAttempt("session-create", userId.data);
  if (!limit.allowed) return localRateLimitError("rate-limit", "Trop de séances créées en peu de temps. Réessaie dans une minute.", limit.retryAfterSeconds);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("validation", "Requête JSON invalide.", 400);
  }
  const input = inputSchema.safeParse(body);
  if (!input.success) return apiError("validation", "Choisis une matière et un mode de séance valides.", 400);
  if (input.data.conceptIds && input.data.mode !== "ciblé") return apiError("validation", "Seule une séance ciblée accepte une liste de concepts.", 400);

  const { data: subject, error: subjectError } = await supabase.from("subjects")
    .select("id,anythingllm_workspace_slug")
    .eq("id", input.data.subjectId)
    .eq("user_id", userId.data)
    .maybeSingle();
  if (subjectError || !subject) return apiError("subject", "Matière introuvable.", 404);
  if (!subject.anythingllm_workspace_slug) {
    return apiError("subject", "Cette matière n’a pas encore d’espace de cours. Importe d’abord un document PDF.", 409);
  }
  if (input.data.conceptIds) {
    const { count, error } = await supabase.from("concepts").select("id", { count: "exact", head: true })
      .eq("user_id", userId.data).in("id", input.data.conceptIds);
    if (error || count !== new Set(input.data.conceptIds).size) return apiError("concepts", "Un des concepts demandés est introuvable.", 404);
  }

  const modeSettings = input.data.mode === "examen" ? {
    questionCount: input.data.questionCount ?? 10,
    durationMinutes: input.data.durationMinutes ?? 30,
    preparationStatus: "preparing",
  } : input.data.conceptIds ? { conceptIds: [...new Set(input.data.conceptIds)] } : {};
  const { data: session, error: sessionError } = await supabase.from("review_sessions").insert({
    user_id: userId.data,
    subject_id: subject.id,
    mode: input.data.mode,
    status: "active",
    title: input.data.title || null,
    mode_settings: modeSettings,
    ...(input.data.mode === "examen" ? { started_at: null, deadline: null } : {}),
  }).select("id").single();
  if (sessionError || !session) return apiError("save", "La séance n’a pas pu être créée.", 500);

  let warning: string | null = null;
  try {
    const threadSlug = await createThread(subject.anythingllm_workspace_slug);
    const { error: updateError } = await supabase.from("review_sessions").update({
      anythingllm_thread_id: threadSlug,
    }).eq("id", session.id).eq("user_id", userId.data).eq("status", "active");
    if (updateError) warning = "Le fil n’a pas encore pu être associé ; il sera créé à l’ouverture de la séance.";
  } catch (error) {
    warning = userFacingThreadError(error);
  }

  return NextResponse.json({ id: session.id, warning }, {
    status: 201,
    headers: { "Cache-Control": "no-store" },
  });
}
