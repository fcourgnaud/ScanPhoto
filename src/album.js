// Onglet Album : aperçu des pages et export prêt à imprimer, adapté à
// l'imprimeur choisi (ou composition par défaut).
import { layoutBook, BOOK_DEFAULTS } from './layout.js?v=20261218b';
import { PRINTERS, finalPageCount, toSpreads } from './printers.js?v=20261218b';
import { makePdf } from './pdf.js?v=20261218b';
import { makeZip } from './zip.js?v=20261218b';
import { listScans } from './store.js?v=20261218b';

const $ = (id) => document.getElementById(id);
const PRINT_DPI = 300;
const LOW_DPI = 200;   // en dessous : flou visible à l'impression
const OK_DPI = 250;

const KEY = 'scan-photo-book';
const opts = { ...BOOK_DEFAULTS, printer: 'defaut', bleedOn: true, formats: {} };
try { Object.assign(opts, JSON.parse(localStorage.getItem(KEY)) || {}); } catch {}
opts.formats ||= {};
if (!PRINTERS[opts.printer]) opts.printer = 'defaut';
// Ancien réglage (avant les imprimeurs) : format de la composition par défaut.
if (opts.format && !opts.formats.defaut) opts.formats.defaut = opts.format;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(opts)); } catch {} };

let scans = [];
let photos = [];        // [{ id, w, h }]
let thumbs = new Map(); // id -> ImageBitmap (petite)
let book = null;        // mise en page + pages blanches ajoutées

const printer = () => PRINTERS[opts.printer];
function currentFormat() {
  const p = printer();
  return p.formats.find((f) => f.id === opts.formats[opts.printer]) || p.formats[0];
}
function bleed() {
  const p = printer();
  return p.bleedOptional && !opts.bleedOn ? 0 : p.bleed;
}

function buildBook() {
  const p = printer();
  const f = currentFormat();
  const bk = layoutBook(photos, { ...opts, size: f, bleed: bleed(), safety: p.safety });
  const used = bk.pages.length;
  const total = photos.length ? finalPageCount(used, p) : 0;
  for (let i = used; i < total; i++) bk.pages.push({ slots: [], blank: true });
  bk.added = total - used;
  return bk;
}

