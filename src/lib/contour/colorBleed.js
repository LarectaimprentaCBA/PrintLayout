// Sangrado de COLOR para stickers cortados por contorno.
//
// El problema: un sticker de forma libre sobre fondo blanco. Si el corte va justo
// por el borde del dibujo, cualquier corrimiento del plotter deja un filo blanco;
// para evitarlo había que meter el corte hacia adentro (comiéndose el diseño) o
// armar el sangrado a mano en tres pasos. Acá se hace solo: alrededor de la
// silueta que YA detecta el corte se pinta una franja de N mm con el color del
// propio borde (rosa donde el borde es rosa, rojo donde es rojo). El diseño no
// se achica ni se mueve y la línea de corte no cambia.
//
// Este archivo tiene (a) el cálculo PURO, testeable en Node, y (b) el armado de
// la imagen con canvas (solo navegador), con caché por imagen + parámetros.

import { solidBgRemoval, detectBorderColor, contourWorkingDim } from './solidBgRemoval.js'
import { nearestOpaqueSeeds } from '../imageBleed.js'
import { isFixedShape } from './fixedShape.js'
import { fillColorUnderAlpha, encodePngRgba } from '../pngEncode.js'

const OPACO = 250

/**
 * PURO. Achica la silueta 1 px (erosión 3×3 del alfa), in place. El borde de un
 * dibujo sobre blanco siempre trae una línea de píxeles "lavados" (mezcla con el
 * fondo); sacándola, el color que se estira es el del dibujo y no ese gris.
 */
export function erodeAlpha(data, W, H) {
  const a0 = new Uint8Array(W * H)
  for (let p = 0; p < W * H; p++) a0[p] = data[p * 4 + 3]
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x
      let m = a0[p]
      if (m === 0) continue
      for (let dy = -1; dy <= 1 && m > 0; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= H) { m = 0; break }
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= W) { m = 0; break }
          const v = a0[yy * W + xx]
          if (v < m) m = v
        }
      }
      data[p * 4 + 3] = m
    }
  }
  return data
}

/**
 * PURO. De qué color es la LÍNEA dibujada en el borde. Para cada punto del borde
 * toma el píxel más distinto del fondo entre los primeros de la silueta (los de
 * al lado están lavados) y se queda con el color que más se repite. Si el borde
 * no tiene un color parejo (menos del 60 %), no hay una línea: devuelve null.
 */
function lineColor(data, W, H, prof, bg) {
  const cuenta = new Map()
  const vistos = []
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x
      if (!(prof[p] > 0 && prof[p] < 1.5)) continue
      let mejor = -1, max = -1
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx, yy = y + dy
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue
          const q = yy * W + xx
          if (!(prof[q] > 0 && prof[q] <= 2.5)) continue
          const d = dist2(data, q, bg)
          if (d > max) { max = d; mejor = q }
        }
      }
      if (mejor < 0) continue
      vistos.push(mejor)
      const i = mejor * 4
      const k = ((data[i] >> 5) << 6) | ((data[i + 1] >> 5) << 3) | (data[i + 2] >> 5)
      const e = cuenta.get(k)
      if (e) { e.n++; e.r += data[i]; e.g += data[i + 1]; e.b += data[i + 2] }
      else cuenta.set(k, { n: 1, r: data[i], g: data[i + 1], b: data[i + 2] })
    }
  }
  let top = null
  for (const e of cuenta.values()) if (!top || e.n > top.n) top = e
  if (!top) return null
  const L = { r: top.r / top.n, g: top.g / top.n, b: top.b / top.n }
  let iguales = 0
  for (const q of vistos) if (dist2(data, q, L) <= CERCA * CERCA) iguales++
  return iguales >= vistos.length * 0.6 ? L : null
}

// Hasta qué distancia (RGB) un color cuenta como "el de la línea".
const CERCA = 90

function dist2(data, p, c) {
  const i = p * 4
  const r = data[i] - c.r, g = data[i + 1] - c.g, b = data[i + 2] - c.b
  return r * r + g * g + b * b
}

