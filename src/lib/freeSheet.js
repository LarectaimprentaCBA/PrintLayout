// HOJA EN BLANCO (estilo Corel): una hoja de papel donde se tiran imágenes y se
// mueven / agrandan libremente, viendo siempre las medidas reales en mm.
// PURO: solo cuentas, sin pantalla.
//
// Un objeto de la hoja:
//   { id, imageId, x, y, w, h, rot }
//     x, y  = esquina de arriba a la izquierda, en mm desde la esquina de la hoja
//     w, h  = tamaño EN LA HOJA en mm (la imagen llena esa caja: si la caja no
//             tiene la proporción de la imagen, sale deformada, como en Corel)
//     rot   = giro de la imagen adentro de la caja: 0 / 90 / 180 / 270 (horario)
// El orden de la lista es el orden de las capas: el último queda arriba.

import { resizeBox, setBoxSize } from './imageBox.js';

// Otros tamaños comunes, DESPUÉS de los tamaños de hoja de la app (ver
// `freeSheetPapers`). Sin "SRA3 320×450": no es el papel del taller (el Super A3
// configurado en la app es 322×472) y confundía.
export const PAPELES = [
  { id: 'A4', nombre: 'A4', w: 210, h: 297 },
  { id: 'A3', nombre: 'A3', w: 297, h: 420 },
  { id: 'A5', nombre: 'A5', w: 148, h: 210 },
  { id: 'carta', nombre: 'Carta', w: 215.9, h: 279.4 },
  { id: 'oficio', nombre: 'Oficio', w: 215.9, h: 355.6 },
  { id: '10x15', nombre: '10 × 15', w: 100, h: 150 },
  { id: '13x18', nombre: '13 × 18', w: 130, h: 180 },
];

export const PAPEL_MIN_MM = 20;
export const PAPEL_MAX_MM = 2000;
export const OBJETO_MIN_MM = 1;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r2 = (v) => Math.round(v * 100) / 100;

/** Medida de papel válida (o null). `apaisada` da vuelta ancho y alto. */
export function paperSize(w, h, apaisada = false) {
  const a = Number(w);
  const b = Number(h);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return null;
  const cw = clamp(a, PAPEL_MIN_MM, PAPEL_MAX_MM);
  const ch = clamp(b, PAPEL_MIN_MM, PAPEL_MAX_MM);
  const corto = Math.min(cw, ch);
  const largo = Math.max(cw, ch);
  return apaisada ? { w: largo, h: corto } : { w: corto, h: largo };
}

/** ¿Qué papel de la lista es este tamaño? (para marcarlo en el selector) */
export function paperIdOf(paper, lista = PAPELES) {
  if (!paper) return null;
  const corto = Math.min(paper.w, paper.h);
  const largo = Math.max(paper.w, paper.h);
  const p = lista.find((x) => Math.abs(x.w - corto) < 0.2 && Math.abs(x.h - largo) < 0.2);
  return p ? p.id : null;
}

/**
 * Lista del selector de hoja: PRIMERO los tamaños de hoja de la app (`presets`:
 * los de siempre + los guardados, ej. "Super A3" 322×472), después los otros
 * tamaños comunes que no estén ya. Sin repetir medidas (A3 y A3 horizontal son
 * el mismo papel; la orientación se elige aparte).
 *   → [{ id, nombre, w, h, grupo: 'app' | 'otros' }]  (w = lado corto)
 */
export function freeSheetPapers(presets = []) {
  const out = [];
  const visto = new Set();
  const clave = (w, h) => `${Math.round(Math.min(w, h) * 10)}x${Math.round(Math.max(w, h) * 10)}`;
  const fmt = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
  for (const p of presets || []) {
    const w = Number(p?.w); const h = Number(p?.h);
    if (!(w > 0) || !(h > 0) || visto.has(clave(w, h))) continue;
    visto.add(clave(w, h));
    const corto = Math.min(w, h); const largo = Math.max(w, h);
    const base = String(p.label || '').replace(/\s*horizontal\s*/i, ' ').replace(/\s*\(.*\)\s*$/, '').trim();
    out.push({ id: `app:${p.id}`, nombre: `${base || 'Hoja'} (${fmt(corto)} × ${fmt(largo)})`, w: corto, h: largo, grupo: 'app' });
  }
  for (const p of PAPELES) {
    if (visto.has(clave(p.w, p.h))) continue;
    visto.add(clave(p.w, p.h));
    out.push({ ...p, grupo: 'otros' });
  }
  return out;
}

