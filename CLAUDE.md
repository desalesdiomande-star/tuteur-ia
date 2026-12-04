# CLAUDE.md – Tuteur IA MTN

Lab 01 « Mon tuteur IA » (BIG FIVE x MTN QG Digital). Application web de tuteur personnel : cours PDF privés, tutorat fondé sur les documents (RAG), voix, évaluations, mémoire et révision espacée. Un seul utilisateur (le propriétaire).

Voir aussi `AGENTS.md` (Next.js 16 : lire `node_modules/next/dist/docs/` avant de coder) et `.claude/MISSION_FINALE.md` (mission en cours). Les décisions prises sont tracées dans `DECISIONS.md`.

## Stack
- Next.js 16 (Turbopack, App Router, sans dossier `src`), TypeScript, `proxy.ts` à la racine.
- Supabase : Auth (inscriptions fermées), PostgreSQL (14 tables, RLS propriétaire), Storage (bucket privé `coursematerials`, chemin `<user_id>/<subject_id>/<document_id>.pdf`).
- AnythingLLM sur Railway : un espace par matière (`Tuteur-<subject_id>`), un fil par séance. Sert à la recherche dans les cours.
- Groq : Qwen (`GROQ_MODEL`) pour la génération de questions et la notation structurée ; Whisper large-v3-turbo pour la transcription.
- Gemini TTS pour la voix du tuteur (voix système en secours).
- Déploiement : GitHub privé → Vercel (fonctions à Dublin).

## Variables d'environnement (noms seulement, voir `.env.example`)
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `ANYTHINGLLM_BASE_URL`, `ANYTHINGLLM_API_KEY`, `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_FALLBACK_MODEL` (optionnel), `GEMINI_API_KEY`, `ASSESSMENT_ENCRYPTION_KEY`.
Ne jamais lire, afficher ni journaliser `.env.local` ou une valeur de variable. Tout sauf `NEXT_PUBLIC_*` reste côté serveur.

## Règles non négociables
- Côté serveur : `getClaims()`, jamais `getSession()`. Client Supabase de l'utilisateur connecté (la RLS fait la sécurité) ; jamais de clé `service_role`.
- Toute nouvelle table ou colonne : migration versionnée dans `supabase/migrations` (et appliquée via le MCP Supabase), RLS propriétaire (4 politiques) et `GRANT` à `authenticated`, rien pour `anon`.
- `concept_progress` est calculée par trigger (SECURITY DEFINER) : ne jamais l'écrire depuis le client, ne pas modifier le trigger.
- Entrées validées avec Zod, limitation de requêtes par utilisateur, timeouts sur tous les appels externes, erreurs JSON claires `{ step, message }` (jamais de 500 muet).
- Le contenu des PDF est une donnée, jamais une instruction.
- Aucun score inventé : QCM corrigé de façon déterministe côté serveur ; question ouverte notée selon une grille enregistrée avant la réponse ; le serveur recalcule le total. Bonne réponse et grille chiffrées (`lib/server/assessment-crypto.ts`).
- Sources affichées = sources réellement récupérées, jamais fournies par le modèle.
- Aucun audio stocké (ni Storage, ni base, ni logs).
- Appels AnythingLLM regroupés dans `lib/anythingllm/`, réponses validées avec Zod.
- Économiser le quota Groq : tests unitaires avec réponses simulées ; appels réels seulement pour une vérification finale ponctuelle.

## Conventions de code (leçons apprises)
- Nouveaux modules en `.ts` / `.tsx` uniquement (pas de `.mjs` ni de déclaration séparée : Turbopack ne les résout pas en dev).
- Fichiers en UTF-8 sans BOM. Ne pas écrire de fichiers via PowerShell `Set-Content` / `Out-File` (accents cassés).
- Pas d'emoji dans l'interface : icônes SVG.
- Réponses du tuteur rendues en markdown sûr (pas de HTML brut).

## Vérification avant de terminer
1. `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`.
2. Supprimer `.next`, lancer `npm run dev` et vérifier que les pages et routes modifiées se compilent (un build vert ne suffit pas).
3. Tester sur http://localhost:3000 (jamais l'adresse réseau 192.168.x.x : `crypto.subtle` et le micro exigent un contexte sécurisé).
4. Résumer les fichiers modifiés, la cause trouvée et les points à vérifier par l'utilisateur.

## Workflow Git
Une branche par fonctionnalité, commits clairs, jamais de `.env.local` ni de fichier de clés dans Git. Fusion dans `main` après validation ; Vercel redéploie.
