// Générateur de scènes de scan réalistes et difficiles, pour mesurer la
// précision de la détection des coins. Tout est aléatoire mais reproductible.

import { copyMat } from '../src/corners.js';

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// Photo papier : contenu varié, bord blanc optionnel, coins arrondis optionnels.
function makePhoto(cv, r, pw, ph, opt) {
  const m = new cv.Mat(ph, pw, cv.CV_8UC4, new cv.Scalar(0, 0, 0, 255));
  const base = opt.dark ? [20 + r() * 30, 20 + r() * 30, 25 + r() * 30] : [80 + r() * 150, 80 + r() * 150, 80 + r() * 150];
  cv.rectangle(m, new cv.Point(0, 0), new cv.Point(pw, ph), new cv.Scalar(...base, 255), cv.FILLED);
  // Dégradé de ciel + formes.
  for (let k = 0; k < 40; k++) {
    const c = opt.dark ? [r() * 90, r() * 90, r() * 90] : [r() * 255, r() * 255, r() * 255];
    const x = r() * pw, y = r() * ph, rad = 5 + r() * pw * 0.15;
    if (r() < 0.5) cv.circle(m, new cv.Point(x, y), rad, new cv.Scalar(...c, 255), cv.FILLED);
    else cv.rectangle(m, new cv.Point(x, y), new cv.Point(x + rad * 2, y + rad), new cv.Scalar(...c, 255), cv.FILLED);
  }
  // Zone sombre qui touche un bord (ressemble au fond noir).
  if (opt.darkEdge) cv.rectangle(m, new cv.Point(0, ph * 0.6), new cv.Point(pw * 0.5, ph), new cv.Scalar(15, 15, 18, 255), cv.FILLED);
  cv.GaussianBlur(m, m, new cv.Size(0, 0), 2);
  if (opt.border) {
    const b = Math.round(Math.min(pw, ph) * 0.04);
    const white = new cv.Scalar(235, 232, 225, 255);
    cv.rectangle(m, new cv.Point(0, 0), new cv.Point(pw - 1, b), white, cv.FILLED);
    cv.rectangle(m, new cv.Point(0, ph - b), new cv.Point(pw - 1, ph - 1), white, cv.FILLED);
    cv.rectangle(m, new cv.Point(0, 0), new cv.Point(b, ph - 1), white, cv.FILLED);
    cv.rectangle(m, new cv.Point(pw - b, 0), new cv.Point(pw - 1, ph - 1), white, cv.FILLED);
  }
  // Masque (coins arrondis).
  const mask = new cv.Mat(ph, pw, cv.CV_8UC1, new cv.Scalar(255));
  if (opt.radius) {
    const R = opt.radius;
    for (const [cx, cy] of [[R, R], [pw - R - 1, R], [pw - R - 1, ph - R - 1], [R, ph - R - 1]]) {
      const x0 = cx < pw / 2 ? 0 : cx, y0 = cy < ph / 2 ? 0 : cy;
      cv.rectangle(mask, new cv.Point(x0, y0), new cv.Point(x0 + R, y0 + R), new cv.Scalar(0), cv.FILLED);
      cv.circle(mask, new cv.Point(cx, cy), R, new cv.Scalar(255), cv.FILLED);
    }
  }
  return { m, mask };
}

// Applique un dégradé d'éclairage (et vignettage) : facteur par pixel.
function light(img, W, H, gx, gy, vig, gain, tint) {
  const d = img.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const nx = x / W - 0.5, ny = y / H - 0.5;
      const f = gain * (1 + gx * nx + gy * ny) * (1 - vig * (nx * nx + ny * ny) * 2);
      const i = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, d[i + c] * f * tint[c]);
    }
  }
}

function noise(img, amp, r) {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() + r() + r() - 1.5) * amp;
    for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, Math.min(255, d[i + c] + n));
  }
}

