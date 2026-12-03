import { NextResponse } from "next/server";
import { z } from "zod";
import { createThread, userFacingThreadError } from "@/lib/anythingllm/threads";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 120;

const inputSchema = z.object({
  subjectId: z.uuid(),
  mode: z.enum(["comprendre", "réviser", "quiz", "examen", "ciblé"]),
  questionCount: z.number().int().min(1).max(50).optional(),
  durationMinutes: z.number().int().min(1).max(240).optional(),
});

function errorJson(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(claims?.claims?.sub);
  if (claimsError || !userId.success) return errorJson("Authentification requise.", 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorJson("Requête JSON invalide.", 400);
  }
  const input = inputSchema.safeParse(body);
  if (!input.success) return errorJson("Choisis une matière et un mode de séance valides.", 400);

  const { data: subject, error: subjectError } = await supabase.from("subjects")
    .select("id,anythingllm_workspace_slug")
    .eq("id", input.data.subjectId)
    .eq("user_id", userId.data)
    .maybeSingle();
  if (subjectError || !subject) return errorJson("Matière introuvable.", 404);
  if (!subject.anythingllm_workspace_slug) {
    return errorJson("Cette matière n’a pas encore d’espace de cours. Importe d’abord un document PDF.", 409);
  }

  const examSettings = input.data.mode === "examen" ? {
    questionCount: input.data.questionCount ?? 10,
    durationMinutes: input.data.durationMinutes ?? 30,
    preparationStatus: "preparing",
  } : {};
  const { data: session, error: sessionError } = await supabase.from("review_sessions").insert({
    user_id: userId.data,
    subject_id: subject.id,
    mode: input.data.mode,
    status: "active",
    ...(input.data.mode === "examen" ? { started_at: null, deadline: null, mode_settings: examSettings } : {}),
  }).select("id").single();
  if (sessionError || !session) return errorJson("La séance n’a pas pu être créée.", 500);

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
