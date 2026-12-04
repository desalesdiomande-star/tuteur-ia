"use client";

import { useState, type FormEvent } from "react";
import { z } from "zod";

type Concept = { id: string; chapter_id: string | null; title: string; description: string | null; documentIds: string[] };
type Proposal = { title: string; description: string; sourceTitles: string[]; defaultDocumentIds: string[] };
type ProposalState = { status: "saving" | "saved" | "error"; message: string };
const conceptSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1_000),
  chapterId: z.uuid().nullable(),
  documentIds: z.array(z.uuid()),
}).refine((value) => Boolean(value.chapterId) || value.documentIds.length > 0, {
  message: "Rattache le concept à un chapitre ou à au moins un document.",
});
const proposalsSchema = z.object({
  concepts: z.array(z.object({
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(1_000),
    sourceTitles: z.array(z.string()).min(1),
    defaultDocumentIds: z.array(z.uuid()),
  })).min(5).max(10),
});

export function ConceptManager({ subjectId, userId, chapters, documents, initialConcepts }: {
  subjectId: string;
  userId: string;
  chapters: { id: string; title: string }[];
  documents: { id: string; file_name: string }[];
  initialConcepts: Concept[];
}) {
  const [concepts, setConcepts] = useState(initialConcepts);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [chapterId, setChapterId] = useState("");
  const [documentIds, setDocumentIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [proposalChoices, setProposalChoices] = useState<Record<number, { chapterId: string; documentIds: string[] }>>({});
  const [proposalStates, setProposalStates] = useState<Record<number, ProposalState>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function reset() {
    setTitle("");
    setDescription("");
    setChapterId("");
    setDocumentIds([]);
    setEditingId(null);
  }

  /** Efface l'erreur d'une proposition dès que son rattachement change. Renvoie false pour s'enchaîner avec ||. */
  function clearProposalError(index: number): false {
    setProposalStates((states) => {
      if (states[index]?.status !== "error") return states;
      const next = { ...states };
      delete next[index];
      return next;
    });
    setError("");
    return false;
  }

  function updateConceptList(concept: Omit<Concept, "documentIds">, linkedDocuments: string[]) {
    setConcepts((items) => [
      ...items.filter((item) => item.id !== concept.id),
      { ...concept, documentIds: linkedDocuments },
    ]);
  }

  async function saveConcept(inputValue: {
    conceptId?: string;
    title: string;
    description: string;
    chapterId: string | null;
    documentIds: string[];
  }) {
    const response = await fetch(`/api/subjects/${subjectId}/concepts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(inputValue),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const result = await response.json().catch(() => null) as {
      error?: string;
      message?: string;
      concept?: { id: string; title: string; description: string | null; chapter_id: string | null; document_ids: string[] };
    } | null;
    if (!response.ok || !result?.concept) throw new Error(result?.message ?? result?.error ?? "L’enregistrement du concept a échoué.");
    updateConceptList({
      id: result.concept.id,
      title: result.concept.title,
      description: result.concept.description,
      chapter_id: result.concept.chapter_id,
    }, result.concept.document_ids ?? []);
    return result.concept;
  }

  async function saveManualConcept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const parsed = conceptSchema.safeParse({
      title,
      description,
      chapterId: chapterId || null,
      documentIds,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Vérifie les champs du concept.");
      return;
    }
    setBusy(true);
    try {
      await saveConcept({
        ...(editingId ? { conceptId: editingId } : {}),
        ...parsed.data,
      });
      reset();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "L’enregistrement du concept a échoué.");
    } finally {
      setBusy(false);
    }
  }

  function editConcept(concept: Concept) {
    setEditingId(concept.id);
    setTitle(concept.title);
    setDescription(concept.description ?? "");
    setChapterId(concept.chapter_id ?? "");
    setDocumentIds(concept.documentIds);
  }

  async function removeConcept(id: string) {
    if (!window.confirm("Supprimer ce concept et ses liens ?")) return;
    const { createClient } = await import("@/lib/supabase/client");
    const supabase = createClient();
    const { error: deleteError } = await supabase.from("concepts").delete().eq("id", id).eq("user_id", userId);
    if (deleteError) {
      setError("Le concept n’a pas pu être supprimé.");
      return;
    }
    setConcepts((items) => items.filter((item) => item.id !== id));
  }

  async function proposeConcepts() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/subjects/${subjectId}/concept-proposals`, {
        method: "POST",
        cache: "no-store",
        signal: AbortSignal.timeout(155_000),
      });
      const result = await response.json().catch(() => null) as unknown;
      const failure = result as { error?: string; message?: string } | null;
      if (!response.ok) throw new Error(failure?.message ?? failure?.error ?? "La recherche de concepts a échoué.");
      const parsed = proposalsSchema.safeParse(result);
      if (!parsed.success) throw new Error("Les propositions reçues n’ont pas le format attendu.");
      setProposals(parsed.data.concepts);
      setSelected(parsed.data.concepts.map((_, index) => index));
      setProposalChoices(Object.fromEntries(parsed.data.concepts.map((proposal, index) => [
        index,
        { chapterId: "", documentIds: proposal.defaultDocumentIds },
      ])));
      setProposalStates({});
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "La recherche de concepts a échoué.");
    } finally {
      setBusy(false);
    }
  }

  async function saveSelectedProposals() {
    if (busy) return;
    // Vérification avant tout envoi : chaque proposition retenue doit avoir un chapitre ou un document.
    const incomplete = selected.filter((index) => {
      const choices = proposalChoices[index];
      return !choices || (!choices.chapterId && choices.documentIds.length === 0);
    });
    if (incomplete.length) {
      setProposalStates((states) => ({
        ...states,
        ...Object.fromEntries(incomplete.map((index) => [index, { status: "error" as const, message: "Choisis un chapitre ou au moins un document avant de valider." }])),
      }));
      setError(incomplete.length === 1
        ? "Une proposition sélectionnée n’est rattachée à aucun chapitre ni document."
        : `${incomplete.length} propositions sélectionnées ne sont rattachées à aucun chapitre ni document.`);
      return;
    }
    setBusy(true);
    setError("");
    for (const index of selected) {
      const proposal = proposals[index];
      const choices = proposalChoices[index];
      if (!proposal || !choices) continue;
      setProposalStates((states) => ({ ...states, [index]: { status: "saving", message: "Enregistrement…" } }));
      try {
        await saveConcept({
          title: proposal.title,
          description: proposal.description,
          chapterId: choices.chapterId || null,
          documentIds: choices.documentIds,
        });
        setProposalStates((states) => ({ ...states, [index]: { status: "saved", message: "Concept et liens enregistrés." } }));
        setSelected((items) => items.filter((item) => item !== index));
      } catch (caught) {
        setProposalStates((states) => ({
          ...states,
          [index]: {
            status: "error",
            message: caught instanceof Error ? caught.message : "L’enregistrement a échoué.",
          },
        }));
      }
    }
    setBusy(false);
  }

  return <section className="detail-section concept-manager">
    <div className="section-heading"><div><p className="eyebrow">NOTIONS CLÉS</p><h2>Concepts</h2></div><span className="count-pill">{concepts.length}</span></div>
    {!concepts.length ? <div className="empty-card compact-empty"><h3>Aucun concept pour cette matière.</h3><p>Ajoute une notion ou demande des propositions tirées des cours.</p></div> : (
      <ul className="concept-list">{concepts.map((concept) => <li key={concept.id}>
        <div><strong>{concept.title}</strong>{concept.description ? <p>{concept.description}</p> : null}
          <small>{chapters.find((chapter) => chapter.id === concept.chapter_id)?.title ?? "Sans chapitre"} · {concept.documentIds.length <= 1 ? `${concept.documentIds.length} document lié` : `${concept.documentIds.length} documents liés`}</small>
        </div>
        <button type="button" className="text-link" onClick={() => editConcept(concept)}>Modifier</button>
        <button type="button" className="text-link" onClick={() => void removeConcept(concept.id)}>Supprimer</button>
      </li>)}</ul>
    )}

    <div className="form-card">
      <h3>{editingId ? "Modifier le concept" : "Ajouter un concept"}</h3>
      <form className="stack-form" onSubmit={saveManualConcept}>
        <label className="field"><span>Nom du concept</span><input value={title} maxLength={160} onChange={(event) => setTitle(event.currentTarget.value)} required /></label>
        <label className="field"><span>Description</span><textarea value={description} maxLength={1_000} onChange={(event) => setDescription(event.currentTarget.value)} rows={2} /></label>
        <label className="field"><span>Chapitre</span><select value={chapterId} onChange={(event) => setChapterId(event.currentTarget.value)}>
          <option value="">Sans chapitre</option>{chapters.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}
        </select></label>
        <fieldset className="field concept-document-options"><legend>Documents liés</legend>
          {documents.length ? documents.map((document) => <label className="concept-option" key={document.id}>
            <input className="concept-checkbox" type="checkbox" checked={documentIds.includes(document.id)}
              onChange={() => setDocumentIds((ids) => ids.includes(document.id) ? ids.filter((id) => id !== document.id) : [...ids, document.id])} />
            <span>{document.file_name}</span>
          </label>) : <small>Aucun document prêt.</small>}
        </fieldset>
        {error ? <p role="alert" className="form-error">{error}</p> : null}
        <div><button className="button button-primary" disabled={busy}>{busy ? "Enregistrement…" : editingId ? "Enregistrer" : "Créer le concept"}</button>
          {editingId ? <button type="button" className="button button-secondary" onClick={reset}>Annuler</button> : null}
        </div>
      </form>
    </div>

    <div><button className="button button-secondary" type="button" disabled={busy || !documents.length} onClick={() => void proposeConcepts()}>
      {busy ? "Analyse des documents…" : "Proposer des concepts"}
    </button></div>

    {proposals.length ? <div className="form-card concept-proposals">
      <h3>Propositions à valider</h3>
      {proposals.map((proposal, index) => {
        const choices = proposalChoices[index] ?? { chapterId: "", documentIds: [] };
        const state = proposalStates[index];
        return <article className="concept-proposal" key={index}>
          <label className="concept-option concept-proposal-select">
            <input className="concept-checkbox" type="checkbox" checked={selected.includes(index)} disabled={state?.status === "saved" || state?.status === "saving"}
              onChange={() => setSelected((items) => items.includes(index) ? items.filter((item) => item !== index) : [...items, index])} />
            <span><strong>{proposal.title}</strong><small>{proposal.description}</small></span>
          </label>
          <small className="concept-proposal-source">Source retrouvée : {proposal.sourceTitles.join(", ")}</small>
          <label className="field"><span>Chapitre (facultatif)</span><select value={choices.chapterId}
            onChange={(event) => { const chapterId = event.currentTarget.value; clearProposalError(index); setProposalChoices((items) => ({ ...items, [index]: { ...choices, chapterId } })); }}>
            <option value="">Sans chapitre</option>{chapters.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}
          </select></label>
          <fieldset className="field concept-document-options"><legend>Documents liés</legend>
            {documents.map((document) => <label className="concept-option" key={document.id}>
              <input className="concept-checkbox" type="checkbox" checked={choices.documentIds.includes(document.id)}
                onChange={() => clearProposalError(index) || setProposalChoices((items) => ({
                  ...items,
                  [index]: { ...choices, documentIds: choices.documentIds.includes(document.id)
                    ? choices.documentIds.filter((id) => id !== document.id)
                    : [...choices.documentIds, document.id] },
                }))} />
              <span>{document.file_name}</span>
            </label>)}
          </fieldset>
          {!state && selected.includes(index) && !choices.chapterId && !choices.documentIds.length
            ? <p className="form-message">À rattacher : choisis un chapitre ou au moins un document.</p> : null}
          {state ? <p className={state.status === "error" ? "form-error" : "form-message"} role={state.status === "error" ? "alert" : "status"}>{state.message}</p> : null}
        </article>;
      })}
      <button className="button button-primary" type="button" disabled={busy || !selected.length} onClick={() => void saveSelectedProposals()}>
        {busy ? "Enregistrement des concepts…" : "Enregistrer la sélection"}
      </button>
    </div> : null}
  </section>;
}
