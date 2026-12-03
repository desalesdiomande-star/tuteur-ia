export type WhisperSegmentQuality = {
  no_speech_prob?: number;
  avg_logprob?: number;
  text?: string;
};

const KNOWN_WHISPER_HALLUCINATIONS = new Set([
  "merci",
  "merci d avoir regarde",
  "sous titres realises par la communaute d amara org",
  "sous titrage st 501",
  "sous titres par la communaute d amara org",
  "abonnez vous",
  "a suivre",
]);

export function normalizeTranscription(text: string): string {
  return text
    .toLocaleLowerCase("fr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\p{P}\p{S}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isRejectedTranscription(text: string, segments: WhisperSegmentQuality[] = []): boolean {
  const normalized = normalizeTranscription(text);
  if (!normalized || KNOWN_WHISPER_HALLUCINATIONS.has(normalized)) return true;

  const allSegmentsIndicateSilence = segments.length > 0 && segments.every(
    (segment) => typeof segment.no_speech_prob === "number" && segment.no_speech_prob > 0.6,
  );
  if (allSegmentsIndicateSilence) return true;

  const wordCount = normalized.split(" ").length;
  const averageLogProbability = segments.length > 0 && segments.every((segment) => typeof segment.avg_logprob === "number")
    ? segments.reduce((total, segment) => total + segment.avg_logprob!, 0) / segments.length
    : null;
  return wordCount < 3 && averageLogProbability !== null && averageLogProbability < -1;
}
