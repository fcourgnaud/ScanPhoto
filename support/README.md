# Boîte de scan noire anti-reflets (Bambu Lab H2C)

![Aperçu (paroi avant retirée)](apercu.png)

Une boîte fermée, entièrement en **PLA noir mat**. Le téléphone est posé à plat sur le toit, écran
vers le haut, l'objectif au-dessus d'un orifice. La lumière entre seulement par une bande de
fenêtres de 4 cm au pied des parois, et on glisse les photos par la grande ouverture avant.
La hauteur est unique pour tous les formats, et l'app trouve et recadre la photo.

Encombrement : 264 × 232 × 212 mm (avant : 300 × 244 × 245).

## Pourquoi il n'y a plus de reflets

Une photo brillante se comporte comme un miroir. L'objectif voit, dans la photo, ce qui se trouve
au-dessus d'elle : le toit et le haut des parois. Comme ils sont noirs, le reflet est noir.

Un point de la photo situé à `x` du centre reflète la paroi (à `W` du centre) à la hauteur
`h = (W − x) × H / x`. Les fenêtres sont plus basses que la plus petite de ces hauteurs, donc
aucune photo ne peut les refléter :

| Format | Horizontal | Vertical |
|---|---|---|
| 9×13 | ✅ | ✅ |
| 10×15 | ✅ | ✅ |
| 13×18 | ✅ | ✅ (juste : bien centrer) |
| 15×20 | ✅ (bien centrer) | ❌ ne tient pas dans l'image à cette hauteur |

Pour le 15×20 vertical, il faut monter `H` à 230 dans le `.scad` : la boîte grandit d'autant.

## Pièces (dossier `stl/`)

| Fichier | Qté | Dimensions |
|---|---|---|
| `fond.stl` | 1 | 264 × 232 × 6 : dessus **uni**, c'est le fond que l'app compare |
| `toit.stl` | 1 | 264 × 232 × 6, orifice 46 × 46 mm, grille de trous borgnes pour les butées |
| `paroi_avant.stl` | 1 | ouverture 224 × 40 mm pour glisser les photos |
| `paroi_arriere.stl` | 1 | 2 fenêtres de 40 mm de haut |
| `paroi_cote.stl` | **2** | 2 fenêtres de 40 mm de haut |
| `butee.stl` | 3 ou 4 | calent le téléphone sur le toit |

Toutes les pièces s'impriment **à plat, sans supports**, en PLA noir mat (0,2 mm, 3 parois, 15 %).
Les parois s'emboîtent dans des rainures du fond et du toit, avec **0,2 mm de jeu par côté**.

## Éclairage

- Éteins le plafonnier et place 2 à 4 lampes autour de la boîte, à la hauteur des fenêtres.
  Un ruban LED posé autour du pied de la boîte marche aussi.
- Pour une lumière plus douce, colle du **papier calque** sur les fenêtres, côté extérieur.
- La lumière arrive assez rasante : ça peut faire ressortir le grain du papier. Si c'est gênant,
  la solution des pros est la **polarisation croisée** : un film polarisant sur les fenêtres et un
  filtre polarisant à pince sur l'objectif, tourné pour éteindre le reflet.
- Pour aller plus loin dans le noir, colle du **velours ou de la feutrine noire adhésive** sous le toit.

## Montage

1. Glisser les 4 parois dans les rainures du fond : d'abord les deux côtés, puis l'arrière et l'avant entre eux.
2. Poser le toit : ses rainures coiffent le haut des parois.
3. Poser le téléphone sur le toit, objectif au-dessus de l'orifice. Le téléphone doit **recouvrir
   entièrement** l'orifice, sinon la lumière de la pièce entre par là.
4. Centrer l'image dans l'app, puis piquer 3 butées dans la grille contre le téléphone.
5. Boîte vide, toucher **Réceptacle vide**. Glisser ensuite les photos par l'avant, à peu près au centre.

## Modifier

`boite_scan.scad` est paramétrique (OpenSCAD) : hauteur `H`, intérieur `IX` / `IY`, hauteur des
fenêtres, taille de l'orifice et jeu. Choisir `piece`, F6, exporter en STL.
