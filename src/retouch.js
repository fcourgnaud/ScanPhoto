import { MANUAL_DEFAULTS, measure, decide, saturate, denoiseSharpen } from './enhance.js';

// Retouche automatique avec OpenCV.js (objet `cv` passé en paramètre).
//   1. trouve les 4 coins de la photo papier
//   2. redresse la perspective et recadre
//   3. corrige la balance des blancs et les niveaux

// Remet 4 points dans l'ordre : haut-gauche, haut-droit, bas-droit, bas-gauche.
export function orderCorners(pts) {
  const bySum = [...pts].sort((a, b) => a.x + a.y - (b.x + b.y));
  const byDiff = [...pts].sort((a, b) => a.y - a.x - (b.y - b.x));
  return [bySum[0], byDiff[0], bySum[3], byDiff[3]];
}

function quadArea(q) {
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// Cherche le plus grand quadrilatère convexe dans une image binaire.
function bestQuad(cv, bin, minArea) {
  const contours = new cv.MatVector();
  const hier = new cv.Mat();
  cv.findContours(bin, contours, hier, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
  let best = null;
  let bestArea = minArea;
  for (let i = 0; i < contours.size(); i++) {
    const c = contours.get(i);
    const area = cv.contourArea(c);
    if (area > bestArea) {
      const peri = cv.arcLength(c, true);
      for (const eps of [0.02, 0.04, 0.06]) {
        const approx = new cv.Mat();
        cv.approxPolyDP(c, approx, eps * peri, true);
        if (approx.rows === 4 && cv.isContourConvex(approx)) {
          const pts = [];
          for (let k = 0; k < 4; k++) pts.push({ x: approx.data32S[k * 2], y: approx.data32S[k * 2 + 1] });
          best = pts;
          bestArea = area;
          approx.delete();
          break;
        }
        approx.delete();
      }
      // Sinon : rectangle minimal englobant, si le contour est bien rectangulaire.
      if (best === null || bestArea !== area) {
        const rect = cv.minAreaRect(c);
        const rArea = rect.size.width * rect.size.height;
        if (rArea > 0 && area / rArea > 0.9 && area > bestArea) {
          best = cv.RotatedRect.points(rect).map((p) => ({ x: p.x, y: p.y }));
          bestArea = area;
        }
      }
    }
    c.delete();
  }
  contours.delete();
  hier.delete();
  return best;
}

// Méthode 1 : comparaison avec l'image du réceptacle vide (même cadrage).
// Tout ce qui a changé = la photo, quelle que soit sa taille, et les bords
// du réceptacle s'annulent. `emptyGray` : cv.Mat niveaux de gris, n'importe
// quelle taille du moment que le cadrage est le même que `src`.
export function findByDifference(cv, src, emptyGray, { minFrac = 0.02 } = {}) {
  const maxSide = 900;
  const scale = Math.min(1, maxSide / Math.max(src.cols, src.rows));
  const size = new cv.Size(Math.round(src.cols * scale), Math.round(src.rows * scale));
  const gray = new cv.Mat();
  const ref = new cv.Mat();
  cv.resize(src, gray, size, 0, 0, cv.INTER_AREA);
  cv.cvtColor(gray, gray, cv.COLOR_RGBA2GRAY);
  cv.resize(emptyGray, ref, size, 0, 0, cv.INTER_AREA);
  cv.GaussianBlur(gray, gray, new cv.Size(7, 7), 0);
  cv.GaussianBlur(ref, ref, new cv.Size(7, 7), 0);
  const d = new cv.Mat();
  cv.absdiff(gray, ref, d);
  const bin = new cv.Mat();
  cv.threshold(d, bin, 22, 255, cv.THRESH_BINARY);
  const k = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(9, 9));
  cv.morphologyEx(bin, bin, cv.MORPH_CLOSE, k);
  cv.morphologyEx(bin, bin, cv.MORPH_OPEN, k);
  // Rebouche l'intérieur : une photo dont certaines zones ressemblent au fond
  // reste un bloc plein.
  const filled = cv.Mat.zeros(bin.rows, bin.cols, cv.CV_8UC1);
  const contours = new cv.MatVector();
  const hier = new cv.Mat();
  cv.findContours(bin, contours, hier, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
  let bestIdx = -1, bestArea = size.width * size.height * minFrac;
  for (let i = 0; i < contours.size(); i++) {
    const a = cv.contourArea(contours.get(i));
    if (a > bestArea) { bestArea = a; bestIdx = i; }
  }
  let quad = null;
  if (bestIdx >= 0) {
    // Enveloppe convexe : comble les encoches là où la photo ressemble au fond.
    const hull = new cv.Mat();
    cv.convexHull(contours.get(bestIdx), hull, false, true);
    const hv = new cv.MatVector();
    hv.push_back(hull);
    cv.drawContours(filled, hv, 0, new cv.Scalar(255), cv.FILLED);
    hull.delete();
    hv.delete();
    quad = bestQuad(cv, filled, size.width * size.height * minFrac);
  }
  [gray, ref, d, bin, k, filled, contours, hier].forEach((m) => m.delete());
  if (!quad) return null;
  return orderCorners(quad.map((p) => ({ x: p.x / scale, y: p.y / scale })));
}

// Méthode 2 : contours de la photo dans `src` seule (cv.Mat RGBA). Null si rien.
export function findPhotoCorners(cv, src, { minFrac = 0.03 } = {}) {
  const maxSide = 900;
  const scale = Math.min(1, maxSide / Math.max(src.cols, src.rows));
  const small = new cv.Mat();
  cv.resize(src, small, new cv.Size(Math.round(src.cols * scale), Math.round(src.rows * scale)), 0, 0, cv.INTER_AREA);
  const gray = new cv.Mat();
  cv.cvtColor(small, gray, cv.COLOR_RGBA2GRAY);
  cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0);
  const minArea = small.cols * small.rows * minFrac;
  const maxArea = small.cols * small.rows * 0.98;
  const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));

  let quad = null;
  // Essai 1 : contours (Canny), robuste quand le fond contraste un peu.
  const edges = new cv.Mat();
  for (const [lo, hi] of [[30, 90], [60, 180], [10, 40]]) {
    cv.Canny(gray, edges, lo, hi);
    cv.morphologyEx(edges, edges, cv.MORPH_CLOSE, kernel);
    quad = bestQuad(cv, edges, minArea);
    if (quad && quadArea(quad) < maxArea) break;
    quad = null;
  }
  // Essai 2 : seuillage automatique (photo plus claire ou plus sombre que le fond).
  if (!quad) {
    const bin = new cv.Mat();
    cv.threshold(gray, bin, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
    for (const invert of [false, true]) {
      if (invert) cv.bitwise_not(bin, bin);
      cv.morphologyEx(bin, bin, cv.MORPH_OPEN, kernel);
      quad = bestQuad(cv, bin, minArea);
      if (quad && quadArea(quad) < maxArea) break;
      quad = null;
    }
    bin.delete();
  }
  edges.delete();
  kernel.delete();
  gray.delete();
  small.delete();
  if (!quad) return null;
  return orderCorners(quad.map((p) => ({ x: p.x / scale, y: p.y / scale })));
}

