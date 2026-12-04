import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { loadConceptSubjects } from "@/lib/server/concept-subjects";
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
  const { concepts, subjectNames } = await loadConceptSubjects(supabase, userId, (schedule ?? []).map((row) => row.concept_id));

  const items: PlannedConcept[] = (schedule ?? []).flatMap((row) => {
    const concept = concepts.get(row.concept_id);
    if (!concept) return [];
    return [{
      conceptId: row.concept_id,
      title: concept.title,
      subjectId: concept.subjectId,
      subjectName: concept.subjectId ? subjectNames.get(concept.subjectId) ?? "Matière" : "Sans matière",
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

/** Maîtrise moyenne (concept_progress, calculée par trigger) par matière ; seuls les concepts évalués comptent. */
export async function loadMasteryBySubject(supabase: Supabase, userId: string) {
  const { data: progress, error } = await supabase.from("concept_progress")
    .select("concept_id,mastery_score,assessment_count").eq("user_id", userId).gt("assessment_count", 0);
  if (error) return { error: true as const, subjects: [] };
  const { concepts, subjectNames } = await loadConceptSubjects(supabase, userId, (progress ?? []).map((row) => row.concept_id));
  const totals = new Map<string, { sum: number; count: number }>();
  for (const row of progress ?? []) {
    const subjectId = concepts.get(row.concept_id)?.subjectId;
    if (!subjectId) continue;
    const total = totals.get(subjectId) ?? { sum: 0, count: 0 };
    total.sum += Number(row.mastery_score);
    total.count += 1;
    totals.set(subjectId, total);
  }
  return {
    error: false as const,
    subjects: [...totals].map(([subjectId, total]) => ({
      subjectId,
      name: subjectNames.get(subjectId) ?? "Matière",
      mastery: Math.round((total.sum / total.count) * 10) / 10,
      evaluatedConcepts: total.count,
    })).sort((a, b) => a.mastery - b.mastery),
  };
}
