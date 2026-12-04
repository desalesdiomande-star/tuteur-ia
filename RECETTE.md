# Recette manuelle – Tuteur IA MTN

Tests à faire par le propriétaire, dans l'ordre du protocole du lab :
1. Document.
2. Dialogue vocal.
3. Évaluation.
4. Durabilité.

Chaque test se fait sur **ordinateur** et sur **téléphone**, et vérifie aussi les cas « erreur d'API » et « données absentes ».

Ouvrir l'application sur **http://localhost:3000** en local, ou sur l'URL HTTPS de Vercel. Jamais sur http://192.168.x.x : le micro y est bloqué et un bandeau rouge le signale, ce qui est d'ailleurs un test (0.3).

Cocher chaque ligne ; noter tout écart avec l'heure, la page et le message affiché.

## 0. Préalables

| # | Action | Résultat attendu |
|---|--------|------------------|
| 0.1 | Ouvrir `/` sans être connecté | Redirection vers `/login` |
| 0.2 | Se connecter avec le compte propriétaire | Tableau de bord avec des compteurs réels (matières, documents prêts, séances, évaluations) |
| 0.3 | Sur téléphone, ouvrir l'adresse réseau `http://192.168.x.x:3000` | Bandeau « contexte non sécurisé » en haut des pages |
| 0.4 | Ouvrir `/nimporte-quoi` connecté | Page « Page introuvable » avec un lien vers le tableau de bord |

## 1. Document

| # | Action | Résultat attendu |
|---|--------|------------------|
| 1.1 | Créer une matière, puis un chapitre | La matière et le chapitre apparaissent ; un champ vide déclenche un message sous le champ |
| 1.2 | Importer un PDF texte (moins de 20 Mo) | Le statut passe à « prêt » ; le document est listé |
| 1.3 | Importer un fichier qui n'est pas un PDF, ou un PDF de plus de 20 Mo | Refus avec un message clair ; rien n'est ajouté |
| 1.4 | Importer le même PDF deux fois | Le doublon est signalé, sans seconde indexation |
| 1.5 | Télécharger le PDF depuis la liste | Le fichier s'ouvre (lien signé valable 60 s) |
| 1.6 | « Proposer des concepts » | 5 à 10 propositions tirées des passages ; un message précis si aucun document n'est prêt |
| 1.7 | Valider une proposition sans chapitre ni document | Indication sous la proposition ; aucun envoi |
| 1.8 | Enregistrer un concept en double | Message « concept déjà existant » |
| 1.9 | **Données absentes** : matière sans document → Nouvelle séance | Message « importe d'abord un document PDF » |
| 1.10 | **Erreur d'API** : AnythingLLM arrêté sur Railway → importer un PDF | Le document passe en échec avec un message lisible, et peut être réessayé |

## 2. Dialogue (texte et voix)

| # | Action | Résultat attendu |
|---|--------|------------------|
| 2.1 | Séance **Comprendre**, poser une question sur le cours | Réponse en markdown, suivie d'**une seule** liste « Sources » avec les passages réellement retrouvés |
| 2.2 | Poser une question hors du cours | Le tuteur dit que le cours ne couvre pas le sujet, sans inventer de source |
| 2.3 | Réglages → Voix : activer le consentement à la transcription | Le réglage est enregistré et conservé après actualisation |
| 2.4 | Dicter une question au micro | Le texte transcrit apparaît dans la zone de saisie, modifiable avant envoi |
| 2.5 | Dictée sans consentement | Message demandant d'activer le consentement ; aucun envoi audio |
| 2.6 | Écouter une réponse du tuteur | Voix Gemini ; si elle échoue, voix du système avec un message discret |
| 2.7 | Fermer l'onglet pendant une réponse, puis rouvrir la séance | L'historique est complet ; « Réessayer » relance le dernier message sans doublon |
| 2.8 | Envoyer plus de 10 messages en une minute | Message « Trop de messages… Réessaie dans N secondes » |
| 2.9 | **Téléphone** : saisie et dictée | Pas de zoom automatique sur la zone de texte (police de 16 px) ; boutons utilisables au pouce |

## 3. Évaluation

