// Support de scan photo : plateau photo + 4 montants empilables + plateau téléphone.
// Paramétrique : ouvrir dans OpenSCAD, choisir `piece`, F6, exporter en STL.
// Toutes les cotes en mm. Hypothèses à confirmer marquées [HYPOTHESE].

piece = "assemblage"; // [assemblage, base, cadre_9x13, cadre_10x15, cadre_13x18, montant_100, montant_50, montant_25, montant_10, plateau_tel, butee]

$fn = 64;
jeu = 0.2;              // jeu d'emboîtement par côté (Bambu, PLA)

// --- Formats photo (largeur x longueur) ---
// Le logement de la base accepte le plus grand format (15x20) ;
// les cadres d'adaptation centrent les formats plus petits.
formats = [
  ["9x13",  89, 127],
  ["10x15", 102, 152],   // 4x6" = 101.6 x 152.4
  ["13x18", 127, 178],
  ["15x20", 152, 203],
];
marge_photo = 0.75;     // jeu autour de la photo, par côté

// --- Base ---
logement_x = 203 + 2*marge_photo + 2*jeu + 2;  // ~207 (le long de la photo)
logement_y = 152 + 2*marge_photo + 2*jeu + 2;  // ~156
fond_ep   = 3;          // épaisseur sous la photo
logement_p = 2;         // profondeur du logement = épaisseur des cadres
base_ep   = fond_ep + logement_p;   // 5
montant_d = 18;         // diamètre des montants
montant_x = 115;        // entraxe/2 en X
montant_y = 88;         // entraxe/2 en Y
base_lx = 250;          // plateau Bambu 256 x 256
base_ly = 2*montant_y + montant_d + 6;   // ~200
encoche_r = 12;         // encoches pour attraper photo / cadre

// --- Tenons entre pièces ---
tenon_d = 8;  tenon_h = 8;
douille_d = tenon_d + 2*jeu;  douille_h = tenon_h + 1;

// --- Plateau téléphone ---
plat_ep = 5;            // épaisseur du plateau
bossage_h = 10;         // bossages sous le plateau qui coiffent les montants
bossage_d = 24;
pont_ly = 22;           // traverses aux extrémités (portent les montants)
plateforme_ly = 120;    // plateforme centrale où repose le téléphone
fenetre_x = 50;         // fenêtre de l'objectif (le long du téléphone)
fenetre_y = 90;         // large pour un bloc photo en barre (Pixel)
trou_d = 5.4; pas = 10; // grille de trous pour les butées

// Hauteur dessus-photo -> dessus du plateau téléphone :
//   H = somme des montants + base_ep - fond_ep + bossage_h = somme + 12
function hauteur(somme) = somme + base_ep - fond_ep + bossage_h;
echo(str("H (photo -> dos du téléphone) = somme des montants + ", hauteur(0)));

module arrondi_rect(lx, ly, h, r=6) {
  linear_extrude(h) offset(r) square([lx-2*r, ly-2*r], center=true);
}
module encoche(r, h) { cylinder(r=r, h=h); }

// ---------------- BASE ----------------
module base() {
  difference() {
    union() {
      arrondi_rect(base_lx, base_ly, base_ep, 8);
      // tenons pour les montants
      for (sx=[-1,1], sy=[-1,1]) translate([sx*montant_x, sy*montant_y, base_ep])
        tenon();
    }
    // logement photo / cadres
    translate([0,0,fond_ep]) linear_extrude(logement_p+1)
      square([logement_x, logement_y], center=true);
    // encoches au milieu des grands côtés, pour le doigt
    for (sy=[-1,1]) translate([0, sy*logement_y/2, fond_ep]) encoche(encoche_r, 10);
  }
}
module tenon() {
  cylinder(d=tenon_d, h=tenon_h-1);
  translate([0,0,tenon_h-1]) cylinder(d1=tenon_d, d2=tenon_d-1.5, h=1);
}

// ------------- CADRES D'ADAPTATION -------------
module cadre(w, l) {
  cx = logement_x - 2*jeu - 0.4;  cy = logement_y - 2*jeu - 0.4;
  ox = l + 2*marge_photo;         oy = w + 2*marge_photo;
  difference() {
    linear_extrude(logement_p) square([cx, cy], center=true);
    translate([0,0,-1]) linear_extrude(logement_p+2) square([ox, oy], center=true);
    // encoches pour attraper la photo
    for (sy=[-1,1]) translate([0, sy*oy/2, -1]) encoche(10, logement_p+2);
    // encoches extérieures (alignées avec celles de la base) pour sortir le cadre
    // (seulement si elles ne rejoignent pas les encoches photo, sinon le cadre serait coupé en deux)
    if (cy/2 - (encoche_r-1) > oy/2 + 10 + 4)
      for (sy=[-1,1]) translate([0, sy*cy/2, -1]) encoche(encoche_r-1, logement_p+2);
  }
}

