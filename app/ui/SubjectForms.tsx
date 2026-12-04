"use client";

import { useActionState } from "react";
import { createSubject, deleteSubject, updateSubject } from "@/app/actions/subjects";
import type { MutationState } from "@/app/actions/subjects";
import { EntityFormDialog } from "@/app/ui/EntityFormDialog";
import { PencilIcon, PlusIcon } from "@/app/ui/icons";
import { SubmitButton } from "@/app/ui/SubmitButton";

const initialState: MutationState = {};

type Subject = { id: string; name: string; description: string | null };

function SubjectFields({ subject }: { subject?: Subject }) {
  return <>
    <label className="field">
      <span>Nom de la matière</span>
      <input name="name" required maxLength={100} defaultValue={subject?.name ?? ""} placeholder="Ex. Biologie" autoFocus />
    </label>
    <label className="field">
      <span>Description <small>Facultatif</small></span>
      <textarea name="description" rows={3} maxLength={1000} defaultValue={subject?.description ?? ""} placeholder="Les thèmes que vous souhaitez travailler…" />
    </label>
  </>;
}

/** « Ajouter une matière » : formulaire en fenêtre modale. */
export function AddSubjectDialog({ triggerClassName = "button button-primary" }: { triggerClassName?: string }) {
  return <EntityFormDialog mode="create" triggerLabel="Ajouter une matière" triggerClassName={triggerClassName} triggerIcon={<PlusIcon />}
    title="Ajouter une matière" description="Créez un espace pour une matière que vous étudiez." action={createSubject} successMessage="Matière créée.">
    <SubjectFields />
  </EntityFormDialog>;
}

/** « Modifier » : formulaire prérempli, puis confirmation obligatoire. */
export function EditSubjectDialog({ subject }: { subject: Subject }) {
  return <EntityFormDialog mode="edit" triggerLabel="Modifier la matière" triggerIcon={<PencilIcon />}
    title="Modifier la matière" action={updateSubject} hidden={{ id: subject.id }} successMessage="Modifications enregistrées.">
    <SubjectFields subject={subject} />
  </EntityFormDialog>;
}

export function DeleteSubjectForm({ id }: { id: string }) {
  const [state, formAction] = useActionState(deleteSubject, initialState);
  return (
    <form action={formAction} className="delete-form">
      <input type="hidden" name="id" value={id} />
      {state.error ? <p className="form-message form-error" role="alert">{state.error}</p> : null}
      {state.success ? <p className="form-message form-success" role="status">{state.success}</p> : null}
      <SubmitButton secondary pendingLabel="Suppression…">Supprimer</SubmitButton>
    </form>
  );
}
