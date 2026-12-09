// Archivos que entran a "Acomodar" (por tamaño o por cantidad): lo que hace
// falta para poder RECORTARLOS antes de armar la hoja.
//
// El caso típico: el cliente manda una hoja A4 con el diseño de 5 cm en el
// medio. Si se acomoda así, cada casillero se lleva la hoja entera con su
// blanco. Recortando primero, lo que se acomoda es el diseño.
//
// Los archivos siguen siendo File (lo que esperan los modales de acomodar). Lo
// que se sabe de cada uno se anota aparte, sin tocar el File:
//   · su tamaño real en mm, cuando se conoce (página de PDF, o DPI del archivo);
//   · de qué archivo original salió, si está recortado (para poder deshacer).

import { readImageDpi } from './imageMetadata.js';
import { cropRectFromDataUrl, detectUniformBorder } from './imageCropTools.js';
import { filePdfSource, setFilePdfSource, pdfSourceOf, registerPdfSource } from './pdfRegion.js';

const tamanoReal = new WeakMap(); // File → { w, h } mm
const originalDe = new WeakMap(); // File recortado → File como lo subieron
const dpiLeido = new WeakMap();   // File → { xDpi, yDpi } | null (ya se miró)

// Lado más largo con el que se abre una imagen para recortarla. Una A4 a
// 300 ppp mide 3508 px y una A3 4961: entran sin achicarse, así el diseño
// recortado conserva todo su detalle.
const MAX_LADO_PX = 6000;

// Resoluciones que los programas ponen "por poner": no dicen nada del tamaño.
const DPI_DE_RELLENO = new Set([72, 96]);

function medidaValida(mm) {
  return !!mm && Number.isFinite(mm.w) && Number.isFinite(mm.h) && mm.w > 0 && mm.h > 0;
}

/** Anota el tamaño real (mm) de un archivo: p. ej. una página de PDF. */
export function setFileSizeMm(file, mm) {
  if (file && medidaValida(mm)) tamanoReal.set(file, { w: mm.w, h: mm.h });
}

/** Tamaño real anotado (mm), o null. */
export function getFileSizeMm(file) {
  return (file && tamanoReal.get(file)) || null;
}

/** El archivo tal como se subió, si `file` es un recorte; si no, null. */
export function originalOf(file) {
  return (file && originalDe.get(file)) || null;
}

/** Tamaño (mm) que declara el archivo por su resolución, o null si no sirve. */
export function sizeFromDpi(wPx, hPx, dpi) {
  if (!dpi || !(wPx > 0) || !(hPx > 0)) return null;
  const x = Number(dpi.xDpi);
  const y = Number(dpi.yDpi);
  if (!(x > 0) || !(y > 0)) return null;
  if (DPI_DE_RELLENO.has(Math.round(x)) || DPI_DE_RELLENO.has(Math.round(y))) return null;
  return { w: (wPx / x) * 25.4, h: (hPx / y) * 25.4 };
}

/** Tamaño (mm) de un recorte de w×h px sacado de una imagen de W×H px que mide `mm`. */
export function scaledSizeMm(mm, W, H, w, h) {
  if (!medidaValida(mm) || !(W > 0) || !(H > 0) || !(w > 0) || !(h > 0)) return null;
  return { w: mm.w * (w / W), h: mm.h * (h / H) };
}

/** Nombre del archivo recortado (siempre PNG: conserva el blanco puro). */
export function croppedName(name) {
  const base = String(name || 'imagen').replace(/\.[a-z0-9]{2,5}$/i, '');
  return `${base || 'imagen'}.png`;
}

/** "50 × 50 mm" (un decimal, con coma, sin ",0"). */
export function formatSizeMm(mm) {
  if (!medidaValida(mm)) return '';
  const f = (v) => {
    const r = Math.round(v * 10) / 10;
    return (Number.isInteger(r) ? String(r) : r.toFixed(1)).replace('.', ',');
  };
  return `${f(mm.w)} × ${f(mm.h)} mm`;
}

