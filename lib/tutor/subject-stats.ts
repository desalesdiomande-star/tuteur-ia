/**
 * Statistiques d'une matière pour la page « Mes matières » (pur, testable).
 * Concepts d'une matière : ceux de ses chapitres, ou liés à l'un de ses documents (même règle que la page matière).
 * Maîtrise moyenne : moyenne des maîtrises (0–100) des concepts déjà évalués, null si aucun.
 */
export type SubjectStats = { readyDocuments: number; chapters: number; concepts: number; masteryPercent: number | null; lastSessionAt: string | null };

export function computeSubjectStats(input: {
  subjectIds: string[];
  chapters: { id: string; subject_id: string }[];
  documents: { id: string; subject_id: string; status: string }[];
  concepts: { id: string; chapter_id: string | null }[];
  conceptDocuments: { concept_id: string; document_id: string }[];
  progress: { concept_id: string; mastery_score: number | string; assessment_count: number }[];
  sessions: { subject_id: string | null; started_at: string | null; created_at: string }[];
}): Map<string, SubjectStats> {
  const chapterSubject = new Map(input.chapters.map((chapter) => [chapter.id, chapter.subject_id]));
  const documentSubject = new Map(input.documents.map((document) => [document.id, document.subject_id]));
  const mastery = new Map(input.progress.filter((row) => row.assessment_count > 0).map((row) => [row.concept_id, Number(row.mastery_score)]));

  const conceptsBySubject = new Map<string, Set<string>>();
  const add = (subjectId: string | undefined, conceptId: string) => {
    if (!subjectId) return;
    const set = conceptsBySubject.get(subjectId) ?? new Set<string>();
    set.add(conceptId);
    conceptsBySubject.set(subjectId, set);
  };
  for (const concept of input.concepts) if (concept.chapter_id) add(chapterSubject.get(concept.chapter_id), concept.id);
  for (const link of input.conceptDocuments) add(documentSubject.get(link.document_id), link.concept_id);

  const stats = new Map<string, SubjectStats>();
  for (const subjectId of input.subjectIds) {
    const concepts = [...(conceptsBySubject.get(subjectId) ?? [])];
    const scores = concepts.map((id) => mastery.get(id)).filter((value): value is number => value !== undefined && Number.isFinite(value));
    const last = input.sessions
      .filter((session) => session.subject_id === subjectId)
      .map((session) => session.started_at ?? session.created_at)
      .sort()
      .at(-1) ?? null;
    stats.set(subjectId, {
      readyDocuments: input.documents.filter((document) => document.subject_id === subjectId && document.status === "ready").length,
      chapters: input.chapters.filter((chapter) => chapter.subject_id === subjectId).length,
      concepts: concepts.length,
      masteryPercent: scores.length ? scores.reduce((sum, value) => sum + value, 0) / scores.length : null,
      lastSessionAt: last,
    });
  }
  return stats;
}

/** Numéro d'affichage d'un chapitre : position dans l'ordre, à partir de 01, sur deux chiffres. */
export function chapterNumber(position: number) {
  return String(position + 1).padStart(2, "0");
}
