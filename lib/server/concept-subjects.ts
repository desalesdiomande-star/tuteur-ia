import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Rattache des concepts à leur matière : par leur chapitre, sinon par un document lié.
 * Retourne aussi les titres des concepts et les noms des matières.
 */
export async function loadConceptSubjects(supabase: Supabase, userId: string, conceptIds: string[]) {
  const ids = [...new Set(conceptIds)];
  if (!ids.length) return { concepts: new Map<string, { title: string; subjectId: string | null }>(), subjectNames: new Map<string, string>() };
  const [{ data: concepts }, { data: links }, { data: chapters }, { data: documents }, { data: subjects }] = await Promise.all([
    supabase.from("concepts").select("id,title,chapter_id").eq("user_id", userId).in("id", ids),
    supabase.from("document_concepts").select("concept_id,document_id").eq("user_id", userId).in("concept_id", ids),
    supabase.from("chapters").select("id,subject_id").eq("user_id", userId),
    supabase.from("documents").select("id,subject_id").eq("user_id", userId),
    supabase.from("subjects").select("id,name").eq("user_id", userId),
  ]);
  const chapterSubject = new Map((chapters ?? []).map((chapter) => [chapter.id as string, chapter.subject_id as string]));
  const documentSubject = new Map((documents ?? []).map((document) => [document.id as string, document.subject_id as string]));
  const result = new Map<string, { title: string; subjectId: string | null }>();
  for (const concept of concepts ?? []) {
    const subjectId = (concept.chapter_id ? chapterSubject.get(concept.chapter_id) : undefined)
      ?? (links ?? []).filter((link) => link.concept_id === concept.id).map((link) => documentSubject.get(link.document_id)).find(Boolean)
      ?? null;
    result.set(concept.id, { title: concept.title, subjectId });
  }
  return { concepts: result, subjectNames: new Map((subjects ?? []).map((subject) => [subject.id as string, subject.name as string])) };
}
