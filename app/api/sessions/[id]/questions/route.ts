import { NextResponse } from "next/server";
import { z } from "zod";
import { AnythingLLMThreadError, anythingLLMErrorResponseInfo, retrievePassages, userFacingThreadError } from "@/lib/anythingllm/threads";
import { consumeAssessmentAttempt, consumeExamQuestionAttempt } from "@/lib/server/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { decryptAssessmentPayload, encryptAssessmentPayload } from "@/lib/server/assessment-crypto";
import { GroqJsonError, GROQ_MAX_COMPLETION_TOKENS, generateGroqJson } from "@/lib/server/groq-json";
import { apiError, groqErrorResponse, localRateLimitError } from "@/lib/server/api-error";
import type { GeneratedQuestion } from "@/lib/tutor/assessment";
import { MCQ_POINTS, OPEN_QUESTION_POINTS, plural, questionMaxPoints } from "@/lib/tutor/exam";
import { MAX_EXAM_QUESTIONS, allocateExamPoints, examQuestionTypes } from "@/lib/tutor/exam-scale";
import { isExamInProgress, redactQuestionForExam } from "@/lib/tutor/correction";
import { buildPlan, fallbackConcepts, nextConcept, weaknessWeight, type PlanConcept, type PlanSlot } from "@/lib/tutor/question-plan";
import { RECENT_DAYS, normalizeQuestionText, questionHash } from "@/lib/server/question-guard";
import { generateDistinctQuestion, type GenerationOutcome } from "@/lib/server/question-generation-core";
import { buildQuestionPrompt, questionSchemaFor } from "@/lib/server/question-model";
import { finalizeQuestion, type ModelQuestion } from "@/lib/server/question-validator";
import { questionTypeFor, rulesFor, weakestConcepts } from "@/lib/tutor/modes";
import { memoryContextForSubject } from "@/lib/server/pedagogical-memory";

export const maxDuration = 180;
/** Passages candidats par recherche : assez pour en exclure ceux déjà utilisés et régénérer sur d'autres. */
const RETRIEVAL_CANDIDATES = 8;
const inputSchema = z.object({ clientAssessmentId: z.uuid() });
const idSchema = z.uuid();
type Supabase = Awaited<ReturnType<typeof createClient>>;

function publicQuestionFor(assessmentId: string, clientAssessmentId: string, question: GeneratedQuestion, conceptTitles: Map<string, string>) {
  return {
    assessmentId, clientAssessmentId,
    type: question.type, prompt: question.prompt,
    ...(question.type === "mcq" ? { options: question.options } : {}),
    // Barème affiché avec la question (« 3 points ») ; jamais la réponse.
    points: question.points ?? questionMaxPoints(question),
    // Sources jamais envoyées avec la question (elles serviraient d'indice) : elles arrivent avec la correction.
    sources: [] as unknown[],
    concepts: question.conceptIds.map((id) => conceptTitles.get(id)).filter((title): title is string => Boolean(title)),
  };
}

/**
 * Enregistre le message qui affiche la question. Idempotent sur client_message_id ;
 * un conflit de numéro de séquence (requêtes concurrentes) est réessayé une fois.
 */
