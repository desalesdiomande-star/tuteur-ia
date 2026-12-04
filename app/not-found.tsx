import Link from "next/link";

export default function NotFound() {
  return (
    <main className="page-error">
      <div className="empty-card">
        <h1>Page introuvable.</h1>
        <p>Cet élément n’existe pas ou a été supprimé.</p>
        <div className="page-error-actions"><Link className="button button-primary" href="/">Tableau de bord</Link></div>
      </div>
    </main>
  );
}
