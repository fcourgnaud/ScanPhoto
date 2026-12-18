import { SceneWatcher, STATES, DEFAULTS, rgbaToGray } from './detector.js?v=20261218c';
import { retouch } from './retouch.js?v=20261218c';
import { addScan, listScans, deleteScan, clearScans, putScan } from './store.js?v=20261218c';
import { MANUAL_DEFAULTS } from './enhance.js?v=20261218c';
import { makeZip } from './zip.js?v=20261218c';
import { openAlbum } from './album.js?v=20261218c';

const $ = (id) => document.getElementById(id);
const video = $('video');

// ---------- Réglages (gardés dans le navigateur) ----------
const SETTINGS_KEY = 'scan-photo-settings-v2'; // v2 : nouveaux seuils (mesure par cases)
const settings = {
  ...DEFAULTS,
  sound: true,
  retouchOn: true,
  retouchMode: 'auto',
  ...Object.fromEntries(Object.entries(MANUAL_DEFAULTS).map(([k, v]) => ['m_' + k, v])),
  showDebug: false,
  ...safeParse(localStorage.getItem(SETTINGS_KEY)),
};
function safeParse(s) {
  try { return JSON.parse(s) || {}; } catch { return {}; }
}
function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
}

const watcher = new SceneWatcher(settings);

// ---------- OpenCV (chargé en arrière-plan) ----------
let cvPromise = null;
function loadCv() {
  if (cvPromise) return cvPromise;
  cvPromise = (async () => {
    const el = $('cv-script');
    while (!window.cv) {
      await new Promise((r) => setTimeout(r, 100));
      if (el.dataset.failed) throw new Error('OpenCV introuvable');
    }
    let cv = window.cv;
    if (cv instanceof Promise) cv = await cv;
    if (!cv.Mat) await new Promise((r) => (cv.onRuntimeInitialized = r));
    // Le module OpenCV a une méthode then() : on l'emballe, sinon `await`
    // le prend pour une promesse et boucle à l'infini.
    return { cv };
  })();
  return cvPromise; // résout vers { cv }, jamais vers cv directement
}
$('cv-script').addEventListener('error', (e) => (e.target.dataset.failed = '1'));

// ---------- Caméra ----------
let stream = null;
let imageCapture = null;
let paused = false;
let busy = false;

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Ce navigateur ne donne pas accès à la caméra. Il faut ouvrir la page en https, dans Safari ou Chrome.");
  }
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 4096 },
      height: { ideal: 3072 },
      aspectRatio: { ideal: 4 / 3 }, // 4:3 = tout le capteur, champ le plus large
    },
  });
  video.srcObject = stream;
  await video.play();
  const track = stream.getVideoTracks()[0];
  if ('ImageCapture' in window) {
    try { imageCapture = new ImageCapture(track); } catch { imageCapture = null; }
  }
  // Mise au point et exposition continues si le téléphone le permet.
  try {
    const caps = track.getCapabilities?.() || {};
    const adv = {};
    if (caps.focusMode?.includes('continuous')) adv.focusMode = 'continuous';
    if (caps.exposureMode?.includes('continuous')) adv.exposureMode = 'continuous';
    if (Object.keys(adv).length) await track.applyConstraints({ advanced: [adv] });
  } catch {}
  keepAwake();
}

let wakeLock = null;
async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && stream) keepAwake();
});

// ---------- Petite image pour la détection ----------
const small = document.createElement('canvas');
small.width = 64;
small.height = 48;
const smallCtx = small.getContext('2d', { willReadFrequently: true });

function grabSmall() {
  smallCtx.drawImage(video, 0, 0, small.width, small.height);
  return rgbaToGray(smallCtx.getImageData(0, 0, small.width, small.height).data);
}

// ---------- Boucle de détection (≈ 10 images/s) ----------
const LABELS = {
  [STATES.CALIBRATION]: 'Réceptacle vide ? Touche « Réceptacle vide »',
  [STATES.EMPTY]: 'Pose une photo',
  [STATES.MOTION]: 'Mouvement…',
  [STATES.SETTLING]: 'Ne bouge plus…',
  [STATES.CAPTURE]: 'Prise !',
  [STATES.DONE]: 'Photo prise. Change de photo',
};

