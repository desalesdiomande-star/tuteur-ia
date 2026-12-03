import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AppShell } from "@/app/ui/AppShell";
import { SessionChat, type SessionChatMessage } from "@/app/ui/SessionChat";
import { getAuthenticatedClient } from "@/lib/supabase/auth";

export const dynamic = "force-dynamic";

const modeLabels: Record<string, string> = {
  comprendre: "Comprendre",
  réviser: "Réviser",
  quiz: "Quiz",
  examen: "Examen",
  ciblé: "Ciblé",
};

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { supabase, userId } = await getAuthenticatedClient();
  const { data: session, error: sessionError } = await supabase.from("review_sessions")
    .select("id,subject_id,mode,status,started_at,ended_at")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (sessionError || !session) notFound();

  const [{ data: subject }, { data: rows, error: messagesError }] = await Promise.all([
    session.subject_id
      ? supabase.from("subjects").select("id,name").eq("id", session.subject_id).eq("user_id", userId).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("messages").select("id,sequence_no,role,content,sources,created_at,client_message_id")
      .eq("session_id", session.id).eq("user_id", userId).order("sequence_no", { ascending: true }),
  ]);

  const messages: SessionChatMessage[] = (rows ?? []).flatMap((row) => {
    const role = z.enum(["user", "assistant"]).safeParse(row.role);
    const sources = z.array(z.unknown()).safeParse(row.sources);
    if (!role.success || !sources.success) return [];
    return [{
      id: row.id,
      sequence_no: row.sequence_no,
      role: role.data,
      content: row.content,
      sources: sources.data,
      created_at: row.created_at,
      client_message_id: row.client_message_id,
    }];
  });

  return (
    <AppShell>
      <div className="breadcrumb"><Link href="/sessions">Mes séances</Link><span>/</span><span>{subject?.name ?? "Séance"}</span></div>
      <div className="session-page-heading">
        <div><p className="eyebrow">{subject?.name ?? "MATIÈRE"}</p><h1>{modeLabels[session.mode] ?? session.mode}</h1><p className="page-intro">Séance commencée le {new Date(session.started_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</p></div>
        <Link className="text-link" href={subject ? `/subjects/${subject.id}` : "/subjects"}>Voir la matière <span aria-hidden="true">↗</span></Link>
      </div>
      {messagesError ? <div className="notice notice-error" role="alert">L’historique de cette séance n’a pas pu être chargé.</div>
        : <SessionChat key={session.id} sessionId={session.id} initialMessages={messages} initiallyEnded={session.status !== "active"} />}
    </AppShell>
  );
}
