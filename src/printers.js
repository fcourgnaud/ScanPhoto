// Préréglages par imprimeur. Dimensions en mm (format fini, hors fond perdu).
//
// Sources (relevées le 16/12/2026) :
// - Blurb : https://www.blurb.com/book-dimensions
//           https://support.blurb.com/hc/en-us/articles/207792946
// - CEWE  : https://www.cewe.ie/pdf-to-book-user-guide.html
// - Saal  : https://www.saal-digital.com/service/professional-zone/optimise-your-pdf/
//           https://www.saal-digital.com/service/professional-zone/create-your-files-in-photoshop/
// Les valeurs marquées `verify: true` ne sont pas publiées telles quelles par
// l'imprimeur (elles viennent de ses gabarits ou calculateurs) : l'app le
// signale à l'utilisateur.

import { FORMATS } from './layout.js?v=20261218b';

export const PRINTERS = {
  defaut: {
    label: 'Aucun : composition par défaut',
    formats: Object.entries(FORMATS).map(([id, f]) => ({ id, ...f })),
    bleed: 3,
    bleedOptional: true,
    safety: 0,
    output: 'pages',        // une page = une page
    exports: ['pdf', 'jpg'],
    pages: { min: 1, multiple: 1 },
    notes: [],
  },
  blurb: {
    label: 'Blurb (PDF to Book)',
    url: 'https://www.blurb.com/pdf-to-book',
    formats: [
      { id: 'blurb-small-square', label: 'Petit carré 17,1 × 16,8 cm', w: 171.5, h: 168.4 },
      { id: 'blurb-portrait', label: 'Portrait standard 20,3 × 25,4 cm', w: 203.2, h: 254 },
      { id: 'blurb-landscape', label: 'Paysage standard 24,1 × 20,3 cm', w: 241.3, h: 203.2 },
      { id: 'blurb-large-square', label: 'Grand carré 29,8 × 29,8 cm', w: 298.5, h: 298.5 },
      { id: 'blurb-large-landscape', label: 'Grand paysage 31,8 × 27 cm', w: 317.5, h: 270 },
    ],
    bleed: 3.175,           // 0,125 pouce
    safety: 6.35,           // 0,25 pouce : rien d'important plus près du bord
    output: 'pages',        // pages simples, pas de doubles pages
    exports: ['pdf'],
    pages: { min: 20, multiple: 2, verify: true },
    notes: [
      'Pages simples, nombre de pages pair, page 1 à droite.',
      'La couverture est un fichier séparé (pas encore générée par l\'app).',
      'Compare la taille du PDF avec le calculateur de Blurb avant de l\'envoyer.',
    ],
    calculator: 'https://www.blurb.co.uk/make/pdf_to_book/booksize_calculator',
  },
  cewe: {
    label: 'CEWE (livre photo depuis PDF)',
    url: 'https://www.cewe.ie/pdf-to-book-user-guide.html',
    formats: [
      { id: 'cewe-carre-21', label: 'Carré 21 × 21 cm', w: 210, h: 210, verify: true },
      { id: 'cewe-a4-portrait', label: 'Grand format portrait 21 × 28 cm', w: 210, h: 280, verify: true },
      { id: 'cewe-a4-paysage', label: 'Grand format paysage 28 × 21 cm', w: 280, h: 210, verify: true },
      { id: 'cewe-carre-30', label: 'Carré XL 30 × 30 cm', w: 300, h: 300, verify: true },
    ],
    bleed: 3,
    safety: 5,
    output: 'pages',
    exports: ['pdf'],
    pages: { min: 26, multiple: 4 },
    notes: [
      'Couverture rigide : 26 pages minimum, par groupes de 4. Page 1 à droite, dernière page à gauche.',
      'Fond perdu 3 mm, sRGB, 300 dpi.',
      'CEWE prévoit ce service avec son gabarit InDesign : vérifie que leur site accepte ce PDF tel quel.',
    ],
  },
  saal: {
    label: 'Saal Digital (doubles pages JPEG)',
    url: 'https://www.saal-digital.com/service/professional-zone/create-your-files-in-photoshop/',
    formats: [
      { id: 'saal-20x20', label: 'Carré 20 × 20 cm', w: 200, h: 200, verify: true },
      { id: 'saal-30x30', label: 'Carré 30 × 30 cm', w: 300, h: 300, verify: true },
      { id: 'saal-28x19', label: 'Paysage 28 × 19 cm', w: 280, h: 190, verify: true },
      { id: 'saal-22x30', label: 'Portrait 22 × 30 cm', w: 220, h: 300, verify: true },
    ],
    bleed: 3,
    bleedVerify: true,
    safety: 5,
    output: 'spreads',      // une image par double page
    exports: ['jpg'],
    pages: { min: 2, multiple: 2 },
    notes: [
      'Une image JPEG par double page, numérotées 01, 02… pour que leur site les place dans l\'ordre. Profil sRGB.',
      'Les dimensions exactes (fond perdu compris) sont dans le gabarit du format choisi sur leur espace professionnel : compare avant de commander.',
    ],
  },
};

// Nombre de pages final : on complète par des pages blanches pour respecter
// le minimum et le multiple de l'imprimeur.
export function finalPageCount(n, printer) {
  const { min = 1, multiple = 1 } = printer.pages || {};
  let total = Math.max(n, min);
  total = Math.ceil(total / multiple) * multiple;
  return total;
}

// Regroupe les pages en doubles pages. Page 1 seule à droite (gauche vide),
// puis 2-3, 4-5… ; la dernière page paire est seule à gauche.
export function toSpreads(nPages) {
  const spreads = [[null, 0]];
  for (let i = 1; i < nPages; i += 2) spreads.push([i, i + 1 < nPages ? i + 1 : null]);
  return spreads;
}
