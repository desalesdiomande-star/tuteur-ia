import assert from "node:assert/strict";
import test from "node:test";
import { formatGroqRateLimitError, parseGroqRateLimit, parseRateDuration, parseRetryAfter } from "../lib/server/groq-rate-limit.ts";

test("reads token-minute limits and retry-after headers", () => {
  const limit = parseGroqRateLimit(new Headers({
    "retry-after": "7",
    "x-ratelimit-limit-requests": "14400",
    "x-ratelimit-limit-tokens": "18000",
    "x-ratelimit-remaining-tokens": "0",
    "x-ratelimit-remaining-requests": "28",
    "x-ratelimit-reset-tokens": "7.66s",
  }));
  assert.equal(limit.type, "tokens/minute");
  assert.equal(limit.retryAfterSeconds, 7);
  assert.equal(limit.limitRequests, 14400);
  assert.equal(limit.limitTokens, 18000);
  assert.equal(formatGroqRateLimitError(limit), "La limite de jetons par minute Groq est atteinte. Réessaie dans 7 s.");
});

test("identifies daily request limits when the rate-limit headers provide the reset", () => {
  const limit = parseGroqRateLimit(new Headers({
    "x-ratelimit-remaining-requests": "0",
    "x-ratelimit-reset-requests": "45s",
    "x-ratelimit-remaining-tokens": "5000",
  }));
  assert.equal(limit.type, "requests/day");
  assert.equal(limit.retryAfterSeconds, 45);
  assert.match(formatGroqRateLimitError(limit), /limite quotidienne.*45 s/);
});

test("parses compound reset intervals without requiring retry-after", () => {
  assert.equal(parseRateDuration("2m59.56s"), 179.56);
  assert.equal(parseRetryAfter("Thu, 01 Jan 1970 00:00:20 GMT", 0), 20);
  const limit = parseGroqRateLimit(new Headers({ "x-ratelimit-reset-requests": "1d" }));
  assert.equal(limit.retryAfterSeconds, 86400);
});
