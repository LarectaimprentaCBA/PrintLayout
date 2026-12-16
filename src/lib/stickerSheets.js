// PDF DE STICKERS DEL CLIENTE: un PDF de varias hojas (cada una con sus stickers)
// que se imprime A TAMAÑO EXACTO, centrado en un papel más grande (SRA3), con las
// marcas del plotter y el QR en el margen que sobra, y se corta hoja por hoja.
//
// El arte vive aparte (template.stickers.pdfId), NO en template.pdfBase64: así las
// marcas y el QR los dibuja la app, igual que en una grilla (mismo criterio que
// las planchas de tags). La hoja de la plantilla ES el papel (pageWidthMm ×
// pageHeightMm); el arte va corrido offsetXmm / offsetYmm adentro.
//
// Todo este archivo son cuentas PURAS (sin pantalla ni archivos) → se testea en node.

/**
 * Papeles VIEJOS de esta ventana (antes tenía su propia lista fija). Ya no se
 * ofrecen: la lista sale de los tamaños de hoja de la app (los de siempre + los
 * guardados por el usuario). Quedan solo para reabrir un trabajo armado con uno
 * de estos (su receta guardaba solo el id).
 */
export const STICKER_PAPERS = [
  { id: 'SRA3', nombre: 'SRA3 (320 × 450)', w: 320, h: 450 },
  { id: 'A3+', nombre: 'A3+ (330 × 483)', w: 330, h: 483 },
  { id: 'A3', nombre: 'A3 (297 × 420)', w: 297, h: 420 },
  { id: 'A4', nombre: 'A4 (210 × 297)', w: 210, h: 297 },
];

/** Cómo se corta una hoja. */
export const STICKER_MODES = [
  { id: 'cliente', nombre: 'Línea del cliente' },
  { id: 'contorno', nombre: 'Por el contorno' },
  { id: 'rectangulo', nombre: 'Rectángulo' },
  { id: 'ninguno', nombre: 'No cortar' },
];

export const STICKER_MARK_MARGIN_MM = 10;

// Borde entre el dibujo y el corte (contorno / rectángulo). Negativo = el corte
// entra en el dibujo (para que no quede filete blanco ni la línea del cliente).
export const BORDE_MIN_MM = -3;
export const BORDE_MAX_MM = 20;
export const BORDE_PASO_MM = 0.5;
export function clampBordeMm(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  const r = Math.round(n * 10) / 10;
  return Math.min(BORDE_MAX_MM, Math.max(BORDE_MIN_MM, r === 0 ? 0 : r));
}
const r3 = (v) => Math.round(v * 1000) / 1000;

export function isStickerSheet(template) {
  const st = template && template.stickers;
  return !!(st && ((typeof st.pdfId === 'string' && st.pdfId) || typeof st.pdfBase64 === 'string'));
}

/**
 * Papel en la misma orientación que el arte (hoja vertical → papel vertical).
 * Si el arte no entra ni girando el papel, se devuelve igual (ver `fitsOnPaper`).
 */
export function orientPaper(paper, artW, artH) {
  const corto = Math.min(paper.w, paper.h);
  const largo = Math.max(paper.w, paper.h);
  return artW > artH ? { w: largo, h: corto } : { w: corto, h: largo };
}

export function fitsOnPaper(paper, artW, artH, tol = 0.05) {
  return artW <= paper.w + tol && artH <= paper.h + tol;
}

/** Dónde cae el arte en el papel: centrado. */
export function artOffset(paper, artW, artH) {
  return { x: r3((paper.w - artW) / 2), y: r3((paper.h - artH) / 2) };
}

const fmtMm = (v) => String(Math.round(v * 10) / 10).replace('.', ',');

/**
 * Papeles que ofrece la ventana: los TAMAÑOS DE HOJA DE LA APP (`presets`, los de
 * siempre + los que guardó el usuario, ej. "Super A3" 322×472), sin repetir
 * medidas (A3 y A3 horizontal son el mismo papel: se gira solo según el arte).
 * Si el trabajo se armó con un papel que ya no está en la lista (`guardado`,
 * { w, h, label }), se agrega para no cambiárselo al reabrir.
 *   → [{ id, nombre, w, h }]
 */