/**
 * PURO. Borra la línea del borde: saca de la silueta (alfa 0), in place, la
 * línea que trae dibujada el diseño, buscándola hasta `erasePx` hacia adentro.
 * Después `paintHalo` llena ese lugar con el color que estaba PEGADO a la línea.
 *
 * Se borra solo la línea y su borde lavado, no toda la franja: si entre la línea
 * y el dibujo hay blanco, ese blanco es del sticker y tiene que quedar (antes se
 * iba con la línea y el color del dibujo avanzaba sobre él). Si el borde no tiene
 * un color parejo, no se puede saber cuál es la línea y se borra la franja entera.
 *
 * Lo de afuera de la imagen cuenta como "afuera". Si borrar se comería TODO el
 * dibujo (sticker muy finito para ese valor) no toca nada y devuelve false.
 */
export function eraseBorder(data, W, H, erasePx, threshold = OPACO, bg = { r: 255, g: 255, b: 255 }) {
  const E = Math.max(0, Number(erasePx) || 0)
  if (!(E > 0)) return false
  const N = W * H
  // "Semillas" = lo que NO es dibujo: así la distancia al más cercano es la
  // profundidad de cada píxel adentro de la silueta.
  const inv = new Uint8ClampedArray(N * 4)
  let opacos = 0
  for (let i = 0; i < N; i++) {
    if (data[i * 4 + 3] >= threshold) opacos++
    else inv[i * 4 + 3] = 255
  }
  if (!opacos) return false
  const { seedX, seedY } = nearestOpaqueSeeds(inv, W, H, 128)
  const prof = new Float32Array(N) // 0 = afuera
  let quedan = 0
  for (let i = 0; i < N; i++) {
    if (data[i * 4 + 3] < threshold) continue
    const x = i % W, y = (i / W) | 0
    let d = Math.min(x + 1, y + 1, W - x, H - y) // hasta el borde de la imagen
    const sx = seedX[i]
    if (sx >= 0) {
      const dx = sx - x, dy = seedY[i] - y
      d = Math.min(d, Math.sqrt(dx * dx + dy * dy))
    }
    prof[i] = d
    if (d > E) quedan++
  }
  if (!quedan) return false

  const L = lineColor(data, W, H, prof, bg)
  const borrar = L ? marcarLinea(data, W, H, prof, E, L) : null
  for (let i = 0; i < N; i++) {
    if (prof[i] > 0 && prof[i] <= E && (!borrar || borrar[i])) data[i * 4 + 3] = 0
  }
  return true
}

// Qué píxeles de la franja (profundidad ≤ E) son la línea de color L.
function marcarLinea(data, W, H, prof, E, L) {
  const N = W * H
  const marca = new Uint8Array(N)
  const cola = new Int32Array(N)
  let n = 0
  const enFranja = (p) => prof[p] > 0 && prof[p] <= E
  const vecinos = (p, f) => {
    const x = p % W, y = (p / W) | 0
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy
        if ((dx || dy) && xx >= 0 && yy >= 0 && xx < W && yy < H) f(yy * W + xx)
      }
    }
  }
  const poner = (p) => { marca[p] = 1; cola[n++] = p }

  // (1) El filo de la silueta, y desde ahí todo lo del color de la línea que
  // esté pegado (un detalle del mismo color más adentro, suelto, no se toca).
  for (let p = 0; p < N; p++) if (enFranja(p) && prof[p] <= 2) poner(p)
  for (let h = 0; h < n; h++) {
    vecinos(cola[h], (q) => {
      if (!marca[q] && enFranja(q) && dist2(data, q, L) <= CERCA * CERCA) poner(q)
    })
  }
  // (2) El borde lavado de la línea: mientras el color se siga alejando del de
  // la línea. Al llegar a un color parejo (blanco o el del dibujo) se frena.
  for (let h = 0; h < n; h++) {
    const p = cola[h]
    const dp = Math.sqrt(dist2(data, p, L))
    vecinos(p, (q) => {
      if (!marca[q] && enFranja(q) && prof[q] > prof[p] && Math.sqrt(dist2(data, q, L)) > dp + 8) poner(q)
    })
  }
  // (3) Un píxel más, para que al agrandar no se cuele nada de la línea.
  const hasta = n
  for (let h = 0; h < hasta; h++) vecinos(cola[h], (q) => { if (!marca[q] && enFranja(q)) poner(q) })

  // (4) Lo que quedó suelto entre el borde y la línea también se va: solo se
  // conserva lo que sigue unido al interior del sticker.
  const unido = new Uint8Array(N)
  n = 0
  // (A la cola solo lo pegado a la franja: más adentro no hay nada que unir.)
  for (let p = 0; p < N; p++) if (prof[p] > E) { unido[p] = 1; if (prof[p] <= E + 4) cola[n++] = p }
  for (let h = 0; h < n; h++) {
    vecinos(cola[h], (q) => { if (!unido[q] && !marca[q] && enFranja(q)) { unido[q] = 1; cola[n++] = q } })
  }
  for (let p = 0; p < N; p++) if (enFranja(p) && !unido[p]) marca[p] = 1
  return marca
}

