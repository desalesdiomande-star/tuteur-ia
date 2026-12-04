# Tuteur IA – MTN

Lab 01 « Mon tuteur IA » (BIG FIVE x MTN QG Digital).

Application web de tutorat personnel pour un seul utilisateur, le propriétaire. Elle couvre les fonctions suivantes :

- **Cours PDF privés** : import par matière, stockage privé, indexation pour la recherche.
- **Tutorat fondé sur les cours (RAG)** : le tuteur répond à partir des passages retrouvés, et les sources affichées sont celles réellement récupérées.
- **Cinq modes de séance** :
  - Comprendre : dialogue libre ;
  - Réviser : questions ouvertes et autoévaluation ;
  - Quiz : QCM et questions ouvertes ;
  - Examen : chronométré, corrigé à la fin ;
  - Ciblé : concepts les plus faibles, ou concepts dus en révision.
- **Évaluations sans score inventé** :
  - les QCM sont corrigés de façon déterministe par le serveur ;
  - les questions ouvertes sont notées selon une grille enregistrée et chiffrée avant la réponse ;
  - le total est toujours recalculé par le serveur.
- **Voix** : dictée (Groq Whisper, avec consentement explicite) et voix du tuteur (Gemini TTS, voix du système en secours). Aucun audio n'est stocké.
- **Mémoire pédagogique par concept** : faits observés à partir de deux évaluations (erreurs récurrentes, acquis), avec renvoi aux évaluations sources. Le tuteur s'en sert en modes Réviser et Ciblé.
- **Répétition espacée** :
  - après un score sous 60 %, révision le lendemain ;
  - après une réussite, intervalles de 1, 3, 7, 14 puis 30 jours ;
  - en cas d'erreurs récurrentes, l'intervalle est plafonné à 3 jours.
  - Le tableau de bord affiche « À réviser aujourd'hui » et le planning des 7 prochains jours.

Les règles de développement sont dans [`CLAUDE.md`](CLAUDE.md), les choix techniques dans [`DECISIONS.md`](DECISIONS.md), les tests manuels dans [`RECETTE.md`](RECETTE.md) et les réglages hors code dans [`A_FAIRE_MANUELLEMENT.md`](A_FAIRE_MANUELLEMENT.md).

## Architecture

```
Navigateur (React 19, micro via MediaRecorder)
   │  HTTPS, cookies de session Supabase
   ▼
Next.js 16 sur Vercel (App Router, proxy.ts = garde d'authentification, fonctions à Dublin)
   │  getClaims() + client Supabase de l'utilisateur : la RLS fait la sécurité
   ├──► Supabase
   │      Auth (inscriptions fermées)
   │      PostgreSQL : 14 tables, RLS propriétaire, triggers
   │        concept_progress, review_schedule, pedagogical_memories
   │      Storage : bucket privé coursematerials/<user>/<matière>/<document>.pdf
   ├──► AnythingLLM sur Railway
   │      Un espace par matière (Tuteur-<subject_id>), un fil par séance
   │      Indexation des PDF, recherche de passages, réponses du dialogue
   ├──► Groq
   │      Qwen (GROQ_MODEL) : questions, notation par grille, propositions de concepts (JSON validé par Zod)
   │      Whisper large-v3-turbo : transcription de la dictée
   └──► Gemini : synthèse vocale de la voix du tuteur
```

Le parcours d'une question notée se déroule ainsi :
1. Recherche des passages dans AnythingLLM.
2. Génération de la question par Groq, à partir de passages compacts.
3. Chiffrement de la bonne réponse ou de la grille, enregistrée dans `assessments`.
4. Réponse de l'étudiant, puis correction sur le serveur : déterministe pour un QCM, grille plus Groq pour une question ouverte.
5. Écriture dans `assessment_concepts`, ce qui déclenche les triggers :
   - mise à jour de la maîtrise (`concept_progress`) ;
   - recalcul du planning (`review_schedule`).
6. Mise à jour de la mémoire pédagogique.

## Installation locale

Prérequis : Node.js 22 ou plus récent (les tests utilisent `--experimental-strip-types`), un projet Supabase, une instance AnythingLLM, des clés Groq et Gemini.

