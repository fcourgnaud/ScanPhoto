// Logique de détection, sans dépendance au navigateur (testable avec Node).
//
// On travaille sur des images minuscules en niveaux de gris (ex. 64x48).
// Trois mesures, chacune = écart moyen absolu entre deux images, après avoir
// retiré la luminosité moyenne de chacune (pour ignorer l'auto-exposition) :
//   - mouvement : image actuelle vs image précédente
//   - présence  : image actuelle vs réceptacle vide (référence)
//   - changement: image actuelle vs dernière photo capturée

export const DEFAULTS = {
  motionThreshold: 4,    // au-dessus : quelque chose bouge (main, photo qu'on pose)
  presenceThreshold: 12, // au-dessus : il y a une photo dans le réceptacle
  changeThreshold: 12,   // au-dessus : ce n'est plus la photo déjà capturée
  stableMs: 1000,        // durée d'immobilité avant la prise
};

export function mean(frame) {
  let s = 0;
  for (let i = 0; i < frame.length; i++) s += frame[i];
  return s / frame.length;
}

// Écart moyen absolu, compensé en luminosité globale.
export function diff(a, b) {
  if (!a || !b || a.length !== b.length) return Infinity;
  const ma = mean(a);
  const mb = mean(b);
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - ma - (b[i] - mb));
  return s / a.length;
}

// Convertit des pixels RGBA (ImageData.data) en niveaux de gris.
export function rgbaToGray(rgba) {
  const n = rgba.length / 4;
  const out = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    out[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  }
  return out;
}

export const STATES = {
  CALIBRATION: 'calibration', // pas encore de référence du réceptacle vide
  EMPTY: 'vide',              // réceptacle vide, on attend une photo
  MOTION: 'mouvement',        // ça bouge, on attend
  SETTLING: 'stabilisation',  // photo nouvelle et immobile, compte à rebours
  CAPTURE: 'capture',         // il faut prendre la photo maintenant
  DONE: 'déjà capturée',      // la photo en place a déjà été prise
};

export class SceneWatcher {
  constructor(options = {}) {
    this.opts = { ...DEFAULTS, ...options };
    this.empty = null;
    this.prev = null;
    this.last = null;
    this.stableSince = null;
  }

  setOptions(options) {
    this.opts = { ...this.opts, ...options };
  }

  setEmptyReference(frame) {
    this.empty = frame;
    this.stableSince = null;
  }

  // À appeler juste après une capture réussie, avec la petite image utilisée.
  markCaptured(frame) {
    this.last = frame;
    this.stableSince = null;
  }

  update(frame, now) {
    const { motionThreshold, presenceThreshold, changeThreshold, stableMs } = this.opts;
    const motion = this.prev ? diff(frame, this.prev) : Infinity;
    this.prev = frame;
    const presence = this.empty ? diff(frame, this.empty) : 0;
    const change = this.last ? diff(frame, this.last) : Infinity;
    const r = { motion, presence, change, state: null, progress: 0 };

    if (!this.empty) {
      r.state = STATES.CALIBRATION;
      return r;
    }
    if (motion > motionThreshold) {
      this.stableSince = null;
      r.state = STATES.MOTION;
      return r;
    }
    if (this.stableSince === null) this.stableSince = now;
    if (presence < presenceThreshold) {
      r.state = STATES.EMPTY;
      return r;
    }
    if (change < changeThreshold) {
      r.state = STATES.DONE;
      return r;
    }
    const elapsed = now - this.stableSince;
    r.progress = Math.min(1, elapsed / stableMs);
    r.state = elapsed >= stableMs ? STATES.CAPTURE : STATES.SETTLING;
    return r;
  }
}
