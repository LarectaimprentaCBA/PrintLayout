// La "caja" de la imagen dentro del casillero de "Editar imagen": dónde queda y
// cuánto mide (en mm del casillero), y cómo cambia al tirar de sus tiradores.
// Puro, sin DOM, para poder probarlo en node.
//
// Mismas reglas que al estirar un objeto en Corel (las da cropResize.js):
//   · Tirador de una ESQUINA → agranda/achica PAREJO (no deforma).
//   · Tirador de un LADO     → estira solo ese lado (DEFORMA).
//   · Alt (en una esquina)   → libre: ancho y alto por separado (deforma).
//   · Shift                  → desde el centro.
// A diferencia del recuadro de recorte, la imagen SÍ puede pasarse del casillero
// (lo que sobra se recorta al imprimir).

import { shrinkContentSizeMm } from './imageBleed.js';
import { resizeCropRect, isCornerHandle } from './cropResize.js';

// Cuánto se puede deformar: la proporción nueva respecto de la original.
export const STRETCH_MIN = 0.2;
export const STRETCH_MAX = 5;
// Tamaño de la imagen respecto del casillero (%), igual que "Tamaño del contenido".
export const BOX_PCT_MIN = 10;
export const BOX_PCT_MAX = 200;

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// Dónde cae la imagen según el método elegido. `aspect` = ancho/alto de la
// imagen YA deformada. Devuelve { x, y, w, h } en mm del casillero (el origen es
// la esquina de arriba a la izquierda), o null si el método no tiene una caja
// que se pueda agarrar (9-slice).
export function contentBoxMm({
  method, fillMode, aspect, srcMm, targetMm, shrinkPercent, cropPercent = 0, offsetMm,
} = {}) {
  const tw = targetMm?.w;
  const th = targetMm?.h;
  if (!(tw > 0) || !(th > 0) || !(aspect > 0)) return null;
  if (method === 'nineSlice') return null;
  let w;
  let h;
  if (method === 'shrinkBleed') {
    ({ w, h } = shrinkContentSizeMm(aspect, targetMm, shrinkPercent, fillMode));
  } else if (method === 'crop') {
    // Tapa todo el casillero (como "cover") + el zoom del recorte.
    const zoom = 1 + Math.max(0, num(cropPercent)) / 100;
    w = Math.max(tw, th * aspect) * zoom;
    h = w / aspect;
  } else {
    // Espejo / franja / color / ampliar bordes / radial: la imagen entra en el
    // tamaño declarado sin deformarse, y si el declarado se pasa del casillero
    // se achica todo para que entre.
    const aw = srcMm?.w;
    const ah = srcMm?.h;
    if (!(aw > 0) || !(ah > 0)) return null;
    const fit = Math.min(1, tw / aw, th / ah);
    w = Math.min(aw, ah * aspect) * fit;
    h = w / aspect;
  }
  return {
    x: tw / 2 + num(offsetMm?.x) - w / 2,
    y: th / 2 + num(offsetMm?.y) - h / 2,
    w,
    h,
  };
}

// De una caja a los tres números que guarda el editor: el tamaño (% del
// casillero), cuánto se deformó (proporción nueva / la del archivo) y el
// corrimiento desde el centro. Es la inversa de contentBoxMm('shrinkBleed').
export function boxToParams(box, targetMm, naturalAspect) {
  const tw = targetMm.w;
  const th = targetMm.h;
  return {
    shrinkPercent: Math.max(box.w / tw, box.h / th) * 100,
    stretch: (box.w / box.h) / naturalAspect,
    offsetMm: { x: box.x + box.w / 2 - tw / 2, y: box.y + box.h / 2 - th / 2 },
  };
}

// ¿La caja está dentro de lo que el editor puede hacer?
export function validBox(box, targetMm, naturalAspect) {
  if (!box || !(box.w > 0) || !(box.h > 0)) return false;
  if (![box.x, box.y, box.w, box.h].every(Number.isFinite)) return false;
  const p = boxToParams(box, targetMm, naturalAspect);
  const eps = 1e-6;
  return p.shrinkPercent >= BOX_PCT_MIN - eps && p.shrinkPercent <= BOX_PCT_MAX + eps
    && p.stretch >= STRETCH_MIN - eps && p.stretch <= STRETCH_MAX + eps;
}

