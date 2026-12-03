"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAuthenticatedClient } from "@/lib/supabase/auth";
import type { MutationState } from "@/app/actions/subjects";

const chapterSchema = z.object({
  title: z.string().trim().min(1, "Le titre du chapitre est obligatoire.").max(150, "150 caractères maximum."),
  orderIndex: z.coerce.number().int("L’ordre doit être un nombre entier.").min(0, "L’ordre doit être positif.").max(10000),
  subjectId: z.uuid({ error: "Matière invalide." }),
});
const idSchema = z.uuid({ error: "Identifiant invalide." });

function read(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function parseChapter(formData: FormData) {
  return chapterSchema.safeParse({
    title: read(formData, "title"),
    orderIndex: read(formData, "orderIndex"),
    subjectId: read(formData, "subjectId"),
  });
}

export async function createChapter(_state: MutationState, formData: FormData): Promise<MutationState> {
  const parsed = parseChapter(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Vérifiez les champs." };

  const { supabase, userId } = await getAuthenticatedClient();
  const { error } = await supabase.from("chapters").insert({
    user_id: userId,
    subject_id: parsed.data.subjectId,
    title: parsed.data.title,
    order_index: parsed.data.orderIndex,
  });
  if (error) return { error: "Le chapitre n’a pas pu être créé. Vérifiez la matière et réessayez." };

  revalidatePath(`/subjects/${parsed.data.subjectId}`);
  revalidatePath("/");
  return { success: "Chapitre créé." };
}

export async function updateChapter(_state: MutationState, formData: FormData): Promise<MutationState> {
  const id = idSchema.safeParse(read(formData, "id"));
  const parsed = parseChapter(formData);
  if (!id.success) return { error: "Identifiant de chapitre invalide." };
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Vérifiez les champs." };

  const { supabase } = await getAuthenticatedClient();
  const { error } = await supabase.from("chapters").update({
    subject_id: parsed.data.subjectId,
    title: parsed.data.title,
    order_index: parsed.data.orderIndex,
  }).eq("id", id.data);
  if (error) return { error: "Le chapitre n’a pas pu être mis à jour. Réessayez." };

  revalidatePath(`/subjects/${parsed.data.subjectId}`);
  revalidatePath("/");
  return { success: "Modifications enregistrées." };
}

export async function deleteChapter(_state: MutationState, formData: FormData): Promise<MutationState> {
  const id = idSchema.safeParse(read(formData, "id"));
  const subjectId = idSchema.safeParse(read(formData, "subjectId"));
  if (!id.success || !subjectId.success) return { error: "Impossible de supprimer ce chapitre." };

  const { supabase } = await getAuthenticatedClient();
  const { error } = await supabase.from("chapters").delete().eq("id", id.data);
  if (error) return { error: "Le chapitre n’a pas pu être supprimé. Réessayez." };

  revalidatePath(`/subjects/${subjectId.data}`);
  revalidatePath("/");
  return { success: "Chapitre supprimé." };
}
