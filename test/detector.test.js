import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SceneWatcher, STATES, diff } from '../src/detector.js';

const N = 64 * 48;

function plain(v) {
  return new Uint8Array(N).fill(v);
}
// "Photo" : un motif propre à chaque seed, sur fond du réceptacle.
function photo(seed, brightness = 0) {
  const f = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const x = i % 64, y = Math.floor(i / 64);
    const inside = x > 10 && x < 54 && y > 8 && y < 40;
    const v = inside ? 40 + ((x * seed + y * (seed + 3)) % 9) * 22 : 200;
    f[i] = Math.max(0, Math.min(255, v + brightness));
  }
  return f;
}
function noisy(frame, amp = 2, seed = 1) {
  let s = seed;
  return frame.map((v) => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return Math.max(0, Math.min(255, v + ((s % (2 * amp + 1)) - amp)));
  });
}

// Fait tourner le détecteur sur une scène fixe pendant `ms`, à 10 images/s.
function run(w, frameFn, ms, t0) {
  const out = [];
  for (let t = t0; t < t0 + ms; t += 100) {
    const r = w.update(frameFn(t), t);
    out.push(r);
    if (r.state === STATES.CAPTURE) w.markCaptured(frameFn(t));
  }
  return out;
}
const captures = (rs) => rs.filter((r) => r.state === STATES.CAPTURE).length;

test('diff ignore un changement global de luminosité', () => {
  assert.ok(diff(photo(3), photo(3, 25)) < 1);
  assert.ok(diff(photo(3), photo(7)) > 12);
});

test('sans calibration, aucune capture', () => {
  const w = new SceneWatcher();
  const rs = run(w, () => photo(3), 3000, 0);
  assert.equal(captures(rs), 0);
  assert.equal(rs.at(-1).state, STATES.CALIBRATION);
});

test('boucle complète : vide, photo A, main, photo B, retrait', () => {
  const w = new SceneWatcher();
  const empty = plain(200);
  w.setEmptyReference(empty);
  let t = 0;
  let rs = run(w, (k) => noisy(empty, 2, k), 2000, t); t += 2000;
  assert.equal(captures(rs), 0, 'réceptacle vide : rien');

  rs = run(w, (k) => noisy(photo(3), 2, k), 3000, t); t += 3000;
  assert.equal(captures(rs), 1, 'photo A capturée une seule fois');
  assert.equal(rs.at(-1).state, STATES.DONE);

  // La main passe : grand mouvement image après image.
  rs = run(w, (k) => photo(k / 100 + 11), 800, t); t += 800;
  assert.equal(captures(rs), 0, 'pas de capture pendant le mouvement');

  rs = run(w, (k) => noisy(photo(7), 2, k), 3000, t); t += 3000;
  assert.equal(captures(rs), 1, 'photo B capturée');

  rs = run(w, (k) => noisy(empty, 2, k), 2000, t); t += 2000;
  assert.equal(captures(rs), 0, 'retrait : pas de capture du réceptacle vide');
  assert.equal(rs.at(-1).state, STATES.EMPTY);
});

test('reposer la même photo ne crée pas de doublon', () => {
  const w = new SceneWatcher();
  const empty = plain(200);
  w.setEmptyReference(empty);
  let t = 0;
  assert.equal(captures(run(w, () => photo(5), 2000, t)), 1); t += 2000;
  run(w, () => empty, 1000, t); t += 1000;
  assert.equal(captures(run(w, () => photo(5, 10), 2000, t)), 0);
});

test('attend la durée de stabilité avant de capturer', () => {
  const w = new SceneWatcher({ stableMs: 1500 });
  w.setEmptyReference(plain(200));
  const rs = run(w, () => photo(4), 1400, 0);
  assert.equal(captures(rs), 0);
  assert.equal(rs.at(-1).state, STATES.SETTLING);
  assert.equal(captures(run(w, () => photo(4), 300, 1400)), 1);
});

// Petite photo (9×13 vue à 23 cm : ~16 % de l'image) sur fond noir.
function smallPhoto(seed) {
  const f = new Uint8Array(N).fill(25);
  for (let y = 18; y < 33; y++) {
    for (let x = 22; x < 42; x++) f[y * 64 + x] = 60 + ((x * seed + y * (seed + 5)) % 7) * 28;
  }
  return f;
}

test('échange de deux petites photos : chacune est prise une fois', () => {
  const w = new SceneWatcher();
  w.setEmptyReference(plain(25));
  let t = 0;
  let rs = run(w, (k) => noisy(plain(25), 2, k), 1500, t); t += 1500;
  assert.equal(captures(rs), 0);
  rs = run(w, (k) => noisy(smallPhoto(3), 2, k), 2500, t); t += 2500;
  assert.equal(captures(rs), 1, 'petite photo A');
  rs = run(w, (k) => smallPhoto(k / 100 + 20), 600, t); t += 600; // main
  rs = run(w, (k) => noisy(smallPhoto(8), 2, k), 2500, t); t += 2500;
  assert.equal(captures(rs), 1, 'petite photo B');
  rs = run(w, (k) => noisy(plain(25), 2, k), 2000, t);
  assert.equal(captures(rs), 0);
});