/**
 * Tamaño "real" de una imagen en mm: el que trae (PDF, o foto con su
 * resolución) y, si no trae ninguno, como impresa a 300 ppp.
 */
export function naturalSizeMm(image) {
  const f = image?.physicalSizeMm;
  if (f && f.w > 0 && f.h > 0) return { w: f.w, h: f.h, origen: 'real' };
  const W = Math.max(1, Number(image?.width) || 1);
  const H = Math.max(1, Number(image?.height) || 1);
  return { w: (W * 25.4) / 300, h: (H * 25.4) / 300, origen: 'ppp' };
}

/** Tamaño natural teniendo en cuenta el giro del objeto. */
export function naturalSizeOf(item, image) {
  const n = naturalSizeMm(image);
  return item?.rot === 90 || item?.rot === 270 ? { w: n.h, h: n.w, origen: n.origen } : n;
}

/**
 * Después de RECORTAR (y quizás deformar) una imagen de la hoja.
 *   vieja    = la imagen antes; cambios = lo que devuelve la ventana de recortar
 *   info     = { frac: { w, h }, sx, sy }: qué parte del ancho/alto quedó y la
 *              deformación (de la ventana de recortar; puede faltar)
 * → { cambios, items }
 *   cambios = los de la imagen, con su medida real en mm (`physicalSizeMm`):
 *             lo que quedó mide lo mismo que medía en la imagen entera. Sin esto,
 *             una imagen sin medida (se mide a 300 ppp) que se volvía a dibujar
 *             desde el PDF con más píxeles "crecía" de golpe.
 *   items   = los objetos que usan esa imagen, achicados lo mismo que la imagen
 *             (conservan su escala y su centro).
 */
export function afterCrop(items, vieja, cambios, info = null) {
  const antes = naturalSizeMm(vieja);
  const fw = info?.frac?.w > 0 ? info.frac.w : null;
  const fh = info?.frac?.h > 0 ? info.frac.h : null;
  const sx = info?.sx > 0 ? info.sx : 1;
  const sy = info?.sy > 0 ? info.sy : 1;
  let fuera = cambios;
  let despues;
  if (fw && fh) {
    despues = { w: antes.w * fw * sx, h: antes.h * fh * sy };
    const f = cambios?.physicalSizeMm;
    if (!(f && f.w > 0 && f.h > 0)) fuera = { ...cambios, physicalSizeMm: despues };
    else despues = { w: f.w, h: f.h };
  } else {
    despues = naturalSizeMm({ ...vieja, ...cambios });
  }
  const kx = despues.w / antes.w;
  const ky = despues.h / antes.h;
  if (!(kx > 0) || !(ky > 0) || !Number.isFinite(kx) || !Number.isFinite(ky)) return { cambios: fuera, items };
  return {
    cambios: fuera,
    items: items.map((it) => {
      if (it.imageId !== vieja.id) return it;
      const girada = it.rot === 90 || it.rot === 270;
      const w = Math.max(OBJETO_MIN_MM, it.w * (girada ? ky : kx));
      const h = Math.max(OBJETO_MIN_MM, it.h * (girada ? kx : ky));
      return { ...it, x: r2(it.x + (it.w - w) / 2), y: r2(it.y + (it.h - h) / 2), w: r2(w), h: r2(h) };
    }),
  };
}

