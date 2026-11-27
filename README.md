# Carnet MNY pour iPhone (appli web)

Vos fichiers Microsoft Money 2005 (.mny) sur iPhone et iPad, dans Safari, avec les mêmes écrans que la version Android :
Accueil, Comptes (Livre de comptes), Échéances, États, Catégories, Tiers, Sauvegardes.

## Mise en ligne (une seule fois, environ 5 min)

1. Sur github.com, créez un **nouveau dépôt public** nommé `carnet-mny` (« Add a README » coché).
   Le dépôt ne contient que l'appli : vos fichiers .mny ne quittent jamais l'iPhone.
2. Dans le dépôt : **Add file › Upload files**, puis glissez **le contenu** du dossier décompressé
   (index.html, styles.css, sw.js, manifest.webmanifest, .nojekyll et les dossiers app, engine, icons). **Commit changes**.
3. **Settings › Pages** : Source « Deploy from a branch », Branch `main`, dossier `/ (root)`, **Save**.
4. Après 1 à 2 minutes, l'adresse s'affiche : `https://archicasa-ali.github.io/carnet-mny/`

## Installation sur l'iPhone

1. Ouvrez l'adresse dans **Safari**.
2. Bouton **Partager** › **Sur l'écran d'accueil** › Ajouter.
3. Lancez Carnet MNY depuis l'icône. Elle fonctionne ensuite sans connexion.

## Utilisation avec le PC

Safari ne peut pas réécrire directement un fichier d'iCloud Drive ou OneDrive : l'appli travaille sur sa propre copie, enregistrée sur l'iPhone après chaque modification.

1. Sur le PC, fermez Money ; mettez le .mny dans iCloud Drive ou OneDrive.
2. Sur l'iPhone : **Importer un fichier .mny…**, puis le mot de passe Money.
3. Faites vos saisies : un bouton jaune **Envoyer** apparaît en haut.
4. **Envoyer › Partager… › Enregistrer dans Fichiers** › même dossier › **Remplacer**.
5. Sur le PC, attendez la fin de la synchronisation avant d'ouvrir Money.
6. Si vous modifiez ensuite sur le PC, réimportez le fichier sur l'iPhone avant d'y saisir à nouveau.

Une sauvegarde est faite sur l'iPhone avant la première modification de chaque session (menu ⋮ › Sauvegardes, 15 dernières).

## Mise à jour de l'appli

Déposez les fichiers modifiés dans le dépôt (Add file › Upload files). L'iPhone prend la nouvelle version au lancement suivant (avec connexion).

## Organisation

- `engine/` : lecture et écriture des fichiers .mny (format Jet 4 / MSISAM chiffré), en JavaScript, index compris.
- `app/money.js` : comptes, opérations, tiers, catégories, échéances ; `app/reports.js` : états ; `app/ui.js` : interface.
