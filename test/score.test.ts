import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { formatScoreOn20, scoreOn20, speakScoresOn20, spokenScoreOn20 } from "../lib/tutor/score.ts";
import { cleanSpeechText } from "../lib/tutor/speech-text.ts";

test("formatScoreOn20: half-point rounding and French decimal comma", () => {
  assert.equal(formatScoreOn20(0), "0/20");
  assert.equal(scoreOn20(59), 12); // 11,8 → 12
  assert.equal(formatScoreOn20(59), "12/20");
  assert.equal(formatScoreOn20(100), "20/20");
  assert.equal(formatScoreOn20(62.5), "12,5/20");
  assert.equal(formatScoreOn20(61), "12/20"); // 12,2 → 12
  assert.equal(formatScoreOn20(64), "13/20"); // 12,8 → 13
  assert.equal(formatScoreOn20(-5), "0/20");
  assert.equal(formatScoreOn20(140), "20/20");
  assert.equal(formatScoreOn20(Number.NaN), "0/20");
});

test("spoken score: « 12,5 sur 20 »", () => {
  assert.equal(spokenScoreOn20(62.5), "12,5 sur 20");
  assert.equal(speakScoresOn20("Ta note : 12,5/20, bravo."), "Ta note : 12,5 sur 20, bravo.");
  assert.equal(cleanSpeechText("**Note : 8/20**"), "Note : 8 sur 20");
});

/** Non-régression : aucun affichage « /100 » ni « x % » de note ne doit subsister dans l'interface. */
function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

test("no score is displayed out of 100 or as a percentage anywhere in app/ or lib/", () => {
  const offenders: string[] = [];
  for (const file of [...sourceFiles("app"), ...sourceFiles("lib")]) {
    readFileSync(file, "utf8").split("\n").forEach((line, index) => {
      if (/\/100\b/.test(line) || /\}\s%/.test(line)) offenders.push(`${file}:${index + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(offenders, []);
});
