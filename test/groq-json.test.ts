import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { GroqJsonError, compactPassages, generateGroqJsonWith, reasoningSettings, type GroqDeps } from "../lib/server/groq-json-core.ts";

const schema = z.object({ value: z.number() });

function ok(content: string) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
}
function limited(headers: Record<string, string>) {
  return new Response("{}", { status: 429, headers });
}

/** Faux fetch : renvoie les réponses prévues dans l'ordre et mémorise les corps envoyés. */
function fakeDeps(responses: Response[], overrides: Partial<GroqDeps> = {}) {
  const bodies: Record<string, unknown>[] = [];
  const sleeps: number[] = [];
  const logs: string[] = [];
  const logData: Record<string, unknown>[] = [];
  const deps: GroqDeps = {
    fetch: (async (_url: string, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      const next = responses.shift();
      if (!next) throw new Error("appel inattendu");
      return next;
    }) as typeof fetch,
    sleep: async (milliseconds) => { sleeps.push(milliseconds); },
    apiKey: "test-key",
    model: "qwen/qwen3-32b",
    log: (event, data) => { logs.push(event); logData.push(data); },
    ...overrides,
  };
  return { deps, bodies, sleeps, logs, logData };
}

test("short 429: waits retry-after (plus margin) then succeeds", async () => {
  const { deps, bodies, sleeps, logs } = fakeDeps([limited({ "retry-after": "3", "x-ratelimit-remaining-tokens": "0" }), ok('{"value":1}')]);
  assert.deepEqual(await generateGroqJsonWith("p", schema, { purpose: "question" }, deps), { value: 1 });
  assert.equal(bodies.length, 2);
  assert.deepEqual(sleeps, [3300]);
  assert.deepEqual(logs, ["rate-limit"]);
});

test("observed case: requests/minute 429 with retry-after 2 s is retried automatically", async () => {
  const { deps, sleeps, logData } = fakeDeps([limited({ "retry-after": "2" }), ok('{"value":7}')]);
  assert.deepEqual(await generateGroqJsonWith("p", schema, { purpose: "question" }, deps), { value: 7 });
  assert.deepEqual(sleeps, [2300]);
  assert.equal(logData[0]!.limitType, "requests/minute");
  assert.equal(logData[0]!.retryAfterSeconds, 2);
  assert.equal(logData[0]!.automaticRetry, true);
});

test("a second short 429 in the same call is retried too", async () => {
  const { deps, sleeps } = fakeDeps([limited({ "retry-after": "2" }), limited({ "retry-after": "2" }), ok('{"value":3}')]);
  assert.deepEqual(await generateGroqJsonWith("p", schema, { purpose: "grading" }, deps), { value: 3 });
  assert.deepEqual(sleeps, [2300, 2300]);
});

test("short 429 during the validation re-attempt is still retried", async () => {
  const { deps, sleeps } = fakeDeps([limited({ "retry-after": "2" }), ok("pas du json"), limited({ "retry-after": "2" }), ok('{"value":4}')]);
  assert.deepEqual(await generateGroqJsonWith("p", schema, { purpose: "question" }, deps), { value: 4 });
  assert.deepEqual(sleeps, [2300, 2300]);
});

test("retry budget: after 3 automatic waits, the 4th short 429 is reported with its delay", async () => {
  const { deps, sleeps, logData } = fakeDeps([1, 2, 3, 4].map(() => limited({ "retry-after": "2" })));
  await assert.rejects(generateGroqJsonWith("p", schema, { purpose: "grading" }, deps), (error: unknown) =>
    error instanceof GroqJsonError && error.status === 429 && /2 s/.test(error.message));
  assert.equal(sleeps.length, 3);
  assert.equal(logData.at(-1)!.reason, "retry-budget-exhausted");
});

test("long 429 (> 20 s): no automatic wait, message with the real delay", async () => {
  const { deps, bodies, sleeps } = fakeDeps([limited({ "retry-after": "45", "x-ratelimit-remaining-tokens": "0" })]);
  await assert.rejects(generateGroqJsonWith("p", schema, { purpose: "grading" }, deps), (error: unknown) =>
    error instanceof GroqJsonError && error.status === 429 && error.rateLimit?.type === "tokens/minute" && /45 s/.test(error.message));
  assert.equal(bodies.length, 1);
  assert.deepEqual(sleeps, []);
});

