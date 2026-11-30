// Planchas de TAGS: una hoja armada en Corel (los tags ya posados) a la que la
// app le pone las marcas, el QR y el logo del cliente en el dorso.
//
// El PDF trae 4 páginas del MISMO tamaño (= la hoja):
//   1. frente  (el arte de los tags, sin marcas)
//   2. dorso   (el arte fijo del dorso)
//   3. logos   (un rectángulo por cada lugar donde va el logo, sobre el dorso)
//
// El dorso (páginas 2 y 3) se puede dibujar de dos maneras (`tags.backLayout`):
//   'same'    → EN EL MISMO LUGAR que el frente (lo natural: copiar los tags y
//               cambiarles el contenido). La app da vuelta la hoja: lleva el
//               dorso de cada tag al lugar que le toca al girarla, sin espejar
//               su contenido.
//   'printed' → ya espejado, tal cual se imprime. La app no lo toca.
//   4. corte   (la silueta de cada tag y, si lo lleva, su agujero)
//
// Acá vive todo lo que es PURO (sin DOM ni pdf): qué corte es silueta y cuál es
// agujero, cómo queda el corte según se pida con o sin agujero, y los avisos de
// la plancha. Así se puede probar en node.

import { troquelCutForCell } from './grid.js';

const EPS = 0.05; // mm

export function isTagSheet(template) {
  return !!(template && template.tags && Array.isArray(template.tags.cortesBase));
}

function bboxOf(poly) {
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

function pointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0]; const yi = poly[i][1];
    const xj = poly[j][0]; const yj = poly[j][1];
    if ((yi > py) !== (yj > py)
      && px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-12) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

// ¿`a` contiene a `b`? Tiene que ser claramente más grande (así dos cortes
// repetidos —Corel a veces exporta relleno + borde— no se "contienen" entre sí
// y ninguno se toma por agujero), envolverlo por caja y tener adentro el centro
// de la caja de `b`.
function contains(a, b) {
  if (a.poly.length < 3) return false;
  if (!(a.area > b.area * 1.05)) return false;
  if (b.box.x < a.box.x - EPS || b.box.y < a.box.y - EPS) return false;
  if (b.box.x + b.box.w > a.box.x + a.box.w + EPS) return false;
  if (b.box.y + b.box.h > a.box.y + a.box.h + EPS) return false;
  return pointInPoly(b.box.x + b.box.w / 2, b.box.y + b.box.h / 2, a.poly);
}

// Separa los cortes en PIEZAS: cada pieza es una silueta (corte que no está
// adentro de ningún otro) con sus cortes internos (agujeros). Devuelve
// [{ outer: idx, holes: [idx, ...], box }] en el orden del PDF.
export function classifyTagCuts(cortes) {
  const items = [];
  (cortes || []).forEach((poly, idx) => {
    const box = bboxOf(poly);
    if (!box) return;
    items.push({ idx, poly, box, area: box.w * box.h });
  });
  const parent = new Map();
  for (const b of items) {
    let best = null;
    for (const a of items) {
      if (a === b || !contains(a, b)) continue;
      // El dueño es la silueta de MÁS AFUERA (un corte adentro de un agujero
      // sigue siendo parte de la misma pieza).
      if (!best || a.area > best.area) best = a;
    }
    if (best) parent.set(b.idx, best.idx);
  }
  const pieces = [];
  const byOuter = new Map();
  for (const it of items) {
    if (parent.has(it.idx)) continue;
    const piece = { outer: it.idx, holes: [], box: it.box };
    byOuter.set(it.idx, piece);
    pieces.push(piece);
  }
  for (const it of items) {
    if (!parent.has(it.idx)) continue;
    const piece = byOuter.get(parent.get(it.idx));
    if (piece) piece.holes.push(it.idx);
  }
  return pieces;
}

// Resumen para mostrar: cuántos tags hay y cuántos traen el agujero dibujado.
export function tagSheetInfo(cortesBase) {
  const pieces = classifyTagCuts(cortesBase);
  const withHole = pieces.filter((p) => p.holes.length > 0).length;
  return {
    pieces: pieces.length,
    withHole,
    withoutHole: pieces.length - withHole,
    holes: pieces.reduce((s, p) => s + p.holes.length, 0),
  };
}

// Ajuste del agujero con el que arranca una plancha recién cargada: se corta si
// la plancha lo trae dibujado; si no lo trae, queda apagado (y al prenderlo la
// app agrega uno de 4 mm a 5 mm del borde de arriba, como en las grillas).
export function tagHoleDefaults(cortesBase) {
  const info = tagSheetInfo(cortesBase);
  return { cut: info.holes > 0, diameterMm: 4, fromTopMm: 5, dxMm: 0 };
}

export function normTagHole(hole) {
  const h = hole || {};
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  return {
    cut: h.cut === true,
    diameterMm: Math.max(0, num(h.diameterMm, 4)),
    fromTopMm: num(h.fromTopMm, 5),
    dxMm: num(h.dxMm, 0),
  };
}

