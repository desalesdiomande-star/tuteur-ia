import assert from "node:assert/strict";
import test from "node:test";
import { cleanExcerpt, displaySources, toDisplaySource } from "../lib/tutor/sources.ts";

test("reads title and text of an AnythingLLM source", () => {
  const source = toDisplaySource({
    title: "custom-documents/cours-biologie.pdf-1b2c3d4e-1111-4222-8333-123456789abc.json",
    text: "<document_metadata>\nsourceDocument: cours\n</document_metadata>\n\nLa  photosynthèse   produit du glucose.",
  }, 0);
  assert.equal(source.title, "cours-biologie.pdf");
  assert.equal(source.excerpt, "La photosynthèse produit du glucose.");
});

test("falls back gracefully on unknown shapes", () => {
  assert.deepEqual(toDisplaySource("texte brut", 1), { title: "Source 2", excerpt: "texte brut" });
  assert.deepEqual(toDisplaySource(null, 0), { title: "Source 1", excerpt: "" });
});

test("truncates long excerpts on a word boundary and deduplicates", () => {
  const long = "mot ".repeat(200);
  const excerpt = cleanExcerpt(long, 50);
  assert.ok(excerpt.endsWith("…"));
  assert.ok(excerpt.length <= 51);
  assert.equal(displaySources([{ title: "a", text: "x" }, { title: "a", text: "x" }, { title: "b", text: "x" }]).length, 2);
});
