import { displaySources } from "@/lib/tutor/sources";

/** Section unique « Sources du cours » : titre du document et extrait réellement retrouvé. */
export function SourceList({ sources }: { sources: unknown[] }) {
  const items = displaySources(sources);
  if (!items.length) return null;
  return <details className="message-sources">
    <summary>{items.length === 1 ? "1 source du cours" : `${items.length} sources du cours`}</summary>
    <ol>{items.map((source, index) => <li key={index}>
      <strong>{source.title}</strong>
      {source.excerpt ? <p>{source.excerpt}</p> : null}
    </li>)}</ol>
  </details>;
}
