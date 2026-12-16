import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measure, decide, saturate } from '../src/enhance.js';

const W = 300, H = 200;
// Image "naturelle" : dégradés doux et taches de couleur.
function natural({ tint = [0, 0, 0], contrast = 1, sat = 1, noise = 0, mono = false, seed = 1 } = {}) {
  const px = new Uint8ClampedArray(W * H * 4);
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      let r = 128 + 110 * Math.sin(x / 40) * Math.cos(y / 30);
      let g = 128 + 110 * Math.sin((x + y) / 50);
      let b = 128 + 110 * Math.cos(x / 35 - y / 45);
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      if (mono) r = g = b = l;
      [r, g, b] = [r, g, b].map((v) => l + (v - l) * sat);
      [r, g, b] = [r, g, b].map((v, c) => 128 + (v - 128) * contrast + tint[c]);
      const n = noise ? (rnd() + rnd() + rnd() - 1.5) * noise * 2 : 0;
      px[i] = r + n; px[i + 1] = g + n; px[i + 2] = b + n; px[i + 3] = 255;
    }
  }
  return px;
}
const analyse = (px) => decide(measure(px, W));

test('photo couleur normale : réglages modérés', () => {
  const { params, mono, faded } = analyse(natural({ sat: 0.5 }));
  assert.equal(mono, false);
  assert.equal(faded, false);
  assert.ok(params.saturation <= 1.1);
  assert.ok(params.denoise < 0.1);
});

test('noir et blanc légèrement sépia : ton conservé', () => {
  const { params, mono } = analyse(natural({ mono: true, tint: [18, 6, -14] }));
  assert.equal(mono, true);
  assert.ok(params.wb <= 0.2);
  assert.equal(params.saturation, 1);
});

test('couleurs passées, voilées, dominante magenta : ravivées', () => {
  const r = analyse(natural({ sat: 0.35, contrast: 0.55, tint: [20, -12, 14] }));
  assert.equal(r.mono, false);
  assert.equal(r.faded, true);
  assert.equal(r.params.levels, 1);
  assert.ok(r.params.saturation > 1.1);
  assert.ok(r.params.wb > 0.5);
});

test('photo granuleuse : débruitage et moins de netteté', () => {
  const clean = analyse(natural({ sat: 0.5 })).params;
  const grainy = analyse(natural({ sat: 0.5, noise: 12 })).params;
  assert.ok(grainy.denoise > 0.3, `débruitage ${grainy.denoise}`);
  assert.ok(grainy.sharpen < clean.sharpen);
});

test('saturation : 1 ne change rien, 0 donne du gris', () => {
  const px = natural();
  const copy = px.slice();
  saturate(copy, 1);
  assert.deepEqual(copy, px);
  saturate(copy, 0);
  assert.ok(Math.abs(copy[0] - copy[1]) <= 1 && Math.abs(copy[1] - copy[2]) <= 1);
});
