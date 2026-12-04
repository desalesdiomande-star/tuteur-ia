import assert from "node:assert/strict";
import test from "node:test";
import { RetrievalResponseError, parseVectorSearchResponse, retrievePassagesWith, type RetrievalDeps } from "../lib/anythingllm/retrieval-core.ts";

class HttpError extends Error {
  readonly status: number | null;
  constructor(status: number | null) {
    super("HTTP " + status);
    this.status = status;
  }
}

const vectorPayload = {
  results: [
    { id: "c1", text: "La mitochondrie produit l'ATP.", metadata: { title: "bio.pdf", chunkSource: "bio.pdf", url: "file://bio.pdf" }, distance: 0.4, score: 0.6 },
    { id: "c2", text: "   ", metadata: { title: "vide.pdf" }, score: 0.5 },
    { text: "Sans métadonnées.", score: 0.3 },
  ],
};

function deps(vector: (() => Promise<unknown>)[], chat: (() => Promise<{ sources: unknown[] }>)[] = []) {
  const calls: string[] = [];
  const sleeps: number[] = [];
  const events: string[] = [];
  const value: RetrievalDeps = {
    vectorSearch: () => { calls.push("vector"); const next = vector.shift(); if (!next) throw new Error("appel inattendu"); return next(); },
    chatQuery: () => { calls.push("chat"); const next = chat.shift(); if (!next) throw new Error("appel inattendu"); return next(); },
    statusOf: (error) => error instanceof HttpError ? error.status : null,
    sleep: async (milliseconds) => { sleeps.push(milliseconds); },
    log: (event) => events.push(event),
  };
  return { value, calls, sleeps, events };
}

test("vector-search results become display sources (title + real text), empty chunks dropped", () => {
  const sources = parseVectorSearchResponse(vectorPayload);
  assert.deepEqual(sources, [
    { id: "c1", title: "bio.pdf", text: "La mitochondrie produit l'ATP.", chunkSource: "bio.pdf", url: "file://bio.pdf", score: 0.6 },
    { title: "Document", text: "Sans métadonnées.", score: 0.3 },
  ]);
  assert.deepEqual(parseVectorSearchResponse({ results: [], message: "No embeddings found for this workspace." }), []);
  assert.throws(() => parseVectorSearchResponse({ textResponse: "x" }), RetrievalResponseError);
});

test("vector search is used first and the LLM chat is never called", async () => {
  const d = deps([async () => vectorPayload]);
  const result = await retrievePassagesWith(d.value);
  assert.equal(result.via, "vector-search");
  assert.equal(result.sources.length, 2);
  assert.deepEqual(d.calls, ["vector"]);
});

test("HTTP 500 on vector search is retried, then succeeds", async () => {
  const d = deps([async () => { throw new HttpError(500); }, async () => vectorPayload]);
  const result = await retrievePassagesWith(d.value);
  assert.equal(result.via, "vector-search");
  assert.deepEqual(d.sleeps, [1_500]);
  assert.deepEqual(d.calls, ["vector", "vector"]);
});

test("persistent 503: two retries then the error is reported (no LLM fallback)", async () => {
  const d = deps([1, 2, 3].map(() => async () => { throw new HttpError(503); }));
  await assert.rejects(retrievePassagesWith(d.value), (error: unknown) => error instanceof HttpError && error.status === 503);
  assert.deepEqual(d.sleeps, [1_500, 4_000]);
  assert.deepEqual(d.calls, ["vector", "vector", "vector"]);
});

test("route missing (404): falls back to chat query, which is retried on 500", async () => {
  const d = deps([async () => { throw new HttpError(404); }], [
    async () => { throw new HttpError(500); },
    async () => ({ sources: [{ title: "a.pdf", text: "passage" }] }),
  ]);
  const result = await retrievePassagesWith(d.value);
  assert.equal(result.via, "chat-query");
  assert.deepEqual(d.calls, ["vector", "chat", "chat"]);
  assert.deepEqual(d.sleeps, [1_500]);
  assert.ok(d.events.includes("vector-search-missing"));
});

test("timeout (no HTTP status) and 400 are not retried", async () => {
  const timeout = deps([async () => { throw new HttpError(null); }]);
  await assert.rejects(retrievePassagesWith(timeout.value));
  assert.deepEqual(timeout.sleeps, []);
  const bad = deps([async () => { throw new HttpError(400); }]);
  await assert.rejects(retrievePassagesWith(bad.value), (error: unknown) => error instanceof HttpError && error.status === 400);
  assert.deepEqual(bad.calls, ["vector"]);
});
