import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AppShell } from "@/app/ui/AppShell";
import { MODE_RULES, isTutorMode } from "@/lib/tutor/modes";
import { SessionChat, type SessionChatMessage } from "@/app/ui/SessionChat";
import { redactMessagesForSession } from "@/lib/tutor/correction";
import { EditSessionDialog } from "@/app/ui/SessionDialogs";
import { getAuthenticatedClient } from "@/lib/supabase/auth";
import { finalizeExam } from "@/lib/server/exam-finalize";
import { isPastDeadline } from "@/lib/tutor/exam";

export const dynamic = "force-dynamic";

const modeLabel = (mode: string) => (isTutorMode(mode) ? MODE_RULES[mode].label : mode);

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { supabase, userId } = await getAuthenticatedClient();
  const loadSession = () => supabase.from("review_sessions")
    .select("id,title,subject_id,mode,status,started_at,created_at,ended_at,deadline,mode_settings")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  let { data: session, error: sessionError } = await loadSession();
  if (sessionError || !session) notFound();
  // Échéance dépassée sans clic (onglet fermé) : clôture et correction côté serveur à la prochaine ouverture.
  if (session.mode === "examen" && session.status === "active" && session.started_at && isPastDeadline(session.deadline)) {
    await finalizeExam(supabase, userId, session.id, { onlyIfExpired: true }).catch(() => null);
    ({ data: session, error: sessionError } = await loadSession());
    if (sessionError || !session) notFound();
  }

  const [{ data: subject }, { data: rows, error: messagesError }, { data: assessments }] = await Promise.all([
    session.subject_id
      ? supabase.from("subjects").select("id,name").eq("id", session.subject_id).eq("user_id", userId).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("messages").select("id,sequence_no,role,content,sources,created_at,client_message_id,assessment_question")
      .eq("session_id", session.id).eq("user_id", userId).order("sequence_no", { ascending: true }),
    supabase.from("assessments").select("client_assessment_id,answer,score,assessment_result").eq("session_id", session.id).eq("user_id", userId),
  ]);
  const settings = session.mode_settings as { finalScore?: number; finalAnsweredCount?: number; questionCount?: number; finalPoints?: number; totalPoints?: number };
  const initialExamFinal = session.mode === "examen" && session.status !== "active"
    ? { score: settings.finalScore ?? 0, finalPoints: settings.finalPoints ?? null, totalPoints: settings.totalPoints ?? null, questionCount: settings.questionCount ?? (assessments ?? []).length, answeredCount: settings.finalAnsweredCount ?? (assessments ?? []).filter((item) => Boolean(item.answer)).length }
    : null;
  const assessmentByClientId = new Map((assessments ?? []).map((assessment) => [assessment.client_assessment_id, assessment]));

  const allMessages: SessionChatMessage[] = (rows ?? []).flatMap((row) => {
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
      assessment_question: row.assessment_question && typeof row.assessment_question === "object"
        ? {
            ...(row.assessment_question as NonNullable<SessionChatMessage["assessment_question"]>),
            answer: assessmentByClientId.get(row.client_message_id)?.answer ?? "",
          }
        : row.assessment_question,
    }];
  });
  // Examen en cours : aucune note, correction ni source n'est envoyée au navigateur.
  const messages = redactMessagesForSession(allMessages, session);

  return (
    <AppShell>
      <div className="breadcrumb"><Link href="/sessions">Mes séances</Link><span>/</span><span>{subject?.name ?? "Séance"}</span></div>
      <div className="session-page-heading">
        <div><p className="eyebrow">{subject?.name ?? "MATIÈRE"}</p><h1>{session.title || modeLabel(session.mode)}</h1><p className="page-intro">{session.title ? modeLabel(session.mode) + " · " : ""}{session.mode === "examen" && !session.started_at ? "Préparation créée le" : "Séance commencée le"} {new Date(session.started_at ?? session.created_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</p></div>
        <div className="section-actions">
          <EditSessionDialog sessionId={session.id} title={session.title} />
          <Link className="text-link" href={subject ? `/subjects/${subject.id}` : "/subjects"}>Voir la matière <span aria-hidden="true">↗</span></Link>
        </div>
      </div>
      {messagesError ? <div className="notice notice-error" role="alert">L’historique de cette séance n’a pas pu être chargé.</div>
        : <SessionChat key={session.id} sessionId={session.id} mode={session.mode} modeSettings={session.mode_settings} examStartedAt={session.started_at} examDeadline={session.deadline} serverNow={new Date().toISOString()} initialExamFinal={initialExamFinal} initialMessages={messages} initiallyEnded={session.status !== "active"} />}
    </AppShell>
  );
}
