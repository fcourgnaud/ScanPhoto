// Support de scan photo, hauteur unique.
// Base noire mate + 4 montants + plateau téléphone.
// Tous les formats (9x13 à 15x20) se posent au même endroit ; l'app trouve la photo et recadre.
// Paramétrique : ouvrir dans OpenSCAD, choisir `piece`, F6, exporter en STL. Cotes en mm.
// Prévu pour Bambu Lab H2C (plateau ~330 x 320) : la plus grande pièce fait 300 mm.

piece = "assemblage"; // [assemblage, base, montant, plateau_tel, butee]

$fn = 64;
jeu = 0.2;              // jeu d'emboîtement par côté (tenons, douilles, ergots)

// ---------- Optique (hypothèse : objectif principal 24-26 mm équivalent) ----------
// Champ couvert ≈ 1,33 H x 1,0 H en 4:3, et 1,33 H x 0,75 H si le flux est en 16:9 (Safari iPhone).
// H = 230 : le 15x20 (203 x 152) tient avec ~1 cm de marge même en 16:9 (champ 306 x 172),
// et on reste au-dessus de la distance minimale de mise au point des iPhone Pro (~20 cm).
// Le 9x13 couvre alors ~16 % de l'image en 4:3 (~21 % en 16:9). Résolution ≈ 13 px/mm (~330 dpi) en 12 Mpx.
H = 230;                // dessus de la photo -> dos du téléphone. 300 : 15x20 vertical même en 16:9 (montant_H300.stl)
champ_x = 1.33 * H;     // ~306 (le long du téléphone)
champ_y = 0.75 * H;     // ~172 (cas 16:9, le plus serré)

// ---------- Base ----------
base_ep = 4;            // la photo est posée directement sur le dessus (fond uni, sans relief dans le champ)
montant_d = 22;         // montants de section carrée 22 x 22
montant_x = 138;        // entraxe/2 (pièces <= 300 mm). Seul le pied des montants entre dans les coins de l'image : fixe, sans gêne.
montant_y = 110;
base_lx = 2*montant_x + montant_d + 2;   // 300
base_ly = 2*montant_y + montant_d + 2;   // 244
zone_x = 203; zone_y = 152;              // zone 15x20, repérée seulement par des encoches au bord de la base

// ---------- Tenons ----------
tenon_d = 12; tenon_h = 12;   // tenons carrés 12 x 12
douille_d = tenon_d + 2*jeu; douille_h = tenon_h + 1;

// ---------- Plateau téléphone ----------
plat_ep = 5;
bossage_h = 14;         // bossages sous le plateau, qui coiffent les montants
bossage_d = 24;
pont_ly = 24;           // traverses aux deux bouts
plateforme_ly = 120;    // plateforme centrale où repose le téléphone
fenetre_x = 50;         // fenêtre de l'objectif (le long du téléphone)
fenetre_y = 90;         // large pour les blocs photo en barre (Pixel)
trou_d = 5.4; pas = 10;  // ergots des butées : 5.0 // grille de trous pour les butées

montant_l = H - bossage_h;   // longueur du fût (hors tenon) : 216
echo(str("Longueur des montants : ", montant_l, " mm + tenon ", tenon_h));

module arrondi_rect(lx, ly, h, r=6) {
  linear_extrude(h) offset(r) square([lx-2*r, ly-2*r], center=true);
}
module tenon() {
  // carré, avec un chanfrein en tête pour guider l'emboîtement
  translate([0,0,(tenon_h-1.5)/2]) cube([tenon_d, tenon_d, tenon_h-1.5], center=true);
  translate([0,0,tenon_h-1.5]) linear_extrude(1.5, scale=(tenon_d-2)/tenon_d) square(tenon_d, center=true);
}

// ---------------- BASE ----------------
module base() {
  difference() {
    union() {
      arrondi_rect(base_lx, base_ly, base_ep, 10);
      for (sx=[-1,1], sy=[-1,1]) translate([sx*montant_x, sy*montant_y, base_ep]) tenon();
    }
    // Repères de centrage : encoches en V au bord de la base, dans l'axe de la photo
    // (hors du champ de la caméra, pour ne pas créer de faux bords).
    for (sx=[-1,1]) translate([sx*base_lx/2, 0, -1]) rotate(45) cube([6,6,base_ep+2], center=true);
    for (sy=[-1,1]) translate([0, sy*base_ly/2, -1]) rotate(45) cube([6,6,base_ep+2], center=true);
  }
}