```bash
npm install
cp .env.example .env.local      # puis remplir les valeurs (voir ci-dessous)
npm run dev                     # http://localhost:3000
```

Ouvre toujours l'application sur **http://localhost:3000**. Une adresse réseau `http://192.168.x.x` n'est pas un contexte sécurisé : le micro et `crypto.subtle` y sont bloqués, et un bandeau le signale.

Base de données : les 13 migrations de `supabase/migrations` reconstruisent le schéma complet, dans l'ordre de leur numéro de version. On peut les appliquer avec `supabase db push` ou avec l'éditeur SQL.

Vérifications :

```bash
npx tsc --noEmit
npm run lint
npm test          # tests unitaires, réponses Groq simulées : aucun quota consommé
npm run build
```

## Variables d'environnement

Les noms et leur rôle sont dans [`.env.example`](.env.example). Seules les variables `NEXT_PUBLIC_*` atteignent le navigateur.

| Variable | Rôle |
|----------|------|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Client Supabase (clé publiable, jamais `service_role`) |
| `ANYTHINGLLM_BASE_URL`, `ANYTHINGLLM_API_KEY` | Instance AnythingLLM (Railway) |
| `GROQ_API_KEY`, `GROQ_MODEL` | Génération et notation en JSON, Whisper |
| `GROQ_FALLBACK_MODEL` | Optionnel : modèle de secours **uniquement** pour générer des questions après un 429 |
| `GEMINI_API_KEY` | Voix du tuteur |
| `ASSESSMENT_ENCRYPTION_KEY` | Chiffrement des bonnes réponses et des grilles (≥ 32 caractères, ne plus la changer ensuite) |

## Déploiement

- **Supabase** : appliquer les migrations ; fermer les inscriptions ; créer l'utilisateur propriétaire ; vérifier le bucket privé `coursematerials`.
- **Railway** : déployer AnythingLLM avec un volume persistant ; générer une clé d'API.
- **Vercel** :
  - importer le dépôt GitHub privé ;
  - définir toutes les variables (Production et Preview) ;
  - choisir la région des fonctions Dublin (`dub1`), proche de Supabase et de Railway en Europe.
  - Chaque fusion dans `main` redéploie automatiquement.

Le détail pas à pas est dans [`A_FAIRE_MANUELLEMENT.md`](A_FAIRE_MANUELLEMENT.md).

## Limites et coûts

- **Groq** :
  - offre gratuite limitée par minute (requêtes et jetons) et par jour ;
  - l'application lit les en-têtes de limite, réessaie seule une fois si l'attente est de 20 s ou moins, et affiche sinon le délai réel ou « limite journalière atteinte » ;
  - la préparation d'un examen génère les questions une par une et peut reprendre là où elle s'est arrêtée ;
  - la mémoire pédagogique et la répétition espacée ne consomment aucun appel Groq.
- **Railway** : AnythingLLM consomme des crédits en continu. Si l'instance est arrêtée, le dialogue et la génération de questions échouent avec un message clair, mais les données restent dans Supabase.
- **Supabase Free** : 500 Mo de base et 1 Go de stockage. Le projet est mis en pause après une période d'inactivité : il faut alors le relancer depuis la console. Un PDF fait au plus 20 Mo.
- **Vercel Hobby** : durée des fonctions limitée. Les routes longues déclarent `maxDuration` (au plus 180 s) : vérifier que le plan Vercel l’autorise.
- **Gemini** : quota de synthèse vocale. En cas d'échec, la voix du système prend le relais.
- **Limitation des requêtes** : elle est en mémoire, par instance de fonction. C'est suffisant pour un seul utilisateur, mais ce n'est pas une limite globale stricte.

## Fonctionnalités reportées

- OCR des PDF scannés : seuls les PDF contenant du texte sont exploitables.
- Voix immersive : conversation vocale continue, interruption du tuteur.
- Tests de bout en bout (Playwright) exécutés en intégration continue.
- Planning de révision personnalisable : les paramètres sont fixés dans `public.compute_review_interval`.