/**
 * PURO. Pinta la franja, in place, sobre un RGBA W×H que tiene el dibujo opaco
 * y el resto transparente:
 *   - lo opaco queda como está;
 *   - lo que está a `radiusPx` o menos del dibujo toma el color del borde más
 *     cercano (muestreado `insetPx` hacia adentro, para no agarrar el filo);
 *   - lo que está más lejos queda transparente.
 * El borde de afuera de la franja se suaviza en 1 px.
 *
 * `desde` (opcional, de nearestOpaqueSeeds): la silueta desde la que se mide el
 * ancho, cuando no es la de `data` (se le borró la línea: el relleno tapa ese
 * lugar pero hacia afuera se cuenta desde el borde original). `fondo`: un color
 * casi igual a este se pinta exactamente así (suciedad de JPG en lo blanco).
 */
export function paintHalo(data, W, H, { radiusPx, insetPx = 2, threshold = OPACO, desde = null, fondo = null } = {}) {
  const R = Math.max(0, Number(radiusPx) || 0)
  const { seedX, seedY } = nearestOpaqueSeeds(data, W, H, threshold)
  const N = W * H
  // Los colores se leen de una copia: si no, un píxel ya pintado podría servir
  // de muestra para el siguiente.
  const src = new Uint8ClampedArray(data)
  for (let i = 0; i < N; i++) {
    if (src[i * 4 + 3] >= threshold) { data[i * 4 + 3] = 255; continue }
    const sx = seedX[i]
    if (sx < 0) { data[i * 4 + 3] = 0; continue }
    const sy = seedY[i]
    const x = i % W, y = (i / W) | 0
    const vx = sx - x, vy = sy - y
    const dist = Math.sqrt(vx * vx + vy * vy)
    const ancho = desde
      ? (desde.seedX[i] < 0 ? Infinity : Math.hypot(desde.seedX[i] - x, desde.seedY[i] - y))
      : dist
    if (ancho > R + 0.5) { data[i * 4 + 3] = 0; continue }
    // Muestra un poco adentro del borde, en la dirección píxel → borde.
    let si = sy * W + sx
    if (insetPx > 0 && dist >= 0.5) {
      const px = Math.round(sx + (vx / dist) * insetPx)
      const py = Math.round(sy + (vy / dist) * insetPx)
      if (px >= 0 && px < W && py >= 0 && py < H) {
        const ci = py * W + px
        if (src[ci * 4 + 3] >= threshold) si = ci
      }
    }
    const limpio = fondo && dist2(src, si, fondo) <= 16 * 16
    data[i * 4] = limpio ? fondo.r : src[si * 4]
    data[i * 4 + 1] = limpio ? fondo.g : src[si * 4 + 1]
    data[i * 4 + 2] = limpio ? fondo.b : src[si * 4 + 2]
    const fuera = ancho - (R - 0.5) // 0..1 en el último píxel de la franja
    data[i * 4 + 3] = fuera <= 0 ? 255 : Math.round(255 * (1 - Math.min(1, fuera)))
  }
  return data
}

