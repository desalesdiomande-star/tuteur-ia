import { NextResponse } from "next/server";
import { z } from "zod";
import { consumeRouteAttempt } from "@/lib/server/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { decryptAssessmentPayload, encryptAssessmentPayload } from "@/lib/server/assessment-crypto";
import { gradeExamCopy, type ExamCopyItem, type ExamQuestion, type GradedExamItem } from "@/lib/server/exam-finalize-core";
import { gradeOpen } from "@/app/api/sessions/[id]/assess/route";
import { calculateExamScore, isPastDeadline } from "@/lib/tutor/exam";
import { GroqJsonError } from "@/lib/server/groq-json";
import { apiError, groqErrorResponse, localRateLimitError } from "@/lib/server/api-error";
import { refreshConceptMemories } from "@/lib/server/pedagogical-memory";

export const maxDuration = 180;

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: auth, error } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(auth?.claims?.sub);
  const sessionId = z.uuid().safeParse((await params).id);
  if (error || !userId.success) return apiError("auth", "Authentification requise.", 401);
  if (!sessionId.success) return apiError("validation", "Séance invalide.", 400);
  const routeLimit = consumeRouteAttempt("exam-finalize", userId.data);
  if (!routeLimit.allowed) return localRateLimitError("rate-limit", "Trop de requêtes en peu de temps. Réessaie dans un instant.", routeLimit.retryAfterSeconds);
  const { data: session } = await supabase.from("review_sessions").select("id,mode,status,mode_settings,started_at,deadline")
    .eq("id", sessionId.data).eq("user_id", userId.data).maybeSingle();
  if (!session || session.mode !== "examen") return apiError("not-found", "Examen introuvable.", 404);
  const { data: rows, error: readError } = await supabase.from("assessments").select("*")
    .eq("session_id", session.id).eq("user_id", userId.data).order("created_at");
  if (readError) return apiError("save", "Les réponses de l'examen n'ont pas pu être chargées.", 500);
  const assessments = rows ?? [];
  const settings = session.mode_settings as { questionCount?: number; finalScore?: number; finalAnsweredCount?: number } | null;
  if (session.status !== "active") {
    return NextResponse.json({ status: "ended", score: settings?.finalScore ?? 0, questionCount: settings?.questionCount ?? assessments.length, answeredCount: settings?.finalAnsweredCount ?? assessments.filter((item) => Boolean(item.answer)).length }, { headers: { "Cache-Control": "no-store" } });
  }
  if (!session.started_at || !session.deadline) return apiError("state", "L’examen n’a pas encore démarré.", 409);
  const expired = isPastDeadline(session.deadline);
  if (!expired && assessments.length < (settings?.questionCount ?? 10)) return apiError("state", "Toutes les questions prévues ne sont pas chargées.", 409);
  let scored: GradedExamItem[];
  try {
    const items: ExamCopyItem[] = assessments.map((assessment) => {
      const question = decryptAssessmentPayload<ExamQuestion>(assessment.question_payload);
      const existing = assessment.assessment_result
        ? { score: Number(assessment.score ?? 0), result: assessment.assessment_result as Record<string, unknown> }
        : assessment.pending_result ? decryptAssessmentPayload<{ score: number; result: Record<string, unknown> }>(assessment.pending_result) : null;
      return { assessmentId: assessment.id, answer: assessment.answer, question, existing };
    });
    // 1. Toute la copie est corrigée avant publication ; chaque correction est mise de côté chiffrée.
    scored = await gradeExamCopy(items, {
      gradeOpen: (question, answer) => gradeOpen(question, answer, userId.data),
      savePending: async (assessmentId, graded) => {
        const { error: pendingError } = await supabase.from("assessments").update({ pending_result: encryptAssessmentPayload(graded) })
          .eq("id", assessmentId).eq("user_id", userId.data).is("assessment_result", null);
        if (pendingError) throw new Error("Une correction n'a pas pu être mise de côté. Réessaie.");
      },
    });
  } catch (caught) {
    if (caught instanceof GroqJsonError) return groqErrorResponse("grading", caught);
    return apiError("grading", caught instanceof Error ? caught.message : "La correction de l'examen a échoué. Réessaie.", 502);
  }
  // 2. Publication : seulement maintenant que toutes les questions sont corrigées.
  const now = new Date().toISOString();
  for (const item of scored) {
    const { error: publishError } = await supabase.from("assessments").update({ score: item.score, assessment_result: item.result, assessed_at: now, pending_result: null })
      .eq("id", item.assessmentId).eq("user_id", userId.data).is("assessment_result", null);
    if (publishError) return apiError("save", "Une correction n'a pas pu être enregistrée. Réessaie.", 500);
  }
  const { data: questionMessages } = await supabase.from("messages").select("id,client_message_id,assessment_question")
    .eq("session_id", session.id).eq("user_id", userId.data).not("assessment_question", "is", null);
  const clientIds = new Map(assessments.map((assessment) => [assessment.id, assessment.client_assessment_id as string]));
  for (const item of scored) {
    const message = (questionMessages ?? []).find((row) => row.client_message_id === clientIds.get(item.assessmentId));
    if (message?.assessment_question && typeof message.assessment_question === "object") {
      await supabase.from("messages").update({ assessment_question: { ...(message.assessment_question as Record<string, unknown>), result: { score: item.score, result: item.result } } })
        .eq("id", message.id).eq("user_id", userId.data);
    }
  }
  for (const item of scored) {
    const links = item.conceptIds.map((conceptId) => ({ user_id: userId.data, assessment_id: item.assessmentId, concept_id: conceptId, score: item.score }));
    const { error: linkError } = await supabase.from("assessment_concepts").upsert(links, { onConflict: "assessment_id,concept_id" });
    if (linkError) return apiError("progress", "Les notes existent, mais la progression des concepts n'a pas pu être mise à jour.", 500);
  }
  await refreshConceptMemories(supabase, userId.data, scored.flatMap((item) => item.conceptIds));
  const final = calculateExamScore(scored.map((item) => ({
    type: item.type,
    answered: item.answered,
    maxPoints: item.maxPoints,
    criterionMaxPoints: item.criterionMaxPoints,
    result: item.result,
  })), settings?.questionCount ?? scored.length);
  const finalCount = final.questionCount;
  const finalSettings = { ...settings, questionCount: finalCount, finalScore: final.score, finalAnsweredCount: final.answeredCount, preparationStatus: "ended" };
  const { error: closeError } = await supabase.from("review_sessions").update({ status: "ended", ended_at: new Date().toISOString(), mode_settings: finalSettings })
    .eq("id", session.id).eq("user_id", userId.data).eq("status", "active");
  if (closeError) return apiError("save", "L'examen est corrigé, mais n'a pas pu être clôturé.", 500);
  return NextResponse.json({ status: "ended", score: final.score, questionCount: finalCount, answeredCount: final.answeredCount, results: scored.map(({ result, score }) => ({ score, result })) }, { headers: { "Cache-Control": "no-store" } });
}
