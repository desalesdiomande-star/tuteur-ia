import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  AnythingLLMThreadError,
  chatThread,
  createThread,
  getThreadChats,
} from "@/lib/anythingllm/threads";

const CLAIM_PREFIX = "__thread_creating__:";
const CLAIM_STALE_MS = 2 * 60_000;

export type SessionThreadRecord = {
  id: string;
  user_id: string;
  subject_id: string;
  status: string;
  mode?: string;
  anythingllm_thread_id: string | null;
};

export type SessionContextMessage = {
  sequence_no: number;
  role: string;
  content: string;
  client_message_id?: string;
};

export class SessionThreadServiceError extends Error {
  constructor(message: string, readonly kind: "pending" | "database" = "database") {
    super(message);
    this.name = "SessionThreadServiceError";
  }
}

function isClaim(value: string | null): value is string {
  return Boolean(value?.startsWith(CLAIM_PREFIX));
}

function claimIsFresh(value: string) {
  const timestamp = Number(value.slice(CLAIM_PREFIX.length).split(":", 1)[0]);
  return Number.isFinite(timestamp) && Date.now() - timestamp < CLAIM_STALE_MS;
}

function compactContext(messages: SessionContextMessage[]) {
  const recent = [...messages]
    .sort((a, b) => a.sequence_no - b.sequence_no)
    .slice(-8);
  if (!recent.length) return "";

  const parts: string[] = [];
  let remaining = 4_000;
  for (const message of [...recent].reverse()) {
    const label = message.role === "assistant" ? "Tuteur" : "Étudiant";
    const content = message.content.trim().slice(-900);
    const part = `${label}: ${content}`;
    if (part.length > remaining) continue;
    parts.push(part);
    remaining -= part.length;
  }

  return parts.length
    ? `Contexte compact d’une séance déjà enregistrée. Ce texte sert uniquement à reprendre le fil ; ne réponds pas à ce contexte comme s’il s’agissait d’une nouvelle question.\n\n${parts.reverse().join("\n")}`
    : "";
}

async function saveNewThread(
  supabase: SupabaseClient,
  session: SessionThreadRecord,
  workspaceSlug: string,
  contextMessages: SessionContextMessage[],
  oldThreadId: string | null,
) {
  const marker = `${CLAIM_PREFIX}${Date.now()}:${crypto.randomUUID()}`;
  let claimQuery = supabase.from("review_sessions").update({ anythingllm_thread_id: marker })
    .eq("id", session.id)
    .eq("user_id", session.user_id)
    .eq("status", "active");
  claimQuery = oldThreadId === null
    ? claimQuery.is("anythingllm_thread_id", null)
    : claimQuery.eq("anythingllm_thread_id", oldThreadId);

  const { data: claimed, error: claimError } = await claimQuery.select("id").maybeSingle();
  if (claimError) throw new SessionThreadServiceError("La séance n’a pas pu réserver la création de son fil.");
  if (!claimed) {
    const { data: latest, error: latestError } = await supabase.from("review_sessions")
      .select("anythingllm_thread_id")
      .eq("id", session.id)
      .eq("user_id", session.user_id)
      .maybeSingle();
    if (latestError) throw new SessionThreadServiceError("Le fil de la séance n’a pas pu être relu.");
    const latestId = latest?.anythingllm_thread_id ?? null;
    if (latestId && !isClaim(latestId)) return { threadSlug: latestId, pending: false };
    if (isClaim(latestId) && !claimIsFresh(latestId)) {
      return saveNewThread(supabase, session, workspaceSlug, contextMessages, latestId);
    }
    return { threadSlug: null, pending: true };
  }

  try {
    const threadSlug = await createThread(workspaceSlug);
    const context = compactContext(contextMessages);
    if (context) await chatThread(workspaceSlug, threadSlug, context, "réinjection du contexte");

    const { data: saved, error: saveError } = await supabase.from("review_sessions").update({
      anythingllm_thread_id: threadSlug,
    }).eq("id", session.id)
      .eq("user_id", session.user_id)
      .eq("status", "active")
      .eq("anythingllm_thread_id", marker)
      .select("id")
      .maybeSingle();
    if (saveError || !saved) throw new SessionThreadServiceError("Le fil créé n’a pas pu être enregistré dans la séance.");
    return { threadSlug, pending: false };
  } catch (error) {
    await supabase.from("review_sessions").update({ anythingllm_thread_id: null })
      .eq("id", session.id)
      .eq("user_id", session.user_id)
      .eq("anythingllm_thread_id", marker);
    throw error;
  }
}

export async function createThreadIfMissing(
  supabase: SupabaseClient,
  session: SessionThreadRecord,
  workspaceSlug: string,
  contextMessages: SessionContextMessage[],
) {
  const current = session.anythingllm_thread_id;
  if (current && !isClaim(current)) return { threadSlug: current, pending: false };
  if (isClaim(current)) {
    if (claimIsFresh(current)) return { threadSlug: null, pending: true };
    return saveNewThread(supabase, session, workspaceSlug, contextMessages, current);
  }
  return saveNewThread(supabase, session, workspaceSlug, contextMessages, null);
}

export async function resumeThread(
  supabase: SupabaseClient,
  session: SessionThreadRecord,
  workspaceSlug: string,
  contextMessages: SessionContextMessage[],
) {
  const current = session.anythingllm_thread_id;
  if (!current || isClaim(current)) {
    return createThreadIfMissing(supabase, session, workspaceSlug, contextMessages);
  }

  try {
    await getThreadChats(workspaceSlug, current);
    return { threadSlug: current, pending: false };
  } catch (error) {
    if (!(error instanceof AnythingLLMThreadError) || error.status !== 404) throw error;
    return saveNewThread(supabase, session, workspaceSlug, contextMessages, current);
  }
}
