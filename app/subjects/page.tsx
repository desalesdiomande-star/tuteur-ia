import Link from "next/link";
import { AppShell } from "@/app/ui/AppShell";
import { AddSubjectDialog } from "@/app/ui/SubjectForms";
import { getAuthenticatedClient } from "@/lib/supabase/auth";

export const dynamic = "force-dynamic";

export default async function SubjectsPage() {
  const { supabase } = await getAuthenticatedClient();
  const { data: subjects, error } = await supabase
    .from("subjects")
    .select("id,name,description,created_at")
    .order("created_at", { ascending: false });

  return (
    <AppShell>
      <div className="page-heading">
        <div><p className="eyebrow">VOTRE PROGRAMME</p><h1>Mes matières</h1><p className="page-intro">Rassemblez vos cours et donnez-leur un peu d’ordre.</p></div>
        <span className="count-pill">{error ? "—" : subjects?.length ?? 0} matière{subjects?.length === 1 ? "" : "s"}</span>
      </div>
      {error ? <div className="notice notice-error" role="alert">Les matières n’ont pas pu être chargées. Réessayez dans un instant.</div> : null}
      <div className="subjects-layout">
        <section className="subject-list" aria-label="Liste des matières">
          {subjects?.length ? subjects.map((subject, index) => (
            <Link className="subject-card" href={`/subjects/${subject.id}`} key={subject.id}>
              <span className={`subject-number subject-tone-${index % 4}`}>{String(index + 1).padStart(2, "0")}</span>
              <span className="subject-card-body"><strong>{subject.name}</strong><span>{subject.description || "Aucune description pour le moment."}</span></span>
              <span className="subject-arrow" aria-hidden="true">↗</span>
            </Link>
          )) : !error ? (
            <div className="empty-card">
              <span className="empty-icon">▤</span><h2>Votre espace est encore vierge.</h2>
              <p>Créez votre première matière pour commencer à organiser vos cours.</p>
              <AddSubjectDialog />
            </div>
          ) : null}
        </section>
        <aside className="form-card">
          <p className="eyebrow">NOUVEAU DÉPART</p><h2>Ajouter une matière</h2>
          <p className="form-card-copy">Commencez par créer un espace pour une matière que vous étudiez.</p>
          <AddSubjectDialog />
        </aside>
      </div>
    </AppShell>
  );
}
