// PDF "ARMADO" → PIEZAS SUELTAS en la hoja en blanco.
//
// Un PDF hecho en Corel o en Canva con varias tarjetas (stickers, etiquetas…)
// en una hoja: en vez de traer la página entera como UNA imagen, se trae cada
// pieza por separado, en el mismo lugar y a la misma medida. Una "pieza" es lo
// que se ve en ese recuadro: la foto con lo que tenga encima (textos, formas).
//
// Dónde está cada pieza lo encuentra python/split_pdf_pieces.py (lee el dibujo
// del PDF, respetando los recortes tipo PowerClip). Las imágenes las dibuja la
// app con pdf.js (renderPdfRegions), igual que la página entera.
//
// Este archivo son cuentas PURAS (sin pantalla) → se prueba en node.

const MISMA_MEDIDA_MM = 0.5;

const piezaValida = (x) => [x?.x, x?.y, x?.w, x?.h].every(Number.isFinite) && x.w > 0 && x.h > 0
  && [x?.mm?.x, x?.mm?.y].every(Number.isFinite)
  && [x?.mm?.w, x?.mm?.h].every((v) => Number.isFinite(v) && v > 0);

/**
 * ¿Vale la pena preguntar? Solo si alguna página tiene 2 piezas o más (con
 * una sola, separar no cambia nada).
 *   pages: [{ pageIndex, widthMm, heightMm, unread, pieces: [{ x, y, w, h, mm }] }]
 * → { total, paginas } o null. `paginas` = todas las que tienen alguna pieza
 *   (al separar, cada página trae sus piezas, aunque sea una; una página sin
 *   nada a la vista, como un dorso liso con marcas o una vacía, no trae nada).
 */
export function piecesWorthAsking(pages) {
  const lista = (Array.isArray(pages) ? pages : [])
    .filter((p) => !p?.unread && Array.isArray(p?.pieces))
    .map((p) => ({ ...p, pieces: p.pieces.filter(piezaValida) }))
    .filter((p) => p.pieces.length);
  if (!lista.some((p) => p.pieces.length >= 2)) return null;
  return { total: lista.reduce((s, p) => s + p.pieces.length, 0), paginas: lista };
}

/**
 * Dónde cae cada pieza en la hoja (mm).
 *   - Si la hoja es del MISMO tamaño que la página del PDF: cada pieza en su
 *     lugar exacto (lo que el usuario armó en Corel/Canva).
 *   - Si no: el grupo de piezas de esa página queda centrado en la hoja, sin
 *     cambiar las distancias entre ellas.
 *   - Varias páginas: cada página un poco corrida de la anterior (como al
 *     pegar), para que no queden justo una encima de la otra.
 * → [{ pageIndex, index, x, y, w, h }] en el orden de `paginas`.
 */
export function placePieces(paper, paginas) {
  const out = [];
  (paginas || []).forEach((pg, k) => {
    const piezas = pg.pieces || [];
    if (!piezas.length) return;
    const misma = Math.abs(pg.widthMm - paper.w) <= MISMA_MEDIDA_MM && Math.abs(pg.heightMm - paper.h) <= MISMA_MEDIDA_MM;
    let ox = 0;
    let oy = 0;
    if (!misma) {
      const x0 = Math.min(...piezas.map((p) => p.mm.x));
      const y0 = Math.min(...piezas.map((p) => p.mm.y));
      const x1 = Math.max(...piezas.map((p) => p.mm.x + p.mm.w));
      const y1 = Math.max(...piezas.map((p) => p.mm.y + p.mm.h));
      ox = (paper.w - (x1 - x0)) / 2 - x0;
      oy = (paper.h - (y1 - y0)) / 2 - y0;
    }
    const corr = (k % 8) * 6;
    piezas.forEach((p, index) => {
      out.push({
        pageIndex: pg.pageIndex,
        index,
        x: r2(p.mm.x + ox + corr),
        y: r2(p.mm.y + oy + corr),
        w: r2(p.mm.w),
        h: r2(p.mm.h),
      });
    });
  });
  return out;
}

/**
 * Al separar: las páginas que el lector NO pudo mirar (demasiado complejas, o
 * más allá de las primeras 50) entran enteras, como siempre, para no perder
 * nada. Las que sí miró y no tienen piezas (vacías, solo marcas) no entran.
 *   pages = lo que devolvió el lector (todas las que miró).
 */
export function wholePages(pageCount, pages) {
  const miradas = new Set((pages || []).filter((p) => !p?.unread).map((p) => p.pageIndex));
  const n = Math.max(0, Math.floor(Number(pageCount) || 0));
  return Array.from({ length: n }, (_, i) => i + 1).filter((i) => !miradas.has(i));
}

/** Región (fracciones de la página) de una pieza, recortada a la página. */
export function pieceRegion(p) {
  const x = clamp01(p.x);
  const y = clamp01(p.y);
  return { x, y, w: Math.max(1e-6, Math.min(1 - x, p.w)), h: Math.max(1e-6, Math.min(1 - y, p.h)) };
}

/** Nombre de la imagen de una pieza: "tarjetas p1 #3". */
export function pieceName(baseName, pageIndex, index, varias) {
  return `${baseName}${varias ? ` p${pageIndex}` : ''} #${index + 1}`;
}

function clamp01(v) {
  return Math.max(0, Math.min(1, Number(v) || 0));
}

function r2(v) {
  return Math.round(v * 100) / 100;
}
