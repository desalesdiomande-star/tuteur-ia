import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const inputSchema = z.object({
  conceptId: z.uuid().nullable().optional(),
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1_000),
  chapterId: z.uuid().nullable(),
  documentIds: z.array(z.uuid()).max(50),
}).strict();

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const subjectId = z.uuid().safeParse((await params).id);
  if (!subjectId.success) return errorResponse("Matière invalide.", 400);
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(claims?.claims?.sub);
  if (authError || !userId.success) return errorResponse("Authentification requise.", 401);
  const input = inputSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return errorResponse("Vérifie le nom, la description, le chapitre et les documents.", 400);
  if (!input.data.chapterId && input.data.documentIds.length === 0) {
    return errorResponse("Rattache le concept à un chapitre ou à au moins un document.", 422);
  }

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
    if (message.includes("CONCEPT_DUPLICATE") || error.code === "23505") return errorResponse("Un concept porte déjà ce nom dans cette matière.", 409);
    if (message.includes("CONCEPT_DOCUMENT_NOT_FOUND")) return errorResponse("Document introuvable ou non disponible dans cette matière.", 404);
    if (message.includes("CONCEPT_CHAPTER_NOT_FOUND")) return errorResponse("Chapitre introuvable dans cette matière.", 404);
    if (message.includes("CONCEPT_SUBJECT_NOT_FOUND")) return errorResponse("Matière introuvable.", 404);
    if (message.includes("CONCEPT_NOT_FOUND")) return errorResponse("Concept introuvable dans cette matière.", 404);
    if (message.includes("CONCEPT_REQUIRES_CHAPTER_OR_DOCUMENT")) return errorResponse("Rattache le concept à un chapitre ou à au moins un document.", 422);
    if (error.code === "42501") return errorResponse("L'enregistrement a été refusé par les règles d'accès.", 403);
    if (error.code === "23503") return errorResponse("Le chapitre ou le document sélectionné est introuvable.", 404);
    return errorResponse("L'enregistrement du concept et de ses liens a échoué. Réessaie.", 500);
  }
  return NextResponse.json({ concept: data }, { status: input.data.conceptId ? 200 : 201, headers: { "Cache-Control": "no-store" } });
}
