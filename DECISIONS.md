# DECISIONS – Tuteur IA MTN

Journal des constats et décisions prises pendant la mission finale (`.claude/MISSION_FINALE.md`).
Règle : en cas d'information manquante, l'option la plus sûre et la plus simple est retenue et notée ici.

## Phase 0 – Audit (2026-12-04)

### Dépôt
- Branche `pedagogie`. Commits : socle → consigne → séances persistantes → Whisper → Gemini TTS → « WIP: état laissé par Codex » → « WIP: reprise ».
- `npx tsc --noEmit`, `npm run lint`, `npm test` (27 tests), `npm run build` : verts au départ.
- 16 routes API, 9 pages, 9 fichiers de tests unitaires (`node --test`, TypeScript natif).

### Base Supabase (inspectée via le MCP)
- 14 tables, toutes en RLS avec 4 politiques propriétaire (`user_id = auth.uid()`), aucun GRANT à `anon`. `concept_progress` : SELECT seul pour `authenticated`, alimentée par le trigger `assessment_concepts_refresh_progress` → `on_assessment_concept_change()` → `refresh_concept_progress()` (SECURITY DEFINER, `search_path` fixé). **Ne pas modifier.**
- Stockage : 4 politiques sur `storage.objects` limitant le bucket privé `coursematerials` au dossier `<auth.uid()>/…`.
- `pedagogical_memories` existe mais sous une forme générique (`memory_type`, `content`, `confidence`, sans concept ni référence aux évaluations) et vide.
- `review_schedule` existe (`concept_id`, `due_at`, `status`) mais vide, sans intervalle ni calcul.
- Advisors : sécurité → seulement « Leaked password protection » désactivée (réglage console, voir A_FAIRE_MANUELLEMENT.md) ; performance → 14 index jamais utilisés (volume de données faible : conservés).
- Données : aucune évaluation orpheline (sans message), 8 évaluations notées, 7 séances.

### Décisions de la phase 0
| # | Décision | Raison |
|---|----------|--------|
| D1 | `CLAUDE.md` créé à partir de la section « règles » ajoutée au README. | Le fichier n'existait pas ; la phase 7 réécrit le README, les règles doivent survivre. |
| D2 | `.claude/settings.local.json` jamais commité. | Réglages personnels, déjà ignorés globalement. `.mcp.json` est commité : il ne contient que la référence publique du projet. |
| D3 | Les migrations du dépôt sont alignées **exactement** sur celles appliquées en base (`supabase_migrations.schema_migrations`), avec les mêmes versions. Les 6 migrations initiales manquantes (schéma de base, index, ingestion PDF) ont été ajoutées ; les fichiers renumérotés localement (`20261203150000`, `20261203170000`, `20261204120000`, `20261205100000`) ont été renommés ou remplacés. Empreintes md5 vérifiées identiques (sauf `pedagogical_assessments`, gardée lisible et identique sur le fond). | Le dépôt doit permettre de reconstruire la base ; des versions divergentes rendraient `supabase db push` incohérent. |
| D4 | `.env.example` est actuellement ignoré par Git (règle `.env*`). Ajout de `!.env.example` en phase 6. | Le fichier doit être livré. |
| D6 | Contrôle `npm run dev` : un serveur de dev de l'utilisateur tourne déjà sur :3000 et Next 16 interdit un second serveur dans le même dossier. Il n'est pas arrêté ; `.next` est supprimé puis les pages et routes touchées sont appelées sur :3000 (recompilation à froid). Sans session, les pages et les API redirigent vers `/login` (307) via `proxy.ts`. | Ne pas interrompre le travail de l'utilisateur. |
| D5 | Les tables existantes `pedagogical_memories` et `review_schedule` sont **étendues** par migration (colonnes ajoutées) plutôt que recréées. | Préserve le schéma d'origine et ses politiques RLS ; tables vides donc sans risque. |

## État des fonctionnalités (avant travaux)

