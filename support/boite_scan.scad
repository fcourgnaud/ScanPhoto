// Boîte de scan noire, anti-reflets.
// Fond + 4 parois emboîtées dans des rainures + toit avec un orifice pour l'objectif.
// Paramétrique : ouvrir dans OpenSCAD, choisir `piece`, F6, exporter en STL. Cotes en mm.
// Tout s'imprime en PLA NOIR MAT, à plat, sans supports. Pièces <= 266 mm (Bambu Lab H2C).
//
// Pourquoi ces dimensions (photo brillante = miroir) :
//  - L'objectif est à la hauteur H au-dessus de la photo. Un point de la photo à la distance x
//    du centre reflète, vers l'objectif, la paroi située à la distance W à la hauteur
//    h = (W - x) * H / x. Une ouverture plus basse que h n'est jamais vue en reflet.
//  - Avec H = 200 et un intérieur de 248 x 216, une bande de fenêtres de 40 mm au pied des
//    parois n'est reflétée par aucune photo jusqu'au 15x20 horizontal et au 13x18 vertical.
//  - Tout ce qui est au-dessus (parois hautes, toit, téléphone) est noir : c'est ce que la
//    photo reflète, donc on ne voit que du noir.

piece = "assemblage"; // [assemblage, fond, toit, paroi_avant, paroi_arriere, paroi_cote, butee]

$fn = 48;
jeu = 0.2;              // jeu d'emboîtement par côté

// ---------- Optique ----------
H  = 200;               // dessus de la photo -> dos du téléphone (posé sur le toit)
// Hypothèse : objectif principal 24-26 mm équivalent, flux 4:3 -> champ ≈ 266 x 200 à H = 200.

// ---------- Boîte ----------
IX = 248;               // intérieur, sens de la longueur du téléphone (et des photos horizontales)
IY = 216;               // intérieur, sens de la largeur
t  = 3;                 // épaisseur des parois
rd = 3;                 // profondeur des rainures
rw = t + 2*jeu;         // largeur des rainures (3,4)
bord = 5;               // débord du fond et du toit autour des parois
fond_ep = 6;
toit_ep = 6;
Hin = H - toit_ep;      // hauteur intérieure (photo -> dessous du toit) : 194
paroi_h = Hin + 2*rd;   // parois engagées dans les deux rainures : 200

EX = IX + 2*t + 2*bord; // 260
EY = IY + 2*t + 2*bord; // 232

// ---------- Fenêtres de lumière ----------
fen_bas = 2;            // au-dessus du fond (petit rebord qui arrête la photo)
fen_h   = 40;           // hauteur de la bande sans reflet (voir calcul en tête)
pilier  = 12;           // largeur des piliers entre fenêtres

// ---------- Toit ----------
orifice_x = 46;         // orifice de l'objectif : le téléphone doit le recouvrir entièrement
orifice_y = 46;
trou_d = 5.4; pas = 10; // grille de trous pour les butées (ergots Ø5)

echo(str("Encombrement : ", EX, " x ", EY, " x ", fond_ep + paroi_h - 2*rd + toit_ep, " mm"));

module arrondi_rect(lx, ly, h, r=6) {
  linear_extrude(h) offset(r) square([lx-2*r, ly-2*r], center=true);
}

// Tracé des parois vu de dessus (sert aux rainures).
module trace_parois(e) {
  // parois de côté (bouts en X), sur toute la profondeur
  for (sx=[-1,1]) translate([sx*(IX/2 + t/2), 0]) square([t + 2*e, IY + 2*t + 2*e], center=true);
  // parois avant / arrière, entre les parois de côté
  for (sy=[-1,1]) translate([0, sy*(IY/2 + t/2)]) square([IX + 2*e, t + 2*e], center=true);
}

// ---------------- FOND ----------------
// Dessus = surface où l'on pose la photo : il doit rester parfaitement uni.
module fond() {
  difference() {
    translate([0,0,-fond_ep]) arrondi_rect(EX, EY, fond_ep, 8);
    translate([0,0,-rd]) linear_extrude(rd + 1) trace_parois(jeu);
  }
}

