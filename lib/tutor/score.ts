/**
 * Affichage des notes sur 20.
 * Le stockage reste en pourcentage (0–100) : assessments.score, concept_progress.mastery_score,
 * review_schedule.last_score et la règle de répétition espacée (« < 60 % → lendemain »).
 * Toute note montrée à l'utilisateur passe par ces fonctions (arrondi au demi-point, virgule française).
 */

/** Note sur 20 arrondie au demi-point (59 % → 11,8 → 12). */
export function scoreOn20(percent: number) {
  const bounded = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  return Math.round((bounded / 5) * 2) / 2;
}

/** Nombre au format français : « 12 », « 12,5 ». */
export function formatFrenchNumber(value: number) {
  return Number.isInteger(value) ? String(value) : String(value).replace(".", ",");
}

/** « 12,5/20 » */
export function formatScoreOn20(percent: number) {
  return `${formatFrenchNumber(scoreOn20(percent))}/20`;
}

/** Lecture vocale : « 12,5 sur 20 ». */
export function spokenScoreOn20(percent: number) {
  return `${formatFrenchNumber(scoreOn20(percent))} sur 20`;
}

/** Pour le texte lu à voix haute : « 12,5/20 » devient « 12,5 sur 20 ». */
export function speakScoresOn20(text: string) {
  return text.replace(/(\d+(?:[,.]\d+)?)\s*\/\s*20\b/g, (_match, value: string) => `${value.replace(".", ",")} sur 20`);
}

/** Seuil de réussite (60 %) exprimé sur 20, pour les textes. */
export const PASS_MARK_ON_20 = formatScoreOn20(60);
