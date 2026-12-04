import assert from "node:assert/strict";
import test from "node:test";
import { canAutoRetry, formatGroqRateLimitError, parseGroqRateLimit, parseRateDuration, parseRetryAfter } from "../lib/server/groq-rate-limit.ts";

test("reads token-minute limits and retry-after headers", () => {
  const limit = parseGroqRateLimit(new Headers({
    "retry-after": "7",
    "x-ratelimit-limit-requests": "14400",
    "x-ratelimit-limit-tokens": "18000",
    "x-ratelimit-remaining-tokens": "0",
    "x-ratelimit-remaining-requests": "28",
    "x-ratelimit-reset-requests": "2m59.56s",
    "x-ratelimit-reset-tokens": "7.66s",
  }));
  assert.equal(limit.type, "tokens/minute");
  assert.equal(limit.retryAfterSeconds, 7);
  assert.equal(limit.limitRequests, 14400);
  assert.equal(limit.limitTokens, 18000);
  assert.equal(formatGroqRateLimitError(limit), "La limite de jetons par minute de Groq est atteinte. Réessaie dans 7 s.");
  assert.equal(canAutoRetry(limit), true);
});

test("identifies the daily request limit from the remaining counter", () => {
  const limit = parseGroqRateLimit(new Headers({
    "x-ratelimit-remaining-requests": "0",
    "x-ratelimit-reset-requests": "45s",
    "x-ratelimit-remaining-tokens": "5000",
    "x-ratelimit-reset-tokens": "1s",
  }));
  assert.equal(limit.type, "daily");
  assert.equal(limit.retryAfterSeconds, 45);
  assert.match(formatGroqRateLimitError(limit), /^Limite journalière Groq atteinte\. Réessaie dans 45 s\.$/);
  assert.equal(canAutoRetry(limit), false);
});

test("both reset headers present and nothing exhausted: classified by retry-after", () => {
  const base = { "x-ratelimit-remaining-requests": "10", "x-ratelimit-remaining-tokens": "900", "x-ratelimit-reset-requests": "3m", "x-ratelimit-reset-tokens": "2s" };
  assert.equal(parseGroqRateLimit(new Headers({ ...base, "retry-after": "12" })).type, "requests/minute");
  const daily = parseGroqRateLimit(new Headers({ ...base, "retry-after": "5400" }));
  assert.equal(daily.type, "daily");
  assert.equal(formatGroqRateLimitError(daily), "Limite journalière Groq atteinte. Réessaie dans 1 h 30 min.");
});

test("parses compound reset intervals without requiring retry-after", () => {
  assert.equal(parseRateDuration("2m59.56s"), 179.56);
  assert.equal(parseRetryAfter("Thu, 01 Jan 1970 00:00:20 GMT", 0), 20);
  const limit = parseGroqRateLimit(new Headers({ "x-ratelimit-reset-requests": "1d" }));
  assert.equal(limit.retryAfterSeconds, 86400);
  assert.equal(limit.type, "daily");
});

test("no usable header: unknown limit, no automatic retry", () => {
  const limit = parseGroqRateLimit(new Headers({}));
  assert.equal(limit.type, "unknown");
  assert.equal(limit.retryAfterSeconds, null);
  assert.equal(canAutoRetry(limit), false);
  assert.equal(formatGroqRateLimitError(limit), "Une limite de débit Groq est atteinte. Réessaie un peu plus tard.");
});
