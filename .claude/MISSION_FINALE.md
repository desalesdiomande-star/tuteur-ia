Mission finale – Terminer Tuteur IA MTN

Lis d'abord CLAUDE.md : ses règles s'appliquent à toute cette mission et priment sur tout raccourci. Objectif : livrer le projet complet du Lab 01 (modules Fondations, Connaissance, Dialogue, Apprentissage) en enchaînant les phases ci-dessous sans attendre de validation entre elles, sauf blocage réel.

Méthode de travail (obligatoire)
Travaille sur la branche pedagogie (crée-la depuis l'état actuel si besoin). Un commit clair à la fin de chaque phase. Ne pousse pas et ne fusionne pas dans main sans mon accord.
Avant de coder une phase : inspecte le code et le schéma réels (via le MCP Supabase), ne devine pas.
Migrations : versionnées dans supabase/migrations ET appliquées via le MCP, avec RLS propriétaire (4 politiques), GRANT authenticated, rien pour anon. Ne modifie jamais le trigger existant de concept_progress.
Économise le quota Groq : tests unitaires avec des réponses simulées (mocks) ; appels réels à Groq/AnythingLLM/Gemini seulement pour une vérification finale ponctuelle.
Fin de chaque phase : npx tsc --noEmit, lint, npm test, npm run build, puis suppression de .next et contrôle que npm run dev compile les pages et routes touchées.
Si une information te manque (route d'API non documentée, choix produit ambigu), choisis l'option la plus sûre et la plus simple, note-la dans DECISIONS.md et continue. Ne t'arrête que pour une action irréversible ou un secret à fournir.
Jamais de lecture ni d'affichage de .env.local, de clé ou de valeur de variable.
Phase 0 – Audit et sauvegarde
git status, git log --oneline -15, structure du projet, routes API, migrations, scripts npm. Si des changements non commités existent (travail laissé par Codex), commite-les en « WIP: reprise ».
Dresse dans DECISIONS.md l'état réel de chaque fonctionnalité ci-dessous (fait / partiel / absent) et ce que tu vas faire.
Phase 1 – Robustesse face au quota Groq
Génération de questions séquentielle (jamais en parallèle) ; la préparation d'examen reprend à la question suivante sans doublon.
Sur 429 : lire retry-after / x-ratelimit-*, réessai automatique unique si l'attente ≤ 20 s, sinon message avec le délai réel ou « limite journalière atteinte ».
Moins de jetons : 3 à 4 passages maximum tronqués, max_tokens adapté à chaque appel, raisonnement du modèle désactivé pour les appels JSON si l'API le permet (vérifie le paramètre dans la doc Groq).
GROQ_FALLBACK_MODEL optionnel : uniquement pour générer des questions, jamais pour noter.
Extraction JSON robuste (retrait de <think>, de balises ```, premier objet équilibré) + un seul nouvel essai avec l'erreur Zod.
Log serveur sur 429 : modèle, type de limite, délai (sans clé).
Phase 2 – Finaliser concepts, modes et notation
Concepts : création manuelle et depuis les propositions fonctionnelles (concept + liens documents en une opération cohérente), messages d'erreur précis, choix du chapitre et des documents avant validation, cases à cocher alignées.
Cinq modes (règles centralisées dans lib/tutor/modes.ts) : comprendre (explication sourcée, pas de note), réviser (une question à la fois, notée), quiz (QCM et ouvertes), examen, ciblé (concepts les plus faibles ; état vide explicite sans mesure).
Notation : QCM déterministe côté serveur, options étiquetées A–D, reconnaissance de « B », « la B », « c'est la B », texte de l'option ; réponse ambiguë → demande de précision sans note. Question ouverte : grille enregistrée (chiffrée) avant la réponse, points par critère avec justification et preuve, total recalculé et borné par le serveur.
Examen : toutes les questions préparées avant le chrono ; started_at/deadline en base ; chrono qui survit au rechargement ; réponse après la deadline refusée par le serveur ; pas de champ libre pendant l'examen ; navigation Précédent/Suivant ; « Rendre l'examen » ; score sur TOUTES les questions prévues (sans réponse = 0) ; une ligne assessments par question ; accords singulier/pluriel.
Une seule section de sources par réponse, tailles de texte homogènes.
Phase 3 – Mémoire pédagogique (pedagogical_memories)
Une mémoire est créée ou mise à jour pour un concept seulement après au moins 2 évaluations de ce concept.
Contenu factuel tiré des évaluations réelles : erreurs récurrentes observées (avec référence aux évaluations sources), points acquis, dernière mise à jour. Jamais de niveau ni de trait inventé.
Génération par Groq à partir des évaluations (JSON validé par Zod) ou règles déterministes si suffisant ; recalcul au plus une fois par nouvelle évaluation.
Utilisation : contexte compact ajouté aux séances (surtout réviser et ciblé) ; page « Ma mémoire » par matière en lecture, avec possibilité de supprimer une mémoire.
Phase 4 – Répétition espacée (review_schedule)
Calcul en base (trigger ou fonction SECURITY DEFINER avec search_path fixé, sur le modèle de concept_progress), le client ne fait que lire.
Règles du lab : score < 60 % → révision le lendemain ; sinon intervalle croissant (par exemple 1, 3, 7, 14, 30 jours selon le nombre de réussites consécutives) ; erreurs récurrentes (au moins 2 échecs sur les 3 dernières évaluations du concept) → intervalle plafonné (3 jours maximum). Paramètres dans une seule fonction documentée.
Tableau de bord : « À réviser aujourd'hui » (concepts dus, en retard), bouton qui lance une séance ciblée sur ces concepts ; vue planning des 7 prochains jours.
Tests SQL ou unitaires du calcul des intervalles.
Phase 5 – Tableau de bord et durabilité
Statistiques réelles : matières, documents prêts, séances, évaluations, maîtrise moyenne par matière, concepts à réviser. États vides sans données fictives.
Après déconnexion/reconnexion : historique des séances, progression, mémoire et planning intacts.
Responsive PC et smartphone sur toutes les pages, états chargement/erreur/vide partout.
Phase 6 – Sécurité et qualité (diapo « garde-fous » du lab)
Vérifier : RLS sur les 14 tables (+ colonnes ajoutées), URL signées courtes (60 s) pour les PDF, chemins Storage <user_id>/…, aucun secret côté navigateur (recherche dans le bundle client), Zod + limitation de requêtes sur toutes les routes, timeouts partout.
Lancer les advisors Supabase (sécurité, performance) et corriger ce qui est corrigeable.
Bandeau si window.isSecureContext est faux (micro et import indisponibles).
Supprimer tout code mort, logs de diagnostic restants, fichiers .mjs isolés, caractères mal encodés (« Ã », « ðŸ », « â€ »).
.env.example complet et commenté (nom, rôle, format, serveur ou navigateur).
Phase 7 – Documentation et livraison
README.md : présentation, architecture (schéma texte du flux Navigateur → Next.js → Supabase → AnythingLLM → Groq/Gemini), installation locale, variables, déploiement Vercel/Railway/Supabase, limites et coûts (quotas Groq, crédits Railway, Supabase Free, Vercel, Gemini), fonctionnalités reportées (OCR, voix immersive, tests E2E en CI).
RECETTE.md : la liste des tests manuels que JE dois faire, dans l'ordre du protocole du lab (Document, Dialogue vocal, Évaluation, Durabilité ; bureau, mobile, erreur API, données absentes), avec le résultat attendu pour chacun.
A_FAIRE_MANUELLEMENT.md : ce que je dois faire hors du code (variables à ajouter dans Vercel, réglages Supabase, etc.).
Vérification finale complète (tsc, lint, test, build, dev) puis résumé final : ce qui est livré, les décisions prises, les points à vérifier, et les commandes Git pour pousser la branche et ouvrir la fusion vers main.