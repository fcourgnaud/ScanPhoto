# Scan photo

Application web pour numériser des photos papier avec un téléphone, sans toucher à rien entre deux photos.

Le téléphone est fixé au-dessus d'un réceptacle. L'app :

1. voit qu'une photo est posée et attend qu'elle soit immobile (1 s par défaut) ;
2. la prend en photo (pleine résolution quand le téléphone le permet) ;
3. la retouche : repère les 4 coins, redresse la perspective, recadre, corrige la balance des blancs et les niveaux ;
4. l'enregistre dans le téléphone (original + retouchée) ;
5. attend qu'on change de photo, et recommence.

Les scans restent dans le navigateur du téléphone. Depuis la galerie : **Tout télécharger (.zip)** (dossiers `retouchees/` et `originales/`) ou **Partager / Photos** pour les envoyer dans la pellicule.

## Utilisation

1. Ouvre la page en **https** dans Safari (iPhone) ou Chrome (Android).
2. Fixe le téléphone à plat au-dessus du réceptacle, objectif vers le bas.
3. **Lancer la caméra**, puis, réceptacle vide, touche **Réceptacle vide** (à refaire si la lumière change ou si le téléphone bouge). L'app garde cette image et la compare à chaque scan : tout ce qui a changé, c'est la photo. C'est ce qui lui permet de recadrer **tous les formats à la même hauteur**, du 9×13 au 15×20.
4. Pose une photo, retire la main : bip, flash, c'est enregistré. Change de photo, etc.
5. Le bouton blanc force une prise ; **Pause** arrête la détection.

Conseils :
- Un fond **sombre et mat** dans le réceptacle aide l'app à trouver les bords des photos.
- Éclaire **de côté** avec une lumière douce : une lampe juste au-dessus crée des reflets sur les photos brillantes.
- Dans **Réglages**, coche « Afficher les mesures » pour ajuster les seuils si l'app prend trop tôt, trop tard ou en double.

## Technique

- HTML/JS sans étape de build. Retouche avec OpenCV.js (`@techstark/opencv-js` 4.12.0, chargé depuis jsDelivr).
- `src/detector.js` : détection (mouvement, présence d'une photo, photo déjà prise) sur une image 64×48 en niveaux de gris.
- `src/corners.js` : détection des 4 coins. Plusieurs candidats (différence avec le réceptacle vide, contours, seuillage), puis une droite ajustée sur chaque bord et des coins au sous-pixel. Les bords déjà visibles dans le réceptacle vide (cadre, bord du fond noir) sont ignorés.
- `bench/` : banc d'essai de scènes réalistes (ombres, reflets, marge blanche, coins arrondis, photo sombre, exposition qui change, téléphone qui a bougé). `node bench/run.mjs 60` donne la précision.
- `src/retouch.js` : perspective, couleurs.
- `src/store.js` : stockage IndexedDB. `src/zip.js` : export zip.
- Tests : `npm install && npm test`. Serveur local : `npm start` puis http://localhost:8080 (la caméra demande https ou localhost).

## Retouche

Dans **Réglages › Réglages de retouche** :

- **Automatique** (par défaut) : l'app analyse chaque photo et dose elle-même chaque correction. Dominante de couleur, contraste, couleurs passées, noir et blanc ou sépia (ton conservé), grain. Elle affiche ce qu'elle a décidé.
- **Manuel** : curseurs pour la balance des blancs, le contraste automatique, la saturation, la netteté et la réduction du grain.
- **Aperçu sur le dernier scan** pour essayer des réglages, **Réappliquer à tous les scans** pour refaire toutes les retouches depuis les originaux (gardés intacts).

Les seuils du mode automatique sont un point de départ, à affiner sur de vrais scans.

## Album prêt à imprimer

Depuis la galerie, **Créer l'album** :

- choisis le format (carré 30×30 ou 21×21, A4 paysage ou portrait, 30×20), le nombre de photos par page, les marges, l'espace entre les photos et la couleur du fond ;
- la mise en page est automatique : les photos restent entières, dans l'ordre du scan, et la disposition (côte à côte, l'une sous l'autre, en grille) s'adapte à leur orientation ;
- l'app indique la résolution d'impression de chaque page (il faut 250 à 300 dpi pour un résultat net) ;
- **Exporter en PDF** : une page par page du livre, 300 dpi, avec 3 mm de fond perdu (TrimBox/BleedBox renseignées) ; **Exporter en JPEG** : un zip avec une image par page.

**Imprimeur** : en haut de l'album, choisis l'imprimeur. Sans choix, c'est la composition par défaut (formats et fond perdu libres, PDF ou JPEG).

| Imprimeur | Fichiers | Fond perdu | Pages | Formats |
|---|---|---|---|---|
| Blurb (PDF to Book) | PDF, pages simples | 3,175 mm, marge de sécurité 6,35 mm | paires, minimum 20 (à vérifier) | tailles officielles Blurb |
| CEWE (PDF) | PDF, pages simples | 3 mm | 26 minimum, par 4 | à vérifier avec le gabarit |
| Saal Digital | JPEG par double page, 01.jpg, 02.jpg… | 3 mm (à vérifier) | paires | à vérifier avec le gabarit |

L'app complète avec des pages blanches pour atteindre le nombre de pages demandé. Les valeurs « à vérifier » viennent des gabarits des imprimeurs, non publiés : compare avant la première commande. Les sources sont dans `src/printers.js`.
