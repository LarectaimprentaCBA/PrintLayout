// Auditoría G2.1: editar una imagen (recortar, girar, quitar fondo) deja el
// MISMO id. El contorno se guardaba en caché por id y se reusaba el trazado de
// la imagen VIEJA, incluso con "Recalcular". Ahora el caché lleva la huella
// del contenido: imagen editada = trazado nuevo.
// node src/lib/__tests__/contourEditada.test.mjs
import { contourCutsByAssignments } from '../stickerContour.js'
import { huella } from '../pdfRegion.js'

let ok = 0; let fail = 0
const check = (n, c, e = '') => { if (c) ok++; else { fail++; console.log(`  FALLA: ${n} ${e}`) } }

const largo = (letra) => 'data:image/png;base64,' + letra.repeat(400)
const vieja = largo('A')
const editada = largo('B')
const cells = [{ x: 0, y: 0, w: 50, h: 50 }]
const sc = { maskedW: 100, maskedH: 100, contours: [{ isOuter: true, area: 1, points: [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]] }] }
const traceKey = 'potrace:32:128:2:1:0.2:B:undefined'
const params = { outerBorder: true, smoothMm: 0, bleedMm: 0 }

// Caché con el trazado de la imagen VIEJA.
const cache = new Map([['foto', { sc, traceKey, contentKey: huella(vieja) }]])

let stats = { missing: 0 }
let cortes = await contourCutsByAssignments(['foto'], cells, new Map([['foto', { dataUrl: vieja, width: 100, height: 100 }]]), {
  params, cache, cacheOnly: true, stats,
})
check('misma imagen: usa el trazado guardado', cortes.length === 1 && stats.missing === 0, `${cortes.length}/${stats.missing}`)

stats = { missing: 0 }
cortes = await contourCutsByAssignments(['foto'], cells, new Map([['foto', { dataUrl: editada, width: 100, height: 100 }]]), {
  params, cache, cacheOnly: true, stats,
})
check('imagen editada: NO reusa el trazado viejo', cortes.length === 0, String(cortes.length))
check('imagen editada: avisa que falta trazar', stats.missing === 1)

check('huellas distintas', huella(vieja) !== huella(editada))

// --- G2.4: casillero vertical con foto apaisada (medidas mezcladas): la foto
// se imprime girada 90° horario → el contorno también.
{
  const foto = largo('C')
  // Foto 200×100; la silueta ocupa la MITAD IZQUIERDA (x 0..0.5).
  const scIzq = { maskedW: 200, maskedH: 100, contours: [{ isOuter: true, area: 1, points: [[0, 0], [0.5, 0], [0.5, 1], [0, 1]] }] }
  const cacheR = new Map([['apaisada', { sc: scIzq, traceKey: 'potrace:32:128:2:1:0.2:B:undefined', contentKey: huella(foto) }]])
  const celdaVertical = [{ x: 0, y: 0, w: 50, h: 100 }]
  const r = await contourCutsByAssignments(['apaisada'], celdaVertical, new Map([['apaisada', { dataUrl: foto, width: 200, height: 100 }]]), {
    params, cache: cacheR, cacheOnly: true, mixedOrientations: true,
  })
  const xs = r[0]?.map((p) => p[0]) || []
  const ys = r[0]?.map((p) => p[1]) || []
  const bb = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
  // Girada horario, la mitad izquierda queda ARRIBA: ocupa todo el ancho (50) y la mitad del alto (0..50).
  check('girada: la silueta ocupa todo el ancho', Math.abs(bb.x0) < 0.2 && Math.abs(bb.x1 - 50) < 0.2, JSON.stringify(bb))
  check('girada: la mitad izquierda queda arriba', Math.abs(bb.y0) < 0.2 && Math.abs(bb.y1 - 50) < 0.2, JSON.stringify(bb))
  const sinGirar = await contourCutsByAssignments(['apaisada'], [{ x: 0, y: 0, w: 100, h: 50 }], new Map([['apaisada', { dataUrl: foto, width: 200, height: 100 }]]), {
    params, cache: cacheR, cacheOnly: true, mixedOrientations: true,
  })
  const xs2 = sinGirar[0]?.map((p) => p[0]) || []
  check('casillero apaisado: sin girar (mitad izquierda)', Math.abs(Math.max(...xs2) - 50) < 0.2, String(Math.max(...xs2)))
}

console.log(`CONTORNO IMAGEN EDITADA: ${ok} OK, ${fail} fallas`)
process.exit(fail ? 1 : 0)
