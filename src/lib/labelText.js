// Texto en la etiqueta: un mismo diseño repetido en la hoja + un texto que
// cambia por HOJA (clientes que venden distintos productos con la misma
// etiqueta: "Frutilla" en la hoja 1, "Durazno" en la 2, ...).
//
// Todo vive en template.labelText, así viaja con la pestaña, con el trabajo
// guardado y con la plantilla:
//   {
//     on: true,
//     box:   { x, y, w, h },   // mm, desde la esquina de arriba-izquierda de CADA casillero
//     font:  { src: 'windows' | 'lib', id, name },
//     color: '#000000',
//     align: 'left' | 'center' | 'right',
//     rot:   0 | 90 | 180 | 270,   // giro del texto (grados, sentido horario)
//     sizePt: 14,              // tamaño con el que arranca una hoja nueva
//     sheets: [ { text, sizePt, lineSizes? }, ... ]   // una por hoja, en orden
//   }
//
// `lineSizes` (opcional) = tamaño PROPIO de cada renglón cuando el texto está
// partido con Enter: [16, null, 9] → renglón 1 a 16 pt, el 2 al tamaño de la
// hoja, el 3 a 9 pt. Sirve para un título grande con un detalle más chico abajo.
//
// Este archivo es PURO (sin DOM): las cuentas de renglones, tamaño y posición
// se comparten entre la vista en pantalla y el PDF, así sale lo que se ve.

import { fitTextIntoBox, MM_TO_PT } from '../rotulos/vendor/fitText.js'

export const LINE_HEIGHT = 1.15
export const MIN_PT = 3
export const MAX_PT = 300
const MAX_AUTO_LINES = 3

export function ptToMm(pt) {
  return pt / MM_TO_PT
}

/** ¿La hoja lleva texto en las etiquetas? */
export function hasLabelText(template) {
  const lt = template?.labelText
  return !!lt && lt.on === true && !!lt.box && lt.box.w > 0 && lt.box.h > 0
}

/** Recuadro con el que arranca: ancho casi completo, en el tercio de abajo. */
export function defaultBox(cell) {
  const w = Math.max(4, (cell?.w || 40) * 0.8)
  const h = Math.max(3, (cell?.h || 30) * 0.22)
  return {
    x: round2(((cell?.w || 40) - w) / 2),
    y: round2((cell?.h || 30) * 0.62),
    w: round2(w),
    h: round2(h),
  }
}

function round2(v) {
  return Math.round(v * 100) / 100
}

export function clampSizePt(v, fallback = 14) {
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.round(Math.max(MIN_PT, Math.min(MAX_PT, n)) * 2) / 2
}

/**
 * Tamaño que queda al tocar − (dir -1) o + (dir +1): de a medio punto hasta 20,
 * de a uno más arriba.
 *
 * Si la letra está saliendo MÁS CHICA que lo pedido (no entra y se achicó sola),
 * se parte del tamaño REAL y no del pedido: si no, con 40 pedidos y 18 reales
 * habría que tocar − veinte veces antes de ver algún cambio.
 */
export function stepSizePt(requested, real, dir) {
  const pedido = clampSizePt(requested, 14)
  const base = real > 0 && real < pedido - 0.05 ? real : pedido
  if (dir > 0) {
    const paso = base >= 20 ? 1 : 0.5
    return clampSizePt(Math.floor(base / paso + 1e-9) * paso + paso, pedido)
  }
  const paso = base > 20 ? 1 : 0.5
  return clampSizePt(Math.ceil(base / paso - 1e-9) * paso - paso, pedido)
}

