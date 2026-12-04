import "server-only";

import { z } from "zod";
import { RETRIEVAL_TOP_N, RetrievalResponseError, retrievePassagesWith } from "@/lib/anythingllm/retrieval-core";

const configSchema = z.object({
  baseUrl: z.url(),
  apiKey: z.string().trim().min(1),
});

export type ThreadStep = "création du fil" | "lecture du fil" | "envoi du message" | "réinjection du contexte" | "recherche des passages";

export class AnythingLLMThreadError extends Error {
  constructor(
    readonly step: ThreadStep,
    readonly status: number | null,
    readonly kind: "network" | "http" | "config" | "response",
    message: string,
  ) {
    super(message);
    this.name = "AnythingLLMThreadError";
  }
}

export class AnythingLLMFailure extends Error {
  constructor(
    readonly step: string,
    readonly kind: "network" | "http" | "config" | "protocol" | "empty-proof",
    readonly httpStatus: number | null,
    readonly responseMessage: string,
  ) {
    super(responseMessage);
    this.name = "AnythingLLMFailure";
  }
}

const threadCreatedSchema = z.object({
  thread: z.object({ slug: z.string().trim().min(1) }).passthrough(),
}).passthrough();

const threadChatSchema = z.object({
  textResponse: z.string().trim().min(1),
  sources: z.array(z.unknown()).optional().default([]),
}).passthrough();

const historySchema = z.union([
  z.array(z.unknown()),
  z.record(z.string(), z.unknown()),
]);

function findUnexpectedSourceField(value: unknown, insideSources = false): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const unexpected = findUnexpectedSourceField(item, insideSources);
      if (unexpected) return unexpected;
    }
    return null;
  }
  if (!value || typeof value !== "object") return null;

  for (const [key, item] of Object.entries(value)) {
    if (!insideSources && /source|citation|reference/i.test(key) && key !== "sources") return key;
    const unexpected = findUnexpectedSourceField(item, insideSources || key === "sources");
    if (unexpected) return unexpected;
  }
  return null;
}

function config() {
  const parsed = configSchema.safeParse({
    baseUrl: process.env.ANYTHINGLLM_BASE_URL,
    apiKey: process.env.ANYTHINGLLM_API_KEY,
  });
  if (!parsed.success) {
    throw new AnythingLLMThreadError("création du fil", null, "config", "La configuration serveur AnythingLLM est absente ou invalide.");
  }
  return { baseUrl: parsed.data.baseUrl.replace(/\/+$/, ""), apiKey: parsed.data.apiKey };
}

function safeErrorText(body: string, apiKey: string, baseUrl: string) {
  let text = body;
  if (apiKey) text = text.split(apiKey).join("[masqué]");
  if (baseUrl) text = text.split(baseUrl).join("[URL masquée]");
  return text
    .replace(/Bearer\s+[^\s,;"']+/gi, "Bearer [masqué]")
    .replace(/["']?(?:authorization|api[_-]?key|access[_-]?token|secret)["']?\s*[:=]\s*["']?[^\s,;"']+/gi, "[identifiant masqué]")
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[URL masquée]")
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, 300);
}

export function safeAnythingLLMResponseMessage(message: string | null | undefined, fallback: string) {
  const { baseUrl, apiKey } = secretValues();
  return safeErrorText(message?.trim() || fallback, apiKey, baseUrl).slice(0, 300);
}

function secretValues() {
  return {
    baseUrl: process.env.ANYTHINGLLM_BASE_URL?.trim() ?? "",
    apiKey: process.env.ANYTHINGLLM_API_KEY?.trim() ?? "",
  };
}

export function anythingLLMDiagnostic() {
  const { baseUrl, apiKey } = secretValues();
  let host: string | null = null;
  try {
    host = baseUrl ? new URL(baseUrl).hostname : null;
  } catch {
    host = null;
  }
  return { baseUrlDefined: Boolean(baseUrl), apiKeyDefined: Boolean(apiKey), host };
}

export async function anythingRequest(path: string, init: RequestInit = {}, timeoutMs = 20_000, step = "appel AnythingLLM") {
  const values = secretValues();
  const parsedConfig = configSchema.safeParse(values);
  if (!parsedConfig.success) {
    throw new AnythingLLMFailure(step, "config", null, "La configuration serveur AnythingLLM est absente ou invalide.");
  }
  const baseUrl = parsedConfig.data.baseUrl.replace(/\/+$/, "");
  const apiKey = parsedConfig.data.apiKey;
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${apiKey}`);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api${normalizedPath}`, {
      ...init,
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw new AnythingLLMFailure(
      step,
      "network",
      null,
      timedOut ? "Le délai AnythingLLM a expiré." : "Le service AnythingLLM est injoignable.",
    );
  }

  if (!response.ok) {
    let body = "AnythingLLM n’a pas fourni de détail d’erreur.";
    try {
      const raw = await response.text();
      let candidate = raw;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          const record = parsed as Record<string, unknown>;
          if (typeof record.error === "string") candidate = record.error;
          else if (typeof record.message === "string") candidate = record.message;
        }
      } catch {
        // Une réponse texte reste exploitable après masquage.
      }
      body = safeErrorText(candidate, apiKey, baseUrl) || body;
    } catch {
      // Le statut HTTP reste suffisant pour le diagnostic.
    }
    throw new AnythingLLMFailure(step, "http", response.status, body);
  }

  try {
    return await response.json() as unknown;
  } catch {
    throw new AnythingLLMFailure(step, "protocol", response.status, "AnythingLLM a renvoyé un JSON invalide.");
  }
}

async function request(path: string, method: "GET" | "POST", body: unknown, timeoutMs: number, step: ThreadStep) {
  const { baseUrl, apiKey } = config();
  const headers = new Headers({ Authorization: `Bearer ${apiKey}` });
  if (body !== undefined) headers.set("Content-Type", "application/json");

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/v1${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw new AnythingLLMThreadError(
      step,
      null,
      "network",
      timedOut ? "Le délai d’attente AnythingLLM a expiré." : "L’instance AnythingLLM est injoignable.",
    );
  }

  if (!response.ok) {
    let detail = "Aucun détail fourni par l’instance.";
    try {
      const raw = await response.text();
      let candidate = raw;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          const object = parsed as Record<string, unknown>;
          if (typeof object.error === "string") candidate = object.error;
          else if (typeof object.message === "string") candidate = object.message;
        }
      } catch {
        // Une réponse texte est également acceptée pour le message d’erreur.
      }
      detail = safeErrorText(candidate, apiKey, baseUrl) || detail;
    } catch {
      // Le statut HTTP reste disponible même si le corps d’erreur est illisible.
    }
    throw new AnythingLLMThreadError(step, response.status, "http", detail);
  }

  try {
    return await response.json() as unknown;
  } catch {
    throw new AnythingLLMThreadError(step, response.status, "response", "AnythingLLM a renvoyé un JSON invalide.");
  }
}

