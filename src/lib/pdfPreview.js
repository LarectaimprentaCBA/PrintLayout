// Renderiza la pagina 1 de un PDF (en base64) a un dataURL JPEG para
// usar como fondo visual del canvas. Cachea por hoja (id + bgKey).
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.mjs?url';
import { pageBackground } from './templates.js';
import { regionRenderSize } from './pdfRegion.js';
import { stickerPdfKey, stickerPdfBytes } from './stickerPdfStore.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const cache = new Map();

function base64ToBytes(base64) {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// Rasteriza todas las paginas de un PDF (bytes) a PNG dataURLs en el DPI
// pedido. Lo usa el flujo de impresion porque webContents.print() sobre un
// PDF cargado en Electron sale en blanco; imprimir HTML con <img> si funciona.
//
// PNG (lossless) en vez de JPEG: JPEG 0.92 corre (255,255,255) a tonos
// (252-254, 254, 255) por chroma subsampling, y eso le pide al driver una
// pizca de tinta cyan en el papel. Ademas snappeamos near-whites despues
// del render por si pdfjs introduce artifacts de antialiasing.
// Rasteriza todas las paginas de un PDF y devuelve, ademas del dataURL, el
// tamano fisico de cada pagina en mm. Util para importar PDFs "a curvas"
// (vectoriales puros, sin imagenes raster embebidas) como imagenes regulares
// del flujo: el placementMm permite que el editor y el auto-pack sepan el
// tamano objetivo, sin depender del DPI del archivo (que ni existe en un PDF
// vectorial).
export async function rasterizePdfPages(bytes, dpi = 300) {
  const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
  try {
    const out = [];
    const PT_TO_MM = 25.4 / 72;
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const vp1 = page.getViewport({ scale: 1 }); // unidades = pt
      const widthMm = vp1.width * PT_TO_MM;
      const heightMm = vp1.height * PT_TO_MM;
      const viewport = page.getViewport({ scale: dpi / 72 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      // Fondo blanco: muchos PDFs vienen transparentes y la celda quedaria
      // gris/transparente al imprimir.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      const dataUrl = canvas.toDataURL('image/png');
      out.push({
        dataUrl,
        widthPx: canvas.width,
        heightPx: canvas.height,
        widthMm,
        heightMm,
        pageIndex: i,
      });
    }
    return out;
  } finally {
    doc.destroy();
  }
}

/**
 * PURO. Qué páginas (1-based, en el orden pedido) rasterizar. `pageIndices`:
 * índices 0-based elegidos para imprimir (los fuera de rango se ignoran), o
 * null/vacío = todas.
 */
export function pagesToRender(pageIndices, numPages) {
  const n = Math.max(0, Number(numPages) || 0);
  if (!Array.isArray(pageIndices) || pageIndices.length === 0) {
    return Array.from({ length: n }, (_, i) => i + 1);
  }
  return pageIndices
    .filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < n)
    .map((idx) => idx + 1);
}

// `opts.pageIndices` (0-based): rasteriza SOLO esas hojas (imprimir "Actual" o
// un rango); sin eso, todas. Cada hoja se rasteriza una sola vez.
export async function renderPdfBytesToImages(bytes, dpi = 240, opts = {}) {
  const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
  try {
    const wanted = pagesToRender(opts?.pageIndices, doc.numPages);
    const rendered = new Map();
    for (const i of wanted) {
      if (rendered.has(i)) continue;
      const page = await doc.getPage(i);
      const viewport = page.getViewport({ scale: dpi / 72 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      // Fondo blanco explicito: el PDF puede ser transparente y la impresora
      // entonces deja la celda en gris/transparente.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      // Snap near-whites a blanco puro (mismo criterio que normalizeImageToSrgb).
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const px = data.data;
      const SNAP_MIN = 253;
      const SNAP_DEV = 2;
      for (let p = 0; p < px.length; p += 4) {
        const r = px[p];
        const g = px[p + 1];
        const b = px[p + 2];
        const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
        const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
        if (min >= SNAP_MIN && max - min <= SNAP_DEV) {
          px[p] = 255;
          px[p + 1] = 255;
          px[p + 2] = 255;
        }
      }
      ctx.putImageData(data, 0, 0);
      rendered.set(i, canvas.toDataURL('image/png'));
    }
    return wanted.map((i) => rendered.get(i));
  } finally {
    doc.destroy();
  }
}

// Rasteriza paginas elegidas de un PDF a un formato/calidad arbitrario. Usado
// por el modal "PDF a imagen": el usuario elige DPI + formato (JPG/PNG) y
// guarda cada pagina como archivo.
// - pageIndices: array de indices 1-based; si null, todas.
// - format: 'image/jpeg' | 'image/png'
// - quality: solo aplica a JPEG (0..1)
// - as: 'dataurl' (default, para thumbs/preview) | 'arraybuffer' (para
//   guardar al disco — evita el limite practico de canvas.toDataURL que a
//   alto DPI devuelve "data:," vacio porque V8 no puede construir el string
//   base64 gigante).
// - onProgress: callback(donePages, totalPages) opcional para feedback UI.
export async function rasterizePdfPagesAt(bytes, opts = {}) {
  const {
    dpi = 150,
    format = 'image/png',
    quality = 0.92,
    pageIndices = null,
    as = 'dataurl',
    onProgress = null,
  } = opts;
  // Clonar: pdfjs transfiere ownership del ArrayBuffer al worker. Si el caller
  // reusa los bytes (thumbs + render final), la segunda llamada recibe un
  // ArrayBuffer detached y revienta.
  const data = bytes.slice();
  const doc = await pdfjsLib.getDocument({ data }).promise;
  try {
    const total = doc.numPages;
    const indices = Array.isArray(pageIndices) && pageIndices.length > 0
      ? pageIndices.filter((i) => i >= 1 && i <= total)
      : Array.from({ length: total }, (_, k) => k + 1);
    const out = [];
    const PT_TO_MM = 25.4 / 72;
    let done = 0;
    for (const i of indices) {
      const page = await doc.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const widthMm = vp1.width * PT_TO_MM;
      const heightMm = vp1.height * PT_TO_MM;
      const viewport = page.getViewport({ scale: dpi / 72 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      // Fondo blanco siempre: JPEG no soporta transparencia y PNG vacio sale
      // gris al verlo en visores.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;

      const entry = {
        pageIndex: i,
        widthPx: canvas.width,
        heightPx: canvas.height,
        widthMm,
        heightMm,
      };

      if (as === 'arraybuffer') {
        const blob = await new Promise((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error(
              `Render fallido a ${canvas.width}×${canvas.height}px (demasiado grande para el navegador). Probá un DPI menor.`,
            ))),
            format,
            quality,
          );
        });
        entry.buffer = await blob.arrayBuffer();
        entry.byteLength = entry.buffer.byteLength;
      } else {
        const dataUrl = format === 'image/jpeg'
          ? canvas.toDataURL('image/jpeg', quality)
          : canvas.toDataURL('image/png');
        if (!dataUrl || dataUrl.length < 30) {
          throw new Error(
            `Render fallido a ${canvas.width}×${canvas.height}px (canvas demasiado grande para toDataURL). Probá un DPI menor.`,
          );
        }
        entry.dataUrl = dataUrl;
      }

      out.push(entry);
      done += 1;
      onProgress?.(done, indices.length);
    }
    return out;
  } finally {
    doc.destroy();
  }
}

// Dibuja SOLO una parte de una página, a alta definición. `region` = fracciones
// (0..1) de la página: { x, y, w, h }. Lo usa el recorte (cropBest.js) para que
// una pieza chica sacada de una hoja grande no quede pixelada: en vez de
// recortar la página ya achicada, se vuelve a dibujar esa zona desde el PDF.
//   maxPx / maxDpi: hasta dónde se agranda (lado largo en px, y tope de ppp).
//   minPx: si el dibujo no llega a ese lado largo, no mejora nada → null.
// Devuelve { canvas, dpi, widthMm, heightMm } o null.
export async function renderPdfRegion(bytes, pageIndex, region, opts = {}) {
  const { maxPx = 3000, maxDpi = 1200, minPx = 0 } = opts;
  // Clonar: pdfjs se queda con el buffer que recibe.
  const doc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
  try {
    if (!(pageIndex >= 1) || pageIndex > doc.numPages) return null;
    const page = await doc.getPage(pageIndex);
    const vp1 = page.getViewport({ scale: 1 }); // unidades = pt
    const t = regionRenderSize(vp1.width, vp1.height, region, { maxPx, maxDpi });
    if (!t || Math.max(t.w, t.h) < minPx) return null;
    const scale = t.dpi / 72;
    const viewport = page.getViewport({
      scale,
      offsetX: -region.x * vp1.width * scale,
      offsetY: -region.y * vp1.height * scale,
    });
    const canvas = document.createElement('canvas');
    canvas.width = t.w;
    canvas.height = t.h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    const PT_TO_MM = 25.4 / 72;
    return {
      canvas,
      dpi: t.dpi,
      widthMm: vp1.width * region.w * PT_TO_MM,
      heightMm: vp1.height * region.h * PT_TO_MM,
    };
  } finally {
    doc.destroy();
  }
}

// Lo mismo que renderPdfRegion pero para VARIAS partes, abriendo el PDF una
// sola vez (las piezas de una hoja armada: 25 tarjetas = 25 partes).
//   partes: [{ pageIndex, region }]   → para cada una, en orden, alguna de:
//   { blob (PNG), w, h, dpi, widthMm, heightMm }  o null si no se pudo.
export async function renderPdfRegions(bytes, partes, opts = {}) {
  const { maxPx = 3000, maxDpi = 400 } = opts;
  const doc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
  const PT_TO_MM = 25.4 / 72;
  const out = [];
  try {
    const paginas = new Map();
    for (const { pageIndex, region } of partes) {
      try {
        if (!(pageIndex >= 1) || pageIndex > doc.numPages) { out.push(null); continue; }
        if (!paginas.has(pageIndex)) paginas.set(pageIndex, await doc.getPage(pageIndex));
        const page = paginas.get(pageIndex);
        const vp1 = page.getViewport({ scale: 1 });
        const t = regionRenderSize(vp1.width, vp1.height, region, { maxPx, maxDpi });
        if (!t) { out.push(null); continue; }
        const scale = t.dpi / 72;
        const viewport = page.getViewport({
          scale,
          offsetX: -region.x * vp1.width * scale,
          offsetY: -region.y * vp1.height * scale,
        });
        const canvas = document.createElement('canvas');
        canvas.width = t.w;
        canvas.height = t.h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport }).promise;
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        canvas.width = 0; // suelta la memoria del lienzo enseguida
        out.push(blob ? {
          blob, w: t.w, h: t.h, dpi: t.dpi,
          widthMm: vp1.width * region.w * PT_TO_MM,
          heightMm: vp1.height * region.h * PT_TO_MM,
        } : null);
      } catch (err) {
        console.warn('No se pudo dibujar una pieza del PDF:', err);
        out.push(null);
      }
    }
    return out;
  } finally {
    doc.destroy();
  }
}

