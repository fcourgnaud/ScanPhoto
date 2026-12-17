// node bench/run.mjs [nombre] : mesure la détection des coins.
import { createRequire } from 'node:module';
import { makeScene, cornerError } from './scenes.js';
import { findByDifference, findPhotoCorners, orderCorners } from '../src/retouch.js';
import { detectCorners, orderCorners as order2 } from '../src/corners.js';
const require = createRequire(import.meta.url);
let cv = require('@techstark/opencv-js');
if (cv instanceof Promise) cv = await cv; else if (!cv.Mat) await new Promise((r) => (cv.onRuntimeInitialized = r));
const N = Number(process.argv[2] || 60);
const stats = {};
const add = (k, e) => { (stats[k] ||= []).push(e); };
const t0 = Date.now();
for (let s = 1; s <= N; s++) {
  const sc = makeScene(cv, s);
  const methods = process.env.OLD ? [['ancien référence', () => findByDifference(cv, sc.img, sc.empty)], ['ancien contours', () => findPhotoCorners(cv, sc.img)]] : [];
  methods.push(['nouveau avec réf', () => detectCorners(cv, sc.img, sc.empty)?.corners], ['nouveau sans réf', () => detectCorners(cv, sc.img, null)?.corners]);
  for (const [label, fn] of methods) {
    const t1 = performance.now(); const f = fn(); add('temps ' + label, performance.now() - t1);
    const e = f ? cornerError(order2(f), sc.corners) : Infinity;
    add(label, e);
    add(label + ' / ' + sc.kind, e);
    if (process.env.V && e > 10) console.log(label, sc.name, f ? e.toFixed(1) : 'rien');
  }
  sc.img.delete(); sc.empty.delete();
}
const pct = (a, q) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(q * b.length))]; };
for (const [k, a] of Object.entries(stats).sort()) {
  const ok = a.filter((e) => e <= 6).length;
  console.log(`${k.padEnd(28)} réussite (≤6 px) ${String(Math.round(100 * ok / a.length)).padStart(3)} %  médiane ${pct(a, 0.5).toFixed(1).padStart(6)} px  pire ${(Number.isFinite(Math.max(...a)) ? Math.max(...a).toFixed(0) : '∞').padStart(5)}`);
}
console.log(`(${N} scènes 2000×1500, ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