// Que quede adentro de la hoja; si es más grande que la hoja, centrado.
const adentro = (v, hoja, medida) => (medida >= hoja ? (hoja - medida) / 2 : clamp(v, 0, hoja - medida));

/**
 * Dónde cae una imagen recién tirada en la hoja: a su tamaño real si entra; si
 * no, achicada (pareja) para que entre con un margen. Centrada (o en `punto`, mm)
 * y cada una un poco corrida de la anterior para que no se tapen del todo.
 *
 * Una página de PDF trae su medida exacta y se respeta SIEMPRE, aunque ocupe toda
 * la hoja o sea más grande que la hoja. En las fotos la medida que traen casi
 * nunca es la buena, por eso esas sí se achican si no entran.
 */
export function placeNew(paper, image, cuantasHay = 0, { margenMm = 10, punto = null } = {}) {
  const n = naturalSizeMm(image);
  const maxW = Math.max(OBJETO_MIN_MM, paper.w - 2 * margenMm);
  const maxH = Math.max(OBJETO_MIN_MM, paper.h - 2 * margenMm);
  const exacta = n.origen === 'real' && image?.physicalSizeMmTrusted === true;
  const entra = n.w <= paper.w + 0.05 && n.h <= paper.h + 0.05;
  const k = exacta || entra ? 1 : Math.min(1, maxW / n.w, maxH / n.h);
  const w = n.w * k;
  const h = n.h * k;
  const corr = punto ? 0 : (cuantasHay % 8) * 6;
  const x = adentro((punto ? punto.x : paper.w / 2) - w / 2 + corr, paper.w, w);
  const y = adentro((punto ? punto.y : paper.h / 2) - h / 2 + corr, paper.h, h);
  return { x: r2(x), y: r2(y), w: r2(w), h: r2(h), rot: 0, achicada: k < 0.999 };
}

/**
 * Resolución con que sale impresa (ppp): la del lado que queda peor.
 * calidad: 'buena' (≥ 200), 'regular' (120 a 200), 'baja' (< 120).
 */
export function printQuality(item, image) {
  const W = Number(image?.width) || 0;
  const H = Number(image?.height) || 0;
  if (!(W > 0) || !(H > 0) || !(item?.w > 0) || !(item?.h > 0)) return { ppi: 0, calidad: 'buena' };
  const girada = item.rot === 90 || item.rot === 270;
  const pxW = girada ? H : W;
  const pxH = girada ? W : H;
  const ppi = Math.min(pxW / (item.w / 25.4), pxH / (item.h / 25.4));
  const calidad = ppi >= 200 ? 'buena' : ppi >= 120 ? 'regular' : 'baja';
  return { ppi: Math.round(ppi), calidad };
}

/** Escala respecto del tamaño real, en % (ancho y alto por separado). */
export function scalePercent(item, image) {
  const n = naturalSizeOf(item, image);
  return { w: (item.w / n.w) * 100, h: (item.h / n.h) * 100 };
}

/** ¿Está deformada (no guarda la proporción de la imagen)? */
export function isStretched(item, image) {
  const s = scalePercent(item, image);
  return Math.abs(s.w / s.h - 1) > 0.002;
}

// ---- Imán ------------------------------------------------------------------

/**
 * Líneas a las que se pega un objeto al moverlo: bordes y centro de la hoja, y
 * bordes y centros de los demás objetos. `excepto` = id (o lista) que se mueve.
 */
export function snapLines(paper, items = [], excepto = null) {
  const fuera = Array.isArray(excepto) ? excepto : [excepto];
  const xs = [0, paper.w / 2, paper.w];
  const ys = [0, paper.h / 2, paper.h];
  for (const it of items) {
    if (!it || fuera.includes(it.id)) continue;
    xs.push(it.x, it.x + it.w / 2, it.x + it.w);
    ys.push(it.y, it.y + it.h / 2, it.y + it.h);
  }
  return { xs, ys };
}

