"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAuthenticatedClient } from "@/lib/supabase/auth";
import { consumeRouteAttempt } from "@/lib/server/rate-limit";

const deleteSchema = z.object({ memoryId: z.uuid(), subjectId: z.uuid() });

/** Supprime une mémoire pédagogique (RLS : seulement les siennes). Elle sera recalculée après une nouvelle évaluation. */
export async function deleteMemory(formData: FormData): Promise<void> {
  const parsed = deleteSchema.safeParse({ memoryId: formData.get("memoryId"), subjectId: formData.get("subjectId") });
  if (!parsed.success) return;
  const { supabase, userId } = await getAuthenticatedClient();
  if (!consumeRouteAttempt("memory-delete", userId).allowed) return;
  await supabase.from("pedagogical_memories").delete().eq("id", parsed.data.memoryId).eq("user_id", userId);
  revalidatePath(`/subjects/${parsed.data.subjectId}/memory`);
}
