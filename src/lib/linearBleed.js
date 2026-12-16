// "Extender color en el borde" para grillas con CORTE LINEAL (guillotina).
//
// En el corte lineal las piezas van pegadas y las 4 líneas de afuera caen justo
// sobre el borde del bloque. Si la impresión sale apenas corrida, la cuchilla
// de esas líneas cae sobre papel blanco y la pieza del borde queda con un filo
// blanco. La solución: alrededor del BLOQUE (solo hacia afuera, nunca entre
// piezas) se pinta una franja de N mm con el color del propio borde de cada
// pieza: la última columna/fila de píxeles de la foto, estirada hacia afuera.
// El corte no se mueve y las piezas siguen saliendo del tamaño exacto.
//
// Este archivo tiene (a) las cuentas PURAS (testeables en Node) y (b) el armado
// de las franjas con canvas (solo navegador), con caché.

export const LINEAR_BLEED_DEFAULT_MM = 1.5;
export const LINEAR_BLEED_MAX_MM = 5;
export const LINEAR_BLEED_STEP_MM = 0.5;

/** PURO. Cuántos mm extender en esta hoja (0 = apagado o no corresponde). */
export function linearBleedMm(template) {
  if (!template || template.linearCut !== true) return 0;
  if ((template.cutShape ?? 'rect') !== 'rect') return 0;
  const v = Number(template.linearBleedMm);
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.min(v, LINEAR_BLEED_MAX_MM);
}

/** PURO. Redondea y limita un valor del control (− / +). */
export function clampLinearBleedMm(v) {
  const n = Math.round((Number(v) || 0) * 10) / 10;
  return Math.max(0, Math.min(LINEAR_BLEED_MAX_MM, n));
}

/**
 * PURO. Para cada celda, qué lados dan al borde de AFUERA del bloque (ahí no
 * hay vecina y el corte cae sobre el borde). { l, t, r, b } booleanos.
 */
export function perimeterSides(cells, eps = 0.05) {
  if (!Array.isArray(cells) || cells.length === 0) return [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of cells) {
    minX = Math.min(minX, c.x);
    minY = Math.min(minY, c.y);
    maxX = Math.max(maxX, c.x + c.w);
    maxY = Math.max(maxY, c.y + c.h);
  }
  return cells.map((c) => ({
    l: Math.abs(c.x - minX) < eps,
    t: Math.abs(c.y - minY) < eps,
    r: Math.abs(c.x + c.w - maxX) < eps,
    b: Math.abs(c.y + c.h - maxY) < eps,
  }));
}

/**
 * PURO. Lados a extender: los del perímetro que la foto dibujada TOCA. Con
 * "Enteras" la foto puede no llegar al borde de la celda; ahí el borde ya es
 * papel blanco y no hay nada que estirar. `drawn` = dónde va la foto (mm).
 */
export function sidesToExtend(cell, drawn, sides, eps = 0.02) {
  if (!sides || !drawn) return { l: false, t: false, r: false, b: false };
  return {
    l: !!sides.l && drawn.x <= cell.x + eps,
    t: !!sides.t && drawn.y <= cell.y + eps,
    r: !!sides.r && drawn.x + drawn.w >= cell.x + cell.w - eps,
    b: !!sides.b && drawn.y + drawn.h >= cell.y + cell.h - eps,
  };
}

/**
 * PURO. Rectángulos (mm, origen arriba-izquierda) de las franjas: una por lado
 * (a lo largo de la foto dibujada) y una por esquina donde se juntan dos lados.
 * kind: 'l' | 'r' | 't' | 'b' | 'tl' | 'tr' | 'bl' | 'br'.
 * `overlap`: cuánto se mete cada franja HACIA ADENTRO de la celda (es del mismo
 * color que la orilla, no se nota) para que no quede una rayita clara entre la
 * foto y la franja al imprimir.
 */
export function bleedStripRects(cell, drawn, on, ext, overlap = 0) {
  const e = Number(ext) || 0;
  if (e <= 0 || !on) return [];
  const ov = Math.max(0, Number(overlap) || 0);
  const out = [];
  const x0 = cell.x, y0 = cell.y, x1 = cell.x + cell.w, y1 = cell.y + cell.h;
  if (on.l) out.push({ kind: 'l', rect: { x: x0 - e, y: drawn.y, w: e + ov, h: drawn.h } });
  if (on.r) out.push({ kind: 'r', rect: { x: x1 - ov, y: drawn.y, w: e + ov, h: drawn.h } });
  if (on.t) out.push({ kind: 't', rect: { x: drawn.x, y: y0 - e, w: drawn.w, h: e + ov } });
  if (on.b) out.push({ kind: 'b', rect: { x: drawn.x, y: y1 - ov, w: drawn.w, h: e + ov } });
  if (on.t && on.l) out.push({ kind: 'tl', rect: { x: x0 - e, y: y0 - e, w: e, h: e } });
  if (on.t && on.r) out.push({ kind: 'tr', rect: { x: x1, y: y0 - e, w: e, h: e } });
  if (on.b && on.l) out.push({ kind: 'bl', rect: { x: x0 - e, y: y1, w: e, h: e } });
  if (on.b && on.r) out.push({ kind: 'br', rect: { x: x1, y: y1, w: e, h: e } });
  return out;
}