/**
 * PURO. Cuánto puede salirse la franja de cada celda sin pisar a la vecina:
 * hasta `maxMm`, y nunca más que la MITAD del hueco con la celda de al lado.
 * Devuelve por celda { l, t, r, b } en mm (≥ 0).
 */
export function bleedAllowances(cells, maxMm) {
  const M = Math.max(0, Number(maxMm) || 0)
  return (cells || []).map((c, i) => {
    let l = M, t = M, r = M, b = M
    for (let j = 0; j < cells.length; j++) {
      if (j === i) continue
      const o = cells[j]
      // Vecina "al costado" = sus alturas se cruzan (contando la franja).
      const cruzaY = o.y < c.y + c.h + M && o.y + o.h > c.y - M
      const cruzaX = o.x < c.x + c.w + M && o.x + o.w > c.x - M
      if (cruzaY) {
        if (o.x >= c.x + c.w - 1e-6) r = Math.min(r, Math.max(0, (o.x - (c.x + c.w)) / 2))
        else if (o.x + o.w <= c.x + 1e-6) l = Math.min(l, Math.max(0, (c.x - (o.x + o.w)) / 2))
      }
      if (cruzaX) {
        if (o.y >= c.y + c.h - 1e-6) b = Math.min(b, Math.max(0, (o.y - (c.y + c.h)) / 2))
        else if (o.y + o.h <= c.y + 1e-6) t = Math.min(t, Math.max(0, (c.y - (o.y + o.h)) / 2))
      }
    }
    return { l, t, r, b }
  })
}

/**
 * PURO. ¿Va franja de color en esta celda? Devuelve los parámetros o null.
 * Misma regla para la vista en pantalla y para lo que se imprime.
 *
 * No va (queda todo como siempre) si: la hoja no es de corte por contorno, el
 * valor es 0, la imagen tiene forma fija, no entra "entera" (rellenar/recortar),
 * tiene borde blanco, o el casillero la muestra girada.
 *
 * Con `cell` e `image`: "Rellenar" cuenta como entera si no llega a recortar
 * nada (una lámina A4 en un casillero A4 se ve igual en los dos modos).
 */
export function colorBleedFor(template, imgId, {
  fitMode = 'contain', borderMm = 0, rotated = false, cell = null, image = null,
} = {}) {
  if (!template || template.cutShape !== 'contour') return null
  const mm = colorBleedMm(template, imgId)
  const eraseMm = eraseBorderMm(template, imgId)
  if (!(mm > 0) && !(eraseMm > 0)) return null
  if (borderMm > 0 || rotated) return null
  if (fitMode === 'cover' && !coverIsWhole(cell, image)) return null
  const ov = (template.contourByImage && template.contourByImage[imgId]) || null
  if (ov && isFixedShape(ov.shape)) return null
  const outerBorder = (ov?.outerBorder ?? template.contourOuterBorder ?? true) === true
  const includeHoles = outerBorder ? false : ((ov?.includeHoles ?? template.contourIncludeHoles) === true)
  const cutOffsetMm = Number(ov?.bleedMm ?? template.contourBleedMm) || 0
  return {
    tolerance: ov?.tolerance ?? template.contourTolerance ?? 32,
    // Un hueco interno solo se pinta si se CORTA (es descarte). Si no se corta
    // es parte del sticker y tiene que quedar como está.
    detectHoles: includeHoles,
    // La franja se cuenta desde la LÍNEA DE CORTE: si el corte va por afuera del
    // dibujo (sangrado positivo), el color llega hasta el corte y sigue N mm más.
    // Sin "Extender color" no se pinta nada por afuera del dibujo.
    haloMm: mm > 0 ? Math.min(20, mm + Math.max(0, cutOffsetMm)) : 0,
    maxMm: mm > 0 ? Math.min(20, mm + Math.max(0, cutOffsetMm)) : 0,
    // Línea del borde a borrar (mm hacia adentro desde el borde del dibujo).
    eraseMm,
  }
}

