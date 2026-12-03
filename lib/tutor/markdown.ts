export type InlineMarkdownNode =
  | { type: "text" | "strong" | "emphasis" | "code"; text: string }
  | { type: "link"; text: string; href: string };

export type MarkdownBlock =
  | { type: "paragraph" | "quote"; content: InlineMarkdownNode[] }
  | { type: "heading"; level: number; content: InlineMarkdownNode[] }
  | { type: "codeBlock"; text: string }
  | { type: "list"; ordered: boolean; items: InlineMarkdownNode[][] };

function safeHref(href: string): string | null {
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  try {
    const url = new URL(href);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function parseInlineMarkdown(text: string): InlineMarkdownNode[] {
  const tokenPattern = /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|(?<!\*)\*[^*\n]+\*(?!\*)|(?<!_)_[^_\n]+_(?!_)|\[[^\]]+\]\([^\s)]+\))/gu;
  const nodes: InlineMarkdownNode[] = [];
  let cursor = 0;

  for (const match of text.matchAll(tokenPattern)) {
    const token = match[0];
    const start = match.index ?? 0;
    if (start > cursor) nodes.push({ type: "text", text: text.slice(cursor, start) });

    if (token.startsWith("`")) nodes.push({ type: "code", text: token.slice(1, -1) });
    else if (token.startsWith("**")) nodes.push({ type: "strong", text: token.slice(2, -2) });
    else if (token.startsWith("__")) nodes.push({ type: "strong", text: token.slice(2, -2) });
    else if (token.startsWith("*") || token.startsWith("_")) nodes.push({ type: "emphasis", text: token.slice(1, -1) });
    else {
      const linkMatch = /^\[([^\]]+)\]\(([^\s)]+)\)$/u.exec(token);
      const href = linkMatch ? safeHref(linkMatch[2]!) : null;
      if (linkMatch && href) nodes.push({ type: "link", text: linkMatch[1]!, href });
      else nodes.push({ type: "text", text: linkMatch?.[1] ?? token });
    }
    cursor = start + token.length;
  }

  if (cursor < text.length) nodes.push({ type: "text", text: text.slice(cursor) });
  return nodes;
}

export function parseTutorMarkdown(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index]!;
    if (!line.trim()) { index += 1; continue; }

    if (/^\s*```/.test(line)) {
      index += 1;
      const code: string[] = [];
      while (index < lines.length && !/^\s*```/.test(lines[index]!)) code.push(lines[index++]!);
      if (index < lines.length) index += 1;
      blocks.push({ type: "codeBlock", text: code.join("\n") });
      continue;
    }

    const heading = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1]!.length, content: parseInlineMarkdown(heading[2]!) });
      index += 1;
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length && /^\s*>\s?/.test(lines[index]!)) {
        quoteLines.push(lines[index]!.replace(/^\s*>\s?/, ""));
        index += 1;
      }
      blocks.push({ type: "quote", content: parseInlineMarkdown(quoteLines.join(" ")) });
      continue;
    }

    const listMarker = /^\s*(?:([-*+])|(\d+)[.)])\s+(.+)$/.exec(line);
    if (listMarker) {
      const ordered = Boolean(listMarker[2]);
      const items: InlineMarkdownNode[][] = [];
      while (index < lines.length) {
        const item = /^\s*(?:([-*+])|(\d+)[.)])\s+(.+)$/.exec(lines[index]!);
        if (!item || Boolean(item[2]) !== ordered) break;
        items.push(parseInlineMarkdown(item[3]!));
        index += 1;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }

    const paragraph = [line.trim()];
    index += 1;
    while (index < lines.length && lines[index]!.trim()
      && !/^\s{0,3}#{1,6}\s+/.test(lines[index]!)
      && !/^\s*```/.test(lines[index]!)
      && !/^\s*>\s?/.test(lines[index]!)
      && !/^\s*(?:[-*+]|\d+[.)])\s+/.test(lines[index]!)) {
      paragraph.push(lines[index]!.trim());
      index += 1;
    }
    blocks.push({ type: "paragraph", content: parseInlineMarkdown(paragraph.join(" ")) });
  }

  return blocks;
}
