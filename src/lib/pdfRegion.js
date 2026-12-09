// Imágenes que salieron de una PÁGINA DE PDF: se recuerda de qué PDF y de qué
// parte de la página salieron, para que al RECORTARLAS se pueda volver a dibujar
// esa parte desde el PDF con toda la definición.
//
// Por qué: una hoja A3 importada como página entera queda en ~3000 px de largo.
// Si de ahí se recorta una etiqueta de 35 mm, quedan ~270 px: se ve borrosa. El
// PDF en cambio es un dibujo (vectores + texto): esa misma etiqueta se puede
// volver a dibujar a 1200 ppp.
//
// Puro (sin DOM ni pdf.js), para poder probarlo en node. El dibujado está en
// cropBest.js / pdfPreview.js.
//
// La fuente vale SOLO mientras la imagen es exactamente esa parte de la página:
// se guarda por la "huella" de su contenido. Si la imagen se edita (sangrado,
// giro, etc.) su contenido cambia, la huella deja de coincidir y se recorta de
// los píxeles, como siempre. No se guarda entre sesiones.

// Una fuente: { bytes, pageIndex, region, rot }
//   region = parte de la página (fracciones 0..1, con la página derecha).
//   rot    = cuánto está girada la imagen respecto de esa parte (0/90/180/270,
//            en sentido horario). La app gira sola las imágenes para que entren
//            mejor en el casillero: el giro no hace perder la fuente.
const fuentes = new Map(); // huella → fuente
const MAX_FUENTES = 200;
const fuenteDeArchivo = new WeakMap(); // File → fuente

export const REGION_ENTERA = { x: 0, y: 0, w: 1, h: 1 };

// Huella barata de un dataUrl (no guarda la imagen): largo + tres muestras.
export function huella(dataUrl) {
  if (typeof dataUrl !== 'string' || dataUrl.length < 64) return null;
  const n = dataUrl.length;
  const medio = Math.floor(n / 2);
  return `${n}:${dataUrl.slice(40, 104)}:${dataUrl.slice(medio, medio + 64)}:${dataUrl.slice(-64)}`;
}