/**
 * PURO. Rect dibujado de una foto "Enteras" (contain) dentro de la celda, en mm
 * (misma cuenta que la vista y la impresión: centrada, sin deformar).
 */
export function containRect(cell, imgW, imgH) {
  if (!(imgW > 0) || !(imgH > 0)) return { x: cell.x, y: cell.y, w: cell.w, h: cell.h };
  const s = Math.min(cell.w / imgW, cell.h / imgH);
  const w = imgW * s, h = imgH * s;
  return { x: cell.x + (cell.w - w) / 2, y: cell.y + (cell.h - h) / 2, w, h };
}

/**
 * PURO. Recorte en PÍXELES de la imagen de origen (misma cuenta que
 * cropImageDataUrl): `rect` en las unidades de image.width/height, o null =
 * la imagen entera.
 */
export function sourcePixelRect(rect, naturalW, naturalH, viewW, viewH) {
  if (!rect) return { sx: 0, sy: 0, sw: naturalW, sh: naturalH };
  const scaleX = naturalW / viewW;
  const scaleY = naturalH / viewH;
  const sx = Math.max(0, Math.round(rect.x * scaleX));
  const sy = Math.max(0, Math.round(rect.y * scaleY));
  const sw = Math.max(1, Math.round(rect.w * scaleX));
  const sh = Math.max(1, Math.round(rect.h * scaleY));
  return { sx, sy, sw: Math.max(1, Math.min(sw, naturalW - sx)), sh: Math.max(1, Math.min(sh, naturalH - sy)) };
}

// ---------------------------------------------------------------------------
// (b) Navegador: las franjas como imágenes de 1 píxel de ancho (o alto).

const cache = new Map(); // clave → Promise<strips>
const CACHE_MAX = 300;

function loadImg(src) {
  return new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('No se pudo abrir la imagen para extender el color.'));
    i.src = src;
  });
}

function huellaDataUrl(d) {
  const s = String(d || '');
  const m = Math.floor(s.length / 2);
  return `${s.length}:${s.slice(64, 96)}:${s.slice(m, m + 32)}:${s.slice(-32)}`;
}

/**
 * Navegador. Las 4 orillas de la parte visible de la foto, ya orientadas como
 * quedan en el PAPEL (`rotate180`: el dorso que se imprime girado). Devuelve
 * { l, r, t, b } (canvas de 1×alto o ancho×1, con su `dataUrl`) y los colores
 * de las 4 esquinas { tl, tr, bl, br } como [r, g, b, a] (0–255).
 *
 * `rect`: recorte en unidades de image.width/height (el de "Rellenar"), o null.
 */
export function getEdgeStrips(image, rect, { rotate180 = false } = {}) {
  const key = [
    image.id, huellaDataUrl(image.dataUrl), image.width, image.height,
    rect ? `${rect.x.toFixed(3)},${rect.y.toFixed(3)},${rect.w.toFixed(3)},${rect.h.toFixed(3)}` : 'full',
    rotate180 ? 'r' : 'n',
  ].join('|');
  if (cache.has(key)) return cache.get(key);
  const p = (async () => {
    const img = await loadImg(image.dataUrl);
    const nw = img.naturalWidth, nh = img.naturalHeight;
    const { sx, sy, sw, sh } = sourcePixelRect(rect, nw, nh, image.width || nw, image.height || nh);
    // Una orilla: copia 1 columna (o fila) de píxeles sin suavizar. `flip`
    // invierte el orden (la foto girada 180°).
    const orilla = (col, fx, fy, w, h, flip) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      if (flip) {
        if (col) { ctx.translate(0, h); ctx.scale(1, -1); } else { ctx.translate(w, 0); ctx.scale(-1, 1); }
      }
      ctx.drawImage(img, fx, fy, col ? 1 : w, col ? h : 1, 0, 0, w, h);
      return c;
    };
    const izq = orilla(true, sx, sy, 1, sh, rotate180);
    const der = orilla(true, sx + sw - 1, sy, 1, sh, rotate180);
    const arr = orilla(false, sx, sy, sw, 1, rotate180);
    const aba = orilla(false, sx, sy + sh - 1, sw, 1, rotate180);
    // Girada 180°: lo que en el papel queda a la izquierda es la derecha de la
    // foto, y lo de arriba es lo de abajo.
    const strips = rotate180
      ? { l: der, r: izq, t: aba, b: arr }
      : { l: izq, r: der, t: arr, b: aba };
    const px = (c, x, y) => Array.from(c.getContext('2d').getImageData(x, y, 1, 1).data);
    const out = {};
    for (const k of ['l', 'r', 't', 'b']) {
      const c = strips[k];
      out[k] = { canvas: c, dataUrl: c.toDataURL('image/png'), w: c.width, h: c.height };
    }
    out.corners = {
      tl: px(strips.l, 0, 0),
      bl: px(strips.l, 0, strips.l.height - 1),
      tr: px(strips.r, 0, 0),
      br: px(strips.r, 0, strips.r.height - 1),
    };
    return out;
  })();
  cache.set(key, p);
  p.catch(() => cache.delete(key));
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return p;
}
