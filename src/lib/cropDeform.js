// Deformar la imagen en la ventana de RECORTAR (estirarla o achicarla de un solo
// lado, como en Corel). PURO: solo cuentas, sin pantalla.
//
// La deformación son dos números: `sx` (cuánto se estira el ancho) y `sy`
// (cuánto el alto). 1 = como está; 1,1 = 10 % más; 0,9 = 10 % menos.

export const DEFORM_MIN = 0.2;
export const DEFORM_MAX = 5;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function clampFactor(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return clamp(n, DEFORM_MIN, DEFORM_MAX);
}

/** Deja los dos factores dentro de los límites (cada uno y la relación entre ellos). */
export function normalizeDeform(d) {
  let sx = clampFactor(d?.sx);
  let sy = clampFactor(d?.sy);
  // Un "casi 1" es 1: que no quede deformada por un pelito al soltar.
  if (Math.abs(sx - 1) < 0.0015) sx = 1;
  if (Math.abs(sy - 1) < 0.0015) sy = 1;
  return { sx, sy };
}

/** ¿Cambia algo respecto de la imagen como está? */
export function isDeformed(sx, sy) {
  return Math.abs(sx - 1) > 1e-4 || Math.abs(sy - 1) > 1e-4;
}

/** ¿Cambia la FORMA (no solo el tamaño)? */
export function changesShape(sx, sy) {
  return Math.abs(sx / sy - 1) > 1e-4;
}

/**
 * Escala con que se muestra la imagen (px de pantalla por px de la imagen sin
 * estirar) para que entre en el lugar disponible. Nunca la agranda de más.
 */
export function fitDisplayScale(W, H, sx, sy, availW, availH) {
  if (!(W > 0) || !(H > 0)) return 1;
  const a = availW > 0 ? availW / (W * sx) : 1;
  const b = availH > 0 ? availH / (H * sy) : 1;
  return Math.max(1e-6, Math.min(a, b, 1));
}

/**
 * Arrastrar un lado de la pieza para estirarla.
 *
 * start = { sx, sy, pan:{x,y}, zoom, b, W, H, bbox:{x,y,w,h} } al empezar
 *   (b = escala de la vista; bbox = la pieza en px de la imagen).
 * handle = 'n' | 's' | 'e' | 'w';  dx, dy = cuánto se movió el mouse (px de pantalla).
 *
 * Devuelve { sx, sy, pan }: el lado de enfrente queda quieto en la pantalla y
 * el lado que se agarró sigue al mouse.
 */
export function deformDrag(start, handle, dx, dy) {
  const { sx, sy, pan, zoom, b, W, H, bbox } = start;
  const k = zoom * b;
  let nsx = sx;
  let nsy = sy;
  let px = pan.x;
  let py = pan.y;
  if (handle === 'e' || handle === 'w') {
    const visto = k * sx * bbox.w; // ancho de la pieza en pantalla
    if (visto > 0) {
      const nuevo = Math.max(4, visto + (handle === 'e' ? dx : -dx));
      nsx = clampFactor((sx * nuevo) / visto);
      // Borde que queda quieto, medido desde el centro de la imagen.
      const fijo = (handle === 'e' ? bbox.x : bbox.x + bbox.w) - W / 2;
      px = pan.x + k * fijo * (sx - nsx);
    }
  } else if (handle === 'n' || handle === 's') {
    const visto = k * sy * bbox.h;
    if (visto > 0) {
      const nuevo = Math.max(4, visto + (handle === 's' ? dy : -dy));
      nsy = clampFactor((sy * nuevo) / visto);
      const fijo = (handle === 's' ? bbox.y : bbox.y + bbox.h) - H / 2;
      py = pan.y + k * fijo * (sy - nsy);
    }
  }
  return { sx: nsx, sy: nsy, pan: { x: px, y: py } };
}

/**
 * Al soltar, la vista se vuelve a acomodar (escala bOld → bNew). Devuelve el
 * corrimiento para que el centro de la pieza no salte de lugar.
 */
export function panAfterRefit(pan, { zoom, W, H, bbox, sx, sy, bOld, bNew }) {
  const cx = bbox.x + bbox.w / 2 - W / 2;
  const cy = bbox.y + bbox.h / 2 - H / 2;
  return {
    x: pan.x + zoom * sx * cx * (bOld - bNew),
    y: pan.y + zoom * sy * cy * (bOld - bNew),
  };
}

/** El cuadrado (como se VE, ya estirado) más grande que entra, centrado. */
export function visualSquare(W, H, sx, sy) {
  const lado = Math.min(W * sx, H * sy);
  const w = lado / sx;
  const h = lado / sy;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

/** Tamaño físico de lo que queda: la parte recortada (frac) y estirada. */
export function deformedPhysicalMm(phys, frac, sx = 1, sy = 1) {
  if (!phys || !(phys.w > 0) || !(phys.h > 0)) return phys ?? null;
  const fw = frac && frac.w > 0 ? frac.w : 1;
  const fh = frac && frac.h > 0 ? frac.h : 1;
  return { w: phys.w * fw * sx, h: phys.h * fh * sy };
}

const pct = (v) => {
  const a = Math.abs(v);
  return a < 0.05 ? 'menos de 0,1' : a.toFixed(1).replace('.', ',');
};

/** Texto del aviso: "10,0 % más ancha", "5,0 % más alta"... ('' si no cambia nada). */
export function deformText(sx, sy) {
  if (!isDeformed(sx, sy)) return '';
  if (!changesShape(sx, sy)) {
    return `${pct((sx - 1) * 100)} % más ${sx > 1 ? 'grande' : 'chica'} (sin deformar)`;
  }
  const r = sx / sy;
  const p = r >= 1 ? (r - 1) * 100 : (1 / r - 1) * 100;
  return `${pct(p)} % más ${r >= 1 ? 'ancha' : 'alta'} que el original`;
}
