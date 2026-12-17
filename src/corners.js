// Détection précise des 4 coins d'une photo papier posée sur le réceptacle.
//
// 1. Candidats : plusieurs façons de trouver la silhouette de la photo
//    - différence avec l'image du réceptacle vide (exposition recalée,
//      tolérante à un léger décalage du téléphone) ;
//    - contours (Canny) à plusieurs sensibilités ;
//    - seuillage automatique.
// 2. Affinage : pour chaque bord, on cherche le vrai bord de la photo le
//    long de dizaines de petits segments perpendiculaires, on ajuste une
//    droite (en écartant les points aberrants), et les coins sont les
//    intersections des 4 droites, au sous-pixel. Les coins arrondis ou
//    abîmés ne gênent pas : seule la partie droite des bords compte.
// 3. Score : on garde le candidat dont les 4 bords sont le mieux confirmés
//    par l'image, en préférant le plus grand (le bord extérieur d'une photo
//    à marge blanche, pas le bord intérieur).

const WORK = 1000;    // taille de travail pour trouver les candidats
const REFINE = 2000;  // taille de travail pour l'affinage

// Attention : dans cette version d'OpenCV.js, Mat.clone() partage les
// pixels avec l'original. On copie toujours avec copyTo.
export function copyMat(cv, m) {
  const out = new cv.Mat();
  m.copyTo(out);
  return out;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Ordre : haut-gauche, haut-droit, bas-droit, bas-gauche (sens horaire à
// l'écran), quel que soit l'angle de la photo.
export function orderCorners(pts) {
  const c = { x: pts.reduce((s, p) => s + p.x, 0) / 4, y: pts.reduce((s, p) => s + p.y, 0) / 4 };
  const sorted = [...pts].sort((a, b) => Math.atan2(a.y - c.y, a.x - c.x) - Math.atan2(b.y - c.y, b.x - c.x));
  // Départ : le coin le plus en haut à gauche.
  let start = 0;
  sorted.forEach((p, i) => { if (p.x + p.y < sorted[start].x + sorted[start].y) start = i; });
  return [0, 1, 2, 3].map((k) => sorted[(start + k) % 4]);
}

export function quadArea(q) {
  let s = 0;
  for (let i = 0; i < 4; i++) s += q[i].x * q[(i + 1) % 4].y - q[(i + 1) % 4].x * q[i].y;
  return Math.abs(s) / 2;
}

function isConvex(q) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(z) < 1e-9) return false;
    if (sign === 0) sign = Math.sign(z);
    else if (Math.sign(z) !== sign) return false;
  }
  return true;
}

// Angles intérieurs proches de 90° (perspective légère).
function maxAngleError(q) {
  let worst = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4];
    const v1 = { x: a.x - b.x, y: a.y - b.y }, v2 = { x: c.x - b.x, y: c.y - b.y };
    const cos = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y));
    worst = Math.max(worst, Math.abs(90 - (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI));
  }
  return worst;
}

function resizeTo(cv, src, maxSide, interp) {
  const k = Math.min(1, maxSide / Math.max(src.cols, src.rows));
  const out = new cv.Mat();
  cv.resize(src, out, new cv.Size(Math.round(src.cols * k), Math.round(src.rows * k)), 0, 0, interp ?? cv.INTER_AREA);
  return { mat: out, k };
}

// Quadrilatères approchés à partir d'un contour : approximation polygonale
// de l'enveloppe convexe, et rectangle minimal englobant (plus juste quand
// les coins sont arrondis). L'affinage départage.
function contourToQuads(cv, contour) {
  const hull = new cv.Mat();
  cv.convexHull(contour, hull, false, true);
  const peri = cv.arcLength(hull, true);
  const quads = [];
  for (const eps of [0.01, 0.02, 0.03, 0.05, 0.08]) {
    const ap = new cv.Mat();
    cv.approxPolyDP(hull, ap, eps * peri, true);
    const n = ap.rows;
    if (n === 4) {
      const q = [];
      for (let k = 0; k < 4; k++) q.push({ x: ap.data32S[k * 2], y: ap.data32S[k * 2 + 1] });
      quads.push(orderCorners(q));
    }
    ap.delete();
    if (n <= 4) break;
  }
  const r = cv.minAreaRect(hull);
  quads.push(orderCorners(cv.RotatedRect.points(r).map((p) => ({ x: p.x, y: p.y }))));
  hull.delete();
  return quads;
}

