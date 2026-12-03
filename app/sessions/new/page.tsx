import Link from "next/link";
import { AppShell } from "@/app/ui/AppShell";
import { NewSessionForm } from "@/app/ui/NewSessionForm";
import { getAuthenticatedClient } from "@/lib/supabase/auth";
import { z } from "zod";

export const dynamic = "force-dynamic";

export default async function NewSessionPage({ searchParams }: { searchParams: Promise<{ subject?: string }> }) {
  const { supabase } = await getAuthenticatedClient();
  const [{ data: subjects, error }, query] = await Promise.all([
    supabase.from("subjects").select("id,name").order("name"),
    searchParams,
  ]);
  const requestedSubject = z.uuid().safeParse(query.subject);
  const initialSubjectId = requestedSubject.success && subjects?.some((subject) => subject.id === requestedSubject.data)
    ? requestedSubject.data
    : "";

  return (
    <AppShell>
      <div className="breadcrumb"><Link href="/sessions">Mes séances</Link><span>/</span><span>Nouvelle séance</span></div>
      <div className="page-heading">
        <div><p className="eyebrow">APPRENTISSAGE GUIDÉ</p><h1>Nouvelle séance</h1><p className="page-intro">Choisis une matière et une façon de travailler.</p></div>
      </div>
      {error ? <div className="notice notice-error" role="alert">Les matières n’ont pas pu être chargées.</div>
        : subjects?.length ? <section className="form-card session-create-card"><NewSessionForm subjects={subjects} initialSubjectId={initialSubjectId} /></section>
          : <div className="empty-card"><span className="empty-icon">▤</span><h2>Crée d’abord une matière.</h2><p>Une séance est liée à une matière et à son espace de cours.</p><Link className="button button-primary" href="/subjects">Voir mes matières</Link></div>}
    </AppShell>
  );
}