export function stickerPaperOptions(presets, guardado = null) {
  const out = [];
  const visto = new Set();
  const clave = (w, h) => `${Math.round(Math.min(w, h) * 10)}x${Math.round(Math.max(w, h) * 10)}`;
  const agregar = (id, label, w, h) => {
    if (!(w > 0) || !(h > 0)) return;
    const k = clave(w, h);
    if (visto.has(k)) return;
    visto.add(k);
    const corto = Math.min(w, h); const largo = Math.max(w, h);
    const medida = `${fmtMm(corto)} × ${fmtMm(largo)}`;
    const base = String(label || '').replace(/\s*horizontal\s*/i, ' ').replace(/\s*\(.*\)\s*$/, '').trim() || medida;
    out.push({ id, nombre: `${base} (${medida})`, w: corto, h: largo });
  };
  for (const p of presets || []) agregar(String(p.id), p.label, Number(p.w), Number(p.h));
  if (guardado && guardado.w > 0 && guardado.h > 0) {
    const k = clave(guardado.w, guardado.h);
    if (!visto.has(k)) agregar('guardado', `${guardado.label || 'Papel'} — el de este trabajo`, guardado.w, guardado.h);
  }
  return out;
}

/** El papel con el que se armó un trabajo (receta nueva: `papel`; vieja: solo `paperId`). */
export function savedStickerPaper(receta) {
  const p = receta?.papel;
  if (p && Number(p.w) > 0 && Number(p.h) > 0) return { w: Number(p.w), h: Number(p.h), label: p.label || '' };
  const viejo = STICKER_PAPERS.find((x) => x.id === receta?.paperId);
  return viejo ? { w: viejo.w, h: viejo.h, label: viejo.id } : null;
}

/** Id de la opción con esas medidas (en cualquier orientación), o null. */
export function paperOptionFor(options, paper) {
  if (!paper) return null;
  const a = Math.min(paper.w, paper.h); const b = Math.max(paper.w, paper.h);
  const o = (options || []).find((x) => Math.abs(x.w - a) < 0.05 && Math.abs(x.h - b) < 0.05);
  return o ? o.id : null;
}

/**
 * El papel más chico de la lista donde el arte entra con lugar para las marcas;
 * si ninguno deja lugar, el más chico donde al menos entra; si no entra en
 * ninguno, el más grande. Devuelve el id (o null con la lista vacía).
 */
export function suggestPaper(artW, artH, options, markMarginMm = STICKER_MARK_MARGIN_MM) {
  const lista = [...(options || [])].sort((p, q) => p.w * p.h - q.w * q.h);
  if (!lista.length) return null;
  const entran = lista.filter((p) => fitsOnPaper(orientPaper(p, artW, artH), artW, artH));
  for (const p of entran) {
    const o = orientPaper(p, artW, artH);
    // Margen que queda a cada lado; las marcas (Ø 9 mm con su resguardo) tienen
    // que entrar en una esquina sin pisar el arte.
    const mx = (o.w - artW) / 2;
    const my = (o.h - artH) / 2;
    if (Math.max(mx, my) >= markMarginMm + 4.5) return p.id;
  }
  return (entran[0] || lista[lista.length - 1]).id;
}

export function shiftCuts(cortes, dx, dy) {
  return (cortes || []).map((poly) => poly.map(([x, y]) => [r3(x + dx), r3(y + dy)]));
}

export function bboxOf(poly) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const p of poly || []) {
    if (p[0] < x0) x0 = p[0];
    if (p[0] > x1) x1 = p[0];
    if (p[1] < y0) y0 = p[1];
    if (p[1] > y1) y1 = p[1];
  }
  if (!Number.isFinite(x0)) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// ---- Achicar la cantidad de puntos (Ramer–Douglas–Peucker) ----
