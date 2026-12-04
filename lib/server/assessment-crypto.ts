import "server-only";
import { decryptPayloadWithKey, encryptPayloadWithKey } from "@/lib/server/assessment-crypto-core";

function requiredEncryptionKey() {
  const source = process.env.ASSESSMENT_ENCRYPTION_KEY;
  if (!source) throw new Error("La variable serveur ASSESSMENT_ENCRYPTION_KEY est obligatoire.");
  if ([...source].length < 32) throw new Error("La variable serveur ASSESSMENT_ENCRYPTION_KEY doit contenir au moins 32 caractères.");
  return source;
}

export function encryptAssessmentPayload(value: unknown) {
  return encryptPayloadWithKey(value, requiredEncryptionKey());
}

export function decryptAssessmentPayload<T>(payload: unknown): T {
  return decryptPayloadWithKey<T>(payload, requiredEncryptionKey());
}
