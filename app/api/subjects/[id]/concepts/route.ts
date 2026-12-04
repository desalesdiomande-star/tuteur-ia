import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { apiError, localRateLimitError } from "@/lib/server/api-error";
import { consumeRouteAttempt } from "@/lib/server/rate-limit";

const inputSchema = z.object({
  conceptId: z.uuid().nullable().optional(),
  title: z.string().trim().min(1, "Donne un nom au concept.").max(160, "Le nom du concept dépasse 160 caractères."),
  description: z.string().trim().max(1_000, "La description dépasse 1 000 caractères."),
  chapterId: z.uuid("Le chapitre choisi est invalide.").nullable(),
  documentIds: z.array(z.uuid("Un document choisi est invalide.")).max(50, "50 documents au maximum."),
}).strict();

/** Codes d'erreur levés par la fonction SQL save_concept_with_documents → message précis. */
const RPC_ERRORS: [string, string, number, string?][] = [
  ["CONCEPT_DUPLICATE", "Un concept porte déjà ce nom dans cette matière.", 409, "title"],
  ["CONCEPT_DOCUMENT_NOT_FOUND", "Un document choisi est introuvable ou pas encore prêt dans cette matière.", 404, "documentIds"],
  ["CONCEPT_CHAPTER_NOT_FOUND", "Le chapitre choisi n’appartient pas à cette matière.", 404, "chapterId"],
  ["CONCEPT_SUBJECT_NOT_FOUND", "Matière introuvable.", 404],
  ["CONCEPT_NOT_FOUND", "Concept introuvable dans cette matière.", 404],
  ["CONCEPT_REQUIRES_CHAPTER_OR_DOCUMENT", "Rattache le concept à un chapitre ou à au moins un document.", 422, "chapterId"],
  ["CONCEPT_TITLE_INVALID", "Le nom du concept doit compter entre 1 et 160 caractères.", 422, "title"],
  ["CONCEPT_DESCRIPTION_INVALID", "La description dépasse 1 000 caractères.", 422, "description"],
  ["CONCEPT_AUTH_REQUIRED", "Authentification requise.", 401],
];

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const subjectId = z.uuid().safeParse((await params).id);
  if (!subjectId.success) return apiError("validation", "Matière invalide.", 400);
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(claims?.claims?.sub);
  if (authError || !userId.success) return apiError("auth", "Authentification requise.", 401);
  const limit = consumeRouteAttempt("concept-save", userId.data);
  if (!limit.allowed) return localRateLimitError("rate-limit", "Trop d’enregistrements en peu de temps. Réessaie dans une minute.", limit.retryAfterSeconds);
  const input = inputSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) {
    const field = input.error.issues[0]?.path[0];
    return apiError("validation", input.error.issues[0]?.message ?? "Vérifie le nom, la description, le chapitre et les documents.", 400, typeof field === "string" ? { field } : {});
  }
  if (!input.data.chapterId && input.data.documentIds.length === 0) {
    return apiError("validation", "Rattache le concept à un chapitre ou à au moins un document.", 422, { field: "chapterId" });
  }

  // Concept et liens documents enregistrés en une seule transaction (fonction SQL, droits de l'utilisateur).
  const { data, error } = await supabase.rpc("save_concept_with_documents", {
    p_subject_id: subjectId.data,
    p_concept_id: input.data.conceptId ?? null,
    p_title: input.data.title,
    p_description: input.data.description || null,
    p_chapter_id: input.data.chapterId,
    p_document_ids: input.data.documentIds,
  });
  if (error) {
    console.error("[concept-save] Supabase RPC failed", { code: error.code ?? "unknown" });
    const message = error.message ?? "";
    const known = RPC_ERRORS.find(([code]) => message.includes(code));
    if (known) return apiError("save", known[1], known[2], known[3] ? { field: known[3] } : {});
    if (error.code === "23505") return apiError("save", "Un concept porte déjà ce nom dans cette matière.", 409, { field: "title" });
    if (error.code === "42501") return apiError("save", "L’enregistrement a été refusé par les règles d’accès.", 403);
    if (error.code === "23503") return apiError("save", "Le chapitre ou le document sélectionné est introuvable.", 404);
    return apiError("save", "L’enregistrement du concept et de ses liens a échoué. Réessaie.", 500);
  }
  return NextResponse.json({ concept: data }, { status: input.data.conceptId ? 200 : 201, headers: { "Cache-Control": "no-store" } });
}
