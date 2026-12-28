
## Menu : étoile sur les options récentes (règle ALBARKA, confirmée le 14/11/2026 : « Il faut que cette règle soit respectée »)
- Toute NOUVELLE option visible de la barre latérale affiche une étoile 🌟 pendant 7 jours (le propriétaire a annulé le point jaune de 3 jours).
- Mise en œuvre : chaque lien de `frontend/src/components/PortalLayout.jsx` porte `depuis: "AAAA-MM-JJ"` (date de mise en ligne) ; `JOURS_NOUVEAU = 7`.
  À renseigner pour CHAQUE nouvelle option, à CHAQUE lot (y compris les sous-menus) : sans `depuis`, aucune étoile ne s'affiche. L'étoile disparaît toute seule.

## Demandes à SAWALI (lots 91-92, 13-14/11/2026)
- Les corrections et nouvelles fonctionnalités demandées à SAWALI sont gérées dans l'option « Demandes à SAWALI » de la BARRE LATÉRALE (plus dans les Paramètres),
  accessible au DG, à la Direction et au Secrétariat (mêmes droits) : liste horodatée, ajout, modification et suppression tant que SAWALI n'a pas validé
  (réalisée ou refusée), remontée signée vers SAWALI (`POST /api/webhook/plateforme-demandes`), numéro (DEM-…), statut, commentaire et date de réalisation
  ou prévue retournés par SAWALI ; recherche en haut, demandes refusées comprises.

## Compte rendu par e-mail : TOUJOURS, même pour un ajout ou une correction insignifiante (règle du 14/11/2026)
- Après CHAQUE livraison, sans exception de taille (petite correction, changement de libellé, simple règle ajoutée au CLAUDE.md), envoyer l'e-mail HTML de
  compte rendu à jfrancois.ouoba@gmail.com (`mcp__Gmail__send_message`, champ `htmlBody`) : date et heure, identification (dépôt, branche, commit, lot),
  périmètre, comment vérifier, à activer, points d'attention, reste à faire. Ne jamais attendre que le propriétaire le demande.
- Cette règle précise la règle « Livraison et déploiement » ; elle vaut aussi pour les recettes et vérifications faites sans changement de code.

## auRor = mobile-payments (précisé par le propriétaire, 14/11/2026)
- **auRor et mobile-payments désignent la MÊME plateforme** : dépôt `ShuyahBF/Claude`, dossiers `mobile-payments-web` et `mobile-payments-app` (chercher dans ce dépôt quand une demande cite auRor).
- Ses séquences USSD des opérateurs (Orange, Moov Africa, Telecel Faso) sont la SOURCE DE RÉFÉRENCE : toute copie dans une autre plateforme (ex. SAWALI, paiement au comptoir des officines) doit être corrigée en même temps.

## Pictogrammes sur toutes les actions et enregistrement jamais « deviné » (règle 15, 14/11/2026 : « C'est une règle importante »)
- **Toute action possible** dans un bloc, une page ou une fenêtre (enregistrer, modifier, supprimer, annuler, fermer, ouvrir, actualiser, ajouter, choisir, utiliser, exporter…)
  porte un **PICTOGRAMME** accompagné d'une légende courte. Jamais de bouton sans pictogramme, ni d'action cachée dans un simple texte souligné. Dans une ligne de tableau
  répétée, le pictogramme seul est admis s'il a une info-bulle et un libellé d'accessibilité.
- **Ne JAMAIS laisser l'utilisateur deviner** qu'en changeant de champ (sortie du champ, bascule, liste) les données sont enregistrées. Deux seules façons admises :
  1. **bouton « Enregistrer » avec pictogramme** (✓ / disquette), actif seulement quand la valeur a changé, avec la mention « modifié, non enregistré » ; ou
  2. si l'enregistrement est AUTOMATIQUE par choix, une indication visible à côté du champ (pictogramme + « enregistré automatiquement ») et une confirmation après
     chaque enregistrement (toast, coche) — jamais un enregistrement silencieux.
- Mise en œuvre : web = `lucide-react` ; Android Compose = `Icons` + libellé ; WinForms = image sur le bouton. Valable pour toute plateforme, existante ou à venir.

