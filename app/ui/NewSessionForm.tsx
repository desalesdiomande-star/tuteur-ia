"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { MODE_RULES, TUTOR_MODES, type TutorMode } from "@/lib/tutor/modes";

const formSchema = z.object({
  subjectId: z.uuid("Choisis une matière."),
  mode: z.enum(TUTOR_MODES),
});

const modes = TUTOR_MODES.map((mode) => [mode, MODE_RULES[mode].label, MODE_RULES[mode].description] as const);

export function NewSessionForm({
  subjects,
  initialSubjectId = "",
  onCancel,
}: {
  subjects: { id: string; name: string }[];
  initialSubjectId?: string;
  /** Dans une fenêtre modale : bouton « Annuler ». */
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [subjectId, setSubjectId] = useState(initialSubjectId);
  const [mode, setMode] = useState<TutorMode>("comprendre");
  const [questionCount, setQuestionCount] = useState(10);
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const parsed = formSchema.safeParse({ subjectId, mode });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Vérifie les choix de séance.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...parsed.data, ...(title.trim() ? { title: title.trim() } : {}), ...(mode === "examen" ? { questionCount, durationMinutes } : {}) }),
        signal: AbortSignal.timeout(135_000),
      });
      const result = await response.json().catch(() => null) as { id?: string; error?: string; message?: string } | null;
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
    <form className="session-create-form" onSubmit={submit}>
      <label className="field">
        <span>Matière</span>
        <select value={subjectId} onChange={(event) => setSubjectId(event.currentTarget.value)} required>
          <option value="">Choisir une matière</option>
          {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
        </select>
      </label>

      <label className="field">
        <span>Titre <small>Facultatif</small></span>
        <input value={title} maxLength={120} onChange={(event) => setTitle(event.currentTarget.value)} placeholder="Ex. Révision du chapitre 2" />
      </label>

      <fieldset className="session-mode-fieldset">
        <legend>Mode de séance</legend>
        <div className="session-mode-grid">
          {modes.map(([value, title, description]) => (
            <label className={`session-mode-option${mode === value ? " selected" : ""}`} key={value}>
              <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} />
              <span><strong>{title}</strong><small>{description}</small></span>
            </label>
          ))}
        </div>
      </fieldset>

      {mode === "examen" ? <div className="form-grid">
        <label className="field"><span>Nombre de questions <small>20 maximum : barème total de 20 points</small></span><input type="number" min={1} max={20} value={questionCount} onChange={(event) => setQuestionCount(Number(event.currentTarget.value))} /></label>
        <label className="field"><span>Durée (minutes)</span><input type="number" min={1} max={240} value={durationMinutes} onChange={(event) => setDurationMinutes(Number(event.currentTarget.value))} /></label>
      </div> : null}

      {error ? <p className="form-message form-error" role="alert">{error}</p> : null}
      <div className={onCancel ? "modal-actions" : undefined}>
        {onCancel ? <button className="button button-secondary" type="button" onClick={onCancel} disabled={busy}>Annuler</button> : null}
        <button className="button button-primary" type="submit" disabled={busy || !subjects.length || !subjectId}>
          {busy ? "Création de la séance…" : "Commencer la séance"} <span aria-hidden="true">→</span>
        </button>
      </div>
    </form>
  );
}