function pegar(puntos, lineas, dist) {
  let mejor = null;
  for (const p of puntos) {
    for (const l of lineas) {
      const d = l - p;
      if (Math.abs(d) <= dist && (!mejor || Math.abs(d) < Math.abs(mejor.d))) mejor = { d, linea: l };
    }
  }
  return mejor;
}

/**
 * Mover un objeto. `start` = cómo estaba al agarrarlo; dx, dy = cuánto se movió
 * el mouse en mm. Con imán se pega a las líneas (snapDist en mm; 0 = sin imán).
 * `eje` ('x' | 'y') lo deja moverse en una sola dirección (Ctrl en Corel).
 * Devuelve { x, y, guiaX, guiaY } (las guías son las líneas a las que se pegó).
 */
export function moveItem(start, dx, dy, { lines = null, snapDist = 0, eje = null } = {}) {
  let x = start.x + (eje === 'y' ? 0 : dx);
  let y = start.y + (eje === 'x' ? 0 : dy);
  let guiaX = null;
  let guiaY = null;
  if (lines && snapDist > 0) {
    if (eje !== 'y') {
      const sx = pegar([x, x + start.w / 2, x + start.w], lines.xs, snapDist);
      if (sx) { x += sx.d; guiaX = sx.linea; }
    }
    if (eje !== 'x') {
      const sy = pegar([y, y + start.h / 2, y + start.h], lines.ys, snapDist);
      if (sy) { y += sy.d; guiaY = sy.linea; }
    }
  }
  return { x: r2(x), y: r2(y), guiaX, guiaY };
}

/**
 * Agrandar / achicar desde un tirador, con las reglas de Corel: esquina =
 * parejo, Alt = libre, lado = estira ese lado, Shift = desde el centro.
 * p = puntero en mm de la hoja.
 */
export function resizeItem(start, handle, p, { shift = false, alt = false, lines = null, snapDist = 0 } = {}) {
  const b = resizeBox(
    { x: start.x, y: start.y, w: start.w, h: start.h },
    handle,
    p,
    {
      shift, alt, minSize: OBJETO_MIN_MM,
      snapX: lines ? lines.xs : [], snapY: lines ? lines.ys : [],
      snapDist: lines ? snapDist : 0,
    },
  );
  return { x: r2(b.x), y: r2(b.y), w: r2(b.w), h: r2(b.h) };
}

/** Escribir el ancho o el alto (mm). El centro queda donde estaba. */
export function setItemSize(item, medida, { keepAspect = true } = {}) {
  const limpio = {};
  if (Number(medida?.w) > 0) limpio.w = Math.max(OBJETO_MIN_MM, Number(medida.w));
  else if (Number(medida?.h) > 0) limpio.h = Math.max(OBJETO_MIN_MM, Number(medida.h));
  else return { x: item.x, y: item.y, w: item.w, h: item.h };
  const b = setBoxSize({ x: item.x, y: item.y, w: item.w, h: item.h }, limpio, { keepAspect });
  return { x: r2(b.x), y: r2(b.y), w: r2(Math.max(OBJETO_MIN_MM, b.w)), h: r2(Math.max(OBJETO_MIN_MM, b.h)) };
}

/** Escala pareja en % del tamaño real (100 = tamaño real). El centro queda. */
export function setItemScale(item, image, percent) {
  const p = Number(percent);
  if (!Number.isFinite(p) || p <= 0) return { x: item.x, y: item.y, w: item.w, h: item.h };
  const n = naturalSizeOf(item, image);
  const w = Math.max(OBJETO_MIN_MM, (n.w * p) / 100);
  const h = Math.max(OBJETO_MIN_MM, (n.h * p) / 100);
  const cx = item.x + item.w / 2;
  const cy = item.y + item.h / 2;
  return { x: r2(cx - w / 2), y: r2(cy - h / 2), w: r2(w), h: r2(h) };
}

/** Volver a la proporción de la imagen (sin deformar), con el mismo ancho. */
export function restoreProportion(item, image) {
  const n = naturalSizeOf(item, image);
  const h = (item.w * n.h) / n.w;
  const cy = item.y + item.h / 2;
  return { x: item.x, y: r2(cy - h / 2), w: item.w, h: r2(h) };
}

