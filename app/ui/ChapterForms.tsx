"use client";

import { useActionState } from "react";
import { createChapter, deleteChapter, updateChapter } from "@/app/actions/chapters";
import type { MutationState } from "@/app/actions/subjects";
import { EntityFormDialog } from "@/app/ui/EntityFormDialog";
import { PencilIcon, PlusIcon } from "@/app/ui/icons";
import { SubmitButton } from "@/app/ui/SubmitButton";

const initialState: MutationState = {};
type Chapter = { id: string; title: string; order_index: number };

function ChapterFields({ chapter, nextOrder = 0 }: { chapter?: Chapter; nextOrder?: number }) {
  return <div className="modal-field-row">
    <label className="field">
      <span>Titre du chapitre</span>
      <input name="title" required maxLength={150} defaultValue={chapter?.title ?? ""} placeholder="Ex. La cellule" autoFocus />
    </label>
    <label className="field field-order">
      <span>Ordre</span>
      <input name="orderIndex" type="number" min={0} max={10000} step={1} required defaultValue={chapter?.order_index ?? nextOrder} />
    </label>
  </div>;
}

/** « Ajouter un chapitre » : formulaire en fenêtre modale. */
export function AddChapterDialog({ subjectId, nextOrder, triggerClassName = "button button-secondary" }: { subjectId: string; nextOrder: number; triggerClassName?: string }) {
  return <EntityFormDialog mode="create" triggerLabel="Ajouter un chapitre" triggerClassName={triggerClassName} triggerIcon={<PlusIcon />}
    title="Ajouter un chapitre" description="Découpez votre matière en étapes." action={createChapter} hidden={{ subjectId }} successMessage="Chapitre ajouté.">
    <ChapterFields nextOrder={nextOrder} />
  </EntityFormDialog>;
}

/** « Modifier » : formulaire prérempli, puis confirmation obligatoire. */
export function EditChapterDialog({ subjectId, chapter }: { subjectId: string; chapter: Chapter }) {
  return <EntityFormDialog mode="edit" triggerLabel="Modifier" triggerClassName="button button-secondary button-small" triggerIcon={<PencilIcon />}
    title="Modifier le chapitre" description={chapter.title} action={updateChapter} hidden={{ subjectId, id: chapter.id }} successMessage="Chapitre mis à jour.">
    <ChapterFields chapter={chapter} />
  </EntityFormDialog>;
}

export function DeleteChapterForm({ id, subjectId }: { id: string; subjectId: string }) {
  const [state, formAction] = useActionState(deleteChapter, initialState);
  return (
    <form action={formAction} className="delete-form">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="subjectId" value={subjectId} />
      {state.error ? <p className="form-message form-error" role="alert">{state.error}</p> : null}
      {state.success ? <p className="form-message form-success" role="status">{state.success}</p> : null}
      <SubmitButton secondary pendingLabel="Suppression…">Supprimer</SubmitButton>
    </form>
  );
}
