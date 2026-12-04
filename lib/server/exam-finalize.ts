import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { decryptAssessmentPayload, encryptAssessmentPayload } from "@/lib/server/assessment-crypto";
import { createSingleFlight, gradeExamCopy, type ExamCopyItem, type ExamQuestion, type GradedExamItem } from "@/lib/server/exam-finalize-core";
import { gradeOpen } from "@/lib/server/open-grading";
import { refreshConceptMemories } from "@/lib/server/pedagogical-memory";
import { GroqJsonError } from "@/lib/server/groq-json";
import { calculateExamScore, isPastDeadline } from "@/lib/tutor/exam";
import { examTotalError, isExamTotalValid, sumPoints } from "@/lib/tutor/exam-scale";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Correction d'une question, rattachée à son identifiant public (navigation et récapitulatif). */
export type ExamQuestionResult = { clientAssessmentId: string; score: number; result: Record<string, unknown> };
/** `finalPoints` / `totalPoints` : note finale = somme des points obtenus, sur un barème total de 20. */
export type FinalizedExam = { status: "ended"; score: number; finalPoints: number | null; totalPoints: number | null; questionCount: number; answeredCount: number; results: ExamQuestionResult[] };
export type FinalizeFailure = { step: string; message: string; status: number; groqError?: GroqJsonError };

/**
 * Corrections en cours, par séance : un double clic ou une requête rejouée attend la même correction
 * au lieu d'en lancer une seconde (une seule correction, aucun appel Groq en double).
 */
const singleFlight = createSingleFlight<FinalizedExam | FinalizeFailure>();

export function isFinalizeFailure(value: FinalizedExam | FinalizeFailure): value is FinalizeFailure {
  return (value as FinalizedExam).status !== "ended";
}

export function finalizeExam(supabase: Supabase, userId: string, sessionId: string, options: { onlyIfExpired?: boolean } = {}) {
  return singleFlight(userId + ":" + sessionId, () => runFinalize(supabase, userId, sessionId, options));
}