// Hasta cuánto (mm, sumando los dos lados) "Rellenar" cuenta como sin recorte.
const RECORTE_NULO_MM = 0.5

/**
 * PURO. ¿"Rellenar" muestra la imagen completa en este casillero? Pasa cuando
 * los dos tienen la misma proporción: sobra menos de medio milímetro.
 */
export function coverIsWhole(cell, image) {
  const iw = Number(image?.width), ih = Number(image?.height)
  if (!cell || !(cell.w > 0) || !(cell.h > 0) || !(iw > 0) || !(ih > 0)) return false
  const s = Math.max(cell.w / iw, cell.h / ih)
  return Math.max(iw * s - cell.w, ih * s - cell.h) <= RECORTE_NULO_MM
}

/**
 * PURO. En una hoja por contorno, cuántas imágenes están en "Rellenar" y salen
 * recortadas: ahí el corte (que va sobre la imagen entera) no coincide con lo
 * impreso, y "Extender color" / "Borrar línea" no actúan. Para avisarlo.
 */
export function contourCoverConflicts(template, assignments, imageMap, layoutFitMode = 'contain') {
  const cells = template?.celdas || []
  if (template?.cutShape !== 'contour' || !cells.length || !imageMap) return 0
  const malas = new Set()
  for (let i = 0; i < (assignments || []).length; i++) {
    const id = assignments[i]
    const im = id ? imageMap.get(id) : null
    if (!im || malas.has(id)) continue
    if (isFixedShape(template.contourByImage?.[id]?.shape)) continue
    if ((im.fitOverride ?? layoutFitMode) !== 'cover') continue
    if (!coverIsWhole(cells[i % cells.length], im)) malas.add(id)
  }
  return malas.size
}

// Valor en mm (0..10) propio de una imagen si lo tiene, o el de la hoja.
function mmDe(template, imgId, propio, deLaHoja) {
  if (!template || template.cutShape !== 'contour') return 0
  const ov = imgId != null ? template.contourByImage?.[imgId] : null
  const v = Number(ov?.[propio] ?? template[deLaHoja]) || 0
  return v > 0 ? Math.min(10, v) : 0
}

/**
 * PURO. "Extender color", en mm (0 = apagado): el de la imagen si tiene ajuste
 * propio, o el de la hoja. Sin `imgId`, el de la hoja.
 */
export function colorBleedMm(template, imgId = null) {
  return mmDe(template, imgId, 'colorBleedMm', 'contourColorBleedMm')
}

/**
 * PURO. "Borrar línea del borde", en mm (0 = apagado, tope 10): el de la imagen
 * si tiene ajuste propio, o el de la hoja. Sin `imgId`, el de la hoja.
 */
export function eraseBorderMm(template, imgId = null) {
  return mmDe(template, imgId, 'eraseBorderMm', 'contourEraseBorderMm')
}

/**
 * PURO. ¿La hoja dibuja los stickers "retocados" (franja de color y/o línea del
 * borde borrada)? Es lo que decide si hay que calcular los recortes por celda.
 */
export function colorBleedActive(template) {
  return maxHaloMm(template) > 0 || eraseBorderMm(template) > 0
    || Object.keys(template?.contourByImage || {}).some((id) => eraseBorderMm(template, id) > 0)
}

/**
 * PURO. La franja más ancha que puede pedir esta hoja (mm), contando el
 * sangrado del corte de la hoja y el de cada imagen. 0 = la hoja no usa franja.
 */
export function maxHaloMm(template) {
  if (!template || template.cutShape !== 'contour') return 0
  const de = (id, corte) => {
    const mm = colorBleedMm(template, id)
    return mm > 0 ? mm + Math.max(0, Number(corte) || 0) : 0
  }
  let max = de(null, template.contourBleedMm)
  for (const [id, o] of Object.entries(template.contourByImage || {})) {
    max = Math.max(max, de(id, o?.bleedMm ?? template.contourBleedMm))
  }
  return Math.min(20, max)
}