async function withTransientRetries<T>(step: ThreadStep, operation: () => Promise<T>): Promise<T> {
  const delays = [5_000, 15_000];
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const retryable = error instanceof AnythingLLMThreadError
        && error.kind === "http"
        && (error.status === 502 || error.status === 503 || error.status === 504);
      if (!retryable || attempt >= delays.length) {
        if (error instanceof AnythingLLMThreadError && error.step !== step) {
          throw new AnythingLLMThreadError(step, error.status, error.kind, error.message);
        }
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]!));
    }
  }
}

function pathPart(value: string) {
  return encodeURIComponent(value);
}

export async function createThread(workspaceSlug: string) {
  const step: ThreadStep = "création du fil";
  const raw = await withTransientRetries(step, () => request(
    `/workspace/${pathPart(workspaceSlug)}/thread/new`,
    "POST",
    {},
    12_000,
    step,
  ));
  const parsed = threadCreatedSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AnythingLLMThreadError(step, 200, "response", "Réponse inattendue à l’étape « création du fil » : le champ thread.slug est absent ou invalide.");
  }
  return parsed.data.thread.slug;
}

export async function chatThread(workspaceSlug: string, threadSlug: string, message: string, step: ThreadStep = "envoi du message") {
  const raw = await withTransientRetries(step, () => request(
    `/workspace/${pathPart(workspaceSlug)}/thread/${pathPart(threadSlug)}/chat`,
    "POST",
    { message, mode: "chat" },
    step === "réinjection du contexte" ? 25_000 : 45_000,
    step,
  ));
  const parsed = threadChatSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => issue.path.join(".") || "réponse").join(", ");
    throw new AnythingLLMThreadError(step, 200, "response", `Réponse inattendue à l’étape « ${step} » (HTTP 200) : champ texte invalide ou manquant${issues ? ` (${issues})` : ""}.`);
  }
  const unexpectedSourceField = findUnexpectedSourceField(raw);
  if (unexpectedSourceField) {
    throw new AnythingLLMThreadError(
      step,
      200,
      "response",
      `Réponse inattendue à l’étape « ${step} » (HTTP 200) : champ de sources « ${unexpectedSourceField} » non reconnu.`,
    );
  }
  return parsed.data;
}

export async function getThreadChats(workspaceSlug: string, threadSlug: string) {
  const step: ThreadStep = "lecture du fil";
  const raw = await withTransientRetries(step, () => request(
    `/workspace/${pathPart(workspaceSlug)}/thread/${pathPart(threadSlug)}/chats`,
    "GET",
    undefined,
    15_000,
    step,
  ));
  const parsed = historySchema.safeParse(raw);
  if (!parsed.success) {
    throw new AnythingLLMThreadError(step, 200, "response", "Réponse inattendue à l’étape « lecture du fil » (HTTP 200) : historique JSON invalide.");
  }
  return parsed.data;
}

