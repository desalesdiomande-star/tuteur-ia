import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { extractFirstJsonObject, parseModelJson } from "../lib/server/json-extraction.ts";

const schema = z.object({ answer: z.string() });
const valid = '{"answer":"ok"}';

test("extracts pure JSON", () => {
  assert.equal(extractFirstJsonObject(valid), valid);
  assert.deepEqual(parseModelJson(valid, schema), { success: true, data: { answer: "ok" } });
});

test("removes a hidden think block before parsing", () => {
  assert.equal(extractFirstJsonObject("<think>private reasoning</think>" + valid), valid);
});

test("removes fenced JSON markers", () => {
  const fence = String.fromCharCode(96).repeat(3);
  assert.equal(extractFirstJsonObject(fence + "json\n" + valid + "\n" + fence), valid);
});

test("extracts the first balanced object from surrounding prose", () => {
  assert.equal(extractFirstJsonObject("Voici le résultat : " + valid + " Merci."), valid);
});

test("rejects malformed or truncated JSON", () => {
  assert.equal(extractFirstJsonObject('{"answer":"unfinished"'), null);
  assert.equal(parseModelJson("texte sans objet", schema).success, false);
});