/** Girar 90° (horario por defecto) alrededor del centro. */
export function rotateItem(item, horario = true) {
  const cx = item.x + item.w / 2;
  const cy = item.y + item.h / 2;
  const rot = (((item.rot || 0) + (horario ? 90 : 270)) % 360);
  return { x: r2(cx - item.h / 2), y: r2(cy - item.w / 2), w: item.h, h: item.w, rot };
}

/** Acomodar respecto de la hoja: 'izq' 'centroH' 'der' 'arriba' 'centroV' 'abajo' 'centro'. */
export function alignToPaper(item, paper, donde) {
  let { x, y } = item;
  if (donde === 'izq') x = 0;
  if (donde === 'der') x = paper.w - item.w;
  if (donde === 'centroH' || donde === 'centro') x = (paper.w - item.w) / 2;
  if (donde === 'arriba') y = 0;
  if (donde === 'abajo') y = paper.h - item.h;
  if (donde === 'centroV' || donde === 'centro') y = (paper.h - item.h) / 2;
  return { x: r2(x), y: r2(y) };
}

/** ¿Algo del objeto queda afuera de la hoja? */
export function outsidePaper(item, paper, tol = 0.05) {
  return item.x < -tol || item.y < -tol || item.x + item.w > paper.w + tol || item.y + item.h > paper.h + tol;
}

/** Copia corrida unos mm (Ctrl+D). */
export function duplicateItem(item, nuevoId, corrMm = 5) {
  return { ...item, id: nuevoId, x: r2(item.x + corrMm), y: r2(item.y + corrMm) };
}

/** Orden de capas: 'frente' | 'fondo' | 'subir' | 'bajar'. Devuelve la lista nueva. */
export function reorder(items, id, donde) {
  const i = items.findIndex((x) => x.id === id);
  if (i < 0) return items;
  const out = items.slice();
  const [it] = out.splice(i, 1);
  let j = i;
  if (donde === 'frente') j = out.length;
  else if (donde === 'fondo') j = 0;
  else if (donde === 'subir') j = Math.min(out.length, i + 1);
  else if (donde === 'bajar') j = Math.max(0, i - 1);
  out.splice(j, 0, it);
  return out;
}

/** El objeto de más arriba que está bajo un punto de la hoja (mm), o null. */
export function itemAt(items, p) {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y && p.y <= it.y + it.h) return it;
  }
  return null;
}

// ---- Varios a la vez (como en Corel) ---------------------------------------

/** El recuadro que encierra a todos, o null si no hay ninguno. */
export function groupBox(items) {
  if (!items?.length) return null;
  const x = Math.min(...items.map((i) => i.x));
  const y = Math.min(...items.map((i) => i.y));
  return {
    x, y,
    w: r2(Math.max(...items.map((i) => i.x + i.w)) - x),
    h: r2(Math.max(...items.map((i) => i.y + i.h)) - y),
  };
}

/** Un objeto del grupo cuando el recuadro del grupo pasa de `de` a `a`. */
export function mapToBox(item, de, a) {
  const kx = a.w / de.w;
  const ky = a.h / de.h;
  return {
    x: r2(a.x + (item.x - de.x) * kx), y: r2(a.y + (item.y - de.y) * ky),
    w: r2(Math.max(0.1, item.w * kx)), h: r2(Math.max(0.1, item.h * ky)),
  };
}

/** Girar 90° todos juntos, alrededor del centro del grupo. */
export function rotateGroup(items, horario = true) {
  const g = groupBox(items);
  if (!g) return items;
  const cx = g.x + g.w / 2;
  const cy = g.y + g.h / 2;
  return items.map((it) => {
    const dx = it.x + it.w / 2 - cx;
    const dy = it.y + it.h / 2 - cy;
    const nx = cx + (horario ? -dy : dy);
    const ny = cy + (horario ? dx : -dx);
    return { ...it, ...rotateItem(it, horario), x: r2(nx - it.h / 2), y: r2(ny - it.w / 2) };
  });
}

