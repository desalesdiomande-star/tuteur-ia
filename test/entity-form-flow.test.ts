import assert from "node:assert/strict";
import test from "node:test";
import { flowReducer, initialFlow, startsSaving, type FlowEvent, type FlowState } from "../app/ui/entity-form-flow.ts";

function run(events: FlowEvent[]) {
  let state: FlowState = initialFlow;
  let saves = 0;
  for (const event of events) {
    const next = flowReducer(state, event);
    if (startsSaving(state, next)) saves += 1;
    state = next;
  }
  return { state, saves };
}

test("edit: submitting the form opens the confirmation and saves nothing", () => {
  const { state, saves } = run([{ type: "open" }, { type: "submit", mode: "edit" }]);
  assert.equal(state.phase, "confirm");
  assert.equal(saves, 0);
});

test("edit: « Annuler » in the confirmation returns to the form without saving; closing saves nothing", () => {
  const cancelled = run([{ type: "open" }, { type: "submit", mode: "edit" }, { type: "cancel-confirm" }]);
  assert.equal(cancelled.state.phase, "form");
  assert.equal(cancelled.saves, 0);
  const closed = run([{ type: "open" }, { type: "submit", mode: "edit" }, { type: "cancel-confirm" }, { type: "close" }]);
  assert.equal(closed.state.phase, "closed");
  assert.equal(closed.saves, 0);
});

test("edit: only « Confirmer » saves, exactly once; success closes and shows a message", () => {
  const { state, saves } = run([{ type: "open" }, { type: "submit", mode: "edit" }, { type: "confirm" }, { type: "confirm" }, { type: "saved", message: "Modifications enregistrées." }]);
  assert.equal(saves, 1);
  assert.deepEqual(state, { phase: "closed", error: "", success: "Modifications enregistrées." });
});

test("edit: a failed save keeps the form open with an explicit error", () => {
  const { state } = run([{ type: "open" }, { type: "submit", mode: "edit" }, { type: "confirm" }, { type: "failed", message: "La matière n’a pas pu être mise à jour." }]);
  assert.equal(state.phase, "form");
  assert.equal(state.error, "La matière n’a pas pu être mise à jour.");
});

test("create: saves directly, no confirmation; the window cannot be closed while saving", () => {
  const { state, saves } = run([{ type: "open" }, { type: "submit", mode: "create" }, { type: "close" }]);
  assert.equal(saves, 1);
  assert.equal(state.phase, "saving");
});

test("a confirmation cannot be triggered without a submitted form", () => {
  assert.equal(run([{ type: "open" }, { type: "confirm" }]).saves, 0);
  assert.equal(run([{ type: "confirm" }]).state.phase, "closed");
});
