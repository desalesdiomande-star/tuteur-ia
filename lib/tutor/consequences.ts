/**
 * Conséquences d'une suppression, d'après les clés étrangères réelles (ON DELETE CASCADE) :
 * - matière → chapitres, documents, séances (+ messages, évaluations), mémoires ; concepts des chapitres ;
 * - chapitre → concepts du chapitre ET documents rattachés au chapitre ;
 * - concept → liens documents, progression, planning de révision, mémoire (les évaluations restent).
 */
export function plural(count: number, singular: string, pluralForm = `${singular}s`) {
  return `${count} ${count > 1 ? pluralForm : singular}`;
}

function joinFr(items: string[]) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} et ${items.at(-1)}`;
}

export function subjectDeletionConsequences(counts: { chapters: number; concepts: number; documents: number; sessions: number; assessments: number }) {
  const linked = [
    counts.chapters ? plural(counts.chapters, "chapitre") : "",
    counts.concepts ? plural(counts.concepts, "concept") : "",
    counts.documents ? plural(counts.documents, "document PDF", "documents PDF") : "",
    counts.sessions ? plural(counts.sessions, "séance") : "",
  ].filter(Boolean);
  const lines = [linked.length
    ? `${joinFr(linked)} ${counts.chapters + counts.concepts + counts.documents + counts.sessions > 1 ? "liés seront supprimés" : counts.sessions ? "liée sera supprimée" : "lié sera supprimé"}.`
    : "Cette matière ne contient encore ni chapitre, ni document, ni séance."];
  if (counts.assessments) lines.push(`${plural(counts.assessments, "évaluation")} et la mémoire pédagogique de la matière seront effacées.`);
  lines.push("Cette action est définitive.");
  return lines;
}

export function chapterDeletionConsequences(counts: { concepts: number; documents: number }) {
  const linked = [
    counts.concepts ? plural(counts.concepts, "concept") : "",
    counts.documents ? plural(counts.documents, "document PDF", "documents PDF") : "",
  ].filter(Boolean);
  return [
    linked.length ? `${joinFr(linked)} rattaché${counts.concepts + counts.documents > 1 ? "s" : ""} à ce chapitre ${counts.concepts + counts.documents > 1 ? "seront supprimés" : "sera supprimé"}.` : "Aucun concept ni document n’est rattaché à ce chapitre.",
    "Cette action est définitive.",
  ];
}

export function conceptDeletionConsequences(counts: { documents: number }) {
  return [
    counts.documents ? `Le lien avec ${plural(counts.documents, "document")} sera retiré (les documents restent).` : "Ce concept n’est lié à aucun document.",
    "Sa progression, son planning de révision et sa mémoire pédagogique seront effacés ; les évaluations passées sont conservées.",
    "Cette action est définitive.",
  ];
}
