import Link from "next/link";
import { AppShell } from "@/app/ui/AppShell";
import { AddSubjectDialog, SubjectActions } from "@/app/ui/SubjectForms";
import { getAuthenticatedClient } from "@/lib/supabase/auth";
import { plural } from "@/lib/tutor/consequences";
import { formatScoreOn20 } from "@/lib/tutor/score";
import { computeSubjectStats } from "@/lib/tutor/subject-stats";

export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });

export default async function SubjectsPage() {
  const { supabase, userId } = await getAuthenticatedClient();
  const [
    { data: subjects, error },
    { data: chapters },
    { data: documents },
    { data: concepts },
    { data: conceptDocuments },
    { data: progress },
    { data: sessions },
    { data: assessments },
  ] = await Promise.all([
    supabase.from("subjects").select("id,name,description,created_at").eq("user_id", userId).order("created_at", { ascending: false }),
    supabase.from("chapters").select("id,subject_id").eq("user_id", userId),
    supabase.from("documents").select("id,subject_id,status").eq("user_id", userId),
    supabase.from("concepts").select("id,chapter_id").eq("user_id", userId),
    supabase.from("document_concepts").select("concept_id,document_id").eq("user_id", userId),
    supabase.from("concept_progress").select("concept_id,mastery_score,assessment_count").eq("user_id", userId),
    supabase.from("review_sessions").select("subject_id,started_at,created_at").eq("user_id", userId),
    supabase.from("assessments").select("subject_id").eq("user_id", userId),
  ]);

  const list = subjects ?? [];
  const stats = computeSubjectStats({
    subjectIds: list.map((subject) => subject.id),
    chapters: chapters ?? [], documents: documents ?? [], concepts: concepts ?? [],
    conceptDocuments: conceptDocuments ?? [], progress: progress ?? [], sessions: sessions ?? [],
  });
  // Comptes des suppressions en cascade (concepts des chapitres seulement, comme la base).
  const chapterSubject = new Map((chapters ?? []).map((chapter) => [chapter.id, chapter.subject_id]));
  const deletionCounts = (subjectId: string) => ({
    chapters: (chapters ?? []).filter((chapter) => chapter.subject_id === subjectId).length,
    concepts: (concepts ?? []).filter((concept) => concept.chapter_id && chapterSubject.get(concept.chapter_id) === subjectId).length,
    documents: (documents ?? []).filter((document) => document.subject_id === subjectId).length,
    sessions: (sessions ?? []).filter((session) => session.subject_id === subjectId).length,
    assessments: (assessments ?? []).filter((assessment) => assessment.subject_id === subjectId).length,
  });

  return (
    <AppShell>
      <div className="page-heading">
        <div><p className="eyebrow">VOTRE PROGRAMME</p><h1>Mes matières</h1><p className="page-intro">Rassemblez vos cours et donnez-leur un peu d’ordre.</p></div>
        <div className="page-heading-actions">
          <span className="count-pill">{error ? "—" : plural(list.length, "matière")}</span>
          <AddSubjectDialog />
        </div>
      </div>
      {error ? <div className="notice notice-error" role="alert">Les matières n’ont pas pu être chargées. Réessayez dans un instant.</div> : null}
      {list.length ? <section className="subject-grid" aria-label="Liste des matières">
        {list.map((subject, index) => {
          const stat = stats.get(subject.id)!;
          return <article className="subject-tile" key={subject.id}>
            <div className="subject-tile-top">
              <span className={`subject-number subject-tone-${index % 4}`} aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              <SubjectActions subject={subject} counts={deletionCounts(subject.id)} className="subject-tile-menu" />
            </div>
            <h2><Link className="subject-tile-link" href={`/subjects/${subject.id}`}>{subject.name}</Link></h2>
            <p className="subject-tile-description">{subject.description || "Aucune description pour le moment."}</p>
            <ul className="subject-tile-stats" aria-label="Contenu de la matière">
              <li><strong>{stat.readyDocuments}</strong> {stat.readyDocuments > 1 ? "documents prêts" : "document prêt"}</li>
              <li><strong>{stat.chapters}</strong> {stat.chapters > 1 ? "chapitres" : "chapitre"}</li>
              <li><strong>{stat.concepts}</strong> {stat.concepts > 1 ? "concepts" : "concept"}</li>
            </ul>
            <div className="subject-tile-footer">
              {stat.masteryPercent !== null ? <span className="subject-tile-mastery">Maîtrise moyenne <strong>{formatScoreOn20(stat.masteryPercent)}</strong></span> : <span>Pas encore évaluée</span>}
              <span>{stat.lastSessionAt ? `Dernière séance : ${dateFormat.format(new Date(stat.lastSessionAt))}` : "Aucune séance"}</span>
            </div>
          </article>;
        })}
      </section> : !error ? (
        <div className="empty-card subjects-empty">
          <span className="empty-icon" aria-hidden="true">▤</span>
          <h2>Aucune matière pour l’instant</h2>
          <p>Une matière regroupe vos cours PDF, vos chapitres et vos séances avec le tuteur.</p>
          <AddSubjectDialog triggerLabel="Créer ma première matière" />
        </div>
      ) : null}
    </AppShell>
  );
}
