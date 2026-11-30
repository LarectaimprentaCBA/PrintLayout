// Cuentas del modo "Contorno" de la ventana Recortar imagen. Puro (sin DOM),
// para poder probarlo en node.
//
//   · La vista rápida: a partir de la imagen ya sin fondo (baja resolución) arma
//     un "mapa de distancias" UNA vez; después, mover el borde hacia adentro o
//     hacia afuera es solo comparar números → responde al instante.
//   · El borde en MILÍMETROS: se mide como va a quedar la imagen EN LA HOJA. Al
//     recortar, la imagen se achica a lo que queda y vuelve a llenar su
//     casillero, así que la cuenta mm → píxeles tiene que contar ese reajuste.

import { nearestOpaqueSeeds } from './imageBleed.js'

const QUEDA = 128 // alfa a partir del cual un píxel "queda"

/**
 * Distancia con signo de cada píxel al borde de la silueta, en píxeles:
 * positiva AFUERA (cuánto falta para llegar al dibujo), negativa ADENTRO
 * (cuánto hay hasta el fondo). El borde de la imagen cuenta como fondo.
 * @param {Uint8ClampedArray} data - RGBA con el fondo ya transparente
 * @returns {{ dist: Float32Array, vacia: boolean }}
 */
export function signedDistance(data, w, h) {
  const N = w * h
  const dist = new Float32Array(N)
  const inv = new Uint8ClampedArray(N * 4)
  let quedan = 0
  for (let i = 0; i < N; i++) {
    if (data[i * 4 + 3] >= QUEDA) quedan++
    else inv[i * 4 + 3] = 255
  }
  if (!quedan) { dist.fill(Infinity); return { dist, vacia: true } }
  const afuera = nearestOpaqueSeeds(data, w, h, QUEDA) // semilla = dibujo
  const adentro = nearestOpaqueSeeds(inv, w, h, QUEDA) // semilla = fondo
  for (let i = 0; i < N; i++) {
    const x = i % w, y = (i / w) | 0
    if (data[i * 4 + 3] >= QUEDA) {
      let d = Math.min(x + 1, y + 1, w - x, h - y)
      const sx = adentro.seedX[i]
      if (sx >= 0) d = Math.min(d, Math.hypot(sx - x, adentro.seedY[i] - y))
      dist[i] = -(d - 0.5)
    } else {
      const sx = afuera.seedX[i]
      dist[i] = sx >= 0 ? Math.hypot(sx - x, afuera.seedY[i] - y) - 0.5 : Infinity
    }
  }
  return { dist, vacia: false }
}

/**
 * Caja de lo que queda con el borde corrido `offsetPx` (dist ≤ offset), o null
 * si no queda nada.
 */
export function keptBBox(dist, w, h, offsetPx = 0) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (dist[y * w + x] <= offsetPx) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (x1 < 0) return null
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/**
 * Pinta la vista: lo que SE SACA queda cuadriculado (opaco, tapa la imagen que
 * está abajo), lo que QUEDA transparente (se ve la imagen), y una línea clara
 * finita justo por donde va el recorte.
 * @param {Uint8ClampedArray} out - RGBA w×h, se pisa entero
 * @param {number} offsetPx - borde: + afuera / − adentro (px de esta vista)
 * @param {number} cuadro - lado de cada cuadradito (px de esta vista)
 */
export function paintRemoved(out, dist, w, h, offsetPx = 0, cuadro = 8) {
  const c = Math.max(2, Math.round(cuadro))
  for (let y = 0; y < h; y++) {
    const fy = (y / c) | 0
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const d = dist[i] - offsetPx // > 0 = se saca
      const o = i * 4
      if (d <= -0.5) { out[o + 3] = 0; continue }
      if (d < 1) {
        // La línea del recorte: el primer píxel de lo que se saca. Del lado de
        // adentro se desvanece, para que el borde no se vea en escalera.
        out[o] = 255; out[o + 1] = 255; out[o + 2] = 255
        out[o + 3] = d >= 0.5 ? 235 : Math.round(235 * (d + 0.5))
        continue
      }
      const claro = (((x / c) | 0) + fy) % 2 === 0
      out[o] = claro ? 26 : 15; out[o + 1] = claro ? 29 : 17; out[o + 2] = claro ? 36 : 21
      out[o + 3] = 255
    }
  }
  return out
}

