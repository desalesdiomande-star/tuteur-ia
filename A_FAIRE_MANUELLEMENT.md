# À faire manuellement (hors du code)

Ce que le propriétaire doit régler lui-même dans les consoles, aucune valeur secrète ne passant par le dépôt. À faire dans cet ordre, avant ou juste après la fusion dans `main`.

## 1. Supabase (console du projet)

- [ ] **Activer la protection contre les mots de passe divulgués**. Chemin : Authentication → Attack Protection (selon la version de la console, Providers → Email) → « Prevent use of leaked passwords » ; voir https://supabase.com/docs/guides/auth/password-security. Ce réglage ne se fait que depuis la console, et c'est le dernier avertissement de sécurité des advisors.
- [ ] Vérifier que les **inscriptions sont fermées**. Chemin : Authentication → Sign In / Providers → « Allow new users to sign up » désactivé.
- [ ] Vérifier que le bucket Storage **`coursematerials` est privé** (« Public bucket » décoché).
- [ ] Ajouter dans Authentication → URL Configuration l'URL de production Vercel :
  - dans **Site URL** ;
  - dans **Redirect URLs**, ainsi que `http://localhost:3000`.
- [ ] Rien à faire pour les migrations : les 13 migrations du dossier `supabase/migrations` sont **déjà appliquées** sur le projet, dont les deux nouvelles de cette branche :
  - `20261204004650_concept_pedagogical_memories` ;
  - `20261204005532_spaced_review_schedule`.
- [ ] Plan gratuit : si le projet est mis en pause pour inactivité, le relancer depuis la console (Restore project).

## 2. Vercel (Project → Settings)

- [ ] **Environment Variables** : renseigner chaque variable pour *Production* et *Preview* (la liste et le rôle de chacune sont dans `.env.example`) :
  - `NEXT_PUBLIC_SUPABASE_URL` ;
  - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` ;
  - `ANYTHINGLLM_BASE_URL` ;
  - `ANYTHINGLLM_API_KEY` ;
  - `GROQ_API_KEY` ;
  - `GROQ_MODEL` ;
  - **`GROQ_FALLBACK_MODEL`** : nouvelle, optionnelle ; la laisser vide pour désactiver le modèle de secours ;
  - `GEMINI_API_KEY` ;
  - **`ASSESSMENT_ENCRYPTION_KEY`** : obligatoire, au moins 32 caractères. Reprendre **exactement la même valeur** qu'en local si les deux environnements partagent la même base, sinon les questions déjà créées ne pourront plus être déchiffrées.
- [ ] **Functions → Function Region** : Dublin (`dub1`).
- [ ] Vérifier que le plan autorise des fonctions de 180 s : c'est le `maxDuration` maximal déclaré, pour la reprise de fil et la finalisation d'examen.
- [ ] Après avoir ajouté ou modifié des variables : **Redeploy** le dernier déploiement, car les variables ne s'appliquent qu'aux nouveaux déploiements.

## 3. Railway (AnythingLLM)

- [ ] Vérifier que le service a un **volume persistant**, sinon les espaces et les documents indexés sont perdus à chaque redémarrage.
- [ ] Surveiller les **crédits** : si l'instance s'arrête, le dialogue et la génération de questions échouent, mais aucune donnée Supabase n'est perdue.
- [ ] Dans AnythingLLM, garder le fournisseur d'embeddings et de LLM configuré, et garder la clé d'API valide. Si la clé est régénérée, la mettre à jour dans Vercel et en local.

## 4. Groq et Gemini

- [ ] Vérifier dans la console Groq les limites du modèle choisi pour `GROQ_MODEL` (requêtes et jetons par minute et par jour). Si les examens longs atteignent souvent la limite journalière, choisir un modèle de secours pour `GROQ_FALLBACK_MODEL` (il ne sert jamais à noter).
- [ ] Vérifier que la clé Gemini a accès au modèle de synthèse vocale. Sinon, la voix du système prend le relais.

## 5. GitHub

- [ ] Pousser la branche, ouvrir la demande de fusion vers `main`, relire, puis fusionner. Vercel redéploie automatiquement. Les commandes sont dans le résumé final de la mission :
  ```bash
  git push -u origin pedagogie
  gh pr create --base main --head pedagogie --title "Mission finale : mémoire, révision espacée, sécurité, documentation"
  ```
- [ ] Ne jamais ajouter `.env.local` ni `api_keys.txt` au dépôt : `.gitignore` les exclut, mais rester vigilant lors des `git add`.

## 6. Après le déploiement

- [ ] Dérouler [`RECETTE.md`](RECETTE.md) sur ordinateur et sur téléphone, avec l'URL HTTPS de production.
- [ ] Faire une seule vérification réelle de Groq : un quiz de 2 questions (QCM et question ouverte). Les tests automatiques n'appellent jamais Groq.
