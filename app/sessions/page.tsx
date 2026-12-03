import Link from "next/link";
import { AppShell } from "@/app/ui/AppShell";
import { getAuthenticatedClient } from "@/lib/supabase/auth";

export const dynamic = "force-dynamic";

const modeLabels: Record<string, string> = {
  comprendre: "Comprendre",
  réviser: "Réviser",
  quiz: "Quiz",
  examen: "Examen",
  ciblé: "Ciblé",
};

export default async function SessionsPage() {
  const { supabase, userId } = await getAuthenticatedClient();
  const { data: sessions, error } = await supabase.from("review_sessions")
    .select("id,subject_id,mode,status,started_at,created_at,ended_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  const subjectIds = [...new Set((sessions ?? []).map((session) => session.subject_id).filter((id): id is string => Boolean(id)))];
  const { data: subjects } = subjectIds.length
    ? await supabase.from("subjects").select("id,name").eq("user_id", userId).in("id", subjectIds)
    : { data: [] };
  const subjectNames = new Map((subjects ?? []).map((subject) => [subject.id, subject.name]));

  return (
    <AppShell>
      <div className="page-heading">
        <div><p className="eyebrow">VOTRE APPRENTISSAGE</p><h1>Mes séances</h1><p className="page-intro">Retrouve tes conversations et reprends là où tu en étais.</p></div>
        <Link className="button button-primary heading-action" href="/sessions/new">Nouvelle séance <span aria-hidden="true">+</span></Link>
      </div>

      {error ? <div className="notice notice-error" role="alert">Les séances n’ont pas pu être chargées.</div> : null}
      {!error && sessions?.length ? (
        <div className="session-list">
          {sessions.map((session) => (
            <Link className="session-list-card" href={`/sessions/${session.id}`} key={session.id}>
              <span className={`session-list-mark${session.status === "active" ? " active" : ""}`} aria-hidden="true">◷</span>
              <span className="session-list-main">
                <strong>{subjectNames.get(session.subject_id ?? "") ?? "Matière supprimée"}</strong>
                <small>{modeLabels[session.mode] ?? session.mode} · {new Date(session.started_at ?? session.created_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</small>
              </span>
              <span className={`session-state${session.status === "active" ? " active" : ""}`}>{session.status === "active" ? "En cours" : "Terminée"}</span>
              <span className="session-list-arrow" aria-hidden="true">↗</span>
            </Link>
          ))}
        </div>
      ) : !error ? (
        <div className="empty-card"><span className="empty-icon">◷</span><h2>Aucune séance pour le moment.</h2><p>Commence une séance pour travailler avec ton tuteur.</p><Link className="button button-primary" href="/sessions/new">Nouvelle séance</Link></div>
      ) : null}
    </AppShell>
  );
}
