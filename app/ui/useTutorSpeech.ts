"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cleanSpeechText } from "@/lib/tutor/speech-text";

export type TutorSpeechStatus = "idle" | "loading" | "playing" | "paused" | "error";

export function useTutorSpeech() {
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const [status, setStatus] = useState<TutorSpeechStatus>("idle");
  const [engineLabel, setEngineLabel] = useState("");
  const [error, setError] = useState("");
  const contextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const generationRef = useRef(0);
  const mountedRef = useRef(true);
  const synthRef = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      abortRef.current?.abort();
      sourceRef.current?.stop();
      window.speechSynthesis?.cancel();
      void contextRef.current?.close();
    };
  }, []);

  const unlockAudio = useCallback(() => {
    if (typeof window === "undefined" || !window.AudioContext) return;
    try {
      const context = contextRef.current ?? new AudioContext();
      contextRef.current = context;
      if (context.state === "suspended") void context.resume();

      // iOS Safari unlocks Web Audio when a silent source starts in a user gesture.
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      gain.gain.value = 0;
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.01);
    } catch {
      // Browser speech synthesis remains available when Web Audio cannot be unlocked.
    }
  }, []);

  const stop = useCallback(() => {
    generationRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    try { sourceRef.current?.stop(); } catch { /* Source may already have ended. */ }
    sourceRef.current = null;
    window.speechSynthesis?.cancel();
    synthRef.current = null;
    if (mountedRef.current) {
      setActiveMessageId(null);
      setStatus("idle");
      setEngineLabel("");
      setError("");
    }
  }, []);

  const playWithBrowser = useCallback((text: string, messageId: string, generation: number) => {
    if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") {
      if (mountedRef.current && generationRef.current === generation) {
        setStatus("error");
        setError("La lecture vocale n'est pas disponible dans ce navigateur.");
      }
      return;
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "fr-FR";
    const frenchVoice = window.speechSynthesis.getVoices().find((voice) => voice.lang.toLowerCase().startsWith("fr"));
    if (frenchVoice) utterance.voice = frenchVoice;
    synthRef.current = utterance;
    setEngineLabel("Voix du navigateur");
    setStatus("loading");
    utterance.onstart = () => {
      if (generationRef.current === generation && mountedRef.current) setStatus("playing");
    };
    utterance.onend = () => {
      if (generationRef.current === generation && mountedRef.current) {
        setStatus("idle");
        setActiveMessageId(null);
      }
    };
    utterance.onerror = () => {
      if (generationRef.current === generation && mountedRef.current) {
        setStatus("error");
        setError("La lecture vocale a échoué.");
      }
    };
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    setActiveMessageId(messageId);
  }, []);

  const play = useCallback(async (messageId: string, markdown: string) => {
    unlockAudio();
    const text = cleanSpeechText(markdown);
    if (!text) return;

    generationRef.current += 1;
    const generation = generationRef.current;
    abortRef.current?.abort();
    try { sourceRef.current?.stop(); } catch { /* Source may already have ended. */ }
    sourceRef.current = null;
    window.speechSynthesis?.cancel();
    setActiveMessageId(messageId);
    setStatus("loading");
    setEngineLabel("Gemini");
    setError("");

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(115_000)]),
      });
      const result = await response.json().catch(() => null) as {
        error?: string;
        audioChunks?: { data?: string; mimeType?: string }[];
      } | null;
      if (generationRef.current !== generation || !mountedRef.current) return;
      if (!response.ok || !result?.audioChunks?.length || result.audioChunks.some((chunk) => !chunk.data)) {
        playWithBrowser(text, messageId, generation);
        return;
      }

      const context = contextRef.current ?? new AudioContext();
      contextRef.current = context;
      await context.resume();
      const chunks = result.audioChunks;

      const playChunk = async (index: number): Promise<void> => {
        if (generationRef.current !== generation || !mountedRef.current) return;
        if (index >= chunks.length) {
          setStatus("idle");
          setActiveMessageId(null);
          sourceRef.current = null;
          return;
        }
        try {
          const binary = atob(chunks[index]!.data!);
          const bytes = new Uint8Array(binary.length);
          for (let byteIndex = 0; byteIndex < binary.length; byteIndex += 1) bytes[byteIndex] = binary.charCodeAt(byteIndex);
          const audioBuffer = await context.decodeAudioData(bytes.buffer);
          if (generationRef.current !== generation || !mountedRef.current) return;
          const source = context.createBufferSource();
          source.buffer = audioBuffer;
          source.connect(context.destination);
          sourceRef.current = source;
          source.onended = () => {
            if (generationRef.current === generation) void playChunk(index + 1);
          };
          setStatus("playing");
          source.start();
        } catch {
          playWithBrowser(text, messageId, generation);
        }
      };
      await playChunk(0);
    } catch {
      if (generationRef.current === generation && mountedRef.current) playWithBrowser(text, messageId, generation);
    }
  }, [playWithBrowser, unlockAudio]);

  const pause = useCallback(() => {
    if (status !== "playing") return;
    if (engineLabel === "Voix du navigateur") window.speechSynthesis?.pause();
    else if (contextRef.current) void contextRef.current.suspend();
    setStatus("paused");
  }, [engineLabel, status]);

  const resume = useCallback(() => {
    if (status !== "paused") return;
    if (engineLabel === "Voix du navigateur") window.speechSynthesis?.resume();
    else if (contextRef.current) void contextRef.current.resume();
    setStatus("playing");
  }, [engineLabel, status]);

  return { activeMessageId, status, engineLabel, error, play, pause, resume, stop, unlockAudio };
}
