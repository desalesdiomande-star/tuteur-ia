"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Crée une séance ciblée sur les concepts dus d'une matière, puis l'ouvre. */
export function ReviewNowButton({ subjectId, conceptIds }: { subjectId: string; conceptIds: string[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function start() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subjectId, mode: "ciblé", conceptIds: conceptIds.slice(0, 20) }),
        signal: AbortSignal.timeout(135_000),
      });
      const result = await response.json().catch(() => null) as { id?: string; message?: string; error?: string } | null;
      if (!response.ok || !result?.id) {
        setError(result?.message ?? result?.error ?? "La séance n’a pas pu être créée. Réessaie.");
        return;
      }
      router.push(`/sessions/${result.id}`);
    } catch {
      setError("Le délai de création est dépassé. Actualise la page avant de réessayer.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="review-now">
      <button type="button" className="button button-primary" onClick={start} disabled={busy}>
        {busy ? "Préparation…" : "Réviser maintenant"}
      </button>
      {error ? <p className="notice notice-error" role="alert">{error}</p> : null}
    </div>
  );
}
