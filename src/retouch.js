import { copyMat, detectCorners, orderCorners } from './corners.js?v=20261218b';
import { MANUAL_DEFAULTS, measure, decide, saturate, denoiseSharpen } from './enhance.js?v=20261218b';

// Retouche automatique avec OpenCV.js (objet `cv` passé en paramètre).
//   1. trouve les 4 coins de la photo papier
//   2. redresse la perspective et recadre
//   3. corrige la balance des blancs et les niveaux

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export { orderCorners };

// Ancienne interface, gardée pour compatibilité : tout passe par detectCorners.
export function findByDifference(cv, src, emptyRef, { minFrac = 0.02 } = {}) {
  return detectCorners(cv, src, emptyRef, { minFrac })?.corners || null;
}
export function findPhotoCorners(cv, src, { minFrac = 0.02 } = {}) {
  return detectCorners(cv, src, null, { minFrac })?.corners || null;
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
  let score = null;
  if (!corners) {
    // options.emptyRef : réceptacle vide en couleur (RGBA) ou en gris.
    const r = detectCorners(cv, src, options.emptyRef || options.emptyGray || null);
    if (r) ({ corners, method, score } = r);
  }
  if (corners && !plausible(corners)) corners = null;
  if (!corners) method = 'aucun bord trouvé';
  const mat = corners ? unwarp(cv, src, corners) : copyMat(cv, src);
  if (options.color === false) return { mat, corners, found: !!corners, method, score, params: null, why: [] };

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
    const crop = copyMat(cv, roi);
    roi.delete();
    m.noise = measure(crop.data, crop.cols).noise;
    crop.delete();
    ({ params, why } = decide(m));
  }
  autoColor(mat.data, { wbStrength: params.wb, levels: params.levels });
  saturate(mat.data, params.saturation);
  denoiseSharpen(cv, mat, params, Math.max(mat.cols, mat.rows) / 3000);
  return { mat, corners, found: !!corners, method, score, params, why };
}
