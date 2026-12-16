// Onglet Album : aperçu des pages et export PDF / JPEG prêts à imprimer.
import { layoutBook, FORMATS, BOOK_DEFAULTS } from './layout.js';
import { makePdf } from './pdf.js';
import { makeZip } from './zip.js';
import { listScans } from './store.js';

const $ = (id) => document.getElementById(id);
const PRINT_DPI = 300;
const LOW_DPI = 200;   // en dessous : flou visible à l'impression
const OK_DPI = 250;

const KEY = 'scan-photo-book';
const opts = { ...BOOK_DEFAULTS, bleedOn: true };
try { Object.assign(opts, JSON.parse(localStorage.getItem(KEY)) || {}); } catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(opts)); } catch {} };

let scans = [];
let photos = [];       // [{ id, w, h }]
let thumbs = new Map(); // id -> ImageBitmap (petite)
let book = null;

const bookOptions = () => ({ ...opts, bleed: opts.bleedOn ? opts.bleed || 3 : 0 });

// Dessine une page. pxPerMm : résolution. images : Map id -> image.
export function drawPage(ctx, page, bk, images, pxPerMm) {
  const { w, h } = bk.format;
  const b = bk.options.bleed;
  ctx.fillStyle = bk.options.background;
  ctx.fillRect(0, 0, (w + 2 * b) * pxPerMm, (h + 2 * b) * pxPerMm);
  ctx.imageSmoothingQuality = 'high';
  for (const s of page.slots) {
    const img = images.get(s.id);
    if (img) ctx.drawImage(img, (s.x + b) * pxPerMm, (s.y + b) * pxPerMm, s.w * pxPerMm, s.h * pxPerMm);
  }
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.round(w);
  c.height = Math.round(h);
  return c;
}

async function loadScans() {
  scans = await listScans();
  thumbs.forEach((t) => t.close?.());
  thumbs = new Map();
  photos = [];
  for (const s of scans) {
    const full = await createImageBitmap(s.retouched);
    photos.push({ id: s.id, w: full.width, h: full.height });
    const k = Math.min(1, 500 / Math.max(full.width, full.height));
    thumbs.set(s.id, await createImageBitmap(full, { resizeWidth: Math.round(full.width * k), resizeHeight: Math.round(full.height * k), resizeQuality: 'medium' }));
    full.close();
  }
}

function render() {
  book = layoutBook(photos, bookOptions());
  const grid = $('pages');
  grid.replaceChildren();
  const warnings = [];
  const { w, h } = book.format;
  const b = book.options.bleed;
  const px = 300 / (w + 2 * b); // aperçu ~300 px de large
  book.pages.forEach((page, i) => {
    const fig = document.createElement('figure');
    const c = makeCanvas((w + 2 * b) * px, (h + 2 * b) * px);
    drawPage(c.getContext('2d'), page, book, thumbs, px);
    // Trait de coupe en aperçu (n'apparaît pas à l'export).
    if (b) {
      const ctx = c.getContext('2d');
      ctx.strokeStyle = '#ff2e7e88';
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(b * px, b * px, w * px, h * px);
    }
    const cap = document.createElement('figcaption');
    cap.textContent = `Page ${i + 1}`;
    const minDpi = Math.min(...page.slots.map((s) => s.dpi));
    if (minDpi < OK_DPI) warnings.push({ page: i + 1, dpi: minDpi });
    if (minDpi < LOW_DPI) fig.classList.add('low');
    fig.append(c, cap);
    grid.append(fig);
  });
  const n = photos.length;
  $('album-summary').textContent = n
    ? `${n} photo${n > 1 ? 's' : ''} sur ${book.pages.length} page${book.pages.length > 1 ? 's' : ''} · ${FORMATS[opts.format].label}` +
      (b ? ` · fond perdu ${b} mm (trait rose = coupe)` : '')
    : 'Aucun scan : scanne ou importe des photos d\'abord.';
  const wl = $('album-warnings');
  wl.replaceChildren();
  if (warnings.length) {
    const li = document.createElement('li');
    li.textContent = `Pour une impression nette il faut 250 à 300 dpi. Si des pages sont en dessous, mets plus de photos par page ou choisis un format plus petit.`;
    wl.append(li);
  }
  for (const wn of warnings) {
    const li = document.createElement('li');
    li.textContent = `Page ${wn.page} : ${wn.dpi} dpi${wn.dpi < LOW_DPI ? ', risque de flou' : ', correct sans plus'}.`;
    wl.append(li);
  }
  $('btn-pdf').disabled = $('btn-jpg').disabled = !n;
}

