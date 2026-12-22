// Orquestador del modo Stickers: convierte una imagen en (a) un PNG sin fondo
// para imprimir y (b) las polilíneas de su contorno de corte.
//
// Flujo: quita-fondo por color (flood-fill + huecos) -> trazado con ImageTracer
// -> polígonos clasificados (contorno externo + huecos). El contorno se devuelve
// en FRACCIONES (0..1) de la caja de la imagen, para que el caller lo mapee al
// rectángulo donde realmente se dibuja la imagen en la celda (encuadre 'contain'
// idéntico al de exportPdf), y así el corte calce con lo impreso.

import { solidBgRemoval, contourWorkingDim } from './contour/solidBgRemoval.js'
import { traceContour } from './contour/trace.js'
import { mergeContours, intersectPolys, CLIPPER_SCALE } from './contour/offset.js'
import { cellShapePoly } from './grid.js'
import { fixedShapeCortes, isFixedShape } from './contour/fixedShape.js'
import { cellNeedsRotation } from './templates.js'
import { huella } from './pdfRegion.js'

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(fr.result)
    fr.onerror = reject
    fr.readAsDataURL(blob)
  })
}

/**
 * Procesa una imagen y devuelve el PNG sin fondo + sus contornos en fracciones.
 *
 * @param {File|Blob} fileOrBlob
 * @param {object} opts
 * @param {number} opts.tolerance - tolerancia del quita-fondo por color (0..128)
 * @returns {Promise<{ maskedDataUrl:string, maskedW:number, maskedH:number,
 *   contours: Array<{ isOuter:boolean, area:number, points:Array<[number,number]> }> }>}
 */
export async function computeStickerContour(fileOrBlob, {
  tolerance = 32,
  engine = 'potrace',
  threshold = 128,
  turdsize = 2,
  alphamax = 1.0,
  opttolerance = 0.2,
  detectHoles = true,
  maxDim,
} = {}) {
  // detectHoles on (default): saca también el fondo ENCERRADO por el diseño (el
  // aro como banda, los contadores de las letras como huecos) para que la sangría
  // pueda crecer y cerrarlos. `includeHoles` (Keep Holes) ya NO cambia la máscara:
  // solo decide, al final del mapeo, si esos huecos se cortan o no.
  //
  // detectHoles OFF = modo "borde externo": NO se toca el interior. La forma queda
  // LLENA y sólida, así el trazado sigue el borde de afuera (el óvalo/línea que
  // dibujó el usuario) sin engancharse del dibujo interno. Clave para líneas finas.
  const maskedBlob = await solidBgRemoval(fileOrBlob, {
    tolerance, detectHoles, defringe: true, maxDim,
  })
  const result = await traceContour(maskedBlob, {
    engine, threshold, turdsize, alphamax, opttolerance, maxDim,
    pathomit: Math.max(2, turdsize), // ImageTracer: descarta paths chicos
  })
  const W = result.width
  const H = result.height
  const maskedDataUrl = await blobToDataUrl(maskedBlob)
  const toFrac = (poly) => poly.map(p => [p.X / (W * CLIPPER_SCALE), p.Y / (H * CLIPPER_SCALE)])

  // TODAS las formas (exteriores + huecos), sin unir ni descartar: la unión se
  // hace en el mapeo, DESPUÉS de aplicar la sangría (así se fusiona lo que se toca
  // al crecer). Solo se filtran motas muy chicas.
  const maxArea = result.classified.reduce((m, c) => Math.max(m, c.area), 0) || 1
  const contours = result.classified
    .filter(c => c.area >= maxArea * 0.0008)
    .map(c => ({ isOuter: c.isOuter, area: c.area, points: toFrac(c.poly) }))

  return { maskedDataUrl, maskedW: W, maskedH: H, contours }
}

