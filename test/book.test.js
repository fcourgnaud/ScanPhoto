import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compositions, layoutPage, layoutBook, FORMATS } from '../src/layout.js';
import { makePdf, jpegInfo } from '../src/pdf.js';

const box = { x: 15, y: 15, w: 270, h: 270 };
const inside = (s, b) => s.x >= b.x - 1e-6 && s.y >= b.y - 1e-6 && s.x + s.w <= b.x + b.w + 1e-6 && s.y + s.h <= b.y + b.h + 1e-6;
const overlap = (a, b) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;

test('compositions', () => {
  assert.equal(compositions(3).length, 4);
  assert.equal(compositions(4).length, 8);
});

for (const [name, ratios] of [
  ['1 paysage', [1.5]],
  ['2 paysages', [1.5, 1.5]],
  ['paysage + portrait', [1.5, 0.67]],
  ['3 mélangées', [1.5, 0.67, 1.33]],
  ['4 paysages', [1.5, 1.5, 1.4, 1.5]],
]) {
  test(`page : ${name} — dans la marge, sans chevauchement, proportions gardées`, () => {
    const { slots } = layoutPage(ratios, box, 6);
    assert.equal(slots.length, ratios.length);
    slots.forEach((s, i) => {
      assert.ok(inside(s, box), JSON.stringify(s));
      assert.ok(Math.abs(s.w / s.h - ratios[i]) < 1e-6, 'proportions');
      for (const t of slots.slice(i + 1)) assert.ok(!overlap(s, t), 'chevauchement');
    });
  });
}

test('2 paysages sur page carrée : l\'un au-dessus de l\'autre', () => {
  const { slots } = layoutPage([1.5, 1.5], box, 6);
  assert.ok(slots[1].y > slots[0].y + slots[0].h - 1e-6);
});

test('2 portraits sur page carrée : côte à côte', () => {
  const { slots } = layoutPage([0.67, 0.67], box, 6);
  assert.ok(slots[1].x > slots[0].x + slots[0].w - 1e-6);
});

test('livre : toutes les photos placées une fois, dans l\'ordre', () => {
  const photos = Array.from({ length: 11 }, (_, i) => ({ id: i + 1, w: i % 3 ? 1800 : 1200, h: i % 3 ? 1200 : 1800 }));
  for (const format of Object.keys(FORMATS)) {
    for (const perPage of [1, 2, 3, 4]) {
      const book = layoutBook(photos, { format, perPage });
      const ids = book.pages.flatMap((p) => p.slots.map((s) => s.id));
      assert.deepEqual(ids, photos.map((p) => p.id), `${format} ${perPage}`);
      for (const p of book.pages) assert.ok(p.slots.length >= 1 && p.slots.length <= 4);
    }
  }
});

test('dpi : un scan 10×15 de 1800 px sur une page entière 30×30 est signalé bas', () => {
  const book = layoutBook([{ id: 1, w: 1800, h: 1200 }], { format: 'carre-30', perPage: 1 });
  const dpi = book.pages[0].slots[0].dpi;
  assert.ok(dpi < 200 && dpi > 150, `dpi ${dpi}`);
});

test('PDF valide avec fond perdu et format exact', () => {
  // Petit JPEG fabriqué par ffmpeg.
  const dir = mkdtempSync(join(tmpdir(), 'pdf-'));
  const jpgPath = join(dir, 'p.jpg');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=360x360', '-frames:v', '1', jpgPath]);
  const jpeg = new Uint8Array(execFileSync('cat', [jpgPath]));
  assert.deepEqual(jpegInfo(jpeg).width, 360);
  const parts = makePdf([
    { jpeg, trimW: 300, trimH: 300, bleed: 3 },
    { jpeg, trimW: 300, trimH: 300, bleed: 3 },
  ], { title: 'Test' });
  const pdfPath = join(dir, 'livre.pdf');
  writeFileSync(pdfPath, Buffer.concat(parts.map((p) => Buffer.from(p))));
  const out = execFileSync('python3', ['-c', `
import sys, pypdf
r = pypdf.PdfReader(sys.argv[1], strict=True)
p = r.pages[0]
print(len(r.pages), [round(float(v)/72*25.4, 2) for v in p.mediabox], [round(float(v)/72*25.4, 2) for v in p.trimbox])
`, pdfPath]).toString();
  assert.match(out, /^2 \[0\.0, 0\.0, 306\.0, 306\.0\] \[3\.0, 3\.0, 303\.0, 303\.0\]/);
  execFileSync('pdfinfo', [pdfPath]);
});