async function saveQuestionMessage(supabase: Supabase, userId: string, sessionId: string, clientAssessmentId: string, publicQuestion: Record<string, unknown> & { prompt: string; sources: unknown[] }) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { data: existing } = await supabase.from("messages").select("assessment_question")
      .eq("session_id", sessionId).eq("user_id", userId).eq("client_message_id", clientAssessmentId).maybeSingle();
    if (existing?.assessment_question) return true;
    const { data: lastMessage } = await supabase.from("messages").select("sequence_no")
      .eq("session_id", sessionId).eq("user_id", userId)
      .order("sequence_no", { ascending: false }).limit(1).maybeSingle();
    const { error } = await supabase.from("messages").insert({
      user_id: userId, session_id: sessionId, sequence_no: (lastMessage?.sequence_no ?? 0) + 1,
      role: "assistant", content: publicQuestion.prompt, sources: publicQuestion.sources,
      client_message_id: clientAssessmentId, assessment_question: publicQuestion,
    });
    if (!error) return true;
    if (error.code !== "23505") return false;
  }
  return false;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(auth?.claims?.sub);
  if (authError || !userId.success) return apiError("auth", "Authentification requise.", 401);
  const sessionId = idSchema.safeParse((await params).id);
  if (!sessionId.success) return apiError("validation", "Identifiant de séance invalide.", 400);
  const input = inputSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return apiError("validation", "Identifiant de question invalide.", 400);
  const { data: session } = await supabase.from("review_sessions")
    .select("id,user_id,subject_id,mode,status,mode_settings,deadline,started_at")
    .eq("id", sessionId.data).eq("user_id", userId.data).maybeSingle();
  if (!session || !session.subject_id) return apiError("session", "Séance introuvable.", 404);
  if (session.status !== "active") return apiError("session", "Cette séance est terminée.", 409);
  const rules = rulesFor(session.mode);
  if (!rules.graded) return apiError("session", "Le mode Comprendre utilise la conversation sans notation.", 409);
  const limit = session.mode === "examen" ? consumeExamQuestionAttempt(userId.data) : consumeAssessmentAttempt(userId.data);
  if (!limit.allowed) return localRateLimitError("rate-limit", "Trop de questions demandées. Réessaie dans une minute.", limit.retryAfterSeconds);

  // Requête rejouée avec le même identifiant : renvoyer la question déjà enregistrée, en réparant son message si besoin.
  const { data: prior } = await supabase.from("assessments").select("id,assessment_result,score,question_payload")
    .eq("user_id", userId.data).eq("client_assessment_id", input.data.clientAssessmentId).maybeSingle();
  if (prior) {
    const { data: savedQuestion } = await supabase.from("messages").select("assessment_question")
      .eq("session_id", session.id).eq("user_id", userId.data)
      .eq("client_message_id", input.data.clientAssessmentId).maybeSingle();
    if (savedQuestion?.assessment_question) {
      // Examen en cours : la question seule, jamais sa note ni sa correction.
      const visible = isExamInProgress(session)
        ? { assessmentId: prior.id, question: redactQuestionForExam(savedQuestion.assessment_question as Record<string, unknown>) }
        : { assessmentId: prior.id, score: prior.score, result: prior.assessment_result, question: savedQuestion.assessment_question };
      return NextResponse.json(visible, { headers: { "Cache-Control": "no-store" } });
    }
    let stored: GeneratedQuestion & { sources: unknown[] };
    try { stored = decryptAssessmentPayload(prior.question_payload); }
    catch { return apiError("recover", "La question enregistrée est illisible côté serveur.", 500); }
    const { data: conceptRows } = await supabase.from("concepts").select("id,title").eq("user_id", userId.data).in("id", stored.conceptIds);
    const titles = new Map((conceptRows ?? []).map((concept) => [concept.id, concept.title]));
    const recovered = publicQuestionFor(prior.id, input.data.clientAssessmentId, stored, titles);
    if (!await saveQuestionMessage(supabase, userId.data, session.id, input.data.clientAssessmentId, recovered)) {
      return apiError("recover", "La question existe mais n’a pas pu être affichée. Réessaie.", 500);
    }
    return NextResponse.json({ assessmentId: prior.id, question: recovered }, { headers: { "Cache-Control": "no-store" } });
  }

  const [{ data: subject }, { data: progress }, { data: previous }, { data: chapters }, { data: documents }, { data: askedMessages }] = await Promise.all([
    supabase.from("subjects").select("anythingllm_workspace_slug").eq("id", session.subject_id).eq("user_id", userId.data).maybeSingle(),
    supabase.from("concept_progress").select("concept_id,mastery_score").eq("user_id", userId.data),
    supabase.from("assessments").select("id,question_type,score,answer,concept_ids,source_keys,question_normalized")
      .eq("session_id", session.id).eq("user_id", userId.data).order("created_at"),
    supabase.from("chapters").select("id").eq("subject_id", session.subject_id).eq("user_id", userId.data),
    supabase.from("documents").select("id").eq("subject_id", session.subject_id).eq("user_id", userId.data),
    supabase.from("messages").select("assessment_question").eq("session_id", session.id).eq("user_id", userId.data).not("assessment_question", "is", null),
  ]);
  if (!subject?.anythingllm_workspace_slug) return apiError("subject", "L’espace documentaire de cette matière est indisponible.", 409);
  const workspaceSlug = subject.anythingllm_workspace_slug;
  const chapterIds = new Set((chapters ?? []).map((chapter) => chapter.id));
  const documentIds = (documents ?? []).map((document) => document.id);
  const [{ data: userConcepts }, { data: documentLinks }] = await Promise.all([
    supabase.from("concepts").select("id,title,description,chapter_id").eq("user_id", userId.data).order("order_index").order("created_at"),
    documentIds.length
      ? supabase.from("document_concepts").select("concept_id").eq("user_id", userId.data).in("document_id", documentIds)
      : Promise.resolve({ data: [] }),
  ]);
  const linkedConceptIds = new Set((documentLinks ?? []).map((link) => link.concept_id));
  // Seuls les concepts de CETTE matière (par chapitre ou document lié) peuvent être interrogés.
  const concepts = (userConcepts ?? []).filter((concept) =>
    (concept.chapter_id && chapterIds.has(concept.chapter_id)) || linkedConceptIds.has(concept.id));
  if (!concepts.length) return apiError("concepts", "Ajoute des concepts à cette matière avant de lancer une question.", 409);

  const settings = (session.mode_settings ?? {}) as { questionCount?: number; conceptIds?: string[]; plan?: PlanSlot[] };
  let eligible = concepts;
  if (Array.isArray(settings.conceptIds) && settings.conceptIds.length) {
    // Séance lancée depuis « À réviser aujourd'hui » : uniquement les concepts dus.
    const imposed = new Set(settings.conceptIds);
    eligible = concepts.filter((concept) => imposed.has(concept.id));
    if (!eligible.length) return apiError("concepts", "Les concepts à réviser de cette séance n’existent plus dans cette matière.", 409);
  } else if (rules.targetsWeakConcepts) {
    eligible = weakestConcepts(concepts, progress ?? []);
    if (!eligible.length) return apiError("no-measure", "Aucun concept de cette matière n’a encore été mesuré. Fais d’abord un quiz ou une révision pour que le mode ciblé sache quoi travailler.", 409);
  }
  if (rules.oneQuestionAtATime && (previous ?? []).some((row) => row.answer === null)) return apiError("session", "Réponds d’abord à la question en attente.", 409);
  const questionIndex = previous?.length ?? 0;
  if (session.mode === "examen") {
    if (questionIndex >= (settings.questionCount ?? 10)) return apiError("session", "Toutes les questions de l’examen sont générées. Termine l’examen pour obtenir ta note.", 409);
    if (session.started_at) return apiError("session", "La préparation est terminée ; aucune nouvelle question ne peut être ajoutée.", 409);
  }

  // Plan : concept et type fixés avant la génération (rotation, pondérée par la faiblesse en mode ciblé).
  const mastery = new Map((progress ?? []).map((row) => [row.concept_id, Number(row.mastery_score)]));
  const weighted: PlanConcept[] = eligible.map((concept) => ({ id: concept.id, weight: rules.targetsWeakConcepts ? weaknessWeight(mastery.get(concept.id)) : 1 }));
  const history = (previous ?? []).map((row) => (row.concept_ids as string[] | null)?.[0]).filter((id): id is string => Boolean(id));
  let slot: PlanSlot | undefined;
  if (session.mode === "examen") {
    let plan = Array.isArray(settings.plan) ? settings.plan.filter((item) => eligible.some((concept) => concept.id === item.conceptId)) : [];
    const plannedCount = Math.min(settings.questionCount ?? 10, MAX_EXAM_QUESTIONS);
    // Plan complet avec barème : la somme des points des questions vaut exactement 20.
    if (plan.length < plannedCount || plan.some((item) => typeof item.points !== "number")) {
      const types = examQuestionTypes(plannedCount);
      const points = allocateExamPoints(types);
      if (!points) return apiError("scale", "Le barème de cet examen ne peut pas totaliser 20 points avec ce nombre de questions.", 409);
      plan = buildPlan(weighted, plannedCount, (index) => types[index] ?? "mcq").map((item, index) => ({ ...item, points: points[index]! }));
      await supabase.from("review_sessions").update({ mode_settings: { ...settings, plan } })
        .eq("id", session.id).eq("user_id", userId.data).is("started_at", null);
    }
    slot = plan[questionIndex];
  } else {
    const conceptId = nextConcept(weighted, history);
    const type = questionTypeFor(session.mode, questionIndex) ?? "open";
    if (conceptId) slot = { conceptId, type, points: type === "mcq" ? MCQ_POINTS : OPEN_QUESTION_POINTS };
  }
  if (!slot) return apiError("concepts", "Aucun concept n’est disponible pour cette question.", 409);
  const plannedSlot = slot;
  const plannedPoints = slot.points ?? (slot.type === "mcq" ? MCQ_POINTS : OPEN_QUESTION_POINTS);

  const conceptById = new Map(concepts.map((concept) => [concept.id, concept]));
  const sessionPrompts = [
    ...(previous ?? []).map((row) => row.question_normalized).filter((value): value is string => Boolean(value)),
    ...(askedMessages ?? []).map((row) => (row.assessment_question as { prompt?: unknown } | null)?.prompt).filter((value): value is string => typeof value === "string"),
  ];
  const usedSourceKeys = (previous ?? []).flatMap((row) => (row.source_keys as string[] | null) ?? []);
  const memory = rules.usesMemory
    ? await memoryContextForSubject(supabase, userId.data, session.subject_id, [plannedSlot.conceptId], 3).catch(() => "")
    : "";
  const sinceRecent = new Date(Date.now() - RECENT_DAYS * 86_400_000).toISOString();

  let outcome: GenerationOutcome<ModelQuestion>;
  try {
    outcome = await generateDistinctQuestion<ModelQuestion>(plannedSlot, fallbackConcepts(weighted, plannedSlot.conceptId), {
      usedSourceKeys,
      sessionQuestions: sessionPrompts,
      retrieve: async (conceptId) => {
        const concept = conceptById.get(conceptId);
        // Recherche vectorielle par concept : des passages différents selon le concept visé.
        const query = [concept?.title, concept?.description?.slice(0, 300)].filter(Boolean).join(" : ");
        return (await retrievePassages(workspaceSlug, query, RETRIEVAL_CANDIDATES)).sources;
      },
      recentQuestions: async (conceptId) => {
        const { data } = await supabase.from("assessments").select("question_normalized")
          .eq("user_id", userId.data).neq("session_id", session.id).contains("concept_ids", [conceptId])
          .gte("created_at", sinceRecent).not("question_normalized", "is", null).limit(40);
        return (data ?? []).map((row) => row.question_normalized as string);
      },
      generate: (request) => {
        const concept = conceptById.get(request.conceptId)!;
        return generateGroqJson(buildQuestionPrompt({ type: request.type, concept, passages: request.passages, avoid: request.avoid, memory, attempt: request.attempt, points: plannedPoints }), questionSchemaFor(request.type, request.passages, plannedPoints), {
          purpose: "question",
          userId: userId.data,
          maxCompletionTokens: request.type === "mcq" ? GROQ_MAX_COMPLETION_TOKENS.questionMcq : GROQ_MAX_COMPLETION_TOKENS.questionOpen,
        });
      },
      promptOf: (question) => question.prompt,
      log: (event, data) => console.error("[questions] " + event, data),
    });
  } catch (error) {
    if (error instanceof GroqJsonError) return groqErrorResponse("generation", error);
    if (error instanceof AnythingLLMThreadError) {
      const info = anythingLLMErrorResponseInfo(error);
      return apiError(info.step, userFacingThreadError(error), info.status);
    }
    return apiError("generation", "La génération de la question a échoué. Réessaie.", 502);
  }
  if (!outcome.ok) {
    const asked = questionIndex;
    const message = session.mode === "examen"
      ? `Les documents de cette matière ne permettent pas de préparer plus de ${plural(asked, "question distincte", "questions distinctes")}. Tu peux commencer l’examen avec les questions prêtes, sans aucun doublon.`
      : outcome.reason === "duplicate"
        ? "Impossible de produire une question différente de celles déjà posées à partir de ces documents. Ajoute des documents ou termine la séance."
        : "Tous les passages pertinents de cette matière ont déjà servi dans cette séance : aucune nouvelle question distincte n’est possible.";
    return apiError("no-distinct-question", message, 409);
  }
  // Options mélangées côté serveur (crypto.randomInt), lettre correcte recalculée, concept imposé.
  const question = finalizeQuestion(outcome.question, outcome.conceptId, undefined, plannedPoints);
  const sources = outcome.passages;
  const normalizedPrompt = normalizeQuestionText(question.prompt);
  const payload = encryptAssessmentPayload({ ...question, sources });
  const assessmentType = rules.assessmentType ?? "quiz";
  const { data: assessment, error: insertError } = await supabase.from("assessments").insert({
    user_id: userId.data, session_id: session.id, subject_id: session.subject_id,
    assessment_type: assessmentType, question_type: question.type,
    client_assessment_id: input.data.clientAssessmentId, question_payload: payload,
    question_normalized: normalizedPrompt, question_hash: questionHash(question.prompt),
    concept_ids: question.conceptIds, source_keys: outcome.sourceKeys, max_points: question.points ?? plannedPoints,
  }).select("id").single();
  if (insertError?.code === "23505") {
    // Empreinte déjà présente dans la séance (requêtes concurrentes) : jamais de doublon enregistré.
    const { data: same } = await supabase.from("assessments").select("id").eq("user_id", userId.data).eq("client_assessment_id", input.data.clientAssessmentId).maybeSingle();
    if (!same) return apiError("no-distinct-question", "Cette question vient déjà d’être posée dans la séance. Demande la suivante.", 409);
  }
  if (insertError || !assessment) return apiError("save", "La question n’a pas pu être enregistrée. Réessaie avec le même identifiant.", 500);
  const titles = new Map(concepts.map((concept) => [concept.id, concept.title]));
  const publicQuestion = publicQuestionFor(assessment.id, input.data.clientAssessmentId, question, titles);
  if (!await saveQuestionMessage(supabase, userId.data, session.id, input.data.clientAssessmentId, publicQuestion)) {
    return apiError("save", "La question est enregistrée, mais son affichage a échoué. Réessaie avec le même identifiant.", 500);
  }
  const { error: linkError } = await supabase.from("session_concepts").upsert(
    question.conceptIds.map((conceptId) => ({ user_id: userId.data, session_id: session.id, concept_id: conceptId })),
    { onConflict: "session_id,concept_id", ignoreDuplicates: true },
  );
  if (linkError) return apiError("save", "La question existe, mais ses concepts n’ont pas pu être reliés à la séance.", 500);
  return NextResponse.json({ assessmentId: assessment.id, question: publicQuestion }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
