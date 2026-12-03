"use client";

import { useEffect, useRef, useState } from "react";

const MAX_RECORDING_SECONDS = 90;

export function VoiceDictation({ disabled, onTranscription }: { disabled: boolean; onTranscription: (text: string) => void }) {
  const [consent, setConsent] = useState<boolean | null>(null);
  const [confirmConsent, setConfirmConsent] = useState(false);
  const [recording, setRecording] = useState(false);
  const [working, setWorking] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [message, setMessage] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const frameRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const totalFramesRef = useRef(0);
  const voiceFramesRef = useRef(0);
  const noiseSamplesRef = useRef<number[]>([]);
  const noiseFloorRef = useRef(0);
  const measureIntervalRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const stoppedRef = useRef(false);
  const mountedRef = useRef(true);
  const transcribeAbortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      transcribeAbortRef.current?.abort();
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      if (measureIntervalRef.current !== null) window.clearInterval(measureIntervalRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      stoppedRef.current = true;
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      void audioContextRef.current?.close();
      chunksRef.current = [];
    };
  }, []);

  async function beginRecording() {
    setMessage("");
    if (!window.isSecureContext) {
      setMessage("Le micro nÃ©cessite une connexion sÃ©curisÃ©e (HTTPS). Tu peux toujours Ã©crire ta question.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMessage("Ce navigateur ne permet pas lâ€™enregistrement vocal. Tu peux Ã©crire ta question.");
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setMessage("Le micro est indisponible ou son accÃ¨s a Ã©tÃ© refusÃ©. Tu peux Ã©crire ta question.");
      return;
    }
    if (!mountedRef.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"]
      .find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) {
      stream.getTracks().forEach((track) => track.stop());
      setMessage("Le format dâ€™enregistrement nâ€™est pas pris en charge par ce navigateur. Tu peux Ã©crire ta question.");
      return;
    }

    try {
      const recorder = new MediaRecorder(stream, { mimeType });
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      chunksRef.current = [];
      totalFramesRef.current = 0;
      voiceFramesRef.current = 0;
      noiseSamplesRef.current = [];
      noiseFloorRef.current = 0;
      stoppedRef.current = false;
      streamRef.current = stream;
      audioContextRef.current = context;
      recorderRef.current = recorder;
      startedAtRef.current = Date.now();
      setSeconds(0);

      const measure = () => {
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) {
          const value = (sample - 128) / 128;
          sum += value * value;
        }
        const rms = Math.sqrt(sum / samples.length);
        totalFramesRef.current += 1;
        if (totalFramesRef.current <= 6) {
          noiseSamplesRef.current.push(rms);
          noiseFloorRef.current = noiseSamplesRef.current.reduce((total, level) => total + level, 0) / noiseSamplesRef.current.length;
          return;
        }
        const noiseThreshold = Math.max(0.02, noiseFloorRef.current * 3.981);
        if (rms >= noiseThreshold) voiceFramesRef.current += 1;
      };
      measureIntervalRef.current = window.setInterval(measure, 50);

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const duration = (Date.now() - startedAtRef.current) / 1000;
        const spokenDurationSeconds = voiceFramesRef.current * 0.05;
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        stream.getTracks().forEach((track) => track.stop());
        void context.close();
        streamRef.current = null;
        audioContextRef.current = null;
        recorderRef.current = null;
        if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
        if (measureIntervalRef.current !== null) window.clearInterval(measureIntervalRef.current);
        measureIntervalRef.current = null;
        if (mountedRef.current) setRecording(false);

        if (!mountedRef.current) {
          chunksRef.current = [];
          return;
        }

        if (duration < 1 && spokenDurationSeconds >= 0.5) {
          setMessage("Lâ€™enregistrement doit durer au moins une seconde.");
          return;
        }
        if (spokenDurationSeconds < 0.5) {
          setMessage("Aucune parole d\u00e9tect\u00e9e, r\u00e9essaie.");
          return;
        }
        void transcribe(blob, mimeType);
      };
      recorder.start(250);
      setRecording(true);
      setWorking(false);
      const tick = () => {
        const elapsed = Math.min(MAX_RECORDING_SECONDS, Math.floor((Date.now() - startedAtRef.current) / 1000));
        setSeconds(elapsed);
        if (elapsed >= MAX_RECORDING_SECONDS) stopRecording();
        else if (!stoppedRef.current) timerRef.current = window.setTimeout(tick, 200);
      };
      timerRef.current = window.setTimeout(tick, 200);
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      setMessage("Lâ€™enregistrement nâ€™a pas pu dÃ©marrer. Tu peux Ã©crire ta question.");
    }
  }

  function stopRecording() {
    if (stoppedRef.current) return;
    stoppedRef.current = true;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") recorder.stop();
  }

  async function transcribe(blob: Blob, mimeType: string) {
    setWorking(true);
    setMessage("Transcription en coursâ€¦");
    const controller = new AbortController();
    transcribeAbortRef.current = controller;
    try {
      const form = new FormData();
      const extension = mimeType.includes("mp4") ? "mp4" : "webm";
      form.append("audio", blob, `recording.${extension}`);
      const response = await fetch("/api/transcribe", {
        method: "POST",
        body: form,
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(55_000)]),
      });
      const result = await response.json().catch(() => null) as { error?: string; message?: string; text?: string } | null;
      if (!response.ok || !result?.text) {
        setMessage(result?.message ?? result?.error ?? "La transcription a Ã©chouÃ©. Tu peux Ã©crire ta question.");
        return;
      }
      onTranscription(result.text);
      setMessage("Transcription prÃªte. Relis et modifie le texte avant de cliquer sur Envoyer.");
    } catch {
      setMessage("Le dÃ©lai de transcription est dÃ©passÃ©. Tu peux rÃ©essayer ou Ã©crire ta question.");
    } finally {
      // The recording remains only in memory and is released as soon as the request finishes.
      blob = new Blob();
      transcribeAbortRef.current = null;
      if (mountedRef.current) setWorking(false);
    }
  }

  async function requestRecording() {
    if (disabled || recording || working) return;
    setMessage("");
    if (consent === true) {
      setWorking(true);
      await beginRecording();
      setWorking(false);
      return;
    }
    try {
      const response = await fetch("/api/profile/voice-consent", { cache: "no-store" });
      const result = await response.json() as { consent?: boolean; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Le consentement nâ€™a pas pu Ãªtre vÃ©rifiÃ©.");
      setConsent(result.consent === true);
      if (result.consent) {
        setWorking(true);
        await beginRecording();
        setWorking(false);
      } else {
        setConfirmConsent(true);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Le consentement nâ€™a pas pu Ãªtre vÃ©rifiÃ©.");
    }
  }

  async function acceptConsent() {
    setWorking(true);
    setConfirmConsent(false);
    try {
      const response = await fetch("/api/profile/voice-consent", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consent: true }),
      });
      const result = await response.json() as { consent?: boolean; error?: string };
      if (!response.ok || result.consent !== true) throw new Error(result.error ?? "Le consentement nâ€™a pas pu Ãªtre enregistrÃ©.");
      setConsent(true);
      await beginRecording();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Le consentement nâ€™a pas pu Ãªtre enregistrÃ©.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div className="voice-controls">
      {recording ? (
        <div className="voice-recording-controls">
          <span className="voice-recording-indicator" role="status">Enregistrement Â· {String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")} / 01:30</span>
          <button className="button button-secondary voice-button" type="button" onClick={stopRecording}>ArrÃªter</button>
        </div>
      ) : (
        <button className="button button-secondary voice-button" type="button" disabled={disabled || working} onClick={() => void requestRecording()} aria-label="Saisir une question Ã  la voix">
          {working ? "PrÃ©parationâ€¦" : "ðŸŽ™ Saisie vocale"}
        </button>
      )}
      {message ? <p className="voice-message" role="status">{message}</p> : null}
      {confirmConsent ? (
        <div className="voice-consent-backdrop" role="presentation">
          <section className="voice-consent-dialog" role="dialog" aria-modal="true" aria-labelledby="voice-consent-title">
            <h2 id="voice-consent-title">Autoriser la transcription vocale ?</h2>
            <p>Ton audio sera envoyÃ© Ã  Groq pour Ãªtre transcrit, puis supprimÃ©. Il nâ€™est pas conservÃ© dans ton compte.</p>
            <div>
              <button className="button button-secondary" type="button" onClick={() => setConfirmConsent(false)}>Pas maintenant</button>
              <button className="button button-primary" type="button" disabled={working} onClick={() => void acceptConsent()}>Jâ€™accepte et continuer</button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