// El corte que va al plotter según el ajuste del agujero.
//   · sin agujero  → solo las siluetas.
//   · con agujero  → por pieza, PRIMERO el/los agujeros y DESPUÉS la silueta (el
//     ojal se corta con el tag todavía sujeto a la hoja). Los tags que no lo
//     traen dibujado reciben uno redondo, ubicado desde el borde de arriba de
//     su silueta (mismo criterio que el troquel de las grillas).
export function buildTagCuts(cortesBase, hole) {
  const base = cortesBase || [];
  const h = normTagHole(hole);
  const out = [];
  for (const piece of classifyTagCuts(base)) {
    if (h.cut) {
      if (piece.holes.length > 0) {
        for (const i of piece.holes) out.push(base[i]);
      } else if (h.diameterMm > 0) {
        const circle = troquelCutForCell(piece.box, {
          diameterMm: h.diameterMm, fromTopMm: h.fromTopMm, dxMm: h.dxMm,
        });
        if (circle) out.push(circle);
      }
    }
    out.push(base[piece.outer]);
  }
  return out;
}

// Espeja en X (izquierda-derecha, giro tipo "libro"). Sirve para ver el corte
// sobre el dorso y para ubicar, en el frente, el lugar que cae detrás del logo.
export function mirrorCutsX(cortes, pageWidthMm) {
  return (cortes || []).map((poly) => poly.map(([x, y]) => [pageWidthMm - x, y]));
}

export function mirrorCellsX(cells, pageWidthMm) {
  return (cells || []).map((c, i) => ({
    id: c.id ?? i, x: pageWidthMm - c.x - c.w, y: c.y, w: c.w, h: c.h,
  }));
}

// Lugar que ocupa cada recuadro del logo EN EL DORSO IMPRESO, según cómo se
// dibujó el dorso. `cajas` = los recuadros tal como vienen en el PDF.
export function backCellsFor(cajas, pageWidthMm, backLayout) {
  const list = (cajas || []).map((c, i) => ({ id: c.id ?? i, x: c.x, y: c.y, w: c.w, h: c.h }));
  return backLayout === 'same' ? mirrorCellsX(list, pageWidthMm) : list;
}

export function tagBackLayout(template) {
  return template?.tags?.backLayout === 'same' ? 'same' : 'printed';
}

// Los recuadros del logo tal como vinieron en el PDF. Las planchas viejas no los
// guardaban aparte: ahí son las celdas del dorso (que se cargaban sin tocar).
export function tagRawBoxes(template) {
  const guardadas = template?.tags?.cajas;
  if (Array.isArray(guardadas) && guardadas.length > 0) return guardadas;
  return template?.celdasDorso || [];
}

function boxInside(inner, outer, tol = 0.3) {
  return inner.x >= outer.x - tol && inner.y >= outer.y - tol
    && inner.x + inner.w <= outer.x + outer.w + tol
    && inner.y + inner.h <= outer.y + outer.h + tol;
}

// Mira los recuadros del logo contra las siluetas y dice cómo está dibujado el
// dorso: 'same' (cada recuadro cae adentro de un tag tal como está el frente),
// 'printed' (cae adentro de un tag con la hoja ya dada vuelta), 'both' (plancha
// simétrica: da lo mismo) o 'none' (no calza de ninguna de las dos maneras).
export function detectBackLayout(cortesBase, cajas, pageWidthMm) {
  const pieces = classifyTagCuts(cortesBase).map((p) => p.box);
  const list = cajas || [];
  if (pieces.length === 0 || list.length === 0) return 'none';
  const espejadas = pieces.map((b) => ({ ...b, x: pageWidthMm - b.x - b.w }));
  const todas = (boxes) => list.every((c) => boxes.some((b) => boxInside(c, b)));
  const same = todas(pieces);
  const printed = todas(espejadas);
  if (same && printed) return 'both';
  if (same) return 'same';
  if (printed) return 'printed';
  return 'none';
}

// Dorso dibujado "en el mismo lugar que el frente": para imprimirlo hay que
// llevar el dorso de cada tag al lugar que ocupa al dar vuelta la hoja (giro tipo
// libro). Devuelve, agrupado por corrimiento, qué zonas de la hoja se pintan con
// la página del dorso corrida `dxMm`:
//   [{ dxMm, rects: [{ x, y, w, h }] }]   (rects = zona DESTINO, en mm)
// Cada zona es la caja del tag agrandada hasta la mitad del espacio que lo
// separa del vecino (tope 3 mm), así la demasía del dorso no se pierde.
export function tagBackPlacements(cortesBase, pageWidthMm) {
  const boxes = classifyTagCuts(cortesBase).map((p) => p.box);
  if (boxes.length === 0) return [];
  let minGap = Infinity;
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]; const b = boxes[j];
      const gx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
      const gy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
      // Separación entre dos cajas: la del eje en el que NO se pisan.
      const gap = Math.max(gx, gy);
      if (gap < minGap) minGap = gap;
    }
  }
  const e = Math.max(0, Math.min(3, (Number.isFinite(minGap) ? minGap : 6) / 2));
  const groups = new Map();
  for (const b of boxes) {
    const destX = pageWidthMm - b.x - b.w;
    const dx = Math.round((destX - b.x) * 100) / 100;
    if (!groups.has(dx)) groups.set(dx, { dxMm: destX - b.x, rects: [] });
    groups.get(dx).rects.push({ x: destX - e, y: b.y - e, w: b.w + 2 * e, h: b.h + 2 * e });
  }
  return [...groups.values()];
}