## Écrans colorés, conviviaux et guidés (règle 16, 14/11/2026 : « ce qui retient l'attention de l'utilisateur, ce sont des écrans riches et pas monotones »)
- **Couleurs sobres et différentes** pour mettre en valeur ce qui est important : champs clés, montants, états, échéances, références, boutons d'action. **Jamais un tableau tout en noir** :
  par exemple identifiant / référence en bleu, montants en vert (reçu) ou rouge (dû), échéances et retards en orange / rouge, action principale en bouton de couleur pleine avec son pictogramme.
- Couleurs **modestes**, juste pour attirer l'œil sur l'essentiel (pas d'arc-en-ciel) ; contraste lisible (≥ 4,5:1) et **jamais la couleur seule** : toujours aussi un pictogramme ou un texte.
- Des interfaces **plus conviviales, intuitives et marquantes, sans ajouter de complexité** : les actions importantes (imprimer, enregistrer, payer…) sont **visibles dans le tableau** (colonne d'action
  avec pictogramme coloré), jamais cachées dans un détail ou un menu replié ; l'utilisateur n'a ni à chercher ni à deviner.
- Pensée **support** : chaque action importante doit pouvoir être décrite par sa couleur et son pictogramme (« dans la colonne du bouton bleu en forme d'imprimante, cliquez dessus »).
- Cette règle complète les règles « Tableaux » (survol bleu clair, sélection orange) et « Pictogrammes » (règle 15).

## Boutons « Actualiser » et toasts (règle 17, 14/11/2026 : « C'est une règle. Ne suppose pas »)
- Après TOUTE correction ou nouveauté qui change des RÉSULTATS présentés (graphique, totaux, liste, statut, calcul), l'écran concerné a un bouton « Actualiser » (avec pictogramme,
  règle 15) que l'utilisateur peut actionner : on ne suppose jamais qu'il verra la correction apparaître tout seul.
- TOUTE actualisation affiche un TOAST « … en cours » dès l'appui, puis un toast de résultat (ce qui a été relu, nombre d'éléments, erreurs éventuelles). Jamais d'actualisation silencieuse.
- On ne suppose pas non plus ce que montre l'écran de l'utilisateur : si un résultat ne change pas après une correction, demander la capture et la version affichée, et vérifier avec les valeurs réelles.
- Mise en œuvre : Concentration = `Avis.enCours` / `Avis.resultat` ; web = `toast` de l'application ; WinForms = infobulle ou message d'état.

