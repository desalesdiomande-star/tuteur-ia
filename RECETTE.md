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
| 3.15 | Tableau de bord après des évaluations | « Maîtrise par matière » cohérente avec les notes ; « À réviser aujourd'hui » liste les concepts sous 12/20 (60 % en interne) |
| 3.16 | « Réviser maintenant » | Ouvre une séance Ciblé dont les questions portent sur les concepts dus |
| 3.17 | Réussir (≥ 12/20) un concept dû | Il quitte « aujourd'hui » et réapparaît plus tard dans le planning sur 7 jours |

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

## 6. Cohérence des questions et des notes

| # | Action | Résultat attendu |
|---|--------|------------------|
| 6.1 | Quiz de 5 questions sur une matière dont les documents sont prêts | 5 énoncés tous différents, aucune reformulation proche ; les concepts tournent (jamais deux fois de suite le même s'il en existe d'autres) |
| 6.2 | Noter la lettre correcte de chaque QCM sur deux ou trois quiz | Les bonnes réponses ne sont pas toujours A : plusieurs lettres apparaissent |
| 6.3 | Relancer un quiz sur le même concept le lendemain | Aucune question des 7 derniers jours n'est reposée telle quelle |
| 6.4 | Matière avec très peu de contenu, examen de 10 questions | La préparation s'arrête avec « ne permettent pas de préparer plus de N questions distinctes » et propose de commencer avec les questions prêtes ; aucun doublon |
| 6.5 | Répondre faux à un QCM | « Ta réponse : X — c'est faux : raison », puis « Bonne réponse : Y — explication », puis les sources ; note 0/20 |
| 6.6 | Répondre juste à un QCM | « Ta réponse : Y — c'est juste », note 20/20 |
| 6.7 | Répondre « B ou C », puis « je sais pas » | Demande de précision, aucune note |
| 6.8 | Question ouverte : répondre « je sais pas », puis une réponse hors sujet | 0/20 avec une explication, sans points de politesse |
| 6.9 | Partout (correction, examen, tableau de bord, planning, mémoire) | Notes affichées sur 20, au demi-point, avec virgule (« 12,5/20 ») ; aucun « /100 » ni « % » de note |
| 6.10 | Écouter une correction ou une mémoire à voix haute | La note est lue « 12,5 sur 20 » |
| 6.11 | Examen : répondre à des questions, naviguer, actualiser la page | Seulement « Réponse enregistrée » : aucune note, bonne réponse, explication ni source avant « Rendre l'examen » ou la fin du temps |
| 6.12 | Pendant l'examen, outils du navigateur → Réseau : regarder les réponses de `/assess` et `/questions` | Aucun champ `score`, `result`, `correctOption`, `explanation` ni source |
| 6.13 | Rendre l'examen avec une question sans réponse | Note = points obtenus / points prévus de toutes les questions × 20 (QCM 2 pts, ouverte 5 pts) ; la question sans réponse compte 0 |

## 7. Examen : remise et consultation

| # | Action | Résultat attendu |
|---|--------|------------------|
| 7.1 | Pendant l'examen, sur n'importe quelle question (y compris une question ouverte longue) | « Rendre l'examen » est visible dans l'en-tête de la séance ; il l'est aussi sous la dernière question |
| 7.2 | Pendant l'examen, regarder les pastilles numérotées | Elles permettent d'aller à une question ; aucune couleur juste ou faux, seulement répondue ou non |
| 7.3 | Examen de 2 questions, répondre à 1 seule, cliquer « Rendre l'examen » | Confirmation « 1 question sans réponse comptera 0. Rendre quand même ? », puis correction immédiate : note sur 20 calculée sur les 2 questions, récapitulatif, les deux corrections consultables |
| 7.4 | Double-cliquer sur « Rendre l'examen » | Une seule correction ; dans Supabase, aucune ligne en double dans `assessments` |
| 7.5 | Examen terminé : Précédent, Suivant, pastilles, lignes du récapitulatif | Toutes les questions sont consultables avec leur correction ; options, champ de réponse et dictée sont verrouillés |
| 7.6 | Récapitulatif | N°, type, ta réponse, bonne réponse, note sur 20 par question ; « Sans réponse » pour les questions vides ; pastilles colorées juste / partiel / faux / sans réponse |
| 7.7 | Examen terminé | Le bouton « Rendre l'examen » n'apparaît plus |
| 7.8 | Démarrer un examen court, fermer l'onglet, rouvrir la séance après l'échéance | L'examen est clôturé et corrigé côté serveur à l'ouverture, sans clic |

## 8. Notation en points