/**
 * Mapea los contornos (en fracciones) al rectángulo donde se dibuja la imagen
 * dentro de la celda, con encuadre 'contain' (preserva aspecto, centrado) — el
 * mismo que usa exportPdf.fitContain. Devuelve polilíneas en mm (origen
 * arriba-izquierda de la hoja), listas para template.cortes. Si bleedMm != 0,
 * ofsetea (afuera>0 / adentro<0) tratando huecos al revés que el contorno.
 *
 * @param {Array<{points:Array<[number,number]>}>} contours - de computeStickerContour
 * @param {{x:number,y:number,w:number,h:number}} cell - celda en mm
 * @param {number} imgW - ancho px de la imagen (maskedW)
 * @param {number} imgH - alto px de la imagen (maskedH)
 * @param {object} opts
 * @param {number} opts.bleedMm - sangrado en mm (default 0 = silueta exacta)
 * @param {string} opts.joinType - 'round' | 'miter' | 'square' (para el sangrado)
 * @param {Array<[number,number]>} [opts.clipPoly] - forma del casillero (mm, mismo
 *        sistema de coordenadas que `cell`). Si viene, el contorno se RECORTA
 *        contra ella: la línea no se sale de la pieza. Con una foto sin fondo
 *        recortable (traza el rectángulo entero) el resultado es exactamente esa
 *        forma → plantilla circular = línea redonda, no cuadrada.
 * @returns {Array<Array<[number,number]>>} polilíneas mm cerradas
 */
export function contoursToCellCortes(contours, cell, imgW, imgH, { bleedMm = 0, includeHoles = false, smoothMm = 0, joinType = 'round', clipPoly = null } = {}) {
  if (!contours?.length || !imgW || !imgH) return []
  // Encuadre 'contain': escala que entra en la celda preservando aspecto.
  const s = Math.min(cell.w / imgW, cell.h / imgH)
  const drawW = imgW * s
  const drawH = imgH * s
  const ox = cell.x + (cell.w - drawW) / 2
  const oy = cell.y + (cell.h - drawH) / 2

  // Todas las formas a unidades Clipper (mm x1000) en su lugar dentro de la celda.
  const clip = contours.map(c => c.points.map(([fx, fy]) => ({
    X: Math.round((ox + fx * drawW) * CLIPPER_SCALE),
    Y: Math.round((oy + fy * drawH) * CLIPPER_SCALE),
  })))

  // Agranda por la sangría, une lo que se toca y SIMPLIFICA la línea final (RDP).
  // Con includeHoles OFF solo quedan los contornos de afuera (lo de adentro no se corta).
  const merged = mergeContours(clip, bleedMm, { joinType, includeHoles, simplifyMm: smoothMm })
  // Límite por la forma del casillero. Va DESPUÉS del suavizado para que el
  // círculo/redondeado salga exacto (si se recortara antes, el RDP/Chaikin lo
  // facetaría). Sin clipPoly el resultado es idéntico al de siempre.
  const limited = clipPoly && clipPoly.length >= 3
    ? intersectPolys(
      merged,
      [clipPoly.map(([x, y]) => ({
        X: Math.round(x * CLIPPER_SCALE),
        Y: Math.round(y * CLIPPER_SCALE),
      }))],
      { includeHoles },
    )
    : merged
  return limited.map(poly => closePoly(poly.map(p => [p.X / CLIPPER_SCALE, p.Y / CLIPPER_SCALE])))
}

/**
 * Contornos (fracciones 0..1) → polilíneas en PÍXELES de la imagen (imgW×imgH),
 * con offset/sangría (afuera>0, adentro<0) + huecos, reusando el MISMO motor que
 * el corte por contorno del plotter (mergeContours: offset Clipper + unión +
 * clasificación exterior/hueco). Lo usa el modo "Contorno" del recorte de imagen:
 * la misma geometría se dibuja como línea roja (preview) y se usa como clip al
 * hornear el PNG → lo que ves es lo que recorta.
 *
 * @returns {Array<Array<[number,number]>>} polilíneas cerradas en px
 */
