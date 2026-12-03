import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AppShell } from "@/app/ui/AppShell";
import { ChapterForm, DeleteChapterForm } from "@/app/ui/ChapterForms";
import { DeleteSubjectForm, SubjectForm } from "@/app/ui/SubjectForms";
import { getAuthenticatedClient } from "@/lib/supabase/auth";

export const instant = false;

export default async function SubjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { supabase } = await getAuthenticatedClient();
  const [{ data: subject, error: subjectError }, { data: chapters, error: chaptersError }] = await Promise.all([
    supabase.from("subjects").select("id,name,description,created_at").eq("id", id).maybeSingle(),
    supabase.from("chapters").select("id,title,order_index,created_at").eq("subject_id", id).order("order_index").order("created_at"),
  ]);

  if (subjectError) return <AppShell><div className="notice notice-error">La matière n’a pas pu être chargée.</div></AppShell>;
  if (!subject) notFound();

  return (
    <AppShell>
      <div className="breadcrumb"><Link href="/subjects">Mes matières</Link><span>/</span><span>{subject.name}</span></div>
      <div className="detail-heading">
        <div><p className="eyebrow">MATIÈRE</p><h1>{subject.name}</h1><p className="page-intro">{subject.description || "Ajoutez des chapitres pour structurer cette matière."}</p></div>
        <span className="detail-symbol" aria-hidden="true">✳</span>
      </div>

      <div className="detail-grid">
        <section className="detail-section">
          <div className="section-heading"><div><p className="eyebrow">VOTRE PLAN</p><h2>Chapitres</h2></div><span className="count-pill">{chaptersError ? "—" : chapters?.length ?? 0}</span></div>
          {chaptersError ? <div className="notice notice-error" role="alert">Les chapitres n’ont pas pu être chargés.</div> : chapters?.length ? (
            <div className="chapter-list">
              {chapters.map((chapter) => (
                <article className="chapter-card" key={chapter.id}>
                  <div className="chapter-card-heading"><span className="chapter-order">{String(chapter.order_index).padStart(2, "0")}</span><h3>{chapter.title}</h3></div>
                  <ChapterForm subjectId={subject.id} chapter={chapter} />
                  <DeleteChapterForm id={chapter.id} subjectId={subject.id} />
                </article>
              ))}
            </div>
          ) : !chaptersError ? (
            <div className="empty-card compact-empty"><span className="empty-icon">⌁</span><h2>Pas encore de chapitre.</h2><p>Ajoutez le premier pour découper votre matière en étapes.</p></div>
          ) : null}
          <div className="form-card add-chapter-card"><p className="eyebrow">PROCHAINE ÉTAPE</p><h2>Ajouter un chapitre</h2><ChapterForm subjectId={subject.id} /></div>
        </section>

        <aside className="detail-aside">
          <div className="form-card"><p className="eyebrow">PARAMÈTRES</p><h2>Modifier la matière</h2><SubjectForm subject={subject} /></div>
          <div className="danger-card"><p className="eyebrow">GESTION</p><h2>Supprimer cette matière</h2><p>Les chapitres liés seront également supprimés.</p><DeleteSubjectForm id={subject.id} /></div>
        </aside>
      </div>
    </AppShell>
  );
}
