import assert from "node:assert/strict";
import test from "node:test";
import { parseTutorMarkdown } from "../lib/tutor/markdown.ts";

test("parses emphasis, inline code, and list blocks", () => {
  const blocks = parseTutorMarkdown("**Important**: `x + 1`\n\n- Premier\n- Deuxième");
  assert.equal(blocks[0]?.type, "paragraph");
  assert.equal(blocks[1]?.type, "list");
  if (blocks[0]?.type === "paragraph") {
    assert.deepEqual(blocks[0].content.map((node) => node.type), ["strong", "text", "code"]);
  }
  if (blocks[1]?.type === "list") assert.equal(blocks[1].items.length, 2);
});

test("keeps raw HTML as text and rejects unsafe link protocols", () => {
  const blocks = parseTutorMarkdown("<script>alert(1)</script> [lien](javascript:alert(1))");
  assert.equal(blocks[0]?.type, "paragraph");
  if (blocks[0]?.type === "paragraph") {
    assert.ok(blocks[0].content.every((node) => node.type !== "link"));
    assert.ok(blocks[0].content.some((node) => node.text.includes("<script>")));
  }
});