/** Ancien mode de recherche (chat « query ») : appelle le LLM de l'espace. Utilisé seulement en repli. */
async function chatQueryWorkspace(workspaceSlug: string, message: string) {
  const step: ThreadStep = "recherche des passages";
  const raw = await request(
    "/workspace/" + pathPart(workspaceSlug) + "/chat",
    "POST",
    { message, mode: "query", sessionId: "tuteur-retrieval-" + crypto.randomUUID() },
    45_000,
    step,
  );
  const parsed = threadChatSchema.safeParse(raw);
  if (!parsed.success) throw new AnythingLLMThreadError(step, 200, "response", "Réponse inattendue : le résultat de recherche est invalide.");
  const unexpected = findUnexpectedSourceField(raw);
  if (unexpected) throw new AnythingLLMThreadError(step, 200, "response", "Champ de source non reconnu : " + unexpected);
  return parsed.data;
}

/**
 * Passages les plus proches de `query` dans l'espace, via la recherche vectorielle (aucun appel au LLM).
 * Repli sur le chat en mode « query » si la route vector-search est absente (404) de l'instance.
 * Réessais courts sur 500/502/503/504 ; les sources renvoyées sont celles réellement retrouvées.
 */
export async function retrievePassages(workspaceSlug: string, query: string, topN = RETRIEVAL_TOP_N) {
  const step: ThreadStep = "recherche des passages";
  try {
    return await retrievePassagesWith({
      vectorSearch: () => request("/workspace/" + pathPart(workspaceSlug) + "/vector-search", "POST", { query, topN }, 20_000, step),
      chatQuery: () => chatQueryWorkspace(workspaceSlug, query),
      statusOf: (error) => error instanceof AnythingLLMThreadError && error.kind === "http" ? error.status : null,
      sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
      log: (event, data) => console.error("[anythingllm-retrieval] " + event, data),
    });
  } catch (error) {
    if (error instanceof RetrievalResponseError) throw new AnythingLLMThreadError(step, 200, "response", error.message);
    throw error;
  }
}

export type AnythingLLMErrorCategory = "timeout" | "unreachable" | "unavailable" | "rate-limit" | "config" | "response" | "other";

/**
 * Classe une erreur AnythingLLM pour des messages distincts :
 * délai dépassé, instance injoignable, instance indisponible (500/502/503/504), limite du LLM (429).
 */
export function classifyAnythingLLMError(error: unknown): AnythingLLMErrorCategory {
  if (!(error instanceof AnythingLLMThreadError)) return "other";
  if (error.kind === "network") return error.message.includes("délai") ? "timeout" : "unreachable";
  if (error.kind === "config") return "config";
  if (error.kind === "response") return "response";
  if (error.status === 429) return "rate-limit";
  if (error.status !== null && error.status >= 500) return "unavailable";
  return "other";
}

/** Étape JSON et statut HTTP à renvoyer pour une erreur AnythingLLM. */
export function anythingLLMErrorResponseInfo(error: unknown): { step: string; status: number } {
  switch (classifyAnythingLLMError(error)) {
    case "timeout": return { step: "anythingllm-timeout", status: 504 };
    case "unreachable": return { step: "anythingllm-unreachable", status: 503 };
    case "unavailable": return { step: "anythingllm-unavailable", status: 503 };
    case "rate-limit": return { step: "anythingllm-rate-limit", status: 429 };
    case "config": return { step: "config", status: 503 };
    default: return { step: "anythingllm-error", status: 502 };
  }
}

export function userFacingThreadError(error: unknown) {
  if (!(error instanceof AnythingLLMThreadError)) {
    return "La séance n’a pas pu être traitée. Réessaie ; ton message est conservé.";
  }
  const keepsMessage = error.step === "envoi du message" || error.step === "réinjection du contexte";
  const kept = keepsMessage ? " Ton message est conservé ;" : "";
  const where = `à l’étape « ${error.step} »`;
  switch (classifyAnythingLLMError(error)) {
    case "timeout":
      return `Délai dépassé : AnythingLLM n’a pas répondu à temps ${where}.${kept} Réessaie dans un instant.`;
    case "unreachable":
      return `AnythingLLM est injoignable ${where} (instance arrêtée ou réseau).${kept} Réessaie dans un instant.`;
    case "unavailable":
      return `AnythingLLM est indisponible ${where} (HTTP ${error.status}).${kept} Réessaie dans un instant.`;
    case "rate-limit":
      return `Le modèle utilisé par AnythingLLM a atteint sa limite de débit (HTTP 429) ${where}, sans délai indiqué.${kept} Attends une minute puis réessaie.`;
    case "config":
      return "La configuration serveur du tuteur est indisponible.";
    case "response":
      return `${error.message} Vérifie les champs de réponse dans /api/docs.`;
    default:
      return `Erreur AnythingLLM ${where}${error.status === null ? "" : ` (HTTP ${error.status})`}.${kept} Réessaie.`;
  }
}
