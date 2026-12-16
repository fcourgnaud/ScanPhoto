// Mise en page automatique d'un livre photo. Tout est en millimètres.
// Aucune dépendance au navigateur (testable avec Node).

export const FORMATS = {
  'carre-30': { label: 'Carré 30 × 30 cm', w: 300, h: 300 },
  'carre-21': { label: 'Carré 21 × 21 cm', w: 210, h: 210 },
  'a4-paysage': { label: 'A4 paysage 29,7 × 21 cm', w: 297, h: 210 },
  'a4-portrait': { label: 'A4 portrait 21 × 29,7 cm', w: 210, h: 297 },
  '30x20-paysage': { label: 'Paysage 30 × 20 cm', w: 300, h: 200 },
};

export const BOOK_DEFAULTS = {
  format: 'carre-30',
  perPage: 2,     // photos par page visées (1 à 4)
  margin: 15,     // marge autour du contenu
  gap: 6,         // espace entre les photos
  bleed: 3,       // fond perdu autour de chaque page
  background: '#ffffff',
};

// Toutes les façons de couper n éléments, dans l'ordre, en groupes consécutifs.
// ex. 3 -> [[3], [1,2], [2,1], [1,1,1]]
export function compositions(n) {
  if (n === 0) return [[]];
  const out = [];
  for (let first = n; first >= 1; first--) {
    for (const rest of compositions(n - first)) out.push([first, ...rest]);
  }
  return out;
}

// Dispose des photos en rangées (ou en colonnes si vertical) de même hauteur
// (ou largeur), mises à l'échelle pour tenir dans la boîte et centrées.
// ratios : largeur / hauteur de chaque photo. Renvoie { slots, area } ou null.
function arrange(ratios, groups, box, gap, vertical) {
  // On travaille "en rangées" ; pour les colonnes on échange largeur/hauteur.
  const W = vertical ? box.h : box.w;
  const H = vertical ? box.w : box.h;
  const r = vertical ? ratios.map((x) => 1 / x) : ratios;
  // Chaque rangée a une hauteur h_i telle que sa largeur totale vaut W.
  let i = 0;
  const rows = groups.map((n) => {
    const items = r.slice(i, i + n);
    i += n;
    const sum = items.reduce((s, x) => s + x, 0);
    return { items, h: (W - gap * (n - 1)) / sum };
  });
  const totalH = rows.reduce((s, row) => s + row.h, 0) + gap * (rows.length - 1);
  // Si trop haut, on réduit tout (les espaces restent fixes).
  let k = 1;
  if (totalH > H) {
    const free = H - gap * (rows.length - 1);
    const rowsH = rows.reduce((s, row) => s + row.h, 0);
    k = free / rowsH;
    if (k <= 0) return null;
  }
  const usedH = rows.reduce((s, row) => s + row.h * k, 0) + gap * (rows.length - 1);
  let y = (H - usedH) / 2;
  const slots = [];
  let area = 0;
  for (const row of rows) {
    const h = row.h * k;
    const rowW = row.items.reduce((s, x) => s + x * h, 0) + gap * (row.items.length - 1);
    let x = (W - rowW) / 2;
    for (const ratio of row.items) {
      const w = ratio * h;
      slots.push(vertical ? { x: y, y: x, w: h, h: w } : { x, y, w, h });
      area += w * h;
      x += w + gap;
    }
    y += h + gap;
  }
  for (const s of slots) {
    s.x += box.x;
    s.y += box.y;
  }
  return { slots, area };
}

// Meilleure disposition (plus grande surface de photo) pour un groupe.
export function layoutPage(ratios, box, gap) {
  let best = null;
  for (const groups of compositions(ratios.length)) {
    for (const vertical of [false, true]) {
      if (vertical && groups.length === 1 && ratios.length === 1) continue;
      const a = arrange(ratios, groups, box, gap, vertical);
      if (a && (!best || a.area > best.area * 1.0001)) best = a;
    }
  }
  return best;
}

// photos : [{ id, w, h }] (pixels). Renvoie la liste des pages :
// [{ slots: [{ id, x, y, w, h, dpi }] }] avec x, y en mm depuis le coin
// haut-gauche de la page finie (hors fond perdu).
export function layoutBook(photos, options = {}) {
  const o = { ...BOOK_DEFAULTS, ...options };
  // options.size ({ w, h, label }) permet un format d'imprimeur hors liste.
  const fmt = o.size || FORMATS[o.format] || FORMATS[BOOK_DEFAULTS.format];
  // La marge ne descend jamais sous la zone de sécurité de l'imprimeur.
  const margin = Math.max(o.margin, o.safety || 0);
  const box = { x: margin, y: margin, w: fmt.w - 2 * margin, h: fmt.h - 2 * margin };
  const per = Math.max(1, Math.min(4, Math.round(o.perPage)));
  const pages = [];
  for (let i = 0; i < photos.length; ) {
    // Le nombre de photos par page choisi est respecté (la dernière page
    // prend le reste) ; c'est la disposition qui s'adapte aux orientations.
    const n = Math.min(per, photos.length - i);
    const choice = { n, res: layoutPage(photos.slice(i, i + n).map((p) => p.w / p.h), box, o.gap) };
    const group = photos.slice(i, i + choice.n);
    pages.push({
      slots: choice.res.slots.map((s, k) => ({
        ...s,
        id: group[k].id,
        dpi: Math.round(group[k].w / (s.w / 25.4)),
      })),
    });
    i += choice.n;
  }
  return { format: fmt, options: o, pages };
}