function loop() {
  setTimeout(loop, 100);
  if (!stream || paused || busy || video.readyState < 2) return;
  const frame = grabSmall();
  const r = watcher.update(frame, performance.now());
  setStatus(LABELS[r.state], r.state);
  showProgress(r.state === STATES.SETTLING ? r.progress : null);
  if (settings.showDebug) {
    $('m-motion').textContent = fmt(r.motion);
    $('m-presence').textContent = fmt(r.presence);
    $('m-change').textContent = fmt(r.change);
  }
  if (r.state === STATES.CAPTURE) capture(frame);
}
const fmt = (v) => (Number.isFinite(v) ? v.toFixed(1) : '–');

function setStatus(text, state = '') {
  const el = $('status');
  el.textContent = text;
  el.dataset.state = state;
}

function showProgress(p) {
  const ring = $('ring');
  ring.hidden = p === null;
  if (p !== null) $('ring-bar').style.strokeDashoffset = String(276.5 * (1 - p));
}

// ---------- Capture ----------
async function grabFull() {
  if (imageCapture) {
    try {
      const blob = await imageCapture.takePhoto();
      return await createImageBitmap(blob);
    } catch {
      // Certains téléphones refusent : on prend l'image vidéo.
    }
  }
  const c = document.createElement('canvas');
  c.width = video.videoWidth;
  c.height = video.videoHeight;
  c.getContext('2d').drawImage(video, 0, 0);
  return c;
}

async function capture(frame) {
  busy = true;
  watcher.markCaptured(frame);
  flash();
  try {
    const img = await grabFull();
    await processImage(img);
  } catch (e) {
    console.error(e);
    setStatus('Erreur pendant la prise : ' + e.message, 'error');
  } finally {
    busy = false;
  }
}

// Réglages de retouche actuels.
function retouchOptions() {
  const params = {};
  for (const k of Object.keys(MANUAL_DEFAULTS)) params[k] = settings['m_' + k];
  return { mode: settings.retouchMode, params };
}

// Retouche un canvas. extra : { emptyRef, corners }. Renvoie
// { blob, found, corners, params, why } ou null si la retouche échoue.
async function runRetouch(canvas, extra = {}) {
  const { cv } = await loadCv();
  const w = canvas.width, h = canvas.height;
  const src = cv.matFromImageData(canvas.getContext('2d').getImageData(0, 0, w, h));
  // Réceptacle vide en couleur : la détection compare les 3 couleurs.
  let emptyMat = null;
  const ref = extra.emptyRef;
  if (ref && Math.abs(ref.width / ref.height - w / h) < 0.01) {
    emptyMat = cv.matFromImageData(ref.getContext('2d').getImageData(0, 0, ref.width, ref.height));
  }
  try {
    const res = retouch(cv, src, { emptyRef: emptyMat, corners: extra.corners, ...retouchOptions() });
    const out = document.createElement('canvas');
    out.width = res.mat.cols;
    out.height = res.mat.rows;
    out.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(res.mat.data), res.mat.cols, res.mat.rows), 0, 0);
    res.mat.delete();
    return { blob: await toJpeg(out, 0.92), found: res.found, corners: res.corners, method: res.method, params: res.params, why: res.why, usedRef: !!emptyMat, score: res.score };
  } finally {
    src.delete();
    emptyMat?.delete();
  }
}

async function blobToCanvas(blob) {
  const img = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0);
  img.close();
  return c;
}

