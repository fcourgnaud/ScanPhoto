import { SceneWatcher, STATES, DEFAULTS, rgbaToGray } from './detector.js';
import { retouch } from './retouch.js';
import { addScan, listScans, deleteScan, clearScans } from './store.js';
import { makeZip } from './zip.js';
import { openAlbum } from './album.js';

const $ = (id) => document.getElementById(id);
const video = $('video');

// ---------- Réglages (gardés dans le navigateur) ----------
const SETTINGS_KEY = 'scan-photo-settings-v2'; // v2 : nouveaux seuils (mesure par cases)
const settings = {
  ...DEFAULTS,
  sound: true,
  retouchOn: true,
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
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const original = await toJpeg(c, 0.92);

  let retouched = original;
  let found = false;
  if (settings.retouchOn) {
    try {
      const { cv } = await loadCv();
      const src = cv.matFromImageData(ctx.getImageData(0, 0, w, h));
      let emptyGray = null;
      if (emptyRef && Math.abs(emptyRef.width / emptyRef.height - w / h) < 0.01) {
        const e = cv.matFromImageData(emptyRef.getContext('2d').getImageData(0, 0, emptyRef.width, emptyRef.height));
        emptyGray = new cv.Mat();
        cv.cvtColor(e, emptyGray, cv.COLOR_RGBA2GRAY);
        e.delete();
      }
      const res = retouch(cv, src, { emptyGray });
      emptyGray?.delete();
      found = res.found;
      const out = document.createElement('canvas');
      out.width = res.mat.cols;
      out.height = res.mat.rows;
      out.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(res.mat.data), res.mat.cols, res.mat.rows), 0, 0);
      retouched = await toJpeg(out, 0.92);
      src.delete();
      res.mat.delete();
    } catch (e) {
      console.error('Retouche impossible', e);
    }
  }
  await addScan({ createdAt: Date.now(), original, retouched, found, w, h });
  await refreshCount();
  if (settings.sound) beep();
  setStatus(found || !settings.retouchOn ? 'Enregistrée. Change de photo' : 'Enregistrée (bords non trouvés)', 'done');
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
function openViewer(s) {
  current = s;
  showingOriginal = false;
  renderViewer();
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

async function zipAll() {
  const scans = await listScans();
  if (!scans.length) return;
  $('gal-msg').textContent = 'Préparation du zip…';
  const files = [];
  for (const s of scans) {
    const base = fileBase(s);
    files.push({ name: `retouchees/${base}.jpg`, data: new Uint8Array(await s.retouched.arrayBuffer()) });
    files.push({ name: `originales/${base}.jpg`, data: new Uint8Array(await s.original.arrayBuffer()) });
  }
  download(new Blob([makeZip(files)], { type: 'application/zip' }), `scans-${Date.now()}.zip`);
  $('gal-msg').textContent = `${scans.length} scans dans le zip.`;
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
    applyDebug();
    setStatus(LABELS[STATES.CALIBRATION], STATES.CALIBRATION);
    loadCv().catch(() => {});
  } catch (e) {
    $('start-error').textContent =
      e.name === 'NotAllowedError' ? "L'accès à la caméra a été refusé. Autorise-le dans les réglages du navigateur." : e.message;
    $('start-error').hidden = false;
  }
});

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
refreshCount().catch(() => {});
setStatus('Prêt');
loop();