/**
 * Tamaño real (mm) de un archivo de wPx×hPx: el anotado, o el que sale de su
 * resolución (leyendo solo el principio del archivo). null si no se sabe.
 */
export async function resolveFileSizeMm(file, wPx, hPx) {
  const anotado = getFileSizeMm(file);
  if (anotado) return anotado;
  if (!file) return null;
  if (!dpiLeido.has(file)) {
    let dpi = null;
    try { dpi = await readImageDpi(file.slice(0, 262144)); } catch { dpi = null; }
    dpiLeido.set(file, dpi || null);
  }
  return sizeFromDpi(wPx, hPx, dpiLeido.get(file));
}

/** Abre un archivo como imagen para la ventana de recortar. */
export async function fileToImage(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, {
      colorSpaceConversion: 'default',
      imageOrientation: 'from-image',
    });
  } catch {
    throw new Error(`No se pudo abrir ${file?.name || 'la imagen'}.`);
  }
  // Las medidas se leen ANTES de cerrar el bitmap (cerrado queda en 0×0).
  const w0 = bitmap.width;
  const h0 = bitmap.height;
  const esc = Math.min(1, MAX_LADO_PX / Math.max(w0, h0, 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w0 * esc));
  canvas.height = Math.max(1, Math.round(h0 * esc));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const mm = await resolveFileSizeMm(file, w0, h0);
  const dataUrl = canvas.toDataURL('image/png');
  // Página de PDF: al recortarla, la zona se vuelve a dibujar desde el PDF.
  const fuente = filePdfSource(file);
  if (fuente) registerPdfSource(dataUrl, fuente);
  return {
    id: `pf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    name: file.name,
    dataUrl,
    width: canvas.width,
    height: canvas.height,
    mime: 'image/png',
    physicalSizeMm: mm,
    physicalSizeMmTrusted: !!getFileSizeMm(file),
  };
}

/**
 * El archivo que queda después de recortar `file`. `recorte` es lo que entrega
 * la ventana de recortar: { dataUrl, physicalSizeMm } (el tamaño ya achicado).
 */
export async function croppedFile(file, recorte) {
  const blob = await (await fetch(recorte.dataUrl)).blob();
  const out = new File([blob], croppedName(file?.name), { type: 'image/png' });
  originalDe.set(out, originalOf(file) || file);
  setFileSizeMm(out, recorte.physicalSizeMm);
  // Si el recorte sigue siendo una parte limpia de la página del PDF, el archivo
  // nuevo lo recuerda (para poder recortarlo otra vez sin perder calidad).
  const fuente = pdfSourceOf(recorte.dataUrl);
  if (fuente) setFilePdfSource(out, fuente);
  return out;
}

/**
 * Saca el borde liso de alrededor (la hoja en blanco que rodea al diseño).
 * Devuelve el archivo recortado, o null si no encontró un borde claro.
 * `recortar` = cropBest (lo pasa la pantalla): con él, una página de PDF se
 * vuelve a dibujar a alta definición; sin él se recortan los píxeles.
 */
export async function autoTrimFile(file, recortar = null) {
  const image = await fileToImage(file);
  // Más sensible que el "Detectar borde" de la ventana: un diseño chico en el
  // medio de una A4 ocupa pocas columnas/filas de la hoja.
  const r = await detectUniformBorder(image.dataUrl, { contentThreshold: 0.01 });
  if (!r || r.w < 4 || r.h < 4) return null;
  if (typeof recortar === 'function') {
    const mejor = await recortar(image, { mode: 'rect', rect: r });
    return croppedFile(file, {
      dataUrl: mejor.dataUrl,
      physicalSizeMm: image.physicalSizeMm
        ? { w: image.physicalSizeMm.w * mejor.frac.w, h: image.physicalSizeMm.h * mejor.frac.h }
        : null,
    });
  }
  const res = await cropRectFromDataUrl(image.dataUrl, r);
  return croppedFile(file, {
    dataUrl: res.dataUrl,
    physicalSizeMm: scaledSizeMm(image.physicalSizeMm, image.width, image.height, res.width, res.height),
  });
}
