import assert from "node:assert/strict";
import test from "node:test";
import { cleanSpeechText, segmentSpeechText } from "../lib/tutor/speech-text.ts";

test("cleans common Markdown syntax for speech", () => {
  assert.equal(cleanSpeechText("**Bonjour** `x + 1`, puis *continue*."), "Bonjour x + 1, puis continue.");
});

test("splits cleaned text into bounded, nonempty speech chunks", () => {
  const chunks = segmentSpeechText("**Première phrase.** Deuxième phrase ! " + "mot ".repeat(90), 100);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.length <= 100 && chunk.length > 0));
  assert.ok(chunks.every((chunk) => !chunk.includes("**")));
});

test("returns no chunks for text with no speakable content", () => {
  assert.deepEqual(segmentSpeechText("   "), []);
});