// Dessine une page. pxPerMm : résolution. images : Map id -> image.
// (ox, oy) : décalage en pixels (pour placer la page dans une double page).
export function drawPage(ctx, page, bk, images, pxPerMm, ox = 0, oy = 0) {
  const { w, h } = bk.format;
  const b = bk.options.bleed;
  ctx.fillStyle = bk.options.background;
  ctx.fillRect(ox, oy, (w + 2 * b) * pxPerMm, (h + 2 * b) * pxPerMm);
  ctx.imageSmoothingQuality = 'high';
  for (const s of page?.slots || []) {
    const img = images.get(s.id);
    if (img) ctx.drawImage(img, ox + (s.x + b) * pxPerMm, oy + (s.y + b) * pxPerMm, s.w * pxPerMm, s.h * pxPerMm);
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

// Une "feuille" à exporter : une page, ou une double page [gauche, droite].
function sheets(bk) {
  if (printer().output !== 'spreads') return bk.pages.map((p) => [p]);
  return toSpreads(bk.pages.length).map(([l, r]) => [l === null ? null : bk.pages[l], r === null ? null : bk.pages[r]]);
}

// Taille d'une feuille en mm. Double page : les deux pages se touchent au
// pli, le fond perdu n'est que sur les bords extérieurs.
function sheetSize(sheet, bk) {
  const { w, h } = bk.format;
  const b = bk.options.bleed;
  return { w: sheet.length === 1 ? w + 2 * b : 2 * w + 2 * b, h: h + 2 * b };
}

function drawSheet(ctx, sheet, bk, images, px) {
  const { w, h } = bk.format;
  const b = bk.options.bleed;
  if (sheet.length === 1) return drawPage(ctx, sheet[0], bk, images, px);
  // Page de gauche : de 0 au pli ; page de droite : du pli au bord.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, (w + b) * px, (h + 2 * b) * px);
  ctx.clip();
  drawPage(ctx, sheet[0], bk, images, px, 0, 0);
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.rect((w + b) * px, 0, (w + b) * px, (h + 2 * b) * px);
  ctx.clip();
  drawPage(ctx, sheet[1], bk, images, px, w * px, 0);
  ctx.restore();
}

const mm = (v) => String(Math.round(v * 100) / 100).replace('.', ',');
const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

function render() {
  book = buildBook();
  const p = printer();
  const f = currentFormat();
  const grid = $('pages');
  grid.replaceChildren();
  grid.classList.toggle('spreads', p.output === 'spreads');
  const warnings = [];
  const b = book.options.bleed;
  const { w, h } = book.format;
  sheets(book).forEach((sheet, i) => {
    const fig = document.createElement('figure');
    const size = sheetSize(sheet, book);
    const px = (sheet.length === 1 ? 300 : 600) / size.w;
    const c = makeCanvas(size.w * px, size.h * px);
    const ctx = c.getContext('2d');
    drawSheet(ctx, sheet, book, thumbs, px);
    // Traits de coupe et de pli en aperçu (absents à l'export).
    ctx.strokeStyle = '#ff2e7e88';
    ctx.setLineDash([4, 3]);
    if (b) ctx.strokeRect(b * px, b * px, (size.w - 2 * b) * px, h * px);
    if (sheet.length === 2) {
      ctx.beginPath();
      ctx.moveTo((w + b) * px, 0);
      ctx.lineTo((w + b) * px, size.h * px);
      ctx.stroke();
    }
    const cap = document.createElement('figcaption');
    const nums = sheet.filter(Boolean).map((pg) => book.pages.indexOf(pg) + 1);
    cap.textContent = sheet.length === 1 ? `Page ${nums[0]}` : `Double page ${String(i + 1).padStart(2, '0')} (p. ${nums.join('-')})`;
    const dpis = sheet.flatMap((pg) => pg?.slots || []).map((s) => s.dpi);
    if (dpis.length) {
      const minDpi = Math.min(...dpis);
      if (minDpi < OK_DPI) warnings.push({ label: cap.textContent, dpi: minDpi });
      if (minDpi < LOW_DPI) fig.classList.add('low');
    }
    fig.append(c, cap);
    grid.append(fig);
  });

  const n = photos.length;
  $('album-summary').textContent = n
    ? `${plural(n, 'photo')} sur ${plural(book.pages.length, 'page')} · ${f.label}` +
      (b ? ` · fond perdu ${mm(b)} mm (trait rose = coupe)` : '') +
      (book.added ? ` · ${book.added} page${book.added > 1 ? 's blanches ajoutées' : ' blanche ajoutée'} pour respecter le nombre de pages demandé par l'imprimeur` : '')
    : 'Aucun scan : scanne ou importe des photos d\'abord.';

  const wl = $('album-warnings');
  wl.replaceChildren();
  if (warnings.length) {
    const li = document.createElement('li');
    li.textContent = 'Pour une impression nette il faut 250 à 300 dpi. Si des pages sont en dessous, mets plus de photos par page ou choisis un format plus petit.';
    wl.append(li);
    for (const wn of warnings) {
      const l = document.createElement('li');
      l.textContent = `${wn.label} : ${wn.dpi} dpi${wn.dpi < LOW_DPI ? ', risque de flou' : ', correct sans plus'}.`;
      wl.append(l);
    }
  }
  renderPrinterInfo();
  $('btn-pdf').hidden = !p.exports.includes('pdf');
  $('btn-jpg').hidden = !p.exports.includes('jpg');
  $('btn-jpg').textContent = p.output === 'spreads' ? 'Exporter les doubles pages (JPEG)' : 'Exporter en JPEG (une image par page)';
  $('btn-pdf').disabled = $('btn-jpg').disabled = !n;
}

function renderPrinterInfo() {
  const p = printer();
  const f = currentFormat();
  const box = $('printer-info');
  box.replaceChildren();
  const items = [...p.notes];
  if (f.verify || p.pages?.verify || p.bleedVerify) {
    items.push('Certaines valeurs de ce préréglage viennent des gabarits de l\'imprimeur et ne sont pas publiées : vérifie-les sur son site avant ta première commande.');
  }
  if (p.safety) items.push(`Marge minimale de ${mm(p.safety)} mm appliquée (zone de sécurité de l'imprimeur).`);
  for (const t of items) {
    const li = document.createElement('li');
    li.textContent = t;
    box.append(li);
  }
  for (const [href, text] of [[p.url, 'Page de l\'imprimeur'], [p.calculator, 'Calculateur de dimensions']]) {
    if (!href) continue;
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = text;
    li.append(a);
    box.append(li);
  }
  box.hidden = !box.children.length;
}

function fillFormats() {
  const sel = $('book-format');
  sel.replaceChildren(...printer().formats.map((f) => new Option(f.label + (f.verify ? ' (à vérifier)' : ''), f.id)));
  sel.value = currentFormat().id;
  $('bleed-row').hidden = !printer().bleedOptional;
}

function bindControls() {
  const pr = $('book-printer');
  pr.replaceChildren(...Object.entries(PRINTERS).map(([k, p]) => new Option(p.label, k)));
  pr.value = opts.printer;
  pr.addEventListener('change', () => {
    opts.printer = pr.value;
    save();
    fillFormats();
    render();
  });
  fillFormats();
  $('book-format').addEventListener('change', (e) => {
    opts.formats[opts.printer] = e.target.value;
    save();
    render();
  });
  const fields = {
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

async function renderSheetFull(sheet) {
  const pxPerMm = PRINT_DPI / 25.4;
  const images = new Map();
  for (const s of sheet.flatMap((pg) => pg?.slots || [])) {
    const scan = scans.find((x) => x.id === s.id);
    images.set(s.id, await createImageBitmap(scan.retouched));
  }
  const size = sheetSize(sheet, book);
  const c = makeCanvas(size.w * pxPerMm, size.h * pxPerMm);
  drawSheet(c.getContext('2d'), sheet, book, images, pxPerMm);
  images.forEach((im) => im.close());
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95));
  c.width = c.height = 0; // libère la mémoire tout de suite (iPhone)
  return { data: new Uint8Array(await blob.arrayBuffer()), size };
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
    const list = sheets(book);
    const out = [];
    for (let i = 0; i < list.length; i++) {
      msg.textContent = `Préparation ${i + 1} sur ${list.length} (300 dpi)…`;
      out.push(await renderSheetFull(list[i]));
    }
    const { w, h } = book.format;
    const b = book.options.bleed;
    const stamp = new Date().toISOString().slice(0, 10);
    const base = `album-${opts.printer}-${currentFormat().id}-${stamp}`;
    if (kind === 'pdf') {
      const parts = makePdf(out.map((o) => ({ jpeg: o.data, trimW: o.size.w - 2 * b, trimH: h, bleed: b })), { title: 'Album photo' });
      download(new Blob(parts, { type: 'application/pdf' }), base + '.pdf');
    } else {
      const spreads = printer().output === 'spreads';
      const files = out.map((o, i) => ({
        name: spreads ? `${String(i + 1).padStart(2, '0')}.jpg` : `page-${String(i + 1).padStart(3, '0')}.jpg`,
        data: o.data,
      }));
      download(new Blob([makeZip(files)], { type: 'application/zip' }), base + '.zip');
    }
    msg.textContent = `${plural(book.pages.length, 'page')} exportée${book.pages.length > 1 ? 's' : ''} pour ${printer().label}. ` +
      `Format fini ${mm(w / 10)} × ${mm(h / 10)} cm` + (b ? `, fond perdu ${mm(b)} mm.` : ', sans fond perdu.');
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
