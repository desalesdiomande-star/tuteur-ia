import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { consumeAssessmentAttempt, consumeExamAnswerAttempt } from "@/lib/server/rate-limit";
import { decryptAssessmentPayload } from "@/lib/server/assessment-crypto";
import { GroqJsonError } from "@/lib/server/groq-json";
import { gradeOpen } from "@/lib/server/open-grading";
import { apiError, groqErrorResponse, localRateLimitError } from "@/lib/server/api-error";
import { refreshConceptMemories } from "@/lib/server/pedagogical-memory";
import { recognizeMcqAnswer, type GeneratedQuestion } from "@/lib/tutor/assessment";
import { isPastDeadline, questionMaxPoints } from "@/lib/tutor/exam";
import { AMBIGUOUS_MCQ_MESSAGE, mcqResult, mcqScore } from "@/lib/tutor/correction";

export const maxDuration = 90;
const inputSchema = z.object({ clientAssessmentId: z.uuid(), answer: z.string().trim().max(4_000) });
const idSchema = z.uuid();

function fail(message: string, status: number, step = "assess") {
  return apiError(step, message, status);
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(auth?.claims?.sub);
  if (authError || !userId.success) return fail("Authentification requise.", 401);
  const sessionId = idSchema.safeParse((await params).id);
  if (!sessionId.success) return fail("Identifiant de séance invalide.", 400);
  const input = inputSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return fail("Réponse invalide.", 400);
  const { data: session } = await supabase.from("review_sessions").select("id,mode,status,started_at,deadline")
    .eq("id", sessionId.data).eq("user_id", userId.data).maybeSingle();
  if (!session) return fail("Séance introuvable.", 404);
  if (session.status !== "active") return fail("Cette séance est terminée.", 409);
  const limit = session.mode === "examen" ? consumeExamAnswerAttempt(userId.data) : consumeAssessmentAttempt(userId.data);
  if (!limit.allowed) return localRateLimitError("rate-limit", "Trop de tentatives. Réessaie dans une minute.", limit.retryAfterSeconds);
  if (session.mode === "examen" && (!session.started_at || !session.deadline)) return fail("L’examen n’a pas encore démarré.", 409);
  if (session.mode === "examen" && isPastDeadline(session.deadline)) return fail("Le temps est écoulé. La réponse n’a pas été enregistrée ; l’examen va être corrigé.", 409);
  const { data: assessment, error: assessmentError } = await supabase.from("assessments").select("*")
    .eq("session_id", session.id).eq("user_id", userId.data)
    .eq("client_assessment_id", input.data.clientAssessmentId).maybeSingle();
  if (assessmentError || !assessment) return fail("Question introuvable.", 404);
  let question: GeneratedQuestion & { sources: unknown[] };
  try { question = decryptAssessmentPayload(assessment.question_payload); }
  catch { return fail("Les données privées de la question sont illisibles côté serveur.", 500); }

  if (session.mode === "examen") {
    if (assessment.assessment_result) return NextResponse.json({ status: "saved_for_exam" }, { headers: { "Cache-Control": "no-store" } });
    const { error } = await supabase.from("assessments").update({ answer: input.data.answer || null })
      .eq("id", assessment.id).eq("user_id", userId.data).is("assessment_result", null);
    if (error) return fail("La réponse n’a pas été enregistrée. Réessaie avec le même identifiant.", 500);
    const { data: questionMessage, error: messageReadError } = await supabase.from("messages").select("id,assessment_question")
      .eq("session_id", session.id).eq("user_id", userId.data).eq("client_message_id", input.data.clientAssessmentId).maybeSingle();
    if (messageReadError || !questionMessage?.assessment_question || typeof questionMessage.assessment_question !== "object") {
      return fail("La réponse est enregistrée, mais la vue de la question n’a pas pu être actualisée.", 500);
    }
    const { error: messageError } = await supabase.from("messages").update({
      assessment_question: { ...(questionMessage.assessment_question as Record<string, unknown>), answer: input.data.answer },
    }).eq("id", questionMessage.id).eq("user_id", userId.data);
    if (messageError) return fail("La réponse est enregistrée, mais la vue de la question n’a pas pu être actualisée.", 500);
    // Pendant l'épreuve : ni note, ni bonne réponse, ni explication, ni source.
    return NextResponse.json({ status: "saved_for_exam" }, { headers: { "Cache-Control": "no-store" } });
  }
  if (assessment.assessment_result) {
    await supabase.from("assessment_concepts").upsert(question.conceptIds.map((conceptId) => ({
      user_id: userId.data, assessment_id: assessment.id, concept_id: conceptId, score: assessment.score,
    })), { onConflict: "assessment_id,concept_id" });
    return NextResponse.json({ result: assessment.assessment_result, score: assessment.score }, { headers: { "Cache-Control": "no-store" } });
  }
  if (!input.data.answer) return fail("Ta réponse est vide.", 400);

  let score: number;
  let result: Record<string, unknown>;
  // Barème de la question : colonne max_points, sinon celui de la question enregistrée (anciennes questions).
  const maxPoints = assessment.max_points !== null && assessment.max_points !== undefined ? Number(assessment.max_points) : questionMaxPoints(question);
  let earnedPoints: number;
  if (question.type === "mcq") {
    const selected = recognizeMcqAnswer(input.data.answer, question.options);
    if (!selected) return fail(AMBIGUOUS_MCQ_MESSAGE, 422, "ambiguous");
    const corrected = mcqResult(question, selected);
    score = mcqScore(corrected);
    earnedPoints = corrected.correct ? maxPoints : 0;
    result = { ...corrected, points: earnedPoints, maxPoints };
  } else {
    try {
      const graded = await gradeOpen(question, input.data.answer, userId.data);
      const rubricTotal = question.rubric.reduce((sum, criterion) => sum + criterion.maxPoints, 0) || maxPoints;
      const criteriaPoints = graded.details.reduce((sum, criterion) => sum + criterion.points, 0);
      earnedPoints = Math.max(0, Math.min(maxPoints, Math.round((criteriaPoints * maxPoints / rubricTotal) * 100) / 100));
      score = Math.round((earnedPoints / maxPoints) * 10_000) / 100;
      result = { type: "open", criteria: graded.details, sources: question.sources, points: earnedPoints, maxPoints };
    } catch (error) {
      if (error instanceof GroqJsonError) return groqErrorResponse("grading", error);
      return fail(error instanceof Error ? error.message : "La correction a échoué. Réessaie.", 502, "grading");
    }
  }
  const { error: saveError } = await supabase.from("assessments").update({
    answer: input.data.answer, score, assessment_result: result, assessed_at: new Date().toISOString(),
    max_points: maxPoints, earned_points: earnedPoints,
  }).eq("id", assessment.id).eq("user_id", userId.data).is("assessment_result", null);
  if (saveError) return fail("La note n’a pas pu être enregistrée. Réessaie avec la même réponse.", 500);
  const { data: questionMessage } = await supabase.from("messages").select("id,assessment_question")
    .eq("session_id", session.id).eq("user_id", userId.data)
    .eq("client_message_id", input.data.clientAssessmentId).maybeSingle();
  if (questionMessage?.assessment_question && typeof questionMessage.assessment_question === "object") {
    await supabase.from("messages").update({
      assessment_question: { ...(questionMessage.assessment_question as Record<string, unknown>), result: { score, result } },
    }).eq("id", questionMessage.id).eq("user_id", userId.data);
  }
  const { error: linkError } = await supabase.from("assessment_concepts").upsert(question.conceptIds.map((conceptId) => ({
    user_id: userId.data, assessment_id: assessment.id, concept_id: conceptId, score,
  })), { onConflict: "assessment_id,concept_id" });
  if (linkError) return fail("La note est enregistrée, mais la progression des concepts n’a pas été actualisée.", 500);
  // Mémoire pédagogique : recalculée seulement si le concept compte au moins deux évaluations et qu'une nouvelle est arrivée.
  await refreshConceptMemories(supabase, userId.data, question.conceptIds);
  return NextResponse.json({ status: "graded", score, result }, { headers: { "Cache-Control": "no-store" } });
}