// ---------------- MONTANTS ----------------
// Imprimés debout. Douille en bas, tenon en haut : ils s'empilent.
module montant(h) {
  difference() {
    cylinder(d=montant_d, h=h);
    translate([0,0,-0.01]) cylinder(d=douille_d, h=douille_h);
    translate([0,0,-0.01]) cylinder(d1=douille_d+1, d2=douille_d, h=0.5); // anti patte d'éléphant
  }
  translate([0,0,h]) tenon();
}

// ------------- PLATEAU TÉLÉPHONE -------------
// Modélisé dans le sens d'impression : dessus du plateau sur le plateau de l'imprimante,
// bossages vers le haut. Pas de support nécessaire.
module plateau_tel() {
  difference() {
    union() {
      // traverses aux deux bouts
      for (sx=[-1,1]) translate([sx*montant_x, 0, 0])
        arrondi_rect(pont_ly, 2*montant_y + bossage_d, plat_ep, 6);
      // plateforme centrale
      arrondi_rect(2*montant_x, plateforme_ly, plat_ep, 6);
      // bossages
      for (sx=[-1,1], sy=[-1,1]) translate([sx*montant_x, sy*montant_y, 0])
        cylinder(d=bossage_d, h=bossage_h);
    }
    // douilles
    for (sx=[-1,1], sy=[-1,1]) translate([sx*montant_x, sy*montant_y, bossage_h - douille_h])
      cylinder(d=douille_d, h=douille_h+1);
    // fenêtre objectif, chanfreinée côté photo
    translate([0,0,-1]) linear_extrude(plat_ep+2, scale=[(fenetre_x+6)/fenetre_x, (fenetre_y+6)/fenetre_y])
      square([fenetre_x, fenetre_y], center=true);
    // grille de trous pour les butées
    for (i=[-10:10], j=[-5:5]) {
      x = i*pas; y = j*pas;
      if (abs(x) < montant_x - 22 && abs(y) < plateforme_ly/2 - 6
          && !(abs(x) < fenetre_x/2 + 8 && abs(y) < fenetre_y/2 + 8))
        translate([x, y, -1]) cylinder(d=trou_d, h=plat_ep+2, $fn=24);
    }
    // repères de centre (petites rainures) sur le dessus = face au plateau d'impression
    for (r=[0,90]) rotate(r) translate([0,0,-0.01]) linear_extrude(0.6)
      square([0.8, 200], center=true);
  }
}

// ---------------- BUTÉE ----------------
// Deux ergots au pas de la grille. La face d'appui est décalée de 2,5 mm de l'axe
// des ergots : en la retournant on gagne une position intermédiaire (pas 5 mm).
module butee() {
  bl = 26; bw = 10; bh = 12;
  // face d'appui en y = -2.5, ergots sur l'axe y = 0
  translate([-bl/2, -2.5, 0]) cube([bl, bw, bh]);
  for (x=[-pas/2, pas/2]) translate([x, 0, bh]) cylinder(d=trou_d - 2*jeu - 0.2, h=4, $fn=24);
}

// ---------------- ASSEMBLAGE (aperçu) ----------------
module assemblage(montants=[100,50]) {
  somme = montants[0] + montants[1];
  color("#222") base();
  color("#333") translate([0,0,fond_ep]) cadre(102, 152);
  color("white") translate([0,0,fond_ep+0.01]) linear_extrude(0.3) square([152,102], center=true);
  for (sx=[-1,1], sy=[-1,1]) translate([sx*montant_x, sy*montant_y, base_ep]) {
    color("#888") montant(montants[0]);
    color("#aaa") translate([0,0,montants[0]]) montant(montants[1]);
  }
  ztop = base_ep + somme + bossage_h;
  color("#5a7") translate([0,0,ztop]) mirror([0,0,1]) plateau_tel();
  // téléphone factice 75 x 160 x 8 posé dos sur le plateau, objectif au-dessus de la fenêtre
  color("#123", 0.6) translate([-20, -18, ztop]) cube([160, 75, 8]);
}

if (piece == "assemblage") assemblage();
if (piece == "base") base();
if (piece == "cadre_9x13")  cadre(89, 127);
if (piece == "cadre_10x15") cadre(102, 152);
if (piece == "cadre_13x18") cadre(127, 178);
if (piece == "montant_100") montant(100);
if (piece == "montant_50")  montant(50);
if (piece == "montant_25")  montant(25);
if (piece == "montant_10")  montant(10);
if (piece == "plateau_tel") plateau_tel();
if (piece == "butee") rotate([180,0,0]) translate([0,0,-12]) butee();