export function contoursToPixelPolys(contours, imgW, imgH, { offsetPx = 0, includeHoles = false, joinType = 'round', smoothPx = 0 } = {}) {
  if (!contours?.length || !imgW || !imgH) return []
  const clip = contours.map(c => c.points.map(([fx, fy]) => ({
    X: Math.round(fx * imgW * CLIPPER_SCALE),
    Y: Math.round(fy * imgH * CLIPPER_SCALE),
  })))
  // deltaPx/simplifyMm de mergeContours están en las MISMAS unidades sin escalar
  // que los polígonos → acá son PÍXELES (no mm).
  const merged = mergeContours(clip, offsetPx, { joinType, includeHoles, simplifyMm: smoothPx })
  return merged.map(poly => closePoly(poly.map(p => [p.X / CLIPPER_SCALE, p.Y / CLIPPER_SCALE])))
}

/**
 * Contornos de una imagen girada 90° en sentido horario: (x, y) → (1 − y, x) en
 * fracciones, y el ancho/alto se intercambian. Misma convención que
 * rotateImageDataUrl90CW (la esquina de arriba a la izquierda pasa arriba a la derecha).
 */
export function rotateContours90CW(sc) {
  return {
    ...sc,
    maskedW: sc.maskedH,
    maskedH: sc.maskedW,
    contours: (sc.contours || []).map((c) => ({ ...c, points: c.points.map(([fx, fy]) => [1 - fy, fx]) })),
  }
}

/**
 * Borde blanco (mm) que realmente lleva una celda: el pedido, acotado para que
 * la foto nunca quede de tamaño cero. MISMA cuenta que exportPdf y
 * imageBoxInCell (fixedShape.js).
 */
export function whiteBorderInCell(cell, borderMm) {
  const b = Math.max(0, Number(borderMm) || 0)
  if (!(b > 0) || !cell) return 0
  return Math.min(b, Math.max(0, Math.min(cell.w, cell.h) / 2 - 0.2))
}

function closePoly(poly) {
  if (poly.length < 2) return poly
  const a = poly[0]
  const b = poly[poly.length - 1]
  if (a[0] !== b[0] || a[1] !== b[1]) return [...poly, [a[0], a[1]]]
  return poly
}

async function dataUrlToBlob(dataUrl) {
  const res = await fetch(dataUrl)
  return res.blob()
}

/**
 * Genera template.cortes a partir de las imágenes asignadas a las celdas: por
 * cada celda con imagen, detecta su contorno (quita-fondo + trazado) y lo ubica
 * en la celda como polilíneas en mm. Celda sin imagen → sin corte. Si una imagen
 * falla, se saltea sin romper la hoja.
 *
 * @param {Array<string|null>} assignments - imageId por índice de celda
 * @param {Array<{x,y,w,h}>} cells - celdas en mm (mismo orden que assignments)
 * @param {Map<string, {dataUrl,width,height}>} imageMap
 * @param {object} opts
 * @param {number} opts.tolerance - tolerancia del quita-fondo (0..128)
 * @param {number} opts.bleedMm - sangrado del corte (mm); >0 afuera, <0 adentro
 * @param {boolean} opts.includeHoles - incluir huecos internos (orificio, etc.)
 * @param {Map} [opts.cache] - cache opcional por `${imageId}:${tolerance}` para
 *        que ajustar sangrado/huecos no re-trace (solo re-mapea, es instantáneo)
 * @returns {Promise<Array<Array<[number,number]>>>} polilíneas mm para template.cortes
 */
