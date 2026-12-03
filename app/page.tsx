import Link from "next/link";
import { AppShell } from "@/app/ui/AppShell";
import { getAuthenticatedClient } from "@/lib/supabase/auth";

export const dynamic = "force-dynamic";

const statistics = [
  { key: "subjects", label: "Matières", caption: "Vos domaines d’étude", icon: "▤", color: "mint" },
  { key: "chapters", label: "Chapitres", caption: "Notions organisées", icon: "⌁", color: "lilac" },
  { key: "documents", label: "Documents", caption: "Vos supports de cours", icon: "▧", color: "peach" },
  { key: "review_sessions", label: "Séances", caption: "Temps d’apprentissage", icon: "◷", color: "blue" },
] as const;

export default async function DashboardPage() {
  const { supabase } = await getAuthenticatedClient();
  const results = await Promise.all(
    statistics.map(({ key }) => supabase.from(key).select("id", { count: "exact", head: true })),
  );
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
