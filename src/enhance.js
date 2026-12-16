// Réglages de retouche : analyse automatique de la photo et application.
//
// Paramètres (tous entre 0 et 1 sauf saturation) :
//   wb         balance des blancs (part de la dominante retirée)
//   levels     étirement du contraste (noir et blanc automatiques)
//   saturation multiplicateur des couleurs (1 = inchangé)
//   sharpen    netteté (masque flou)
//   denoise    réduction du bruit / du grain

export const MANUAL_DEFAULTS = { wb: 0.7, levels: 1, saturation: 1, sharpen: 0.3, denoise: 0 };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Mesures sur des pixels RGBA (idéalement une version réduite, ~600 px).
export function measure(px, width) {
  const n = px.length / 4;
  let sRG = 0, sYB = 0, sRG2 = 0, sYB2 = 0, chroma = 0;
  const hist = new Uint32Array(256);
  const lum = new Float32Array(n);
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const rg = r - g;
    const yb = (r + g) / 2 - b;
    sRG += rg; sYB += yb; sRG2 += rg * rg; sYB2 += yb * yb;
    chroma += Math.hypot(rg, yb);
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    lum[j] = l;
    hist[l | 0]++;
  }
  const mRG = sRG / n, mYB = sYB / n;
  // Écart des couleurs autour de la moyenne : petit = noir et blanc ou sépia.
  const spread = Math.sqrt(Math.max(0, sRG2 / n - mRG * mRG) + Math.max(0, sYB2 / n - mYB * mYB));
  const pct = (p) => {
    let acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n * p) return v; }
    return 255;
  };
  // Bruit : méthode d'Immerkær (laplacien) sur la luminance.
  const height = n / width;
  let lap = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const k = y * width + x;
      const v = lum[k - width - 1] - 2 * lum[k - width] + lum[k - width + 1]
        - 2 * lum[k - 1] + 4 * lum[k] - 2 * lum[k + 1]
        + lum[k + width - 1] - 2 * lum[k + width] + lum[k + width + 1];
      lap += Math.abs(v);
    }
  }
  const noise = Math.sqrt(Math.PI / 2) * lap / (6 * (width - 2) * (height - 2));
  return {
    cast: Math.hypot(mRG, mYB),   // force de la dominante
    spread,                       // variété des couleurs
    chroma: chroma / n,           // saturation moyenne
    contrast: pct(0.99) - pct(0.01),
    noise,
  };
}

// Choisit les réglages d'après les mesures. Renvoie aussi une explication.
export function decide(m) {
  const mono = m.spread < 8;                 // noir et blanc / sépia
  // Seuils de départ, à affiner sur de vrais scans.
  const faded = !mono && m.spread < 35;      // couleurs passées
  const p = {
    // Dominante forte -> on la retire davantage. En noir et blanc / sépia,
    // on garde le ton d'origine.
    wb: mono ? 0.15 : clamp(0.35 + m.cast / 60, 0.35, 0.9),
    // Contraste faible (photo voilée) -> étirement complet ; déjà contrasté -> léger.
    levels: m.contrast < 170 ? 1 : m.contrast < 215 ? 0.75 : 0.4,
    saturation: mono ? 1 : faded ? clamp(1 + (35 - m.spread) / 50, 1.1, 1.4) : m.spread > 70 ? 1 : 1.08,
    // Grain : on lisse d'autant plus que le bruit mesuré est fort.
    denoise: clamp((m.noise - 2.5) / 6, 0, 1),
    sharpen: 0,
  };
  // Netteté : un scan au téléphone est un peu doux, mais on aiguise moins
  // une photo bruitée (sinon on aiguise le grain).
  p.sharpen = clamp(0.45 - p.denoise * 0.35, 0.1, 0.45);
  const why = [];
  if (mono) why.push('noir et blanc ou sépia : ton conservé');
  else if (m.cast > 15) why.push('dominante de couleur corrigée');
  if (faded) why.push('couleurs passées ravivées');
  if (m.contrast < 170) why.push('photo voilée : contraste rétabli');
  if (p.denoise > 0.15) why.push('grain réduit');
  return { params: p, mono, faded, why };
}

// Saturation sur pixels RGBA, en place.
export function saturate(px, s) {
  if (Math.abs(s - 1) < 0.01) return;
  for (let i = 0; i < px.length; i += 4) {
    const l = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    for (let c = 0; c < 3; c++) {
      const v = l + (px[i + c] - l) * s;
      px[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
}

// Débruitage puis netteté, avec OpenCV. `mat` RGBA, modifié en place.
// scale : taille de l'image / 3000 px, pour garder des rayons cohérents.
export function denoiseSharpen(cv, mat, { denoise = 0, sharpen = 0 }, scale = 1) {
  if (denoise > 0.02) {
    const rgb = new cv.Mat();
    cv.cvtColor(mat, rgb, cv.COLOR_RGBA2RGB);
    const f = new cv.Mat();
    const d = Math.max(3, Math.round(5 * scale)) | 1;
    cv.bilateralFilter(rgb, f, d, 10 + 40 * denoise, 3 + 4 * denoise);
    cv.addWeighted(f, denoise, rgb, 1 - denoise, 0, rgb);
    cv.cvtColor(rgb, mat, cv.COLOR_RGB2RGBA);
    rgb.delete();
    f.delete();
  }
  if (sharpen > 0.02) {
    const blur = new cv.Mat();
    const sigma = 1.2 * Math.max(0.5, scale);
    cv.GaussianBlur(mat, blur, new cv.Size(0, 0), sigma);
    const a = sharpen * 1.5;
    cv.addWeighted(mat, 1 + a, blur, -a, 0, mat);
    blur.delete();
    // addWeighted touche aussi l'alpha : on le remet à 255.
    for (let i = 3; i < mat.data.length; i += 4) mat.data[i] = 255;
  }
}
