"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { VoiceDictation } from "@/app/ui/VoiceDictation";
import { TutorMarkdown } from "@/app/ui/TutorMarkdown";
import { useTutorSpeech } from "@/app/ui/useTutorSpeech";
import { remainingExamQuestionIndexes } from "@/lib/tutor/exam-preparation";
import { plural } from "@/lib/tutor/exam";
import { formatFrenchNumber, formatScoreOn20 } from "@/lib/tutor/score";
import { recognizeMcqAnswer } from "@/lib/tutor/assessment";
import { VERDICT_LABELS, examRecap, mergeExamResults, questionScale, questionVerdict, recapTotals, submitConfirmation } from "@/lib/tutor/correction";
import { earnedPointsOf, formatPoints, formatQuestionPoints } from "@/lib/tutor/exam-scale";
import { rulesFor } from "@/lib/tutor/modes";
import { SourceList } from "@/app/ui/SourceList";

export type SessionChatMessage = {
  id: string;
  sequence_no: number;
  role: "user" | "assistant";
  content: string;
  sources: unknown[];
  created_at: string;
  client_message_id: string;
  assessment_question?: {
    assessmentId: string;
    clientAssessmentId: string;
    type: "mcq" | "open";
    prompt: string;
    options?: Record<"A" | "B" | "C" | "D", string>;
    sources: unknown[];
    concepts: string[];
    answer?: string;
    /** Barème de la question (points). */
    points?: number;
    result?: { score: number; result: Record<string, unknown> };
  } | null;
};

type PendingMessage = { clientMessageId: string; message: string };
const AUTO_PLAY_KEY = "tuteur:lecture-automatique";
/** Attente maximale acceptée côté navigateur avant de reprendre seul après une limite Groq par minute. */
const MAX_CLIENT_RATE_LIMIT_WAIT_SECONDS = 60;
let memoryAutoPlay = false;

