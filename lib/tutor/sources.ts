/**
 * Mise en forme des sources réellement renvoyées par AnythingLLM (jamais fournies par le modèle).
 * La forme exacte d'une source n'est pas garantie : on lit les champs connus avec prudence.
 */
export type DisplaySource = { title: string; excerpt: string };

const EXCERPT_LENGTH = 320;

function fileName(value: string) {
  const last = value.replace(/\\/g, "/").split("/").filter(Boolean).at(-1) ?? value;
  return last.replace(/-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\.json$)/i, "").replace(/\.json$/i, "");
}

export function toDisplaySource(source: unknown, index: number): DisplaySource {
  if (!source || typeof source !== "object") {
    const text = typeof source === "string" ? source : "";
    return { title: `Source ${index + 1}`, excerpt: cleanExcerpt(text) };
  }
  const value = source as Record<string, unknown>;
  const rawTitle = [value.title, value.name, value.docSource, value.chunkSource, value.url]
    .find((candidate): candidate is string => typeof candidate === "string" && candidate.trim().length > 0);
  const rawText = [value.text, value.content, value.chunk]
    .find((candidate): candidate is string => typeof candidate === "string") ?? "";
  return { title: rawTitle ? fileName(rawTitle.trim()) : `Source ${index + 1}`, excerpt: cleanExcerpt(rawText) };
}

/** Retire l'en-tête technique d'AnythingLLM et tronque l'extrait proprement. */
export function cleanExcerpt(text: string, length = EXCERPT_LENGTH) {
  const cleaned = text.replace(/<document_metadata>[\s\S]*?<\/document_metadata>/gi, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length <= length) return cleaned;
  const cut = cleaned.slice(0, length);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > length * 0.6 ? cut.slice(0, lastSpace) : cut) + "…";
}

/** Sources dédoublonnées (même titre et même extrait). */
export function displaySources(sources: unknown[]): DisplaySource[] {
  const seen = new Set<string>();
  return sources.map(toDisplaySource).filter((source) => {
    const key = source.title + "\u0000" + source.excerpt;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