/**
 * Milímetros por píxel con que se ve en la hoja una imagen de bw×bh px puesta
 * en un lugar de wMm×hMm ("entera" = entra completa; "rellenar" = lo llena).
 */
export function mmPerPx(bw, bh, lugar) {
  if (!lugar || !(lugar.wMm > 0) || !(lugar.hMm > 0)) return 0
  return mmPorPx(bw, bh, lugar)
}

function mmPorPx(bw, bh, lugar) {
  const a = lugar.wMm / Math.max(1, bw)
  const b = lugar.hMm / Math.max(1, bh)
  return lugar.fit === 'cover' ? Math.max(a, b) : Math.min(a, b)
}

/**
 * Borde pedido en mm (como queda EN LA HOJA) → píxeles de la imagen.
 *
 * `bbox` = caja de la silueta sin borde, en px de la imagen. El recorte deja la
 * imagen del tamaño de esa caja agrandada por el borde (sin pasarse de la
 * imagen) y esa imagen nueva es la que llena el casillero: por eso el borde
 * cambia la escala y la cuenta se resuelve de a pasos.
 *
 * @param {number} mm - + afuera / − adentro
 * @param {{x:number,y:number,w:number,h:number}} bbox
 * @param {{wMm:number,hMm:number,fit?:string}} lugar - dónde va la imagen en la hoja
 * @returns {number} píxeles (con decimales), mismo signo que `mm`
 */
export function marginMmToPx(mm, bbox, imgW, imgH, lugar) {
  const m = Number(mm) || 0
  if (!m || !bbox || !lugar || !(lugar.wMm > 0) || !(lugar.hMm > 0)) return 0
  const cajaCon = (o) => {
    const x0 = Math.max(0, bbox.x - o), y0 = Math.max(0, bbox.y - o)
    const x1 = Math.min(imgW, bbox.x + bbox.w + o), y1 = Math.min(imgH, bbox.y + bbox.h + o)
    return [Math.max(1, x1 - x0), Math.max(1, y1 - y0)]
  }
  // No comerse más de la mitad del lado más corto (borde negativo).
  const piso = -Math.min(bbox.w, bbox.h) / 2 + 1
  let o = m / mmPorPx(bbox.w, bbox.h, lugar)
  for (let k = 0; k < 12; k++) {
    const [bw, bh] = cajaCon(o)
    const sig = Math.max(piso, m / mmPorPx(bw, bh, lugar))
    if (Math.abs(sig - o) < 0.01) { o = sig; break }
    o = sig
  }
  return o
}

/**
 * Dónde va (o iría) la imagen en la hoja, para medir el borde en mm.
 * Si no se sabe el casillero: su tamaño físico; si tampoco, como impresa a 300 ppp.
 * @returns {{wMm:number,hMm:number,fit:string,origen:'hoja'|'fisico'|'ppp'}}
 */
export function placementFor(image, lugarEnHoja) {
  if (lugarEnHoja && lugarEnHoja.wMm > 0 && lugarEnHoja.hMm > 0) {
    return { wMm: lugarEnHoja.wMm, hMm: lugarEnHoja.hMm, fit: lugarEnHoja.fit === 'cover' ? 'cover' : 'contain', origen: 'hoja' }
  }
  const f = image?.physicalSizeMm
  if (f && f.w > 0 && f.h > 0) return { wMm: f.w, hMm: f.h, fit: 'contain', origen: 'fisico' }
  const W = Math.max(1, image?.width || 1), H = Math.max(1, image?.height || 1)
  return { wMm: (W * 25.4) / 300, hMm: (H * 25.4) / 300, fit: 'contain', origen: 'ppp' }
}

/** Caja común de varios polígonos [[x,y],...] en px. */
export function polysBBox(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const p of polys || []) {
    for (const pt of p) {
      const x = Array.isArray(pt) ? pt[0] : pt.x
      const y = Array.isArray(pt) ? pt[1] : pt.y
      if (x < x0) x0 = x
      if (y < y0) y0 = y
      if (x > x1) x1 = x
      if (y > y1) y1 = y
    }
  }
  if (!Number.isFinite(x0)) return null
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}