| Fonctionnalité | État | Constat | Action prévue |
|---|---|---|---|
| **Phase 1 – Quota Groq** | | | |
| Génération séquentielle, reprise sans doublon | Fait | Boucle `await` dans `SessionChat.prepareExam`, `remainingExamQuestionIndexes`, identifiants stables. | Garder. |
| Lecture `retry-after` / `x-ratelimit-*`, 1 réessai ≤ 20 s | Partiel | Fait côté serveur (`groq-json.ts`). Le type de limite est mal classé quand Groq envoie les deux `reset-*`. | Classification par `remaining-* = 0` puis par durée. |
| Message avec délai réel / limite journalière jusqu'au client | Partiel | Les routes renvoient `{ error }` sans `retryAfterSeconds` ni en-tête `Retry-After` ; le client s'arrête à la première erreur. | 429 structurés + reprise automatique côté client (une fois, si attente courte). |
| Moins de jetons | Partiel | 4 passages × 2 400 caractères (≈ 10 000), `max_completion_tokens` 900–1 700. | 3–4 passages × ~1 200 caractères, plafonds par usage, vérifier le paramètre de raisonnement Groq. |
| `GROQ_FALLBACK_MODEL` question seulement | Fait | Condition `purpose === "question"`. Non documenté. | Test + documentation. |
| Extraction JSON robuste + 1 réessai Zod | Fait | `json-extraction.ts`, boucle 2 essais. | Tests avec fetch simulé. |
| Log serveur sur 429 | Fait | `console.error` sans clé. | Garder. |
| Blocage « question enregistrée sans message » | Absent | 409 sans fin dans `questions/route.ts`. | Réparation idempotente. |
| **Phase 2 – Concepts, modes, notation** | | | |
| Concepts manuels + propositions, opération atomique | Partiel | RPC `save_concept_with_documents` (SECURITY INVOKER) + `ConceptManager`. | Relire l'UX : chapitre/documents avant validation, erreurs précises, alignement. |
| Règles des 5 modes centralisées | Partiel | `modes.ts` ne contient que des consignes texte ; les routes testent `session.mode` chacune. | Objet de règles par mode utilisé par les routes. |
| QCM déterministe, A–D, « la B », texte de l'option, ambiguïté | Fait | `recognizeMcqAnswer` + 422 si ambigu. | Étendre les formulations, tests. |
| Question ouverte : grille chiffrée, points bornés, total serveur | Fait | `calculateGrade`. | Vérifier l'affichage justification/preuve. |
| Examen préparé avant chrono, deadline serveur, refus après deadline | Fait | `start-exam`, `assess`, `finalize-exam`. | Garder. |
| Score sur toutes les questions prévues | Partiel | `finalize-exam` note sur les questions existantes (`assessments.length`), pas sur le nombre prévu quand l'examen démarre en partiel. | Le nombre prévu est réduit à `finalCount` au démarrage ; vérifier la cohérence et les accords. |
| Une seule section de sources, rendu lisible | Partiel | Sources affichées en JSON brut (`<code>`), plusieurs blocs selon le type de message. | Composant unique de sources (titre + extrait). |
| **Phase 3 – Mémoire pédagogique** | Absent | Table générique vide, aucun code. | Extension de la table + calcul après ≥ 2 évaluations + page « Ma mémoire ». |
| **Phase 4 – Répétition espacée** | Absent | Table vide, aucun calcul. | Fonction SQL documentée + trigger SECURITY DEFINER + tableau de bord. |
| **Phase 5 – Tableau de bord** | Partiel | 4 compteurs bruts (matières, chapitres, documents, séances). Pas de `loading.tsx` / `error.tsx`. CSS déjà partiellement responsive. | Statistiques réelles, états vides, chargement/erreur. |
| **Phase 6 – Sécurité** | Partiel | RLS complète, URL signées 60 s, timeouts sur les appels externes. Pas de limitation de requêtes sur `sessions`, `end`, `resume`, `start-exam`, `finalize-exam`, `concepts`, `signed-url`, `voice-consent`. Format d'erreur `{ error }` au lieu de `{ step, message }`. Pas de bandeau `isSecureContext`. Un `console.info` de diagnostic. Dossier parasite `projet_mtn/projet_mtn/.next`. | Compléter et nettoyer. |
| **Phase 7 – Documentation** | Absent | README = modèle Next.js + notes. | README, RECETTE.md, A_FAIRE_MANUELLEMENT.md. |

## Décisions des phases suivantes
(complétées au fil de l'eau)
