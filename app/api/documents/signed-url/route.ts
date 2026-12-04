import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, localRateLimitError } from "@/lib/server/api-error";
import { consumeRouteAttempt } from "@/lib/server/rate-limit";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(claims?.claims?.sub);

  if (claimsError || !userId.success) {
    return apiError("auth", "Authentification requise.", 401);
  }

  const params = new URL(request.url).searchParams;
  const documentId = z.uuid().safeParse(params.get("documentId"));
  if (!documentId.success) {
    return apiError("validation", "Identifiant de document invalide.", 400);
  }
  const routeLimit = consumeRouteAttempt("signed-url", userId.data);
  if (!routeLimit.allowed) return localRateLimitError("rate-limit", "Trop de liens demandés. Réessaie dans un instant.", routeLimit.retryAfterSeconds);

  const { data: document, error: documentError } = await supabase
    .from("documents")
    .select("storage_path")
    .eq("id", documentId.data)
    .eq("user_id", userId.data)
    .maybeSingle();

  if (documentError || !document) {
    return apiError("not-found", "Document introuvable.", 404);
  }

  const { data, error } = await supabase.storage
    .from("coursematerials")
    .createSignedUrl(document.storage_path, 60, { download: true });

  if (error || !data?.signedUrl) {
    return apiError("upstream", "Le lien de téléchargement n’a pas pu être créé.", 502);
  }

  return NextResponse.json({ url: data.signedUrl }, { headers: { "Cache-Control": "no-store" } });
}
