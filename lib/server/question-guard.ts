import { createHash } from "node:crypto";

/**
 * Garde-fous contre les questions répétées (module pur, testable sans réseau).
 * - empreinte : SHA-256 de l'énoncé normalisé (minuscules, sans accents, sans ponctuation, espaces réduits) ;
 * - similarité : Jaccard sur les trigrammes de mots ; au-delà de 0,6 la question est un doublon.
 */
export const SIMILARITY_THRESHOLD = 0.6;
export const RECENT_DAYS = 7;

export function normalizeQuestionText(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr")
    .replace(/[’'`]/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function questionHash(text: string) {
  return createHash("sha256").update(normalizeQuestionText(text), "utf8").digest("hex");
}

/** Trigrammes de mots ; un énoncé de moins de trois mots est comparé mot à mot. */
export function wordShingles(normalized: string, size = 3) {
  const words = normalized.split(" ").filter(Boolean);
  if (words.length < size) return new Set(words);
  const shingles = new Set<string>();
  for (let index = 0; index + size <= words.length; index += 1) shingles.add(words.slice(index, index + size).join(" "));
  return shingles;
}

export function jaccard(a: Set<string>, b: Set<string>) {
  if (!a.size && !b.size) return 1;
  let intersection = 0;
  for (const value of a) if (b.has(value)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

export type PreviousQuestion = { normalized: string; origin: "session" | "recent" };
export type DuplicateMatch = { kind: "exact" | "similar"; similarity: number; origin: PreviousQuestion["origin"] };

/** Renvoie la question déjà posée la plus proche si le candidat est un doublon, sinon null. */
export function findDuplicate(candidate: string, previous: PreviousQuestion[], threshold = SIMILARITY_THRESHOLD): DuplicateMatch | null {
  const normalized = normalizeQuestionText(candidate);
  const shingles = wordShingles(normalized);
  let best: DuplicateMatch | null = null;
  for (const question of previous) {
    const other = normalizeQuestionText(question.normalized);
    if (!other) continue;
    if (other === normalized) return { kind: "exact", similarity: 1, origin: question.origin };
    const similarity = jaccard(shingles, wordShingles(other));
    if (similarity > threshold && (!best || similarity > best.similarity)) best = { kind: "similar", similarity, origin: question.origin };
  }
  return best;
}

/** Clé stable d'un passage : identifiant AnythingLLM, sinon empreinte de son texte. */
export function passageKey(source: unknown) {
  if (source && typeof source === "object") {
    const value = source as Record<string, unknown>;
    if (typeof value.id === "string" && value.id.trim()) return "id:" + value.id.trim();
    const text = [value.text, value.content, value.chunk].find((candidate): candidate is string => typeof candidate === "string") ?? "";
    return "h:" + createHash("sha256").update(normalizeQuestionText(text).slice(0, 600), "utf8").digest("hex").slice(0, 32);
  }
  return "h:" + createHash("sha256").update(normalizeQuestionText(String(source ?? "")).slice(0, 600), "utf8").digest("hex").slice(0, 32);
}

/**
 * Choisit `count` passages jamais utilisés dans la séance (dans l'ordre de pertinence), en sautant
 * les `skip` premiers passages neufs (pour une régénération sur d'autres extraits).
 */
export function pickFreshPassages<T>(sources: T[], usedKeys: Iterable<string>, count = 2, skip = 0) {
  const used = new Set(usedKeys);
  const seen = new Set<string>();
  const fresh: { source: T; key: string }[] = [];
  for (const source of sources) {
    const key = passageKey(source);
    if (used.has(key) || seen.has(key)) continue;
    seen.add(key);
    fresh.push({ source, key });
  }
  const chosen = fresh.slice(skip, skip + count);
  return { passages: chosen.map((item) => item.source), keys: chosen.map((item) => item.key), freshCount: fresh.length };
}
