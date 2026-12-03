import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(claims?.claims?.sub);

  if (claimsError || !userId.success) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const documentId = z.uuid().safeParse(params.get("documentId"));
  if (!documentId.success) {
    return NextResponse.json({ error: "Identifiant de document invalide." }, { status: 400 });
  }

  const { data: document, error: documentError } = await supabase
    .from("documents")
    .select("storage_path")
    .eq("id", documentId.data)
    .eq("user_id", userId.data)
    .maybeSingle();

  if (documentError || !document) {
    return NextResponse.json({ error: "Document introuvable." }, { status: 404 });
  }

  const { data, error } = await supabase.storage
    .from("coursematerials")
    .createSignedUrl(document.storage_path, 60, { download: true });

  if (error || !data?.signedUrl) {
    return NextResponse.json({ error: "Le lien de téléchargement n’a pas pu être créé." }, { status: 502 });
  }

  return NextResponse.json({ url: data.signedUrl }, { headers: { "Cache-Control": "no-store" } });
}