function bindControls() {
  const fmt = $('book-format');
  fmt.replaceChildren(...Object.entries(FORMATS).map(([k, f]) => new Option(f.label, k)));
  const fields = {
    'book-format': ['format', (v) => v],
    'book-per': ['perPage', Number],
    'book-margin': ['margin', Number],
    'book-gap': ['gap', Number],
    'book-bg': ['background', (v) => v],
  };
  for (const [id, [key, conv]] of Object.entries(fields)) {
    const el = $(id);
    el.value = opts[key];
    const out = $('o-' + id);
    if (out) out.textContent = `${opts[key]} mm`;
    el.addEventListener('input', () => {
      opts[key] = conv(el.value);
      if (out) out.textContent = `${opts[key]} mm`;
      save();
      render();
    });
  }
  const bl = $('book-bleed');
  bl.checked = opts.bleedOn;
  bl.addEventListener('change', () => {
    opts.bleedOn = bl.checked;
    save();
    render();
  });
}

async function renderFull(page, progress) {
  const { w, h } = book.format;
  const b = book.options.bleed;
  const pxPerMm = PRINT_DPI / 25.4;
  const images = new Map();
  for (const s of page.slots) {
    const scan = scans.find((x) => x.id === s.id);
    images.set(s.id, await createImageBitmap(scan.retouched));
  }
  const c = makeCanvas((w + 2 * b) * pxPerMm, (h + 2 * b) * pxPerMm);
  drawPage(c.getContext('2d'), page, book, images, pxPerMm);
  images.forEach((im) => im.close());
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
  c.width = c.height = 0; // libère la mémoire tout de suite (iPhone)
  progress?.();
  return new Uint8Array(await blob.arrayBuffer());
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

async function exportBook(kind) {
  const msg = $('album-msg');
  const btns = [$('btn-pdf'), $('btn-jpg')];
  btns.forEach((x) => (x.disabled = true));
  try {
    const total = book.pages.length;
    const jpegs = [];
    for (let i = 0; i < total; i++) {
      msg.textContent = `Préparation de la page ${i + 1} sur ${total} (300 dpi)…`;
      jpegs.push(await renderFull(book.pages[i]));
    }
    const { w, h } = book.format;
    const stamp = new Date().toISOString().slice(0, 10);
    if (kind === 'pdf') {
      const parts = makePdf(jpegs.map((jpeg) => ({ jpeg, trimW: w, trimH: h, bleed: book.options.bleed })), { title: 'Album photo' });
      download(new Blob(parts, { type: 'application/pdf' }), `album-${opts.format}-${stamp}.pdf`);
    } else {
      const files = jpegs.map((data, i) => ({ name: `album/page-${String(i + 1).padStart(3, '0')}.jpg`, data }));
      download(new Blob([makeZip(files)], { type: 'application/zip' }), `album-${opts.format}-${stamp}.zip`);
    }
    msg.textContent = `${total} pages exportées. Format fini ${w / 10} × ${h / 10} cm` +
      (book.options.bleed ? `, avec ${book.options.bleed} mm de fond perdu.` : ', sans fond perdu.');
  } catch (e) {
    msg.textContent = 'Export impossible : ' + e.message;
  } finally {
    btns.forEach((x) => (x.disabled = !photos.length));
  }
}

let bound = false;
export async function openAlbum() {
  if (!bound) {
    bindControls();
    $('btn-pdf').addEventListener('click', () => exportBook('pdf'));
    $('btn-jpg').addEventListener('click', () => exportBook('jpg'));
    $('btn-close-album').addEventListener('click', () => $('album').close());
    bound = true;
  }
  $('album-msg').textContent = 'Chargement des scans…';
  $('album').showModal();
  await loadScans();
  $('album-msg').textContent = '';
  render();
}