async function waitWithCountdown(seconds: number, onTick: (remaining: number | null) => void) {
  for (let remaining = Math.ceil(seconds); remaining > 0; remaining -= 1) {
    onTick(remaining);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  onTick(null);
}

function readAutoPlayPreference() {
  try { return window.localStorage.getItem(AUTO_PLAY_KEY) === "true"; } catch { return memoryAutoPlay; }
}

function subscribeAutoPlay(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(AUTO_PLAY_KEY, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(AUTO_PLAY_KEY, listener);
  };
}

function lastUnansweredMessage(messages: SessionChatMessage[]): PendingMessage | null {
  const last = messages.at(-1);
  return last?.role === "user" ? { clientMessageId: last.client_message_id, message: last.content } : null;
}

export function SessionChat({
  sessionId,
  initialMessages,
  initiallyEnded,
  mode,
  modeSettings,
  examStartedAt,
  examDeadline,
  serverNow,
  initialExamFinal,
}: {
  sessionId: string;
  initialMessages: SessionChatMessage[];
  initiallyEnded: boolean;
  mode: string;
  modeSettings: unknown;
  examStartedAt: string | null;
  examDeadline: string | null;
  serverNow: string;
  initialExamFinal: ExamFinal | null;
}) {
  const router = useRouter();
  const [messages, setMessages] = useState(initialMessages);
  const [initialSnapshot, setInitialSnapshot] = useState(initialMessages);
  if (initialSnapshot !== initialMessages) {
    setInitialSnapshot(initialMessages);
    setMessages(initialMessages);
  }
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(initiallyEnded || mode === "examen");
  const [ended, setEnded] = useState(initiallyEnded);
  const [notice, setNotice] = useState(initiallyEnded ? "Séance terminée : l’historique reste consultable." : mode === "examen" ? "" : "Connexion au fil de la séance…");
  const [error, setError] = useState("");
  const [retryMessage, setRetryMessage] = useState<PendingMessage | null>(() => lastUnansweredMessage(initialMessages));
  const [resumeAttempt, setResumeAttempt] = useState(0);
  const [assessmentBusy, setAssessmentBusy] = useState(false);
  const [assessmentError, setAssessmentError] = useState("");
  const [examRemaining, setExamRemaining] = useState<number | null>(null);
  const [examFinal, setExamFinal] = useState<ExamFinal | null>(initialExamFinal);
  const [examStarted, setExamStarted] = useState(Boolean(examStartedAt));
  const [activeExamDeadline, setActiveExamDeadline] = useState(examDeadline);
  const [serverClockOffset, setServerClockOffset] = useState(() => Date.parse(serverNow) - Date.now());
  const examSettings = modeSettings && typeof modeSettings === "object" ? modeSettings as { questionCount?: number; durationMinutes?: number } : {};
  const plannedQuestions = examSettings.questionCount ?? 10;
  const examQuestions = messages.filter((message) => message.role === "assistant" && message.assessment_question).slice(0, plannedQuestions);
  const [preparedCount, setPreparedCount] = useState(examQuestions.length);
  const [preparingExam, setPreparingExam] = useState(false);
  const [examPreparationError, setExamPreparationError] = useState("");
  const [examStartError, setExamStartError] = useState("");
  const [examRateLimitWait, setExamRateLimitWait] = useState<number | null>(null);
  const [assessmentEmpty, setAssessmentEmpty] = useState("");
  const rules = rulesFor(mode);
  const autoPlay = useSyncExternalStore(subscribeAutoPlay, readAutoPlayPreference, () => false);
  const autoPlayRef = useRef(autoPlay);
  const speech = useTutorSpeech();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const examAutoFinalize = useRef(false);
  const examPreparationStarted = useRef(false);
  const examPreparationIds = useRef<string[]>([]);
  const examSubmitRef = useRef<(() => void) | null>(null);
  const [examSubmitAvailable, setExamSubmitAvailable] = useState(false);
  const [examSubmitting, setExamSubmitting] = useState(false);
  const registerExamSubmit = useCallback((submit: (() => void) | null) => { examSubmitRef.current = submit; setExamSubmitAvailable(Boolean(submit)); }, []);
  const showExamResults = useCallback((result: ExamEndResult) => {
    setEnded(true); setReady(false);
    setExamFinal({ score: result.score, finalPoints: result.finalPoints ?? null, totalPoints: result.totalPoints ?? null, questionCount: result.questionCount, answeredCount: result.answeredCount });
    // Correction de toutes les questions affichée immédiatement, sans attendre le rechargement de la page.
    if (result.results?.length) setMessages((current) => mergeExamResults(current, result.results!));
  }, []);
  const [examPreparationExhausted, setExamPreparationExhausted] = useState(false);

  useEffect(() => { autoPlayRef.current = autoPlay; }, [autoPlay]);
  useEffect(() => {
    if (mode !== "examen" || !activeExamDeadline) return;
    const update = () => setExamRemaining(Math.max(0, Math.ceil((new Date(activeExamDeadline).getTime() - (Date.now() + serverClockOffset)) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [activeExamDeadline, mode, serverClockOffset]);

  useEffect(() => {
    if (mode === "examen" && examRemaining === 0 && !ended && !examAutoFinalize.current) {
      examAutoFinalize.current = true;
      void (async () => {
        setBusy(true);
        const response = await fetch(`/api/sessions/${sessionId}/finalize-exam`, { method: "POST", cache: "no-store", signal: AbortSignal.timeout(190_000) });
        const result = await response.json().catch(() => null) as (Partial<ExamEndResult> & { error?: string; status?: string }) | null;
        if (!response.ok || result?.status !== "ended") setError(result?.error ?? "La correction automatique de l'examen a échoué. Termine-le à nouveau.");
        else {
          showExamResults({ score: result.score ?? 0, finalPoints: result.finalPoints ?? null, totalPoints: result.totalPoints ?? null, questionCount: result.questionCount ?? 0, answeredCount: result.answeredCount ?? 0, results: result.results });
          setNotice("Temps écoulé : l'examen est corrigé.");
          router.refresh();
        }
        setBusy(false);
      })().catch(() => { setError("La correction automatique de l'examen est indisponible. Réessaie de le terminer."); setBusy(false); });
    }
  }, [examRemaining, ended, mode, router, sessionId, showExamResults]);

  async function requestQuestion() {
    if (assessmentBusy || busy || ended) return;
    setAssessmentBusy(true);
    setAssessmentError("");
    try {
      const response = await fetch(`/api/sessions/${sessionId}/questions`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientAssessmentId: crypto.randomUUID() }),
        cache: "no-store", signal: AbortSignal.timeout(185_000),
      });
      const data = await response.json().catch(() => null) as { error?: string; message?: string; step?: string } | null;
      if (response.status === 409 && data?.step === "no-measure") {
        setAssessmentEmpty(data.message ?? "Aucun concept n’a encore été mesuré.");
        return;
      }
      if (!response.ok) throw new Error(data?.message ?? data?.error ?? "La question n'a pas pu être générée. Réessaie.");
      setAssessmentEmpty("");
      router.refresh();
    } catch (error) {
      setAssessmentError(error instanceof Error ? error.message : "La question n'a pas pu être générée. Réessaie.");
    } finally { setAssessmentBusy(false); }
  }

  async function prepareExam() {
    if (preparingExam || examStarted || mode !== "examen") return;
    setPreparingExam(true);
    setExamPreparationError("");
    const preparedIds = messages.filter((message) => message.role === "assistant" && message.assessment_question)
      .map((message) => message.assessment_question!.clientAssessmentId);
    const indexes = remainingExamQuestionIndexes(preparedIds, plannedQuestions);
    let count = Math.min(new Set(preparedIds).size, plannedQuestions);
    setPreparedCount(count);
    try {
      // Génération strictement séquentielle : une question à la fois, dans l'ordre.
      for (let position = 0, waited = false; position < indexes.length;) {
        const index = indexes[position]!;
        const clientAssessmentId = examPreparationIds.current[index] ?? crypto.randomUUID();
        examPreparationIds.current[index] = clientAssessmentId;
        const response = await fetch(`/api/sessions/${sessionId}/questions`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientAssessmentId }), cache: "no-store", signal: AbortSignal.timeout(185_000),
        });
        const data = await response.json().catch(() => null) as {
          error?: string;
          message?: string;
          step?: string;
          retryAfterSeconds?: number | null;
          limitType?: string;
          question?: NonNullable<SessionChatMessage["assessment_question"]>;
          assessmentId?: string;
        } | null;
        // Limite par minute : attendre le délai indiqué puis reprendre la même question (une fois par question).
        if (response.status === 429 && !waited && data?.limitType !== "daily"
          && typeof data?.retryAfterSeconds === "number" && data.retryAfterSeconds <= MAX_CLIENT_RATE_LIMIT_WAIT_SECONDS) {
          waited = true;
          await waitWithCountdown(Math.max(1, data.retryAfterSeconds), setExamRateLimitWait);
          continue;
        }
        if (response.status === 409 && data?.step === "no-distinct-question") {
          // Contenu insuffisant pour d'autres questions distinctes : on s'arrête, jamais de doublon.
          setExamPreparationExhausted(true);
          throw new Error(data.message ?? "Plus aucune question distincte ne peut être préparée.");
        }
        if (!response.ok || !data?.question) throw new Error(data?.message ?? data?.error ?? "La question n’a pas pu être préparée.");
        position += 1;
        waited = false;
        const question = data.question;
        setMessages((current) => current.some((message) => message.client_message_id === clientAssessmentId)
          ? current
          : [...current, {
              id: question.assessmentId ?? data.assessmentId ?? clientAssessmentId,
              sequence_no: (current.at(-1)?.sequence_no ?? 0) + 1,
              role: "assistant" as const,
              content: question.prompt,
              sources: question.sources,
              created_at: new Date().toISOString(),
              client_message_id: clientAssessmentId,
              assessment_question: question,
            }]);
        count += 1;
        setPreparedCount(count);
      }
      router.refresh();
    } catch (caught) {
      setExamPreparationError(caught instanceof Error ? caught.message : "La préparation a échoué. Réessaie.");
    } finally {
      setExamRateLimitWait(null);
      setPreparingExam(false);
    }
  }

  async function startExam(allowPartial: boolean) {
    if (busy || examStarted) return;
    setBusy(true);
    setExamStartError("");
    try {
      const response = await fetch(`/api/sessions/${sessionId}/start-exam`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowPartial }), cache: "no-store", signal: AbortSignal.timeout(20_000),
      });
      const data = await response.json().catch(() => null) as { error?: string; status?: string; deadline?: string; serverNow?: string } | null;
      if (!response.ok || data?.status !== "started" || !data.deadline) throw new Error(data?.error ?? "L’examen n’a pas pu démarrer.");
      setActiveExamDeadline(data.deadline);
      if (data.serverNow) setServerClockOffset(Date.parse(data.serverNow) - Date.now());
      setExamStarted(true);
      setReady(true);
      setNotice("");
      router.refresh();
    } catch (caught) {
      setExamStartError(caught instanceof Error ? caught.message : "L’examen n’a pas pu démarrer. Réessaie.");
    } finally { setBusy(false); }
  }

  // One automatic attempt per page mount; explicit retries call prepareExam with current state.
  useEffect(() => {
    if (mode !== "examen" || examStarted || ended || examPreparationStarted.current) return;
    examPreparationStarted.current = true;
    void prepareExam();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, examStarted, ended]);

  function changeAutoPlay(enabled: boolean) {
    memoryAutoPlay = enabled;
    autoPlayRef.current = enabled;
    try { window.localStorage.setItem(AUTO_PLAY_KEY, String(enabled)); } catch { /* Session preference stays in memory. */ }
    window.dispatchEvent(new Event(AUTO_PLAY_KEY));
  }

  useEffect(() => {
    if (initiallyEnded) return;
    if (mode === "examen") {
      return;
    }
    let cancelled = false;
    let pendingTimer: ReturnType<typeof setTimeout> | undefined;

    void (async () => {
      try {
        const response = await fetch(`/api/sessions/${sessionId}/resume`, {
          method: "POST",
          cache: "no-store",
          signal: AbortSignal.timeout(125_000),
        });
        const result = await response.json().catch(() => null) as { error?: string; status?: string } | null;
        if (cancelled) return;
        if (response.status === 202 && result?.status === "pending" && resumeAttempt === 0) {
          setNotice("Le fil est en cours de préparation…");
          pendingTimer = setTimeout(() => setResumeAttempt(1), 3_000);
          return;
        }
        if (!response.ok || result?.status !== "ready") {
          setError(result?.error ?? "Le fil du tuteur n’a pas pu être repris.");
          setNotice("");
          return;
        }
        setReady(true);
        setError("");
        setNotice("");
      } catch {
        if (cancelled) return;
        setError("La connexion au fil a dépassé le délai. Réessaie.");
        setNotice("");
      }
    })();

    return () => {
      cancelled = true;
      if (pendingTimer) clearTimeout(pendingTimer);
    };
  }, [initiallyEnded, mode, resumeAttempt, sessionId]);

  async function send(messageToSend: PendingMessage) {
    setBusy(true);
    setError("");
    setRetryMessage(messageToSend);
    setMessages((current) => current.some((item) => item.client_message_id === messageToSend.clientMessageId)
      ? current
      : [...current, {
        id: messageToSend.clientMessageId,
        sequence_no: (current.at(-1)?.sequence_no ?? 0) + 1,
        role: "user",
        content: messageToSend.message,
        sources: [],
        created_at: new Date().toISOString(),
        client_message_id: messageToSend.clientMessageId,
      }]);

    try {
      const response = await fetch(`/api/sessions/${sessionId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(messageToSend),
        cache: "no-store",
        signal: AbortSignal.timeout(185_000),
      });
      const result = await response.json().catch(() => null) as {
        error?: string;
        userMessage?: SessionChatMessage;
        assistantMessage?: SessionChatMessage;
      } | null;
      if (!response.ok || !result?.assistantMessage || !result.userMessage) {
        setError(result?.error ?? "La réponse du tuteur n’a pas été enregistrée. Réessaie le même message.");
        router.refresh();
        return;
      }

      setMessages((current) => {
        const withoutPending = current.filter((item) => item.client_message_id !== messageToSend.clientMessageId);
        return [...withoutPending, result.userMessage!, result.assistantMessage!].sort((a, b) => a.sequence_no - b.sequence_no);
      });
      setRetryMessage(null);
      setDraft("");
      if (autoPlayRef.current) void speech.play(result.assistantMessage.id, result.assistantMessage.content);
      router.refresh();
    } catch {
      setError("Le délai de réponse est dépassé. Ton message est conservé ; clique sur Réessayer.");
      router.refresh();
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || !ready || ended || busy) return;
    if (autoPlayRef.current) speech.unlockAudio();
    void send({ clientMessageId: crypto.randomUUID(), message });
  }

  async function endSession() {
    if (busy || ended) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(mode === "examen" ? `/api/sessions/${sessionId}/finalize-exam` : `/api/sessions/${sessionId}/end`, { method: "POST", cache: "no-store", signal: AbortSignal.timeout(190_000) });
      const result = await response.json().catch(() => null) as { error?: string; status?: string; score?: number; questionCount?: number; answeredCount?: number } | null;
      if (!response.ok || result?.status !== "ended") {
        setError(result?.error ?? "La séance n’a pas pu être terminée.");
        return;
      }
      setEnded(true);
      setReady(false);
      setNotice("Séance terminée : l’historique reste consultable.");
      if (mode === "examen" && result?.score !== undefined) setExamFinal({ score: result.score, questionCount: result.questionCount ?? 0, answeredCount: result.answeredCount ?? 0 });
      router.refresh();
    } catch {
      setError("La séance n’a pas pu être terminée. Réessaie.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="session-workspace">
      <div className="session-chat-topbar">
        <div><span className={`session-connection-dot${ready ? " online" : ""}`} /><span>{mode === "examen" ? ended ? "Examen terminé" : examStarted ? "Examen en cours" : "Préparation de l’examen" : ended ? "Lecture seule" : ready ? "Tuteur connecté" : "Connexion au tuteur"}</span></div>
        {mode !== "examen" ? <label className="session-autoplay-option"><input type="checkbox" checked={autoPlay} onChange={(event) => changeAutoPlay(event.currentTarget.checked)} /> Lecture automatique</label> : null}
        {mode === "examen" && examStarted && !ended && examRemaining !== null ? <strong role="timer" className="exam-timer">{Math.floor(examRemaining / 60)}:{String(examRemaining % 60).padStart(2, "0")}</strong> : null}
        {mode === "examen" && examStarted && !ended && examSubmitAvailable ? <button className="button button-primary session-end-button exam-submit-header" type="button" disabled={examSubmitting} onClick={() => examSubmitRef.current?.()}>{examSubmitting ? "Correction…" : "Rendre l’examen"}</button> : null}
        {mode !== "examen" && !ended ? <button className="button button-secondary session-end-button" type="button" disabled={busy} onClick={endSession}>{busy ? "Patiente…" : "Terminer la séance"}</button> : null}
      </div>
      {examFinal ? <div className="notice exam-final-note" role="status"><strong>Note finale : {formatExamFinal(examFinal)}</strong> — somme des points obtenus aux {plural(examFinal.questionCount, "question")} ({plural(examFinal.answeredCount, "réponse donnée", "réponses données")})</div> : null}

      {notice ? <p className="session-notice" role="status">{notice}</p> : null}
      {error ? (
        <div className="session-error" role="alert">
          <p>{error}</p>
          {!ready && !ended ? <button type="button" className="text-link" onClick={() => setResumeAttempt((attempt) => attempt + 1)}>Réessayer la connexion</button> : null}
        </div>
      ) : null}

      {mode === "examen" ? !examStarted ? <section className="exam-preparation" aria-live="polite">
        <p className="eyebrow">MODE EXAMEN</p>
        <h2>{preparingExam ? "Préparation de l’examen…" : examPreparationError ? "La préparation est interrompue" : "Questions prêtes"}</h2>
        <p role="status">{preparedCount}/{plannedQuestions} {preparedCount <= 1 ? "question préparée" : "questions préparées"}. Le chronomètre démarre au lancement.</p>
        {examRateLimitWait !== null ? <p className="notice" role="status">Limite de débit Groq atteinte : reprise automatique dans {examRateLimitWait} s.</p> : null}
        {examPreparationError ? <p className="form-error" role="alert">{examPreparationError}</p> : null}
        {examStartError ? <p className="form-error" role="alert">{examStartError}</p> : null}
        {preparingExam ? <div className="exam-progress" role="progressbar" aria-valuenow={preparedCount} aria-valuemin={0} aria-valuemax={plannedQuestions}><span style={{ width: `${Math.round((preparedCount / plannedQuestions) * 100)}%` }} /></div> : null}
        {examPreparationError && preparedCount > 0 ? <button className="button button-primary" type="button" disabled={busy} onClick={() => void startExam(true)}>{preparedCount === 1 ? "Commencer avec la question prête" : `Commencer avec les ${preparedCount} questions prêtes`}</button> : null}
        {examPreparationError && !examPreparationExhausted ? <button className="button button-secondary" type="button" disabled={preparingExam} onClick={() => void prepareExam()}>Réessayer la préparation</button> : null}
        {!preparingExam && !examPreparationError && preparedCount === plannedQuestions ? <button className="button button-primary" type="button" disabled={busy} onClick={() => void startExam(false)}>{busy ? "Démarrage…" : "Démarrer l’examen"}</button> : null}
      </section> : <ExamWorkspace
        questions={examQuestions.map((message) => message.assessment_question!).filter(Boolean)}
        sessionId={sessionId}
        ended={ended}
        registerSubmit={registerExamSubmit}
        onSubmittingChange={setExamSubmitting}
        onEnded={(result) => { showExamResults(result); setNotice("Examen corrigé : parcours chaque question avec le récapitulatif ou les numéros."); router.refresh(); }}
      /> : <div className="session-messages" aria-live="polite">
        {messages.length ? messages.map((message) => (
          <article className={`session-message message-${message.role}`} key={message.id}>
            <div className="session-message-label">{message.role === "user" ? "Vous" : "Tuteur"}</div>
            {message.role === "assistant" ? <TutorMarkdown content={message.content} /> : <p>{message.content}</p>}
            {message.assessment_question ? <AssessmentQuestionPanel
              question={message.assessment_question}
              sessionId={sessionId}
              mode={mode}
              onSaved={() => router.refresh()}
            /> : null}
            {message.role === "assistant" ? (
              <div className="tutor-speech-controls">
                {speech.activeMessageId === message.id && speech.status !== "error" ? (
                  <>
                    <span role="status">{speech.status === "loading" ? "Préparation audio…" : `${speech.engineLabel} · ${speech.status === "paused" ? "en pause" : "lecture en cours"}`}</span>
                    {speech.status === "playing" ? <button type="button" onClick={speech.pause}>Pause</button> : null}
                    {speech.status === "paused" ? <button type="button" onClick={speech.resume}>Reprendre</button> : null}
                    <button type="button" onClick={speech.stop}>Arrêter</button>
                  </>
                ) : <button type="button" onClick={() => void speech.play(message.id, message.content)}>
                  <svg aria-hidden="true" viewBox="0 0 20 20" width="15" height="15" fill="none"><path d="M3.5 8v4h3l4 3V5l-4 3h-3Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/><path d="M13 7a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>
                  Écouter
                </button>}
                {speech.activeMessageId === message.id && speech.error ? <span className="tutor-speech-error" role="alert">{speech.error}</span> : null}
              </div>
            ) : null}
            {message.role === "assistant" && !message.assessment_question ? <SourceList sources={message.sources} /> : null}
          </article>
        )) : (
          <div className="empty-card session-empty"><span className="empty-icon">✳</span><h2>La séance commence ici.</h2><p>Pose ta première question sur les cours de cette matière.</p></div>
        )}
        {busy && messages.at(-1)?.role === "user" ? <p className="session-thinking" role="status">Le tuteur prépare sa réponse…</p> : null}
        {!ended && rules.graded ? <div className="session-assessment-actions">
          {assessmentEmpty ? <div className="empty-card compact-empty" role="status">
            <h2>Rien à cibler pour l’instant</h2>
            <p>{assessmentEmpty}</p>
          </div> : null}
          {assessmentError ? <p className="form-error" role="alert">{assessmentError}</p> : null}
          <button className="button button-secondary" type="button" disabled={assessmentBusy || busy || examRemaining === 0} onClick={() => void requestQuestion()}>
            {assessmentBusy ? "Préparation de la question…" : "Question suivante"}
          </button>
        </div> : null}
      </div>}

      {mode !== "examen" && retryMessage && !ended ? (
        <div className="session-retry-panel">
          <span>Ce message est conservé et attend une réponse.</span>
          <button className="button button-secondary" type="button" disabled={busy || !ready} onClick={() => void send(retryMessage)}>
            {busy ? "Nouvel essai…" : "Réessayer le message"}
          </button>
        </div>
      ) : null}

      {rules.freeChat && !ended ? <>
        <form className="session-composer" onSubmit={submit}>
          <label className="sr-only" htmlFor="session-message">Ton message</label>
          <textarea
            ref={inputRef}
            id="session-message"
            value={draft}
            maxLength={4_000}
            rows={3}
            placeholder={ready ? "Écris ta question…" : "Connexion au tuteur en cours…"}
            disabled={!ready || busy || Boolean(retryMessage)}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
          <VoiceDictation disabled={!ready || busy || Boolean(retryMessage)} onTranscription={setDraft} />
          <div><small>{draft.length}/4000</small><button className="button button-primary" type="submit" disabled={!ready || busy || Boolean(retryMessage) || !draft.trim()}>{busy ? "Envoi…" : "Envoyer"} <span aria-hidden="true">↑</span></button></div>
        </form>
      </> : null}
    </section>
  );
}

/** Note finale : `finalPoints` = somme des points obtenus, sur `totalPoints` (20). Anciens examens : pourcentage. */
export type ExamFinal = { score: number; finalPoints?: number | null; totalPoints?: number | null; questionCount: number; answeredCount: number };
type ExamEndResult = ExamFinal & { results?: { clientAssessmentId: string; score: number; result: Record<string, unknown> }[] };

function formatExamFinal(final: ExamFinal) {
  return typeof final.finalPoints === "number" && typeof final.totalPoints === "number"
    ? `${formatPoints(final.finalPoints)}/${formatPoints(final.totalPoints)}`
    : formatScoreOn20(final.score);
}

function ExamWorkspace({ questions, sessionId, ended, onEnded, registerSubmit, onSubmittingChange }: {
  questions: NonNullable<SessionChatMessage["assessment_question"]>[];
  sessionId: string;
  ended: boolean;
  onEnded: (result: ExamEndResult) => void;
  /** Donne à l'en-tête de la séance l'accès à « Rendre l'examen ». */
  registerSubmit: (submit: (() => void) | null) => void;
  onSubmittingChange: (submitting: boolean) => void;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>(() => Object.fromEntries(questions.map((question) => [question.clientAssessmentId, question.answer ?? ""])));
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [savedNotice, setSavedNotice] = useState("");
  const saveQueue = useRef(Promise.resolve());
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submittingRef = useRef(false);
  const question = questions[activeIndex];
  // Lecture seule : seules les réponses sont verrouillées ; la navigation reste libre.
  const locked = ended || saving || submitting;

  async function persistAnswer(clientAssessmentId: string, answer: string) {
    setSaving(true);
    setError("");
    const operation = saveQueue.current.then(async () => {
      const response = await fetch(`/api/sessions/${sessionId}/assess`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientAssessmentId, answer }), cache: "no-store", signal: AbortSignal.timeout(20_000),
      });
      const result = await response.json().catch(() => null) as { error?: string; status?: string } | null;
      if (!response.ok || result?.status !== "saved_for_exam") throw new Error(result?.error ?? "La réponse n’a pas pu être enregistrée.");
    });
    saveQueue.current = operation.catch(() => undefined);
    try {
      await operation;
      setSavedNotice("Réponse enregistrée.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "La réponse n’a pas pu être enregistrée. Réessaie.");
      throw caught;
    } finally { setSaving(false); }
  }

  function changeAnswer(value: string, immediate = false) {
    if (!question || ended) return;
    setAnswers((current) => ({ ...current, [question.clientAssessmentId]: value }));
    setSavedNotice("");
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (immediate) void persistAnswer(question.clientAssessmentId, value).catch(() => undefined);
    else debounceRef.current = setTimeout(() => { void persistAnswer(question.clientAssessmentId, value).catch(() => undefined); }, 500);
  }

  async function moveTo(index: number) {
    if (!question || index < 0 || index >= questions.length || index === activeIndex) return;
    if (ended) { setActiveIndex(index); return; }
    if (saving || submitting) return;
    if (debounceRef.current) {
      // Réponse en cours de frappe : enregistrée avant de changer de question.
      clearTimeout(debounceRef.current); debounceRef.current = null;
      try { await persistAnswer(question.clientAssessmentId, answers[question.clientAssessmentId] ?? ""); }
      catch { return; }
    }
    setSavedNotice("");
    setActiveIndex(index);
  }

  const unansweredCount = questions.filter((item) => !(answers[item.clientAssessmentId] ?? "").trim()).length;

  async function submitExam() {
    if (submittingRef.current || ended || !window.confirm(submitConfirmation(unansweredCount))) return;
    submittingRef.current = true;
    setSubmitting(true); onSubmittingChange(true); setError("");
    try {
      if (debounceRef.current) { clearTimeout(debounceRef.current); debounceRef.current = null; }
      for (const item of questions) {
        const answer = answers[item.clientAssessmentId] ?? "";
        if (answer.trim() && answer !== (item.answer ?? "")) await persistAnswer(item.clientAssessmentId, answer);
      }
      await saveQueue.current;
      const response = await fetch(`/api/sessions/${sessionId}/finalize-exam`, { method: "POST", cache: "no-store", signal: AbortSignal.timeout(190_000) });
      const result = await response.json().catch(() => null) as (ExamEndResult & { error?: string; status?: string }) | null;
      if (!response.ok || result?.status !== "ended") throw new Error(result?.error ?? "L’examen n’a pas pu être corrigé. Réessaie.");
      setActiveIndex(0);
      onEnded({ score: result.score ?? 0, finalPoints: result.finalPoints ?? null, totalPoints: result.totalPoints ?? null, questionCount: result.questionCount ?? questions.length, answeredCount: result.answeredCount ?? questions.length - unansweredCount, results: result.results });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "L’examen n’a pas pu être rendu. Réessaie.");
    } finally {
      submittingRef.current = false;
      setSubmitting(false); onSubmittingChange(false);
    }
  }

  const submitRef = useRef(submitExam);
  useEffect(() => { submitRef.current = submitExam; });
  useEffect(() => {
    if (ended) { registerSubmit(null); return; }
    registerSubmit(() => { void submitRef.current(); });
    return () => registerSubmit(null);
  }, [ended, registerSubmit]);
  useEffect(() => () => { if (debounceRef.current) clearTimeout(debounceRef.current); }, []);

  if (!question) return <div className="empty-card"><p>Aucune question n’est disponible dans cet examen.</p></div>;
  const answer = answers[question.clientAssessmentId] ?? "";
  const selectedOption = question.options ? recognizeMcqAnswer(answer, question.options) : null;
  const recap = ended ? examRecap(questions.map((item) => ({ ...item, answer: answers[item.clientAssessmentId] ?? item.answer ?? "" }))) : [];
  const isLast = activeIndex === questions.length - 1;
  const totals = recapTotals(recap);
  const scale = questionScale(question);

  return <section className="exam-workspace">
    {ended && recap.length ? <section className="exam-recap" aria-label="Récapitulatif de la correction">
      <h2>Récapitulatif</h2>
      <div className="exam-recap-table-wrap"><table className="exam-recap-table">
        <thead><tr><th scope="col">N°</th><th scope="col">Type</th><th scope="col">Ta réponse</th><th scope="col">Bonne réponse</th><th scope="col">Points obtenus</th><th scope="col">Barème</th></tr></thead>
        <tbody>{recap.map((row) => <tr key={row.clientAssessmentId} className={`verdict-${row.verdict}${row.index === activeIndex ? " active" : ""}`} onClick={() => void moveTo(row.index)}>
          <td><button type="button" className="exam-recap-link" onClick={(event) => { event.stopPropagation(); void moveTo(row.index); }} aria-label={`Voir le détail de la question ${row.index + 1} (${VERDICT_LABELS[row.verdict]})`}>{row.index + 1}</button></td>
          <td>{row.typeLabel}</td>
          <td className={row.verdict === "unanswered" ? "exam-recap-missing" : undefined}>{row.yourAnswer}</td>
          <td>{row.correctAnswer}</td>
          <td className="exam-recap-score">{row.earnedPoints === null ? "Non corrigée" : formatQuestionPoints(row.earnedPoints, row.maxPoints)}</td>
          <td>{plural(row.maxPoints, "point")}</td>
        </tr>)}</tbody>
        <tfoot><tr>
          <th scope="row" colSpan={4}>Note finale (somme des points obtenus)</th>
          <td className="exam-recap-score">{formatPoints(totals.earned)}/{formatPoints(totals.total)}</td>
          <td>{plural(totals.total, "point")}</td>
        </tr></tfoot>
      </table></div>
    </section> : null}

    <nav className="exam-pills" aria-label="Aller à une question">
      {questions.map((item, index) => {
        const verdict = ended ? questionVerdict(item.result) : null;
        const answered = Boolean((answers[item.clientAssessmentId] ?? "").trim());
        // Pendant l'épreuve : pastilles neutres (répondue ou non), aucune indication de justesse.
        const state = verdict ? `verdict-${verdict}` : answered ? "answered" : "empty";
        const label = `Question ${index + 1}` + (verdict ? ` : ${VERDICT_LABELS[verdict]}` : answered ? " : réponse enregistrée" : " : sans réponse");
        return <button key={item.clientAssessmentId} type="button" className={`exam-pill ${state}`} aria-current={index === activeIndex ? "step" : undefined}
          aria-label={label} title={label} disabled={!ended && (saving || submitting)} onClick={() => void moveTo(index)}>{index + 1}</button>;
      })}
    </nav>

    <div className="exam-question-header"><p className="eyebrow">QUESTION {activeIndex + 1}/{questions.length} · {question.type === "mcq" ? "QCM" : "QUESTION OUVERTE"} · {plural(scale, "POINT", "POINTS")}</p><strong>{activeIndex + 1}/{questions.length}</strong></div>
    <article className="exam-question-card">
      <p className="exam-question-prompt">{question.prompt}</p>
      {question.options ? <fieldset className="exam-options" disabled={locked}><legend>{ended ? "Options" : "Choisis une option"}</legend>
        {(["A", "B", "C", "D"] as const).map((key) => <label className="exam-option" key={key}>
          <input type="radio" name={`exam-${question.clientAssessmentId}`} checked={selectedOption === key} onChange={() => changeAnswer(key, true)} />
          <span><strong>{key}</strong>{question.options?.[key]}</span>
        </label>)}
      </fieldset> : null}
      {ended
        ? <div className="exam-answer-readonly"><span>Ta réponse</span><p>{answer.trim() || "Sans réponse"}</p></div>
        : <>
          <label className="field exam-answer-field"><span>{question.type === "mcq" ? "Ou indique / dicte ta réponse" : "Ta réponse"}</span>
            <textarea value={answer} maxLength={4_000} rows={question.type === "mcq" ? 2 : 6} disabled={locked}
              placeholder={question.type === "mcq" ? "Ex. : c’est la B" : "Rédige ta réponse ici…"}
              onChange={(event) => changeAnswer(event.currentTarget.value)} />
          </label>
          <VoiceDictation disabled={locked} onTranscription={(text) => changeAnswer(text)} />
        </>}
      {!ended && savedNotice ? <p role="status" className="form-message">{savedNotice}</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      {/* Pendant l'épreuve : ni note, ni correction, ni source. Tout arrive après « Rendre l'examen ». */}
      {ended ? question.result
        ? <div className="assessment-result" role="status"><strong>Points : {formatQuestionPoints(earnedPointsOf(question.result, scale) ?? 0, scale)}</strong><AssessmentResultDetails result={question.result.result} /></div>
        : <p className="notice" role="status">La correction de cette question est en cours de chargement.</p> : null}
    </article>
    <div className="exam-navigation">
      <button type="button" className="button button-secondary" disabled={activeIndex === 0 || (!ended && (saving || submitting))} onClick={() => void moveTo(activeIndex - 1)}>Précédent</button>
      <button type="button" className="button button-secondary" disabled={isLast || (!ended && (saving || submitting))} onClick={() => void moveTo(activeIndex + 1)}>Suivant</button>
      {!ended && isLast ? <button type="button" className="button button-primary" disabled={submitting} onClick={() => void submitExam()}>{submitting ? "Correction…" : "Rendre l’examen"}</button> : null}
    </div>
  </section>;
}

function AssessmentQuestionPanel({ question, sessionId, mode, onSaved }: {
  question: NonNullable<SessionChatMessage["assessment_question"]>;
  sessionId: string;
  mode: string;
  onSaved: () => void;
}) {
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(question.result ?? null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!answer.trim() || busy || result) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/sessions/${sessionId}/assess`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientAssessmentId: question.clientAssessmentId, answer }),
        cache: "no-store", signal: AbortSignal.timeout(95_000),
      });
      const data = await response.json().catch(() => null) as { error?: string; score?: number; result?: Record<string, unknown>; status?: string } | null;
      if (!response.ok) throw new Error(data?.error ?? "La réponse n'a pas pu être évaluée. Réessaie.");
      if (data?.status === "saved_for_exam") { setError("Réponse enregistrée."); onSaved(); }
      else if (typeof data?.score === "number" && data.result) {
        setResult({ score: data.score, result: data.result });
        onSaved();
      }
    } catch (caught) { setError(caught instanceof Error ? caught.message : "La correction a échoué. Réessaie."); }
    finally { setBusy(false); }
  }
  return <div className="assessment-question">
    <p className="eyebrow">{question.type === "mcq" ? "QCM" : "QUESTION OUVERTE"} · {plural(questionScale(question), "point")} · {question.concepts.join(", ")}</p>
    {question.options ? <ul className="mcq-options">{(["A", "B", "C", "D"] as const).map((key) => <li key={key}>
      <button type="button" className={`mcq-option${answer.trim().toUpperCase() === key ? " selected" : ""}`} disabled={busy || Boolean(result)} onClick={() => setAnswer(key)}>
        <strong>{key}</strong><span>{question.options?.[key]}</span>
      </button>
    </li>)}</ul> : null}
    {result ? <div className="assessment-result" role="status">
      <strong>Points : {formatQuestionPoints(earnedPointsOf(result, questionScale({ ...question, result })) ?? 0, questionScale({ ...question, result }))}</strong>
      <AssessmentResultDetails result={result.result} />
    </div> : <form onSubmit={submit}>
      <label className="field"><span>Ta réponse</span><textarea value={answer} onChange={(event) => setAnswer(event.currentTarget.value)} maxLength={4_000} rows={3} disabled={busy} /></label>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <button className="button button-primary" type="submit" disabled={busy || !answer.trim()}>{busy ? "Correction…" : mode === "examen" ? "Enregistrer ma réponse" : "Répondre"}</button>
    </form>}
  </div>;
}

