"use client";

import { useActionState } from "react";
import { createChapter, deleteChapter, updateChapter } from "@/app/actions/chapters";
import type { MutationState } from "@/app/actions/subjects";
import { SubmitButton } from "@/app/ui/SubmitButton";

const initialState: MutationState = {};
type Chapter = { id: string; title: string; order_index: number };

export function ChapterForm({ subjectId, chapter }: { subjectId: string; chapter?: Chapter }) {
  const action = chapter ? updateChapter : createChapter;
  const [state, formAction] = useActionState(action, initialState);
  return (
    <form action={formAction} className="form-stack chapter-form">
      <input type="hidden" name="subjectId" value={subjectId} />
      {chapter ? <input type="hidden" name="id" value={chapter.id} /> : null}
      <label className="field">
        <span>Titre du chapitre</span>
        <input name="title" required maxLength={150} defaultValue={chapter?.title ?? ""} placeholder="Ex. La cellule" />
      </label>
      <label className="field field-order">
        <span>Ordre</span>
        <input name="orderIndex" type="number" min={0} max={10000} step={1} required defaultValue={chapter?.order_index ?? 0} />
      </label>
      {state.error ? <p className="form-message form-error" role="alert">{state.error}</p> : null}
      {state.success ? <p className="form-message form-success" role="status">{state.success}</p> : null}
      <SubmitButton>{chapter ? "Enregistrer" : "Ajouter le chapitre"}</SubmitButton>
    </form>
  );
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