// Scène complète. Renvoie { img, empty (gris), corners (vérité), name }.
export function makeScene(cv, seed, W = 2000, H = 1500) {
  const r = rng(seed);
  const kinds = ['normal', 'border', 'dark', 'darkEdge', 'glare', 'shadow', 'small', 'large', 'rounded', 'shift'];
  const kind = kinds[seed % kinds.length];
  const opt = {
    border: kind === 'border' || r() < 0.3,
    dark: kind === 'dark',
    darkEdge: kind === 'darkEdge',
    radius: kind === 'rounded' ? 25 + r() * 30 : r() < 0.3 ? 8 : 0,
  };
  // Taille : 9x13 (petite) à 15x20 (remplit presque le champ), à 230 mm le champ fait ~306x230 mm.
  const mmToPx = W / 306;
  let size = [[90, 130], [100, 150], [130, 180], [150, 200]][Math.floor(r() * 4)];
  if (kind === 'small') size = [90, 130];
  if (kind === 'large') size = [150, 200];
  const landscape = r() < 0.6;
  const pw = Math.round((landscape ? size[1] : size[0]) * mmToPx);
  const ph = Math.round((landscape ? size[0] : size[1]) * mmToPx);
  const { m: photo, mask } = makePhoto(cv, r, pw, ph, opt);

  // Position : rotation ±12°, léger trapèze (téléphone pas tout à fait parallèle).
  const ang = (r() - 0.5) * 24 * Math.PI / 180;
  const cx = W / 2 + (r() - 0.5) * (W - pw * 1.1) * 0.5;
  const cy = H / 2 + (r() - 0.5) * (H - ph * 1.1) * 0.5;
  const ks = (r() - 0.5) * 0.06;
  const base = [[-pw / 2, -ph / 2], [pw / 2, -ph / 2], [pw / 2, ph / 2], [-pw / 2, ph / 2]];
  const corners = base.map(([x, y], i) => {
    const k = 1 + (i < 2 ? ks : -ks);
    const xx = x * k, yy = y;
    return { x: cx + xx * Math.cos(ang) - yy * Math.sin(ang), y: cy + xx * Math.sin(ang) + yy * Math.cos(ang) };
  });

  // Fond : noir mat avec texture, cadre plus clair du support sur les bords.
  const holder = new cv.Mat(H, W, cv.CV_8UC4, new cv.Scalar(150, 148, 145, 255));
  const inset = 0.03 * W;
  const bg = 22 + r() * 12;
  cv.rectangle(holder, new cv.Point(inset, inset), new cv.Point(W - inset, H - inset), new cv.Scalar(bg, bg, bg + 2, 255), cv.FILLED);
  const rr = rng(seed * 7 + 1);
  noise(holder, 6, rr);
  cv.GaussianBlur(holder, holder, new cv.Size(0, 0), 1.5);

  const scene = copyMat(cv, holder);
  const S = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, pw, 0, pw, ph, 0, ph]);
  const D = cv.matFromArray(4, 1, cv.CV_32FC2, corners.flatMap((p) => [p.x, p.y]));
  const M = cv.getPerspectiveTransform(S, D);
  const warped = new cv.Mat();
  const wmask = new cv.Mat();
  cv.warpPerspective(photo, warped, M, new cv.Size(W, H), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(0, 0, 0, 0));
  cv.warpPerspective(mask, wmask, M, new cv.Size(W, H), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(0));

  // Ombre portée (lumière de côté) : le fond s'assombrit d'un côté de la photo.
  if (kind === 'shadow' || r() < 0.3) {
    const sh = new cv.Mat();
    const T = cv.matFromArray(2, 3, cv.CV_64FC1, [1, 0, 12 + r() * 20, 0, 1, 8 + r() * 15]);
    cv.warpAffine(wmask, sh, T, new cv.Size(W, H));
    cv.GaussianBlur(sh, sh, new cv.Size(0, 0), 10);
    for (let i = 0, j = 0; j < sh.data.length; i += 4, j++) {
      const f = 1 - 0.6 * sh.data[j] / 255;
      for (let c = 0; c < 3; c++) scene.data[i + c] *= f;
    }
    [sh, T].forEach((x) => x.delete());
  }
  // Collage de la photo avec son masque (anticrénelé).
  for (let i = 0, j = 0; j < wmask.data.length; i += 4, j++) {
    const a = wmask.data[j] / 255;
    if (a > 0) for (let c = 0; c < 3; c++) scene.data[i + c] = scene.data[i + c] * (1 - a) + warped.data[i + c] * a;
  }
  // Reflet : tache claire sur la photo.
  if (kind === 'glare' || r() < 0.2) {
    const gx = corners[0].x + (corners[2].x - corners[0].x) * (0.2 + r() * 0.6);
    const gy = corners[0].y + (corners[2].y - corners[0].y) * (0.2 + r() * 0.6);
    const gr = pw * (0.1 + r() * 0.15);
    for (let y = Math.max(0, gy - gr * 2 | 0); y < Math.min(H, gy + gr * 2); y++) {
      for (let x = Math.max(0, gx - gr * 2 | 0); x < Math.min(W, gx + gr * 2); x++) {
        const j = y * W + x;
        const f = Math.exp(-((x - gx) ** 2 + (y - gy) ** 2) / (gr * gr)) * 0.9 * wmask.data[j] / 255;
        for (let c = 0; c < 3; c++) scene.data[j * 4 + c] += (255 - scene.data[j * 4 + c]) * f;
      }
    }
  }
  // Éclairage + bruit. La référence vide a été prise avec une exposition un
  // peu différente, et parfois un léger décalage (téléphone effleuré).
  const gx = (r() - 0.5) * 0.5, gy = (r() - 0.5) * 0.5, vig = 0.15 + r() * 0.2;
  light(scene, W, H, gx, gy, vig, 1, [1, 1, 1]);
  const refGain = 1 + (r() - 0.5) * 0.3;
  const refTint = [1 + (r() - 0.5) * 0.08, 1, 1 + (r() - 0.5) * 0.08];
  const emptyRGBA = copyMat(cv, holder);
  light(emptyRGBA, W, H, gx, gy, vig, refGain, refTint);
  if (kind === 'shift' && !process.env.NOSHIFT) {
    // Décalage entier de 2 à 4 px (copie en JS : pas d'appel OpenCV ici).
    const dx = 2 + Math.floor(r() * 3), dy = -(1 + Math.floor(r() * 3));
    const src = emptyRGBA.data.slice();
    const d = emptyRGBA.data;
    for (let y = 0; y < H; y++) {
      const sy = Math.min(H - 1, Math.max(0, y - dy));
      for (let x = 0; x < W; x++) {
        const sx = Math.min(W - 1, Math.max(0, x - dx));
        const i = (y * W + x) * 4, j = (sy * W + sx) * 4;
        d[i] = src[j]; d[i + 1] = src[j + 1]; d[i + 2] = src[j + 2];
      }
    }
  }
  noise(scene, 5, rng(seed * 13 + 5));
  noise(emptyRGBA, 5, rng(seed * 17 + 3));
  cv.GaussianBlur(scene, scene, new cv.Size(0, 0), 0.8);
  const empty = new cv.Mat();
  cv.cvtColor(emptyRGBA, empty, cv.COLOR_RGBA2GRAY);

  [photo, mask, holder, S, D, M, warped, wmask, emptyRGBA].forEach((x) => x.delete());
  return { img: scene, empty, corners, name: `${seed}-${kind}`, kind };
}

export const cornerError = (found, truth) => Math.max(...found.map((p, i) => Math.hypot(p.x - truth[i].x, p.y - truth[i].y)));
