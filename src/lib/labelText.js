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
//     sheets: [ { text, sizePt }, ... ]   // una por hoja, en orden
//   }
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
      ? base.sheets.map((s) => ({ text: String(s?.text ?? ''), sizePt: clampSizePt(s?.sizePt, sizePt) }))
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

/** Texto y tamaño de una hoja (las que todavía no se escribieron salen vacías). */
export function sheetOf(lt, pageIdx) {
  const s = lt?.sheets?.[pageIdx]
  return { text: String(s?.text ?? ''), sizePt: clampSizePt(s?.sizePt, clampSizePt(lt?.sizePt, 14)) }
}

/** Cambia el texto y/o el tamaño de UNA hoja. Devuelve un labelText nuevo. */
export function withSheet(lt, pageIdx, patch) {
  const sheets = Array.isArray(lt?.sheets) ? lt.sheets.slice() : []
  while (sheets.length <= pageIdx) sheets.push({ text: '', sizePt: clampSizePt(lt?.sizePt, 14) })
  const prev = sheetOf({ ...lt, sheets }, pageIdx)
  sheets[pageIdx] = {
    text: patch.text !== undefined ? String(patch.text) : prev.text,
    sizePt: patch.sizePt !== undefined ? clampSizePt(patch.sizePt, prev.sizePt) : prev.sizePt,
  }
  return { ...lt, sheets }
}

/** Saca una hoja de la lista (las siguientes suben un lugar). */
export function withoutSheet(lt, pageIdx) {
  const sheets = Array.isArray(lt?.sheets) ? lt.sheets.slice() : []
  if (pageIdx < sheets.length) sheets.splice(pageIdx, 1)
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
 *
 * @param {(line:string, sizePt:number) => number} measurePt - ancho en puntos
 * @returns {{ lines:string[], fontSizePt:number, shrunk:boolean }}
 */
export function layoutLabel({ text, sizePt, boxWmm, boxHmm, measurePt, lineHeight = LINE_HEIGHT }) {
  const pedido = clampSizePt(sizePt, 14)
  const limpio = String(text ?? '').replace(/\r/g, '')
  if (!limpio.trim()) return { lines: [], fontSizePt: pedido, shrunk: false }
  const fit = (lines) => fitTextIntoBox({
    lines, boxWmm, boxHmm, minPt: MIN_PT, maxPt: pedido, lineHeightFactor: lineHeight, measurePt,
  }).fontSizePt

  let mejor
  if (limpio.includes('\n')) {
    const lines = limpio.split('\n').map((s) => s.trim())
    // Renglones vacíos al principio/final no cuentan.
    while (lines.length && !lines[0]) lines.shift()
    while (lines.length && !lines[lines.length - 1]) lines.pop()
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
  return { ...mejor, shrunk: mejor.fontSizePt < pedido - 0.05 }
}

/**
 * Dónde va cada renglón. Coordenadas en mm, en el MISMO sistema que `box`
 * (desde la esquina del casillero): x según la alineación, y = línea de base.
 * El bloque queda centrado en alto dentro del recuadro.
 *
 * @param {number} ascent / descent - de la tipografía, como fracción del tamaño
 * @returns {Array<{ text:string, x:number, y:number, anchor:'start'|'middle'|'end' }>}
 */
export function placeLines({ lines, fontSizePt, box, align = 'center', ascent = 0.8, descent = 0.2, lineHeight = LINE_HEIGHT }) {
  if (!lines?.length) return []
  const size = ptToMm(fontSizePt)
  const paso = size * lineHeight
  const alto = (lines.length - 1) * paso + (ascent + descent) * size
  const arriba = box.y + (box.h - alto) / 2
  const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle'
  const x = align === 'left' ? box.x : align === 'right' ? box.x + box.w : box.x + box.w / 2
  return lines.map((text, i) => ({ text, x, y: arriba + ascent * size + i * paso, anchor }))
}

/** Color '#rrggbb' → [r, g, b] de 0 a 1 (para el PDF). */
export function hexToRgb01(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''))
  if (!m) return [0, 0, 0]
  return [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255]
}
