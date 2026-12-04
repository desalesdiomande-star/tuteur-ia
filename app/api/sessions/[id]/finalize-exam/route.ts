import { NextResponse } from "next/server";
import { z } from "zod";
import { consumeRouteAttempt } from "@/lib/server/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { decryptAssessmentPayload } from "@/lib/server/assessment-crypto";
import { recognizeMcqAnswer, type GeneratedQuestion } from "@/lib/tutor/assessment";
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
  const scored: { assessmentId: string; score: number; result: Record<string, unknown>; conceptIds: string[]; type: "mcq" | "open"; maxPoints: number; criterionMaxPoints?: Record<string, number>; answered: boolean }[] = [];
  try {
    for (const assessment of assessments) {
      if (assessment.assessment_result) {
        const payload = decryptAssessmentPayload<GeneratedQuestion & { sources: unknown[] }>(assessment.question_payload);
        scored.push({ assessmentId: assessment.id, score: Number(assessment.score ?? 0), result: assessment.assessment_result, conceptIds: payload.conceptIds, type: payload.type, maxPoints: payload.type === "mcq" ? 1 : payload.rubric.reduce((sum, criterion) => sum + criterion.maxPoints, 0), ...(payload.type === "open" ? { criterionMaxPoints: Object.fromEntries(payload.rubric.map((criterion) => [criterion.id, criterion.maxPoints])) } : {}), answered: Boolean(assessment.answer) });
        continue;
      }
      const question = decryptAssessmentPayload<GeneratedQuestion & { sources: unknown[] }>(assessment.question_payload);
      let score = 0;
      let result: Record<string, unknown>;
      if (!assessment.answer) {
        result = { type: question.type, unanswered: true, sources: question.sources, ...(question.type === "mcq" ? { correctOption: question.correctOption, correctText: question.options[question.correctOption], explanation: question.explanation } : {}) };
      } else if (question.type === "mcq") {
        const selected = recognizeMcqAnswer(assessment.answer, question.options);
        score = selected === question.correctOption ? 100 : 0;
        result = { type: "mcq", selected, correctOption: question.correctOption, correctText: question.options[question.correctOption], explanation: question.explanation, sources: question.sources };
      } else {
        const graded = await gradeOpen(question, assessment.answer, userId.data);
        score = graded.score; result = { type: "open", criteria: graded.details, sources: question.sources };
      }
      const { error: updateError } = await supabase.from("assessments").update({
        score, assessment_result: result, assessed_at: new Date().toISOString(),
      }).eq("id", assessment.id).eq("user_id", userId.data).is("assessment_result", null);
      if (updateError) throw new Error("Une correction n'a pas pu être enregistrée. Réessaie.");
      const { data: message } = await supabase.from("messages").select("id,assessment_question").eq("user_id", userId.data).eq("client_message_id", assessment.client_assessment_id).maybeSingle();
      if (message?.assessment_question && typeof message.assessment_question === "object") {
        await supabase.from("messages").update({ assessment_question: { ...(message.assessment_question as Record<string, unknown>), result: { score, result } } }).eq("id", message.id).eq("user_id", userId.data);
      }
      scored.push({ assessmentId: assessment.id, score, result, conceptIds: question.conceptIds, type: question.type, maxPoints: question.type === "mcq" ? 1 : question.rubric.reduce((sum, criterion) => sum + criterion.maxPoints, 0), ...(question.type === "open" ? { criterionMaxPoints: Object.fromEntries(question.rubric.map((criterion) => [criterion.id, criterion.maxPoints])) } : {}), answered: Boolean(assessment.answer) });
    }
  } catch (caught) {
    if (caught instanceof GroqJsonError) return groqErrorResponse("grading", caught);
    return apiError("grading", caught instanceof Error ? caught.message : "La correction de l'examen a échoué. Réessaie.", 502);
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
