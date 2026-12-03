import assert from "node:assert/strict";
import test from "node:test";
import { decryptPayloadWithKey, encryptPayloadWithKey } from "../lib/server/assessment-crypto-core.ts";

const encryptionKeyA = "test-assessment-key-for-unit-tests-0001";
const encryptionKeyB = "different-assessment-key-for-tests-0002";

test("assessment payload encryption round-trips", () => {
  const value = { type: "open", rubric: [{ id: "criterion-1", maxPoints: 3 }], answer: "private" };
  const encrypted = encryptPayloadWithKey(value, encryptionKeyA);
  assert.deepEqual(decryptPayloadWithKey(encrypted, encryptionKeyA), value);
});

test("a different assessment key fails decryption cleanly", () => {
  const encrypted = encryptPayloadWithKey({ answer: "private" }, encryptionKeyA);
  assert.throws(
    () => decryptPayloadWithKey(encrypted, encryptionKeyB),
    /Impossible de déchiffrer les données privées avec ASSESSMENT_ENCRYPTION_KEY/,
  );
});
