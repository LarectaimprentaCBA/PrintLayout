// Troquelado (línea de puntos para arrancar a mano): líneas rectas sobre la HOJA
// que el plotter corta de a tramos —un pedacito cortado, un pedacito sin cortar—
// en vez de corrido. Se pueden poner varias y cada una se mueve y se alarga a
// mano. Van en mm de la hoja (origen arriba a la izquierda, igual que los cortes).
//
//   template.perforaciones = {
//     corteMm: 2,      // largo de cada tramo cortado
//     puenteMm: 2,     // largo de cada tramo sin cortar
//     lineas: [{ id, x1, y1, x2, y2 }],
//   }
//
// No se mezclan con template.cortes: se suman recién al armar lo que va al
// plotter (plotterCutsForPage), y van PRIMERO, con las piezas todavía agarradas
// a la hoja. Todo acá es puro (sin DOM) para poder probarlo suelto.

import { cutsForPage } from './templates.js';
import { troquelCutForCell } from './grid.js';

export const PERF_DEFAULTS = { corteMm: 2, puenteMm: 2 };
export const PERF_MIN_LEN_MM = 1;

const r2 = (v) => Math.round(v * 100) / 100;
const r1 = (v) => Math.round(v * 10) / 10;
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

let seq = 0;
export function newPerfId() {
  seq += 1;
  return `perf-${Date.now().toString(36)}-${seq}`;
}

export function normPerforations(p) {
  const corteMm = clamp(num(p?.corteMm, PERF_DEFAULTS.corteMm), 0.5, 50);
  const puenteMm = clamp(num(p?.puenteMm, PERF_DEFAULTS.puenteMm), 0.3, 50);
  const lineas = (Array.isArray(p?.lineas) ? p.lineas : [])
    .filter((l) => l && [l.x1, l.y1, l.x2, l.y2].every((v) => Number.isFinite(Number(v))))
    .map((l) => ({ id: String(l.id || newPerfId()), x1: Number(l.x1), y1: Number(l.y1), x2: Number(l.x2), y2: Number(l.y2) }));
  return { corteMm, puenteMm, lineas };
}

export function hasPerforations(template) {
  return normPerforations(template?.perforaciones).lineas.length > 0;
}

export function lineLength(l) {
  return Math.hypot(l.x2 - l.x1, l.y2 - l.y1);
}

// 'v' vertical, 'h' horizontal, 'd' inclinada.
export function lineKind(l) {
  if (Math.abs(l.x2 - l.x1) < 0.05) return 'v';
  if (Math.abs(l.y2 - l.y1) < 0.05) return 'h';
  return 'd';
}

// Deja la punta 1 arriba (o a la izquierda si es horizontal): así "desde
// arriba / desde la izquierda" siempre hablan de la misma punta.
export function orientLine(l) {
  const swap = Math.abs(l.y2 - l.y1) > Math.abs(l.x2 - l.x1) ? l.y2 < l.y1 : l.x2 < l.x1;
  return swap ? { ...l, x1: l.x2, y1: l.y2, x2: l.x1, y2: l.y1 } : l;
}

const roundLine = (l) => ({ ...l, x1: r1(l.x1), y1: r1(l.y1), x2: r1(l.x2), y2: r1(l.y2) });

// Tramos cortados de UNA línea: arranca cortando en la punta 1 y alterna
// corte / sin cortar. El último tramo se acorta a lo que quede; si queda una
// pizca (< 0,3 mm) no se hace.
export function lineDashes(l, corteMm = PERF_DEFAULTS.corteMm, puenteMm = PERF_DEFAULTS.puenteMm) {
  const L = lineLength(l);
  if (!(L >= 0.3) || !(corteMm > 0) || !(puenteMm >= 0)) return [];
  const ux = (l.x2 - l.x1) / L;
  const uy = (l.y2 - l.y1) / L;
  const out = [];
  const paso = corteMm + puenteMm;
  for (let s = 0; s < L - 1e-6; s += paso) {
    const e = Math.min(L, s + corteMm);
    if (e - s < 0.3) break;
    out.push([
      [r2(l.x1 + ux * s), r2(l.y1 + uy * s)],
      [r2(l.x1 + ux * e), r2(l.y1 + uy * e)],
    ]);
  }
  return out;
}

// Todos los tramos de la hoja, línea por línea. Las líneas impares se recorren
// al revés (ida y vuelta) para que el cabezal no vuelva vacío de punta a punta.
export function perforationCuts(template, pageIdx = 0) {
  if (!template) return [];
  if (cutsForPage(template, pageIdx).length === 0) return []; // hoja que no se corta
  const p = normPerforations(template.perforaciones);
  const out = [];
  p.lineas.forEach((l, i) => {
    const d = lineDashes(orientLine(l), p.corteMm, p.puenteMm);
    if (i % 2 === 1) out.push(...d.reverse().map(([a, b]) => [b, a]));
    else out.push(...d);
  });
  return out;
}

