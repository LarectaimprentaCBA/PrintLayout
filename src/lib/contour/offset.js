// Offset / bleed de contornos usando Clipper.
// Portado desde printlayout-contour-lab (modo Stickers).

import ClipperLib from 'clipper-lib'
import { orientForClipper } from './geometry.js'

// Clipper usa coordenadas enteras para precisión. Escalamos x1000.
const SCALE = 1000

/**
 * Parsea un "d" y devuelve, por subpath, el d ORIGINAL (con curvas C/Q
 * preservadas y cerrado con un único Z) junto a su polígono muestreado {X,Y}.
 * Soporta M, L, H, V, Q, C, Z (uppercase = absoluto, lowercase = relativo).
 */
export function pathDToSubpaths(d, curveSteps = 24) {
  const tokens = d.match(/[a-zA-Z][^a-zA-Z]*/g) || []
  const subpaths = []
  let current = null
  let currentToks = null
  let cx = 0, cy = 0
  let startX = 0, startY = 0

  const push = (x, y) => {
    if (!current) return
    current.push({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) })
    cx = x; cy = y
  }

  const flush = () => {
    if (current && current.length > 1 && currentToks) {
      const sd = currentToks.join(' ').replace(/\s+/g, ' ').trim().replace(/\s*[Zz]\s*$/, '') + ' Z'
      subpaths.push({ d: sd, poly: current })
    }
    current = null
    currentToks = null
  }

  for (const tok of tokens) {
    const cmd = tok[0]
    const rest = tok.slice(1).trim()
    const nums = rest ? rest.split(/[\s,]+/).filter(Boolean).map(Number) : []
    const isRel = cmd === cmd.toLowerCase()

    if (cmd === 'M' || cmd === 'm') {
      flush()
      current = []
      currentToks = [tok]
      let i = 0
      let x = nums[i++], y = nums[i++]
      if (isRel) { x += cx; y += cy }
      startX = x; startY = y
      push(x, y)
      while (i < nums.length) {
        let lx = nums[i++], ly = nums[i++]
        if (isRel) { lx += cx; ly += cy }
        push(lx, ly)
      }
      continue
    }

    if (currentToks) currentToks.push(tok)

    switch (cmd.toUpperCase()) {
      case 'L': {
        for (let i = 0; i < nums.length; i += 2) {
          let x = nums[i], y = nums[i + 1]
          if (isRel) { x += cx; y += cy }
          push(x, y)
        }
        break
      }
      case 'H': {
        for (const n of nums) { const x = isRel ? cx + n : n; push(x, cy) }
        break
      }
      case 'V': {
        for (const n of nums) { const y = isRel ? cy + n : n; push(cx, y) }
        break
      }
      case 'Q': {
        for (let i = 0; i < nums.length; i += 4) {
          let qcx = nums[i], qcy = nums[i + 1], qx = nums[i + 2], qy = nums[i + 3]
          if (isRel) { qcx += cx; qcy += cy; qx += cx; qy += cy }
          const x0 = cx, y0 = cy
          for (let s = 1; s <= curveSteps; s++) {
            const t = s / curveSteps
            const mt = 1 - t
            const x = mt * mt * x0 + 2 * mt * t * qcx + t * t * qx
            const y = mt * mt * y0 + 2 * mt * t * qcy + t * t * qy
            push(x, y)
          }
        }
        break
      }
      case 'C': {
        for (let i = 0; i < nums.length; i += 6) {
          let c1x = nums[i], c1y = nums[i + 1]
          let c2x = nums[i + 2], c2y = nums[i + 3]
          let ex = nums[i + 4], ey = nums[i + 5]
          if (isRel) { c1x += cx; c1y += cy; c2x += cx; c2y += cy; ex += cx; ey += cy }
          const x0 = cx, y0 = cy
          for (let s = 1; s <= curveSteps; s++) {
            const t = s / curveSteps
            const mt = 1 - t
            const x = mt ** 3 * x0 + 3 * mt ** 2 * t * c1x + 3 * mt * t ** 2 * c2x + t ** 3 * ex
            const y = mt ** 3 * y0 + 3 * mt ** 2 * t * c1y + 3 * mt * t ** 2 * c2y + t ** 3 * ey
            push(x, y)
          }
        }
        break
      }
      case 'Z': {
        if (current && current.length > 0) {
          const last = current[current.length - 1]
          const firstX = Math.round(startX * SCALE)
          const firstY = Math.round(startY * SCALE)
          if (last.X !== firstX || last.Y !== firstY) current.push({ X: firstX, Y: firstY })
        }
        flush()
        cx = startX; cy = startY
        break
      }
      default:
        break
    }
  }
  flush()
  return subpaths
}

