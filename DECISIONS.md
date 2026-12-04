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

## Phase 1 – Quota Groq

| # | Décision | Raison |
|---|----------|--------|
| P1-1 | Logique Groq déplacée dans `lib/server/groq-json-core.ts` (sans `server-only`, `fetch`/`sleep` injectés) ; `groq-json.ts` n'est qu'un adaptateur serveur. Les imports relatifs du cœur portent l'extension `.ts` (autorisée par `allowImportingTsExtensions`), nécessaire aux tests `node --test`. | Tester les 429 et les réessais sans appel réel à Groq. |
| P1-2 | Classification des limites : `remaining-requests = 0` → journalière ; `remaining-tokens = 0` → jetons/minute ; sinon d'après le délai (`retry-after`, à défaut la remise à zéro) : > 120 s → « journalière », sinon « requêtes/minute ». | Groq envoie toujours les deux `reset-*`, l'ancienne règle classait mal. Une attente de plus de 2 min n'est pas une limite par minute. |
| P1-3 | Serveur : un seul nouvel essai automatique par appel, seulement si l'attente est ≤ 20 s et la limite n'est pas journalière. Client (préparation d'examen) : si le serveur renvoie une limite non journalière ≤ 60 s, compte à rebours puis reprise de la **même** question (même identifiant), une fois par question. | Respecter `retry-after` sans bloquer une fonction serverless trop longtemps, et sans doublon. |
| P1-4 | Erreurs des routes qui appellent Groq (`questions`, `assess`, `finalize-exam`, `concept-proposals`) au format `{ step, message, error, retryAfterSeconds?, limitType? }` avec en-tête `Retry-After` (`lib/server/api-error.ts`). `error` est conservé pour les composants existants. | Règle `{ step, message }` du projet, et délai réel exploitable par le client. |
| P1-5 | Jetons : 4 passages au plus pour les questions et propositions, 3 pour la notation, ~1 200 caractères chacun (au lieu de 2 400, total ≈ 10 000 → ≈ 4 800). Plafonds de sortie : QCM 650, ouverte 750, notation 800, concepts 1 200, mémoire 600. Qwen 3 : `reasoning_effort: "none"` + `reasoning_format: "hidden"` ; GPT-OSS : `include_reasoning: false` + `reasoning_effort: "low"` (doc Groq « Reasoning » : le raisonnement de GPT-OSS ne peut pas être coupé). | Réduire la consommation par minute. |
| P1-6 | `GROQ_FALLBACK_MODEL` : utilisé uniquement pour `purpose: "question"` après un 429 du modèle principal ; jamais pour la notation, les concepts ni la mémoire (test dédié). | Une note doit toujours venir du même modèle. |
| P1-7 | Évaluation enregistrée sans message d'affichage : la requête rejouée avec le même identifiant recrée le message à partir du contenu chiffré au lieu de renvoyer 409 indéfiniment. Insertion du message idempotente, conflit de séquence réessayé une fois. | Débloquer la préparation et le démarrage de l'examen. |
| P1-8 | Script `npm test` : `node --test "test/*.test.ts"` (glob natif de Node 26). | Les nouveaux fichiers de test sont pris en compte automatiquement. |
| P1-9 | Contrôle dev : sans session, `proxy.ts` redirige toutes les routes vers `/login`, donc les routes API ne peuvent pas être compilées en dev sans connexion. Leur compilation est vérifiée par `next build` (Turbopack) ; l'essai réel connecté figure dans RECETTE.md. | Pas d'accès aux identifiants de l'utilisateur. |

## Phase 2 – Concepts, modes, notation

| # | Décision | Raison |
|---|----------|--------|
| P2-1 | `lib/tutor/modes.ts` porte toutes les règles par mode (`MODE_RULES` : libellé, description, notation, types de questions en alternance, une question à la fois, champ libre, ciblage des concepts faibles, `assessment_type`, consigne). Les routes `sessions`, `questions`, la page de séance, la liste des séances, le formulaire et `SessionChat` les lisent. | Une seule source de vérité. |
| P2-2 | Mode ciblé sans aucune mesure : erreur `step: "no-measure"` affichée comme un état vide explicite (« Rien à cibler pour l'instant »), pas comme une panne. | État vide demandé, aucune mesure inventée. |
| P2-3 | `mode_settings.conceptIds` (optionnel, mode ciblé uniquement) restreint les questions aux concepts imposés. Accepté par `POST /api/sessions` après vérification que les concepts appartiennent à l'utilisateur. | Prépare le bouton « Réviser maintenant » de la phase 4. |
| P2-4 | QCM : lettre seule ou dans une phrase courte (« la B », « c'est la B », « je pense que c'est la C », « option b »), ou texte de l'option ; plusieurs lettres ou plusieurs options → réponse ambiguë, demande de précision (422) sans note. Les options A–D sont cliquables hors examen. | Reconnaissance orale et écrite, jamais de note sur une réponse ambiguë. |
| P2-5 | **Note d'examen = moyenne des pourcentages de chaque question prévue, chaque question ayant le même poids** (sans réponse ou non générée = 0). Avant : somme de points, où un QCM valait 1 point et une question ouverte jusqu'à 100 points, ce qui écrasait les QCM. | Note lisible et équitable ; « score sur toutes les questions prévues ». |
| P2-6 | Sources : composant unique `SourceList` (titre du document + extrait nettoyé, dédoublonné), une seule section par réponse. Pendant l'examen, les sources sont masquées jusqu'à la correction. | Le JSON brut était illisible ; afficher les passages pendant l'épreuve donnerait la réponse (« sans indice »). |
| P2-7 | Échelle de texte des séances : 14 px lecture, 12 px secondaire, 11 px étiquettes ; 16 px dans les champs sur mobile (évite le zoom iOS). | Tailles auparavant de 9 à 21 px. |
| P2-8 | Concepts : les propositions sans chapitre ni document sont signalées avant tout envoi ; messages précis pour chaque code d'erreur de `save_concept_with_documents` (titre, description, doublon, chapitre ou document étranger). Fonction SQL inchangée. | Enregistrement cohérent concept + liens en une transaction, erreurs compréhensibles. |

## Phase 3 – Mémoire pédagogique

| # | Décision | Raison |
|---|----------|--------|
| P3-1 | Migration `20261204004650_concept_pedagogical_memories` (appliquée via le MCP, fichier identique md5) : `pedagogical_memories` reçoit `concept_id` (FK composite vers `concepts`, cascade), `recurring_errors`/`acquired_points` (jsonb tableaux), `source_assessment_ids`, `assessment_count`, une contrainte « concept ⇒ au moins 2 évaluations », le type `concept` et un index unique (user_id, concept_id). Politiques RLS propriétaire existantes conservées, GRANT `authenticated`, rien pour `anon`. | Étendre la table vide du schéma d'origine plutôt qu'en créer une autre. |
| P3-2 | **Calcul déterministe, sans Groq** (`lib/tutor/memory.ts`) : erreurs = QCM manqués (bonne réponse et réponse donnée), critères < 50 % (avec la justification de la correction), questions sans réponse ; acquis = QCM réussis, critères ≥ 80 %. Chaque élément cite l'évaluation source et sa date. Résumé : nombre d'évaluations, moyenne, nombre sous 60 %, mention « difficulté récurrente » si au moins 2 échecs sur les 3 dernières (même règle qu'en phase 4). Aucun niveau ni trait de personnalité. | Le quota Groq est le point faible du projet ; les faits sont déjà dans les évaluations, rien n'est inventé. |
| P3-3 | Recalcul après chaque notation (`assess`, `finalize-exam`) uniquement pour les concepts évalués, et seulement si l'ensemble des évaluations sources a changé. Un échec de calcul n'empêche jamais la notation. | « Au plus une fois par nouvelle évaluation ». |
| P3-4 | Utilisation : contexte compact (≤ 900 caractères, présenté comme des faits et non comme des consignes) ajouté aux messages du tuteur et à la génération de questions en modes Réviser et Ciblé (`MODE_RULES.usesMemory`). | Personnaliser sans gonfler les invites. |
| P3-5 | Page `/subjects/[id]/memory` (lien « Ma mémoire » sur la page matière) en lecture, avec suppression par action serveur (RLS, limitation). Une mémoire supprimée réapparaît seulement après une **nouvelle** évaluation du concept ; il n'y a donc pas de rattrapage automatique à l'ouverture de la page, qui annulerait la suppression. Les 4 concepts déjà évalués au moins 2 fois recevront leur mémoire à leur prochaine évaluation. | Respecter la suppression demandée par l'utilisateur. |

## Phase 4 – Répétition espacée

| # | Décision | Raison |
|---|----------|--------|
| P4-1 | Migration `20261204005532_spaced_review_schedule` (appliquée via le MCP, md5 identique) : `review_schedule` étendue (`interval_days`, `consecutive_successes`, `recent_failures`, `last_score`, `last_assessed_at`), une ligne unique par (utilisateur, concept). | Étendre la table vide existante (D5). |
| P4-2 | Tous les paramètres sont dans `public.compute_review_interval` (commentée) : < 60 % → 1 jour ; sinon 1/3/7/14/30 jours selon les réussites consécutives (≥ 60 %) ; ≥ 2 échecs sur les 3 dernières → 3 jours maximum. Vérifiée par `execute_sql` sur 8 cas, et miroir TypeScript `lib/tutor/spacing.ts` testé sur les mêmes cas. | Un seul endroit à modifier pour régler la règle. |
| P4-3 | Trigger `assessment_concepts_refresh_schedule` → `on_assessment_concept_schedule_change()` → `refresh_review_schedule()` (SECURITY DEFINER, `search_path = pg_catalog, public`, EXECUTE retiré à `public/anon/authenticated`). Il est distinct du trigger de `concept_progress`, qui n'a pas été modifié. | Exigence de la mission. |
| P4-4 | `review_schedule` : le rôle `authenticated` n'a plus que SELECT (INSERT/UPDATE/DELETE révoqués) ; les 4 politiques RLS propriétaire restent en place. Seule la base écrit le planning. | « Le client ne fait que lire. » Écart volontaire à la règle générale « GRANT complet ». |
| P4-5 | Échéance = début du jour UTC (heure d'Abidjan) + intervalle. « À réviser aujourd'hui » = échéance avant demain 0 h UTC, retards compris. Le planning initial a été calculé pour les 5 concepts déjà évalués (tous dus le 4 décembre 2026). | Une date lisible plutôt qu'une heure. |
| P4-6 | Tableau de bord : concepts dus groupés par matière (rattachement via chapitre, sinon document lié). « Réviser maintenant » crée une séance **Ciblé** avec `conceptIds` (20 au plus), suivie d'un planning sur 7 jours. Un concept sans matière rattachée apparaît dans le compteur mais sans bouton. | Une séance appartient à une seule matière. |

## Phase 5 – Tableau de bord et durabilité

| # | Décision | Raison |
|---|----------|--------|
| P5-1 | Statistiques réelles filtrées par `user_id` : matières, documents **prêts**, séances, évaluations notées. « Chapitres » est retiré (peu utile au suivi). | Aucune donnée fictive. |
| P5-2 | « Maîtrise par matière » = moyenne de `concept_progress.mastery_score` (calculée par trigger) sur les concepts évalués, triée de la plus faible à la plus forte, avec un état vide explicite. Le rattachement concept → matière (chapitre, sinon document) est mis en commun dans `lib/server/concept-subjects.ts`. | Une seule règle de rattachement. |
| P5-3 | `app/loading.tsx` (squelette dans l'AppShell, sans animation si `prefers-reduced-motion`), `app/error.tsx` (API Next 16 `retry`, sans détail technique, avec la référence `digest`) et `app/not-found.tsx`. Placés à la racine, ils couvrent toutes les pages. | Couverture complète au moindre coût. |
| P5-4 | Responsive : les nouvelles sections ont leurs points de rupture (640/700/760 px). Les pages existantes en avaient déjà ; à vérifier sur un vrai téléphone (RECETTE). | — |
| P5-5 | Durabilité vérifiée dans le code : messages, questions, réponses d'examen (sauvegardées 500 ms après la saisie), notes, mémoire et planning sont en base. `localStorage` ne contient que la préférence de lecture automatique de la voix. | Rien de critique côté client. |

## Phase 6 – Sécurité et qualité

| # | Décision / constat | Raison |
|---|--------------------|--------|
| P6-1 | Vérifié via le MCP : les 14 tables ont la RLS active, 4 politiques propriétaire et aucun droit `anon`. `concept_progress` et `review_schedule` sont en lecture seule pour `authenticated` (écrites par trigger). Advisors sécurité : seul reste « Leaked password protection disabled », à activer dans la console (A_FAIRE_MANUELLEMENT). Advisors performance : 15 index « inutilisés » de niveau INFO, conservés (index de clés étrangères, volume de données encore faible). | — |
| P6-2 | Toutes les routes renvoient `{ step, message, error }` (`error` gardé pour compatibilité avec le client). Pour les erreurs sans étape précise, l'étape est déduite du code HTTP (`stepForStatus`). Les 429 portent `retryAfterSeconds`, `limitType` et `Retry-After`. | Erreurs JSON claires partout. |
| P6-3 | Limitation par utilisateur ajoutée à `end`, `resume`, `start-exam`, `finalize-exam`, `signed-url` et `voice-consent` (`consumeRouteAttempt`). Les 15 routes valident toutes leurs entrées avec Zod. Les 5 appels externes (AnythingLLM ×2, Groq JSON, Whisper, Gemini) ont un `AbortSignal.timeout`. | Exigences du CLAUDE.md. |
| P6-4 | Recherche de secrets dans `.next/static` après le build (comptes seulement) : aucun nom de variable serveur, aucune valeur `gsk_`/`AIza`/URL Railway. La seule occurrence de `sb_secret_` est le test de format de clé de `supabase-js`, sans valeur. Aucun fichier `.env*` sensible n'est suivi par Git. | — |
| P6-5 | `SecureContextBanner` (dans l'AppShell) avertit quand `window.isSecureContext` est faux (ex. http://192.168.x.x). Lecture via `useSyncExternalStore`, donc pas de différence d'hydratation. | Le micro et `crypto.subtle` exigent un contexte sécurisé. |
| P6-6 | Nettoyage : plus aucun `console.log/info/debug` (seuls des `console.error` sans données sensibles restent), dossier parasite `projet_mtn/projet_mtn/.next` supprimé. `.env.example` est complet et commenté, et suivi par Git grâce à `!.env.example` dans `.gitignore`. | — |

## Phase 7 – Documentation et livraison

| # | Décision | Raison |
|---|----------|--------|
| P7-1 | `README.md` réécrit (présentation, schéma du flux, installation, variables, déploiement, limites et coûts, fonctionnalités reportées). Les règles de développement restent dans `CLAUDE.md`, sans doublon. | Un document par usage. |
| P7-2 | `RECETTE.md` suit l'ordre du protocole du lab (Document, Dialogue, Évaluation, Durabilité), puis Affichage. Chaque ligne précise le résultat attendu ; les cas « erreur d'API » et « données absentes » sont intégrés à chaque bloc. | Tests à faire par le propriétaire. |
| P7-3 | `A_FAIRE_MANUELLEMENT.md` regroupe les réglages hors code : Supabase (mots de passe divulgués, inscriptions, bucket, URL), Vercel (variables dont `GROQ_FALLBACK_MODEL` et `ASSESSMENT_ENCRYPTION_KEY`, région `dub1`, redéploiement), Railway, Groq/Gemini et GitHub. | Aucune valeur secrète dans le dépôt. |
| P7-4 | Aucun appel réel à Groq, AnythingLLM ou Gemini n'a été fait pendant la mission ; la vérification réelle ponctuelle est laissée au propriétaire (RECETTE 3.1–3.5 et A_FAIRE §6). La branche n'est ni poussée ni fusionnée. | Économie de quota et accord du propriétaire requis. |

## Correctifs après recette – préparation d'examen (4 décembre 2026)

Constat : journal `[groq-json] rate-limit { limitType: 'requests/minute', retryAfterSeconds: 2, automaticRetry: false }`, puis deux fois « Erreur AnythingLLM à l'étape recherche des passages (HTTP 500) ».

| # | Décision | Raison |
|---|----------|--------|
| C1 | **Cause du `automaticRetry: false` à 2 s** : un seul réessai automatique était autorisé par appel (`rateLimitRetried`). Le second 429, survenu après la première attente ou pendant le nouvel essai de validation JSON, était refusé alors que son délai était court. Correction : budget de **3 attentes automatiques par appel**, chacune de 20 s au plus (limites par minute seulement, jamais la limite journalière), plus une marge de 300 ms. Le journal indique `retryNumber` et, en cas de refus, la raison (`daily-limit`, `delay-too-long`, `unknown-delay`, `retry-budget-exhausted`). Les tests couvrent le cas observé, un deuxième 429 court, un 429 pendant le nouvel essai de validation et l'épuisement du budget. | Règle « ≤ 20 s → réessai automatique ». |
| C2 | **Recherche des passages** : elle passait par `POST /api/v1/workspace/{slug}/chat` en mode `query`, donc par un appel caché au LLM de l'espace (Groq). Probable source des HTTP 500 quand Groq était limité. Elle utilise désormais `POST /api/v1/workspace/{slug}/vector-search` avec `{ query, topN }` : calcul de l'embedding et recherche de similarité, **sans génération**. La route est présente dans `server/swagger/openapi.json` du tag **v1.20.0** d'AnythingLLM, et le code de cette version a été relu. Si l'instance renvoie 404, retour automatique au chat en mode `query`. Les deux voies réessaient sur 500/502/503/504 (après 1,5 s puis 4 s), jamais sur un timeout ni sur une erreur 4xx. La requête est le texte des concepts (titre et description), et non plus une consigne. Réponse validée par Zod (`lib/anythingllm/retrieval-core.ts`) ; les sources affichées restent celles réellement retrouvées. | Économiser le quota Groq et supprimer une cause de 500. |
| C3 | **Cadence** : file d'attente par utilisateur (`lib/server/groq-pacer.ts`), avec au moins **2,5 s** entre deux départs d'appels Groq. Les appels ne se chevauchent jamais, et les attentes sur 429 ont lieu dans la file. Elle couvre questions, notation, concepts et transcription Whisper. Elle vit en mémoire, par instance de fonction : suffisant pour un seul utilisateur, sans être une garantie globale. | Rester sous la limite de requêtes par minute pendant la préparation d'un examen. |
| C4 | **Messages distincts** : (a) limite Groq avec délai réel, y compris pour la transcription ; (b) AnythingLLM **indisponible** (500/502/503/504, avec le code HTTP) ; (c) **délai dépassé** ; (d) AnythingLLM **injoignable** ; (e) limite du modèle d'AnythingLLM (429, sans délai connu). Étapes JSON : `anythingllm-unavailable`, `anythingllm-timeout`, `anythingllm-unreachable`, `anythingllm-rate-limit`. La mention « ton message est conservé » n'apparaît que pour le dialogue. Utilisé par les routes questions, concept-proposals, messages et resume. | Diagnostic clair pour l'utilisateur. |
| C5 | Vérification dev : le serveur `next dev` du propriétaire tournait déjà sur le port 3000. `.next` n'a pas été supprimé pour ne pas casser sa session, et Next refuse un second serveur dans le même projet. La compilation a été vérifiée par `next build`, et les pages ont été interrogées sur le serveur existant. | Voir D6. |
| C6 | **Confirmé par le propriétaire le 4 décembre 2026** : le `/api/docs` de l'instance liste `/v1/workspace/{slug}/vector-search`. La recherche passe donc par la voie vectorielle ; le repli sur le chat ne sert que si la route disparaît (journal `vector-search-missing`). | Vérifié sur l'instance réelle. |

## Mission cohérence (branche `coherence`) – Audit avant modification

### Où une question est générée, stockée, affichée, notée ; où un score est calculé ou affiché

| Étape | Emplacement | Constat |
|-------|-------------|---------|
| Génération | `app/api/sessions/[id]/questions/route.ts` (invite, schéma `generatedQuestionSchema` de `lib/tutor/assessment.ts`) | La requête de recherche est toujours le même texte (tous les concepts éligibles), donc **les mêmes passages** à chaque question. Aucune liste des questions déjà posées, aucun contrôle de doublon. L'exemple JSON de l'invite contient `"correctOption":"A"` et **aucun mélange serveur**. Pas de raison par mauvaise option, pas de preuve exigée. |
| Stockage | `assessments.question_payload` (chiffré, `lib/server/assessment-crypto.ts`) ; `messages.assessment_question` (question publique avec les sources, puis le résultat) ; `session_concepts` | Rien ne relie une question à son énoncé normalisé : la détection de doublon est impossible. |
| Affichage | `app/ui/SessionChat.tsx` (`AssessmentQuestionPanel`, `ExamWorkspace`, `AssessmentResultDetails`, bandeau du score d'examen) ; `app/sessions/[id]/page.tsx` (relit les messages avec leur `result`) | Score affiché « /100 » à 3 endroits. Les sources d'une question de quiz sont montrées **avant** la réponse (indice). La correction d'un QCM affiche seulement la bonne réponse et l'explication, rien sur l'option choisie. |
| Notation | `app/api/sessions/[id]/assess/route.ts` (QCM déterministe, `gradeOpen` via Groq) ; `app/api/sessions/[id]/finalize-exam/route.ts` ; `lib/tutor/assessment.ts` (`recognizeMcqAnswer`, `calculateGrade`) ; `lib/tutor/exam.ts` (`calculateExamScore`) | `calculateGrade` accepte une « preuve » absente de la réponse (points de politesse possibles). Une réponse vide ou hors sujet part quand même vers Groq. L'examen est noté en moyenne de pourcentages (poids égal), pas en points. |
| Calcul des scores | `assessments.score` (0–100) → `assessment_concepts.score` → triggers `concept_progress.mastery_score` et `review_schedule` ; `review_sessions.mode_settings.finalScore` ; mémoire (`lib/tutor/memory.ts`) | Stockage en pourcentage, **conservé**. |
| Affichage des scores | `SessionChat.tsx` (« Résultat : x/100 » ×2, « Score : x/100 ») ; `app/page.tsx` (« dernier score x % », maîtrise « x % ») ; `lib/tutor/memory.ts` (texte « moyenne x % », « sous 60 % », « (x %) ») montré sur `/subjects/[id]/memory` et dans le contexte du tuteur | À convertir sur 20. Historique des séances (`app/sessions/page.tsx`, page matière) : aucune note affichée. Lecture vocale (`lib/tutor/speech-text.ts`) : aucune note lue aujourd'hui. |

### Causes des incohérences constatées
1. **Même question cinq fois** : mêmes passages à chaque appel, aucune mémoire des énoncés, aucun contrôle.
2. **Bonne réponse toujours A** : exemple `"correctOption":"A"` copié par le modèle, et aucun mélange côté serveur.
3. **Notes sur 100** : valeur brute affichée telle quelle.
4. **Résultat visible avant la remise** :
   - `finalize-exam` écrit la correction question par question, dans `assessments.assessment_result` **et** dans `messages.assessment_question.result`. Si Groq échoue en cours de route (429), la séance reste active avec des corrections partielles. La page les affiche, et `ExamWorkspace` montre `question.result` sans vérifier la fin de l'examen.
   - Côté API, `assess` renvoie `assessment_result` **avant** de tester le mode examen, et `questions` (requête rejouée) renvoie `score` et `result`.
   - Les sources de chaque question partent aussi pendant l'épreuve.
5. **Correction sans raison de l'erreur** : aucune raison par mauvaise option n'est générée ni enregistrée.

## Partie 1 – Notation sur 20

| # | Décision | Raison |
|---|----------|--------|
| N1 | Stockage inchangé en pourcentage : `assessments.score`, `concept_progress` (trigger non modifié), `review_schedule`, règle « < 60 % → lendemain ». Tout affichage passe par `lib/tutor/score.ts` : `formatScoreOn20` (arrondi au demi-point, virgule : 59 % → « 12/20 », 62,5 % → « 12,5/20 »), `spokenScoreOn20` et `speakScoresOn20` (« 12,5 sur 20 » à l'oral, appliqué dans `cleanSpeechText`). | Une seule fonction pour éviter les écarts d'affichage. |
| N2 | Remplacés : résultat d'une question et note d'examen (`SessionChat`), maîtrise par matière et dernière note du planning (tableau de bord), textes de la mémoire (« moyenne 10/20 · 2 sous 12/20 »). Historique des séances et page matière : aucune note affichée, rien à changer. Un test parcourt `app/` et `lib/` et échoue si « /100 » ou « } % » réapparaît. | Non-régression. |
| N3 | Barème : un **QCM vaut 2 points**, une **question ouverte 5 points** (somme imposée de sa grille, voir partie 4). Note d'examen = points obtenus / points prévus de **toutes** les questions (sans réponse comprises) × 20. Une question prévue mais jamais générée compte au barème moyen. Les anciennes questions gardent leur barème réel (somme de leur grille ; 2 pour un QCM). | Formule demandée. Un QCM pèse moins qu'une question rédigée (25 % de chances au hasard). |
| N4 | Les 3 mémoires existantes, au texte en « % », sont recalculées une seule fois à leur prochaine lecture (page « Ma mémoire » ou contexte du tuteur). Une mémoire supprimée n'est jamais recréée par ce biais. | Pas de texte ancien format visible. |

## Partie 2 – Jamais deux fois la même question

| # | Décision | Raison |
|---|----------|--------|
| U1 | Migration `20261204091012_question_uniqueness_and_exam_privacy` sur `assessments` : `question_normalized`, `question_hash` (SHA-256, **unique par séance**), `concept_ids`, `source_keys`, `pending_result` (correction d'examen chiffrée, partie 5). RLS propriétaire existante, GRANT `authenticated`, rien pour `anon`. | Mémoire de séance et dernière barrière en base. |
| U2 | Plan avant génération (`lib/tutor/question-plan.ts`) : chaque emplacement fixe concept et type. Rotation entre concepts, poids 1 + (100 − maîtrise)/25 en mode ciblé, jamais deux fois de suite le même concept s'il en existe d'autres. En examen, le plan est enregistré dans `mode_settings.plan`. Le serveur impose `conceptIds` = concept de l'emplacement. | Questions réparties et prévisibles. |
| U3 | Recherche vectorielle **par concept** (8 candidats), en excluant les passages déjà utilisés dans la séance. Deux passages neufs par question. Sans passage neuf, deux concepts de repli sont essayés. | Des passages différents produisent des questions différentes. |
| U4 | Anti-doublon (`lib/server/question-guard.ts`, `question-generation-core.ts`) : rejet si l'empreinte existe ou si la similarité Jaccard sur les trigrammes de mots dépasse 0,6, contre la séance ou contre les questions du même concept sur 7 jours. Le modèle reçoit toujours la liste des questions déjà posées. Sur doublon : **une** régénération avec d'autres passages. Si le doublon persiste ou si le contenu est épuisé : erreur `no-distinct-question` avec un message clair. En examen, la préparation s'arrête et propose de commencer avec les questions prêtes. | Jamais de doublon enregistré, même en cas de requêtes concurrentes (contrainte unique, 409). |

## Partie 3 – Validateur de QCM

| # | Décision | Raison |
|---|----------|--------|
| V1 | Le modèle ne donne **plus de lettre**. Il renvoie 4 options `{text, correct, why}`, une explication et une preuve. Le serveur (`lib/server/question-validator.ts`) mélange les options avec `crypto.randomInt` (Fisher-Yates), recalcule la lettre correcte et enregistre chiffrés la bonne réponse, la raison de chaque mauvaise option (`optionReasons`, par lettre après mélange), la preuve et le barème. | Supprime la cause de « toujours A ». Test : sur 400 mélanges, chaque lettre est correcte dans 15 à 35 % des cas. |
| V2 | Règles du QCM : 4 options non vides, distinctes après normalisation, la plus longue au plus 3 fois plus longue que la plus courte, exactement une vraie. Options interdites : « toutes les réponses », « aucune des réponses », « A et B », « les deux », « ci-dessus ». Une raison pour chaque mauvaise option. | Correction déterministe et sans ambiguïté. |
| V3 | Règles de toute question : la preuve (au moins 15 caractères normalisés) doit figurer **mot pour mot** dans les passages réellement retrouvés. L'énoncé est en français, finit par « ? » ou est une consigne (« Explique… », « Cite… ») et ne parle ni de l'application, ni du tuteur, ni des « passages fournis ». Le concept est imposé par le serveur à partir du plan (concepts de la seule matière de la séance) : le modèle ne le choisit plus. | La question porte sur le cours et ne repose pas sur une invention. |
| V4 | Le validateur est branché dans le `superRefine` du schéma. Un refus est renvoyé au modèle avec le motif pour un second essai (mécanisme existant de `generateGroqJsonWith`). Après deux refus, l'erreur est claire et rien n'est enregistré. Plafonds de jetons relevés (QCM 900, ouverte 800), car la sortie contient désormais les raisons et la preuve. | Jamais de question non validée montrée ni enregistrée. |

## Partie 4 – Questions ouvertes

| # | Décision | Raison |
|---|----------|--------|
| O1 | Grille validée avant enregistrement : 3 à 5 critères distincts, points entiers d'au moins 1, **somme = 5** (barème d'une question ouverte). La grille est chiffrée avec la question, donc avant toute réponse. | Barème fixe et connu à l'avance. |
| O2 | Notation (`lib/server/open-grading-core.ts`) : chaque critère est noté entre 0 et son maximum (refus renvoyé au modèle sinon), avec une justification non vide. La preuve doit figurer mot pour mot (normalisée) dans **la réponse de l'étudiant**, sinon le critère vaut 0 avec la mention « 0 point ». Le serveur recalcule le total. | Pas de points de politesse ni de preuve inventée. |
| O3 | Réponse vide ou non-réponse (« je sais pas », « ? », « aucune idée ») : 0 avec explication, **sans appel à Groq**. Réponse hors sujet (aucune racine de mot commune avec l'énoncé, la grille, la preuve et les passages) : 0 avec explication, sans appel. | Économie de quota et note honnête. |

## Partie 5 – Correction et affichage

| # | Décision | Raison |
|---|----------|--------|
| C1 | Correction d'un QCM (`lib/tutor/correction.ts`) dans l'ordre : 1. « Ta réponse : X — c'est juste / c'est faux : raison » (raison de l'option choisie, enregistrée chiffrée avec la question) ; 2. « Bonne réponse : Y — explication » ; 3. sources. La note suit le verdict (juste → 20/20, faux → 0/20). Pour les anciennes questions sans raisons, une raison générique est affichée. | Comprendre son erreur, pas seulement la bonne réponse. |
| C2 | Réponse ambiguë (« B ou C », « je sais pas ») en quiz : HTTP 422, étape `ambiguous`, message « précise une seule lettre… Aucune note n'a été attribuée ». À la remise d'un examen, une réponse illisible vaut 0, notée « Réponse non reconnue ». | Pas de note devinée. Un examen remis doit être noté. |
| C3 | Examen, **rien avant la remise**. (a) `assess` traite le mode examen **avant** tout renvoi d'un résultat existant et ne renvoie que `saved_for_exam`. (b) `questions`, sur une requête rejouée pendant l'examen, renvoie la question expurgée (sans `score`, `result` ni sources). (c) La page de séance expurge les messages tant que l'examen est actif (`redactMessagesForSession`). (d) `ExamWorkspace` n'affiche la correction que si l'examen est terminé. (e) `finalize-exam` corrige **toute** la copie en mémoire, met chaque correction de côté chiffrée (`assessments.pending_result`) pour ne pas re-solliciter Groq en cas d'échec, puis publie tout d'un coup (résultats, messages, progression) et clôt la séance. Un échec en cours de route ne laisse donc aucune correction visible. | Supprime les 5 chemins de fuite relevés à l'audit. |
| C4 | Les sources ne partent plus avec la question (quiz comme examen, elles serviraient d'indice). Elles arrivent avec la correction, dans **une seule** section en fin de correction. Interface : « Réponse enregistrée. » seulement pendant l'épreuve. Les points des critères s'accordent (« 1/1 point », « 2/3 points »). Les lignes de correction gardent la taille de texte de la séance. | Une seule section de sources, accords, tailles homogènes. |

## Partie 6 – Tests de non-régression (`npm test`, 110 tests, aucun appel réseau)

| Cas exigé | Test |
|-----------|------|
| Même question renvoyée 5 fois → une seule gardée, régénération, message clair | `test/question-uniqueness.test.ts` |
| Bonne réponse toujours A → lettres équilibrées après mélange (400 tirages, 15–35 %) | `test/question-validator.test.ts`, `test/coherence-regression.test.ts` |
| Note sur 20 partout (`formatScoreOn20`) + scan du code sans « /100 » ni « } % » | `test/score.test.ts` |
| L'API d'examen ne révèle rien avant la remise ; note calculée sur toutes les questions | `test/exam-privacy.test.ts`, `test/exam.test.ts` |
| Sortie du modèle avec `<think>`, balises ``` et texte autour → extraction correcte | `test/coherence-regression.test.ts`, `test/json-extraction.test.ts`, `test/groq-json.test.ts` |
| 429 avec retry-after 2 s → réessai automatique | `test/groq-json.test.ts` |
| QCM refusé : options en double, deux bonnes réponses, preuve absente des passages | `test/question-validator.test.ts` |
| Grille dont la somme ≠ barème → refusée | `test/open-grading.test.ts` |
| « c'est la C » reconnu après mélange | `test/question-validator.test.ts`, `test/coherence-regression.test.ts` |

## Partie 7 – Vérification

- `npx tsc --noEmit`, `npm run lint`, `npm test` (110/110) et `npm run build` passent.
- Le serveur de dev de l'utilisateur tournait déjà (port 3000) : ni arrêté ni supprimé (`.next` y est verrouillé). Les pages et routes modifiées répondent (307 vers /login sans session) ; leur compilation est vérifiée par le build.
- Le test réel limité (quiz de 5 questions) demande une session connectée : il est à faire par l'utilisateur (RECETTE 6.1 à 6.13).

## Correctifs examen : consultation après la remise et bouton « Rendre l'examen »

### Cause : correction limitée à la question 1/N
Dans `ExamWorkspace`, « Précédent » et « Suivant » étaient désactivés par la condition `disabled={… || ended}`, présente depuis la première version (`ef67035`). De plus, `moveTo` réenregistrait la réponse avant chaque déplacement, ce qui échoue sur un examen clôturé. Une fois l'examen terminé, on restait donc sur la question 1.

### Cause : « Rendre l'examen » introuvable pendant l'épreuve
- `git log -S "Rendre l’examen"` ne montre **aucun** commit qui retire le bouton. Il existe depuis `ef67035`, mais seulement dans la barre de navigation **sous** la carte de la question.
- Sur une question ouverte (champ de 6 lignes et bloc de dictée), cette barre sort de l'écran. Et le bouton était grisé à chaque sauvegarde automatique (`disabled={saving || …}`, déclenchée 500 ms après chaque frappe).
- L'en-tête de séance ne contenait que le chronomètre.
- Les 5 derniers examens en base ont pourtant tous été clôturés avant leur échéance, le dernier après les commits de la mission cohérence. Le bouton fonctionnait donc, mais il était mal placé et souvent inactif.

### Décisions
| # | Décision | Raison |
|---|----------|--------|
| E1 | En lecture seule, seules les réponses sont verrouillées (options, champ, dictée, envoi ; la réponse est affichée en texte). Précédent / Suivant, les pastilles numérotées et le récapitulatif restent actifs sur toutes les questions. | Consulter toute la correction. |
| E2 | Correction finale : récapitulatif en tête (n°, type, ta réponse, bonne réponse, note sur 20 par question, « Sans réponse » signalé). Un clic sur une ligne mène au détail. Pastilles colorées juste / partiel / faux / sans réponse après la remise ; **neutres** pendant l'épreuve (répondue ou non, jamais juste ou faux). | Vue d'ensemble et navigation directe. |
| E3 | « Rendre l'examen » est affiché en permanence dans l'en-tête de la séance pendant l'épreuve, ainsi que sous la dernière question. Il reste disponible avec des questions sans réponse et disparaît une fois l'examen terminé. La confirmation compte les questions sans réponse (« 1 question sans réponse comptera 0. Rendre quand même ? »). | Bouton toujours trouvable. |
| E4 | Clôture factorisée dans `lib/server/exam-finalize.ts` : correction de toutes les questions, puis publication, puis `status = ended` et `ended_at`. La réponse renvoie la correction de **chaque** question (`results`, par `clientAssessmentId`), fusionnée tout de suite dans l'écran. Une requête rejouée sur un examen clos renvoie la même note et les mêmes corrections. | Correction immédiate, sans recharger la page. |
| E5 | Double clic ou requête concurrente : une seule correction par séance (`createSingleFlight`), et le client bloque les envois pendant la correction. La clôture n'insère jamais dans `assessments`, et les publications ne touchent que les lignes non encore corrigées. | Pas de doublon, pas d'appel Groq en double. |
| E6 | Échéance dépassée sans clic (onglet fermé) : la page de séance clôt et corrige l'examen côté serveur à sa prochaine ouverture. Si l'onglet est ouvert, le chronomètre déclenche la clôture comme avant, et `assess` refuse toute réponse après l'échéance. Pas de tâche planifiée : elle exigerait la clé `service_role`, interdite. | Clôture garantie sans dépendre du clic. |

## Notation en points (note finale = somme des points obtenus)

| # | Décision | Raison |
|---|----------|--------|
| P1 | Migration `20261204195655_question_points_and_session_title` : `assessments.max_points` (barème, 0 < x ≤ 20) et `assessments.earned_points` (0 ≤ points ≤ barème, contrôlé par contrainte). Colonnes nullables : les évaluations antérieures restent valides. Les politiques RLS propriétaire existantes s'appliquent, GRANT `authenticated`, rien pour `anon`. | Barème et points cohérents en base. |
| P2 | Examen : barème fixé **avant** la génération par `lib/tutor/exam-scale.ts`, avec une somme toujours égale à **20** (QCM ≥ 1 point, question ouverte ≥ 3, répartition pondérée QCM 2 / ouverte 5 au plus fort reste). La grille d'une question ouverte doit valoir exactement son barème. Au plus 20 questions par examen (au moins 1 point chacune) : l'API et le formulaire limitent désormais à 20 au lieu de 50. | La règle « barème total = 20 ». |
| P3 | Note finale = **somme des points obtenus** (`finalPoints`, enregistrée dans `mode_settings` avec `totalPoints`), affichée exactement (« 14/20 », « 13,5/20 »), jamais une moyenne de notes. Le pourcentage stocké (`finalScore`, `score`) n'est qu'une conversion, pour la progression des concepts (trigger inchangé). Les anciens examens sans barème gardent leur affichage historique. | Formule demandée. |
| P4 | Chaque question affiche ses points sur **son** barème (« Points : 4/5 »), en quiz comme en examen. Le barème est visible avec la question. Récapitulatif : colonnes « Points obtenus » et « Barème », puis une ligne « Note finale (somme des points obtenus) ». | Distinguer points, barème et note finale. |
| P5 | Une question sans réponse ou à réponse illisible vaut 0 point. Une question non corrigée n'a pas de points (`null`, affichée « Non corrigée ») et n'est jamais comptée juste. | Pas de points automatiques. |
| P6 | Validation : `start-exam` vérifie que la somme des barèmes vaut 20. En départ partiel, les QCM sont rééquilibrés, les grilles ouvertes étant déjà enregistrées ; si c'est impossible, refus avec message explicatif. `finalize-exam` refuse aussi une copie dont le barème ne vaut pas 20. | « Empêcher la validation si le barème ≠ 20 ». |

## Matières, séances et chapitres : fenêtres modales et confirmation

| # | Décision | Raison |
|---|----------|--------|
| M1 | Aucun formulaire d'ajout ou de modification n'est affiché en permanence. Ils s'ouvrent dans une fenêtre modale (`app/ui/Modal.tsx`, sur l'élément `<dialog>` natif) : fond assombri, focus gardé dans la fenêtre, fermeture par le bouton ou Échap. Sur mobile (≤ 560 px), la fenêtre devient un panneau ancré en bas, avec des boutons pleine largeur. | Interface épurée, accessible et adaptée au mobile. |
| M2 | `EntityFormDialog` : en modification, « Enregistrer les modifications » ouvre une **seconde fenêtre** (« Confirmer les modifications ? »). Rien n'est envoyé au serveur avant « Confirmer ». « Annuler » revient au formulaire, saisie conservée. En cas d'échec, le formulaire reste ouvert avec la saisie et l'erreur. En cas de succès, les fenêtres se ferment, un message de succès s'affiche et la page est actualisée. Le déroulé est un réducteur pur (`entity-form-flow.ts`), testé. | Confirmation obligatoire, vérifiable par les tests. |
| M3 | Matières : bouton « Ajouter une matière » dans la colonne de droite (la grille PC est conservée) et dans l'état vide ; « Modifier la matière » sur la page matière. Chapitres : « Ajouter un chapitre » dans l'en-tête de la section, avec l'ordre suivant proposé ; « Modifier » sur chaque carte. Séances : « Nouvelle séance » en modale sur la liste et sur la page matière (la page `/sessions/new` reste disponible pour les liens existants) ; « Modifier la séance » sur la page de la séance. | Les trois fonctionnalités demandées. |
| M4 | Une séance n'avait aucun champ modifiable. Ajout d'un **titre facultatif** (`review_sessions.title`, 1 à 120 caractères, même migration que P1), saisi à la création ou modifié ensuite. Le mode, la matière et les questions restent figés, car les changer invaliderait les évaluations. | « Modifier une séance » sans casser les données. |
| M5 | Les actions serveur existantes (`createSubject`, `updateSubject`, `createChapter`, `updateChapter`) sont réutilisées telles quelles ; seule `updateSessionTitle` est nouvelle (Zod, RLS, `user_id`). La suppression reste un bouton séparé, sans changement. | Ne pas recréer ce qui fonctionne. |

## Correctif : doublon persistant → concept de repli

Cas observé (examen, 7 concepts dans la matière, 5 questions sur le concept prévu en 7 jours) : la première question était trop proche d'une question récente (similarité 0,73), la régénération aussi, et la route a répondu 409 dès la première question.

**Cause :** `generateDistinctQuestion` passait aux concepts de repli quand un concept n'avait plus de passage neuf, mais **pas** quand ses questions restaient des doublons : il abandonnait tout de suite.

**Correction :** après la régénération sur le concept prévu, un essai unique sur chaque concept de repli (au plus 2), avec tous les énoncés refusés dans la liste à éviter. Au pire 4 appels Groq par question, contre 2 avant. L'emplacement garde son type et son barème. L'échec clair n'arrive qu'en dernier recours, et un doublon n'est jamais enregistré. Deux tests ajoutés dans `test/question-uniqueness.test.ts`.

## Refonte UX des formulaires

| # | Décision | Raison |
|---|----------|--------|
| U1 | Composants communs créés une fois : `Modal` (fenêtre sur PC, panneau qui monte du bas ≤ 560 px, en CSS), `ConfirmDialog`, `Toast` (`ToastProvider` dans `app/layout.tsx`), `EntityFormDialog`, `DeleteDialog`. | Réutilisés partout, un seul comportement à tester. |
| U2 | Accessibilité de `Modal` : `<dialog>` + `showModal()` (fond inerte), `aria-modal`, titre via `aria-labelledby`, boucle Tab / Maj+Tab, fermeture par Échap, croix ou clic sur le fond, retour du focus au bouton d'origine. | Exigence d'accessibilité. |
| U3 | Modification : le bouton est désactivé tant qu'aucun champ ne change ; le récapitulatif ne montre que les champs modifiés (ancienne → nouvelle valeur, libellés lisibles). Les champs portent un `data-label` ; le calcul des différences est pur (`diffSnapshots`) et testé. Fermeture avec des changements : « Abandonner les modifications ? ». | Confirmation éclairée, pas de perte de saisie. |
| U4 | L'action envoyée est lue dans une ref et consommée avant l'appel : un nouveau rendu pendant l'envoi ne relance jamais l'enregistrement ; la fenêtre ne peut pas se fermer pendant l'envoi. | Pas de double envoi. |
| U5 | Suppressions : fenêtre de conséquences calculées d'après les vraies clés étrangères (`ON DELETE CASCADE`). Attention : supprimer un chapitre supprime aussi ses concepts **et les documents rattachés à ce chapitre**, ce qui est désormais affiché. Matière : nom à retaper, revérifié côté serveur (`deleteSubject` compare `confirmName`). Archivage de document et suppression de mémoire passent aussi par une confirmation. | Jamais de suppression en un clic, conséquences exactes. |
| U6 | Validation Zod serveur inchangée ; les actions renvoient en plus `fieldErrors` (`lib/forms/field-errors.ts`) et la route des concepts un `field`, affiché sous le champ concerné. | Messages au bon endroit. |
| U7 | Listes actualisées par `router.refresh()` (rendu serveur à jour, sans rechargement complet). `ConceptManager` lit désormais ses concepts depuis les props au lieu d'un état local. | Une seule source de vérité. |
| U8 | Import PDF dans une fenêtre (« Importer un PDF ») : la liste des documents prend toute la largeur. La page `/sessions/new` reste accessible (aucun lien interne n'y mène plus). | Aucun formulaire permanent. |

## Gestion des matières

| # | Décision | Raison |
|---|----------|--------|
| G1 | « Mes matières » : cartes en grille 3 / 2 / 1 colonnes. Statistiques calculées côté serveur par `computeSubjectStats` (pur, testé) : documents prêts, chapitres, concepts (de ses chapitres ou liés à ses documents, comme la page matière), maîtrise moyenne des concepts déjà évalués (affichée sur 20), dernière séance. | Vue d'ensemble sans requête par matière. |
| G2 | Toute la carte ouvre la matière : le lien du titre couvre la carte (`::after`), le menu « ⋯ » est au-dessus. Pas de bouton dans un lien (HTML valide, lecteurs d'écran). | Accessibilité. |
| G3 | `ActionMenu` (motif « menu button ») : Entrée / Espace / flèches, Début / Fin, Échap, Tab, clic extérieur. Choisir une action rend d'abord le focus au « ⋯ », puis ouvre la fenêtre : le focus revient au « ⋯ » à la fermeture. Les fenêtres existantes s'ouvrent par `controlRef` (`showTrigger={false}`), sans être dupliquées. | Mêmes modales, confirmations et toasts que pour chapitres et concepts. |
| G4 | Page matière : les cartes « Paramètres » et « Gestion » sont remplacées par le menu « ⋯ » à côté du titre ; « Importer un PDF » et « Nouvelle séance » vont dans l'en-tête (retirés des en-têtes de section pour éviter les doublons) ; les chapitres passent en pleine largeur. | Largeur rendue au contenu. |
| G5 | Numéro de chapitre = position dans l'ordre + 1, sur deux chiffres (`chapterNumber`) ; le champ « Ordre » sert toujours au tri. | Plus de « 00 ». |