// Redresse : renvoie un nouveau cv.Mat avec la photo vue de face.
export function unwarp(cv, src, corners, inset = 0.004) {
  const [tl, tr, br, bl] = corners;
  const w = Math.round(Math.max(dist(tl, tr), dist(bl, br)));
  const h = Math.round(Math.max(dist(tl, bl), dist(tr, br)));
  // On rogne un tout petit peu les bords pour ne pas garder un liseré de fond.
  const dx = Math.round(w * inset), dy = Math.round(h * inset);
  const srcPts = cv.matFromArray(4, 1, cv.CV_32FC2, [tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y]);
  const dstPts = cv.matFromArray(4, 1, cv.CV_32FC2, [-dx, -dy, w + dx, -dy, w + dx, h + dy, -dx, h + dy]);
  const M = cv.getPerspectiveTransform(srcPts, dstPts);
  const out = new cv.Mat();
  cv.warpPerspective(src, out, M, new cv.Size(w, h), cv.INTER_CUBIC, cv.BORDER_REPLICATE);
  srcPts.delete();
  dstPts.delete();
  M.delete();
  return out;
}

// Balance des blancs (monde gris, dosée) + étirement des niveaux par canal.
// Travaille en place sur des pixels RGBA (Uint8Array / Uint8ClampedArray).
export function autoColor(px, { wbStrength = 0.7, levels = 1, lowPct = 0.005, highPct = 0.995 } = {}) {
  const n = px.length / 4;
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  const sum = [0, 0, 0];
  for (let i = 0; i < px.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      hist[c][px[i + c]]++;
      sum[c] += px[i + c];
    }
  }
  const avg = sum.map((s) => s / n);
  const grey = (avg[0] + avg[1] + avg[2]) / 3;
  const gain = avg.map((a) => 1 + wbStrength * (grey / Math.max(a, 1) - 1));

  const pct = (h, p) => {
    const target = n * p;
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += h[v];
      if (acc >= target) return v;
    }
    return 255;
  };
  // Bornes communes aux trois canaux (après gain) pour ne pas recréer de dominante.
  let lo = 255, hi = 0;
  for (let c = 0; c < 3; c++) {
    lo = Math.min(lo, pct(hist[c], lowPct) * gain[c]);
    hi = Math.max(hi, pct(hist[c], highPct) * gain[c]);
  }
  hi = Math.min(hi, 255 * 1.5);
  if (hi - lo < 40) { lo = 0; hi = 255; } // image presque uniforme : on ne force pas
  // Intensité de l'étirement : 0 = seulement la balance des blancs.
  lo *= levels;
  hi = 255 + (hi - 255) * levels;
  const lut = [0, 1, 2].map((c) => {
    const t = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) t[v] = ((v * gain[c] - lo) * 255) / (hi - lo);
    return t;
  });
  for (let i = 0; i < px.length; i += 4) {
    px[i] = lut[0][px[i]];
    px[i + 1] = lut[1][px[i + 1]];
    px[i + 2] = lut[2][px[i + 2]];
  }
  return { gain, lo, hi };
}