// Avisos de una plancha recién cargada (no bloquean: se muestran una vez).
// `cajas` = recuadros del logo tal como vienen en el PDF; `backLayout` = cómo
// está dibujado el dorso ('same' | 'printed').
export function checkTagSheet({
  cortesBase, cajas, backLayout = 'printed', pageWidthMm, pageHeightMm, markMarginMm,
}) {
  const warnings = [];
  const pieces = classifyTagCuts(cortesBase);
  const W = pageWidthMm; const H = pageHeightMm;
  const m = Number(markMarginMm) || 0;

  // 1) Los tags tienen que quedar ADENTRO del rectángulo que forman las marcas
  //    (ahí lee y corta el plotter) y sin pisar los círculos de las esquinas.
  if (m > 0 && pieces.length > 0) {
    let fuera = 0; let enMarca = 0;
    const guard = 5; // radio del resguardo blanco de la marca (4,5 mm) + aire
    const corners = [[m, m], [W - m, m], [m, H - m], [W - m, H - m]];
    for (const p of pieces) {
      const b = p.box;
      if (b.x < m - EPS || b.y < m - EPS || b.x + b.w > W - m + EPS || b.y + b.h > H - m + EPS) {
        fuera++;
        continue;
      }
      for (const [cx, cy] of corners) {
        const nx = Math.max(b.x, Math.min(cx, b.x + b.w));
        const ny = Math.max(b.y, Math.min(cy, b.y + b.h));
        if (Math.hypot(nx - cx, ny - cy) < guard) { enMarca++; break; }
      }
    }
    if (fuera > 0) {
      warnings.push(
        `${fuera} tag${fuera === 1 ? ' queda' : 's quedan'} a menos de ${m} mm del borde de la hoja: ahí van las marcas. Achicá el "Margen marcas" (panel de la derecha), corré los tags hacia adentro o imprimí en una hoja más grande.`,
      );
    }
    if (enMarca > 0) {
      warnings.push(
        `${enMarca} tag${enMarca === 1 ? ' pisa' : 's pisan'} una marca de las esquinas. Dejá libres las cuatro esquinas.`,
      );
    }
  }

  // 2) Cada recuadro de logo tiene que caer detrás de un tag.
  const list = cajas || [];
  if (list.length > 0 && pieces.length > 0) {
    const dentro = (box, c) => {
      const cx = c.x + c.w / 2; const cy = c.y + c.h / 2;
      return cx >= box.x && cx <= box.x + box.w && cy >= box.y && cy <= box.y + box.h;
    };
    // Dónde espera la app cada tag en las páginas del dorso del PDF.
    const esperadas = backLayout === 'same'
      ? pieces.map((p) => p.box)
      : pieces.map((p) => ({ ...p.box, x: W - p.box.x - p.box.w }));
    const sueltas = list.filter((c) => !esperadas.some((b) => dentro(b, c))).length;
    if (sueltas > 0) {
      warnings.push(
        `${sueltas} recuadro${sueltas === 1 ? '' : 's'} de logo no cae${sueltas === 1 ? '' : 'n'} detrás de ningún tag. Revisá la página 3 del PDF.`,
      );
    }
  }
  return warnings;
}

// Planchas cargadas antes de que existiera `backLayout`: se cargaban siempre
// como "ya espejado". Si en realidad el dorso está dibujado en el mismo lugar
// que el frente (se nota porque los recuadros del logo caen adentro de los tags
// SIN dar vuelta la hoja, y no al darla vuelta), se corrige sola. Devuelve la
// misma plantilla si no hay nada que hacer.
export function upgradeTagSheet(template) {
  if (!isTagSheet(template) || template.tags.backLayout) return template;
  const W = template.pageWidthMm;
  const cajas = tagRawBoxes(template);
  const backLayout = detectBackLayout(template.tags.cortesBase, cajas, W) === 'same' ? 'same' : 'printed';
  return withBackLayout({ ...template, tags: { ...template.tags, cajas } }, backLayout);
}

// Cambia cómo se interpreta el dorso y reubica los recuadros del logo.
export function withBackLayout(template, backLayout) {
  if (!isTagSheet(template)) return template;
  const layout = backLayout === 'same' ? 'same' : 'printed';
  const W = template.pageWidthMm;
  const cajas = tagRawBoxes(template);
  const celdasDorso = backCellsFor(cajas, W, layout);
  return {
    ...template,
    celdas: mirrorCellsX(celdasDorso, W),
    celdasDorso,
    tags: { ...template.tags, cajas, backLayout: layout },
  };
}