| # | Action | Résultat attendu |
|---|--------|------------------|
| 3.1 | Séance **Quiz** → « Question suivante » | Une question à la fois, en alternant QCM et question ouverte |
| 3.2 | Répondre à un QCM en cliquant sur une option | Correction immédiate, bonne réponse affichée, score 0 ou 100 |
| 3.3 | Répondre en texte « c'est la B », « b) », ou avec le texte de l'option | Reconnu comme l'option B |
| 3.4 | Réponse ambiguë (« A ou B ») | Demande de préciser, sans note |
| 3.5 | Question ouverte | Note par critère avec justification ; le total correspond à la somme des critères |
| 3.6 | **Réviser** | Questions ouvertes ; zone de dialogue libre disponible |
| 3.7 | **Ciblé** sans aucune évaluation préalable | Carte « pas encore de mesure » qui invite à faire un quiz |
| 3.8 | **Examen** de 3 questions sur 5 minutes | Préparation question par question avec progression, puis « Démarrer » et le chrono |
| 3.9 | Pendant l'examen : Précédent / Suivant, changer une réponse | Les réponses sont gardées (« Réponse enregistrée ») ; aucune correction ni source pendant l'épreuve |
| 3.10 | « Rendre l'examen » en laissant une question vide | Note sur **toutes** les questions prévues (la question vide compte 0) ; correction détaillée et sources affichées après |
| 3.11 | Laisser le temps s'écouler | L'examen est corrigé automatiquement ; une réponse envoyée après l'échéance est refusée |
| 3.12 | **Erreur d'API** : quota Groq atteint pendant la préparation | Si l'attente est courte, compte à rebours puis reprise ; si elle est longue ou journalière, message avec le délai réel, la préparation pouvant reprendre plus tard |
| 3.13 | Évaluer deux fois le même concept, puis ouvrir Matière → « Ma mémoire » | Carte du concept : nombre d'évaluations, moyenne, erreurs observées et acquis, chacun avec la date de l'évaluation source |
| 3.14 | Supprimer cette mémoire | Elle disparaît ; elle revient seulement après une nouvelle évaluation du concept |
| 3.15 | Tableau de bord après des évaluations | « Maîtrise par matière » cohérente avec les notes ; « À réviser aujourd'hui » liste les concepts sous 60 % |
| 3.16 | « Réviser maintenant » | Ouvre une séance Ciblé dont les questions portent sur les concepts dus |
| 3.17 | Réussir (≥ 60 %) un concept dû | Il quitte « aujourd'hui » et réapparaît plus tard dans le planning sur 7 jours |

## 4. Durabilité

| # | Action | Résultat attendu |
|---|--------|------------------|
| 4.1 | Se déconnecter, se reconnecter | Matières, documents, séances, notes, mémoire et planning sont intacts |
| 4.2 | Ouvrir l'application sur un autre appareil | Les mêmes données (rien n'est stocké seulement dans le navigateur) |
| 4.3 | Actualiser au milieu d'un examen | Le chrono reprend à l'heure du serveur ; les réponses saisies sont présentes |
| 4.4 | Terminer une séance | Elle passe en lecture seule ; l'envoi de messages est refusé |
| 4.5 | Après un redéploiement Vercel | Les données sont toujours là ; aucune séance n'est perdue |
| 4.6 | Arrêter puis relancer AnythingLLM | Les séances existantes reprennent (le fil est recréé à partir de l'historique) |
| 4.7 | Vérifier dans Supabase Storage et dans la base | Aucun fichier audio n'est stocké |

## 5. Affichage

| # | Action | Résultat attendu |
|---|--------|------------------|
| 5.1 | Ordinateur ≥ 1280 px | Barre latérale, grilles alignées, tailles de texte homogènes dans les séances |
| 5.2 | Téléphone ≤ 430 px : tableau de bord, matière, séance, examen, mémoire | Rien ne déborde horizontalement ; le planning sur 7 jours passe en liste |
| 5.3 | Pendant un chargement lent | Squelette de chargement, puis contenu |
| 5.4 | Erreur serveur inattendue | Page « Cette page n'a pas pu s'afficher » avec « Réessayer » et une référence |
