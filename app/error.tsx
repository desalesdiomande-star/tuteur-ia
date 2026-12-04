"use client";

import Link from "next/link";

/** Erreur inattendue d'une page : message clair, sans détail technique, avec un nouvel essai. */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;
  return (
    <main className="page-error">
      <div className="empty-card">
        <h1>Cette page n’a pas pu s’afficher.</h1>
        <p>Tes données sont enregistrées. Réessaie ; si le problème persiste, reviens au tableau de bord.</p>
        <div className="page-error-actions">
          <button type="button" className="button button-primary" onClick={() => retry()}>Réessayer</button>
          <Link className="button button-secondary" href="/">Tableau de bord</Link>
        </div>
        {digest ? <small>Référence : {digest}</small> : null}
      </div>
    </main>
  );
}