test("daily 429: reports the daily limit and never waits", async () => {
  const { deps, sleeps } = fakeDeps([limited({ "x-ratelimit-remaining-requests": "0", "x-ratelimit-reset-requests": "2h" })]);
  await assert.rejects(generateGroqJsonWith("p", schema, { purpose: "concepts" }, deps), (error: unknown) =>
    error instanceof GroqJsonError && error.rateLimit?.type === "daily" && /Limite journalière/.test(error.message) && /2 h/.test(error.message));
  assert.deepEqual(sleeps, []);
});

test("invalid JSON is retried once with the Zod error, then accepted", async () => {
  const { deps, bodies } = fakeDeps([ok('<think>x</think>```json\n{"value":"un"}\n```'), ok('Voici : {"value": 2} fin')]);
  assert.deepEqual(await generateGroqJsonWith("p", schema, { purpose: "question" }, deps), { value: 2 });
  const secondPrompt = (bodies[1]!.messages as { content: string }[])[1]!.content;
  assert.match(secondPrompt, /validation : value:/);
});

test("invalid JSON twice: clear 502 error", async () => {
  const { deps } = fakeDeps([ok("rien"), ok("{}")]);
  await assert.rejects(generateGroqJsonWith("p", schema, { purpose: "question" }, deps), (error: unknown) =>
    error instanceof GroqJsonError && error.status === 502);
});

test("fallback model is used for questions only, never for grading", async () => {
  const question = fakeDeps([limited({ "retry-after": "60" }), ok('{"value":3}')], { fallbackModel: "llama-3.1-8b-instant" });
  assert.deepEqual(await generateGroqJsonWith("p", schema, { purpose: "question" }, question.deps), { value: 3 });
  assert.equal(question.bodies[1]!.model, "llama-3.1-8b-instant");
  assert.ok(question.logs.includes("fallback"));

  const grading = fakeDeps([limited({ "retry-after": "60" })], { fallbackModel: "llama-3.1-8b-instant" });
  await assert.rejects(generateGroqJsonWith("p", schema, { purpose: "grading" }, grading.deps), GroqJsonError);
  assert.equal(grading.bodies.length, 1);
});

test("sends per-purpose token caps and disables reasoning", async () => {
  const { deps, bodies } = fakeDeps([ok('{"value":1}'), ok('{"value":1}')]);
  await generateGroqJsonWith("p", schema, { purpose: "grading" }, deps);
  await generateGroqJsonWith("p", schema, { purpose: "question", maxCompletionTokens: 650 }, deps);
  assert.equal(bodies[0]!.max_completion_tokens, 800);
  assert.equal(bodies[1]!.max_completion_tokens, 650);
  assert.equal(bodies[0]!.reasoning_effort, "none");
  assert.equal(bodies[0]!.reasoning_format, "hidden");
  assert.deepEqual(reasoningSettings("openai/gpt-oss-20b"), { include_reasoning: false, reasoning_effort: "low" });
  assert.deepEqual(reasoningSettings("llama-3.3-70b-versatile"), {});
});

test("missing configuration fails with 503 without calling Groq", async () => {
  const { deps, bodies } = fakeDeps([], { apiKey: undefined });
  await assert.rejects(generateGroqJsonWith("p", schema, { purpose: "question" }, deps), (error: unknown) =>
    error instanceof GroqJsonError && error.status === 503);
  assert.equal(bodies.length, 0);
});

test("compactPassages keeps at most 4 truncated passages", () => {
  const sources = Array.from({ length: 6 }, (_, index) => ({ title: "doc" + index, text: "x ".repeat(2_000) }));
  const passages = compactPassages(sources);
  assert.equal(passages.length, 4);
  assert.ok(passages.every((passage) => passage.text.length <= 1_200));
  assert.equal(compactPassages(sources, 3).length, 3);
});
