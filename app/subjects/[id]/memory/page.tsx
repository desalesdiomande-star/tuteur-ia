import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AppShell } from "@/app/ui/AppShell";
import { SubmitButton } from "@/app/ui/SubmitButton";
import { deleteMemory } from "@/app/actions/memories";
import { getAuthenticatedClient } from "@/lib/supabase/auth";
import { refreshStaleMemories } from "@/lib/server/pedagogical-memory";
import { MIN_EVALUATIONS_FOR_MEMORY, type MemoryItem } from "@/lib/tutor/memory";

export const dynamic = "force-dynamic";

const items = (value: unknown) => (Array.isArray(value) ? value as MemoryItem[] : []);
const formatDate = (value: string) => new Date(value).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

export default async function SubjectMemoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { supabase, userId } = await getAuthenticatedClient();
  const loadMemories = () => supabase.from("pedagogical_memories")
    .select("id,concept_id,content,recurring_errors,acquired_points,assessment_count,updated_at")
    .eq("user_id", userId).eq("subject_id", id).eq("memory_type", "concept")
    .order("updated_at", { ascending: false });
  const [{ data: subject, error: subjectError }, firstLoad] = await Promise.all([
    supabase.from("subjects").select("id,name").eq("id", id).eq("user_id", userId).maybeSingle(),
    loadMemories(),
  ]);
  // Mémoires enregistrées avant l'affichage sur 20 : recalculées une fois au nouveau format.
  const { data: memories, error: memoriesError } = await refreshStaleMemories(supabase, userId, firstLoad.data ?? []) ? await loadMemories() : firstLoad;
  if (subjectError) return <AppShell><div className="notice notice-error" role="alert">La matière n’a pas pu être chargée.</div></AppShell>;
  if (!subject) notFound();
  const conceptIds = (memories ?? []).map((memory) => memory.concept_id).filter((value): value is string => Boolean(value));
  const { data: concepts } = conceptIds.length
    ? await supabase.from("concepts").select("id,title").eq("user_id", userId).in("id", conceptIds)
    : { data: [] as { id: string; title: string }[] };
  const titles = new Map((concepts ?? []).map((concept) => [concept.id, concept.title]));

  return (
    <AppShell>
      <div className="breadcrumb"><Link href="/subjects">Mes matières</Link><span>/</span><Link href={`/subjects/${subject.id}`}>{subject.name}</Link><span>/</span><span>Ma mémoire</span></div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">MÉMOIRE PÉDAGOGIQUE</p>
          <h1>Ma mémoire · {subject.name}</h1>
          <p className="page-intro">Faits observés dans tes évaluations, concept par concept, à partir de {MIN_EVALUATIONS_FOR_MEMORY} évaluations. Le tuteur s’en sert en mode Réviser et Ciblé.</p>
        </div>
      </div>

      {memoriesError ? <div className="notice notice-error" role="alert">La mémoire n’a pas pu être chargée. Actualise la page.</div>
        : !memories?.length ? <div className="empty-card"><span className="empty-icon" aria-hidden="true">◎</span><h2>Aucune mémoire pour l’instant.</h2><p>Une mémoire apparaît pour un concept dès qu’il a été évalué au moins {MIN_EVALUATIONS_FOR_MEMORY} fois (quiz, révision, examen).</p></div>
          : <div className="memory-list">{memories.map((memory) => {
            const errors = items(memory.recurring_errors);
            const acquired = items(memory.acquired_points);
            return <article className="memory-card" key={memory.id}>
              <div className="memory-card-heading">
                <div><h2>{titles.get(memory.concept_id ?? "") ?? "Concept supprimé"}</h2><p>{memory.content}</p></div>
                <form action={deleteMemory}>
                  <input type="hidden" name="memoryId" value={memory.id} />
                  <input type="hidden" name="subjectId" value={subject.id} />
                  <SubmitButton secondary pendingLabel="Suppression…">Supprimer</SubmitButton>
                </form>
              </div>
              <div className="memory-columns">
                <section><h3>Erreurs observées</h3>{errors.length ? <ul>{errors.map((item, index) => <li key={index}>{item.text}<small> · évaluation du {formatDate(item.assessedAt)}</small></li>)}</ul> : <p className="memory-empty">Aucune erreur relevée.</p>}</section>
                <section><h3>Points acquis</h3>{acquired.length ? <ul>{acquired.map((item, index) => <li key={index}>{item.text}<small> · évaluation du {formatDate(item.assessedAt)}</small></li>)}</ul> : <p className="memory-empty">Aucun point acquis relevé.</p>}</section>
              </div>
              <small className="memory-meta">{memory.assessment_count} évaluations · mise à jour le {formatDate(memory.updated_at)} · une mémoire supprimée est recalculée après la prochaine évaluation du concept.</small>
            </article>;
          })}</div>}
    </AppShell>
  );
}
