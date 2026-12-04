import { speakScoresOn20 } from "./score.ts";

export function cleanSpeechText(markdown: string): string {
  return speakScoresOn20(markdown)
    .replace(/```[^\n]*\n([\s\S]*?)```/g, " $1 ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+)/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "$1")
    .replace(/(?<!_)_([^_]+)_(?!_)/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function segmentSpeechText(text: string, maxLength = 900): string[] {
  const cleaned = cleanSpeechText(text);
  const limit = Math.max(100, Math.min(1_200, Math.floor(maxLength)));
  if (!cleaned) return [];

  const sentences = cleaned.match(/[^.!?。！？]+[.!?。！？]*|[.!?。！？]+/gu) ?? [cleaned];
  const segments: string[] = [];
  let current = "";

  const flush = () => {
    if (current.trim()) segments.push(current.trim());
    current = "";
  };

  for (const sentence of sentences) {
    const part = sentence.trim();
    if (!part) continue;
    if (part.length > limit) {
      flush();
      const words = part.split(/\s+/u);
      let wordGroup = "";
      for (const word of words) {
        if (wordGroup && `${wordGroup} ${word}`.length > limit) {
          segments.push(wordGroup);
          wordGroup = "";
        }
        if (word.length > limit) {
          if (wordGroup) segments.push(wordGroup);
          wordGroup = "";
          for (let index = 0; index < word.length; index += limit) segments.push(word.slice(index, index + limit));
        } else {
          wordGroup = wordGroup ? `${wordGroup} ${word}` : word;
        }
      }
      if (wordGroup) segments.push(wordGroup);
      continue;
    }

    if (current && `${current} ${part}`.length > limit) flush();
    current = current ? `${current} ${part}` : part;
  }

  flush();
  return segments;
}