/**
 * PURO. Dónde va la imagen con franja dentro de la celda (encuadre "entera",
 * igual que exportPdf.fitContain y que el mapeo del corte). `padFrac` = cuánto
 * se agrandó la imagen de cada lado, como fracción de su ancho.
 * Devuelve { x, y, w, h } en mm de la hoja.
 */
export function bleedPlacement(cell, imgW, imgH, padFrac) {
  const s = Math.min(cell.w / imgW, cell.h / imgH)
  const drawW = imgW * s, drawH = imgH * s
  const ox = cell.x + (cell.w - drawW) / 2
  const oy = cell.y + (cell.h - drawH) / 2
  const pad = padFrac * drawW
  return { x: ox - pad, y: oy - pad, w: drawW + 2 * pad, h: drawH + 2 * pad, padMm: pad }
}

// ── Armado de la imagen (navegador) ─────────────────────────────────────────

const cache = new Map() // clave → Promise<resultado>
const MAX_CACHE = 120
const MAX_LADO = 4096

// Lado máximo (px) de la imagen que se muestra en pantalla.
const VISTA_MAX = 1400

// PNG de un canvas, ya mismo (sincrónico).
function pngAhora(canvas) {
  const b64 = canvas.toDataURL('image/png').split(',')[1] || ''
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  if (!bytes.length) throw new Error('no se pudo armar la franja de color')
  return bytes
}

function loadImg(src) {
  return new Promise((resolve, reject) => {
    const im = new Image()
    im.onload = () => resolve(im)
    im.onerror = () => reject(new Error('no se pudo leer la imagen'))
    im.src = src
  })
}

// La silueta del dibujo y el original ya leído, por imagen + tolerancia. Detectar
// el borde es lo caro y NO depende del ancho de la franja: al mover el sangrado
// de a 0,1 mm se reusa y solo se repinta la franja.
const siluetas = new Map() // clave → Promise<{ mask, original }>
const MAX_SILUETAS = 12

function siluetaDe(image, tolerance, detectHoles, maxDim) {
  const key = [image.id, (image.dataUrl || '').length, tolerance, detectHoles ? 'H' : 'B', maxDim].join('|')
  let pr = siluetas.get(key)
  if (pr) { siluetas.delete(key); siluetas.set(key, pr); return pr }
  pr = (async () => {
    const blob = await (await fetch(image.dataUrl)).blob()
    // La MISMA silueta que usa el corte (misma tolerancia, misma resolución).
    const maskBlob = await solidBgRemoval(blob, { tolerance, detectHoles, defringe: true, maxDim })
    const [mask, original] = await Promise.all([createImageBitmap(maskBlob), loadImg(image.dataUrl)])
    return { mask, original }
  })()
  pr.catch(() => { if (siluetas.get(key) === pr) siluetas.delete(key) })
  siluetas.set(key, pr)
  if (siluetas.size > MAX_SILUETAS) {
    const vieja = siluetas.keys().next().value
    const pv = siluetas.get(vieja)
    siluetas.delete(vieja)
    if (pv) pv.then((r) => { try { r.mask.close?.() } catch (_) { /* noop */ } }).catch(() => {})
  }
  return pr
}

// Color del fondo que rodea al dibujo (el mismo que se usa para sacarlo).
function colorDeFondo(original, w, h) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const x = c.getContext('2d', { willReadFrequently: true })
  x.fillStyle = '#ffffff'
  x.fillRect(0, 0, w, h)
  x.drawImage(original, 0, 0, w, h)
  return detectBorderColor(x.getImageData(0, 0, w, h).data, w, h)
}

