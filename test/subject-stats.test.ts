import assert from "node:assert/strict";
import test from "node:test";
import { chapterNumber, computeSubjectStats } from "../lib/tutor/subject-stats.ts";
import { formatScoreOn20 } from "../lib/tutor/score.ts";

test("subject stats: ready documents, chapters, concepts (chapter or document), mastery of evaluated concepts, last session", () => {
  const stats = computeSubjectStats({
    subjectIds: ["s1", "s2"],
    chapters: [{ id: "ch1", subject_id: "s1" }, { id: "ch2", subject_id: "s1" }],
    documents: [{ id: "d1", subject_id: "s1", status: "ready" }, { id: "d2", subject_id: "s1", status: "failed" }],
    concepts: [{ id: "c1", chapter_id: "ch1" }, { id: "c2", chapter_id: null }, { id: "c3", chapter_id: "ch2" }],
    conceptDocuments: [{ concept_id: "c2", document_id: "d1" }, { concept_id: "c1", document_id: "d1" }],
    progress: [{ concept_id: "c1", mastery_score: 80, assessment_count: 2 }, { concept_id: "c2", mastery_score: "50", assessment_count: 1 }, { concept_id: "c3", mastery_score: 0, assessment_count: 0 }],
    sessions: [{ subject_id: "s1", started_at: "2026-12-01T10:00:00Z", created_at: "2026-12-01T09:00:00Z" }, { subject_id: "s1", started_at: null, created_at: "2026-12-03T08:00:00Z" }],
  });
  assert.deepEqual(stats.get("s1"), { readyDocuments: 1, chapters: 2, concepts: 3, masteryPercent: 65, lastSessionAt: "2026-12-03T08:00:00Z" });
  assert.equal(formatScoreOn20(stats.get("s1")!.masteryPercent!), "13/20");
  assert.deepEqual(stats.get("s2"), { readyDocuments: 0, chapters: 0, concepts: 0, masteryPercent: null, lastSessionAt: null });
});

test("chapter numbering starts at 01, two digits, by position", () => {
  assert.deepEqual([0, 1, 9].map(chapterNumber), ["01", "02", "10"]);
});
