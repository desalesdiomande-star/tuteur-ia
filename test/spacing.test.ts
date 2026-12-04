import assert from "node:assert/strict";
import test from "node:test";
import { computeReviewInterval, scheduleFromHistory, splitSchedule } from "../lib/tutor/spacing.ts";

test("interval follows the lab rule (same cases as the SQL function)", () => {
  assert.equal(computeReviewInterval(59.9, 5, 0), 1);
  assert.equal(computeReviewInterval(60, 1, 0), 1);
  assert.equal(computeReviewInterval(80, 2, 0), 3);
  assert.equal(computeReviewInterval(80, 3, 0), 7);
  assert.equal(computeReviewInterval(80, 4, 0), 14);
  assert.equal(computeReviewInterval(80, 5, 1), 30);
  assert.equal(computeReviewInterval(80, 9, 2), 3);
  assert.equal(computeReviewInterval(100, 2, 2), 3);
});

test("schedule from history counts consecutive successes from the latest", () => {
  const schedule = scheduleFromHistory([
    { score: 40, assessedAt: "2026-12-01T09:00:00Z" },
    { score: 70, assessedAt: "2026-12-02T09:00:00Z" },
    { score: 90, assessedAt: "2026-12-03T18:30:00Z" },
  ])!;
  assert.equal(schedule.consecutiveSuccesses, 2);
  assert.equal(schedule.recentFailures, 1);
  assert.equal(schedule.intervalDays, 3);
  assert.equal(schedule.dueAt, "2026-12-06T00:00:00.000Z");
  assert.equal(scheduleFromHistory([]), null);
});

test("two failures among the last three cap the interval", () => {
  const schedule = scheduleFromHistory([
    { score: 0, assessedAt: "2026-12-01T00:00:00Z" },
    { score: 10, assessedAt: "2026-12-02T00:00:00Z" },
    { score: 100, assessedAt: "2026-12-03T00:00:00Z" },
  ])!;
  assert.equal(schedule.intervalDays, 1);
  assert.equal(schedule.recentFailures, 2);
});

test("split schedule into due today and next 7 days", () => {
  const now = new Date("2026-12-04T15:00:00Z");
  const { due, days } = splitSchedule([
    { conceptId: "late", dueAt: "2026-12-02T00:00:00Z" },
    { conceptId: "today", dueAt: "2026-12-04T00:00:00Z" },
    { conceptId: "tomorrow", dueAt: "2026-12-05T00:00:00Z" },
    { conceptId: "week", dueAt: "2026-12-11T00:00:00Z" },
    { conceptId: "later", dueAt: "2026-12-12T00:00:00Z" },
  ], now);
  assert.deepEqual(due.map((item) => item.conceptId), ["late", "today"]);
  assert.equal(days.length, 7);
  assert.equal(days[0]!.date, "2026-12-05");
  assert.deepEqual(days[0]!.items.map((item) => item.conceptId), ["tomorrow"]);
  assert.deepEqual(days[6]!.items.map((item) => item.conceptId), ["week"]);
});
