// Quita-fondo para diseños sobre fondo SÓLIDO (blanco u otro color plano).
// No usa IA: hace un flood-fill por color desde el borde de la imagen hacia
// adentro (tipo "varita mágica"). Solo borra el fondo contiguo al borde, así
// que el diseño se conserva. Además detecta HUECOS internos: regiones del color
// del fondo encerradas por el diseño (el orificio de una etiqueta, el centro de
// una "A") y, si superan un tamaño mínimo, las vuelve transparentes para que el
// contorno las pueda cortar. Devuelve un PNG con alpha a RESOLUCIÓN COMPLETA
// (el PDF embebe este blob al tamaño real, por eso no se escala).
//
// Portado tal cual desde printlayout-contour-lab (modo Stickers).

// Debajo de esto un píxel cuenta como "nada" (transparente). Mismo corte que el
// flood-fill usa para "ya transparente".
const ALPHA_VACIO = 16
// Un píxel del borde con menos alpha que esto NO vota el color de fondo: un PNG
// transparente guarda RGB 0,0,0 en lo vacío y eso se leía como "fondo negro".
const ALPHA_VOTA = 128

/**
 * Color modal (más frecuente) del anillo de borde, vía histograma grueso
 * (16 niveles por canal). Modal > promedio: robusto a un píxel raro del borde.
 * Solo votan los píxeles (casi) opacos: lo transparente no tiene color.
 */
export function detectBorderColor(data, w, h) {
  const bins = new Map()
  const add = (i) => {
    if (data[i + 3] < ALPHA_VOTA) return
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4)
    const e = bins.get(key)
    if (e) { e.c++; e.r += data[i]; e.g += data[i + 1]; e.b += data[i + 2] }
    else bins.set(key, { c: 1, r: data[i], g: data[i + 1], b: data[i + 2] })
  }
  for (let x = 0; x < w; x++) { add(x * 4); add(((h - 1) * w + x) * 4) }
  for (let y = 0; y < h; y++) { add((y * w) * 4); add((y * w + (w - 1)) * 4) }
  let best = null
  for (const e of bins.values()) if (!best || e.c > best.c) best = e
  return best
    ? { r: Math.round(best.r / best.c), g: Math.round(best.g / best.c), b: Math.round(best.b / best.c) }
    : { r: 255, g: 255, b: 255 }
}

/**
 * ¿La imagen ya trae su fondo transparente? (PNG de Canva/Corel exportado sin
 * fondo). Se mira el anillo de borde: una imagen opaca (JPG, PNG con fondo) no
 * tiene NINGÚN píxel vacío ahí. Con un mínimo para no reaccionar a una mota.
 */
export function hasRealTransparency(data, w, h) {
  let vacios = 0, total = 0
  const mira = (px) => { total++; if (data[px * 4 + 3] < ALPHA_VACIO) vacios++ }
  for (let x = 0; x < w; x++) { mira(x); mira((h - 1) * w + x) }
  for (let y = 0; y < h; y++) { mira(y * w); mira(y * w + (w - 1)) }
  return vacios >= Math.max(4, Math.ceil(total * 0.005))
}

/**
 * Núcleo PURO (sin canvas, testeable en Node): vuelve transparente el fondo
 * sólido de un buffer RGBA, in place. Devuelve el color de fondo usado (null si
 * la imagen ya venía transparente y se usó su alpha como silueta).
 *
 * Si la imagen YA trae transparencia (y no se forzó un bgColor), la silueta es
 * su alpha: no se saca nada por color. Antes el vacío (RGB 0,0,0) se tomaba como
 * "fondo negro" y el flood-fill se comía el contorno negro del dibujo.
 */
