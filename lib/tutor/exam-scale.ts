/**
 * Barème d'un examen : la note finale sur 20 est la SOMME des points obtenus aux questions,
 * et la somme des barèmes des questions vaut exactement 20. Jamais de moyenne de notes.
 * Module pur, partagé par le serveur, l'interface et les tests.
 */
import { formatFrenchNumber } from "./score.ts";

export const EXAM_TOTAL_POINTS = 20;
/** Un QCM vaut au moins 1 point ; une question ouverte au moins 3 (grille de 3 critères d'un point minimum). */
export const MIN_POINTS = { mcq: 1, open: 3 } as const;
/** Poids relatifs pour répartir les 20 points : une question rédigée pèse plus qu'un QCM. */
const WEIGHTS = { mcq: 2, open: 5 } as const;
/** Au plus 20 questions : chacune vaut au moins 1 point. */
export const MAX_EXAM_QUESTIONS = EXAM_TOTAL_POINTS;

type Kind = "mcq" | "open";

/**
 * Types des questions d'un examen : QCM et question ouverte en alternance, en limitant le nombre de
 * questions ouvertes pour que les minimums tiennent dans 20 points (o × 3 + q × 1 ≤ 20).
 */
export function examQuestionTypes(count: number): Kind[] {
  const total = Math.max(1, Math.min(MAX_EXAM_QUESTIONS, Math.floor(count)));
  const maxOpen = Math.floor((EXAM_TOTAL_POINTS - total) / (MIN_POINTS.open - MIN_POINTS.mcq));
  let open = 0;
  return Array.from({ length: total }, (_, index) => {
    if (index % 2 === 1 && open < maxOpen) { open += 1; return "open"; }
    return "mcq";
  });
}

/** Répartit `total` points entiers selon les poids, minimums respectés (méthode du plus fort reste). */
function distribute(minimums: number[], weights: number[], total: number) {
  const remaining = total - minimums.reduce((sum, value) => sum + value, 0);
  if (remaining < 0) return null;
  const weightSum = weights.reduce((sum, value) => sum + value, 0) || 1;
  const ideal = weights.map((weight) => (remaining * weight) / weightSum);
  const points = minimums.map((minimum, index) => minimum + Math.floor(ideal[index]!));
  let leftover = total - points.reduce((sum, value) => sum + value, 0);
  const order = ideal.map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let cursor = 0; leftover > 0; cursor = (cursor + 1) % order.length, leftover -= 1) points[order[cursor]!.index]! += 1;
  return points;
}

/** Barème de chaque question d'un examen ; la somme vaut exactement 20 (null si impossible). */
export function allocateExamPoints(types: Kind[]) {
  if (!types.length || types.length > MAX_EXAM_QUESTIONS) return null;
  return distribute(types.map((type) => MIN_POINTS[type]), types.map((type) => WEIGHTS[type]), EXAM_TOTAL_POINTS);
}

/**
 * Départ avec une partie seulement des questions prévues : les grilles des questions ouvertes sont
 * déjà enregistrées (barème fixe), seuls les QCM sont rééquilibrés pour revenir à 20 points.
 * Renvoie null si c'est impossible (l'examen ne peut alors pas être validé).
 */
export function rebalanceExamPoints(questions: { type: Kind; points: number }[]) {
  const openTotal = questions.filter((question) => question.type === "open").reduce((sum, question) => sum + question.points, 0);
  const mcqIndexes = questions.flatMap((question, index) => question.type === "mcq" ? [index] : []);
  const points = questions.map((question) => question.points);
  if (!mcqIndexes.length) return isExamTotalValid(points) ? points : null;
  const forMcq = distribute(mcqIndexes.map(() => MIN_POINTS.mcq), mcqIndexes.map(() => 1), EXAM_TOTAL_POINTS - openTotal);
  if (!forMcq) return null;
  mcqIndexes.forEach((questionIndex, position) => { points[questionIndex] = forMcq[position]!; });
  return isExamTotalValid(points) ? points : null;
}

export function sumPoints(points: number[]) {
  return Math.round(points.reduce((sum, value) => sum + value, 0) * 100) / 100;
}

export function isExamTotalValid(points: number[]) {
  return points.length > 0 && Math.abs(sumPoints(points) - EXAM_TOTAL_POINTS) < 1e-9;
}

export function examTotalError(points: number[]) {
  return `Le barème total des questions de cet examen vaut ${formatPoints(sumPoints(points))} points au lieu de ${EXAM_TOTAL_POINTS} : l’examen ne peut pas être validé. Réessaie la préparation pour obtenir un barème complet.`;
}

/** Points au format français, sans arrondi au demi-point : « 4 », « 2,5 », « 14,25 ». */
export function formatPoints(points: number) {
  return formatFrenchNumber(Math.round((Number.isFinite(points) ? points : 0) * 100) / 100);
}

/** « 4/5 » : points obtenus sur le barème de la question. */
export function formatQuestionPoints(earned: number, max: number) {
  return `${formatPoints(earned)}/${formatPoints(max)}`;
}

/** Points obtenus à une question corrigée, bornés par son barème (jamais de points pour une question non corrigée). */
export function earnedPointsOf(graded: { score: number; result: Record<string, unknown> } | null | undefined, maxPoints: number) {
  if (!graded) return null;
  const stored = graded.result.points;
  const value = typeof stored === "number" && Number.isFinite(stored) ? stored : (Math.max(0, Math.min(100, graded.score)) / 100) * maxPoints;
  return Math.max(0, Math.min(maxPoints, Math.round(value * 100) / 100));
}
