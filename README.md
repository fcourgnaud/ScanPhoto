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
- `src/retouch.js` : coins, perspective, couleurs.
- `src/store.js` : stockage IndexedDB. `src/zip.js` : export zip.
- Tests : `npm install && npm test`. Serveur local : `npm start` puis http://localhost:8080 (la caméra demande https ou localhost).
