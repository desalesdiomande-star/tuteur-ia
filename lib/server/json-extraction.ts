import { z } from "zod";

export function extractFirstJsonObject(input: string): string | null {
  let text = input.replace(/<think\b[^>]*>[\s\S]*?(?:<\/think\s*>|$)/gi, "");
  text = text.replace(/\x60{3}(?:json|javascript|js)?\s*/gi, "").replace(/\x60{3}/g, "");
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
      if (depth < 0) return null;
    }
  }
  return null;
}

export function parseModelJson<T>(content: string, schema: z.ZodType<T>): { success: true; data: T } | { success: false; error: string } {
  const object = extractFirstJsonObject(content);
  if (!object) return { success: false, error: "Aucun objet JSON équilibré n’a été trouvé." };
  let value: unknown;
  try { value = JSON.parse(object); }
  catch { return { success: false, error: "L’objet JSON extrait est invalide." }; }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => issue.path.join(".") + ": " + issue.message).join("; ");
    return { success: false, error: (issues || "Structure non valide.").slice(0, 1_000) };
  }
  return { success: true, data: parsed.data };
}