function distSeg(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function rdp(pts, eps) {
  const n = pts.length;
  if (n < 3) return pts.slice();
  const keep = new Uint8Array(n);
  keep[0] = 1; keep[n - 1] = 1;
  const pila = [[0, n - 1]];
  while (pila.length) {
    const [i0, i1] = pila.pop();
    let peor = 0; let idx = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const d = distSeg(pts[i], pts[i0], pts[i1]);
      if (d > peor) { peor = d; idx = i; }
    }
    if (idx >= 0 && peor > eps) {
      keep[idx] = 1;
      pila.push([i0, idx], [idx, i1]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

/**
 * Menos puntos sin mover la línea más de `epsMm` (el PDF del cliente trae las
 * curvas partidas en miles de tramitos de 0,05 mm; el plotter no los necesita).
 * Un contorno cerrado sigue cerrado.
 */
export function simplifyCut(poly, epsMm = 0.03) {
  if (!Array.isArray(poly) || poly.length < 4) return poly;
  const cerrada = Math.abs(poly[0][0] - poly[poly.length - 1][0]) < 1e-6
    && Math.abs(poly[0][1] - poly[poly.length - 1][1]) < 1e-6;
  if (!cerrada) return rdp(poly, epsMm);
  // Cerrada: se parte en el punto más lejano del inicio para que el arranque
  // (un punto cualquiera de la curva) no quede como esquina obligada.
  const base = poly.slice(0, -1);
  let lejos = 0; let dmax = -1;
  for (let i = 1; i < base.length; i++) {
    const d = Math.hypot(base[i][0] - base[0][0], base[i][1] - base[0][1]);
    if (d > dmax) { dmax = d; lejos = i; }
  }
  const a = rdp(base.slice(0, lejos + 1), epsMm);
  const b = rdp([...base.slice(lejos), base[0]], epsMm);
  const out = [...a, ...b.slice(1)];
  return out.length >= 4 ? out : poly;
}

export function simplifyCuts(cortes, epsMm = 0.03) {
  return (cortes || []).map((p) => simplifyCut(p, epsMm).map(([x, y]) => [r3(x), r3(y)]));
}

/** Un rectángulo (cerrado) alrededor de cada figura, con `bordeMm` de aire. */
export function rectCutsFrom(cortes, bordeMm = 0) {
  const out = [];
  for (const poly of cortes || []) {
    const b = bboxOf(poly);
    if (!b || !(b.w > 0) || !(b.h > 0)) continue;
    const x0 = r3(b.x - bordeMm); const y0 = r3(b.y - bordeMm);
    const x1 = r3(b.x + b.w + bordeMm); const y1 = r3(b.y + b.h + bordeMm);
    if (!(x1 > x0) || !(y1 > y0)) continue;
    out.push([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]);
  }
  return out;
}

/**
 * Orden de lectura: por filas de arriba hacia abajo y, en cada fila, de
 * izquierda a derecha. (El plotter reordena igual; esto es para que las listas
 * y los tests sean estables.)
 */
export function sortCuts(cortes) {
  const con = (cortes || []).map((poly) => ({ poly, b: bboxOf(poly) })).filter((c) => c.b);
  con.sort((a, b) => (a.b.y + a.b.h / 2) - (b.b.y + b.b.h / 2));
  const filas = [];
  for (const c of con) {
    const cy = c.b.y + c.b.h / 2;
    const fila = filas[filas.length - 1];
    if (fila && Math.abs(cy - fila.cy) <= Math.max(2, Math.min(fila.h, c.b.h) * 0.5)) fila.items.push(c);
    else filas.push({ cy, h: c.b.h, items: [c] });
  }
  return filas.flatMap((f) => f.items.sort((a, b) => a.b.x - b.b.x).map((c) => c.poly));
}

/** Modo con que arranca cada hoja: la línea del cliente si la trae; si no, contorno. */
export function defaultModes(paginas) {
  return (paginas || []).map((p) => ((p?.cortes?.length ?? 0) > 0 ? 'cliente' : 'contorno'));
}

/**
 * Revisa una hoja ya ubicada en el papel. Devuelve avisos en castellano simple.
 *   cortes: polilíneas en mm DEL PAPEL.
 */
export function checkStickerPage(cortes, paper, markMarginMm = STICKER_MARK_MARGIN_MM) {
  const avisos = [];
  if (!cortes?.length) return avisos;
  let afuera = 0; let marca = 0;
  const m = markMarginMm;
  const esquinas = [[m, m], [paper.w - m, m], [m, paper.h - m], [paper.w - m, paper.h - m]];
  for (const poly of cortes) {
    const b = bboxOf(poly);
    if (!b) continue;
    if (b.x < m - 0.05 || b.y < m - 0.05 || b.x + b.w > paper.w - m + 0.05 || b.y + b.h > paper.h - m + 0.05) afuera++;
    // Resguardo de 6 mm alrededor del centro de cada marca.
    if (esquinas.some(([cx, cy]) => cx > b.x - 6 && cx < b.x + b.w + 6 && cy > b.y - 6 && cy < b.y + b.h + 6)) marca++;
  }
  if (afuera) avisos.push(`${afuera} ${afuera === 1 ? 'corte queda' : 'cortes quedan'} fuera de la zona que alcanza el plotter (entre las marcas). Usá un papel más grande.`);
  else if (marca) avisos.push(`${marca} ${marca === 1 ? 'corte pasa' : 'cortes pasan'} pegado a una marca de registro: el plotter puede no leerla bien.`);
  return avisos;
}

/**
 * Arma la plantilla del trabajo.
 *   pdfId            id del PDF del cliente (el archivo se guarda aparte; ver stickerPdfStore)
 *   pdfBase64        (alternativa, para tests) el PDF entero adentro de la plantilla
 *   paginas          [{ widthMm, heightMm }] (todas del mismo tamaño que la 1ª)
 *   paper            { w, h } ya orientado
 *   cortesArte       por hoja: polilíneas en mm DEL ARTE (origen arriba-izquierda de la página del PDF)
 *   receta           lo elegido en la ventana (para poder reabrirla): { paperId, modos[], bordeMm, tolerancia, lineasCliente[] }
 */
export function buildStickerTemplate({
  name, pdfId, pdfBase64, paginas, paper, cortesArte, receta, markMarginMm = STICKER_MARK_MARGIN_MM,
}) {
  const artW = paginas[0].widthMm;
  const artH = paginas[0].heightMm;
  const off = artOffset(paper, artW, artH);
  const n = paginas.length;
  const cortesPorPagina = [];
  for (let i = 0; i < n; i++) cortesPorPagina.push(shiftCuts(cortesArte?.[i] || [], off.x, off.y));
  // `cortes` (lo que mira el resto del programa para saber "esta hoja se corta")
  // = los de la primera hoja que tenga alguno.
  const primera = cortesPorPagina.find((c) => c.length > 0) || [];
  return {
    name,
    pdfBase64: null,
    singlePage: true,
    pageWidthMm: paper.w,
    pageHeightMm: paper.h,
    pageCount: n,
    pages: Array.from({ length: n }, () => ({ celdas: [] })),
    celdas: [],
    celdasDorso: [],
    cortes: primera,
    cortesPorPagina,
    markMarginMm,
    conQr: true,
    cutShape: 'rect',
    cutMarginMm: 0,
    stickers: {
      ...(pdfId ? { pdfId } : { pdfBase64 }),
      pageCount: n,
      artWmm: artW,
      artHmm: artH,
      offsetXmm: off.x,
      offsetYmm: off.y,
      receta: receta || null,
    },
  };
}

/** Cuántos cortes tiene cada hoja (para mostrar). */
export function cutCounts(template) {
  return (template?.cortesPorPagina || []).map((c) => c.length);
}
