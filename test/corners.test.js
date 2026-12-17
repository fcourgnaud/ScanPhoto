// Régression : la détection doit rester au pixel près sur des scènes
// réalistes du banc d'essai (bench/). Banc complet : node bench/run.mjs 80
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeScene, cornerError } from '../bench/scenes.js';
import { detectCorners, orderCorners, copyMat } from '../src/corners.js';

const require = createRequire(import.meta.url);
let cv;
before(async () => {
  cv = require('@techstark/opencv-js');
  if (cv instanceof Promise) cv = await cv;
  else if (!cv.Mat) await new Promise((r) => (cv.onRuntimeInitialized = r));
});

test('copyMat copie vraiment les pixels', () => {
  const a = new cv.Mat(4, 4, cv.CV_8UC1, new cv.Scalar(1));
  const b = copyMat(cv, a);
  b.data[0] = 9;
  assert.equal(a.data[0], 1);
  [a, b].forEach((m) => m.delete());
});

// Une scène de chaque type (bord blanc, photo sombre, reflet, ombre, petite,
// grande, coins arrondis, téléphone qui a bougé…).
for (const seed of [11, 12, 13, 15, 16, 17, 18, 19, 20]) {
  test(`banc d'essai, scène ${seed} : coins au pixel près, avec et sans référence`, () => {
    const sc = makeScene(cv, seed);
    for (const ref of [sc.empty, null]) {
      const r = detectCorners(cv, sc.img, ref);
      assert.ok(r, 'photo trouvée');
      const e = cornerError(orderCorners(r.corners), sc.corners);
      assert.ok(e < 4, `${sc.name} ${ref ? 'avec' : 'sans'} référence : ${e.toFixed(1)} px`);
    }
    sc.img.delete();
    sc.empty.delete();
  });
}