export function applySolidBgRemoval(data, w, h, {
  tolerance = 32,
  defringe = true,
  bgColor = null,
  detectHoles = true,
  minHoleFraction = 0.0005,
  minHoleSize = 64,
} = {}) {
  // Modo alpha: solo es "fondo" lo que ya es transparente (el resto del proceso
  // queda igual: el flood y los huecos solo tocan píxeles vacíos, sin defringe).
  const porAlpha = !bgColor && hasRealTransparency(data, w, h)
  const bg = porAlpha ? null : (bgColor || detectBorderColor(data, w, h))
  const tol2 = tolerance * tolerance

  const isBg = (px) => {
    const i = px * 4
    if (data[i + 3] < ALPHA_VACIO) return true // ya transparente
    if (porAlpha) return false
    const dr = data[i] - bg.r, dg = data[i + 1] - bg.g, db = data[i + 2] - bg.b
    return dr * dr + dg * dg + db * db <= tol2
  }

  const visited = new Uint8Array(w * h)
  const stack = new Int32Array(w * h)

  // (1) Fondo exterior: flood-fill conectado desde el borde (sin recursión).
  let sp = 0
  const pushIf = (px) => { if (!visited[px] && isBg(px)) { visited[px] = 1; stack[sp++] = px } }
  for (let x = 0; x < w; x++) { pushIf(x); pushIf((h - 1) * w + x) }
  for (let y = 0; y < h; y++) { pushIf(y * w); pushIf(y * w + (w - 1)) }
  while (sp > 0) {
    const px = stack[--sp]
    data[px * 4 + 3] = 0
    const x = px % w, y = (px / w) | 0
    if (x > 0) pushIf(px - 1)
    if (x < w - 1) pushIf(px + 1)
    if (y > 0) pushIf(px - w)
    if (y < h - 1) pushIf(px + w)
  }

  // (2) Huecos internos: regiones del color del fondo ENCERRADAS por encima de
  // un tamaño mínimo. Reusa `stack` como cola BFS.
  if (detectHoles) {
    const minHole = Math.max(minHoleSize, Math.round(w * h * minHoleFraction))
    for (let start = 0; start < w * h; start++) {
      if (visited[start] || !isBg(start)) continue
      let n = 0
      visited[start] = 1
      stack[n++] = start
      for (let head = 0; head < n; head++) {
        const px = stack[head]
        const x = px % w, y = (px / w) | 0
        if (x > 0 && !visited[px - 1] && isBg(px - 1)) { visited[px - 1] = 1; stack[n++] = px - 1 }
        if (x < w - 1 && !visited[px + 1] && isBg(px + 1)) { visited[px + 1] = 1; stack[n++] = px + 1 }
        if (y > 0 && !visited[px - w] && isBg(px - w)) { visited[px - w] = 1; stack[n++] = px - w }
        if (y < h - 1 && !visited[px + w] && isBg(px + w)) { visited[px + w] = 1; stack[n++] = px + w }
      }
      if (n >= minHole) for (let k = 0; k < n; k++) data[stack[k] * 4 + 3] = 0
    }
  }

  // (3) Defringe: matar el halo de color del fondo en los bordes (antialias).
  if (defringe && !porAlpha) {
    const alpha0 = new Uint8ClampedArray(w * h)
    for (let p = 0; p < w * h; p++) alpha0[p] = data[p * 4 + 3]
    const tol2b = (tolerance * 1.5) * (tolerance * 1.5)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x
        if (alpha0[p] === 0) continue
        const i = p * 4
        const dr = data[i] - bg.r, dg = data[i + 1] - bg.g, db = data[i + 2] - bg.b
        if (dr * dr + dg * dg + db * db > tol2b) continue
        const adj =
          (x > 0 && alpha0[p - 1] === 0) || (x < w - 1 && alpha0[p + 1] === 0) ||
          (y > 0 && alpha0[p - w] === 0) || (y < h - 1 && alpha0[p + w] === 0)
        if (adj) data[i + 3] = 0
      }
    }
  }

  return bg
}

// Resolución de trabajo del quita-fondo. Subida de 600 → 1400: con LÍNEAS DE
// CORTE FINAS (ej. el aro violeta de un sticker) a 600px la línea se adelgazaba
// tanto que el relleno se "colaba" por ella y el borde detectado se iba al dibujo
// interno. A 1400 la línea fina se conserva y el borde queda donde lo dibujaste.
// El flood-fill es más lento pero se cachea por imagen (no se re-traza al mover
// sliders). Fuentes de menor resolución no se agrandan (no inventa detalle).
export const SOLID_WORKING_DIM = 1400

// Una imagen que se imprime GRANDE suele ser una lámina entera con muchas
// etiquetas. A 1400 px, en una A4 quedan menos de 5 px por mm: una línea fina
// ocupa menos de un píxel (se corta y el relleno se cuela hasta las letras) y
// dos etiquetas a medio milímetro se pegan. Con 3000 quedan 10 px por mm, lo
// mismo que ya tiene un sticker suelto.
const LAMINA_DIM = 3000
const LAMINA_MM = 150

/**
 * PURO. A qué resolución buscar el contorno de una imagen, según cuánto mide
 * impresa "entera" en su casillero. La usan el corte, el retoque del borde y la
 * vista previa: los tres tienen que ver la misma silueta.
 */
export function contourWorkingDim(cell, image) {
  const iw = Number(image?.width), ih = Number(image?.height)
  if (!cell || !(cell.w > 0) || !(cell.h > 0) || !(iw > 0) || !(ih > 0)) return SOLID_WORKING_DIM
  const largoMm = Math.max(iw, ih) * Math.min(cell.w / iw, cell.h / ih)
  return largoMm > LAMINA_MM ? LAMINA_DIM : SOLID_WORKING_DIM
}

/**
 * @param {File|Blob} fileOrBlob
 * @returns {Promise<Blob>} PNG con alpha, a la resolución de trabajo (≤ SOLID_WORKING_DIM)
 */
export async function solidBgRemoval(fileOrBlob, opts = {}) {
  const bitmap = await createImageBitmap(fileOrBlob)
  // opts.maxDim: resolución de trabajo más alta para imágenes que son una HOJA
  // entera (muchos stickers juntos), donde 1400 px dejaría cada sticker muy chico.
  const tope = opts.maxDim > 0 ? opts.maxDim : SOLID_WORKING_DIM
  const scale = Math.min(1, tope / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(1, Math.round(bitmap.width * scale))
  const h = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.drawImage(bitmap, 0, 0, w, h)

  const img = ctx.getImageData(0, 0, w, h)
  applySolidBgRemoval(img.data, w, h, opts)
  ctx.putImageData(img, 0, 0)

  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('No se pudo serializar la imagen sin fondo sólido.')
  return blob
}