/** Completa lo que falte (hojas viejas, plantilla recién prendida). No toca el original. */
export function normLabelText(lt, cell) {
  const base = lt && typeof lt === 'object' ? lt : {}
  const sizePt = clampSizePt(base.sizePt, 14)
  const box = base.box && base.box.w > 0 && base.box.h > 0 ? base.box : defaultBox(cell)
  return {
    on: base.on === true,
    box: { x: Number(box.x) || 0, y: Number(box.y) || 0, w: Number(box.w), h: Number(box.h) },
    font: base.font && base.font.id ? { src: base.font.src === 'lib' ? 'lib' : 'windows', id: String(base.font.id), name: base.font.name || '' } : null,
    color: /^#[0-9a-f]{6}$/i.test(base.color || '') ? base.color : '#000000',
    align: base.align === 'left' || base.align === 'right' ? base.align : 'center',
    rot: normRot(base.rot),
    sizePt,
    sheets: Array.isArray(base.sheets)
      ? base.sheets.map((s) => conRenglones({ text: String(s?.text ?? ''), sizePt: clampSizePt(s?.sizePt, sizePt) }, s?.lineSizes))
      : [],
  }
}

/** Giro del texto: 0, 90, 180 o 270 grados (sentido horario). */
export function normRot(v) {
  const n = ((Math.round((Number(v) || 0) / 90) * 90) % 360 + 360) % 360
  return n
}

/**
 * Recuadro "acostado": cuando el texto va girado 90° o 270°, se acomoda como si
 * el recuadro tuviera el ancho y el alto cambiados (con el mismo centro) y
 * después se gira todo junto alrededor de ese centro.
 */
export function layoutBox(box, rot = 0) {
  const r = normRot(rot)
  if (r === 0 || r === 180) return { x: box.x, y: box.y, w: box.w, h: box.h }
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  return { x: cx - box.h / 2, y: cy - box.w / 2, w: box.h, h: box.w }
}

/** Gira un punto `deg` grados en sentido horario (con la Y hacia abajo, como en pantalla). */
export function rotatePoint(x, y, cx, cy, deg) {
  const a = (normRot(deg) * Math.PI) / 180
  const c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a)) // múltiplos de 90°: exacto
  const dx = x - cx, dy = y - cy
  return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c }
}

// Tamaños propios por renglón, limpios: números válidos o null ("el de la hoja"),
// sin nulls de relleno al final. Devuelve undefined si no queda ninguno.
export function normLineSizes(arr) {
  if (!Array.isArray(arr)) return undefined
  const out = arr.slice(0, 30).map((v) => {
    const n = Number(v)
    return v == null || !Number.isFinite(n) || n <= 0 ? null : clampSizePt(n)
  })
  while (out.length && out[out.length - 1] == null) out.pop()
  return out.length ? out : undefined
}

// La hoja con su `lineSizes` solo si tiene alguno (así las hojas comunes quedan
// guardadas igual que siempre).
function conRenglones(sheet, lineSizes) {
  const ls = normLineSizes(lineSizes)
  return ls ? { ...sheet, lineSizes: ls } : sheet
}

/** Texto y tamaño de una hoja (las que todavía no se escribieron salen vacías). */
export function sheetOf(lt, pageIdx) {
  const s = lt?.sheets?.[pageIdx]
  return conRenglones(
    { text: String(s?.text ?? ''), sizePt: clampSizePt(s?.sizePt, clampSizePt(lt?.sizePt, 14)) },
    s?.lineSizes,
  )
}

/**
 * Los renglones que el usuario separó con Enter (sin los vacíos del principio y
 * del final). Sin Enter devuelve [] — ahí los renglones los arma la app sola y
 * no tiene sentido darle un tamaño a cada uno.
 */
export function explicitLines(text) {
  const limpio = String(text ?? '').replace(/\r/g, '')
  if (!limpio.trim() || !limpio.includes('\n')) return []
  const lines = limpio.split('\n').map((s) => s.trim())
  while (lines.length && !lines[0]) lines.shift()
  while (lines.length && !lines[lines.length - 1]) lines.pop()
  return lines
}