export function pathDToPolygons(d, curveSteps = 24) {
  return pathDToSubpaths(d, curveSteps).map(s => s.poly)
}

export function polygonsToPathD(polys) {
  const parts = []
  for (const poly of polys) {
    if (poly.length < 2) continue
    const cmds = poly.map((p, i) => {
      const x = (p.X / SCALE).toFixed(2)
      const y = (p.Y / SCALE).toFixed(2)
      return `${i === 0 ? 'M' : 'L'}${x},${y}`
    })
    parts.push(cmds.join(' ') + ' Z')
  }
  return parts.join(' ')
}

export function offsetPathD(d, deltaPx, { joinType = 'round', curveSteps = 24 } = {}) {
  const polys = pathDToPolygons(d, curveSteps)
  return offsetPolygons(polys, deltaPx, { joinType })
}

/**
 * Aplica offset a polígonos ya en coordenadas Clipper (escaladas x1000).
 * Orienta automáticamente (outer área+, hueco área−) para que el hueco se mueva
 * al revés que el contorno en vez de romperse.
 */
export function offsetPolygons(polys, deltaPx, { joinType = 'round' } = {}) {
  if (!polys || polys.length === 0) return { d: '', polys: [] }

  // ArcTolerance está en las MISMAS unidades que los polígonos (escaladas x1000).
  // 0.1mm = 100 → joins redondeados suaves con POCOS puntos. (Antes 0.05 = 0.05µm,
  // ultra-fino, generaba cientos de puntos por esquina = lento y pesado.)
  const co = new ClipperLib.ClipperOffset(2, 0.1 * SCALE)
  const jtMap = {
    round: ClipperLib.JoinType.jtRound,
    miter: ClipperLib.JoinType.jtMiter,
    square: ClipperLib.JoinType.jtSquare,
  }
  const jt = jtMap[joinType] ?? ClipperLib.JoinType.jtRound

  const oriented = orientForClipper(polys)
  co.AddPaths(oriented, jt, ClipperLib.EndType.etClosedPolygon)

  const solution = new ClipperLib.Paths()
  co.Execute(solution, deltaPx * SCALE)

  return { d: polygonsToPathD(solution), polys: solution }
}

/**
 * Une (Clipper Union) un conjunto de polígonos y devuelve SOLO los contornos
 * EXTERIORES (descarta huecos). Para el modo "silueta": al unir los contornos
 * exteriores del diseño, el más externo (anillo, heptágono, recuadro) se traga
 * lo de adentro y queda una sola marca exterior, sin cortes internos.
 * Devuelve polígonos en las mismas unidades Clipper (x1000).
 */
export function unionOuter(polys) {
  if (!polys || polys.length === 0) return []
  const cl = new ClipperLib.Clipper()
  cl.AddPaths(polys, ClipperLib.PolyType.ptSubject, true)
  const tree = new ClipperLib.PolyTree()
  cl.Execute(
    ClipperLib.ClipType.ctUnion,
    tree,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero,
  )
  const out = []
  const childs = tree.Childs() || []
  for (const child of childs) {
    // Los hijos de primer nivel son contornos exteriores; sus huecos (nietos) se
    // descartan → la silueta no tiene cortes internos.
    if (!child.IsHole()) out.push(child.Contour())
  }
  return out
}

/**
 * Intersección (Clipper) de `subject` contra `clip`. La usa el corte por
 * CONTORNO para LIMITARLO a la forma del casillero (círculo / redondeado /
 * rectángulo): la línea nunca se sale de la pieza. Caso típico: una foto sin
 * fondo recortable traza el rectángulo entero → al intersectarlo con el círculo
 * de la celda queda EXACTAMENTE ese círculo, en vez de un cuadrado.
 *
 * Se aplica DESPUÉS del suavizado (RDP/Chaikin) para que la forma del casillero
 * salga exacta y no facetada. Mismo criterio exterior/hueco que mergeContours.
 * Ambos en unidades Clipper (x1000). clip vacío → devuelve subject sin tocar.
 */
