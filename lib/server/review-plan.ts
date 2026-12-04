import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { splitSchedule } from "@/lib/tutor/spacing";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type PlannedConcept = {
  conceptId: string;
  title: string;
  subjectId: string | null;
  subjectName: string;
  dueAt: string;
  intervalDays: number;
  lastScore: number | null;
};

/** Planning de révision lu depuis review_schedule (écrit uniquement par la base), rattaché aux matières. */
export async function loadReviewPlan(supabase: Supabase, userId: string, now = new Date()) {
  const horizon = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 8)).toISOString();
  const { data: schedule, error } = await supabase.from("review_schedule")
    .select("concept_id,due_at,interval_days,last_score")
    .eq("user_id", userId).eq("status", "scheduled").lt("due_at", horizon)
    .order("due_at");
  if (error) return { error: true as const, due: [], days: [], dueBySubject: [] };
  const conceptIds = (schedule ?? []).map((row) => row.concept_id);
  if (!conceptIds.length) return { error: false as const, ...splitSchedule<PlannedConcept>([], now), dueBySubject: [] };

  const [{ data: concepts }, { data: links }, { data: chapters }, { data: documents }, { data: subjects }] = await Promise.all([
    supabase.from("concepts").select("id,title,chapter_id").eq("user_id", userId).in("id", conceptIds),
    supabase.from("document_concepts").select("concept_id,document_id").eq("user_id", userId).in("concept_id", conceptIds),
    supabase.from("chapters").select("id,subject_id").eq("user_id", userId),
    supabase.from("documents").select("id,subject_id").eq("user_id", userId),
    supabase.from("subjects").select("id,name").eq("user_id", userId),
  ]);
  const chapterSubject = new Map((chapters ?? []).map((chapter) => [chapter.id, chapter.subject_id as string]));
  const documentSubject = new Map((documents ?? []).map((document) => [document.id, document.subject_id as string]));
  const subjectName = new Map((subjects ?? []).map((subject) => [subject.id, subject.name as string]));
  const conceptById = new Map((concepts ?? []).map((concept) => [concept.id, concept]));

  const items: PlannedConcept[] = (schedule ?? []).flatMap((row) => {
    const concept = conceptById.get(row.concept_id);
    if (!concept) return [];
    const subjectId = (concept.chapter_id ? chapterSubject.get(concept.chapter_id) : undefined)
      ?? (links ?? []).filter((link) => link.concept_id === concept.id).map((link) => documentSubject.get(link.document_id)).find(Boolean)
      ?? null;
    return [{
      conceptId: concept.id,
      title: concept.title,
      subjectId,
      subjectName: subjectId ? subjectName.get(subjectId) ?? "Matière" : "Sans matière",
      dueAt: row.due_at,
      intervalDays: row.interval_days,
      lastScore: row.last_score === null ? null : Number(row.last_score),
    }];
  });
  const { due, days } = splitSchedule(items, now);
  const groups = new Map<string, { subjectId: string; subjectName: string; concepts: PlannedConcept[] }>();
  for (const item of due) {
    if (!item.subjectId) continue;
    const group = groups.get(item.subjectId) ?? { subjectId: item.subjectId, subjectName: item.subjectName, concepts: [] };
    group.concepts.push(item);
    groups.set(item.subjectId, group);
  }
  return { error: false as const, due, days, dueBySubject: [...groups.values()] };
}