async function runFinalize(supabase: Supabase, userId: string, sessionId: string, options: { onlyIfExpired?: boolean }): Promise<FinalizedExam | FinalizeFailure> {
  const { data: session } = await supabase.from("review_sessions").select("id,mode,status,mode_settings,started_at,deadline")
    .eq("id", sessionId).eq("user_id", userId).maybeSingle();
  if (!session || session.mode !== "examen") return { step: "not-found", message: "Examen introuvable.", status: 404 };
  const { data: rows, error: readError } = await supabase.from("assessments").select("*")
    .eq("session_id", session.id).eq("user_id", userId).order("created_at");
  if (readError) return { step: "save", message: "Les réponses de l’examen n’ont pas pu être chargées.", status: 500 };
  const assessments = rows ?? [];
  const settings = session.mode_settings as { questionCount?: number; finalScore?: number; finalAnsweredCount?: number; finalPoints?: number; totalPoints?: number } | null;

  // Examen déjà rendu (double clic, requête rejouée) : la même correction, celle de TOUTES les questions.
  if (session.status !== "active") {
    return {
      status: "ended",
      score: settings?.finalScore ?? 0,
      finalPoints: settings?.finalPoints ?? null,
      totalPoints: settings?.totalPoints ?? null,
      questionCount: settings?.questionCount ?? assessments.length,
      answeredCount: settings?.finalAnsweredCount ?? assessments.filter((item) => Boolean(item.answer?.trim())).length,
      results: assessments.filter((item) => item.assessment_result).map((item) => ({
        clientAssessmentId: item.client_assessment_id as string, score: Number(item.score ?? 0), result: item.assessment_result as Record<string, unknown>,
      })),
    };
  }
  if (!session.started_at || !session.deadline) return { step: "state", message: "L’examen n’a pas encore démarré.", status: 409 };
  const expired = isPastDeadline(session.deadline);
  if (options.onlyIfExpired && !expired) return { step: "state", message: "L’examen est en cours.", status: 409 };
  // Barème : pour un examen noté en points (toutes les questions ont un barème), la somme doit valoir 20.
  const scaled = assessments.length > 0 && assessments.every((item) => item.max_points !== null && item.max_points !== undefined);
  const maxima = assessments.map((item) => Number(item.max_points ?? 0));
  if (scaled && !isExamTotalValid(maxima)) return { step: "scale", message: examTotalError(maxima), status: 409 };

  let scored: GradedExamItem[];
  try {
    const items: ExamCopyItem[] = assessments.map((assessment) => {
      const question = decryptAssessmentPayload<ExamQuestion>(assessment.question_payload);
      const existing = assessment.assessment_result
        ? { score: Number(assessment.score ?? 0), result: assessment.assessment_result as Record<string, unknown> }
        : assessment.pending_result ? decryptAssessmentPayload<{ score: number; result: Record<string, unknown> }>(assessment.pending_result) : null;
      return { assessmentId: assessment.id, answer: assessment.answer, question, existing, maxPoints: assessment.max_points === null ? null : Number(assessment.max_points) };
    });
    // 1. Toute la copie est corrigée (questions sans réponse comprises) avant publication.
    scored = await gradeExamCopy(items, {
      gradeOpen: (question, answer) => gradeOpen(question, answer, userId),
      savePending: async (assessmentId, graded) => {
        const { error } = await supabase.from("assessments").update({ pending_result: encryptAssessmentPayload(graded) })
          .eq("id", assessmentId).eq("user_id", userId).is("assessment_result", null);
        if (error) throw new Error("Une correction n’a pas pu être mise de côté. Réessaie.");
      },
    });
  } catch (caught) {
    if (caught instanceof GroqJsonError) return { step: "grading", message: caught.message, status: caught.status, groqError: caught };
    return { step: "grading", message: caught instanceof Error ? caught.message : "La correction de l’examen a échoué. Réessaie.", status: 502 };
  }

  // 2. Publication d'un seul bloc. Les mises à jour ne touchent que les lignes non encore publiées :
  //    jamais de doublon dans assessments (aucune insertion ici), ni de seconde note.
  const now = new Date().toISOString();
  for (const item of scored) {
    const { error } = await supabase.from("assessments").update({
      score: item.score, assessment_result: item.result, assessed_at: now, pending_result: null,
      max_points: item.maxPoints, earned_points: item.earnedPoints,
    })
      .eq("id", item.assessmentId).eq("user_id", userId).is("assessment_result", null);
    if (error) return { step: "save", message: "Une correction n’a pas pu être enregistrée. Réessaie.", status: 500 };
  }
  const clientIds = new Map(assessments.map((assessment) => [assessment.id, assessment.client_assessment_id as string]));
  const { data: questionMessages } = await supabase.from("messages").select("id,client_message_id,assessment_question")
    .eq("session_id", session.id).eq("user_id", userId).not("assessment_question", "is", null);
  for (const item of scored) {
    const message = (questionMessages ?? []).find((row) => row.client_message_id === clientIds.get(item.assessmentId));
    if (message?.assessment_question && typeof message.assessment_question === "object") {
      await supabase.from("messages").update({ assessment_question: { ...(message.assessment_question as Record<string, unknown>), result: { score: item.score, result: item.result } } })
        .eq("id", message.id).eq("user_id", userId);
    }
  }
  for (const item of scored) {
    const links = item.conceptIds.map((conceptId) => ({ user_id: userId, assessment_id: item.assessmentId, concept_id: conceptId, score: item.score }));
    const { error } = await supabase.from("assessment_concepts").upsert(links, { onConflict: "assessment_id,concept_id" });
    if (error) return { step: "progress", message: "Les notes existent, mais la progression des concepts n’a pas pu être mise à jour.", status: 500 };
  }
  await refreshConceptMemories(supabase, userId, scored.flatMap((item) => item.conceptIds));

  const final = calculateExamScore(scored.map((item) => ({
    type: item.type, answered: item.answered, maxPoints: item.maxPoints, criterionMaxPoints: item.criterionMaxPoints, result: item.result,
  })), settings?.questionCount ?? scored.length);
  // Note finale = somme des points obtenus (jamais une moyenne), sur le barème total de 20.
  const finalPoints = scaled ? sumPoints(scored.map((item) => item.earnedPoints)) : null;
  const totalPoints = scaled ? sumPoints(scored.map((item) => item.maxPoints)) : null;
  const finalScore = finalPoints !== null && totalPoints ? Math.round((finalPoints / totalPoints) * 10_000) / 100 : final.score;
  const finalSettings = { ...settings, questionCount: final.questionCount, finalScore, finalPoints, totalPoints, finalAnsweredCount: final.answeredCount, preparationStatus: "ended" };
  const { error: closeError } = await supabase.from("review_sessions").update({ status: "ended", ended_at: now, mode_settings: finalSettings })
    .eq("id", session.id).eq("user_id", userId).eq("status", "active");
  if (closeError) return { step: "save", message: "L’examen est corrigé, mais n’a pas pu être clôturé.", status: 500 };
  return {
    status: "ended", score: finalScore, finalPoints, totalPoints, questionCount: final.questionCount, answeredCount: final.answeredCount,
    results: scored.map((item) => ({ clientAssessmentId: clientIds.get(item.assessmentId)!, score: item.score, result: item.result })),
  };
}