async function processImage(img) {
  setStatus('Retouche…', 'work');
  // On limite la taille pour garder la retouche rapide sur téléphone.
  const maxSide = 3600;
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale);
  const h = Math.round(img.height * scale);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, w, h);
  const original = await toJpeg(c, 0.92);

  const scan = { createdAt: Date.now(), original, retouched: original, found: false, w, h, corners: null, params: null, why: [] };
  if (settings.retouchOn) {
    try {
      const r = await runRetouch(c, { emptyRef });
      Object.assign(scan, { retouched: r.blob, found: r.found, corners: r.corners, method: r.method, score: r.score, params: r.params, why: r.why });
      // Diagnostic : image du réceptacle vide utilisée (ou pourquoi elle ne l'a pas été).
      scan.refNote = !emptyRef ? 'pas de calibration' : r.usedRef ? 'utilisée' : 'ignorée : cadrage différent (' +
        `${emptyRef.width}×${emptyRef.height} contre ${w}×${h})`;
      if (emptyRef) scan.emptyRef = await toJpeg(emptyRef, 0.85);
    } catch (e) {
      console.error('Retouche impossible', e);
    }
  }
  await addScan(scan);
  await refreshCount();
  if (settings.sound) beep();
  const note = scan.why.length ? ` (${scan.why.join(', ')})` : '';
  setStatus(scan.found || !settings.retouchOn ? 'Enregistrée' + note + '. Change de photo' : 'Enregistrée (bords non trouvés)', 'done');
  showAutoInfo(scan);
}

// Résumé lisible des réglages appliqués à un scan.
function describe(scan) {
  if (!scan.params) return 'Pas de retouche des couleurs.';
  const p = scan.params;
  const pc = (v) => `${Math.round(v * 100)} %`;
  const parts = [`balance des blancs ${pc(p.wb)}`, `contraste ${pc(p.levels)}`, `saturation ${pc(p.saturation)}`,
    `netteté ${pc(p.sharpen)}`, `débruitage ${pc(p.denoise)}`];
  return (scan.why?.length ? scan.why.join(', ') + '. ' : '') + 'Réglages : ' + parts.join(', ') + '.';
}

function showAutoInfo(scan) {
  $('auto-info').textContent = scan ? 'Dernier scan : ' + describe(scan) : '';
}

function toJpeg(canvas, q) {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', q));
}

function flash() {
  const f = $('flash');
  f.classList.remove('on');
  void f.offsetWidth;
  f.classList.add('on');
}

let audioCtx = null;
function beep() {
  try {
    audioCtx ||= new AudioContext();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.frequency.value = 1320;
    g.gain.setValueAtTime(0.2, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.15);
    o.connect(g).connect(audioCtx.destination);
    o.start();
    o.stop(audioCtx.currentTime + 0.16);
  } catch {}
}

// ---------- Compteur et galerie ----------
let lastThumbUrl = null;
async function refreshCount() {
  const scans = await listScans();
  $('count').textContent = scans.length;
  const last = scans.at(-1);
  if (lastThumbUrl) URL.revokeObjectURL(lastThumbUrl);
  lastThumbUrl = last ? URL.createObjectURL(last.retouched) : null;
  $('last-thumb').src = lastThumbUrl || '';
  $('last-thumb').hidden = !last;
  return scans;
}

const gridUrls = [];
async function openGallery() {
  const scans = await listScans();
  gridUrls.splice(0).forEach((u) => URL.revokeObjectURL(u));
  const grid = $('grid');
  grid.replaceChildren();
  $('gal-count').textContent = `(${scans.length})`;
  $('gal-msg').textContent = scans.length ? '' : 'Aucun scan pour le moment.';
  for (const s of [...scans].reverse()) {
    const url = URL.createObjectURL(s.retouched);
    gridUrls.push(url);
    const b = document.createElement('button');
    b.className = 'cell' + (s.found ? '' : ' warn');
    const img = document.createElement('img');
    img.src = url;
    img.alt = `Scan ${s.id}`;
    img.loading = 'lazy';
    const label = document.createElement('span');
    label.textContent = fileBase(s);
    b.append(img, label);
    b.addEventListener('click', () => openViewer(s));
    grid.append(b);
  }
  paused = true;
  $('gallery').showModal();
}