// ---------------- MONTANT ----------------
// Imprimé debout. Douille en bas (sur la base), tenon en haut (dans le plateau).
module montant() {
  difference() {
    linear_extrude(montant_l) offset(r=1.5) square(montant_d-3, center=true);   // carré, arêtes arrondies
    translate([0,0,-0.01]) linear_extrude(douille_h) square(douille_d, center=true);
    translate([0,0,-0.01]) linear_extrude(0.5, scale=douille_d/(douille_d+1)) square(douille_d+1, center=true); // anti patte d'éléphant
  }
  translate([0,0,montant_l]) tenon();
}

// ------------- PLATEAU TÉLÉPHONE -------------
// Modélisé dans le sens d'impression : face du dessus contre le plateau, bossages vers le haut.
module plateau_tel() {
  difference() {
    union() {
      for (sx=[-1,1]) translate([sx*montant_x, 0, 0])
        arrondi_rect(pont_ly, 2*montant_y + bossage_d, plat_ep, 6);
      arrondi_rect(2*montant_x, plateforme_ly, plat_ep, 6);
      for (sx=[-1,1], sy=[-1,1]) translate([sx*montant_x, sy*montant_y, 0])
        linear_extrude(bossage_h) offset(r=2) square(bossage_d-4, center=true);
      // nervures sous la plateforme (rigidité sur 276 mm)
      for (sy=[-1,1]) translate([0, sy*(plateforme_ly/2 - 4), plat_ep])
        linear_extrude(5) square([2*montant_x - 20, 4], center=true);
    }
    for (sx=[-1,1], sy=[-1,1]) translate([sx*montant_x, sy*montant_y, bossage_h - douille_h])
      linear_extrude(douille_h+1) square(douille_d, center=true);
    // fenêtre objectif, évasée côté photo
    translate([0,0,-1]) linear_extrude(plat_ep+2, scale=[(fenetre_x+6)/fenetre_x, (fenetre_y+6)/fenetre_y])
      square([fenetre_x, fenetre_y], center=true);
    // grille de trous pour les butées
    for (i=[-13:13], j=[-5:5]) {
      x = i*pas; y = j*pas;
      if (abs(x) < montant_x - 24 && abs(y) < plateforme_ly/2 - 10
          && !(abs(x) < fenetre_x/2 + 8 && abs(y) < fenetre_y/2 + 8))
        translate([x, y, -1]) cylinder(d=trou_d, h=plat_ep+2, $fn=24);
    }
    // repères de centre sur le dessus
    for (r=[0,90]) rotate(r) translate([0,0,-0.01]) linear_extrude(0.6) square([0.8, 260], center=true);
  }
}

// ---------------- BUTÉE ----------------
// Deux ergots au pas de la grille. Face d'appui à 2,5 mm de l'axe des ergots :
// retournée, elle se décale de 5 mm.
module butee() {
  bl = 26; bw = 10; bh = 12;
  translate([-bl/2, -2.5, 0]) cube([bl, bw, bh]);
  for (x=[-pas/2, pas/2]) translate([x, 0, bh]) cylinder(d=trou_d - 2*jeu, h=4, $fn=24);
}

// ---------------- ASSEMBLAGE (aperçu) ----------------
module photo(w, l, x=0, y=0, c="white") {
  color(c) translate([x, y, base_ep]) linear_extrude(0.3) square([l, w], center=true);
}
module assemblage() {
  color("#222") base();
  // champ de la caméra au niveau de la photo
  color("#f80", 0.25) translate([0,0,base_ep]) linear_extrude(0.1) square([champ_x, champ_y], center=true);
  photo(102, 152);
  for (sx=[-1,1], sy=[-1,1]) translate([sx*montant_x, sy*montant_y, base_ep]) color("#888") montant();
  ztop = base_ep + H;
  color("#5a7") translate([0,0,ztop]) mirror([0,0,1]) plateau_tel();
  color("#123", 0.6) translate([-20, -18, ztop]) cube([160, 75, 8]);  // téléphone factice
}

if (piece == "assemblage") assemblage();
if (piece == "base") base();
if (piece == "montant") montant();
if (piece == "plateau_tel") plateau_tel();
if (piece == "butee") rotate([180,0,0]) translate([0,0,-12]) butee();
