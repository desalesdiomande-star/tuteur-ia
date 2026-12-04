import Link from "next/link";
import { SecureContextBanner } from "@/app/ui/SecureContextBanner";
import { signOut } from "@/app/actions/auth";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="app-frame">
      <aside className="sidebar">
        <Link className="brand" href="/" aria-label="Tutorat, tableau de bord">
          <span className="brand-mark">t.</span>
          <span>tuteur<span className="brand-period">.</span></span>
        </Link>
        <p className="challenge-tag"><span /> PROJET DU CHALLENGE MTN</p>
        <p className="nav-caption">ESPACE D’APPRENTISSAGE</p>
        <nav className="main-nav" aria-label="Navigation principale">
          <Link className="nav-link" href="/">
            <span className="nav-icon">⌂</span> Tableau de bord
          </Link>
          <Link className="nav-link" href="/subjects">
            <span className="nav-icon">▤</span> Mes matières
          </Link>
          <Link className="nav-link" href="/sessions">
            <span className="nav-icon">◷</span> Mes séances
          </Link>
          <Link className="nav-link" href="/settings/voice">
            <span className="nav-icon">⚙</span> Confidentialité
          </Link>
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note">
            <span className="note-dot" />
            <div><strong>Votre espace</strong><span>Privé et personnel</span></div>
          </div>
          <Link className="nav-link" href="/set-password"><span className="nav-icon">⌑</span> Mot de passe</Link>
          <form action={signOut}>
            <button className="nav-link nav-button" type="submit"><span className="nav-icon">↗</span> Se déconnecter</button>
          </form>
        </div>
      </aside>
      <div className="main-column">
        <header className="mobile-header">
          <Link className="brand" href="/"><span className="brand-mark">t.</span><span>tuteur<span className="brand-period">.</span></span></Link>
          <span className="mobile-challenge">MTN</span>
          <nav aria-label="Navigation mobile">
            <Link href="/">Accueil</Link>
            <Link href="/subjects">Matières</Link>
            <Link href="/sessions">Séances</Link>
            <Link href="/settings/voice">Paramètres</Link>
            <form action={signOut}><button type="submit" aria-label="Se déconnecter">Sortir</button></form>
          </nav>
        </header>
        <main className="main-content"><SecureContextBanner />{children}</main>
        <footer className="app-footer"><span>Votre apprentissage, à votre rythme.</span><span>Challenge MTN · édition étudiante</span></footer>
      </div>
    </div>
  );
}
