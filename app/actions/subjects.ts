"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAuthenticatedClient } from "@/lib/supabase/auth";

export type MutationState = { error?: string; success?: string };

const subjectSchema = z.object({
  name: z.string().trim().min(1, "Le nom de la matière est obligatoire.").max(100, "100 caractères maximum."),
  description: z.string().trim().max(1000, "1000 caractères maximum."),
});

const idSchema = z.uuid({ error: "Identifiant invalide." });

function read(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function parseSubject(formData: FormData) {
  return subjectSchema.safeParse({
    name: read(formData, "name"),
    description: read(formData, "description"),
  });
}

export async function createSubject(_state: MutationState, formData: FormData): Promise<MutationState> {
  const parsed = parseSubject(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Vérifiez les champs." };

  const { supabase, userId } = await getAuthenticatedClient();
  const { error } = await supabase.from("subjects").insert({
    user_id: userId,
    name: parsed.data.name,
    description: parsed.data.description || null,
  });
  if (error) return { error: "La matière n’a pas pu être créée. Réessayez." };

  revalidatePath("/");
  revalidatePath("/subjects");
  return { success: "Matière créée." };
}

export async function updateSubject(_state: MutationState, formData: FormData): Promise<MutationState> {
  const id = idSchema.safeParse(read(formData, "id"));
  const parsed = parseSubject(formData);
  if (!id.success) return { error: id.error.issues[0]?.message ?? "Identifiant invalide." };
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Vérifiez les champs." };

  const { supabase } = await getAuthenticatedClient();
  const { error } = await supabase.from("subjects").update({
    name: parsed.data.name,
    description: parsed.data.description || null,
    updated_at: new Date().toISOString(),
  }).eq("id", id.data);
  if (error) return { error: "La matière n’a pas pu être mise à jour. Réessayez." };

  revalidatePath("/");
  revalidatePath("/subjects");
  revalidatePath(`/subjects/${id.data}`);
  return { success: "Modifications enregistrées." };
}

export async function deleteSubject(_state: MutationState, formData: FormData): Promise<MutationState> {
  const id = idSchema.safeParse(read(formData, "id"));
  if (!id.success) return { error: "Impossible de supprimer cette matière." };

  const { supabase } = await getAuthenticatedClient();
  const { error } = await supabase.from("subjects").delete().eq("id", id.data);
  if (error) return { error: "La matière n’a pas pu être supprimée. Réessayez." };

  revalidatePath("/");
  revalidatePath("/subjects");
  revalidatePath(`/subjects/${id.data}`);
  return { success: "Matière supprimée." };
}
