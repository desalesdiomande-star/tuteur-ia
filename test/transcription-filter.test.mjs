import assert from "node:assert/strict";
import test from "node:test";
import { isRejectedTranscription } from "../lib/server/transcription-filter.ts";

test("rejects empty transcription", () => {
  assert.equal(isRejectedTranscription(" … !!! "), true);
});

test("rejects known French Whisper hallucinations after normalization", () => {
  assert.equal(isRejectedTranscription("Sous-titres réalisés par la communauté d'Amara.org."), true);
  assert.equal(isRejectedTranscription("Merci d'avoir regardé !"), true);
});

test("rejects a transcription whose segments all indicate silence", () => {
  assert.equal(isRejectedTranscription("Bonjour à tous", [
    { no_speech_prob: 0.61, avg_logprob: -0.2, text: "Bonjour" },
    { no_speech_prob: 0.9, avg_logprob: -0.3, text: "à tous" },
  ]), true);
});

test("rejects a short, low-confidence Whisper result", () => {
  assert.equal(isRejectedTranscription("Oui", [
    { no_speech_prob: 0.1, avg_logprob: -1.2, text: "Oui" },
  ]), true);
});

test("accepts a clear spoken French sentence", () => {
  assert.equal(isRejectedTranscription("Peux-tu expliquer cette formule ?", [
    { no_speech_prob: 0.02, avg_logprob: -0.2, text: "Peux-tu expliquer cette formule ?" },
  ]), false);
});
