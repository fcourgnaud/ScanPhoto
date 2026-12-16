// Écriture d'un PDF où chaque page est une image JPEG pleine page.
// Les cases TrimBox/BleedBox indiquent à l'imprimeur où couper.
// Pas de dépendance : on assemble le fichier à la main.

const PT_PER_MM = 72 / 25.4;

// Lit largeur/hauteur/composantes d'un JPEG (marqueur SOFn).
export function jpegInfo(bytes) {
  let i = 2;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) { i++; continue; }
    const marker = bytes[i + 1];
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return {
        height: (bytes[i + 5] << 8) | bytes[i + 6],
        width: (bytes[i + 7] << 8) | bytes[i + 8],
        components: bytes[i + 9],
      };
    }
    i += 2 + len;
  }
  throw new Error('JPEG illisible');
}

// pages : [{ jpeg: Uint8Array, trimW, trimH, bleed }] (mm). Renvoie des
// morceaux (Uint8Array) à assembler en Blob : évite une grosse copie mémoire.
export function makePdf(pages, { title = 'Livre photo' } = {}) {
  const enc = new TextEncoder();
  const parts = [];
  const offsets = [];
  let pos = 0;
  const push = (data) => {
    const b = typeof data === 'string' ? enc.encode(data) : data;
    parts.push(b);
    pos += b.length;
  };
  const obj = (n, body) => {
    offsets[n] = pos;
    push(`${n} 0 obj\n`);
    for (const b of [].concat(body)) push(b);
    push('\nendobj\n');
  };
  const f = (v) => (Math.round(v * 1000) / 1000).toString();

  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  const n = pages.length;
  // Numérotation : 1 catalogue, 2 arbre des pages, 3 infos, puis 3 objets par page.
  const pageIds = pages.map((_, k) => 4 + k * 3);
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`);
  const safeTitle = title.replace(/[()\\]/g, '');
  obj(3, `<< /Title (${safeTitle}) /Producer (Scan photo) >>`);
  pages.forEach((p, k) => {
    const id = pageIds[k];
    const info = jpegInfo(p.jpeg);
    const W = (p.trimW + 2 * p.bleed) * PT_PER_MM;
    const H = (p.trimH + 2 * p.bleed) * PT_PER_MM;
    const b = p.bleed * PT_PER_MM;
    const content = `q ${f(W)} 0 0 ${f(H)} 0 0 cm /Im0 Do Q`;
    obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(W)} ${f(H)}] /BleedBox [0 0 ${f(W)} ${f(H)}] ` +
      `/TrimBox [${f(b)} ${f(b)} ${f(W - b)} ${f(H - b)}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`);
    obj(id + 1, [`<< /Length ${content.length} >>\nstream\n`, content, '\nendstream']);
    const cs = info.components === 1 ? '/DeviceGray' : info.components === 4 ? '/DeviceCMYK' : '/DeviceRGB';
    obj(id + 2, [`<< /Type /XObject /Subtype /Image /Width ${info.width} /Height ${info.height} /ColorSpace ${cs} ` +
      `/BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, '\nendstream']);
  });
  const total = 4 + n * 3;
  const xref = pos;
  let table = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let k = 1; k < total; k++) table += `${String(offsets[k]).padStart(10, '0')} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return parts;
}
