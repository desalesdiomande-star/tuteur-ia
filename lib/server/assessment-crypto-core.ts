import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export type EncryptedAssessmentPayload = {
  version: 1;
  iv: string;
  tag: string;
  data: string;
};

function deriveKey(secret: string) {
  if ([...secret].length < 32) throw new Error("ASSESSMENT_ENCRYPTION_KEY doit contenir au moins 32 caractères.");
  return createHash("sha256").update(secret).update("assessment-payload-v1").digest();
}

export function encryptPayloadWithKey(value: unknown, secret: string): EncryptedAssessmentPayload {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return { version: 1, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: encrypted.toString("base64") };
}

export function decryptPayloadWithKey<T>(payload: unknown, secret: string): T {
  const key = deriveKey(secret);
  if (!payload || typeof payload !== "object") throw new Error("Les données privées de la question sont absentes.");
  const value = payload as Partial<EncryptedAssessmentPayload>;
  if (value.version !== 1 || !value.iv || !value.tag || !value.data) throw new Error("Les données privées de la question sont invalides.");
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(value.iv, "base64"));
    decipher.setAuthTag(Buffer.from(value.tag, "base64"));
    const plain = Buffer.concat([decipher.update(Buffer.from(value.data, "base64")), decipher.final()]).toString("utf8");
    return JSON.parse(plain) as T;
  } catch {
    throw new Error("Impossible de déchiffrer les données privées avec ASSESSMENT_ENCRYPTION_KEY.");
  }
}