// Formes candidates dans une image binaire.
function quadsFromMask(cv, bin, minArea, maxArea, out, method, mode) {
  const contours = new cv.MatVector();
  const hier = new cv.Mat();
  cv.findContours(bin, contours, hier, mode ?? cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
  const list = [];
  for (let i = 0; i < contours.size(); i++) {
    const c = contours.get(i);
    const hull = new cv.Mat();
    cv.convexHull(c, hull, false, true);
    const a = cv.contourArea(hull);
    hull.delete();
    if (a >= minArea && a <= maxArea) list.push({ i, a });
  }
  list.sort((x, y) => y.a - x.a);
  for (const { i } of list.slice(0, 6)) for (const quad of contourToQuads(cv, contours.get(i))) out.push({ quad, method });
  contours.delete();
  hier.delete();
}

// Différence avec le réceptacle vide, après recalage de l'exposition.
// `ref` : réceptacle vide, en couleur (RGBA) ou en niveaux de gris.
function differenceMask(cv, img, ref) {
  const refS = new cv.Mat();
  cv.resize(ref, refS, new cv.Size(img.cols, img.rows), 0, 0, cv.INTER_AREA);
  const a = new cv.Mat(), b = new cv.Mat();
  if (refS.channels() === 1) {
    cv.cvtColor(img, a, cv.COLOR_RGBA2GRAY);
    refS.copyTo(b);
  } else {
    cv.cvtColor(img, a, cv.COLOR_RGBA2RGB);
    cv.cvtColor(refS, b, cv.COLOR_RGBA2RGB);
  }
  cv.GaussianBlur(a, a, new cv.Size(0, 0), 2);
  cv.GaussianBlur(b, b, new cv.Size(0, 0), 2);
  // Gain d'exposition : médiane des rapports (la majorité des pixels est du fond).
  const ratios = [];
  const step = Math.max(1, Math.floor(a.data.length / 40000));
  for (let i = 0; i < a.data.length; i += step) if (b.data[i] > 8 && a.data[i] > 4) ratios.push(a.data[i] / b.data[i]);
  ratios.sort((x, y) => x - y);
  const gain = ratios.length ? Math.max(0.6, Math.min(1.6, ratios[ratios.length >> 1])) : 1;
  b.convertTo(b, -1, gain, 0);
  // Tolérance à un léger décalage : on compare à l'enveloppe min/max du fond.
  const k = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));
  const hi = new cv.Mat(), lo = new cv.Mat();
  cv.dilate(b, hi, k);
  cv.erode(b, lo, k);
  const d1 = new cv.Mat(), d2 = new cv.Mat();
  cv.subtract(a, hi, d1);
  cv.subtract(lo, a, d2);
  cv.add(d1, d2, d1);
  let d = d1;
  if (d1.channels() > 1) {
    // Écart maximal sur les 3 couleurs.
    const ch = new cv.MatVector();
    cv.split(d1, ch);
    d = new cv.Mat();
    cv.max(ch.get(0), ch.get(1), d);
    cv.max(d, ch.get(2), d);
    ch.delete();
    d1.delete();
  }
  const bin = new cv.Mat();
  const otsu = cv.threshold(d, bin, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
  cv.threshold(d, bin, Math.max(10, Math.min(otsu, 40)), 255, cv.THRESH_BINARY);
  const k2 = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(7, 7));
  cv.morphologyEx(bin, bin, cv.MORPH_OPEN, k2);
  cv.morphologyEx(bin, bin, cv.MORPH_CLOSE, k2, new cv.Point(-1, -1), 2);
  [refS, a, b, k, hi, lo, d2, d, k2].forEach((m) => m.delete());
  return bin;
}

// ---------- Affinage le long des bords ----------

function sampler(gx, gy) {
  const W = gx.cols, H = gx.rows, X = gx.data32F, Y = gy.data32F;
  return (x, y, nx, ny) => {
    if (x < 0 || y < 0 || x >= W - 1 || y >= H - 1) return 0;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
    const i = y0 * W + x0;
    const bl = (A) => (A[i] * (1 - fx) + A[i + 1] * fx) * (1 - fy) + (A[i + W] * (1 - fx) + A[i + W + 1] * fx) * fy;
    return bl(X) * nx + bl(Y) * ny;
  };
}

