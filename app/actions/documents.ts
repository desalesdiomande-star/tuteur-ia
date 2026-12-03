"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAuthenticatedClient } from "@/lib/supabase/auth";
import type { MutationState } from "@/app/actions/subjects";

export async function archiveDocument(_state: MutationState, formData: FormData): Promise<MutationState> {
  const parsed = z.object({
    documentId: z.uuid(),
    subjectId: z.uuid(),
  }).safeParse({
    documentId: formData.get("documentId"),
    subjectId: formData.get("subjectId"),
  });

  if (!parsed.success) return { error: "Identifiant de document invalide." };

  const { supabase } = await getAuthenticatedClient();
  const { error } = await supabase.from("documents").update({
    status: "archived",
    error_message: null,
    updated_at: new Date().toISOString(),
  }).eq("id", parsed.data.documentId);

  if (error) return { error: "Le document n’a pas pu être archivé." };

  revalidatePath(`/subjects/${parsed.data.subjectId}`);
  revalidatePath("/");
  return { success: "Document archivé." };
}