function fileBase(s) {
  const d = new Date(s.createdAt);
  const p = (n) => String(n).padStart(2, '0');
  return `scan-${String(s.id).padStart(4, '0')}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

let current = null;
let showingOriginal = false;
let viewerUrl = null;
function openViewer(s, { preview = false } = {}) {
  current = s;
  showingOriginal = false;
  renderViewer();
  $('viewer-info').textContent = (preview ? 'Aperçu (non enregistré). ' : '') + describe(s);
  $('btn-dl-one').hidden = $('btn-delete').hidden = preview;
  $('viewer').showModal();
}
function renderViewer() {
  if (viewerUrl) URL.revokeObjectURL(viewerUrl);
  viewerUrl = URL.createObjectURL(showingOriginal ? current.original : current.retouched);
  $('viewer-img').src = viewerUrl;
  $('btn-toggle').textContent = showingOriginal ? 'Voir la retouche' : "Voir l'original";
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

// Original réduit avec le contour détecté dessiné dessus.
async function diagnosticImage(s) {
  const img = await createImageBitmap(s.original);
  const k = Math.min(1, 1400 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  if (s.corners) {
    ctx.strokeStyle = '#00ff66';
    ctx.lineWidth = 4;
    ctx.beginPath();
    s.corners.forEach((p, i) => (i ? ctx.lineTo(p.x * k, p.y * k) : ctx.moveTo(p.x * k, p.y * k)));
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = '#ff2e7e';
    for (const p of s.corners) ctx.fillRect(p.x * k - 6, p.y * k - 6, 12, 12);
  }
  const lines = [`Méthode : ${s.method || 'inconnue'}${s.score != null ? ` (bords confirmés à ${Math.round(s.score * 100)} %)` : ''}`, `Réceptacle vide : ${s.refNote || 'inconnu'}`, `Image : ${s.w}×${s.h}`];
  ctx.font = `${Math.max(14, Math.round(c.width / 45))}px system-ui, sans-serif`;
  ctx.fillStyle = '#000a';
  ctx.fillRect(0, 0, c.width, 34 * lines.length + 12);
  ctx.fillStyle = '#fff';
  lines.forEach((t, i) => ctx.fillText(t, 12, 34 * (i + 1)));
  return toJpeg(c, 0.85);
}

async function zipAll() {
  const scans = await listScans();
  if (!scans.length) return;
  $('gal-msg').textContent = 'Préparation du zip…';
  const files = [];
  const bytes = async (b) => new Uint8Array(await b.arrayBuffer());
  for (const s of scans) {
    const base = fileBase(s);
    files.push({ name: `retouchees/${base}.jpg`, data: await bytes(s.retouched) });
    files.push({ name: `originales/${base}.jpg`, data: await bytes(s.original) });
    files.push({ name: `diagnostic/${base}-contour.jpg`, data: await bytes(await diagnosticImage(s)) });
    if (s.emptyRef) files.push({ name: `diagnostic/${base}-receptacle-vide.jpg`, data: await bytes(s.emptyRef) });
  }
  files.push({ name: 'diagnostic/infos.json', data: new TextEncoder().encode(JSON.stringify(scans.map((s) => ({
    fichier: fileBase(s), methode: s.method, confiance: s.score, receptacleVide: s.refNote, coins: s.corners, taille: [s.w, s.h], reglages: s.params, analyse: s.why,
  })), null, 2)) });
  download(new Blob([makeZip(files)], { type: 'application/zip' }), `scans-${Date.now()}.zip`);
  $('gal-msg').textContent = `${scans.length} scans dans le zip (avec un dossier diagnostic).`;
}

async function shareAll() {
  const scans = await listScans();
  const files = scans.map((s) => new File([s.retouched], fileBase(s) + '.jpg', { type: 'image/jpeg' }));
  if (!files.length) return;
  if (!navigator.canShare?.({ files })) {
    $('gal-msg').textContent = 'Partage non disponible ici : utilise « Tout télécharger ».';
    return;
  }
  try {
    await navigator.share({ files, title: 'Scans' });
  } catch (e) {
    if (e.name !== 'AbortError') $('gal-msg').textContent = 'Partage impossible : ' + e.message;
  }
}

// ---------- Réglages : interface ----------
const SLIDERS = ['stableMs', 'motionThreshold', 'presenceThreshold', 'changeThreshold'];
const CHECKS = ['sound', 'retouchOn', 'showDebug'];
function bindSettings() {
  for (const k of SLIDERS) {
    const input = $(k);
    input.value = settings[k];
    const show = () => ($('o-' + k).textContent = k === 'stableMs' ? `${(settings[k] / 1000).toFixed(1)} s` : settings[k]);
    show();
    input.addEventListener('input', () => {
      settings[k] = Number(input.value);
      watcher.setOptions({ [k]: settings[k] });
      show();
      saveSettings();
    });
  }
  for (const k of CHECKS) {
    const input = $(k);
    input.checked = settings[k];
    input.addEventListener('change', () => {
      settings[k] = input.checked;
      saveSettings();
      applyDebug();
    });
  }
  applyDebug();
}
const MANUAL_KEYS = Object.keys(MANUAL_DEFAULTS).map((k) => 'm_' + k);
function bindRetouchSettings() {
  const mode = $('retouchMode');
  mode.value = settings.retouchMode;
  const sync = () => {
    $('manual').hidden = settings.retouchMode !== 'manuel';
    $('retouch-box').disabled = !settings.retouchOn;
  };
  mode.addEventListener('change', () => {
    settings.retouchMode = mode.value;
    saveSettings();
    sync();
  });
  $('retouchOn').addEventListener('change', sync);
  for (const k of MANUAL_KEYS) {
    const input = $(k);
    input.value = settings[k];
    const show = () => ($('o-' + k).textContent = `${Math.round(settings[k] * 100)} %`);
    show();
    input.addEventListener('input', () => {
      settings[k] = Number(input.value);
      show();
      saveSettings();
    });
  }
  sync();
  $('btn-preview').addEventListener('click', previewLast);
  $('btn-reapply').addEventListener('click', reapplyAll);
}

// Refait la retouche d'un scan à partir de son original, avec les réglages actuels.
async function reRetouch(scan) {
  const c = await blobToCanvas(scan.original);
  const r = await runRetouch(c, { corners: scan.corners });
  return { ...scan, retouched: r.blob, found: r.found, corners: r.corners, method: r.method, params: r.params, why: r.why };
}

async function previewLast() {
  const msg = $('retouch-msg');
  const scans = await listScans();
  const last = scans.at(-1);
  if (!last) { msg.textContent = 'Aucun scan pour le moment.'; return; }
  msg.textContent = 'Retouche de l\'aperçu…';
  try {
    const preview = await reRetouch(last);
    msg.textContent = '';
    $('settings').close();
    openViewer(preview, { preview: true });
  } catch (e) {
    msg.textContent = 'Aperçu impossible : ' + e.message;
  }
}

async function reapplyAll() {
  const b = $('btn-reapply');
  const msg = $('retouch-msg');
  if (b.dataset.confirm !== '1') {
    b.dataset.confirm = '1';
    b.textContent = 'Confirmer : tout refaire';
    setTimeout(() => { b.dataset.confirm = ''; b.textContent = 'Réappliquer à tous les scans'; }, 4000);
    return;
  }
  b.dataset.confirm = '';
  b.textContent = 'Réappliquer à tous les scans';
  b.disabled = true;
  const wasPaused = paused;
  paused = true;
  try {
    const scans = await listScans();
    for (const [i, s] of scans.entries()) {
      msg.textContent = `Retouche ${i + 1} sur ${scans.length}…`;
      await putScan(await reRetouch(s));
    }
    msg.textContent = `${scans.length} scans retouchés avec les réglages actuels. Les originaux sont inchangés.`;
    await refreshCount();
  } catch (e) {
    msg.textContent = 'Erreur : ' + e.message;
  } finally {
    b.disabled = false;
    paused = wasPaused;
  }
}

function applyDebug() {
  $('debug').hidden = !settings.showDebug || !stream;
}

// ---------- Boutons ----------
$('btn-start').addEventListener('click', async () => {
  $('start-error').hidden = true;
  try {
    await startCamera();
    $('start').hidden = true;
    $('controls').hidden = false;
    $('btn-close-camera').hidden = false;
    applyDebug();
    setStatus(LABELS[STATES.CALIBRATION], STATES.CALIBRATION);
    loadCv().catch(() => {});
  } catch (e) {
    $('start-error').textContent =
      e.name === 'NotAllowedError' ? "L'accès à la caméra a été refusé. Autorise-le dans les réglages du navigateur." : e.message;
    $('start-error').hidden = false;
  }
});

// Fermer la caméra et revenir au menu de départ. Les scans et la
// calibration du réceptacle sont gardés.
function stopCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  imageCapture = null;
  video.srcObject = null;
  try { wakeLock?.release(); } catch {}
  wakeLock = null;
  showProgress(null);
  $('controls').hidden = true;
  $('btn-close-camera').hidden = true;
  $('start').hidden = false;
  applyDebug();
  setStatus('Prêt');
}
for (const id of ['btn-close-camera', 'btn-stop']) {
  $(id).addEventListener('click', () => { busy = false; stopCamera(); });
}

$('file-input').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  for (const [i, f] of files.entries()) {
    setStatus(`Retouche ${i + 1}/${files.length}…`, 'work');
    busy = true;
    try {
      await processImage(await createImageBitmap(f));
    } catch (err) {
      setStatus('Image illisible : ' + f.name, 'error');
    }
    busy = false;
  }
  if (files.length) openGallery();
});

// Image du réceptacle vide, prise comme une vraie photo (même cadrage) :
// la retouche compare chaque scan à elle pour trouver la photo, quelle que
// soit sa taille.
let emptyRef = null;
$('btn-calibrate').addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  watcher.setEmptyReference(grabSmall());
  setStatus('Mémorisation du réceptacle…', 'work');
  try {
    const img = await grabFull();
    const k = Math.min(1, 1200 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, c.width, c.height);
    emptyRef = c;
  } catch (e) {
    emptyRef = null;
  }
  watcher.setEmptyReference(grabSmall());
  busy = false;
  setStatus('Réceptacle mémorisé. Pose une photo', STATES.EMPTY);
});
$('btn-pause').addEventListener('click', () => {
  paused = !paused;
  $('btn-pause').textContent = paused ? 'Reprendre' : 'Pause';
  if (paused) setStatus('En pause', 'paused');
});
$('btn-shoot').addEventListener('click', () => {
  if (!busy) capture(grabSmall());
});
$('btn-settings').addEventListener('click', () => $('settings').showModal());
$('btn-gallery').addEventListener('click', openGallery);
$('btn-close-gallery').addEventListener('click', () => $('gallery').close());
$('gallery').addEventListener('close', () => {
  paused = $('btn-pause').textContent === 'Reprendre';
});
$('btn-zip').addEventListener('click', zipAll);
$('btn-album').addEventListener('click', () => {
  $('gallery').close();
  paused = true;
  openAlbum();
});
$('btn-start-album').addEventListener('click', openGallery);
$('album').addEventListener('close', () => {
  paused = $('btn-pause').textContent === 'Reprendre';
});
$('btn-share').addEventListener('click', shareAll);
$('btn-clear').addEventListener('click', async () => {
  const b = $('btn-clear');
  if (b.dataset.confirm !== '1') {
    b.dataset.confirm = '1';
    b.textContent = 'Confirmer : tout effacer';
    setTimeout(() => {
      b.dataset.confirm = '';
      b.textContent = 'Tout effacer';
    }, 4000);
    return;
  }
  await clearScans();
  b.dataset.confirm = '';
  b.textContent = 'Tout effacer';
  await refreshCount();
  openGallery();
});
$('btn-toggle').addEventListener('click', () => {
  showingOriginal = !showingOriginal;
  renderViewer();
});
$('btn-dl-one').addEventListener('click', () =>
  download(showingOriginal ? current.original : current.retouched, fileBase(current) + (showingOriginal ? '-original' : '') + '.jpg'),
);
$('btn-delete').addEventListener('click', async () => {
  await deleteScan(current.id);
  $('viewer').close();
  await refreshCount();
  openGallery();
});
$('btn-close-viewer').addEventListener('click', () => $('viewer').close());

// ---------- Démarrage ----------
bindSettings();
bindRetouchSettings();
listScans().then((l) => showAutoInfo(l.at(-1))).catch(() => {});
refreshCount().catch(() => {});
setStatus('Prêt');
loop();
