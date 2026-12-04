"use client";

import { useState } from "react";
import { updateSessionTitle } from "@/app/actions/sessions";
import { EntityFormDialog, FieldError } from "@/app/ui/EntityFormDialog";
import { Modal } from "@/app/ui/Modal";
import { NewSessionForm } from "@/app/ui/NewSessionForm";
import { PencilIcon, PlusIcon } from "@/app/ui/icons";

/** « Nouvelle séance » : formulaire de création en fenêtre modale (la séance s'ouvre après création). */
export function NewSessionDialog({ subjects, initialSubjectId = "", triggerClassName = "button button-primary", triggerLabel = "Nouvelle séance" }: {
  subjects: { id: string; name: string }[];
  initialSubjectId?: string;
  triggerClassName?: string;
  triggerLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className={triggerClassName} aria-haspopup="dialog" onClick={() => setOpen(true)}><PlusIcon />{triggerLabel}</button>
    <Modal open={open} title="Nouvelle séance" description="Choisis une matière et une façon de travailler." onClose={() => setOpen(false)} size="large">
      {subjects.length
        ? <NewSessionForm subjects={subjects} initialSubjectId={initialSubjectId} onCancel={() => setOpen(false)} />
        : <p className="form-card-copy">Crée d’abord une matière : une séance est liée à une matière et à son espace de cours.</p>}
    </Modal>
  </>;
}

/** « Modifier la séance » : titre prérempli, puis confirmation obligatoire. */
export function EditSessionDialog({ sessionId, title }: { sessionId: string; title: string | null }) {
  return <EntityFormDialog mode="edit" triggerLabel="Modifier" triggerAriaLabel="Modifier la séance" triggerIcon={<PencilIcon />}
    title="Modifier la séance" description="Le mode, la matière et les questions d’une séance ne changent pas une fois créés."
    action={updateSessionTitle} hidden={{ id: sessionId }} successMessage="Séance mise à jour.">
    <label className="field">
      <span>Titre <small>Facultatif : vide pour revenir au nom du mode</small></span>
      <input name="title" data-label="Titre" maxLength={120} defaultValue={title ?? ""} placeholder="Ex. Révision du chapitre 2" autoFocus />
      <FieldError name="title" />
    </label>
  </EntityFormDialog>;
}
