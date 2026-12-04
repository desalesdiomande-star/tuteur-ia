import { z } from "zod";

/**
 * Recherche de passages dans un espace AnythingLLM, sans appel au LLM.
 * Route utilisée : POST /api/v1/workspace/{slug}/vector-search (présente depuis AnythingLLM v1.20.0,
 * cf. server/swagger/openapi.json du tag v1.20.0) : calcul de l'embedding de la requête + recherche de
 * similarité, aucune génération. Corps : { query, topN?, scoreThreshold? } ; réponse : { results: [...] }.
 * Si l'instance ne connaît pas la route (404), repli sur l'ancien chat en mode « query » (qui, lui, appelle le LLM).
 */
export const RETRIEVAL_TOP_N = 4;
/** Attentes avant les nouveaux essais sur erreur transitoire (500/502/503/504). */
export const RETRIEVAL_RETRY_DELAYS_MS = [1_500, 4_000] as const;
const TRANSIENT_STATUSES = new Set([500, 502, 503, 504]);

const vectorSearchResponseSchema = z.object({
  results: z.array(z.object({
    id: z.string().optional(),
    text: z.string(),
    metadata: z.object({
      title: z.string().nullish(),
      url: z.string().nullish(),
      docSource: z.string().nullish(),
      chunkSource: z.string().nullish(),
      published: z.string().nullish(),
    }).passthrough().nullish(),
    score: z.number().nullish(),
    distance: z.number().nullish(),
  }).passthrough()),
  message: z.string().optional(),
}).passthrough();

export type RetrievedSource = {
  id?: string;
  title: string;
  text: string;
  chunkSource?: string;
  docSource?: string;
  url?: string;
  score?: number;
};

export class RetrievalResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetrievalResponseError";
  }
}

/** Valide la réponse de vector-search et la met au format des sources affichées (titre + texte). */
export function parseVectorSearchResponse(raw: unknown): RetrievedSource[] {
  const parsed = vectorSearchResponseSchema.safeParse(raw);
  if (!parsed.success) throw new RetrievalResponseError("Réponse inattendue de la recherche vectorielle : champ results invalide.");
  return parsed.data.results
    .filter((result) => result.text.trim().length > 0)
    .map((result) => {
      const metadata = result.metadata ?? {};
      const source: RetrievedSource = { title: metadata.title?.trim() || metadata.chunkSource?.trim() || "Document", text: result.text };
      if (result.id) source.id = result.id;
      if (metadata.chunkSource) source.chunkSource = metadata.chunkSource;
      if (metadata.docSource) source.docSource = metadata.docSource;
      if (metadata.url) source.url = metadata.url;
      if (typeof result.score === "number") source.score = result.score;
      return source;
    });
}

export type RetrievalDeps = {
  vectorSearch: () => Promise<unknown>;
  chatQuery: () => Promise<{ sources: unknown[] }>;
  /** Statut HTTP d'une erreur (null pour un délai dépassé ou un réseau injoignable). */
  statusOf: (error: unknown) => number | null;
  sleep: (milliseconds: number) => Promise<void>;
  log?: (event: string, data: Record<string, unknown>) => void;
};

async function withRetries<T>(label: string, operation: () => Promise<T>, deps: RetrievalDeps): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const status = deps.statusOf(error);
      const delay = RETRIEVAL_RETRY_DELAYS_MS[attempt];
      if (status === null || !TRANSIENT_STATUSES.has(status) || delay === undefined) throw error;
      deps.log?.("retry", { route: label, status, attempt: attempt + 1, delayMs: delay });
      await deps.sleep(delay);
    }
  }
}

export async function retrievePassagesWith(deps: RetrievalDeps): Promise<{ sources: unknown[]; via: "vector-search" | "chat-query" }> {
  try {
    const raw = await withRetries("vector-search", deps.vectorSearch, deps);
    return { sources: parseVectorSearchResponse(raw), via: "vector-search" };
  } catch (error) {
    if (deps.statusOf(error) !== 404) throw error;
    deps.log?.("vector-search-missing", { fallback: "chat-query" });
  }
  const result = await withRetries("chat-query", deps.chatQuery, deps);
  return { sources: result.sources, via: "chat-query" };
}
