"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import type { MutationState } from "@/app/actions/subjects";
import { DeleteDialog } from "@/app/ui/DeleteDialog";
import { EntityFormDialog, FieldError } from "@/app/ui/EntityFormDialog";
import { Modal } from "@/app/ui/Modal";
import { useToast } from "@/app/ui/Toast";
import { PencilIcon, PlusIcon, SparkIcon } from "@/app/ui/icons";
import { conceptDeletionConsequences, plural } from "@/lib/tutor/consequences";

type Concept = { id: string; chapter_id: string | null; title: string; description: string | null; documentIds: string[] };
type Chapter = { id: string; title: string };
type DocumentOption = { id: string; file_name: string };
type Proposal = { title: string; description: string; sourceTitles: string[]; defaultDocumentIds: string[] };
type ProposalState = { status: "saving" | "saved" | "error"; message: string };

const proposalsSchema = z.object({
  concepts: z.array(z.object({
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(1_000),
    sourceTitles: z.array(z.string()).min(1),
    defaultDocumentIds: z.array(z.uuid()),
  })).min(5).max(10),
});

type ConceptInput = { conceptId?: string; title: string; description: string; chapterId: string | null; documentIds: string[] };

/** Enregistre un concept et ses liens (route validée par Zod côté serveur) ; erreurs renvoyées par champ. */
async function postConcept(subjectId: string, input: ConceptInput): Promise<MutationState> {
  try {
    const response = await fetch(`/api/subjects/${subjectId}/concepts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const result = await response.json().catch(() => null) as { message?: string; error?: string; field?: string; concept?: unknown } | null;
    if (!response.ok || !result?.concept) {
      const message = result?.message ?? result?.error ?? "L’enregistrement du concept a échoué.";
      return { error: message, ...(result?.field ? { fieldErrors: { [result.field]: message } } : {}) };
    }
    return { success: input.conceptId ? "Concept mis à jour." : "Concept ajouté." };
  } catch {
    return { error: "Le serveur n’a pas répondu à temps. Vos saisies sont conservées : réessayez." };
  }
}

function conceptAction(subjectId: string, conceptId?: string) {
  return (_state: MutationState, formData: FormData) => postConcept(subjectId, {
    ...(conceptId ? { conceptId } : {}),
    title: String(formData.get("title") ?? ""),
    description: String(formData.get("description") ?? ""),
    chapterId: String(formData.get("chapterId") ?? "") || null,
    documentIds: formData.getAll("documentIds").map(String),
  });
}

function ConceptFields({ concept, chapters, documents }: { concept?: Concept; chapters: Chapter[]; documents: DocumentOption[] }) {
  return <>
    <label className="field">
      <span>Nom du concept</span>
      <input name="title" data-label="Nom" required maxLength={160} defaultValue={concept?.title ?? ""} placeholder="Ex. Respiration cellulaire" autoFocus />
      <FieldError name="title" />
    </label>
    <label className="field">
      <span>Description <small>Facultatif</small></span>
      <textarea name="description" data-label="Description" rows={2} maxLength={1_000} defaultValue={concept?.description ?? ""} />
      <FieldError name="description" />
    </label>
    <label className="field">
      <span>Chapitre</span>
      <select name="chapterId" data-label="Chapitre" defaultValue={concept?.chapter_id ?? ""}>
        <option value="">Sans chapitre</option>
        {chapters.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}
      </select>
      <FieldError name="chapterId" />
    </label>
    <fieldset className="field checkbox-group">
      <legend>Documents liés</legend>
      {documents.length ? documents.map((document) => <label className="check-option" key={document.id}>
        <input type="checkbox" name="documentIds" value={document.id} data-label="Documents liés" data-display={document.file_name} defaultChecked={concept?.documentIds.includes(document.id)} />
        <span>{document.file_name}</span>
      </label>) : <small>Aucun document prêt dans cette matière.</small>}
      <FieldError name="documentIds" />
    </fieldset>
    <p className="form-hint">Rattache le concept à un chapitre ou à au moins un document.</p>
  </>;
}

export function ConceptManager({ subjectId, userId, chapters, documents, concepts }: {
  subjectId: string;
  userId: string;
  chapters: Chapter[];
  documents: DocumentOption[];
  /** Liste issue du serveur : actualisée par router.refresh() après chaque action, sans recharger la page. */
  concepts: Concept[];
}) {
  return <section className="detail-section concept-manager">
    <div className="section-heading">
      <div><p className="eyebrow">NOTIONS CLÉS</p><h2>Concepts <span className="count-pill">{concepts.length}</span></h2></div>
      <div className="section-actions">
        <ConceptProposalsDialog subjectId={subjectId} chapters={chapters} documents={documents} />
        <EntityFormDialog mode="create" triggerLabel="Ajouter un concept" triggerClassName="button button-primary button-small" triggerIcon={<PlusIcon />}
          title="Ajouter un concept" description="Une notion clé que le tuteur pourra interroger." action={conceptAction(subjectId)} successMessage="Concept ajouté.">
          <ConceptFields chapters={chapters} documents={documents} />
        </EntityFormDialog>
      </div>
    </div>
    {!concepts.length ? <div className="empty-card compact-empty"><h3>Aucun concept pour cette matière.</h3><p>Ajoute une notion ou demande des propositions tirées des cours.</p></div> : (
      <ul className="item-list">{concepts.map((concept) => <li className="item-row" key={concept.id}>
        <div className="item-main">
          <strong>{concept.title}</strong>
          {concept.description ? <p>{concept.description}</p> : null}
          <small>{chapters.find((chapter) => chapter.id === concept.chapter_id)?.title ?? "Sans chapitre"} · {plural(concept.documentIds.length, "document lié", "documents liés")}</small>
        </div>
        <div className="item-actions">
          <EntityFormDialog mode="edit" triggerLabel="Modifier" triggerClassName="button button-secondary button-small" triggerIcon={<PencilIcon />}
            triggerAriaLabel={`Modifier le concept ${concept.title}`} title="Modifier le concept" description={concept.title}
            action={conceptAction(subjectId, concept.id)} successMessage="Concept mis à jour.">
            <ConceptFields concept={concept} chapters={chapters} documents={documents} />
          </EntityFormDialog>
          <DeleteDialog
            title={`Supprimer le concept « ${concept.title} » ?`}
            consequences={conceptDeletionConsequences({ documents: concept.documentIds.length })}
            triggerAriaLabel={`Supprimer le concept ${concept.title}`}
            successMessage="Concept supprimé."
            action={async () => {
              const { createClient } = await import("@/lib/supabase/client");
              const { error } = await createClient().from("concepts").delete().eq("id", concept.id).eq("user_id", userId);
              return error ? { error: "Le concept n’a pas pu être supprimé. Réessaie." } : { success: "Concept supprimé." };
            }}
          />
        </div>
      </li>)}</ul>
    )}
  </section>;
}

/** « Proposer des concepts » : analyse des documents, puis sélection dans une fenêtre modale. */
function ConceptProposalsDialog({ subjectId, chapters, documents }: { subjectId: string; chapters: Chapter[]; documents: DocumentOption[] }) {
  const router = useRouter();
  const notify = useToast();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [choices, setChoices] = useState<Record<number, { chapterId: string; documentIds: string[] }>>({});
  const [states, setStates] = useState<Record<number, ProposalState>>({});
  const abort = useRef<AbortController | null>(null);

  function close() {
    if (saving) return;
    abort.current?.abort();
    setOpen(false);
  }

  async function load() {
    setOpen(true); setLoading(true); setError(""); setProposals([]); setStates({});
    const controller = new AbortController();
    abort.current = controller;
    try {
      const response = await fetch(`/api/subjects/${subjectId}/concept-proposals`, {
        method: "POST", cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(155_000)]),
      });
      const result = await response.json().catch(() => null) as unknown;
      const failure = result as { error?: string; message?: string } | null;
      if (!response.ok) throw new Error(failure?.message ?? failure?.error ?? "La recherche de concepts a échoué.");
      const parsed = proposalsSchema.safeParse(result);
      if (!parsed.success) throw new Error("Les propositions reçues n’ont pas le format attendu.");
      setProposals(parsed.data.concepts);
      setSelected(parsed.data.concepts.map((_, index) => index));
      setChoices(Object.fromEntries(parsed.data.concepts.map((proposal, index) => [index, { chapterId: "", documentIds: proposal.defaultDocumentIds }])));
    } catch (caught) {
      if (controller.signal.aborted) return;
      const message = caught instanceof Error && caught.name !== "TimeoutError" ? caught.message : "L’analyse des documents a dépassé le délai. Réessaie.";
      setError(message); notify("error", message);
    } finally { setLoading(false); }
  }

  function clearError(index: number) {
    setStates((items) => {
      if (items[index]?.status !== "error") return items;
      const next = { ...items };
      delete next[index];
      return next;
    });
    setError("");
  }

  function updateChoice(index: number, change: Partial<{ chapterId: string; documentIds: string[] }>) {
    clearError(index);
    setChoices((items) => ({ ...items, [index]: { ...(items[index] ?? { chapterId: "", documentIds: [] }), ...change } }));
  }

  async function addSelection() {
    if (saving || !selected.length) return;
    // Avant tout envoi : chaque proposition retenue doit avoir un chapitre ou un document.
    const incomplete = selected.filter((index) => !choices[index]?.chapterId && !choices[index]?.documentIds.length);
    if (incomplete.length) {
      setStates((items) => ({ ...items, ...Object.fromEntries(incomplete.map((index) => [index, { status: "error" as const, message: "Choisis un chapitre ou au moins un document." }])) }));
      setError(`${plural(incomplete.length, "proposition sélectionnée n’est rattachée", "propositions sélectionnées ne sont rattachées")} à aucun chapitre ni document.`);
      return;
    }
    setSaving(true); setError("");
    let saved = 0;
    const failures: string[] = [];
    for (const index of selected) {
      const proposal = proposals[index];
      const choice = choices[index];
      if (!proposal || !choice) continue;
      setStates((items) => ({ ...items, [index]: { status: "saving", message: "Enregistrement…" } }));
      const result = await postConcept(subjectId, { title: proposal.title, description: proposal.description, chapterId: choice.chapterId || null, documentIds: choice.documentIds });
      if (result.error) {
        failures.push(proposal.title);
        setStates((items) => ({ ...items, [index]: { status: "error", message: result.error! } }));
      } else {
        saved += 1;
        setStates((items) => ({ ...items, [index]: { status: "saved", message: "Ajouté." } }));
        setSelected((items) => items.filter((item) => item !== index));
      }
    }
    setSaving(false);
    if (saved) { notify("success", `${plural(saved, "concept ajouté", "concepts ajoutés")}.`); router.refresh(); }
    if (failures.length) {
      const message = `${plural(failures.length, "concept n’a", "concepts n’ont")} pas pu être ajouté${failures.length > 1 ? "s" : ""} : ${failures.join(", ")}.`;
      setError(message); notify("error", message);
    } else setOpen(false);
  }

  const pendingCount = selected.length;
  return <>
    <button type="button" className="button button-secondary button-small" aria-haspopup="dialog" disabled={!documents.length}
      title={documents.length ? undefined : "Importe d’abord un document prêt"} onClick={() => void load()}><SparkIcon />Proposer des concepts</button>
    <Modal open={open} onClose={close} size="large" title="Propositions de concepts"
      description="Tirées de tes documents. Coche celles à garder et rattache chacune à un chapitre ou à des documents."
      footer={<div className="modal-actions">
        <button type="button" className="button button-secondary" onClick={close} disabled={saving}>Annuler</button>
        <button type="button" className="button button-primary" onClick={() => void addSelection()} disabled={loading || saving || !pendingCount} aria-busy={saving}>
          {saving ? "Ajout en cours…" : `Ajouter la sélection${pendingCount ? ` (${pendingCount})` : ""}`}
        </button>
      </div>}>
      {loading ? <div className="modal-loading" role="status"><span className="spinner" aria-hidden="true" />Analyse des documents… (jusqu’à 2 minutes)</div> : null}
      {error ? <p className="form-message form-error" role="alert">{error}</p> : null}
      {!loading && proposals.length ? <div className="proposal-list">{proposals.map((proposal, index) => {
        const choice = choices[index] ?? { chapterId: "", documentIds: [] };
        const state = states[index];
        const checked = selected.includes(index);
        const locked = saving || state?.status === "saved";
        return <article className={`proposal-card${checked ? " is-selected" : ""}${state?.status === "saved" ? " is-saved" : ""}`} key={index}>
          <label className="check-option proposal-head">
            <input type="checkbox" checked={checked} disabled={locked}
              onChange={() => setSelected((items) => items.includes(index) ? items.filter((item) => item !== index) : [...items, index])} />
            <span><strong>{proposal.title}</strong><small>{proposal.description}</small><small className="proposal-source">Source : {proposal.sourceTitles.join(", ")}</small></span>
          </label>
          {checked && !locked ? <div className="proposal-links">
            <label className="field"><span>Chapitre</span>
              <select value={choice.chapterId} onChange={(event) => updateChoice(index, { chapterId: event.currentTarget.value })}>
                <option value="">Sans chapitre</option>{chapters.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}
              </select>
            </label>
            <fieldset className="field checkbox-group"><legend>Documents liés</legend>
              {documents.map((document) => <label className="check-option" key={document.id}>
                <input type="checkbox" checked={choice.documentIds.includes(document.id)}
                  onChange={() => updateChoice(index, { documentIds: choice.documentIds.includes(document.id) ? choice.documentIds.filter((id) => id !== document.id) : [...choice.documentIds, document.id] })} />
                <span>{document.file_name}</span>
              </label>)}
            </fieldset>
          </div> : null}
          {state ? <p className={state.status === "error" ? "field-error" : "form-message form-success"} role={state.status === "error" ? "alert" : "status"}>{state.message}</p> : null}
        </article>;
      })}</div> : null}
    </Modal>
  </>;
}