/** Tamaño pedido para el renglón `lineIdx` de una hoja (el propio, o el de la hoja). */
export function lineSizeOf(sheet, lineIdx) {
  const v = sheet?.lineSizes?.[lineIdx]
  return v != null && v > 0 ? v : sheet.sizePt
}

/** Le pone un tamaño propio a UN renglón de UNA hoja. Devuelve un labelText nuevo. */
export function withLineSize(lt, pageIdx, lineIdx, sizePt) {
  const prev = sheetOf(lt, pageIdx)
  const arr = (prev.lineSizes || []).slice()
  while (arr.length <= lineIdx) arr.push(null)
  arr[lineIdx] = clampSizePt(sizePt, lineSizeOf(prev, lineIdx))
  return withSheet(lt, pageIdx, { lineSizes: arr })
}

/** Cambia el texto y/o el tamaño de UNA hoja. Devuelve un labelText nuevo. */
export function withSheet(lt, pageIdx, patch) {
  const sheets = Array.isArray(lt?.sheets) ? lt.sheets.slice() : []
  while (sheets.length <= pageIdx) sheets.push({ text: '', sizePt: clampSizePt(lt?.sizePt, 14) })
  const prev = sheetOf({ ...lt, sheets }, pageIdx)
  sheets[pageIdx] = conRenglones({
    text: patch.text !== undefined ? String(patch.text) : prev.text,
    sizePt: patch.sizePt !== undefined ? clampSizePt(patch.sizePt, prev.sizePt) : prev.sizePt,
  }, patch.lineSizes !== undefined ? patch.lineSizes : prev.lineSizes)
  return { ...lt, sheets }
}

/** Saca una hoja de la lista (las siguientes suben un lugar). */
export function withoutSheet(lt, pageIdx) {
  const sheets = Array.isArray(lt?.sheets) ? lt.sheets.slice() : []
  if (pageIdx < sheets.length) sheets.splice(pageIdx, 1)
  return { ...lt, sheets }
}

/**
 * Vuelve a poner en `atIdx` una hoja que se había sacado con withoutSheet (las
 * siguientes bajan un lugar). Es lo que hace Ctrl+Z después de "Quitar hoja":
 * antes la hoja volvía pero su texto no, y todos los textos quedaban corridos
 * una hoja (auditoría M3.5). `sheet` null = esa hoja no estaba en la lista (no
 * se había sacado nada): no se toca.
 */
export function withSheetAt(lt, atIdx, sheet) {
  const sheets = Array.isArray(lt?.sheets) ? lt.sheets.slice() : []
  if (!sheet) return { ...lt, sheets }
  while (sheets.length < atIdx) sheets.push({ text: '', sizePt: clampSizePt(lt?.sizePt, 14) })
  sheets.splice(atIdx, 0, { ...sheet })
  return { ...lt, sheets }
}

/** Mete una hoja nueva en `atIdx` (vacía, con el tamaño de la hoja `fromIdx`). */
export function withNewSheet(lt, atIdx, fromIdx = atIdx - 1) {
  const sheets = Array.isArray(lt?.sheets) ? lt.sheets.slice() : []
  while (sheets.length < atIdx) sheets.push({ text: '', sizePt: clampSizePt(lt?.sizePt, 14) })
  const ref = sheetOf({ ...lt, sheets }, Math.max(0, fromIdx))
  sheets.splice(atIdx, 0, { text: '', sizePt: ref.sizePt })
  return { ...lt, sheets }
}

/** Mantiene el recuadro adentro del casillero (y con un tamaño mínimo). */
export function clampBox(box, cell, min = 2) {
  const w = Math.max(min, Math.min(cell.w, box.w))
  const h = Math.max(min, Math.min(cell.h, box.h))
  return {
    x: round2(Math.max(0, Math.min(cell.w - w, box.x))),
    y: round2(Math.max(0, Math.min(cell.h - h, box.y))),
    w: round2(w),
    h: round2(h),
  }
}

