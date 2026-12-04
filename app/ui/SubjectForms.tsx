"use client";

import { useRef, type Ref } from "react";
import { createSubject, deleteSubject, updateSubject } from "@/app/actions/subjects";
import { ActionMenu } from "@/app/ui/ActionMenu";
import { DeleteDialog } from "@/app/ui/DeleteDialog";
import { EntityFormDialog, FieldError, type DialogControl } from "@/app/ui/EntityFormDialog";
import { PencilIcon, PlusIcon, TrashIcon } from "@/app/ui/icons";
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
export function AddSubjectDialog({ triggerClassName = "button button-primary", triggerLabel = "Nouvelle matière" }: { triggerClassName?: string; triggerLabel?: string }) {
  return <EntityFormDialog mode="create" triggerLabel={triggerLabel} triggerClassName={triggerClassName} triggerIcon={<PlusIcon />}
    title="Nouvelle matière" description="Créez un espace pour une matière que vous étudiez." action={createSubject} successMessage="Matière créée.">
    <SubjectFields />
  </EntityFormDialog>;
}

/** « Modifier » : formulaire prérempli, récapitulatif des changements, puis confirmation. */
export function EditSubjectDialog({ subject, controlRef, showTrigger }: { subject: Subject; controlRef?: Ref<DialogControl>; showTrigger?: boolean }) {
  return <EntityFormDialog mode="edit" controlRef={controlRef} showTrigger={showTrigger} triggerLabel="Modifier" triggerIcon={<PencilIcon />} triggerAriaLabel="Modifier la matière"
    title="Modifier la matière" action={updateSubject} hidden={{ id: subject.id }} successMessage="Matière mise à jour.">
    <SubjectFields subject={subject} />
  </EntityFormDialog>;
}

/** Suppression d'une matière : conséquences chiffrées, nom à retaper. */
export function DeleteSubjectDialog({ subject, counts, controlRef, showTrigger, redirectTo = "/subjects" }: { subject: { id: string; name: string }; counts: Parameters<typeof subjectDeletionConsequences>[0]; controlRef?: Ref<DialogControl>; showTrigger?: boolean; redirectTo?: string }) {
  return <DeleteDialog
    controlRef={controlRef}
    showTrigger={showTrigger}
    title={`Supprimer « ${subject.name} » ?`}
    consequences={subjectDeletionConsequences(counts)}
    requireText={subject.name}
    triggerAriaLabel="Supprimer la matière"
    successMessage="Matière supprimée."
    redirectTo={redirectTo}
    action={() => {
      const formData = new FormData();
      formData.set("id", subject.id);
      formData.set("confirmName", subject.name);
      return deleteSubject({}, formData);
    }}
  />;
}

/**
 * Menu « ⋯ » d'une matière : Modifier (modale + récapitulatif + confirmation) et Supprimer
 * (conséquences chiffrées + nom à retaper). Mêmes fenêtres sur la liste et sur la page de la matière.
 */
export function SubjectActions({ subject, counts, redirectAfterDelete, className }: {
  subject: Subject;
  counts: Parameters<typeof subjectDeletionConsequences>[0];
  redirectAfterDelete?: string;
  className?: string;
}) {
  const edit = useRef<DialogControl>(null);
  const remove = useRef<DialogControl>(null);
  return <>
    <ActionMenu label={`Actions pour la matière ${subject.name}`} className={className} items={[
      { label: "Modifier la matière", icon: <PencilIcon />, onSelect: () => edit.current?.open() },
      { label: "Supprimer la matière", icon: <TrashIcon />, tone: "danger", onSelect: () => remove.current?.open() },
    ]} />
    <EditSubjectDialog subject={subject} controlRef={edit} showTrigger={false} />
    <DeleteSubjectDialog subject={subject} counts={counts} controlRef={remove} showTrigger={false} redirectTo={redirectAfterDelete ?? ""} />
  </>;
}
