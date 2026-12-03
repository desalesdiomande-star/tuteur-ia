import "server-only";

import { z } from "zod";

const anythingConfigSchema = z.object({
  baseUrl: z.url(),
  apiKey: z.string().trim().min(1),
});

export type AnythingLLMStep =
  | "création d’espace"
  | "upload vers AnythingLLM"
  | "ajout à l’espace"
  | "recherche de preuve"
  | "configuration AnythingLLM";

export type AnythingLLMFailureKind = "network" | "http" | "config" | "protocol" | "empty-proof";

export class AnythingLLMFailure extends Error {
  constructor(
    readonly step: AnythingLLMStep,
    readonly kind: AnythingLLMFailureKind,
    readonly httpStatus: number | null,
    readonly responseMessage: string,
  ) {
    super(responseMessage);
    this.name = "AnythingLLMFailure";
  }
}

export function anythingLLMDiagnostic() {
  const baseUrl = process.env.ANYTHINGLLM_BASE_URL?.trim() ?? "";
  const apiKey = process.env.ANYTHINGLLM_API_KEY?.trim() ?? "";
  let host: string | null = null;

  try {
    host = baseUrl ? new URL(baseUrl).hostname : null;
  } catch {
    host = null;
  }

  return {
    baseUrlDefined: Boolean(baseUrl),
    apiKeyDefined: Boolean(apiKey),
    host,
  };
}

function sanitizeMessage(message: string) {
  const baseUrl = process.env.ANYTHINGLLM_BASE_URL?.trim();
  const apiKey = process.env.ANYTHINGLLM_API_KEY?.trim();
  let safe = message;

  if (apiKey) safe = safe.split(apiKey).join("[redacted]");
  if (baseUrl) safe = safe.split(baseUrl).join("[redacted-url]");

  return safe
    .replace(/Bearer\s+[^\s,;"']+/gi, "Bearer [redacted]")
    .replace(/["']?(?:authorization|api[_-]?key|access[_-]?token|secret)["']?\s*[:=]\s*["']?[^\s,;"']+/gi, "[credential redacted]")
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[url]")
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, 300);
}

export function safeAnythingLLMResponseMessage(message: string | null | undefined, fallback: string) {
  return sanitizeMessage(message?.trim() || fallback);
}

function getAnythingLLMConfig(step: AnythingLLMStep) {
  const parsed = anythingConfigSchema.safeParse({
    baseUrl: process.env.ANYTHINGLLM_BASE_URL,
    apiKey: process.env.ANYTHINGLLM_API_KEY,
  });

  if (!parsed.success) {
    throw new AnythingLLMFailure(
      step,
      "config",
      null,
      "La configuration serveur AnythingLLM est manquante ou invalide.",
    );
  }

  return { ...parsed.data, baseUrl: parsed.data.baseUrl.replace(/\/+$/, "") };
}

async function responseErrorMessage(response: Response, apiKey: string, baseUrl: string) {
  let body = "";
  try {
    body = await response.text();
  } catch {
    return "AnythingLLM n’a pas fourni de détail d’erreur.";
  }

  let message = body;
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === "object") {
      const record = parsed as Record<string, unknown>;
      const candidate = record.error ?? record.message ?? record.detail;
      if (typeof candidate === "string") message = candidate;
      else if (candidate && typeof candidate === "object") message = JSON.stringify(candidate);
    }
  } catch {
    // Keep a short plain-text response when the server does not return JSON.
  }

  let safe = message;
  if (apiKey) safe = safe.split(apiKey).join("[redacted]");
  if (baseUrl) safe = safe.split(baseUrl).join("[redacted-url]");
  return sanitizeMessage(safe) || "AnythingLLM n’a pas fourni de détail d’erreur.";
}

export async function anythingRequest(
  path: string,
  init: RequestInit = {},
  timeoutMs = 20_000,
  step: AnythingLLMStep = "upload vers AnythingLLM",
) {
  const { baseUrl, apiKey } = getAnythingLLMConfig(step);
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
      timedOut ? "Délai dépassé lors de la connexion à AnythingLLM." : "Connexion réseau à AnythingLLM impossible.",
    );
  }

  if (!response.ok) {
    const message = await responseErrorMessage(response, apiKey, baseUrl);
    throw new AnythingLLMFailure(step, "http", response.status, message);
  }

  try {
    return await response.json() as unknown;
  } catch {
    throw new AnythingLLMFailure(
      step,
      "protocol",
      response.status,
      "AnythingLLM a renvoyé une réponse JSON invalide.",
    );
  }
}