// ---- Agujero interno con el corte "Contorno" (con forma) ----
// En Contorno los cortes los arma el trazado de cada imagen y no se tocan: el
// agujero se suma aparte, uno por PIEZA, medido desde la pieza misma (no desde
// el casillero, que suele ser más grande que la figura): centro de la pieza +
// dxMm, y fromTopMm desde su punto más alto.
function troquelOn(template) {
  const t = template?.troquel;
  return !!t && t.enabled === true && Number(t.diameterMm) > 0;
}

// Piezas de una hoja en Contorno: el rectángulo que envuelve cada corte externo
// (los cortes que caen adentro de otro —huecos— no cuentan como pieza).
export function contourPieces(template, pageIdx = 0) {
  if (!template || template.cutShape !== 'contour') return [];
  const boxes = cutsForPage(template, pageIdx).map((poly) => {
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const pt of (poly || [])) {
      if (pt[0] < x0) x0 = pt[0];
      if (pt[0] > x1) x1 = pt[0];
      if (pt[1] < y0) y0 = pt[1];
      if (pt[1] > y1) y1 = pt[1];
    }
    return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }).filter(Boolean);
  const T = 0.5;
  const dentro = (a, b) => a !== b && b.x <= a.x + T && b.y <= a.y + T
    && b.x + b.w >= a.x + a.w - T && b.y + b.h >= a.y + a.h - T && b.w * b.h > a.w * a.h + 1e-6;
  return boxes.filter((a) => !boxes.some((b) => dentro(a, b)));
}

// Los agujeros de esa hoja (uno por pieza donde entre).
export function contourHoleCuts(template, pageIdx = 0) {
  if (!troquelOn(template) || template.cutShape !== 'contour') return [];
  const t = template.troquel;
  const d = Number(t.diameterMm);
  return contourPieces(template, pageIdx)
    .filter((b) => b.w > d && b.h > d)
    .map((b) => troquelCutForCell(b, { diameterMm: d, fromTopMm: t.fromTopMm, dxMm: t.dxMm }))
    .filter(Boolean)
    .map((poly) => poly.map(([x, y]) => [r2(x), r2(y)]));
}

// Lo que va al plotter para una hoja: el troquelado PRIMERO (en ese orden, sin
// reacomodar) y después los cortes de siempre. `primeros` le dice al armador del
// corte cuántas líneas del principio no tiene que reordenar.
export function plotterCutsForPage(template, pageIdx = 0) {
  const cortes = cutsForPage(template, pageIdx);
  if (!cortes.length) return { cortes: [], primeros: 0 };
  // Primero las líneas de puntos, después los agujeros (Contorno) y recién
  // ahí las piezas: todo lo de adentro se corta con la pieza todavía agarrada.
  const antes = [...perforationCuts(template, pageIdx), ...contourHoleCuts(template, pageIdx)];
  return { cortes: [...antes, ...cortes], primeros: antes.length };
}

// Zona donde puede haber troquelado: la que queda ENTRE las marcas de registro
// (lo que el plotter alcanza). `b` = { x0, y0, x1, y1 } en mm de la hoja.
export function perfBounds(template) {
  const W = num(template?.pageWidthMm, 0);
  const H = num(template?.pageHeightMm, 0);
  let m = Math.max(0, num(template?.markMarginMm, 10));
  if (m * 2 >= Math.min(W, H)) m = 0;
  return { x0: m, y0: m, x1: W - m, y1: H - m };
}

