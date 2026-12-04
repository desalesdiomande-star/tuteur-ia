import Link from "next/link";
import { AppShell } from "@/app/ui/AppShell";
import { getAuthenticatedClient } from "@/lib/supabase/auth";
import { ReviewNowButton } from "@/app/ui/ReviewNowButton";
import { loadReviewPlan } from "@/lib/server/review-plan";
import { formatScore } from "@/lib/tutor/memory";

export const dynamic = "force-dynamic";

const statistics = [
  { key: "subjects", label: "Matières", caption: "Vos domaines d’étude", icon: "▤", color: "mint" },
  { key: "chapters", label: "Chapitres", caption: "Notions organisées", icon: "⌁", color: "lilac" },
  { key: "documents", label: "Documents", caption: "Vos supports de cours", icon: "▧", color: "peach" },
  { key: "review_sessions", label: "Séances", caption: "Temps d’apprentissage", icon: "◷", color: "blue" },
] as const;

export default async function DashboardPage() {
  const { supabase, userId } = await getAuthenticatedClient();
  const now = new Date();
  const todayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const [results, plan] = await Promise.all([
    Promise.all(statistics.map(({ key }) => supabase.from(key).select("id", { count: "exact", head: true }))),
    loadReviewPlan(supabase, userId, now),
  ]);
  const hasError = results.some((result) => result.error);

  return (
    <AppShell>
      <div className="page-heading dashboard-heading">
        <div><p className="eyebrow">VOTRE ESPACE</p><h1>Bonjour, prêt à apprendre ?</h1><p className="page-intro">Un petit pas aujourd’hui, de grandes idées demain.</p></div>
        <Link className="button button-primary heading-action" href="/subjects">Explorer mes matières <span aria-hidden="true">→</span></Link>
      </div>

      {hasError ? <div className="notice notice-error" role="alert">Les statistiques n’ont pas pu être chargées. Actualisez la page pour réessayer.</div> : null}

      <section className="stats-grid" aria-label="Statistiques de votre espace">
        {statistics.map((stat, index) => (
          <article className="stat-card" key={stat.key}>
            <div className="stat-card-top"><span className={`stat-icon ${stat.color}`}>{stat.icon}</span><span className="stat-index">0{index + 1}</span></div>
            <p className="stat-count">{results[index]?.error ? "—" : results[index]?.count ?? 0}</p>
            <h2>{stat.label}</h2><p className="stat-caption">{stat.caption}</p>
          </article>
        ))}
      </section>

      <section className="review-panel" aria-labelledby="review-today-title">
        <div className="section-heading"><div><p className="eyebrow">RÉPÉTITION ESPACÉE</p><h2 id="review-today-title">À réviser aujourd’hui</h2></div><span className="count-pill">{plan.error ? "—" : plan.due.length}</span></div>
        {plan.error ? <div className="notice notice-error" role="alert">Le planning de révision n’a pas pu être chargé.</div>
          : plan.dueBySubject.length ? <div className="review-groups">{plan.dueBySubject.map((group) => (
            <article className="review-group" key={group.subjectId}>
              <div className="review-group-heading"><h3>{group.subjectName}</h3><ReviewNowButton subjectId={group.subjectId} conceptIds={group.concepts.map((concept) => concept.conceptId)} /></div>
              <ul>{group.concepts.map((concept) => (
                <li key={concept.conceptId}><span>{concept.title}</span><small>{Date.parse(concept.dueAt) < todayStart ? "En retard" : "Aujourd’hui"}{concept.lastScore !== null ? ` · dernier score ${formatScore(concept.lastScore)} %` : ""}</small></li>
              ))}</ul>
            </article>
          ))}</div>
            : <div className="empty-card compact-empty"><span className="empty-icon" aria-hidden="true">◎</span><h2>Rien à réviser aujourd’hui.</h2><p>Les concepts évalués reviennent ici selon tes résultats : le lendemain après un échec, puis à 3, 7, 14 et 30 jours.</p></div>}

        {!plan.error ? <div className="review-week" aria-label="Planning des 7 prochains jours">
          <h3>7 prochains jours</h3>
          <ol>{plan.days.map((day) => (
            <li key={day.date} className={day.items.length ? "has-items" : undefined}>
              <strong>{new Date(`${day.date}T00:00:00Z`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", timeZone: "UTC" })}</strong>
              {day.items.length ? <span>{day.items.map((item) => item.title).join(", ")}</span> : <span className="review-week-empty">—</span>}
            </li>
          ))}</ol>
        </div> : null}
      </section>

      <section className="welcome-panel">
        <div className="welcome-copy">
          <p className="eyebrow">TUTEUR · ÉDITION CHALLENGE MTN</p>
          <h2>Construisez votre<br />prochaine séance.</h2>
          <p>Organisez vos cours par matière et par chapitre pour retrouver rapidement ce que vous voulez travailler.</p>
          <Link className="text-link" href="/subjects">Voir mes matières <span aria-hidden="true">↗</span></Link>
        </div>
        <div className="welcome-art" aria-hidden="true"><div className="art-sun"/><div className="art-book art-book-back"/><div className="art-book art-book-front"><span/><span/><span/></div><div className="art-sparkle">✳</div><div className="art-orbit"/></div>
      </section>
    </AppShell>
  );
}