| # | Action | Résultat attendu |
|---|--------|------------------|
| 8.1 | Préparer un examen de 4 questions | Chaque question affiche son barème (« 3 points », « 7 points »…) ; la somme des barèmes vaut 20 |
| 8.2 | Rendre l'examen | Chaque question affiche « Points : x/barème » (ex. 4/5, jamais 4/20) ; le récapitulatif montre « Points obtenus », « Barème » et la ligne « Note finale (somme des points obtenus) » |
| 8.3 | Comparer la note finale et le récapitulatif | Note finale = somme exacte des points obtenus (ex. 4 + 3 + 2 + 5 = 14/20), jamais une moyenne |
| 8.4 | Laisser une question sans réponse | 0 point pour cette question, « Sans réponse » au récapitulatif |
| 8.5 | Démarrer avec une partie seulement des questions prêtes | Barème des QCM rééquilibré à 20 points ; si c'est impossible, message expliquant que le barème ne vaut pas 20 et l'examen n'est pas validé |
| 8.6 | Nouvelle séance en mode Examen : saisir 25 questions | Refusé : 20 questions maximum (barème total de 20 points) |
| 8.7 | Quiz : répondre à un QCM puis à une question ouverte | « Points : 2/2 » ou « 0/2 » pour le QCM ; points sur 5 pour la question ouverte |

## 9. Fenêtres modales et confirmation

| # | Action | Résultat attendu |
|---|--------|------------------|
| 9.1 | Pages Matières, matière, Séances, séance | Aucun formulaire affiché en permanence, seulement des boutons « Ajouter… » ou « Modifier… » |
| 9.2 | « Ajouter une matière », remplir, « Enregistrer » | Fenêtre fermée, message « Matière créée. », liste actualisée |
| 9.3 | « Ajouter un chapitre » puis « Nouvelle séance » (titre facultatif) | Même comportement ; la séance créée s'ouvre |
| 9.4 | « Modifier la matière », changer le nom, « Enregistrer les modifications » | Seconde fenêtre « Confirmer les modifications ? » ; rien n'est encore enregistré (recharger un autre onglet : ancien nom) |
| 9.5 | Dans la confirmation, « Annuler » | Retour au formulaire avec la saisie ; aucune donnée modifiée |
| 9.6 | « Confirmer » | Enregistrement, message de succès, fenêtres fermées, nom à jour |
| 9.7 | Même parcours pour « Modifier » un chapitre et « Modifier la séance » (titre) | Identique ; vider le titre d'une séance revient au nom du mode |
| 9.8 | Couper le réseau puis confirmer une modification | Erreur explicite, formulaire toujours ouvert avec la saisie |
| 9.9 | Touche Échap, bouton de fermeture, fond assombri | La fenêtre se ferme par Échap ou par son bouton ; fond assombri derrière |
| 9.10 | Ordinateur ≥ 1280 px | Grilles des pages inchangées (liste + colonne de droite) |
| 9.11 | Téléphone ≤ 430 px | Fenêtre en panneau ancré en bas, champs empilés, boutons pleine largeur, rien ne déborde |

## 10. Refonte des formulaires (modales, récapitulatif, suppressions)

À faire sur ordinateur (≥ 1280 px) puis en largeur mobile 375 px (outils de développement du navigateur, mode appareil).

