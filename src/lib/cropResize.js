// Cuentas del recuadro de recorte (rectángulo y círculo comparten la misma caja).
// Puro, sin DOM, para poder probarlo en node.
//
// Mismas reglas que al estirar un objeto en Corel:
//   · Tirador de un LADO     → mueve ese lado.
//   · Tirador de una ESQUINA → agranda/achica PROPORCIONAL (mantiene la forma).
//   · Alt (en una esquina)   → libre: cada lado por separado.
//   · Shift                  → desde el centro: el lado de enfrente se mueve igual
//                              (en una esquina, los cuatro lados).
// Todo en píxeles de la imagen; la caja nunca se sale de la imagen (W × H).

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

// La caja más chica permitida que respeta la proporción (el lado corto = min).
function minProporcional(min, aspect) {
  return aspect >= 1 ? [min * aspect, min] : [min, min / aspect];
}

export function isCornerHandle(handle) {
  return typeof handle === 'string' && handle.length === 2;
}

// startRect = caja al empezar a arrastrar; handle = 'n','s','e','w','nw','ne','se','sw';
// p = puntero en px de la imagen. Devuelve la caja nueva { x, y, w, h }.
export function resizeCropRect(startRect, handle, p, {
  W, H, shift = false, alt = false, minSize = 4,
} = {}) {
  const r = startRect;
  const corner = isCornerHandle(handle);
  const proportional = corner && !alt;
  const tocaW = handle.includes('w');
  const tocaE = handle.includes('e');
  const tocaN = handle.includes('n');
  const tocaS = handle.includes('s');
  const aspect = r.w / r.h || 1;

  if (shift) {
    // Desde el centro: el centro queda fijo y la caja crece/achica pareja.
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    let halfW = (tocaW || tocaE) ? Math.abs(p.x - cx) : r.w / 2;
    let halfH = (tocaN || tocaS) ? Math.abs(p.y - cy) : r.h / 2;
    if (proportional) {
      if (halfW / aspect >= halfH) halfH = halfW / aspect;
      else halfW = halfH * aspect;
    }
    const maxHalfW = Math.min(cx, W - cx);
    const maxHalfH = Math.min(cy, H - cy);
    const minHalf = minSize / 2;
    if (proportional) {
      const fit = Math.min(1, maxHalfW / halfW, maxHalfH / halfH);
      if (Number.isFinite(fit) && fit > 0 && fit < 1) { halfW *= fit; halfH *= fit; }
      if (halfW < minHalf || halfH < minHalf) {
        [halfW, halfH] = minProporcional(minHalf, aspect);
      }
    } else {
      halfW = clamp(halfW, minHalf, Math.max(minHalf, maxHalfW));
      halfH = clamp(halfH, minHalf, Math.max(minHalf, maxHalfH));
    }
    return { x: cx - halfW, y: cy - halfH, w: halfW * 2, h: halfH * 2 };
  }

  if (proportional) {
    // Esquina: proporcional, con la esquina de enfrente quieta.
    const anchorX = tocaW ? r.x + r.w : r.x;
    const anchorY = tocaN ? r.y + r.h : r.y;
    const desiredW = Math.abs(p.x - anchorX);
    const desiredH = Math.abs(p.y - anchorY);
    let newW;
    let newH;
    // Manda el eje que más se movió; el otro sale de la proporción.
    if (desiredW / aspect >= desiredH) { newW = desiredW; newH = newW / aspect; }
    else { newH = desiredH; newW = newH * aspect; }
    const maxW = tocaW ? anchorX : W - anchorX;
    const maxH = tocaN ? anchorY : H - anchorY;
    const fit = Math.min(1, maxW / newW, maxH / newH);
    if (Number.isFinite(fit) && fit > 0 && fit < 1) { newW *= fit; newH *= fit; }
    if (newW < minSize || newH < minSize) {
      [newW, newH] = minProporcional(minSize, aspect);
    }
    return {
      x: tocaW ? anchorX - newW : anchorX,
      y: tocaN ? anchorY - newH : anchorY,
      w: newW,
      h: newH,
    };
  }

  // Un lado (o esquina con Alt): cada lado por separado.
  let x1 = r.x;
  let y1 = r.y;
  let x2 = r.x + r.w;
  let y2 = r.y + r.h;
  if (tocaW) x1 = clamp(p.x, 0, x2 - minSize);
  if (tocaE) x2 = clamp(p.x, x1 + minSize, W);
  if (tocaN) y1 = clamp(p.y, 0, y2 - minSize);
  if (tocaS) y2 = clamp(p.y, y1 + minSize, H);
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

// Mover la caja (flechas del teclado), sin salirse de la imagen.
export function nudgeCropRect(rect, dx, dy, W, H) {
  return {
    x: clamp(rect.x + dx, 0, Math.max(0, W - rect.w)),
    y: clamp(rect.y + dy, 0, Math.max(0, H - rect.h)),
    w: rect.w,
    h: rect.h,
  };
}

// Escribir el ancho o el alto a mano. El centro queda donde estaba; si la caja
// se sale de la imagen, se corre lo justo para entrar. `w`/`h` que no se pasan
// (o no son un número válido) quedan como están.
export function setCropSize(rect, { w, h } = {}, W, H, minSize = 4) {
  const num = (v, actual, max) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return actual;
    return clamp(n, Math.min(minSize, max), max);
  };
  const nw = num(w, rect.w, W);
  const nh = num(h, rect.h, H);
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  return {
    x: clamp(cx - nw / 2, 0, Math.max(0, W - nw)),
    y: clamp(cy - nh / 2, 0, Math.max(0, H - nh)),
    w: nw,
    h: nh,
  };
}
