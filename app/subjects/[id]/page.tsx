import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AppShell } from "@/app/ui/AppShell";
import { ChapterForm, DeleteChapterForm } from "@/app/ui/ChapterForms";
import { DeleteSubjectForm, SubjectForm } from "@/app/ui/SubjectForms";
import { DocumentList } from "@/app/ui/DocumentList";
import { PdfUploader } from "@/app/ui/PdfUploader";
import { getAuthenticatedClient } from "@/lib/supabase/auth";

export const dynamic = "force-dynamic";

export default async function SubjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { supabase, userId } = await getAuthenticatedClient();
  const [
    { data: subject, error: subjectError },
    { data: chapters, error: chaptersError },
    { data: documents, error: documentsError },
    { data: sessions, error: sessionsError },
  ] = await Promise.all([
    supabase.from("subjects").select("id,name,description,created_at,anythingllm_workspace_slug").eq("id", id).maybeSingle(),
    supabase.from("chapters").select("id,title,order_index,created_at").eq("subject_id", id).order("order_index").order("created_at"),
    supabase.from("documents").select("id,file_name,status,file_size_bytes,created_at,error_message").eq("subject_id", id).order("created_at", { ascending: false }),
    supabase.from("review_sessions").select("id,mode,status,started_at,ended_at").eq("subject_id", id).order("started_at", { ascending: false }),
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

      <section className="documents-panel">
        <div className="section-heading"><div><p className="eyebrow">VOS SUPPORTS</p><h2>Documents PDF</h2></div><span className="count-pill">{documentsError ? "—" : documents?.length ?? 0}</span></div>
        <div className="document-upload-layout">
          <div className="document-upload-card"><PdfUploader subjectId={subject.id} userId={userId} /></div>
          <div className="document-list-wrap">
            {documentsError
              ? <div className="notice notice-error" role="alert">Les documents n’ont pas pu être chargés.</div>
              : <DocumentList documents={documents ?? []} subjectId={subject.id} />}
          </div>
        </div>
      </section>

      <section className="subject-sessions-panel">
        <div className="section-heading"><div><p className="eyebrow">APPRENTISSAGE GUIDÉ</p><h2>Séances</h2></div><Link className="button button-secondary" href={`/sessions/new?subject=${subject.id}`}>Nouvelle séance <span aria-hidden="true">+</span></Link></div>
        {sessionsError ? <div className="notice notice-error" role="alert">Les séances n’ont pas pu être chargées.</div>
          : sessions?.length ? <div className="subject-session-list">{sessions.map((session) => (
            <Link className="subject-session-row" href={`/sessions/${session.id}`} key={session.id}>
              <span className="session-list-mark" aria-hidden="true">◷</span>
              <strong>{session.mode}</strong>
              <small>{new Date(session.started_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</small>
              <span className={`session-state${session.status === "active" ? " active" : ""}`}>{session.status === "active" ? "En cours" : "Terminée"}</span>
            </Link>
          ))}</div>
          : <div className="empty-card compact-empty"><span className="empty-icon">◷</span><h2>Aucune séance pour cette matière.</h2><p>Commence une conversation guidée à partir de tes cours.</p></div>}
      </section>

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
