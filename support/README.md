# Support de scan imprimable (Bambu Lab, plateau 256 × 256)

![Aperçu](apercu.png)

Le téléphone est posé **à plat, écran vers le haut**, sur un plateau percé d'une fenêtre ; l'objectif
regarde la photo à travers la fenêtre. Quatre montants empilables règlent la hauteur. La photo est
posée dans un logement sombre ; des cadres d'adaptation centrent les petits formats.

## Pièces (dossier `stl/`)

| Fichier | Qté | Matière conseillée | Rôle |
|---|---|---|---|
| `base.stl` (250 × 200 mm) | 1 | PLA **noir mat** | Logement 15×20 + tenons des montants |
| `cadre_10x15.stl` | 1 | PLA noir mat | Centre une photo 10×15 (format standard) |
| `cadre_9x13.stl`, `cadre_13x18.stl` | au besoin | PLA noir mat | Autres formats. 15×20 : sans cadre |
| `montant_100.stl`, `montant_50.stl` | 4 de chaque | n'importe | Montants (empiler) |
| `montant_25.stl`, `montant_10.stl` | 4 au besoin | n'importe | Réglage fin de la hauteur |
| `plateau_tel.stl` (254 × 200 mm) | 1 | n'importe | Porte le téléphone |
| `butee.stl` | 3 ou 4 | n'importe | Calent le téléphone dans la grille de trous |

Le fond **noir mat** autour de la photo est important : l'app trouve les bords de la photo par contraste.

Impression : 0,2 mm, 3 parois, 15 % de remplissage, **sans supports**. Toutes les pièces sont déjà
orientées pour l'impression (le plateau téléphone s'imprime face du dessus contre le plateau).
Les pièces de 250 mm ne passent pas sur une A1 mini (180 mm).

## Hauteur

`H` (dessus de la photo → dos du téléphone) = somme des montants d'une pile + 12 mm.
L'objectif est environ 1 à 3 mm plus haut (bloc photo dans la fenêtre).

Calcul pour un objectif principal « 24–26 mm » (champ ≈ 1,33 H × 1,0 H en 4:3),
pour que la photo occupe ~70 % de l'image :

| Format | Pile par montant | H |
|---|---|---|
| 9×13 | 100 + 10 | 122 mm |
| **10×15** | **100 + 50** | **162 mm** |
| 13×18 | 100 + 50 + 25 | 187 mm |
| 15×20 | 100 + 50 + 25 + 10 + 10 | 207 mm |

Si l'image est floue (certains iPhone Pro ne font pas la mise au point en dessous de ~20 cm
avec l'objectif principal), ajouter un montant de 25.

## Montage et réglage

1. Poser le cadre du format voulu dans le logement de la base (encoches pour le retirer).
2. Empiler les montants sur les tenons de la base, coiffer avec le plateau téléphone.
3. Ouvrir l'app, lancer la caméra, poser le téléphone écran vers le haut, l'objectif au-dessus
   de la fenêtre (le bloc photo tombe dans la fenêtre, le téléphone reste à plat).
   Le côté long du téléphone va dans le sens du côté long de la photo.
4. Déplacer le téléphone jusqu'à voir la photo centrée, puis piquer 3 butées dans la grille contre
   ses bords. Une butée retournée décale sa face de 5 mm.
5. Retirer la photo et toucher **Réceptacle vide** (à refaire après un changement de cadre).
6. Éclairer **de côté** (les faces avant et arrière sont ouvertes pour ça).

## Modifier

`support_scan.scad` est paramétrique (OpenSCAD) : jeu d'emboîtement, formats, tailles de fenêtre,
entraxes. Choisir `piece`, F6, exporter en STL.