export function intersectPolys(subject, clip, { includeHoles = false } = {}) {
  if (!subject || subject.length === 0) return []
  if (!clip || clip.length === 0) return subject

  const cl = new ClipperLib.Clipper()
  cl.AddPaths(orientForClipper(subject), ClipperLib.PolyType.ptSubject, true)
  cl.AddPaths(orientForClipper(clip), ClipperLib.PolyType.ptClip, true)
  const tree = new ClipperLib.PolyTree()
  cl.Execute(
    ClipperLib.ClipType.ctIntersection,
    tree,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero,
  )

  const out = []
  if (includeHoles) {
    const walk = (node) => {
      for (const child of node.Childs() || []) {
        const c = child.Contour()
        if (c && c.length >= 3) out.push(c)
        walk(child)
      }
    }
    walk(tree)
  } else {
    for (const child of tree.Childs() || []) {
      if (child.IsHole()) continue
      const c = child.Contour()
      if (c && c.length >= 3) out.push(c)
    }
  }
  return out
}

/**
 * Reproduce el "Create Contour": agranda TODAS las formas por la sangría, las
 * UNE (lo que al crecer se toca se fusiona; si cierra un hueco, la figura cierra)
 * y devuelve las líneas de corte finales (en unidades Clipper x1000).
 *
 * - `deltaPx`: sangría en mm (>0 afuera, <0 adentro).
 * - `simplifyMm`: tolerancia de simplificación (Ramer–Douglas–Peucker) en mm
 *   reales del corte. Saca el ruido/escalera del trazado y baja MUCHO la cantidad
 *   de puntos → línea más limpia y menos movimientos del plóter. 0 = sin tocar.
 * - `includeHoles`: false (default) = SOLO el contorno de afuera (todo lo que
 *   queda encerrado adentro es parte impresa, no se corta). true = también corta
 *   los huecos y las formas internas.
 */
export function mergeContours(polys, deltaPx, { joinType = 'round', includeHoles = false, simplifyMm = 0 } = {}) {
  if (!polys || polys.length === 0) return []
  const jtMap = {
    round: ClipperLib.JoinType.jtRound,
    miter: ClipperLib.JoinType.jtMiter,
    square: ClipperLib.JoinType.jtSquare,
  }
  const jt = jtMap[joinType] ?? ClipperLib.JoinType.jtRound

  // ArcTolerance 0.1mm = joins redondeados suaves con pocos puntos.
  const offsetBy = (paths, delta) => {
    const co = new ClipperLib.ClipperOffset(2, 0.1 * SCALE)
    co.AddPaths(paths, jt, ClipperLib.EndType.etClosedPolygon)
    const sol = new ClipperLib.Paths()
    co.Execute(sol, delta * SCALE)
    return sol
  }

  let merged = orientForClipper(polys)
  if (deltaPx) merged = offsetBy(merged, deltaPx) // sangría: agranda y une lo que se toca
  if (!merged.length) return []

  // Union → PolyTree para clasificar bien exterior/hueco (incluso anidados).
  const cl = new ClipperLib.Clipper()
  cl.AddPaths(merged, ClipperLib.PolyType.ptSubject, true)
  const tree = new ClipperLib.PolyTree()
  cl.Execute(
    ClipperLib.ClipType.ctUnion,
    tree,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero,
  )

  const out = []
  if (includeHoles) {
    // Todo: exteriores + huecos + formas internas (corta también lo de adentro).
    const walk = (node) => {
      for (const child of node.Childs() || []) {
        const c = child.Contour()
        if (c && c.length >= 3) out.push(c)
        walk(child)
      }
    }
    walk(tree)
  } else {
    // Solo el corte de AFUERA: contornos de primer nivel. Todo lo encerrado
    // adentro (texto, adornos, huecos) NO se corta = parte impresa del sticker.
    for (const child of tree.Childs() || []) {
      if (child.IsHole()) continue
      const c = child.Contour()
      if (c && c.length >= 3) out.push(c)
    }
  }

  // Línea de corte limpia y suave en dos pasos:
  //  1) RDP: saca el ruido/escalera del trazado → de miles de puntos a decenas
  //     de puntos CLAVE (epsilon en mm reales; clamp 0.5mm por seguridad).
  //  2) Chaikin: redondea esos puntos clave en una curva suave (C1) → la línea
  //     deja de verse facetada/"cuadrada". Como RDP ya bajó muchísimo los puntos,
  //     el ×4 del Chaikin (2 iter) queda en pocos cientos = liviano para el plóter.
  if (simplifyMm > 0 && out.length) {
    const eps = Math.min(simplifyMm, 0.5) * SCALE
    return out
      .map(p => {
        const recto = rectIfRect(p, eps * 1.5)
        if (recto) return recto
        const key = rdpClosed(p, eps)
        // Chaikin solo cuando RDP dejó POCOS puntos clave. Si quedaron muchos
        // (tolerancia por debajo del ruido), la línea ya es densa: no la
        // multipliquemos ×4 (evita que el conteo explote a miles).
        return (key.length >= 6 && key.length <= 250) ? chaikinClosed(key, 2, eps) : key
      })
      .filter(p => p.length >= 3)
  }
  return out
}