// Droite par moindres carrés totaux, en écartant les points aberrants.
function fitLine(pts) {
  let p = pts;
  let line = null;
  for (let it = 0; it < 4 && p.length >= 4; it++) {
    const mx = p.reduce((s, q) => s + q.x, 0) / p.length;
    const my = p.reduce((s, q) => s + q.y, 0) / p.length;
    let sxx = 0, syy = 0, sxy = 0;
    for (const q of p) { sxx += (q.x - mx) ** 2; syy += (q.y - my) ** 2; sxy += (q.x - mx) * (q.y - my); }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const dx = Math.cos(th), dy = Math.sin(th);
    line = { x: mx, y: my, dx, dy };
    const res = p.map((q) => Math.abs((q.x - mx) * dy - (q.y - my) * dx));
    const sorted = [...res].sort((a, b) => a - b);
    const tol = Math.max(1.2, 3 * sorted[sorted.length >> 1]);
    const keep = p.filter((_, i) => res[i] <= tol);
    if (keep.length === p.length) break;
    p = keep;
  }
  return line ? { ...line, n: p.length } : null;
}

function intersect(l1, l2) {
  const det = l1.dx * l2.dy - l1.dy * l2.dx;
  if (Math.abs(det) < 1e-6) return null;
  const t = ((l2.x - l1.x) * l2.dy - (l2.y - l1.y) * l2.dx) / det;
  return { x: l1.x + t * l1.dx, y: l1.y + t * l1.dy };
}

// Affine un quadrilatère (coordonnées de l'image d'affinage). Renvoie
// { quad, support } : support = part des bords confirmée par un vrai bord.
function refineQuad(quad, grad, search, mode = 'outer') {
  const c = { x: quad.reduce((s, p) => s + p.x, 0) / 4, y: quad.reduce((s, p) => s + p.y, 0) / 4 };
  const lines = [];
  let support = 0, total = 0;
  for (let s = 0; s < 4; s++) {
    const P = quad[s], Q = quad[(s + 1) % 4];
    const len = dist(P, Q);
    let nx = -(Q.y - P.y) / len, ny = (Q.x - P.x) / len;
    const mid = { x: (P.x + Q.x) / 2, y: (P.y + Q.y) / 2 };
    if ((mid.x - c.x) * nx + (mid.y - c.y) * ny < 0) { nx = -nx; ny = -ny; } // normale vers l'extérieur
    const pts = [];
    const N = 48;
    for (let k = 0; k < N; k++) {
      const t = 0.1 + (0.8 * k) / (N - 1);
      const bx = P.x + (Q.x - P.x) * t, by = P.y + (Q.y - P.y) * t;
      // Profil perpendiculaire : on cherche le bord le plus à l'extérieur qui
      // soit franc (pas l'ombre, pas le bord intérieur d'une marge blanche).
      const prof = [];
      let max = 0;
      for (let d = -search; d <= search; d += 0.5) {
        const g = Math.abs(grad(bx + nx * d, by + ny * d, nx, ny));
        prof.push(g);
        if (g > max) max = g;
      }
      total++;
      if (max < 2.5) continue;
      const thr = Math.max(2.5, 0.4 * max);
      let best = -1;
      if (mode === 'outer') {
        // Le bord franc le plus à l'extérieur.
        for (let j = prof.length - 2; j >= 1; j--) {
          if (prof[j] >= thr && prof[j] >= prof[j - 1] && prof[j] >= prof[j + 1]) { best = j; break; }
        }
      } else {
        // Le bord franc le plus proche de la position de départ.
        const mid = (prof.length - 1) / 2;
        for (let j = 1; j < prof.length - 1; j++) {
          if (prof[j] >= thr && prof[j] >= prof[j - 1] && prof[j] >= prof[j + 1] && (best < 0 || Math.abs(j - mid) < Math.abs(best - mid))) best = j;
        }
      }
      if (best < 0) continue;
      const a = prof[best - 1], b = prof[best], cc = prof[best + 1];
      const off = a - 2 * b + cc !== 0 ? (0.5 * (a - cc)) / (a - 2 * b + cc) : 0;
      const d = -search + (best + off) * 0.5;
      pts.push({ x: bx + nx * d, y: by + ny * d });
    }
    const line = pts.length >= 8 ? fitLine(pts) : null;
    if (line) support += line.n;
    lines.push(line || { x: P.x, y: P.y, dx: (Q.x - P.x) / len, dy: (Q.y - P.y) / len, n: 0 });
  }
  const out = [];
  for (let s = 0; s < 4; s++) {
    const p = intersect(lines[(s + 3) % 4], lines[s]);
    out.push(p && dist(p, quad[s]) < search * 3 ? p : quad[s]);
  }
  return { quad: out, support: support / total };
}

