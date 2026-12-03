"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { VoiceDictation } from "@/app/ui/VoiceDictation";

export type SessionChatMessage = {
  id: string;
  sequence_no: number;
  role: "user" | "assistant";
  content: string;
  sources: unknown[];
  created_at: string;
  client_message_id: string;
};

type PendingMessage = { clientMessageId: string; message: string };

function lastUnansweredMessage(messages: SessionChatMessage[]): PendingMessage | null {
  const last = messages.at(-1);
  return last?.role === "user" ? { clientMessageId: last.client_message_id, message: last.content } : null;
}

export function SessionChat({
  sessionId,
  initialMessages,
  initiallyEnded,
}: {
  sessionId: string;
  initialMessages: SessionChatMessage[];
  initiallyEnded: boolean;
}) {
  const router = useRouter();
  const [messages, setMessages] = useState(initialMessages);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(initiallyEnded);
  const [ended, setEnded] = useState(initiallyEnded);
  const [notice, setNotice] = useState(initiallyEnded ? "Séance terminée : l’historique reste consultable." : "Connexion au fil de la séance…");
  const [error, setError] = useState("");
  const [retryMessage, setRetryMessage] = useState<PendingMessage | null>(() => lastUnansweredMessage(initialMessages));
  const [resumeAttempt, setResumeAttempt] = useState(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (initiallyEnded) return;
    let cancelled = false;
    let pendingTimer: ReturnType<typeof setTimeout> | undefined;

    void (async () => {
      try {
        const response = await fetch(`/api/sessions/${sessionId}/resume`, {
          method: "POST",
          cache: "no-store",
          signal: AbortSignal.timeout(125_000),
        });
        const result = await response.json().catch(() => null) as { error?: string; status?: string } | null;
        if (cancelled) return;
        if (response.status === 202 && result?.status === "pending" && resumeAttempt === 0) {
          setNotice("Le fil est en cours de préparation…");
          pendingTimer = setTimeout(() => setResumeAttempt(1), 3_000);
          return;
        }
        if (!response.ok || result?.status !== "ready") {
          setError(result?.error ?? "Le fil du tuteur n’a pas pu être repris.");
          setNotice("");
          return;
        }
        setReady(true);
        setError("");
        setNotice("");
      } catch {
        if (cancelled) return;
        setError("La connexion au fil a dépassé le délai. Réessaie.");
        setNotice("");
      }
    })();

    return () => {
      cancelled = true;
      if (pendingTimer) clearTimeout(pendingTimer);
    };
  }, [initiallyEnded, resumeAttempt, sessionId]);

  async function send(messageToSend: PendingMessage) {
    setBusy(true);
    setError("");
    setRetryMessage(messageToSend);
    setMessages((current) => current.some((item) => item.client_message_id === messageToSend.clientMessageId)
      ? current
      : [...current, {
        id: messageToSend.clientMessageId,
        sequence_no: (current.at(-1)?.sequence_no ?? 0) + 1,
        role: "user",
        content: messageToSend.message,
        sources: [],
        created_at: new Date().toISOString(),
        client_message_id: messageToSend.clientMessageId,
      }]);

    try {
      const response = await fetch(`/api/sessions/${sessionId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(messageToSend),
        cache: "no-store",
        signal: AbortSignal.timeout(185_000),
      });
      const result = await response.json().catch(() => null) as {
        error?: string;
        userMessage?: SessionChatMessage;
        assistantMessage?: SessionChatMessage;
      } | null;
      if (!response.ok || !result?.assistantMessage || !result.userMessage) {
        setError(result?.error ?? "La réponse du tuteur n’a pas été enregistrée. Réessaie le même message.");
        router.refresh();
        return;
      }

      setMessages((current) => {
        const withoutPending = current.filter((item) => item.client_message_id !== messageToSend.clientMessageId);
        return [...withoutPending, result.userMessage!, result.assistantMessage!].sort((a, b) => a.sequence_no - b.sequence_no);
      });
      setRetryMessage(null);
      setDraft("");
      router.refresh();
    } catch {
      setError("Le délai de réponse est dépassé. Ton message est conservé ; clique sur Réessayer.");
      router.refresh();
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || !ready || ended || busy) return;
    void send({ clientMessageId: crypto.randomUUID(), message });
  }

  async function endSession() {
    if (busy || ended) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/sessions/${sessionId}/end`, { method: "POST", cache: "no-store" });
      const result = await response.json().catch(() => null) as { error?: string; status?: string } | null;
      if (!response.ok || result?.status !== "ended") {
        setError(result?.error ?? "La séance n’a pas pu être terminée.");
        return;
      }
      setEnded(true);
      setReady(false);
      setNotice("Séance terminée : l’historique reste consultable.");
      router.refresh();
    } catch {
      setError("La séance n’a pas pu être terminée. Réessaie.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="session-workspace">
      <div className="session-chat-topbar">
        <div><span className={`session-connection-dot${ready ? " online" : ""}`} /><span>{ended ? "Lecture seule" : ready ? "Tuteur connecté" : "Connexion au tuteur"}</span></div>
        {!ended ? <button className="button button-secondary session-end-button" type="button" disabled={busy} onClick={endSession}>{busy ? "Patiente…" : "Terminer la séance"}</button> : null}
      </div>

      {notice ? <p className="session-notice" role="status">{notice}</p> : null}
      {error ? (
        <div className="session-error" role="alert">
          <p>{error}</p>
          {!ready && !ended ? <button type="button" className="text-link" onClick={() => setResumeAttempt((attempt) => attempt + 1)}>Réessayer la connexion</button> : null}
        </div>
      ) : null}

      <div className="session-messages" aria-live="polite">
        {messages.length ? messages.map((message) => (
          <article className={`session-message message-${message.role}`} key={message.id}>
            <div className="session-message-label">{message.role === "user" ? "Vous" : "Tuteur"}</div>
            <p>{message.content}</p>
            {message.role === "assistant" && message.sources.length ? (
              <details className="message-sources">
                <summary>{message.sources.length} source{message.sources.length === 1 ? "" : "s"} retournée{message.sources.length === 1 ? "" : "s"}</summary>
                <ul>{message.sources.map((source, index) => <li key={index}><code>{JSON.stringify(source)}</code></li>)}</ul>
              </details>
            ) : null}
          </article>
        )) : (
          <div className="empty-card session-empty"><span className="empty-icon">✳</span><h2>La séance commence ici.</h2><p>Pose ta première question sur les cours de cette matière.</p></div>
        )}
        {busy && messages.at(-1)?.role === "user" ? <p className="session-thinking" role="status">Le tuteur prépare sa réponse…</p> : null}
      </div>

      {retryMessage && !ended ? (
        <div className="session-retry-panel">
          <span>Ce message est conservé et attend une réponse.</span>
          <button className="button button-secondary" type="button" disabled={busy || !ready} onClick={() => void send(retryMessage)}>
            {busy ? "Nouvel essai…" : "Réessayer le message"}
          </button>
        </div>
      ) : null}

      {!ended ? (
        <form className="session-composer" onSubmit={submit}>
          <label className="sr-only" htmlFor="session-message">Ton message</label>
          <textarea
            ref={inputRef}
            id="session-message"
            value={draft}
            maxLength={4_000}
            rows={3}
            placeholder={ready ? "Écris ta question…" : "Connexion au tuteur en cours…"}
            disabled={!ready || busy || Boolean(retryMessage)}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
          <VoiceDictation disabled={!ready || busy || Boolean(retryMessage)} onTranscription={setDraft} />
          <div><small>{draft.length}/4000</small><button className="button button-primary" type="submit" disabled={!ready || busy || Boolean(retryMessage) || !draft.trim()}>{busy ? "Envoi…" : "Envoyer"} <span aria-hidden="true">↑</span></button></div>
        </form>
      ) : null}
    </section>
  );
}
