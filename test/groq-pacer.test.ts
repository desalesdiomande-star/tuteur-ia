import assert from "node:assert/strict";
import test from "node:test";
import { createGroqPacer } from "../lib/server/groq-pacer.ts";

/** Horloge simulée : sleep avance le temps sans attendre réellement. */
function fakeClock() {
  let now = 0;
  const sleeps: number[] = [];
  return {
    deps: { now: () => now, sleep: async (milliseconds: number) => { sleeps.push(milliseconds); now += milliseconds; } },
    advance: (milliseconds: number) => { now += milliseconds; },
    sleeps,
    get now() { return now; },
  };
}

test("calls of the same user start at least 2.5 s apart and never overlap", async () => {
  const clock = fakeClock();
  const pacer = createGroqPacer(2_500, clock.deps);
  const starts: number[] = [];
  const events: string[] = [];
  const task = (name: string, duration: number) => async () => {
    starts.push(clock.now);
    events.push(name + ":start");
    clock.advance(duration);
    await Promise.resolve();
    events.push(name + ":end");
    return name;
  };
  const results = await Promise.all([pacer.run("u1", task("a", 1_000)), pacer.run("u1", task("b", 4_000)), pacer.run("u1", task("c", 100))]);
  assert.deepEqual(results, ["a", "b", "c"]);
  assert.deepEqual(events, ["a:start", "a:end", "b:start", "b:end", "c:start", "c:end"]);
  assert.deepEqual(starts, [0, 2_500, 6_500]);
  // b a duré 4 s (> 2,5 s) : c part dès la fin de b, sans attente supplémentaire.
  assert.deepEqual(clock.sleeps, [1_500]);
  assert.equal(pacer.pending("u1"), 0);
});

test("different users are not delayed by each other", async () => {
  const clock = fakeClock();
  const pacer = createGroqPacer(2_500, clock.deps);
  await Promise.all([pacer.run("u1", async () => 1), pacer.run("u2", async () => 2)]);
  assert.deepEqual(clock.sleeps, []);
});

test("a failing call releases the queue for the next one", async () => {
  const clock = fakeClock();
  const pacer = createGroqPacer(2_500, clock.deps);
  const first = pacer.run("u1", async () => { throw new Error("429"); });
  const second = pacer.run("u1", async () => "ok");
  await assert.rejects(first, /429/);
  assert.equal(await second, "ok");
  assert.deepEqual(clock.sleeps, [2_500]);
});

test("a call long after the previous one does not wait", async () => {
  const clock = fakeClock();
  const pacer = createGroqPacer(2_500, clock.deps);
  await pacer.run("u1", async () => 1);
  clock.advance(10_000);
  await pacer.run("u1", async () => 2);
  assert.deepEqual(clock.sleeps, []);
});