export async function contourCutsByAssignments(assignments, cells, imageMap, {
  params = {}, paramsByImage = null, cache = null, cacheOnly = false,
  mixedOrientations = false, stats = null,
} = {}) {
  const cortes = []
  if (!Array.isArray(cells) || !imageMap) return cortes
  // Dedup por (imagen + tamaño de celda + params): una hoja con 15 celdas IGUALES
  // calcula el contorno UNA sola vez y lo TRASLADA a cada celda (antes se recalculaba
  // el merge+RDP 15 veces → era la causa principal de la lentitud al mover sliders).
  const mapCache = new Map()
  // Resolución del trazado de cada imagen: la que pida el casillero más grande
  // donde está (así una imagen se traza una sola vez).
  const dimDe = new Map()
  for (let i = 0; i < cells.length; i++) {
    const id = assignments?.[i]
    const im = id ? imageMap.get(id) : null
    if (im) dimDe.set(id, Math.max(dimDe.get(id) || 0, contourWorkingDim(cells[i], im)))
  }
  for (let i = 0; i < cells.length; i++) {
    const imgId = assignments?.[i]
    if (!imgId) continue
    const image = imageMap.get(imgId)
    if (!image?.dataUrl) continue
    const cell = cells[i]

    // Parámetros efectivos: default de hoja + override de esta imagen (si hay).
    const ov = paramsByImage && paramsByImage[imgId]
    const p = ov ? { ...params, ...ov } : params
    const engine = p.engine ?? 'potrace'
    const tolerance = p.tolerance ?? 32
    const threshold = p.threshold ?? 128
    const turdsize = p.turdsize ?? 2
    const alphamax = p.alphamax ?? 1.0
    const opttolerance = p.opttolerance ?? 0.2
    const bleedMm = p.bleedMm ?? 0
    // Modo "borde externo": no se detectan huecos internos (la forma queda llena)
    // y, en consecuencia, tampoco se cortan huecos. Afecta al TRAZADO (la máscara).
    const outerBorder = p.outerBorder === true
    const detectHoles = !outerBorder
    const includeHoles = outerBorder ? false : (p.includeHoles === true)
    // Tolerancia de simplificación (mm). Valores viejos del Chaikin (escala 0–3)
    // quedarían enormes para RDP → facetado; los normalizo al default.
    let smoothMm = p.smoothMm ?? 0.12
    if (!(smoothMm >= 0 && smoothMm <= 0.5)) smoothMm = 0.12
    // Límite por la FORMA DEL CASILLERO ("Limitar a la forma"). 'none' = como
    // siempre (la silueta manda). 'auto' = la forma propia de cada celda
    // (medidas múltiples, cell.shape). El resto fuerza esa forma en toda la hoja.
    const clipShapeCfg = p.clipShape ?? 'none'
    const clipShape = clipShapeCfg === 'auto'
      ? (cell.shape === 'circle' ? 'circle' : cell.shape === 'rounded' ? 'rounded' : 'rect')
      : clipShapeCfg
    const clipMarginMm = Math.max(0, Number(p.clipMarginMm) || 0)
    const clipCornerRadiusMm = Math.max(0, Number(p.clipCornerRadiusMm) || 0)

    // FORMA FIJA para esta imagen (rectángulo / círculo / óvalo): no se detecta
    // nada, el corte va alrededor de donde se imprime. Solo por override de la
    // imagen. No traza → no depende del caché y sirve aunque la detección falle.
    if (ov && isFixedShape(ov.shape)) {
      const fit = image.fitOverride ?? p.fitMode ?? 'contain'
      const borderMm = Math.max(0, Number(image.frame?.whiteBorderMm ?? p.whiteBorderMm) || 0)
      const rotated = cellNeedsRotation(cell, image, mixedOrientations)
      const sBleed = Number(ov.shapeBleedMm) || 0
      const sRadius = Math.max(0, Number(ov.shapeCornerRadiusMm) || 0)
      const fw = Math.round(cell.w * 100), fh = Math.round(cell.h * 100)
      const fKey = 'F:' + [imgId, fw, fh, ov.shape, sBleed, sRadius, fit, borderMm, rotated, image.width, image.height, clipShape, clipMarginMm, clipCornerRadiusMm].join(':')
      let fBase = mapCache.get(fKey)
      if (!fBase) {
        const origin = { x: 0, y: 0, w: cell.w, h: cell.h }
        const clipPoly = cellShapePoly(origin, { shape: clipShape, cutMarginMm: clipMarginMm, cornerRadiusMm: clipCornerRadiusMm })
        fBase = fixedShapeCortes(origin, image.width, image.height, {
          shape: ov.shape, bleedMm: sBleed, cornerRadiusMm: sRadius, fit, borderMm, rotated, clipPoly,
        })
        mapCache.set(fKey, fBase)
      }
      for (const poly of fBase) cortes.push(poly.map(([x, y]) => [x + cell.x, y + cell.y]))
      continue
    }

    // Cache por IMAGEN con su "traceKey" = SOLO los params que afectan el TRAZADO.
    // sangría/huecos/suavizado NO entran: son mapeo (re-unen sobre el sc ya
    // trazado = instantáneo). detectHoles SÍ entra: cambia la máscara. En cacheOnly
    // NO se traza: si no hay sc, se saltea.
    const traceKey = `${engine}:${tolerance}:${threshold}:${turdsize}:${alphamax}:${opttolerance}:${detectHoles ? 'H' : 'B'}:${dimDe.get(imgId)}`
    // Huella del CONTENIDO de la imagen: editarla (recortar, girar, cambiarle el
    // fondo) deja el mismo id. Sin esto se reusaba el trazado de la imagen vieja,
    // incluso con "Recalcular" (auditoría G2.1).
    const contentKey = huella(image.dataUrl)
    const cached0 = cache ? cache.get(imgId) : null
    const cached = cached0 && (cached0.contentKey ?? null) === contentKey ? cached0 : null
    let sc
    if (cached && cached.traceKey === traceKey) {
      sc = cached.sc
    } else if (cacheOnly) {
      sc = cached?.sc // usa lo último trazado de ESTA imagen, sin re-trazar
    } else {
      try {
        const blob = await dataUrlToBlob(image.dataUrl)
        sc = await computeStickerContour(blob, {
          engine, tolerance, threshold, turdsize, alphamax, opttolerance, detectHoles,
          maxDim: dimDe.get(imgId),
        })
        if (cache) cache.set(imgId, { sc, traceKey, contentKey })
      } catch (e) {
        console.error('Contorno falló en celda', i, e)
        continue
      }
    }
    if (!sc) {
      // Sin trazado disponible (caché frío en cacheOnly): el caller decide qué
      // hacer para no dejar esta imagen sin corte.
      if (stats) stats.missing = (stats.missing || 0) + 1
      continue
    }

    // Calcula el contorno UNA vez por (imagen + tamaño de celda + params) en una
    // celda en el origen, y para cada celda solo TRASLADA por (cell.x, cell.y).
    // El merge+RDP (lo caro) corre una sola vez aunque la hoja tenga 15 iguales.
    const cw = Math.round(cell.w * 100), ch = Math.round(cell.h * 100)
    // Casillero de orientación opuesta (medidas mezcladas): la foto se imprime
    // GIRADA 90° (horario, como rotateImageDataUrl90CW del PDF) → el contorno
    // también. Antes iba sin girar y el corte no coincidía (auditoría G2.4).
    const rotada = cellNeedsRotation(cell, image, mixedOrientations)
    // Borde blanco: la foto se imprime ACHICADA dentro de la celda (el resto va
    // en blanco), igual que en el PDF y la vista previa. El contorno se ubica
    // sobre esa caja interior; antes iba sobre la celda entera y el corte quedaba
    // más grande que el dibujo (auditoría M2.6).
    const bordeMm = whiteBorderInCell(cell, image.frame?.whiteBorderMm ?? p.whiteBorderMm)
    const mapKey = `${imgId}:${contentKey}:${rotada ? 'R' : ''}:${cw}:${ch}:${bleedMm}:${includeHoles}:${smoothMm}:${clipShape}:${clipMarginMm}:${clipCornerRadiusMm}:${bordeMm}`
    let base = mapCache.get(mapKey)
    if (!base) {
      // La celda se normaliza al origen para poder reusar el cálculo en todas las
      // celdas iguales → el recorte también se arma en el origen.
      const clipPoly = cellShapePoly(
        { x: 0, y: 0, w: cell.w, h: cell.h },
        { shape: clipShape, cutMarginMm: clipMarginMm, cornerRadiusMm: clipCornerRadiusMm },
      )
      const g = rotada ? rotateContours90CW(sc) : sc
      const caja = { x: bordeMm, y: bordeMm, w: cell.w - 2 * bordeMm, h: cell.h - 2 * bordeMm }
      base = contoursToCellCortes(g.contours, caja, g.maskedW, g.maskedH, { bleedMm, includeHoles, smoothMm, clipPoly })
      mapCache.set(mapKey, base)
    }
    for (const poly of base) cortes.push(poly.map(([x, y]) => [x + cell.x, y + cell.y]))
  }
  return cortes
}
