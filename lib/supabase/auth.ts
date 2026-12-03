import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export async function getAuthenticatedClient() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(data?.claims?.sub);

  if (error || !userId.success) {
    redirect("/login");
  }

  return { supabase, userId: userId.data };
}