## Menus et sous-menus : majuscule à chaque mot (règle 18, 14/11/2026 : « chaque 1ère lettre des mots est en majuscule sauf si le contraire est précisé. Valable pour toutes les plateformes »)
- Dans TOUS les menus et sous-menus (barre latérale, groupes dépliables, onglets de navigation, menus d'application), **chaque mot du libellé commence par une majuscule** :
  « Gestion Des Contacts », « Demandes À SAWALI », « Contacts Clients ». Seule exception : quand le propriétaire précise le contraire pour un libellé.
- Seule la première lettre de chaque mot est forcée en majuscule : les sigles et noms déjà en majuscules (SAWALI, DG, OHADA, PI-SPI) ne sont jamais abaissés ; un mot qui suit une apostrophe garde sa casse (« L'ordre »).
- Mise en œuvre : UNE fonction par plateforme, appliquée au dessin des libellés (web : `titreMenu` ; WinForms / Android : équivalent), avec une option « casse libre » pour une exception. On n'écrit pas les majuscules à la main libellé par libellé.
- Valable pour toutes les plateformes, existantes ou à venir.

## Tableaux : toutes les colonnes triables (règle 19, 15/11/2026 : « pour tout tableau présentant des données, rends toutes les colonnes triables si les types de champs le permettent »)
- Sur TOUT tableau qui présente des données (écran, application, état), **chaque colonne est triable** d'un clic sur son en-tête dès que le type de champ le permet (texte, nombre, montant, date) :
  1er clic = croissant (▲), 2e clic = décroissant (▼), 3e clic = ordre d'origine. L'en-tête de la colonne triée est mis en évidence (orange) avec son pictogramme ▲ / ▼ ; les autres colonnes portent un pictogramme ⇅ discret.
- Les valeurs VIDES restent toujours en dernier, quel que soit le sens. Les textes se comparent sans accents ni majuscules, les nombres et montants numériquement, les dates chronologiquement (jamais comme du texte).
- Tableau PAGINÉ ou chargé par morceaux : le tri se fait côté SERVEUR, sur toutes les lignes filtrées, AVANT la pagination (trier seulement les lignes affichées donnerait un faux classement). Petit tableau entièrement chargé : tri dans le navigateur.
- Seules les colonnes d'ACTIONS (boutons) et les colonnes sans valeur comparable (case à cocher de sélection, pictogramme seul) ne sont pas triables.
- Mise en œuvre : SAWALI = `frontend/src/lib/tri.js` (`useTri`, `trierLignes`) et `frontend/src/components/ThTri.jsx` (en-tête triable), tri serveur de Transactions SMS dans `backend/routes/transactions_sms.py` (`trier`) ; e-Kol = `triTableaux.js` ; WinForms = `DataGridView` avec `SortMode = Automatic` ; Android Compose = en-tête cliquable. Même règle sur toute plateforme, existante ou à venir.
- Cette règle complète la règle 3 « Tableaux » (survol, sélection, nombres à droite).


## Pictogramme œil sur toute saisie secrète (règle 22, 16/11/2026 : « pour toute saisie d'un mot de passe, pin ou passphrase mettre un pictogramme œil pour afficher ou masquer. Applique cela à tous nos projets, web comme Android »)
- **Toute saisie d'un mot de passe, d'un code PIN, d'une phrase secrète, d'un jeton ou d'une clé secrète** (connexion, création, confirmation, changement, ouverture d'un coffre, fenêtre de sécurité d'un paiement, paramètres…) porte un **pictogramme œil** : œil ouvert = saisie masquée (un clic l'affiche), œil barré / singe = saisie visible (un clic la masque). **Masquée par défaut** à chaque ouverture.
- Le pictogramme est **dans le champ** (à droite), avec une description d'accessibilité (« Afficher la saisie » / « Masquer la saisie ») et une zone tactile d'au moins 44 px.
- **Un seul composant par plateforme**, utilisé partout (jamais un `<input type="password">` nu) : web = `ChampMotDePasse` / `MotDePasse` / `PasswordInput` (ou le champ de base de l'interface qui l'intègre quand `type="password"`) ; Android Compose = champ avec `trailingIcon` (`Visibility` / `VisibilityOff`) ; Android à vues = `FrameLayout` + œil ; WinForms = case ou bouton œil qui bascule `UseSystemPasswordChar`.
- Un nouvel écran, un nouveau projet : le champ secret reçoit l'œil dès la première version. Exception : la saisie d'un code à usage unique (code reçu par e-mail ou SMS, code de l'application d'authentification), qui n'est pas un secret durable.

## Information du DG à sa connexion et Gantt des demandes (lot 117, 17/11/2026)
- À son arrivée dans le portail, le DG SEUL voit la fenêtre « Du nouveau chez SAWALI » (`frontend/src/components/InfosConnexionDG.jsx`, serveur `backend/albarka_infos_connexion.py`) : les NOUVEAUX PAIEMENTS reçus lus par SAWALI dans les SMS et les RÉPONSES de SAWALI à ses demandes, depuis sa dernière lecture. Fermeture uniquement par « J'ai compris » ou « Voir les demandes » (comme le rappel des services web) ; l'acquittement ne marque comme lu que ce qui était affiché.
- Règle 7 : la lecture des paiements chez SAWALI se fait EN ARRIÈRE-PLAN (relevé gardé 2 minutes), jamais dans la requête de la page ; SAWALI injoignable ne bloque jamais le portail.
- « Demandes à SAWALI » : DERNIÈRE colonne = diagramme de Gantt « Disponibilité estimée » (`GanttDemande.jsx`, logique pure `lib/ganttDemandes.js`) : barre de la date de la demande à la date prévue (bleue), réalisée (verte), date dépassée (rouge), sans date (hachurée), refusée (grise), sur un axe commun avec la ligne « aujourd'hui ».

- Lot 123 (14/12/2026, propriétaire : « Ce paiement n'a pas été transmis à ALBARKA ») : un paiement est « nouveau » tant que le DG ne l'a PAS VU (identifiants gardés dans `user_view_marks.paiements_vus` à son « J'ai compris », 500 au plus) et qu'il a moins de 30 jours ; la date du SMS ne sert plus de repère (un SMS peut arriver chez SAWALI, ou être associé à ALBARKA, après sa date : paiement de 145 000 F du 09/12/2026 jamais annoncé). L'écran envoie les identifiants AFFICHÉS (`paiements`), contrôlés contre le relevé de SAWALI. Test : `tests/test_lot123_paiements_non_vus.py`.

## Tableaux de plus de 30 lignes : barre de défilement (règle 24, 18/11/2026 : « C'est une règle à considérer partout sur toutes les plateformes »)
- Tout tableau qui présente PLUS DE 30 LIGNES défile dans son cadre (hauteur = 30 lignes + l'en-tête) au lieu d'allonger la page ; l'en-tête reste visible en haut pendant le défilement ;
  à l'impression, toutes les lignes sortent. Exception possible : `<table data-sans-defilement>`.
- Mise en œuvre ici : module global `frontend/src/lib/defilementTableaux.js` installé au démarrage du site (règles CSS dans `index.css`) : rien à ajouter tableau par tableau.

## Graphe de connaissances Graphify : le consulter AVANT de répondre (règle du propriétaire, 28/11/2026 : « ajoute la règle aux CLAUDE.md »)
- Avant de répondre à une question sur un projet ou de modifier son code : lire d'abord `graphify-out/GRAPH_REPORT.md` du dépôt s'il existe
  (modules principaux, liens entre fichiers, communautés), puis, si `graphify-out/graph.json` est présent, interroger le graphe
  (`graphify query "<question>"`, `graphify path "A" "B"`, `graphify explain "X"`). Ensuite seulement, chercher dans les fichiers.
- Dépôt sans dossier `graphify-out/` : les graphes PUBLICS sont dans `ShuyahBF/Claude`, dossier `extensions et performances/graphify/graphes/<dépôt>/` ;
  les graphes PRIVÉS (ZandGo, Aizenta, Loois, Déplacés internes, DentalCare, e-Kol) sont dans Google Drive, dossier « Graphes ShuyahBF (privés) »
  (`<dépôt>-GRAPH_REPORT.md` et `<dépôt>-graph.json.gz`).
- Un graphe peut être en retard sur le code : en cas de doute, vérifier dans le code et le dire ; après un gros changement, proposer `graphify update`.
- Jamais de secret dans un graphe ou un rapport ; un graphe de dépôt privé n'est jamais publié dans un dépôt public.

## Ergonomie et convivialité (recommandations du propriétaire, 01/12/2026 : « étends les règles d'ergonomie aux autres dépôts en respectant la charte graphique »)
- **Saisie assistée, jamais bloquée** : tout champ dont les valeurs courantes sont connues (fabricant, modèle, catégorie, ville, motif…) propose des suggestions dans la liste du champ, mais accepte une saisie libre ;
  un choix connu pré-remplit les champs liés SANS écraser ce que l'utilisateur a déjà saisi. Ce que les utilisateurs saisissent peut enrichir le référentiel (noms seulement, jamais de donnée personnelle ni d'un autre client).
- **Listes** : liste finie = liste déroulante (règle 10) ; plus d'une dizaine d'options = liste déroulante (choisir puis configurer l'élément), jamais toutes les options empilées sur la page.
- **Import de données externes** : action explicite d'un administrateur en trois temps — chercher, cocher, importer ; jamais d'import en bloc aveugle ; toast « … en cours » puis résultat (règle 17).
- **Nouvelle version** : un bandeau prévient l'utilisateur dès qu'une version plus récente est déployée (la page compare la version chargée à la version déployée — route de version ou fichier `version.json` du build — toutes les 5 minutes et au retour sur l'onglet),
  avec « Actualiser maintenant » / « Plus tard » ; personne ne reste sur une page périmée sans le savoir.
- **Une fenêtre, un geste** : « Nouveau … » dans l'en-tête de page, crayon dans la ligne, UNE fenêtre pour créer ET modifier, onglets pour les fiches riches ; pictogrammes expressifs plutôt que gros boutons ; modales dimensionnées (règle 11).
- **Fenêtres de création et de modification** (règle 16) : bandeau d'en-tête avec pastille de pictogramme colorée et titre, sections à liseré de couleur, libellés AU-DESSUS des champs, pictogramme dans chaque champ, astérisque sur les champs obligatoires,
  aide sous le champ, focus coloré, pied avec « Modifié, non enregistré » (règle 15). Pas de formulaire nu ni de champs sans mise en valeur ; les écrans existants suivent lot par lot, tout écran créé ou retouché applique la règle.
- **Outils et scripts livrés** : compte rendu concis (ce que fait l'outil, pas le détail de l'implémentation) pour garder une vue d'ensemble.
- **Charte graphique de CE dépôt** (ne jamais reprendre celle d'une autre plateforme, par exemple GeMAO : graphite / blanc / orange) : variables CSS du thème (`frontend/src/index.css` : `--primary`, `--secondary`, `--accent`, `--background`, `--foreground`, `--border`, `--radius`) exposées par `frontend/tailwind.config.js` (`bg-primary`, `text-foreground`, `rounded-lg`…) ; composants du dossier `components/ui` à réutiliser ; mode sombre par la classe `dark`. Aucune couleur écrite à la main. ALBARKA n'a pas de ligne de totaux sous ses tableaux (règle 25) : cette règle ne change rien à ce point.

## Niveau de réalisation et liste de vérification dans « Demandes à SAWALI » (lots 121-122, propriétaire 14/12/2026)
- En haut de la page « Demandes à SAWALI » (DG, Direction, Secrétariat, super-admin : mêmes droits que la page), bloc « Niveau de réalisation de la plateforme » :
  graphique par domaine (`frontend/src/components/NiveauRealisation.jsx`, logique pure `lib/niveauRealisation.js`), « Actualiser », page HTML du graphique et
  LISTE DE VÉRIFICATION à ouvrir ou télécharger. Serveur : `backend/albarka_niveau_realisation.py` (`/api/demandes-sawali/niveau-realisation`, `…/page`, `/liste-verification/page`), jamais public.
- RÉFÉRENTIEL : `backend/ressources/niveau_realisation.json` (179 points numérotés 1.1.1 avec leur niveau estimé : en_ligne, bloque, en_partie, absent) ; gabarit de la page
  `niveau_realisation.html` (chiffres injectés à l'ouverture) ; `liste_verification.html`. Après une correction livrée, changer le niveau du point dans le référentiel.
- MISE À JOUR par le cabinet (lot 122) : le formulaire de vérification transmis par SAWALI se reconnaît à ses champs `s<i>_<j>_ko` (cases : ce qui ne marche pas) et `…_com` ;
  un point coché compté « en ligne » devient « signalé » (violet) ; dernière réponse de CHAQUE répondant, réunies ; le pourcentage = en ligne et non signalé.
  Les numéros du référentiel et ceux des options du formulaire doivent rester identiques. Tests : `tests/test_lot121_niveau_realisation.py`.

## Onglets : onglet actif mis en valeur (règle du propriétaire, 15/12/2026 : « Pour les onglets j'avais fait une règle sur Loois hier. Il faut la généraliser »)
- Sur TOUTES les plateformes et applications (web, WinForms, Android), dans tout jeu d'onglets : l'onglet ACTIF, et lui seul, a une police BLANCHE EN GRAS sur fond BLEU MARINE (`#0A1E3D`),
  avec un petit trait de couleur sous son texte (seulement sous le texte de l'onglet actif, pas sur toute la largeur de la barre). Les autres onglets restent sobres (texte foncé, fond clair ou transparent).
- Mise en œuvre globale, une seule fois par plateforme : web = feuille de style générale (onglet actif = `aria-selected="true"` ou `data-state="active"` sur `role="tab"`) ;
  WinForms = dessin de l'onglet par le programme (modèle : Loois `FormControleVentes.StyliserOnglets`, 14/12/2026). Modèle web : ALBARKA `frontend/src/index.css` (lot 134).
- Tout écran créé ou retouché applique la règle ; les écrans existants suivent lot par lot.

## Voir en tant que, clients affectés, visas du DG, résumé du client (lot 139, 28/12/2026)
- Règles centralisées dans `backend/albarka_suivi.py` (la base `db` est enveloppée : toute nouvelle collection ou route les subit sans rien ajouter) ; routes dans `albarka_suivi_routes.py`.
- Collaborateur « suivi » (`users.suivi_restreint` + `clients_suivis`) : ne voit que ses clients ; ce qu'il CRÉE (collections `LIVRABLES`) reste caché au client jusqu'au visa ; ses modifications sont listées au visa (un refus masque l'élément) ; ni suppression ni envoi au client avant visa. Direction, DG, administrateur et superviseur ne sont jamais limités.
- « Voir en tant que » : DG et super-admin, 30 minutes, lecture seule au départ, journal `sessions_voir`.
- Toute nouvelle collection remise au client est ajoutée à `LIVRABLES`. Test : `tests/test_lot139_suivi.py`.