/**
 * Suavizado Chaikin para un anillo CERRADO (corner-cutting): cada iteración
 * reemplaza cada vértice por dos puntos a 1/4 y 3/4 de sus aristas → la poligonal
 * se redondea hacia una B-spline. Solo interpola entre puntos existentes: nunca
 * crea picos ni ángulos nuevos. Cada iteración multiplica los puntos por 2.
 *
 * `maxDev` = cuánto se puede apartar la curva de cada vértice. Sin ese tope el
 * recorte es 1/4 del LADO: una etiqueta rectangular con un punto de más perdía
 * 6–10 mm en cada esquina y salía casi un óvalo. En una curva de verdad el tope
 * no actúa: ahí los lados ya son tan cortos que 1/4 se aparta menos que eso.
 */
export function chaikinClosed(poly, iterations, maxDev = Infinity) {
  let pts = poly
  for (let it = 0; it < iterations; it++) {
    const n = pts.length
    if (n < 3) break
    // Hasta dónde se puede recortar cada vértice, a lo largo de sus dos lados.
    // Recortando `d` de cada lado, la curva pasa a d·sin(giro/2) del vértice.
    const tope = new Array(n).fill(Infinity)
    if (Number.isFinite(maxDev)) {
      for (let i = 0; i < n; i++) {
        const a = pts[(i + n - 1) % n], v = pts[i], b = pts[(i + 1) % n]
        const ux = v.X - a.X, uy = v.Y - a.Y, wx = b.X - v.X, wy = b.Y - v.Y
        const giro = Math.abs(Math.atan2(ux * wy - uy * wx, ux * wx + uy * wy))
        const s = Math.sin(giro / 2)
        if (s > 1e-6) tope[i] = maxDev / s
      }
    }
    const next = []
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const p = pts[i]
      const q = pts[j]
      const largo = Math.hypot(q.X - p.X, q.Y - p.Y) || 1
      const s = Math.min(0.25, tope[i] / largo)
      const e = 1 - Math.min(0.25, tope[j] / largo)
      next.push({ X: Math.round(p.X + s * (q.X - p.X)), Y: Math.round(p.Y + s * (q.Y - p.Y)) })
      next.push({ X: Math.round(p.X + e * (q.X - p.X)), Y: Math.round(p.Y + e * (q.Y - p.Y)) })
    }
    pts = next
  }
  return pts
}

/**
 * Si el anillo es un rectángulo derecho (con el temblor de píxeles del trazado),
 * lo devuelve como 4 esquinas exactas; si no, null. Pide que TODOS los puntos
 * estén a `tol` o menos del borde del rectángulo y que casi no falte superficie.
 * Cada lado va en el promedio del lado trazado, no en su punto más salido.
 */
