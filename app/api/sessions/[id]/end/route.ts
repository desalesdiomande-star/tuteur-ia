import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const idSchema = z.uuid();

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(claims?.claims?.sub);
  if (claimsError || !userId.success) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Identifiant de séance invalide." }, { status: 400 });

  const { data: session, error: readError } = await supabase.from("review_sessions")
    .select("id,status")
    .eq("id", id.data)
    .eq("user_id", userId.data)
    .maybeSingle();
  if (readError || !session) return NextResponse.json({ error: "Séance introuvable." }, { status: 404 });
  if (session.status === "ended") return NextResponse.json({ status: "ended" });
  if (session.status !== "active") return NextResponse.json({ error: "Cette séance n’est plus active." }, { status: 409 });

  const { error } = await supabase.from("review_sessions").update({
    status: "ended",
    ended_at: new Date().toISOString(),
  }).eq("id", session.id).eq("user_id", userId.data).eq("status", "active");
  if (error) return NextResponse.json({ error: "La séance n’a pas pu être terminée." }, { status: 500 });

  return NextResponse.json({ status: "ended" });
}
