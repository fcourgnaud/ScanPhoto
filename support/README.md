# Support de scan imprimable (hauteur unique, Bambu Lab H2C)

![Aperçu](apercu.png)

Une seule hauteur pour tous les formats, du 9×13 au 15×20 : la photo se pose à peu près au
centre de la base noire, et l'app la trouve et la recadre. Le téléphone est posé **à plat,
écran vers le haut**, sur un plateau percé d'une fenêtre : l'objectif filme à travers, et le bloc
photo se loge dans la fenêtre, donc le téléphone reste à plat.

## Pièces (dossier `stl/`)

| Fichier | Qté | Matière | Dimensions |
|---|---|---|---|
| `base.stl` | 1 | PLA **noir mat** | 300 × 244 × 4 mm (+ tenons) |
| `montant.stl` | 4 | au choix | carré 22 × 22 × 228 mm, imprimé debout (H = 230) |
| `montant_H300.stl` | 4, seulement si besoin | au choix | carré 22 × 22 × 298 mm (H = 300, voir « Photos verticales ») |
| `plateau_tel.stl` | 1 | au choix | 300 × 244 mm, déjà retourné pour l'impression |
| `butee.stl` | 3 ou 4 | au choix | calent le téléphone dans la grille de trous |

Emboîtements carrés (tenons 12 × 12 mm) avec **0,2 mm de jeu par côté** ; ergots des butées Ø5 dans des trous Ø5,4.

Impression : 0,2 mm, 3 parois, 15 % de remplissage, **sans supports**. Toutes les pièces tiennent
sur le plateau de la H2C en buse unique (≤ 300 mm). Le dessus de la base doit rester **uni**
(pas de texte, pas de motif) : c'est le fond que l'app compare d'un scan à l'autre.

## Hauteur choisie : 230 mm (dessus de la photo → dos du téléphone)

Hypothèse : objectif principal standard (24 à 26 mm équivalent) → champ ≈ 1,33 H × 1,0 H en 4:3,
1,33 H × 0,75 H si Safari donne un flux 16:9.

| | Champ à 230 mm | 15×20 | 9×13 |
|---|---|---|---|
| Flux 4:3 | 306 × 230 mm | marge ~5 cm / 4 cm | ~16 % de l'image |
| Flux 16:9 | 306 × 172 mm | marge ~5 cm / 1 cm | ~21 % de l'image |

Environ 13 pixels par mm (≈ 330 dpi) en 12 Mpx, quel que soit le format. 230 mm est au-dessus de
la distance minimale de mise au point des iPhone Pro (~20 cm). La hauteur est un paramètre (`H`)
de `support_scan.scad` si un téléphone demande autre chose.

## Photos verticales et horizontales

La photo peut être posée dans les deux sens : l'app la trouve et la sort dans le sens où elle a été posée.
Le côté court de l'image doit alors contenir le grand côté de la photo.

| Flux caméra | H = 230 (montants normaux) | H = 300 (`montant_H300`) |
|---|---|---|
| 4:3 (ce que l'app demande) | tous les formats, dans les deux sens (15×20 vertical : ~1,3 cm de marge) | tous, dans les deux sens |
| 16:9 (possible sur Safari iPhone) | vertical jusqu'au 10×15 ; 13×18 et 15×20 en horizontal seulement | tous, dans les deux sens |
| Résolution | ~13 px/mm (~330 dpi) | ~10 px/mm (~255 dpi) |

Conseil : commencer avec H = 230. Si l'app indique un flux 16:9 et que tu scannes des grands
formats en vertical, il suffit de réimprimer les 4 montants `montant_H300` : base et plateau ne changent pas.
La base noire couvre largement la zone où l'on pose les photos ; ce qui est visible autour (table, pied
des montants) ne gêne pas, puisque c'est présent à la calibration.

## Montage et réglage

1. Emboîter les 4 montants sur les tenons de la base, puis le plateau sur les montants.
   Une fois le réglage validé, une goutte de colle dans chaque emboîtement rend l'ensemble rigide
   (si le téléphone bouge après la calibration, il faut recalibrer).
2. Ouvrir l'app, lancer la caméra, poser le téléphone écran vers le haut, objectif au-dessus de la
   fenêtre, côté long du téléphone dans le sens de la longueur de la base.
3. Glisser le téléphone jusqu'à ce que l'image soit centrée sur la base, puis piquer 3 butées contre
   ses bords. Une butée retournée décale sa face de 5 mm.
4. Base vide, toucher **Réceptacle vide**.
5. Poser les photos à peu près au centre, dans n'importe quel sens (encoches en V au bord de la base = axes). Éclairer **de côté** :
   l'avant et l'arrière sont ouverts.

## Modifier

`support_scan.scad` est paramétrique (OpenSCAD) : hauteur `H`, jeu d'emboîtement, fenêtre, entraxes.
Choisir `piece`, F6, exporter en STL.
