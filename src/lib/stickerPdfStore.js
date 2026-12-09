// PDF de stickers del cliente: el archivo vive APARTE (userData/sticker-pdfs),
// la plantilla solo lleva `stickers.pdfId`. Acá se piden los bytes (una sola vez
// por archivo; quedan en memoria mientras se usa ese trabajo).
//
// Compatibilidad: si la plantilla trae `stickers.pdfBase64` (un trabajo abierto
// sin pasar por el main, o un test), se usa eso.

const MAX_EN_MEMORIA = 2;
const cache = new Map(); // clave → Promise<Uint8Array>

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Clave estable del PDF de una plantilla (para cachés). null si no es de stickers. */
export function stickerPdfKey(template) {
  const st = template?.stickers;
  if (!st) return null;
  if (typeof st.pdfId === 'string' && st.pdfId) return st.pdfId;
  if (typeof st.pdfBase64 === 'string' && st.pdfBase64) return `b64:${st.pdfBase64.length}`;
  return null;
}

function recordar(key, promesa) {
  cache.delete(key);
  cache.set(key, promesa);
  while (cache.size > MAX_EN_MEMORIA) cache.delete(cache.keys().next().value);
}

/** Deja en memoria los bytes de un PDF recién elegido (evita volver a pedirlos). */
export function rememberStickerPdf(pdfId, bytes) {
  if (pdfId && bytes) recordar(pdfId, Promise.resolve(bytes));
}

/** Bytes del PDF por id. NO modificar el Uint8Array devuelto (se comparte). */
export function stickerPdfBytesById(pdfId) {
  if (!pdfId) return Promise.resolve(null);
  if (cache.has(pdfId)) {
    const p = cache.get(pdfId);
    recordar(pdfId, p);
    return p;
  }
  const p = (async () => {
    const api = typeof window !== 'undefined' ? window.printlayout?.stickers : null;
    if (!api?.loadPdf) throw new Error('No se puede leer el PDF de stickers.');
    const r = await api.loadPdf(pdfId);
    if (!r) throw new Error('No se encuentra el PDF de stickers de este trabajo (¿se borró?).');
    return r instanceof Uint8Array ? r : new Uint8Array(r);
  })();
  recordar(pdfId, p);
  p.catch(() => cache.delete(pdfId));
  return p;
}

/** Bytes del PDF de una plantilla de stickers. */
export function stickerPdfBytes(template) {
  const st = template?.stickers;
  if (!st) return Promise.resolve(null);
  if (typeof st.pdfId === 'string' && st.pdfId) return stickerPdfBytesById(st.pdfId);
  if (typeof st.pdfBase64 === 'string' && st.pdfBase64) {
    const key = `b64:${st.pdfBase64.length}`;
    if (!cache.has(key)) recordar(key, Promise.resolve(base64ToBytes(st.pdfBase64)));
    return cache.get(key);
  }
  return Promise.resolve(null);
}
