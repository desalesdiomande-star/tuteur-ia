"use client";

import { useActionState } from "react";
import { createSubject, deleteSubject, updateSubject } from "@/app/actions/subjects";
import type { MutationState } from "@/app/actions/subjects";
import { SubmitButton } from "@/app/ui/SubmitButton";

const initialState: MutationState = {};

type Subject = { id: string; name: string; description: string | null };

export function SubjectForm({ subject }: { subject?: Subject }) {
  const action = subject ? updateSubject : createSubject;
  const [state, formAction] = useActionState(action, initialState);

  return (
    <form action={formAction} className="form-stack">
      {subject ? <input type="hidden" name="id" value={subject.id} /> : null}
      <label className="field">
        <span>Nom de la matière</span>
        <input name="name" required maxLength={100} defaultValue={subject?.name ?? ""} placeholder="Ex. Biologie" />
      </label>
      <label className="field">
        <span>Description <small>Facultatif</small></span>
        <textarea name="description" rows={3} maxLength={1000} defaultValue={subject?.description ?? ""} placeholder="Les thèmes que vous souhaitez travailler…" />
      </label>
      {state.error ? <p className="form-message form-error" role="alert">{state.error}</p> : null}
      {state.success ? <p className="form-message form-success" role="status">{state.success}</p> : null}
      <SubmitButton>{subject ? "Enregistrer" : "Créer la matière"}</SubmitButton>
    </form>
  );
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