function fuenteValida(src) {
  const r = src?.region;
  return !!src && !!src.bytes && src.bytes.length > 0
    && Number.isInteger(src.pageIndex) && src.pageIndex >= 1
    && !!r && [r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 0 && r.h > 0;
}

function giroValido(rot) {
  const n = ((Math.round(Number(rot) || 0) % 360) + 360) % 360;
  return n === 90 || n === 180 || n === 270 ? n : 0;
}

function armarFuente(src) {
  return {
    bytes: src?.bytes,
    pageIndex: src?.pageIndex,
    region: src?.region ?? REGION_ENTERA,
    rot: giroValido(src?.rot),
  };
}

/** Anota que la imagen `dataUrl` es la parte `region` de la página del PDF. */
export function registerPdfSource(dataUrl, src) {
  const k = huella(dataUrl);
  const fuente = armarFuente(src);
  if (!k || !fuenteValida(fuente)) return false;
  fuentes.delete(k); // vuelve al final (la más nueva)
  fuentes.set(k, fuente);
  while (fuentes.size > MAX_FUENTES) fuentes.delete(fuentes.keys().next().value);
  return true;
}

/** La fuente PDF de una imagen, o null si no viene de un PDF (o ya se editó). */
export function pdfSourceOf(dataUrl) {
  const k = huella(dataUrl);
  return (k && fuentes.get(k)) || null;
}

/** Lo mismo para archivos (File) que todavía no se abrieron como imagen. */
export function setFilePdfSource(file, src) {
  if (!file || typeof file !== 'object') return;
  const fuente = armarFuente(src);
  if (fuenteValida(fuente)) fuenteDeArchivo.set(file, fuente);
}

export function filePdfSource(file) {
  return (file && fuenteDeArchivo.get(file)) || null;
}

/** La imagen `nueva` es la imagen `vieja` girada 90° en sentido horario. */
export function carryPdfSourceRotated90(vieja, nueva) {
  const src = pdfSourceOf(vieja);
  if (!src) return false;
  return registerPdfSource(nueva, { ...src, rot: (src.rot + 90) % 360 });
}

// Una zona marcada sobre la imagen GIRADA (`rot` grados horario), pasada a
// fracciones de la imagen sin girar.
export function unrotateFrac(frac, rot) {
  const { x, y, w, h } = frac;
  switch (giroValido(rot)) {
    case 90: return { x: y, y: 1 - (x + w), w: h, h: w };
    case 180: return { x: 1 - (x + w), y: 1 - (y + h), w, h };
    case 270: return { x: 1 - (y + h), y: x, w: h, h: w };
    default: return { x, y, w, h };
  }
}

// Una parte de una parte: `frac` son fracciones (0..1) de la imagen, que a su
// vez es la parte `padre` de la página.
export function composeRegion(padre, frac) {
  return {
    x: padre.x + frac.x * padre.w,
    y: padre.y + frac.y * padre.h,
    w: padre.w * frac.w,
    h: padre.h * frac.h,
  };
}

// A cuántos ppp y con cuántos píxeles conviene dibujar una parte de la página.
// pageWpt/pageHpt = tamaño de la página en puntos (1/72 de pulgada). Se busca
// que el lado largo llegue a maxPx, sin pasar de maxDpi.
export function regionRenderSize(pageWpt, pageHpt, region, { maxPx = 3000, maxDpi = 1200 } = {}) {
  const wPt = pageWpt * region.w;
  const hPt = pageHpt * region.h;
  const largo = Math.max(wPt, hPt);
  if (!(largo > 0)) return null;
  const dpi = Math.max(1, Math.min(maxDpi, (maxPx * 72) / largo));
  return {
    dpi,
    w: Math.max(1, Math.round((wPt * dpi) / 72)),
    h: Math.max(1, Math.round((hPt * dpi) / 72)),
  };
}

// El rectángulo (en px de la imagen) que ocupa un recorte. Mismas cuentas que
// las funciones de imageCropTools.js, para que las dos formas de recortar den
// la misma zona.
//   op: { mode: 'rect' | 'circle', rect } | { mode: 'poly', polys }
export function cropBBox(op, W, H) {
  if (op.mode === 'poly') {
    const polys = normalizePolys(op.polys);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const forma of polys) {
      for (const p of forma) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
    }
    if (!Number.isFinite(minX)) return null;
    const x = Math.max(0, Math.floor(minX));
    const y = Math.max(0, Math.floor(minY));
    return {
      x,
      y,
      w: Math.max(1, Math.min(W - x, Math.ceil(maxX - x))),
      h: Math.max(1, Math.min(H - y, Math.ceil(maxY - y))),
    };
  }
  const r = op.rect;
  const x = Math.max(0, Math.min(W - 1, Math.round(r.x)));
  const y = Math.max(0, Math.min(H - 1, Math.round(r.y)));
  return {
    x,
    y,
    w: Math.max(1, Math.min(W - x, Math.round(r.w))),
    h: Math.max(1, Math.min(H - y, Math.round(r.h))),
  };
}

// Un polígono solo ([{x,y}…]) o varios ([[{x,y}…], …]) → siempre varios.
export function normalizePolys(polys) {
  const lista = (Array.isArray(polys) && Array.isArray(polys[0])) ? polys : [polys];
  return lista.filter((p) => Array.isArray(p) && p.length >= 3);
}

// Los polígonos, pasados de px de la imagen a px del dibujo nuevo de la zona.
export function scalePolys(polys, bbox, kx, ky) {
  return normalizePolys(polys).map((forma) => forma.map((p) => ({
    x: (p.x - bbox.x) * kx,
    y: (p.y - bbox.y) * ky,
  })));
}