| # | Action | Résultat attendu |
|---|--------|------------------|
| 10.1 | Ouvrir Matières, une matière, Séances, une séance, Ma mémoire, Paramètres | Aucun formulaire d'ajout ou de modification affiché en permanence, seulement des boutons : « + Nouvelle matière », « + Ajouter un chapitre », « + Ajouter un concept », « Proposer des concepts », « Importer un PDF », « Nouvelle séance », « Modifier » |
| 10.2 | Ouvrir une fenêtre au clavier (Tab puis Entrée) | Le titre est annoncé, le focus va dans la fenêtre ; Tab et Maj+Tab restent dans la fenêtre |
| 10.3 | Fermer par Échap, par la croix, puis par un clic sur le fond assombri | La fenêtre se ferme ; le focus revient sur le bouton qui l'a ouverte |
| 10.4 | Mobile 375 px : ouvrir n'importe quelle fenêtre | Panneau qui monte du bas, poignée en haut, boutons empilés pleine largeur, rien ne déborde |
| 10.5 | « Modifier » une matière sans rien changer | « Enregistrer les modifications » désactivé, message « Modifiez au moins un champ » |
| 10.6 | Changer le nom puis « Enregistrer les modifications » | Récapitulatif : uniquement « Nom », ancienne valeur barrée → nouvelle valeur ; boutons « Revenir » / « Confirmer » ; rien n'est encore enregistré |
| 10.7 | « Revenir » | Retour au formulaire, saisie conservée |
| 10.8 | « Confirmer » | Bouton « Enregistrement… » (un seul envoi), fenêtres fermées, toast « Matière mise à jour. », nom à jour sans rechargement de la page |
| 10.9 | Modifier un champ puis fermer (Échap, croix, Annuler ou clic extérieur) | « Abandonner les modifications ? » : « Continuer la saisie » revient au formulaire, « Abandonner » ferme sans rien enregistrer |
| 10.10 | Même parcours pour un chapitre, un concept (chapitre, documents cochés) et le titre d'une séance | Récapitulatif avec libellés lisibles (nom du chapitre, noms des documents) |
| 10.11 | Ajouter un concept au nom déjà utilisé | Fenêtre toujours ouverte, message « Un concept porte déjà ce nom… » sous le champ Nom, toast d'erreur |
| 10.12 | Ajouter un concept sans chapitre ni document | Message sous le champ Chapitre |
| 10.13 | « Supprimer » un chapitre | Fenêtre : « N concepts et M documents PDF rattachés à ce chapitre seront supprimés. » ; rien n'est supprimé avant « Supprimer définitivement » |
| 10.14 | « Supprimer » la matière | Conséquences chiffrées (chapitres, concepts, documents, séances, évaluations) ; bouton désactivé tant que le nom exact n'est pas retapé ; après suppression, retour à « Mes matières » et toast |
| 10.15 | « Supprimer » un concept, « Archiver » un document, « Supprimer » une mémoire | Toujours une fenêtre qui explique les conséquences ; jamais en un clic |
| 10.16 | « Proposer des concepts » | Fenêtre avec chargement, puis propositions cochées, cases alignées ; chapitre et documents choisis pour chaque proposition cochée ; « Ajouter la sélection (N) » ; toast « N concepts ajoutés. », liste à jour |
| 10.17 | Liste des concepts et cartes de chapitre | « Modifier » et « Supprimer » sont deux boutons distincts, alignés, espacés |
| 10.18 | « Importer un PDF » | Fenêtre d'import ; elle ne se ferme pas pendant l'envoi ; toast à la fin ; liste des documents actualisée |

## 11. Gestion des matières

À faire à 1440 px, 768 px et 375 px (mode appareil du navigateur), puis au clavier seul (Tab, Maj+Tab, Entrée, Échap, flèches).

| # | Action | Résultat attendu |
|---|--------|------------------|
| 11.1 | « Mes matières » sans aucune matière | « Aucune matière pour l'instant » et bouton « Créer ma première matière » ; aucun formulaire affiché |
| 11.2 | « + Nouvelle matière » (en haut à droite, bouton noir), valider le nom vide puis un nom | Modale de création ; message sous le champ Nom si invalide ; succès : toast « Matière créée. », nouvelle carte sans rechargement |
| 11.3 | Lire une carte | Nom, description courte (2 lignes), documents prêts, chapitres, concepts ; « Maîtrise moyenne x/20 » seulement si des concepts ont été évalués, sinon « Pas encore évaluée » ; date de la dernière séance ou « Aucune séance » |
| 11.4 | Cliquer n'importe où sur la carte (hors « ⋯ ») | La matière s'ouvre |
| 11.5 | Grille | 3 colonnes à 1440 px, 2 à 768 px, 1 à 375 px |
| 11.6 | Clavier : Tab jusqu'au « ⋯ », Entrée | Menu ouvert, focus sur « Modifier la matière » ; flèches haut/bas pour naviguer ; Échap ferme et rend le focus au « ⋯ » |
| 11.7 | « Modifier la matière » depuis le menu | Modale préremplie ; bouton désactivé sans changement ; récapitulatif ancien → nouveau ; « Confirmer » : toast, carte à jour ; à la fermeture, le focus revient au « ⋯ » |
| 11.8 | « Supprimer la matière » depuis le menu | Conséquences chiffrées ; bouton désactivé tant que le nom exact n'est pas retapé ; après suppression : toast, carte retirée sans rechargement |
| 11.9 | Page d'une matière | Plus de cartes « Paramètres » / « Gestion » ; menu « ⋯ » à côté du titre (mêmes fenêtres ; après suppression, retour à « Mes matières ») ; actions rapides « Importer un PDF » et « Nouvelle séance » (matière déjà choisie) dans l'en-tête |
| 11.10 | Chapitres | Section en pleine largeur ; numérotation 01, 02, 03… dans l'ordre des chapitres (jamais 00) |
| 11.11 | 375 px | En-tête de matière empilé, actions rapides pleine largeur, menu « ⋯ » utilisable, fenêtres en panneau du bas |
