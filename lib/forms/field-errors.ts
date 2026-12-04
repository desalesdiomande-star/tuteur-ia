/** Erreurs de validation Zod → message général + message par champ (affiché sous le champ dans la modale). */
export type FieldErrorResult = { error: string; fieldErrors: Record<string, string> };

export function zodFieldErrors(issues: readonly { path: readonly PropertyKey[]; message: string }[], fallback = "Vérifiez les champs signalés."): FieldErrorResult {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const name = issue.path[0];
    if (typeof name === "string" && !(name in fieldErrors)) fieldErrors[name] = issue.message;
  }
  return { error: issues[0]?.message ?? fallback, fieldErrors };
}
