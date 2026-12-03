"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";

const formSchema = z.object({
  subjectId: z.uuid("Choisis une matière."),
  mode: z.enum(["comprendre", "réviser", "quiz", "examen", "ciblé"]),
});

const modes = [
  ["comprendre", "Comprendre", "Reprendre une notion étape par étape."],
  ["réviser", "Réviser", "Revoir les idées essentielles de tes cours."],
  ["quiz", "Quiz", "T’entraîner avec des questions courtes."],
  ["examen", "Examen", "Simuler des questions d’évaluation."],
  ["ciblé", "Ciblé", "Travailler un point précis."],
] as const;

export function NewSessionForm({
  subjects,
  initialSubjectId = "",
}: {
  subjects: { id: string; name: string }[];
  initialSubjectId?: string;
}) {
  const router = useRouter();
  const [subjectId, setSubjectId] = useState(initialSubjectId);
  const [mode, setMode] = useState<(typeof modes)[number][0]>("comprendre");
  const [questionCount, setQuestionCount] = useState(10);
  const [durationMinutes, setDurationMinutes] = useState(30);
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
        body: JSON.stringify({ ...parsed.data, ...(mode === "examen" ? { questionCount, durationMinutes } : {}) }),
        signal: AbortSignal.timeout(135_000),
      });
      const result = await response.json().catch(() => null) as { id?: string; error?: string } | null;
      if (!response.ok || !result?.id) {
        setError(result?.error ?? "La séance n’a pas pu être créée. Réessaie.");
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
        <label className="field"><span>Nombre de questions</span><input type="number" min={1} max={50} value={questionCount} onChange={(event) => setQuestionCount(Number(event.currentTarget.value))} /></label>
        <label className="field"><span>Durée (minutes)</span><input type="number" min={1} max={240} value={durationMinutes} onChange={(event) => setDurationMinutes(Number(event.currentTarget.value))} /></label>
      </div> : null}

      {error ? <p className="form-message form-error" role="alert">{error}</p> : null}
      <button className="button button-primary" type="submit" disabled={busy || !subjects.length || !subjectId}>
        {busy ? "Création de la séance…" : "Commencer la séance"} <span aria-hidden="true">→</span>
      </button>
    </form>
  );
}
