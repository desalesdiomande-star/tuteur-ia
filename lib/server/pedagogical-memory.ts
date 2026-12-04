import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { buildConceptMemory, memoryContext, memoryNeedsRefresh, type MemoryEvaluation, type MemoryItem } from "@/lib/tutor/memory";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Recalcule la mémoire des concepts donnés après une nouvelle évaluation.
 * Ne fait rien pour un concept évalué moins de deux fois ou dont les évaluations n'ont pas changé.
 * Un échec ne doit jamais faire échouer la notation : il est journalisé et ignoré.
 */
export async function refreshConceptMemories(supabase: Supabase, userId: string, conceptIds: string[]) {
  const ids = [...new Set(conceptIds)];
  if (!ids.length) return;
  try {
    const { data: links, error: linksError } = await supabase.from("assessment_concepts")
      .select("concept_id,assessment_id,score").eq("user_id", userId).in("concept_id", ids);
    if (linksError || !links?.length) return;
    const assessmentIds = [...new Set(links.map((link) => link.assessment_id))];
    const [{ data: assessments, error: assessmentsError }, { data: existing }] = await Promise.all([
      supabase.from("assessments").select("id,subject_id,assessed_at,assessment_result")
        .eq("user_id", userId).in("id", assessmentIds).not("assessment_result", "is", null),
      supabase.from("pedagogical_memories").select("concept_id,source_assessment_ids").eq("user_id", userId).in("concept_id", ids),
    ]);
    if (assessmentsError || !assessments) return;
    const byId = new Map(assessments.map((assessment) => [assessment.id, assessment]));
    const stored = new Map((existing ?? []).map((row) => [row.concept_id as string, row.source_assessment_ids as string[]]));

    for (const conceptId of ids) {
      const evaluations: MemoryEvaluation[] = links.filter((link) => link.concept_id === conceptId && byId.has(link.assessment_id)).map((link) => {
        const assessment = byId.get(link.assessment_id)!;
        return {
          assessmentId: assessment.id,
          assessedAt: assessment.assessed_at,
          conceptScore: Number(link.score),
          result: assessment.assessment_result as Record<string, unknown> | null,
        };
      });
      const memory = buildConceptMemory(evaluations);
      if (!memory) continue;
      if (stored.has(conceptId) && !memoryNeedsRefresh(stored.get(conceptId), memory.sourceAssessmentIds)) continue;
      const latest = byId.get(memory.sourceAssessmentIds[0]!);
      const { error } = await supabase.from("pedagogical_memories").upsert({
        user_id: userId,
        concept_id: conceptId,
        subject_id: latest?.subject_id ?? null,
        memory_type: "concept",
        content: memory.content,
        recurring_errors: memory.recurringErrors,
        acquired_points: memory.acquiredPoints,
        source_assessment_ids: memory.sourceAssessmentIds,
        assessment_count: memory.assessmentCount,
        confidence: null,
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id,concept_id" });
      if (error) console.error("[pedagogical-memory] upsert failed", { code: error.code ?? "unknown" });
    }
  } catch (error) {
    console.error("[pedagogical-memory] refresh failed", { message: error instanceof Error ? error.name : "unknown" });
  }
}

/** Contexte compact des mémoires d'une matière (concepts ciblés en priorité), pour réviser et ciblé. */
export async function memoryContextForSubject(supabase: Supabase, userId: string, subjectId: string, preferredConceptIds: string[] = [], limit = 4) {
  const { data: rows } = await supabase.from("pedagogical_memories")
    .select("concept_id,content,recurring_errors,acquired_points,updated_at")
    .eq("user_id", userId).eq("subject_id", subjectId).eq("memory_type", "concept")
    .order("updated_at", { ascending: false }).limit(20);
  if (!rows?.length) return "";
  const preferred = new Set(preferredConceptIds);
  const selected = [...rows].sort((a, b) => Number(preferred.has(b.concept_id as string)) - Number(preferred.has(a.concept_id as string))).slice(0, limit);
  const { data: concepts } = await supabase.from("concepts").select("id,title").eq("user_id", userId)
    .in("id", selected.map((row) => row.concept_id as string));
  const titles = new Map((concepts ?? []).map((concept) => [concept.id, concept.title]));
  return memoryContext(selected.map((row) => ({
    conceptTitle: titles.get(row.concept_id as string) ?? "Concept",
    content: row.content,
    recurringErrors: Array.isArray(row.recurring_errors) ? row.recurring_errors as MemoryItem[] : [],
    acquiredPoints: Array.isArray(row.acquired_points) ? row.acquired_points as MemoryItem[] : [],
  })));
}