async function construir(image, { tolerance, detectHoles, haloMm, eraseMm = 0 }, cellW, cellH) {
  const { mask, original } = await siluetaDe(image, tolerance, detectHoles, contourWorkingDim({ w: cellW, h: cellH }, image))
  const w = mask.width, h = mask.height

  // mm → px de trabajo: la imagen entra "entera" en la celda.
  const drawWmm = Math.min(cellW / w, cellH / h) * w
  const pxPorMm = w / drawWmm
  const tope = Math.round(Math.max(w, h) * 0.6)
  const haloPx = Math.min(Math.round(haloMm * pxPorMm), tope)
  // Línea del borde a borrar. Como mucho un tercio del lado más corto: más que
  // eso ya no es "la línea", es el dibujo.
  const erasePx = eraseMm > 0
    ? Math.max(1, Math.min(Math.round(eraseMm * pxPorMm), Math.floor(Math.min(w, h) / 3)))
    : 0
  // Al borrar, el relleno se pasa 2 px del borde del dibujo: tapa del todo la
  // línea original (que en pantalla sigue dibujada abajo) sin dejarle un filo.
  const SOBRA = 2
  const p = erasePx > 0 ? Math.max(1, haloPx + SOBRA + 1) : Math.max(1, haloPx)
  const W = w + 2 * p, H = h + 2 * p

  // Franja + dibujo a resolución de trabajo.
  const cH = document.createElement('canvas')
  cH.width = W; cH.height = H
  const xH = cH.getContext('2d', { willReadFrequently: true })
  xH.drawImage(mask, p, p)
  const id = xH.getImageData(0, 0, W, H)
  erodeAlpha(id.data, W, H)
  const fondo = erasePx > 0 ? colorDeFondo(original, w, h) : null
  const silueta = erasePx > 0 ? nearestOpaqueSeeds(id.data, W, H, OPACO) : null
  const borro = erasePx > 0 && eraseBorder(id.data, W, H, erasePx, OPACO, fondo)
  // Silueta achicada, para recortar el original después (antes de pintar la franja).
  const cM = document.createElement('canvas')
  cM.width = W; cM.height = H
  cM.getContext('2d').putImageData(id, 0, 0)
  paintHalo(id.data, W, H, {
    // +1 por el píxel que sacó erodeAlpha.
    radiusPx: borro ? haloPx + SOBRA + 1 : p,
    desde: borro ? silueta : null,
    fondo: borro ? fondo : null,
    // Sin la línea, lo que quedó ya está limpio: el color se toma de pegado al
    // borde. Más adentro podría saltear un blanco angosto y agarrar el dibujo.
    insetPx: borro ? 1 : Math.max(2, Math.round(0.25 * pxPorMm)),
  })
  xH.putImageData(id, 0, 0)

  // Salida a la resolución del ORIGINAL (el dibujo no pierde definición).
  let k = original.naturalWidth / w
  if (Math.max(W, H) * k > MAX_LADO) k = MAX_LADO / Math.max(W, H)
  const FW = Math.max(1, Math.round(W * k)), FH = Math.max(1, Math.round(H * k))
  const cF = document.createElement('canvas')
  cF.width = FW; cF.height = FH
  const xF = cF.getContext('2d')
  xF.imageSmoothingEnabled = true
  xF.imageSmoothingQuality = 'high'
  xF.drawImage(cH, 0, 0, FW, FH)

  // El original, recortado por la silueta, encima de la franja.
  const cD = document.createElement('canvas')
  cD.width = FW; cD.height = FH
  const xD = cD.getContext('2d')
  xD.imageSmoothingEnabled = true
  xD.imageSmoothingQuality = 'high'
  xD.drawImage(original, p * k, p * k, w * k, h * k)
  xD.globalCompositeOperation = 'destination-in'
  xD.drawImage(cM, 0, 0, FW, FH)
  xF.drawImage(cD, 0, 0)

  // Lo que se VE en pantalla se codifica en el momento. canvas.toBlob deja el
  // PNG para cuando el navegador está "ocioso": en cada clic del sangrado la
  // franja tardaba 1–2 s en aparecer aunque ya estaba pintada.
  let cV = cF
  if (Math.max(FW, FH) > VISTA_MAX) {
    const kv = VISTA_MAX / Math.max(FW, FH)
    cV = document.createElement('canvas')
    cV.width = Math.max(1, Math.round(FW * kv)); cV.height = Math.max(1, Math.round(FH * kv))
    const xV = cV.getContext('2d')
    xV.imageSmoothingEnabled = true
    xV.imageSmoothingQuality = 'high'
    xV.drawImage(cF, 0, 0, cV.width, cV.height)
  }
  const vista = pngAhora(cV)
  const url = URL.createObjectURL(new Blob([vista], { type: 'image/png' }))

  // Lo que se IMPRIME va a resolución completa. Se guarda el PNG del canvas
  // (compacto; si la vista ya es a resolución completa, son los mismos bytes) y
  // recién al exportar o imprimir se rearma, una sola vez, con el color del
  // borde estirado por debajo de lo transparente: el PNG del canvas trae negro
  // ahí y en el PDF aparece un filo gris en el borde del sticker (pngEncode.js).
  let delCanvas
  if (cV === cF) {
    delCanvas = Promise.resolve(vista)
  } else {
    delCanvas = new Promise((resolve, reject) => {
      cF.toBlob((b) => {
        if (!b) { reject(new Error('no se pudo armar la franja de color')); return }
        b.arrayBuffer().then((ab) => resolve(new Uint8Array(ab)), reject)
      }, 'image/png')
    })
    delCanvas.catch(() => {})
  }
  let bytesPr = null
  const getBytes = () => {
    if (!bytesPr) {
      bytesPr = delCanvas.then(async (png) => {
        try {
          const bmp = await createImageBitmap(new Blob([png], { type: 'image/png' }))
          const c = document.createElement('canvas')
          c.width = bmp.width; c.height = bmp.height
          const x = c.getContext('2d', { willReadFrequently: true })
          x.drawImage(bmp, 0, 0)
          bmp.close?.()
          const im = x.getImageData(0, 0, c.width, c.height)
          fillColorUnderAlpha(im.data, c.width, c.height, 3)
          return await encodePngRgba(im.data, c.width, c.height)
        } catch (err) {
          // Si algo falla, el PNG de siempre (mejor un filo gris que nada).
          console.warn('Sangrado de color: PNG de impresión por el camino viejo', err)
          return png
        }
      })
      bytesPr.catch(() => {})
    }
    return bytesPr
  }
  return { url, getBytes, width: FW, height: FH, padFrac: p / w, imgW: w, imgH: h }
}