// Reparte las palabras en `k` renglones seguidos de modo que el más ancho sea
// lo más angosto posible (programación dinámica; k chico).
export function balancedLines(words, k, measure) {
  const n = words.length
  if (k <= 1 || n <= 1) return [words.join(' ')]
  const kk = Math.min(k, n)
  const w = (i, j) => measure(words.slice(i, j).join(' ')) // [i, j)
  // best[c][j] = menor "renglón más ancho" usando c renglones para las primeras j palabras
  const best = Array.from({ length: kk + 1 }, () => new Array(n + 1).fill(Infinity))
  const cut = Array.from({ length: kk + 1 }, () => new Array(n + 1).fill(0))
  best[0][0] = 0
  for (let c = 1; c <= kk; c++) {
    for (let j = c; j <= n; j++) {
      for (let i = c - 1; i < j; i++) {
        const cand = Math.max(best[c - 1][i], w(i, j))
        if (cand < best[c][j]) { best[c][j] = cand; cut[c][j] = i }
      }
    }
  }
  const lines = []
  let j = n
  for (let c = kk; c >= 1; c--) {
    const i = cut[c][j]
    lines.unshift(words.slice(i, j).join(' '))
    j = i
  }
  return lines
}

/**
 * Renglones + tamaño de letra de un texto dentro del recuadro.
 *
 *  · `sizePt` es el tamaño PEDIDO; nunca se agranda más que eso.
 *  · Si el texto trae Enter, se respetan esos renglones tal cual.
 *  · Si no, se prueba en 1, 2 y 3 renglones y se queda con el que deja la
 *    letra más grande (a igual tamaño, el de menos renglones).
 *  · Si igual no entra, la letra se achica lo justo para entrar.
 *  · Con Enter Y algún tamaño propio por renglón (`lineSizes`), cada renglón va
 *    a SU tamaño: el que no entra de ancho se achica él solo (los demás no), y
 *    si el bloque no entra de alto se achican todos en la misma proporción.
 *
 * `sizes` trae el tamaño final de cada renglón (todos iguales salvo en el caso
 * de arriba) y `shrunkLines` cuáles quedaron más chicos que lo pedido.
 *
 * @param {(line:string, sizePt:number) => number} measurePt - ancho en puntos
 * @returns {{ lines:string[], fontSizePt:number, sizes:number[], shrunk:boolean, shrunkLines:boolean[] }}
 */
export function layoutLabel({ text, sizePt, lineSizes, boxWmm, boxHmm, measurePt, lineHeight = LINE_HEIGHT }) {
  const pedido = clampSizePt(sizePt, 14)
  const limpio = String(text ?? '').replace(/\r/g, '')
  if (!limpio.trim()) return { lines: [], fontSizePt: pedido, sizes: [], shrunk: false, shrunkLines: [] }
  const fit = (lines) => fitTextIntoBox({
    lines, boxWmm, boxHmm, minPt: MIN_PT, maxPt: pedido, lineHeightFactor: lineHeight, measurePt,
  }).fontSizePt

  let mejor
  if (limpio.includes('\n')) {
    // Renglones vacíos al principio/final no cuentan.
    const lines = explicitLines(limpio)
    const propios = normLineSizes(lineSizes)
    if (propios && lines.length > 1 && lines.some((_, i) => propios[i] != null)) {
      return layoutPerLine({ lines, pedido, propios, boxWmm, boxHmm, measurePt, lineHeight })
    }
    mejor = { lines, fontSizePt: fit(lines) }
  } else {
    const words = limpio.trim().split(/\s+/)
    const m10 = (s) => measurePt(s, 10)
    for (let k = 1; k <= Math.min(MAX_AUTO_LINES, words.length); k++) {
      const lines = balancedLines(words, k, m10)
      const fontSizePt = fit(lines)
      if (!mejor || fontSizePt > mejor.fontSizePt + 0.01) mejor = { lines, fontSizePt }
      if (mejor.fontSizePt >= pedido - 0.01) break // ya entra al tamaño pedido
    }
  }
  const shrunk = mejor.fontSizePt < pedido - 0.05
  return {
    ...mejor,
    sizes: mejor.lines.map(() => mejor.fontSizePt),
    requested: mejor.lines.map(() => pedido),
    shrunk,
    shrunkLines: mejor.lines.map(() => shrunk),
  }
}