// Renderiza el fondo de la hoja `pageIndex` (pagina 1 de SU pdfBase64) a JPEG.
// En plantillas multi-hoja (combo pages=[A,A,B]) cada hoja tiene su propio
// fondo: la hoja 3 (B) muestra sus instrucciones/QR, no el de A. `pageBackground`
// resuelve el pdfBase64 per-hoja (o el top-level) y da una bgKey estable para
// cachear por hoja (A y A comparten; B es otra). Cachea por id:bgKey:dpi.
export async function renderPdfPage1Preview(template, dpi = 96, pageIndex = 0) {
  const { b64, bgKey } = pageBackground(template, pageIndex);
  if (!b64) return null;
  const key = `${template.id}:${bgKey}:${dpi}`;
  if (cache.has(key)) return cache.get(key);

  const bytes = base64ToBytes(b64);
  const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
  try {
    const page = await doc.getPage(1);
    // pdf.js: 1 unidad = 1pt. Para dpi pasamos scale = dpi / 72.
    const viewport = page.getViewport({ scale: dpi / 72 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    cache.set(key, dataUrl);
    return dataUrl;
  } finally {
    doc.destroy();
  }
}

// PDF de STICKERS: la hoja `pageIndex` (0 = primera) tal como queda en el papel:
// papel blanco con la página del PDF a tamaño exacto, corrida a su lugar.
export async function renderStickerSheetPreview(template, pageIndex = 0, dpi = 96) {
  const st = template?.stickers;
  const pdfKey = stickerPdfKey(template);
  if (!pdfKey) return null;
  const key = `stk:${pdfKey}:${pageIndex}:${dpi}:${template.pageWidthMm}x${template.pageHeightMm}:${st.offsetXmm},${st.offsetYmm}`;
  if (cache.has(key)) return cache.get(key);
  // pdf.js se queda con el buffer que recibe: se le da una copia.
  const doc = await pdfjsLib.getDocument({ data: (await stickerPdfBytes(template)).slice() }).promise;
  try {
    if (doc.numPages < pageIndex + 1) return null;
    const page = await doc.getPage(pageIndex + 1);
    const k = dpi / 25.4; // px por mm
    const viewport = page.getViewport({ scale: dpi / 72 });
    const arte = document.createElement('canvas');
    arte.width = Math.ceil(viewport.width);
    arte.height = Math.ceil(viewport.height);
    const actx = arte.getContext('2d');
    actx.fillStyle = '#ffffff';
    actx.fillRect(0, 0, arte.width, arte.height);
    await page.render({ canvasContext: actx, viewport }).promise;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(template.pageWidthMm * k);
    canvas.height = Math.ceil(template.pageHeightMm * k);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(arte, st.offsetXmm * k, st.offsetYmm * k, st.artWmm * k, st.artHmm * k);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    cache.set(key, dataUrl);
    return dataUrl;
  } finally {
    doc.destroy();
  }
}

// Plancha de TAGS: renderiza el arte del FRENTE (página 1) o del DORSO (página 2)
// del PDF de la plancha, para la vista previa y para las miniaturas con las que
// se elige la plancha. Cachea por plantilla + cara + dpi (y largo del PDF, por si
// se vuelve a subir la plancha con el mismo id).
export async function renderTagArtPreview(template, face = 'front', dpi = 96) {
  const b64 = template?.tags?.pdfBase64;
  if (!b64) return null;
  const pageNo = face === 'back' ? 2 : 1;
  const key = `${template.id}:tags:${pageNo}:${dpi}:${b64.length}`;
  if (cache.has(key)) return cache.get(key);

  const doc = await pdfjsLib.getDocument({ data: base64ToBytes(b64) }).promise;
  try {
    if (doc.numPages < pageNo) return null;
    const page = await doc.getPage(pageNo);
    const viewport = page.getViewport({ scale: dpi / 72 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    cache.set(key, dataUrl);
    return dataUrl;
  } finally {
    doc.destroy();
  }
}
