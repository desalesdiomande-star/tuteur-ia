import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AppShell } from "@/app/ui/AppShell";
import { AddChapterDialog, DeleteChapterDialog, EditChapterDialog } from "@/app/ui/ChapterForms";
import { DeleteSubjectDialog, EditSubjectDialog } from "@/app/ui/SubjectForms";
import { UploadPdfDialog } from "@/app/ui/UploadPdfDialog";
import { NewSessionDialog } from "@/app/ui/SessionDialogs";
import { DocumentList } from "@/app/ui/DocumentList";
import { getAuthenticatedClient } from "@/lib/supabase/auth";
import { ConceptManager } from "@/app/ui/ConceptManager";
import { MODE_RULES, isTutorMode } from "@/lib/tutor/modes";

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
    { data: concepts, error: conceptsError },
    { data: conceptLinks, error: conceptLinksError },
    { count: assessmentCount },
  ] = await Promise.all([
    supabase.from("subjects").select("id,name,description,created_at,anythingllm_workspace_slug").eq("id", id).maybeSingle(),
    supabase.from("chapters").select("id,title,order_index,created_at").eq("subject_id", id).order("order_index").order("created_at"),
    supabase.from("documents").select("id,file_name,status,file_size_bytes,created_at,error_message,chapter_id").eq("subject_id", id).order("created_at", { ascending: false }),
    supabase.from("review_sessions").select("id,title,mode,status,started_at,created_at,ended_at").eq("subject_id", id).order("created_at", { ascending: false }),
    supabase.from("concepts").select("id,title,description,chapter_id").eq("user_id", userId).order("order_index").order("created_at"),
    supabase.from("document_concepts").select("concept_id,document_id").eq("user_id", userId),
    supabase.from("assessments").select("id", { count: "exact", head: true }).eq("subject_id", id),
  ]);

  if (subjectError) return <AppShell><div className="notice notice-error">La matière n’a pas pu être chargée.</div></AppShell>;
  if (!subject) notFound();
  const nextChapterOrder = (chapters ?? []).reduce((max, chapter) => Math.max(max, chapter.order_index + 1), 0);
  // Comptes réels pour expliquer les suppressions (clés étrangères ON DELETE CASCADE).
  const chapterIds = new Set((chapters ?? []).map((chapter) => chapter.id));
  const conceptsInChapters = (concepts ?? []).filter((concept) => concept.chapter_id && chapterIds.has(concept.chapter_id));
  const subjectCounts = { chapters: chapters?.length ?? 0, concepts: conceptsInChapters.length, documents: documents?.length ?? 0, sessions: sessions?.length ?? 0, assessments: assessmentCount ?? 0 };
  const chapterCounts = (chapterId: string) => ({
    concepts: conceptsInChapters.filter((concept) => concept.chapter_id === chapterId).length,
    documents: (documents ?? []).filter((document) => document.chapter_id === chapterId).length,
  });

  return (
    <AppShell>
      <div className="breadcrumb"><Link href="/subjects">Mes matières</Link><span>/</span><span>{subject.name}</span></div>
      <div className="detail-heading">
        <div><p className="eyebrow">MATIÈRE</p><h1>{subject.name}</h1><p className="page-intro">{subject.description || "Ajoutez des chapitres pour structurer cette matière."}</p></div>
        <span className="detail-symbol" aria-hidden="true">✳</span>
      </div>

      <section className="documents-panel">
        <div className="section-heading"><div><p className="eyebrow">VOS SUPPORTS</p><h2>Documents PDF <span className="count-pill">{documentsError ? "—" : documents?.length ?? 0}</span></h2></div><div className="section-actions"><UploadPdfDialog subjectId={subject.id} userId={userId} /></div></div>
        <div className="document-list-wrap">
          {documentsError
            ? <div className="notice notice-error" role="alert">Les documents n’ont pas pu être chargés.</div>
            : <DocumentList documents={documents ?? []} subjectId={subject.id} />}
        </div>
      </section>

      <section className="subject-sessions-panel">
        <div className="section-heading"><div><p className="eyebrow">APPRENTISSAGE GUIDÉ</p><h2>Séances</h2></div><div className="section-actions"><Link className="button button-secondary button-small" href={`/subjects/${subject.id}/memory`}>Ma mémoire</Link><NewSessionDialog subjects={[{ id: subject.id, name: subject.name }]} initialSubjectId={subject.id} triggerClassName="button button-primary button-small" /></div></div>
        {sessionsError ? <div className="notice notice-error" role="alert">Les séances n’ont pas pu être chargées.</div>
          : sessions?.length ? <div className="subject-session-list">{sessions.map((session) => (
            <Link className="subject-session-row" href={`/sessions/${session.id}`} key={session.id}>
              <span className="session-list-mark" aria-hidden="true">◷</span>
              <strong>{session.title || (isTutorMode(session.mode) ? MODE_RULES[session.mode].label : session.mode)}</strong>
              <small>{new Date(session.started_at ?? session.created_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</small>
              <span className={`session-state${session.status === "active" ? " active" : ""}`}>{session.status === "active" ? "En cours" : "Terminée"}</span>
            </Link>
          ))}</div>
          : <div className="empty-card compact-empty"><span className="empty-icon">◷</span><h2>Aucune séance pour cette matière.</h2><p>Commence une conversation guidée à partir de tes cours.</p></div>}
      </section>

      {conceptsError || conceptLinksError ? <div className="notice notice-error" role="alert">Les concepts n&apos;ont pas pu être chargés.</div> : <ConceptManager
        subjectId={subject.id}
        userId={userId}
        chapters={(chapters ?? []).map((chapter) => ({ id: chapter.id, title: chapter.title }))}
        documents={(documents ?? []).filter((document) => document.status === "ready").map((document) => ({ id: document.id, file_name: document.file_name }))}
        concepts={(concepts ?? []).filter((concept) => (concept.chapter_id && (chapters ?? []).some((chapter) => chapter.id === concept.chapter_id)) || (conceptLinks ?? []).some((link) => link.concept_id === concept.id && (documents ?? []).some((document) => document.id === link.document_id))).map((concept) => ({ ...concept, documentIds: (conceptLinks ?? []).filter((link) => link.concept_id === concept.id && (documents ?? []).some((document) => document.id === link.document_id)).map((link) => link.document_id) }))}
      />}

      <div className="detail-grid">
        <section className="detail-section">
          <div className="section-heading"><div><p className="eyebrow">VOTRE PLAN</p><h2>Chapitres <span className="count-pill">{chaptersError ? "—" : chapters?.length ?? 0}</span></h2></div><div className="section-actions"><AddChapterDialog subjectId={subject.id} nextOrder={nextChapterOrder} triggerClassName="button button-primary button-small" /></div></div>
          {chaptersError ? <div className="notice notice-error" role="alert">Les chapitres n’ont pas pu être chargés.</div> : chapters?.length ? (
            <div className="chapter-list">
              {chapters.map((chapter) => (
                <article className="chapter-card" key={chapter.id}>
                  <div className="chapter-card-heading"><span className="chapter-order">{String(chapter.order_index).padStart(2, "0")}</span><h3>{chapter.title}</h3></div>
                  <div className="item-actions">
                    <EditChapterDialog subjectId={subject.id} chapter={chapter} />
                    <DeleteChapterDialog subjectId={subject.id} chapter={chapter} counts={chapterCounts(chapter.id)} />
                  </div>
                </article>
              ))}
            </div>
          ) : !chaptersError ? (
            <div className="empty-card compact-empty"><span className="empty-icon">⌁</span><h2>Pas encore de chapitre.</h2><p>Ajoutez le premier pour découper votre matière en étapes.</p></div>
          ) : null}
        </section>

        <aside className="detail-aside">
          <div className="form-card"><p className="eyebrow">PARAMÈTRES</p><h2>Informations de la matière</h2><p className="form-card-copy">Nom et description, modifiables après un récapitulatif des changements.</p><EditSubjectDialog subject={subject} /></div>
          <div className="danger-card"><p className="eyebrow">GESTION</p><h2>Supprimer cette matière</h2><p>Chapitres, documents, séances et évaluations liés seront supprimés. Le nom de la matière vous sera demandé.</p><DeleteSubjectDialog subject={{ id: subject.id, name: subject.name }} counts={subjectCounts} /></div>
        </aside>
      </div>
    </AppShell>
  );
}