function cutsBBox(template) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const poly of (template?.cortes || [])) {
    for (const pt of (poly || [])) {
      if (!Array.isArray(pt)) continue;
      if (pt[0] < x0) x0 = pt[0];
      if (pt[0] > x1) x1 = pt[0];
      if (pt[1] < y0) y0 = pt[1];
      if (pt[1] > y1) y1 = pt[1];
    }
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

// Línea nueva: vertical, del alto de lo que se corta, en el medio de la hoja.
// Las siguientes aparecen corridas 10 mm para que no caigan una sobre otra.
export function newPerfLine(template) {
  const b = perfBounds(template);
  const bb = cutsBBox(template) || b;
  const n = normPerforations(template?.perforaciones).lineas.length;
  const x = clamp((bb.x0 + bb.x1) / 2 + 10 * n, b.x0, b.x1);
  return roundLine({ id: newPerfId(), x1: x, y1: clamp(bb.y0, b.y0, b.y1), x2: x, y2: clamp(bb.y1, b.y0, b.y1) });
}

// Mueve la línea entera sin dejar que ninguna punta se salga de la zona.
export function moveLine(l, dx, dy, b) {
  const minX = Math.min(l.x1, l.x2); const maxX = Math.max(l.x1, l.x2);
  const minY = Math.min(l.y1, l.y2); const maxY = Math.max(l.y1, l.y2);
  const ddx = clamp(dx, Math.min(0, b.x0 - minX), Math.max(0, b.x1 - maxX));
  const ddy = clamp(dy, Math.min(0, b.y0 - minY), Math.max(0, b.y1 - maxY));
  return roundLine({ ...l, x1: l.x1 + ddx, y1: l.y1 + ddy, x2: l.x2 + ddx, y2: l.y2 + ddy });
}

// Mueve UNA punta (1 o 2) a (x, y). Sin `free` la línea queda derecha: vertical
// u horizontal, según para dónde se la lleve más. Con `free` (Alt) queda como
// se la deje. Nunca más corta que 1 mm ni fuera de la hoja.
export function moveLineEnd(l, which, x, y, b, { free = false } = {}) {
  const ox = which === 1 ? l.x2 : l.x1;
  const oy = which === 1 ? l.y2 : l.y1;
  let nx = clamp(x, b.x0, b.x1);
  let ny = clamp(y, b.y0, b.y1);
  if (!free) {
    if (Math.abs(nx - ox) >= Math.abs(ny - oy)) ny = oy;
    else nx = ox;
  }
  if (Math.hypot(nx - ox, ny - oy) < PERF_MIN_LEN_MM) return l;
  return roundLine(which === 1 ? { ...l, x1: nx, y1: ny } : { ...l, x2: nx, y2: ny });
}

// Cambia el largo dejando quieta la punta 1 (la de arriba / la de la izquierda).
export function setLineLength(l, lengthMm, b) {
  const o = orientLine(l);
  const L = lineLength(o);
  if (!(L > 0)) return l;
  const ux = (o.x2 - o.x1) / L;
  const uy = (o.y2 - o.y1) / L;
  let len = Math.max(PERF_MIN_LEN_MM, num(lengthMm, L));
  // Hasta donde llega la hoja en esa dirección.
  const tope = Math.min(
    ux > 1e-9 ? (b.x1 - o.x1) / ux : ux < -1e-9 ? (b.x0 - o.x1) / ux : Infinity,
    uy > 1e-9 ? (b.y1 - o.y1) / uy : uy < -1e-9 ? (b.y0 - o.y1) / uy : Infinity,
  );
  len = Math.min(len, tope);
  if (!(len >= PERF_MIN_LEN_MM)) return l;
  return roundLine({ ...o, x2: o.x1 + ux * len, y2: o.y1 + uy * len });
}

// Lleva la punta 1 (arriba / izquierda) a (x, y) moviendo la línea entera.
export function setLineStart(l, x, y, b) {
  const o = orientLine(l);
  return moveLine(o, num(x, o.x1) - o.x1, num(y, o.y1) - o.y1, b);
}

// Gira 90° sobre su centro (vertical <-> horizontal). Si no entra, se acorta.
export function rotateLine90(l, b) {
  const cx = (l.x1 + l.x2) / 2;
  const cy = (l.y1 + l.y2) / 2;
  const rot = (x, y) => [cx - (y - cy), cy + (x - cx)];
  const [ax, ay] = rot(l.x1, l.y1);
  const [bx, by] = rot(l.x2, l.y2);
  return orientLine(roundLine({
    ...l, x1: clamp(ax, b.x0, b.x1), y1: clamp(ay, b.y0, b.y1), x2: clamp(bx, b.x0, b.x1), y2: clamp(by, b.y0, b.y1),
  }));
}

// Copia corrida 10 mm (hacia el lado que tenga lugar).
export function duplicateLine(l, b) {
  const kind = lineKind(l);
  const dx = kind === 'h' ? 0 : 10;
  const dy = kind === 'h' ? 10 : 0;
  let c = moveLine({ ...l, id: newPerfId() }, dx, dy, b);
  if (Math.abs(c.x1 - l.x1) < 0.05 && Math.abs(c.y1 - l.y1) < 0.05) c = moveLine({ ...l, id: c.id }, -dx, -dy, b);
  return c;
}

// Imán: si `v` queda a menos de `tol` de alguna guía, se pega a ella.
export function snapTo(v, guias, tol = 1) {
  let best = v; let bestD = tol;
  for (const g of (guias || [])) {
    const d = Math.abs(g - v);
    if (d <= bestD) { best = g; bestD = d; }
  }
  return best;
}

// Guías para el imán: bordes y centros de los casilleros, y el centro de la hoja.
export function snapGuides(cells, W, H) {
  const xs = new Set([r2(W / 2)]);
  const ys = new Set([r2(H / 2)]);
  for (const c of (cells || [])) {
    if (!c) continue;
    xs.add(r2(c.x)); xs.add(r2(c.x + c.w / 2)); xs.add(r2(c.x + c.w));
    ys.add(r2(c.y)); ys.add(r2(c.y + c.h / 2)); ys.add(r2(c.y + c.h));
  }
  return { xs: [...xs], ys: [...ys] };
}

// Al adaptar la plantilla a otra hoja, las líneas acompañan.
export function scalePerforations(p, sx, sy) {
  if (!p || !Array.isArray(p.lineas)) return p;
  return {
    ...p,
    lineas: p.lineas.map((l) => ({ ...l, x1: r2(l.x1 * sx), y1: r2(l.y1 * sy), x2: r2(l.x2 * sx), y2: r2(l.y2 * sy) })),
  };
}

// Texto corto para la lista del panel: "vertical · 120 mm".
export function describeLine(l) {
  const k = lineKind(l);
  const nombre = k === 'v' ? 'vertical' : k === 'h' ? 'horizontal' : 'inclinada';
  return `${nombre} · ${String(r1(lineLength(l))).replace('.', ',')} mm`;
}
