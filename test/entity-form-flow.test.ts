import assert from "node:assert/strict";
import test from "node:test";
import { NO_CHANGE_MESSAGE, diffSnapshots, displayValue, flowReducer, initialFlow, startsSaving, type FlowEvent, type FlowState } from "../app/ui/entity-form-flow.ts";
import { chapterDeletionConsequences, conceptDeletionConsequences, subjectDeletionConsequences } from "../lib/tutor/consequences.ts";
import { zodFieldErrors } from "../lib/forms/field-errors.ts";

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

const editSubmit: FlowEvent = { type: "submit", mode: "edit", changeCount: 1 };

test("edit: submitting with changes opens the recap of changes and saves nothing", () => {
  const { state, saves } = run([{ type: "open" }, editSubmit]);
  assert.equal(state.phase, "review");
  assert.equal(saves, 0);
});

test("edit: submitting with no change does not open the recap and saves nothing", () => {
  const { state, saves } = run([{ type: "open" }, { type: "submit", mode: "edit", changeCount: 0 }]);
  assert.equal(state.phase, "form");
  assert.equal(state.error, NO_CHANGE_MESSAGE);
  assert.equal(saves, 0);
});

test("edit: « Revenir » returns to the form without saving", () => {
  const { state, saves } = run([{ type: "open" }, editSubmit, { type: "back" }]);
  assert.equal(state.phase, "form");
  assert.equal(saves, 0);
});

test("edit: only « Confirmer » saves, exactly once; success closes everything", () => {
  const { state, saves } = run([{ type: "open" }, editSubmit, { type: "confirm" }, { type: "confirm" }, { type: "saved" }]);
  assert.equal(saves, 1);
  assert.deepEqual(state, initialFlow);
});

test("a failed save keeps the form open with the error under the field concerned", () => {
  const { state } = run([{ type: "open" }, editSubmit, { type: "confirm" }, { type: "failed", message: "Un concept porte déjà ce nom.", fieldErrors: { title: "Un concept porte déjà ce nom." } }]);
  assert.equal(state.phase, "form");
  assert.deepEqual(state.fieldErrors, { title: "Un concept porte déjà ce nom." });
});

test("closing with unsaved changes asks « Abandonner les modifications ? »; without changes it closes", () => {
  const dirty = run([{ type: "open" }, { type: "request-close", dirty: true }]);
  assert.equal(dirty.state.phase, "discard");
  assert.equal(run([{ type: "open" }, { type: "request-close", dirty: true }, { type: "discard-cancel" }]).state.phase, "form");
  assert.equal(run([{ type: "open" }, { type: "request-close", dirty: true }, { type: "discard-confirm" }]).state.phase, "closed");
  assert.equal(run([{ type: "open" }, { type: "request-close", dirty: false }]).state.phase, "closed");
  assert.equal(dirty.saves, 0);
});

test("create: saves directly; the window cannot be closed during the save (no double send)", () => {
  const { state, saves } = run([{ type: "open" }, { type: "submit", mode: "create", changeCount: 2 }, { type: "request-close", dirty: true }, { type: "submit", mode: "create", changeCount: 2 }]);
  assert.equal(saves, 1);
  assert.equal(state.phase, "saving");
});

test("a confirmation cannot be triggered without a reviewed form", () => {
  assert.equal(run([{ type: "open" }, { type: "confirm" }]).saves, 0);
  assert.equal(run([{ type: "confirm" }]).state.phase, "closed");
});

test("diff lists only modified fields, old → new, ignoring surrounding spaces", () => {
  const before = { name: { label: "Nom", value: "Biologie" }, description: { label: "Description", value: "" }, chapterId: { label: "Chapitre", value: "La cellule" } };
  const after = { name: { label: "Nom", value: " Biologie " }, description: { label: "Description", value: "Cours de L1" }, chapterId: { label: "Chapitre", value: "" } };
  assert.deepEqual(diffSnapshots(before, after), [
    { name: "description", label: "Description", before: "", after: "Cours de L1" },
    { name: "chapterId", label: "Chapitre", before: "La cellule", after: "" },
  ]);
  assert.equal(displayValue(""), "(vide)");
});

test("deletion consequences use the real counts and correct agreement", () => {
  assert.deepEqual(subjectDeletionConsequences({ chapters: 3, concepts: 12, documents: 0, sessions: 0, assessments: 0 }).slice(0, 1), ["3 chapitres et 12 concepts liés seront supprimés."]);
  assert.match(subjectDeletionConsequences({ chapters: 0, concepts: 0, documents: 0, sessions: 1, assessments: 4 }).join(" "), /1 séance liée sera supprimée\. 4 évaluations/);
  assert.equal(chapterDeletionConsequences({ concepts: 1, documents: 0 })[0], "1 concept rattaché à ce chapitre sera supprimé.");
  assert.equal(chapterDeletionConsequences({ concepts: 2, documents: 1 })[0], "2 concepts et 1 document PDF rattachés à ce chapitre seront supprimés.");
  assert.match(conceptDeletionConsequences({ documents: 2 })[0]!, /2 documents/);
});

test("Zod issues map to the field concerned", () => {
  const result = zodFieldErrors([{ path: ["name"], message: "Le nom de la matière est obligatoire." }, { path: ["name"], message: "autre" }, { path: [], message: "global" }]);
  assert.deepEqual(result, { error: "Le nom de la matière est obligatoire.", fieldErrors: { name: "Le nom de la matière est obligatoire." } });
});