/**
 * Los que quedan ENTEROS adentro del recuadro dibujado con el mouse, en orden de
 * capas. Con `tocar` (Alt en Corel) alcanza con que lo toque.
 */
export function itemsInRect(items, a, b, { tocar = false } = {}) {
  const x1 = Math.min(a.x, b.x); const x2 = Math.max(a.x, b.x);
  const y1 = Math.min(a.y, b.y); const y2 = Math.max(a.y, b.y);
  return items.filter((i) => (tocar
    ? i.x <= x2 && i.x + i.w >= x1 && i.y <= y2 && i.y + i.h >= y1
    : i.x >= x1 && i.x + i.w <= x2 && i.y >= y1 && i.y + i.h <= y2));
}

/**
 * Alinear: 'izq' 'der' 'centroH' 'arriba' 'abajo' 'centroV'. `ids` va en el orden
 * en que se eligieron: el ÚLTIMO queda quieto y los demás se alinean con él (como
 * Corel). Con uno solo, o con `aLaHoja`, cada uno se alinea con la hoja.
 */
export function alignItems(items, ids, donde, paper, aLaHoja = false) {
  const ref = items.find((i) => i.id === ids[ids.length - 1]);
  if (!ref) return items;
  const hoja = aLaHoja || ids.length < 2;
  const r = hoja ? { x: 0, y: 0, w: paper.w, h: paper.h } : ref;
  return items.map((it) => {
    if (!ids.includes(it.id) || (!hoja && it.id === ref.id)) return it;
    const p = alignToPaper({ ...it, x: it.x - r.x, y: it.y - r.y }, r, donde);
    return { ...it, x: r2(p.x + r.x), y: r2(p.y + r.y) };
  });
}

/** Mismo espacio entre los elegidos: 'h' o 'v'. Los de las puntas quedan quietos. */
export function distributeItems(items, ids, sentido) {
  const [p, m] = sentido === 'v' ? ['y', 'h'] : ['x', 'w'];
  const sel = items.filter((i) => ids.includes(i.id)).sort((a, b) => a[p] + a[m] / 2 - (b[p] + b[m] / 2));
  if (sel.length < 3) return items;
  const ultimo = sel[sel.length - 1];
  const libre = ultimo[p] - sel[0][p] - sel.slice(0, -1).reduce((n, i) => n + i[m], 0);
  const hueco = libre / (sel.length - 1);
  const lugar = new Map();
  let v = sel[0][p];
  for (const it of sel) { lugar.set(it.id, it === ultimo ? it[p] : r2(v)); v += it[m] + hueco; }
  return items.map((it) => (lugar.has(it.id) ? { ...it, [p]: lugar.get(it.id) } : it));
}

/** Traer al 'frente' o mandar al 'fondo' varios, sin cambiar su orden entre ellos. */
export function reorderMany(items, ids, donde) {
  const sel = items.filter((i) => ids.includes(i.id));
  const resto = items.filter((i) => !ids.includes(i.id));
  return donde === 'fondo' ? [...sel, ...resto] : [...resto, ...sel];
}

// ---- Medir -----------------------------------------------------------------

/**
 * Regla: de un punto a otro (mm de la hoja). Con `recta` (Shift) la medida se
 * endereza a horizontal o vertical. Devuelve los puntos y las distancias.
 */
export function measure(a, b, { recta = false } = {}) {
  let bx = b.x;
  let by = b.y;
  if (recta) {
    if (Math.abs(bx - a.x) >= Math.abs(by - a.y)) by = a.y;
    else bx = a.x;
  }
  const dx = bx - a.x;
  const dy = by - a.y;
  const dist = Math.hypot(dx, dy);
  let angulo = (Math.atan2(-dy, dx) * 180) / Math.PI; // 0° = hacia la derecha, + = hacia arriba
  if (angulo < 0) angulo += 360;
  return {
    a: { x: a.x, y: a.y }, b: { x: bx, y: by },
    dx: Math.abs(dx), dy: Math.abs(dy), dist, angulo: dist > 0 ? angulo : 0,
  };
}