// ---------------- TOIT ----------------
// Modélisé dans le sens d'impression : dessus contre le plateau, rainures vers le haut.
module toit() {
  difference() {
    arrondi_rect(EX, EY, toit_ep, 8);
    translate([0,0,toit_ep - rd]) linear_extrude(rd + 1) trace_parois(jeu);
    // orifice objectif, évasé côté intérieur
    translate([0,0,-1]) linear_extrude(toit_ep + 2, scale=[(orifice_x+8)/orifice_x, (orifice_y+8)/orifice_y])
      square([orifice_x, orifice_y], center=true);
    // grille de trous borgnes pour les butées (ne traversent pas : pas de fuite de lumière)
    for (i=[-12:12], j=[-10:10]) {
      x = i*pas; y = j*pas;
      if (abs(x) < IX/2 - 8 && abs(y) < IY/2 - 8
          && !(abs(x) < orifice_x/2 + 10 && abs(y) < orifice_y/2 + 10))
        translate([x, y, -1]) cylinder(d=trou_d, h=1 + 4.5, $fn=20);
    }
    // repères de centre sur le dessus (face contre le plateau d'impression)
    for (r=[0,90]) rotate(r) translate([0,0,-0.01]) linear_extrude(0.6) square([0.8, EY - 20], center=true);
  }
}

// ---------------- PAROIS ----------------
// Modélisées à plat (épaisseur en Z), comme elles s'impriment.
// X = longueur de la paroi, Y = hauteur (0 = bas de la paroi, dans la rainure du fond).
module paroi(L, n) {
  w = (L - (n + 1)*pilier) / n;
  difference() {
    cube([L, paroi_h, t]);
    for (k=[0:n-1]) translate([pilier + k*(w + pilier), rd + fen_bas, -1])
      cube([w, fen_h, t + 2]);
  }
}
module paroi_avant()   { paroi(IX - 2*jeu, 1); }            // une grande ouverture : on y glisse les photos
module paroi_arriere() { paroi(IX - 2*jeu, 2); }
module paroi_cote()    { paroi(IY + 2*t - 2*jeu, 2); }       // à imprimer 2 fois

// ---------------- BUTÉE ----------------
module butee() {
  bl = 26; bw = 10; bh = 10;
  translate([-bl/2, -2.5, 0]) cube([bl, bw, bh]);
  for (x=[-pas/2, pas/2]) translate([x, 0, bh]) cylinder(d=trou_d - 2*jeu, h=4, $fn=20);
}

// ---------------- ASSEMBLAGE (aperçu, paroi avant retirée) ----------------
module debout(L) { rotate([90,0,0]) translate([-L/2, -rd, -t/2]) children(); }
module assemblage(avec_avant=false) {
  color("#222") fond();
  color("white") translate([0,0,0.01]) linear_extrude(0.3) square([152,102], center=true);
  color("#333") for (sx=[-1,1]) translate([sx*(IX/2 + t/2), 0, 0]) rotate(90)
    debout(IY + 2*t) paroi_cote();
  color("#2a2a2a") translate([0, IY/2 + t/2, 0]) debout(IX) paroi_arriere();
  if (avec_avant) color("#2a2a2a") translate([0, -(IY/2 + t/2), 0]) debout(IX) paroi_avant();
  color("#3a3a3a") translate([0,0,Hin + toit_ep]) mirror([0,0,1]) toit();
  color("#36a", 0.7) translate([-20, -18, H]) cube([160, 75, 8]);  // téléphone factice
}

if (piece == "assemblage") assemblage();
if (piece == "fond") fond();
if (piece == "toit") toit();
if (piece == "paroi_avant") paroi_avant();
if (piece == "paroi_arriere") paroi_arriere();
if (piece == "paroi_cote") paroi_cote();
if (piece == "butee") rotate([180,0,0]) translate([0,0,-10]) butee();
