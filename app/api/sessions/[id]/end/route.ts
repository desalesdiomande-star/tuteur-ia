import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, localRateLimitError } from "@/lib/server/api-error";
import { consumeRouteAttempt } from "@/lib/server/rate-limit";
import { createClient } from "@/lib/supabase/server";

const idSchema = z.uuid();

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(claims?.claims?.sub);
  if (claimsError || !userId.success) {
    return apiError("auth", "Authentification requise.", 401);
  }

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return apiError("validation", "Identifiant de séance invalide.", 400);
  const routeLimit = consumeRouteAttempt("session-end", userId.data);
  if (!routeLimit.allowed) return localRateLimitError("rate-limit", "Trop de requêtes en peu de temps. Réessaie dans un instant.", routeLimit.retryAfterSeconds);

  const { data: session, error: readError } = await supabase.from("review_sessions")
    .select("id,status")
    .eq("id", id.data)
    .eq("user_id", userId.data)
    .maybeSingle();
  if (readError || !session) return apiError("not-found", "Séance introuvable.", 404);
  if (session.status === "ended") return NextResponse.json({ status: "ended" });
  if (session.status !== "active") return apiError("state", "Cette séance n’est plus active.", 409);

  const { error } = await supabase.from("review_sessions").update({
    status: "ended",
    ended_at: new Date().toISOString(),
  }).eq("id", session.id).eq("user_id", userId.data).eq("status", "active");
  if (error) return apiError("save", "La séance n’a pas pu être terminée.", 500);

  return NextResponse.json({ status: "ended" });
}
