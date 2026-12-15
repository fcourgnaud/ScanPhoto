import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeZip, crc32 } from '../src/zip.js';

test('crc32 connu', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('le zip produit est lisible', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zip-'));
  const p = join(dir, 't.zip');
  writeFileSync(p, makeZip([
    { name: 'retouchees/scan-0001.jpg', data: new Uint8Array([1, 2, 3]) },
    { name: 'originales/été.jpg', data: new TextEncoder().encode('bonjour') },
  ]));
  const out = execFileSync('python3', ['-c', 'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(z.namelist(), z.read(z.namelist()[1]))', p]).toString();
  assert.match(out, /été\.jpg/);
  assert.match(out, /bonjour/);
});