/** Un punto se pega a la línea más cercana (bordes de objetos y de la hoja). */
export function snapPoint(p, lines, snapDist) {
  if (!lines || !(snapDist > 0)) return { x: p.x, y: p.y };
  const sx = pegar([p.x], lines.xs, snapDist);
  const sy = pegar([p.y], lines.ys, snapDist);
  return { x: sx ? sx.linea : p.x, y: sy ? sy.linea : p.y };
}

// ---- Vista -----------------------------------------------------------------

/**
 * Marcas de la regla para un tramo visible. `pxPorMm` = zoom actual. Elige el
 * paso para que los números no se encimen. Devuelve [{ mm, grande, texto }].
 */
export function rulerTicks(desdeMm, hastaMm, pxPorMm) {
  if (!(pxPorMm > 0) || !(hastaMm > desdeMm)) return [];
  const pasos = [1, 2, 5, 10, 20, 50, 100, 200, 500];
  // Un número cada ~55 px como mínimo.
  const grande = pasos.find((p) => p * pxPorMm >= 55) ?? 1000;
  const chico = grande >= 10 ? grande / 10 : grande >= 5 ? 1 : grande / 2;
  const out = [];
  const ini = Math.floor(desdeMm / chico) * chico;
  for (let i = 0; ; i++) {
    const mm = Math.round((ini + i * chico) * 1000) / 1000;
    if (mm > hastaMm) break;
    if (mm < desdeMm) continue;
    const esGrande = Math.abs(mm / grande - Math.round(mm / grande)) < 1e-6;
    out.push({ mm, grande: esGrande, texto: esGrande ? String(Math.round(mm)) : '' });
    if (out.length > 4000) break;
  }
  return out;
}

/** Escala para que la hoja entre en el lugar disponible (px por mm). */
export function fitScale(paper, availW, availH, margenPx = 40) {
  const a = (availW - 2 * margenPx) / paper.w;
  const b = (availH - 2 * margenPx) / paper.h;
  const k = Math.min(a, b);
  return k > 0 && Number.isFinite(k) ? k : 1;
}

/** Texto de una medida en mm: "123,4". */
export function fmtMm(v, dec = 1) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  return n.toFixed(dec).replace('.', ',');
}

/** Lee una medida escrita por el usuario ("12,5", "12.5", "12,5 mm"). NaN si no vale. */
export function parseMm(texto) {
  const t = String(texto ?? '').trim().replace(/mm$/i, '').trim().replace(',', '.');
  if (!t) return NaN;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

// ---- Atajos de teclado ------------------------------------------------------

/** Las ventanas de la app (imprimir, nuevo trabajo, recortar…) tapan todo con esto. */
export const VENTANA_SELECTOR = '.fixed.inset-0';

/** ¿Es un lugar donde se escribe (casillero, lista, texto)? */
export function isTypingField(el) {
  const tag = (el?.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || !!el?.isContentEditable;
}

/**
 * ¿Las teclas de la hoja (flechas, Supr, L/R/T…, Ctrl+Z) NO son para la hoja?
 * Sí cuando se está escribiendo en un casillero, cuando hay una ventana abierta
 * encima (imprimir, nuevo trabajo…) o cuando el foco está fuera de la hoja.
 *   doc = document; raiz = el elemento de la hoja.
 */
export function sheetKeysBlocked(e, doc, raiz) {
  const target = e?.target ?? null;
  if (isTypingField(target) || isTypingField(doc?.activeElement)) return true;
  if (doc?.querySelector?.(VENTANA_SELECTOR)) return true;
  if (target && target !== doc?.body && raiz && typeof raiz.contains === 'function' && !raiz.contains(target)) return true;
  return false;
}