// Gradients (Sobel, en niveaux de gris flous) à la taille d'affinage.
function gradients(cv, m, maxSide, w, h) {
  const g = new cv.Mat();
  if (m.channels() === 1) m.copyTo(g);
  else cv.cvtColor(m, g, cv.COLOR_RGBA2GRAY);
  const k = Math.min(1, maxSide / Math.max(g.cols, g.rows));
  cv.resize(g, g, new cv.Size(w || Math.round(g.cols * k), h || Math.round(g.rows * k)), 0, 0, cv.INTER_AREA);
  g.convertTo(g, cv.CV_32F);
  cv.GaussianBlur(g, g, new cv.Size(0, 0), 1.2);
  const gx = new cv.Mat(), gy = new cv.Mat();
  cv.Sobel(g, gx, cv.CV_32F, 1, 0, 3, 0.125);
  cv.Sobel(g, gy, cv.CV_32F, 0, 1, 3, 0.125);
  g.delete();
  return { gx, gy };
}

// Sans image de référence : le fond noir mat du support forme lui aussi un
// rectangle (sombre et uni à l'intérieur, plus clair à l'extérieur). Une
// photo, elle, n'est pas un aplat noir sur tout son pourtour.
function looksLikeHolder(lum, q) {
  const W = lum.cols, H = lum.rows, d = lum.data;
  const c = { x: q.reduce((s, p) => s + p.x, 0) / 4, y: q.reduce((s, p) => s + p.y, 0) / 4 };
  const inside = [], outside = [];
  for (let s = 0; s < 4; s++) {
    const P = q[s], Q = q[(s + 1) % 4];
    const len = dist(P, Q);
    let nx = -(Q.y - P.y) / len, ny = (Q.x - P.x) / len;
    if (((P.x + Q.x) / 2 - c.x) * nx + ((P.y + Q.y) / 2 - c.y) * ny < 0) { nx = -nx; ny = -ny; }
    for (let k = 1; k < 20; k++) {
      const t = k / 20, bx = P.x + (Q.x - P.x) * t, by = P.y + (Q.y - P.y) * t;
      for (const [arr, off] of [[inside, -12], [outside, 12]]) {
        const x = Math.round(bx + nx * off), y = Math.round(by + ny * off);
        if (x >= 0 && y >= 0 && x < W && y < H) arr.push(d[y * W + x]);
      }
    }
  }
  if (inside.length < 20 || outside.length < 20) return false;
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const mi = mean(inside), mo = mean(outside);
  const sd = Math.sqrt(mean(inside.map((v) => (v - mi) ** 2)));
  return mi < 60 && sd < 12 && mo > mi + 25;
}

// ---------- Point d'entrée ----------

