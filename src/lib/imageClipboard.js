// COPIAR Y PEGAR IMÁGENES entre pestañas (hoja en blanco ↔ plantillas).
// Un "portapapeles" propio de la app: guarda la imagen (o varias juntas, `items`)
// y, si salió de la hoja en blanco, la caja que tenía ahí (tamaño en mm y giro).
// Para copiar y pegar con OTROS programas, ver systemClipboard.js.
//
//   · Pegar en otra hoja en blanco → misma imagen, mismo tamaño y giro.
//   · Pegar en una plantilla       → la imagen entra en un casillero, así que el
//     giro y la deformación se "hornean" en los píxeles (queda como se veía).
//
// Las cuentas (bakePlan, physicalAfter) son puras y se testean en node; hornear
// de verdad (bakedImage) usa canvas.

let actual = null; // { image, box: { w, h, rot } | null }
const oyentes = new Set();

const nuevoIdImagen = () => `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

/** Guarda una imagen para pegar. `box` = { w, h, rot } si viene de la hoja en blanco. */
export function copyImage(image, box = null) {
  if (!image || !image.dataUrl) return false;
  actual = {
    image: { ...image },
    box: box && box.w > 0 && box.h > 0
      ? { w: box.w, h: box.h, rot: [90, 180, 270].includes(box.rot) ? box.rot : 0 }
      : null,
  };
  for (const fn of oyentes) { try { fn(actual); } catch { /* un oyente roto no frena al resto */ } }
  return true;
}

/**
 * Guarda VARIAS imágenes de la hoja en blanco, con su lugar en mm, para pegarlas
 * juntas. partes = [{ image, box: { x, y, w, h, rot } }]. Lo que mira una sola
 * (`image`, `box`) ve la primera.
 */
export function copyImages(partes) {
  const buenas = (partes || []).filter((p) => p?.image?.dataUrl && p.box?.w > 0 && p.box?.h > 0);
  if (!buenas.length) return false;
  if (!copyImage(buenas[0].image, buenas[0].box)) return false;
  actual.items = buenas.map((p) => ({ image: { ...p.image }, box: { ...p.box } }));
  return true;
}

export function clipboardImage() {
  return actual;
}

export function hasClipboardImage() {
  return !!actual;
}

/** Avisa cuando cambia lo copiado. Devuelve la función para dejar de escuchar. */
export function subscribeClipboard(fn) {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}

/** Solo para tests. */
export function clearClipboard() {
  actual = null;
}

/**
 * Qué hay que hacerle a los píxeles para que la imagen quede como se veía en la
 * hoja en blanco: primero estirar (ratio = proporción nueva / proporción de la
 * imagen; 1 = nada) y después girar `giros` veces 90° horario.
 * El giro va ADENTRO de la caja: con 90/270 la imagen sin girar ocupa h × w.
 */
export function bakePlan(image, box) {
  if (!box) return { ratio: 1, giros: 0 };
  const W = Math.max(1, Number(image?.width) || 1);
  const H = Math.max(1, Number(image?.height) || 1);
  const deLado = box.rot === 90 || box.rot === 270;
  const destino = deLado ? box.h / box.w : box.w / box.h;
  let ratio = destino / (W / H);
  if (!Number.isFinite(ratio) || ratio <= 0 || Math.abs(ratio - 1) <= 0.002) ratio = 1;
  return { ratio, giros: (box.rot || 0) / 90 };
}

/** Tamaño real (mm) con que queda la imagen pegada: el que tenía en la hoja. */
export function physicalAfter(image, box) {
  if (box) return { w: box.w, h: box.h };
  const f = image?.physicalSizeMm;
  return f && f.w > 0 && f.h > 0 ? { w: f.w, h: f.h } : null;
}

/** Copia de la imagen con id nuevo, tal cual (para pegar en una hoja en blanco). */
export function plainCopy(clip = actual) {
  if (!clip) return null;
  return { ...clip.image, id: nuevoIdImagen() };
}

/**
 * Imagen lista para un casillero de plantilla: id nuevo y, si en la hoja en
 * blanco estaba girada o deformada, con eso ya aplicado a los píxeles.
 */
export async function bakedImage(clip = actual) {
  if (!clip) return null;
  const { image, box } = clip;
  const { ratio, giros } = bakePlan(image, box);
  let { dataUrl, width, height } = image;
  let tocada = false;
  if (ratio !== 1) {
    const { stretchDataUrl } = await import('./imageStretch.js');
    const r = await stretchDataUrl(dataUrl, ratio);
    dataUrl = r.dataUrl; width = r.width; height = r.height;
    tocada = true;
  }
  if (giros > 0) {
    const { rotateImageDataUrl90CW } = await import('./imageRotate.js');
    for (let i = 0; i < giros; i++) {
      const r = await rotateImageDataUrl90CW(dataUrl);
      dataUrl = r.dataUrl; width = r.width; height = r.height;
    }
    tocada = true;
  }
  const fisico = physicalAfter(image, box);
  const out = { ...image, id: nuevoIdImagen(), dataUrl, width, height };
  if (fisico) { out.physicalSizeMm = fisico; if (box) out.physicalSizeMmTrusted = true; }
  if (tocada) {
    // Lo que dependía de los píxeles de antes ya no vale.
    out.mime = 'image/png';
    out.faces = [];
    delete out.focalPoint;
    delete out.autoZoomed;
  }
  return out;
}
