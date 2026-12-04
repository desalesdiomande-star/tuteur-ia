import { NextResponse } from "next/server";
import { z } from "zod";
import { stepForStatus } from "@/lib/server/api-error";
import {
  AnythingLLMThreadError,
  chatThread,
  userFacingThreadError,
} from "@/lib/anythingllm/threads";
import { createClient } from "@/lib/supabase/server";
import { consumeSessionMessageAttempt } from "@/lib/server/rate-limit";
import type { SessionContextMessage, SessionThreadRecord } from "@/lib/server/session-threads";
import { createThreadIfMissing as ensureThread } from "@/lib/server/session-threads";
import { instructionForMode, rulesFor } from "@/lib/tutor/modes";
import { memoryContextForSubject } from "@/lib/server/pedagogical-memory";

export const maxDuration = 180;

const idSchema = z.uuid();
const bodySchema = z.object({
  clientMessageId: z.uuid(),
  message: z.string().trim().min(1).max(4_000),
});

function errorJson(error: string, status: number, code?: string) {
  return NextResponse.json({ step: code ?? stepForStatus(status), message: error, error, ...(code ? { code } : {}) }, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function apiError(error: unknown) {
  if (error instanceof AnythingLLMThreadError) {
    const code = error.status === 429 ? "groq_quota"
      : error.status === 502 || error.status === 503 || error.status === 504 ? "anything_unavailable"
        : error.kind === "network" ? "anything_timeout"
          : "anything_error";
    const status = error.status === 429 ? 429
      : error.status !== null && error.status >= 500 ? 502
        : error.kind === "network" ? 504 : 502;
    return { message: userFacingThreadError(error), status, code };
  }
  const message = error instanceof Error ? error.message : "La séance a rencontré une erreur. Ton message reste enregistré.";
  return { message, status: 502, code: "session_error" };
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(claims?.claims?.sub);
  if (claimsError || !userId.success) return errorJson("Authentification requise.", 401);

  const sessionId = idSchema.safeParse((await params).id);
  if (!sessionId.success) return errorJson("Identifiant de séance invalide.", 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorJson("Requête JSON invalide.", 400);
  }
  const input = bodySchema.safeParse(body);
  if (!input.success) return errorJson("Message ou identifiant client invalide.", 400);

  const limit = consumeSessionMessageAttempt(userId.data);
  if (!limit.allowed) {
    const message = `Trop de messages en peu de temps. Réessaie dans ${limit.retryAfterSeconds} secondes.`;
    return NextResponse.json({
      step: "rate-limit", message, error: message, code: "app_rate_limit",
      retryAfterSeconds: limit.retryAfterSeconds, limitType: "local",
    }, {
      status: 429,
      headers: { "Retry-After": String(limit.retryAfterSeconds), "Cache-Control": "no-store" },
    });
  }

  const { data: rawSession, error: sessionError } = await supabase.from("review_sessions")
    .select("id,user_id,subject_id,status,mode,anythingllm_thread_id")
    .eq("id", sessionId.data)
    .eq("user_id", userId.data)
    .maybeSingle();
  if (sessionError || !rawSession) return errorJson("Séance introuvable.", 404);
  if (rawSession.status !== "active") return errorJson("Cette séance est terminée et accessible en lecture seule.", 409);
  const session = rawSession as SessionThreadRecord;

  const { data: subject, error: subjectError } = await supabase.from("subjects")
    .select("anythingllm_workspace_slug")
    .eq("id", session.subject_id)
    .eq("user_id", userId.data)
    .maybeSingle();
  if (subjectError || !subject?.anythingllm_workspace_slug) return errorJson("L’espace de cette matière est introuvable.", 409);
  const workspaceSlug = subject.anythingllm_workspace_slug;

  let userMessage: {
    id: string;
    sequence_no: number;
    role: "user";
    content: string;
    sources: unknown[];
    client_message_id: string;
    created_at: string;
  };
  const { data: existing, error: existingError } = await supabase.from("messages")
    .select("id,sequence_no,content,client_message_id,created_at")
    .eq("session_id", session.id)
    .eq("user_id", userId.data)
    .eq("role", "user")
    .eq("client_message_id", input.data.clientMessageId)
    .maybeSingle();
  if (existingError) return errorJson("L’état du message n’a pas pu être vérifié. Réessaie avec le même bouton.", 500);

  if (existing) {
    if (existing.content !== input.data.message) return errorJson("Cet identifiant de message a déjà été utilisé pour un autre texte.", 409);
    userMessage = { ...existing, role: "user", sources: [] };
    const { data: savedReply, error: savedReplyError } = await supabase.from("messages")
      .select("id,sequence_no,role,content,sources,created_at,client_message_id")
      .eq("session_id", session.id)
      .eq("user_id", userId.data)
      .eq("sequence_no", userMessage.sequence_no + 1)
      .eq("role", "assistant")
      .maybeSingle();
    if (savedReplyError) return errorJson("La réponse enregistrée n’a pas pu être relue.", 500);
    if (savedReply) return NextResponse.json({ status: "complete", userMessage, assistantMessage: savedReply }, { headers: { "Cache-Control": "no-store" } });
  } else {
    const { data: latest, error: latestError } = await supabase.from("messages")
      .select("sequence_no,role,content,client_message_id")
      .eq("session_id", session.id)
      .eq("user_id", userId.data)
      .order("sequence_no", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latestError) return errorJson("L’historique de la séance n’a pas pu être lu.", 500);
    if (latest?.role === "user") {
      return errorJson("Un message précédent attend encore sa réponse. Clique sur Réessayer avant d’en envoyer un autre.", 409);
    }

    const sequenceNo = (latest?.sequence_no ?? 0) + 1;
    const { data: inserted, error: insertError } = await supabase.from("messages").insert({
      user_id: userId.data,
      session_id: session.id,
      sequence_no: sequenceNo,
      role: "user",
      content: input.data.message,
      client_message_id: input.data.clientMessageId,
      sources: [],
    }).select("id,sequence_no,content,client_message_id,created_at").maybeSingle();
    if (insertError || !inserted) {
      if (insertError?.code === "23505") return errorJson("Un message de cette séance vient d’être enregistré. Actualise puis réessaie.", 409);
      return errorJson("Le message n’a pas pu être enregistré. Tu peux réessayer.", 500);
    }
    userMessage = { ...inserted, role: "user", sources: [] };
  }

  try {
    const { data: contextRows, error: contextError } = await supabase.from("messages")
      .select("sequence_no,role,content,client_message_id")
      .eq("session_id", session.id)
      .eq("user_id", userId.data)
      .lt("sequence_no", userMessage.sequence_no)
      .order("sequence_no", { ascending: false })
      .limit(8);
    if (contextError) throw new Error("Le contexte de la séance n’a pas pu être relu.");

    const contextMessages = (contextRows ?? []).reverse() as SessionContextMessage[];
    let threadSlug = session.anythingllm_thread_id;
    if (threadSlug?.startsWith("__thread_creating__:")) {
      return NextResponse.json({ status: "pending", error: "Le fil est en cours de préparation. Réessaie dans un instant." }, {
        status: 202,
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (!threadSlug) {
      const thread = await ensureThread(supabase, session, workspaceSlug, contextMessages);
      if (thread.pending || !thread.threadSlug) {
        return NextResponse.json({ status: "pending", error: "Le fil de la séance est en cours de préparation. Réessaie dans un instant." }, {
          status: 202,
          headers: { "Cache-Control": "no-store" },
        });
      }
      threadSlug = thread.threadSlug;
    }

    if (!threadSlug) throw new Error("Le fil de la séance n’a pas pu être préparé.");
    const existingThreadSlug = threadSlug;
    // Réviser et ciblé : faits observés lors des évaluations précédentes (mémoire pédagogique).
    const memory = rulesFor(session.mode ?? "comprendre").usesMemory && session.subject_id
      ? await memoryContextForSubject(supabase, userId.data, session.subject_id).catch(() => "")
      : "";
    const tutorPrompt = [instructionForMode(session.mode ?? "comprendre"), memory, `Message de l'étudiant : ${userMessage.content}`].filter(Boolean).join("\n\n");
    let completion: Awaited<ReturnType<typeof chatThread>>;
    try {
      completion = await chatThread(workspaceSlug, existingThreadSlug, tutorPrompt);
    } catch (error) {
      if (!(error instanceof AnythingLLMThreadError) || error.status !== 404) throw error;
      await supabase.from("review_sessions").update({ anythingllm_thread_id: null })
        .eq("id", session.id).eq("user_id", userId.data).eq("anythingllm_thread_id", existingThreadSlug);
      const rebuilt = await ensureThread(supabase, { ...session, anythingllm_thread_id: null }, workspaceSlug, contextMessages);
      if (rebuilt.pending || !rebuilt.threadSlug) {
        return NextResponse.json({ status: "pending", error: "Le fil est en cours de reprise. Réessaie dans un instant." }, {
          status: 202,
          headers: { "Cache-Control": "no-store" },
        });
      }
      const rebuiltThreadSlug = rebuilt.threadSlug;
      threadSlug = rebuiltThreadSlug;
      completion = await chatThread(workspaceSlug, rebuiltThreadSlug, tutorPrompt);
    }

    const { data: assistantMessage, error: assistantError } = await supabase.from("messages").insert({
      user_id: userId.data,
      session_id: session.id,
      sequence_no: userMessage.sequence_no + 1,
      role: "assistant",
      content: completion.textResponse,
      sources: completion.sources,
    }).select("id,sequence_no,role,content,sources,created_at,client_message_id").maybeSingle();

    if (assistantError?.code === "23505") {
      const { data: alreadySaved } = await supabase.from("messages")
        .select("id,sequence_no,role,content,sources,created_at,client_message_id")
        .eq("session_id", session.id).eq("user_id", userId.data)
        .eq("sequence_no", userMessage.sequence_no + 1).eq("role", "assistant").maybeSingle();
      if (alreadySaved) return NextResponse.json({ status: "complete", userMessage, assistantMessage: alreadySaved }, { headers: { "Cache-Control": "no-store" } });
    }
    if (assistantError || !assistantMessage) {
      return errorJson("La réponse du tuteur est arrivée, mais n’a pas pu être enregistrée. Réessaie le même message.", 500);
    }

    return NextResponse.json({ status: "complete", userMessage, assistantMessage }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const failure = apiError(error);
    return errorJson(failure.message, failure.status, failure.code);
  }
}