export function rectIfRect(ring, tol) {
  const n = ring.length
  if (n < 4) return null
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const p of ring) {
    if (p.X < x0) x0 = p.X
    if (p.X > x1) x1 = p.X
    if (p.Y < y0) y0 = p.Y
    if (p.Y > y1) y1 = p.Y
  }
  const w = x1 - x0, h = y1 - y0
  if (Math.min(w, h) < tol * 20) return null // muy chico: el temblor pesa demasiado
  let area = 0
  const lado = { l: [0, 0], r: [0, 0], t: [0, 0], b: [0, 0] } // [suma, peso]
  const sumar = (k, v, peso) => { lado[k][0] += v * peso; lado[k][1] += peso }
  for (let i = 0; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n]
    if (Math.min(p.X - x0, x1 - p.X, p.Y - y0, y1 - p.Y) > tol) return null
    area += p.X * q.Y - q.X * p.Y
    const dx = Math.abs(q.X - p.X), dy = Math.abs(q.Y - p.Y)
    if (Math.max(p.X, q.X) - x0 <= tol) sumar('l', (p.X + q.X) / 2, dy)
    if (x1 - Math.min(p.X, q.X) <= tol) sumar('r', (p.X + q.X) / 2, dy)
    if (Math.max(p.Y, q.Y) - y0 <= tol) sumar('t', (p.Y + q.Y) / 2, dx)
    if (y1 - Math.min(p.Y, q.Y) <= tol) sumar('b', (p.Y + q.Y) / 2, dx)
  }
  area /= 2
  if (w * h - Math.abs(area) > tol * (w + h) * 2) return null
  // Cada lado tiene que estar trazado casi entero pegado al suyo.
  if (lado.l[1] < h * 0.9 || lado.r[1] < h * 0.9 || lado.t[1] < w * 0.9 || lado.b[1] < w * 0.9) return null
  const L = Math.round(lado.l[0] / lado.l[1]), D = Math.round(lado.r[0] / lado.r[1])
  const A = Math.round(lado.t[0] / lado.t[1]), B = Math.round(lado.b[0] / lado.b[1])
  const pts = [{ X: L, Y: A }, { X: D, Y: A }, { X: D, Y: B }, { X: L, Y: B }]
  return area < 0 ? pts.reverse() : pts // mismo sentido de giro que traía
}

/**
 * RDP iterativo sobre una polilínea ABIERTA de puntos {X,Y}. Conserva los
 * extremos y los vértices cuya distancia perpendicular a la cuerda supera eps.
 */
function rdpOpen(pts, eps) {
  const n = pts.length
  if (n < 3) return pts.slice()
  const keep = new Uint8Array(n)
  keep[0] = 1; keep[n - 1] = 1
  const eps2 = eps * eps
  const stack = [[0, n - 1]]
  while (stack.length) {
    const seg = stack.pop()
    const s = seg[0], e = seg[1]
    const ax = pts[s].X, ay = pts[s].Y
    const dx = pts[e].X - ax, dy = pts[e].Y - ay
    const len2 = dx * dx + dy * dy || 1
    let dmax = -1, idx = -1
    for (let i = s + 1; i < e; i++) {
      const t = ((pts[i].X - ax) * dx + (pts[i].Y - ay) * dy) / len2
      const px = ax + t * dx, py = ay + t * dy
      const ex = pts[i].X - px, ey = pts[i].Y - py
      const d = ex * ex + ey * ey
      if (d > dmax) { dmax = d; idx = i }
    }
    if (idx > 0 && dmax > eps2) {
      keep[idx] = 1
      stack.push([s, idx]); stack.push([idx, e])
    }
  }
  const out = []
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i])
  return out
}

/**
 * RDP para un anillo CERRADO (sin punto de cierre duplicado): lo parte en dos
 * cadenas por el punto más lejano al inicial, simplifica cada una y recombina.
 * Así la simplificación no depende de dónde arranca el anillo.
 */
function rdpClosed(ring, eps) {
  const n = ring.length
  if (n < 5) return ring
  let far = 0, fd = -1
  for (let i = 1; i < n; i++) {
    const dx = ring[i].X - ring[0].X, dy = ring[i].Y - ring[0].Y
    const d = dx * dx + dy * dy
    if (d > fd) { fd = d; far = i }
  }
  const s1 = rdpOpen(ring.slice(0, far + 1), eps)
  const s2 = rdpOpen(ring.slice(far).concat([ring[0]]), eps)
  return s1.slice(0, -1).concat(s2.slice(0, -1))
}

export { SCALE as CLIPPER_SCALE }