// Cada renglón a su tamaño (ver layoutLabel). El ancho de un texto crece parejo
// con el tamaño de letra, así que el tamaño que entra justo sale de una regla de
// tres; se redondea para abajo para no pasarse por un pelo.
function layoutPerLine({ lines, pedido, propios, boxWmm, boxHmm, measurePt, lineHeight }) {
  const boxWpt = boxWmm * MM_TO_PT
  const boxHpt = boxHmm * MM_TO_PT
  const pedidos = lines.map((_, i) => (propios[i] != null ? propios[i] : pedido))
  let sizes = lines.map((ln, i) => {
    if (!ln) return pedidos[i]
    const w = measurePt(ln, pedidos[i])
    return w > boxWpt + 1e-6 ? (pedidos[i] * boxWpt) / w : pedidos[i]
  })
  const alto = sizes.reduce((a, s) => a + s, 0) * lineHeight
  if (alto > boxHpt + 1e-6) {
    const k = boxHpt / alto
    sizes = sizes.map((s) => s * k)
  }
  sizes = sizes.map((s) => Math.max(MIN_PT, Math.floor(s * 100) / 100))
  const shrunkLines = sizes.map((s, i) => s < pedidos[i] - 0.05)
  return {
    lines,
    fontSizePt: Math.max(...sizes),
    sizes,
    requested: pedidos,
    shrunk: shrunkLines.some(Boolean),
    shrunkLines,
  }
}

/**
 * Dónde va cada renglón. Coordenadas en mm, en el MISMO sistema que `box`
 * (desde la esquina del casillero): x según la alineación, y = línea de base.
 * El bloque queda centrado en alto dentro del recuadro.
 *
 * `sizes` (opcional) = tamaño de cada renglón; sin eso van todos a `fontSizePt`.
 * Cada renglón ocupa su propia altura (tamaño × interlineado) con la letra
 * centrada adentro, como en cualquier programa de texto: con todos iguales da
 * exactamente lo de siempre.
 *
 * @param {number} ascent / descent - de la tipografía, como fracción del tamaño
 * @returns {Array<{ text:string, x:number, y:number, anchor:'start'|'middle'|'end', sizePt:number }>}
 */
export function placeLines({ lines, fontSizePt, sizes, box, align = 'center', ascent = 0.8, descent = 0.2, lineHeight = LINE_HEIGHT }) {
  if (!lines?.length) return []
  const pts = lines.map((_, i) => (sizes?.[i] > 0 ? sizes[i] : fontSizePt))
  const mm = pts.map(ptToMm)
  const aire = (lineHeight - (ascent + descent)) / 2 // medio interlineado, arriba y abajo de cada renglón
  const base = [ascent * mm[0]]
  for (let i = 1; i < lines.length; i++) {
    base.push(base[i - 1] + (aire + descent) * mm[i - 1] + (aire + ascent) * mm[i])
  }
  const alto = base[lines.length - 1] + descent * mm[lines.length - 1]
  const arriba = box.y + (box.h - alto) / 2
  const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle'
  const x = align === 'left' ? box.x : align === 'right' ? box.x + box.w : box.x + box.w / 2
  return lines.map((text, i) => ({ text, x, y: arriba + base[i], anchor, sizePt: pts[i] }))
}

/** Color '#rrggbb' → [r, g, b] de 0 a 1 (para el PDF). */
export function hexToRgb01(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''))
  if (!m) return [0, 0, 0]
  return [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255]
}