// La caja nueva al arrastrar un tirador. start = caja al empezar; handle =
// 'n','s','e','w','nw','ne','se','sw'; p = puntero, en mm del casillero.
// snapX / snapY: líneas (mm) a las que se "pega" el lado que se está moviendo
// cuando queda a menos de snapDist (el borde del casillero, la línea de corte).
const LEJOS = 100000; // la caja no tiene tope: se corre todo para usar las cuentas del recorte
export function resizeBox(start, handle, p, {
  shift = false, alt = false, minSize = 1, snapX = [], snapY = [], snapDist = 0,
} = {}) {
  const calc = (pt) => {
    const r = resizeCropRect(
      { x: start.x + LEJOS, y: start.y + LEJOS, w: start.w, h: start.h },
      handle,
      { x: pt.x + LEJOS, y: pt.y + LEJOS },
      { W: 2 * LEJOS, H: 2 * LEJOS, shift, alt, minSize },
    );
    return { x: r.x - LEJOS, y: r.y - LEJOS, w: r.w, h: r.h };
  };
  const box = calc(p);
  if (!(snapDist > 0)) return box;

  const tocaW = handle.includes('w');
  const tocaE = handle.includes('e');
  const tocaN = handle.includes('n');
  const tocaS = handle.includes('s');
  const cerca = (v, lineas) => {
    let mejor = null;
    let d = snapDist;
    for (const l of lineas) {
      const dl = Math.abs(l - v);
      if (dl <= d) { d = dl; mejor = l; }
    }
    return mejor == null ? null : { linea: mejor, d };
  };
  const ladoX = tocaW ? box.x : tocaE ? box.x + box.w : null;
  const ladoY = tocaN ? box.y : tocaS ? box.y + box.h : null;
  const sx = ladoX == null ? null : cerca(ladoX, snapX);
  const sy = ladoY == null ? null : cerca(ladoY, snapY);
  if (!sx && !sy) return box;

  if (!(isCornerHandle(handle) && !alt)) {
    // Cada lado por separado: el que quedó cerca de una línea se pega a ella.
    return calc({ x: sx ? sx.linea : p.x, y: sy ? sy.linea : p.y });
  }
  // Parejo: se pega un solo lado (el que quedó más cerca) y el otro acompaña.
  const aspect = start.w / start.h || 1;
  const fijoX = shift ? start.x + start.w / 2 : (tocaW ? start.x + start.w : start.x);
  const fijoY = shift ? start.y + start.h / 2 : (tocaN ? start.y + start.h : start.y);
  if (sx && (!sy || sx.d <= sy.d)) {
    const dh = Math.abs(sx.linea - fijoX) / aspect;
    return calc({ x: sx.linea, y: fijoY + (tocaN ? -dh : dh) });
  }
  const dw = Math.abs(sy.linea - fijoY) * aspect;
  return calc({ x: fijoX + (tocaW ? -dw : dw), y: sy.linea });
}

// Escribir el ancho o el alto a mano (mm). El centro queda donde estaba. Con
// keepAspect el otro lado acompaña (no deforma); sin él, queda como está.
export function setBoxSize(box, { w, h } = {}, { keepAspect = true } = {}) {
  const aspect = box.w / box.h || 1;
  let nw = box.w;
  let nh = box.h;
  const vw = Number(w);
  const vh = Number(h);
  if (Number.isFinite(vw) && vw > 0) {
    nw = vw;
    if (keepAspect) nh = nw / aspect;
  } else if (Number.isFinite(vh) && vh > 0) {
    nh = vh;
    if (keepAspect) nw = nh * aspect;
  }
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  return { x: cx - nw / 2, y: cy - nh / 2, w: nw, h: nh };
}

// Volver a la proporción del archivo: la imagen sin deformar más grande que
// entra en la caja actual, con el mismo centro.
export function restoreAspect(box, naturalAspect) {
  const w = Math.min(box.w, box.h * naturalAspect);
  const h = w / naturalAspect;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

// Cuánto se deformó, para mostrarlo: +10 = 10 % más ancha, −10 = 10 % más alta.
export function stretchPercent(stretch) {
  const k = Number(stretch);
  if (!Number.isFinite(k) || k <= 0) return 0;
  return k >= 1 ? (k - 1) * 100 : -(1 / k - 1) * 100;
}
