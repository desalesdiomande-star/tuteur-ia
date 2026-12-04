"use client";

import { createSubject, deleteSubject, updateSubject } from "@/app/actions/subjects";
import { DeleteDialog } from "@/app/ui/DeleteDialog";
import { EntityFormDialog, FieldError } from "@/app/ui/EntityFormDialog";
import { PencilIcon, PlusIcon } from "@/app/ui/icons";
import { subjectDeletionConsequences } from "@/lib/tutor/consequences";

type Subject = { id: string; name: string; description: string | null };

function SubjectFields({ subject }: { subject?: Subject }) {
  return <>
    <label className="field">
      <span>Nom de la matière</span>
      <input name="name" data-label="Nom" required maxLength={100} defaultValue={subject?.name ?? ""} placeholder="Ex. Biologie" autoFocus />
      <FieldError name="name" />
    </label>
    <label className="field">
      <span>Description <small>Facultatif</small></span>
      <textarea name="description" data-label="Description" rows={3} maxLength={1000} defaultValue={subject?.description ?? ""} placeholder="Les thèmes que vous souhaitez travailler…" />
      <FieldError name="description" />
    </label>
  </>;
}

/** « + Nouvelle matière » : formulaire en fenêtre modale. */
export function AddSubjectDialog({ triggerClassName = "button button-primary" }: { triggerClassName?: string }) {
  return <EntityFormDialog mode="create" triggerLabel="Nouvelle matière" triggerClassName={triggerClassName} triggerIcon={<PlusIcon />}
    title="Nouvelle matière" description="Créez un espace pour une matière que vous étudiez." action={createSubject} successMessage="Matière créée.">
    <SubjectFields />
  </EntityFormDialog>;
}

/** « Modifier » : formulaire prérempli, récapitulatif des changements, puis confirmation. */
export function EditSubjectDialog({ subject }: { subject: Subject }) {
  return <EntityFormDialog mode="edit" triggerLabel="Modifier" triggerIcon={<PencilIcon />} triggerAriaLabel="Modifier la matière"
    title="Modifier la matière" action={updateSubject} hidden={{ id: subject.id }} successMessage="Matière mise à jour.">
    <SubjectFields subject={subject} />
  </EntityFormDialog>;
}

/** Suppression d'une matière : conséquences chiffrées, nom à retaper. */
export function DeleteSubjectDialog({ subject, counts }: { subject: { id: string; name: string }; counts: Parameters<typeof subjectDeletionConsequences>[0] }) {
  return <DeleteDialog
    title={`Supprimer « ${subject.name} » ?`}
    consequences={subjectDeletionConsequences(counts)}
    requireText={subject.name}
    triggerAriaLabel="Supprimer la matière"
    successMessage="Matière supprimée."
    redirectTo="/subjects"
    action={() => {
      const formData = new FormData();
      formData.set("id", subject.id);
      formData.set("confirmName", subject.name);
      return deleteSubject({}, formData);
    }}
  />;
}