// src : cv.Mat RGBA. ref : réceptacle vide (RGBA ou gris, même cadrage) ou null.
// Renvoie { corners, method, score } en pixels de src, ou null.
export function detectCorners(cv, src, ref = null, { minFrac = 0.02, maxFrac = 0.85 } = {}) {
  const { mat: work, k } = resizeTo(cv, src, WORK);
  const area = work.cols * work.rows;
  const minA = area * minFrac, maxA = area * maxFrac;
  const cands = [];

  if (ref) {
    const bin = differenceMask(cv, work, ref);
    quadsFromMask(cv, bin, minA, maxA, cands, 'différence avec le réceptacle vide');
    bin.delete();
  }
  const gray = new cv.Mat();
  cv.cvtColor(work, gray, cv.COLOR_RGBA2GRAY);
  cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0);
  const edges = new cv.Mat();
  const kern = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));
  for (const [lo, hi] of [[20, 60], [40, 120], [80, 200]]) {
    cv.Canny(gray, edges, lo, hi);
    cv.morphologyEx(edges, edges, cv.MORPH_CLOSE, kern);
    quadsFromMask(cv, edges, minA, maxA, cands, 'contours', cv.RETR_LIST);
  }
  const bin = new cv.Mat();
  cv.threshold(gray, bin, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
  quadsFromMask(cv, bin, minA, maxA, cands, 'seuillage');
  [gray, edges, kern, bin].forEach((m) => m.delete());
  work.delete();

  // Pas de quadrilatère collé au bord de l'image (cadre du support).
  const W = src.cols * k, H = src.rows * k;
  const margin = 0.01 * Math.max(W, H);
  const usable = cands.filter(({ quad }) => isConvex(quad) && quad.every((p) => p.x > margin && p.y > margin && p.x < W - margin && p.y < H - margin));
  if (!usable.length) return null;

  // Affinage et score sur une image de 2000 px.
  const { gx, gy } = gradients(cv, src, REFINE);
  const kb = gx.cols / src.cols;
  // Les bords déjà présents dans le réceptacle vide (cadre, bord du fond
  // noir) ne sont pas une photo.
  let refGrad = null;
  if (ref) {
    const rg = gradients(cv, ref, REFINE, gx.cols, gx.rows);
    refGrad = { ...rg, f: sampler(rg.gx, rg.gy) };
  }
  // Petit échantillonneur d'intensité (pour reconnaître le fond noir du support).
  const lum = new cv.Mat();
  {
    const t = new cv.Mat();
    cv.resize(src, t, new cv.Size(gx.cols, gx.rows), 0, 0, cv.INTER_AREA);
    cv.cvtColor(t, lum, cv.COLOR_RGBA2GRAY);
    t.delete();
  }
  const grad = sampler(gx, gy);
  const s = kb / k; // de l'image de travail vers l'image d'affinage
  const diag = Math.hypot(gx.cols, gx.rows);

  const results = [];
  const seen = [];
  for (const c of usable) {
    let q = c.quad.map((p) => ({ x: (p.x + 0.5) * s - 0.5, y: (p.y + 0.5) * s - 0.5 }));
    // Doublons (même forme trouvée par plusieurs méthodes) : un seul essai.
    if (seen.some((o) => q.every((p, i) => dist(p, o[i]) < diag * 0.01))) continue;
    seen.push(q);
    // 1re passe : large, on suit le bord le plus proche (ne saute pas sur le
    // cadre du support) ; 2e passe : serrée, le bord le plus extérieur (pas
    // le bord intérieur d'une marge blanche).
    let r = refineQuad(q, grad, diag * 0.012, 'near');
    r = refineQuad(r.quad, grad, diag * 0.004, 'outer');
    r = refineQuad(r.quad, grad, diag * 0.002, 'outer');
    q = orderCorners(r.quad);
    const a = quadArea(q) / (gx.cols * gx.rows);
    if (!isConvex(q) || a < minFrac * 0.8 || a > maxFrac || maxAngleError(q) > 25) continue;
    const ratio = Math.max(dist(q[0], q[1]), dist(q[3], q[2])) / Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
    if (ratio < 0.4 || ratio > 2.5) continue;
    if (refGrad && refineQuad(q, refGrad.f, diag * 0.002, 'near').support > 0.5) continue;
    if (!ref && looksLikeHolder(lum, q)) continue;
    results.push({ quad: q, support: r.support, area: a, method: c.method });
  }
  [gx, gy, lum].forEach((m) => m.delete());
  if (refGrad) { refGrad.gx.delete(); refGrad.gy.delete(); }
  if (!results.length) return null;

  // Meilleur score : bords bien confirmés ; entre candidats bien confirmés,
  // le plus grand (bord extérieur), avec un bonus pour la méthode de référence.
  const best = Math.max(...results.map((r) => r.support));
  const good = results.filter((r) => r.support >= Math.max(0.5, best - 0.15));
  const pick = (good.length ? good : results).sort((a, b) =>
    b.area * (b.method.startsWith('diff') ? 1.05 : 1) - a.area * (a.method.startsWith('diff') ? 1.05 : 1))[0];
  return {
    // Centres de pixels : (x + 0,5) / k - 0,5 pour revenir à l'image d'origine.
    corners: pick.quad.map((p) => ({ x: (p.x + 0.5) / kb - 0.5, y: (p.y + 0.5) / kb - 0.5 })),
    method: pick.method,
    score: Math.round(pick.support * 100) / 100,
  };
}
