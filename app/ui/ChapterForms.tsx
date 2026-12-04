"use client";

import { createChapter, deleteChapter, updateChapter } from "@/app/actions/chapters";
import { DeleteDialog } from "@/app/ui/DeleteDialog";
import { EntityFormDialog, FieldError } from "@/app/ui/EntityFormDialog";
import { PencilIcon, PlusIcon } from "@/app/ui/icons";
import { chapterDeletionConsequences } from "@/lib/tutor/consequences";

type Chapter = { id: string; title: string; order_index: number };

function ChapterFields({ chapter, nextOrder = 0 }: { chapter?: Chapter; nextOrder?: number }) {
  return <div className="modal-field-row">
    <label className="field">
      <span>Titre du chapitre</span>
      <input name="title" data-label="Titre" required maxLength={150} defaultValue={chapter?.title ?? ""} placeholder="Ex. La cellule" autoFocus />
      <FieldError name="title" />
    </label>
    <label className="field field-order">
      <span>Ordre</span>
      <input name="orderIndex" data-label="Ordre" type="number" min={0} max={10000} step={1} required defaultValue={chapter?.order_index ?? nextOrder} />
      <FieldError name="orderIndex" />
    </label>
  </div>;
}

/** « + Ajouter un chapitre » : formulaire en fenêtre modale. */
export function AddChapterDialog({ subjectId, nextOrder, triggerClassName = "button button-secondary button-small" }: { subjectId: string; nextOrder: number; triggerClassName?: string }) {
  return <EntityFormDialog mode="create" triggerLabel="Ajouter un chapitre" triggerClassName={triggerClassName} triggerIcon={<PlusIcon />}
    title="Ajouter un chapitre" description="Découpez votre matière en étapes." action={createChapter} hidden={{ subjectId }} successMessage="Chapitre ajouté.">
    <ChapterFields nextOrder={nextOrder} />
  </EntityFormDialog>;
}

/** « Modifier » : formulaire prérempli, récapitulatif des changements, puis confirmation. */
export function EditChapterDialog({ subjectId, chapter }: { subjectId: string; chapter: Chapter }) {
  return <EntityFormDialog mode="edit" triggerLabel="Modifier" triggerClassName="button button-secondary button-small" triggerIcon={<PencilIcon />}
    triggerAriaLabel={`Modifier le chapitre ${chapter.title}`}
    title="Modifier le chapitre" description={chapter.title} action={updateChapter} hidden={{ subjectId, id: chapter.id }} successMessage="Chapitre mis à jour.">
    <ChapterFields chapter={chapter} />
  </EntityFormDialog>;
}

export function DeleteChapterDialog({ subjectId, chapter, counts }: { subjectId: string; chapter: Chapter; counts: { concepts: number; documents: number } }) {
  return <DeleteDialog
    title={`Supprimer le chapitre « ${chapter.title} » ?`}
    consequences={chapterDeletionConsequences(counts)}
    triggerAriaLabel={`Supprimer le chapitre ${chapter.title}`}
    successMessage="Chapitre supprimé."
    action={() => {
      const formData = new FormData();
      formData.set("id", chapter.id);
      formData.set("subjectId", subjectId);
      return deleteChapter({}, formData);
    }}
  />;
}