// Une photo papier fait entre 1:2,5 et 2,5:1 : au-delà, la détection s'est
// trompée (un motif de l'image a été pris pour le bord) et on garde tout.
export function plausible(corners) {
  const [tl, tr, br, bl] = corners;
  const w = Math.max(dist(tl, tr), dist(bl, br));
  const h = Math.max(dist(tl, bl), dist(tr, br));
  return h > 0 && w / h > 0.4 && w / h < 2.5;
}

// Pipeline complet. options :
//   emptyGray : image du réceptacle vide (même cadrage), si disponible
//   corners   : coins déjà connus (pour refaire une retouche)
//   mode      : 'auto' (analyse de la photo) ou 'manuel'
//   params    : réglages manuels (voir enhance.js)
//   color     : false pour ne faire que le recadrage
// Renvoie { mat, corners, found, params, why }.
export function retouch(cv, src, options = {}) {
  let corners = options.corners || null;
  let method = corners ? 'coins connus' : null;
  if (!corners && options.emptyGray) {
    corners = findByDifference(cv, src, options.emptyGray);
    method = 'différence avec le réceptacle vide';
  }
  if (!corners || !plausible(corners)) {
    corners = findPhotoCorners(cv, src);
    method = 'contours';
  }
  if (corners && !plausible(corners)) corners = null;
  if (!corners) method = 'aucun bord trouvé';
  const mat = corners ? unwarp(cv, src, corners) : src.clone();
  if (options.color === false) return { mat, corners, found: !!corners, method, params: null, why: [] };

  let params = { ...MANUAL_DEFAULTS, ...(options.params || {}) };
  let why = [];
  if (options.mode !== 'manuel') {
    // Analyse sur une copie réduite (rapide).
    const k = Math.min(1, 600 / Math.max(mat.cols, mat.rows));
    const small = new cv.Mat();
    cv.resize(mat, small, new cv.Size(Math.max(1, Math.round(mat.cols * k)), Math.max(1, Math.round(mat.rows * k))), 0, 0, cv.INTER_AREA);
    const m = measure(small.data, small.cols);
    small.delete();
    // Le bruit se mesure à pleine résolution, sur un carré central.
    const side = Math.min(500, mat.cols, mat.rows);
    const roi = mat.roi(new cv.Rect((mat.cols - side) >> 1, (mat.rows - side) >> 1, side, side));
    const crop = roi.clone();
    roi.delete();
    m.noise = measure(crop.data, crop.cols).noise;
    crop.delete();
    ({ params, why } = decide(m));
  }
  autoColor(mat.data, { wbStrength: params.wb, levels: params.levels });
  saturate(mat.data, params.saturation);
  denoiseSharpen(cv, mat, params, Math.max(mat.cols, mat.rows) / 3000);
  return { mat, corners, found: !!corners, method, params, why };
}
