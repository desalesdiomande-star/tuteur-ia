/**
 * Cadence des appels Groq par utilisateur : file d'attente simple, en mémoire.
 * Deux appels d'un même utilisateur démarrent à au moins `minIntervalMs` d'écart et ne se chevauchent pas
 * (l'appel suivant attend la fin du précédent, attentes automatiques sur 429 comprises).
 * But : rester sous la limite de requêtes par minute pendant la préparation d'un examen.
 * Limite connue : la file vit dans l'instance de fonction (suffisant pour un seul utilisateur).
 */
export const GROQ_MIN_INTERVAL_MS = 2_500;

export type PacerDeps = { now: () => number; sleep: (milliseconds: number) => Promise<void> };

export function createGroqPacer(minIntervalMs = GROQ_MIN_INTERVAL_MS, deps: PacerDeps = {
  now: Date.now,
  sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
}) {
  const queues = new Map<string, { tail: Promise<void>; lastStart: number; pending: number }>();

  return {
    /** Exécute `task` dans la file de `key` (identifiant utilisateur). */
    async run<T>(key: string, task: () => Promise<T>): Promise<T> {
      const queue = queues.get(key) ?? { tail: Promise.resolve(), lastStart: Number.NEGATIVE_INFINITY, pending: 0 };
      queues.set(key, queue);
      queue.pending += 1;
      const previous = queue.tail;
      let release!: () => void;
      queue.tail = new Promise<void>((resolve) => { release = resolve; });
      try {
        await previous;
        const wait = queue.lastStart + minIntervalMs - deps.now();
        if (wait > 0) await deps.sleep(wait);
        queue.lastStart = deps.now();
        return await task();
      } finally {
        // Une entrée par utilisateur (un seul ici) : la date du dernier départ est conservée pour l'appel suivant.
        queue.pending -= 1;
        release();
      }
    },
    /** Nombre d'appels en cours ou en attente pour `key` (pour les tests et le diagnostic). */
    pending(key: string) {
      return queues.get(key)?.pending ?? 0;
    },
  };
}
