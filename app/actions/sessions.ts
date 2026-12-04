"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAuthenticatedClient } from "@/lib/supabase/auth";
import { zodFieldErrors } from "@/lib/forms/field-errors";
import type { MutationState } from "@/app/actions/subjects";

/** Titre d'une séance : seul champ modifiable (mode, matière et questions ne changent pas une fois créés). */
const sessionTitleSchema = z.object({
  id: z.uuid({ error: "Séance invalide." }),
  title: z.string().trim().max(120, "120 caractères maximum."),
});

function read(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export async function updateSessionTitle(_state: MutationState, formData: FormData): Promise<MutationState> {
  const parsed = sessionTitleSchema.safeParse({ id: read(formData, "id"), title: read(formData, "title") });
  if (!parsed.success) return zodFieldErrors(parsed.error.issues);

  const { supabase, userId } = await getAuthenticatedClient();
  const { data, error } = await supabase.from("review_sessions")
    .update({ title: parsed.data.title || null })
    .eq("id", parsed.data.id).eq("user_id", userId)
    .select("id,subject_id").maybeSingle();
  if (error || !data) return { error: "La séance n’a pas pu être modifiée. Réessayez." };

  revalidatePath("/sessions");
  revalidatePath(`/sessions/${data.id}`);
  if (data.subject_id) revalidatePath(`/subjects/${data.subject_id}`);
  return { success: "Séance mise à jour." };
}