function AssessmentResultDetails({ result }: { result: Record<string, unknown> }) {
  const details = Array.isArray(result.criteria) ? result.criteria as { description: string; points: number; maxPoints: number; justification: string; evidence: string }[] : [];
  const sources = Array.isArray(result.sources) ? result.sources : [];
  const selected = typeof result.selected === "string" ? result.selected : null;
  const correctOption = typeof result.correctOption === "string" ? result.correctOption : null;
  const isCorrect = selected !== null && selected === correctOption;
  // Anciennes corrections : pas de raison par option enregistrée.
  const selectedReason = typeof result.selectedReason === "string" ? result.selectedReason
    : selected && !isCorrect ? "Cette option ne correspond pas à ce que dit le cours sur ce point." : null;
  const selectedText = typeof result.selectedText === "string" ? result.selectedText : null;
  return <div className="assessment-result-details">
    {selected ? <p className={isCorrect ? "result-line result-correct" : "result-line result-wrong"}>
      <strong>Ta réponse : {selected}{selectedText ? " — " + selectedText : ""}</strong>
      <span>{isCorrect ? "C’est juste." : "C’est faux" + (selectedReason ? " : " + selectedReason : ".")}</span>
    </p> : null}
    {result.ambiguous === true ? <p className="result-line result-wrong"><strong>Réponse non reconnue</strong><span>Plusieurs options ou aucune lettre : 0 point.</span></p> : null}
    {result.unanswered === true ? <p className="result-line result-wrong"><strong>Question sans réponse</strong><span>0 point.</span></p> : null}
    {correctOption ? <p className="result-line">
      <strong>Bonne réponse : {correctOption}{typeof result.correctText === "string" ? " — " + result.correctText : ""}</strong>
      {typeof result.explanation === "string" ? <span>{result.explanation}</span> : null}
    </p> : null}
    {details.map((criterion, index) => <section key={index}>
      <h4>{criterion.description} · {formatFrenchNumber(criterion.points)}/{plural(criterion.maxPoints, "point")}</h4>
      <p>{criterion.justification}</p>
      {criterion.evidence ? <blockquote>« {criterion.evidence} »</blockquote> : null}
    </section>)}
    <SourceList sources={sources} />
  </div>;
}
