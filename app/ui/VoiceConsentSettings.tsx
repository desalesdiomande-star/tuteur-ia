"use client";

import { useEffect, useState } from "react";

export function VoiceConsentSettings() {
  const [consent, setConsent] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/profile/voice-consent", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as { consent?: boolean; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Réglage indisponible.");
        if (!cancelled) setConsent(result.consent === true);
      })
      .catch((error: unknown) => {
        if (!cancelled) setMessage(error instanceof Error ? error.message : "Le réglage n’a pas pu être lu.");
      });
    return () => { cancelled = true; };
  }, []);

  async function update(nextConsent: boolean) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/profile/voice-consent", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consent: nextConsent }),
      });
      const result = await response.json() as { consent?: boolean; error?: string };
      if (!response.ok || result.consent !== nextConsent) throw new Error(result.error ?? "Le réglage n’a pas pu être modifié.");
      setConsent(nextConsent);
      setMessage(nextConsent ? "La transcription vocale est autorisée." : "Ton accord a été révoqué.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Le réglage n’a pas pu être modifié.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card voice-settings-card">
      <div>
        <span className="eyebrow">CONFIDENTIALITÉ</span>
        <h2>Transcription vocale</h2>
        <p>Quand tu utilises le micro, l’audio est envoyé à Groq pour être transcrit, puis supprimé. Aucun enregistrement n’est conservé dans l’application.</p>
      </div>
      {consent === null ? <p role="status">{message || "Chargement du réglage…"}</p> : (
        <div className="voice-settings-action">
          <span>{consent ? "Accord donné" : "Accord non donné"}</span>
          <button className={`button ${consent ? "button-secondary" : "button-primary"}`} type="button" disabled={busy} onClick={() => void update(!consent)}>
            {busy ? "Enregistrement…" : consent ? "Révoquer mon accord" : "Autoriser la transcription"}
          </button>
        </div>
      )}
      {message && consent !== null ? <p className="voice-settings-message" role="status">{message}</p> : null}
    </section>
  );
}