/**
 * Imagen del sticker con su franja de color (PNG con transparencia), cacheada.
 * @param {{id:string, dataUrl:string}} image
 * @param {{tolerance:number, detectHoles:boolean, haloMm:number, eraseMm?:number}} params - de colorBleedFor
 * @param {number} cellW - ancho de la celda (mm)
 * @param {number} cellH - alto de la celda (mm)
 * @returns {Promise<{url:string, getBytes:() => Promise<Uint8Array>, width:number,
 *   height:number, padFrac:number, imgW:number, imgH:number}>} url = lo que se ve
 *   en pantalla; getBytes() = el PNG a resolución completa, para imprimir.
 */
export function getColorBleedImage(image, params, cellW, cellH) {
  const key = [image.id, (image.dataUrl || '').length, params.tolerance, params.detectHoles ? 'H' : 'B',
    Math.round(params.haloMm * 100), Math.round((params.eraseMm || 0) * 100),
    Math.round(cellW * 10), Math.round(cellH * 10)].join('|')
  let pr = cache.get(key)
  if (!pr) {
    pr = construir(image, params, cellW, cellH)
    pr.catch(() => { if (cache.get(key) === pr) cache.delete(key) })
    cache.set(key, pr)
    if (cache.size > MAX_CACHE) {
      const vieja = cache.keys().next().value
      const pv = cache.get(vieja)
      cache.delete(vieja)
      if (pv) pv.then((r) => { try { URL.revokeObjectURL(r.url) } catch (_) { /* noop */ } }).catch(() => {})
    }
  } else {
    // Recién usada → al final de la fila (no se descarta mientras se usa).
    cache.delete(key); cache.set(key, pr)
  }
  return pr
}
