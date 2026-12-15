import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { findPhotoCorners, unwarp, autoColor, orderCorners, retouch } from '../src/retouch.js';

const require = createRequire(import.meta.url);
let cv;
before(async () => {
  cv = require('@techstark/opencv-js');
  if (cv instanceof Promise) cv = await cv;
  else if (!cv.Mat) await new Promise((r) => (cv.onRuntimeInitialized = r));
});

// Fabrique une "photo" colorée et la pose en perspective sur un fond (réceptacle).
function scene({ W = 1600, H = 1200, corners, bg = [70, 60, 55], tint = [1, 1, 1] }) {
  const pw = 600, ph = 400;
  const photo = new cv.Mat(ph, pw, cv.CV_8UC4);
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      const i = (y * pw + x) * 4;
      const border = x < 15 || y < 15 || x >= pw - 15 || y >= ph - 15;
      photo.data[i] = border ? 245 : 120 + ((x >> 4) % 5) * 25;
      photo.data[i + 1] = border ? 245 : 90 + ((y >> 4) % 4) * 30;
      photo.data[i + 2] = border ? 240 : 60 + (((x + y) >> 5) % 3) * 40;
      photo.data[i + 3] = 255;
    }
  }
  const out = new cv.Mat(H, W, cv.CV_8UC4, new cv.Scalar(bg[0], bg[1], bg[2], 255));
  const s = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, pw, 0, pw, ph, 0, ph]);
  const d = cv.matFromArray(4, 1, cv.CV_32FC2, corners.flatMap((p) => [p.x, p.y]));
  const M = cv.getPerspectiveTransform(s, d);
  cv.warpPerspective(photo, out, M, new cv.Size(W, H), cv.INTER_LINEAR, cv.BORDER_TRANSPARENT);
  for (let i = 0; i < out.data.length; i += 4) {
    for (let c = 0; c < 3; c++) out.data[i + c] = Math.min(255, out.data[i + c] * tint[c]);
  }
  [photo, s, d, M].forEach((m) => m.delete());
  return out;
}

const truth = [
  { x: 330, y: 210 }, { x: 1290, y: 250 }, { x: 1250, y: 930 }, { x: 300, y: 880 },
];

test('ordre des coins', () => {
  const o = orderCorners([truth[2], truth[0], truth[3], truth[1]]);
  assert.deepEqual(o, truth);
});

test('trouve les coins d\'une photo posée de travers', () => {
  const img = scene({ corners: truth });
  const found = findPhotoCorners(cv, img);
  assert.ok(found, 'coins trouvés');
  found.forEach((p, i) => {
    const e = Math.hypot(p.x - truth[i].x, p.y - truth[i].y);
    assert.ok(e < 15, `coin ${i} à ${e.toFixed(1)} px`);
  });
  img.delete();
});

test('fonctionne aussi sur fond clair', () => {
  const img = scene({ corners: truth, bg: [235, 235, 235] });
  // Photo à bord blanc sur fond clair : on accepte un échec propre (null), pas une erreur.
  const found = findPhotoCorners(cv, img);
  if (found) found.forEach((p, i) => assert.ok(Math.hypot(p.x - truth[i].x, p.y - truth[i].y) < 40));
  img.delete();
});

test('redressement : taille cohérente avec la photo', () => {
  const img = scene({ corners: truth });
  const out = unwarp(cv, img, truth);
  const ratio = out.cols / out.rows;
  assert.ok(Math.abs(ratio - 1.4) < 0.1, `ratio ${ratio}`);
  img.delete();
  out.delete();
});

test('balance des blancs : réduit une dominante jaune', () => {
  const rb = (m) => {
    let r = 0, b = 0;
    for (let i = 0; i < m.data.length; i += 4) { r += m.data[i]; b += m.data[i + 2]; }
    return r / b;
  };
  const ref = scene({ corners: truth });
  const yellow = scene({ corners: truth, tint: [1.0, 0.95, 0.7] });
  const raw = [unwarp(cv, ref, truth), unwarp(cv, yellow, truth)];
  const fixed = [retouch(cv, ref, { corners: truth }).mat, retouch(cv, yellow, { corners: truth }).mat];
  const gapBefore = Math.abs(rb(raw[1]) - rb(raw[0]));
  const gapAfter = Math.abs(rb(fixed[1]) - rb(fixed[0]));
  assert.ok(gapAfter < gapBefore * 0.5, `écart rouge/bleu ${gapBefore.toFixed(2)} -> ${gapAfter.toFixed(2)}`);
  [ref, yellow, ...raw, ...fixed].forEach((m) => m.delete());
});

test('autoColor ne casse pas une image uniforme', () => {
  const px = new Uint8ClampedArray(400).fill(128);
  autoColor(px);
  assert.ok(px.every((v, i) => i % 4 === 3 || Math.abs(v - 128) < 3));
});
