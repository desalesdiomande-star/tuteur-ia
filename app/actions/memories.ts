"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAuthenticatedClient } from "@/lib/supabase/auth";
import { consumeRouteAttempt } from "@/lib/server/rate-limit";
import type { MutationState } from "@/app/actions/subjects";

const deleteSchema = z.object({ memoryId: z.uuid(), subjectId: z.uuid() });

/** Supprime une mémoire pédagogique (RLS : seulement les siennes). Elle sera recalculée après une nouvelle évaluation. */
export async function deleteMemory(_state: MutationState, formData: FormData): Promise<MutationState> {
  const parsed = deleteSchema.safeParse({ memoryId: formData.get("memoryId"), subjectId: formData.get("subjectId") });
  if (!parsed.success) return { error: "Mémoire invalide." };
  const { supabase, userId } = await getAuthenticatedClient();
  if (!consumeRouteAttempt("memory-delete", userId).allowed) return { error: "Trop de suppressions en peu de temps. Réessaie dans une minute." };
  const { error } = await supabase.from("pedagogical_memories").delete().eq("id", parsed.data.memoryId).eq("user_id", userId);
  if (error) return { error: "La mémoire n’a pas pu être supprimée. Réessaie." };
  revalidatePath(`/subjects/${parsed.data.subjectId}/memory`);
  return { success: "Mémoire supprimée. Elle sera recalculée après la prochaine évaluation du concept." };
}
