// PNG con transparencia armado a mano, para lo que se IMPRIME.
//
// Por qué no alcanza con canvas.toBlob: el canvas guarda los colores ya
// multiplicados por la transparencia, así que todo píxel transparente sale con
// color NEGRO. En pantalla no se nota, pero un PDF guarda el color y la
// transparencia por separado y, al agrandar o achicar la imagen, mezcla cada
// uno por su lado: en el borde del sticker aparece un filo gris finito (blanco
// mezclado con ese negro escondido). Acá el color del borde se estira unos
// píxeles por debajo de lo transparente y se guarda tal cual.
//
// Puro (sin DOM): anda en el navegador y en node.

/**
 * PURO. Le pone color a lo transparente que toca el dibujo, in place: cada
 * píxel no opaco que está a `passes` píxeles o menos de uno opaco toma el color
 * de ese vecino. La transparencia NO cambia (se sigue viendo igual).
 */
export function fillColorUnderAlpha(data, W, H, passes = 3, threshold = 250) {
  const N = W * H
  const conColor = new Uint8Array(N)
  for (let i = 0; i < N; i++) if (data[i * 4 + 3] >= threshold) conColor[i] = 1
  // Vecino con color de un píxel (primero los 4 pegados, después las diagonales).
  const vecino = (i) => {
    const x = i % W, y = (i / W) | 0
    if (x > 0 && conColor[i - 1] === 1) return i - 1
    if (x < W - 1 && conColor[i + 1] === 1) return i + 1
    if (y > 0 && conColor[i - W] === 1) return i - W
    if (y < H - 1 && conColor[i + W] === 1) return i + W
    if (x > 0 && y > 0 && conColor[i - W - 1] === 1) return i - W - 1
    if (x < W - 1 && y > 0 && conColor[i - W + 1] === 1) return i - W + 1
    if (x > 0 && y < H - 1 && conColor[i + W - 1] === 1) return i + W - 1
    if (x < W - 1 && y < H - 1 && conColor[i + W + 1] === 1) return i + W + 1
    return -1
  }
  // Primera vuelta: toda la imagen. Las siguientes: solo alrededor de lo recién pintado.
  let frente = []
  for (let i = 0; i < N; i++) {
    if (conColor[i]) continue
    const v = vecino(i)
    if (v >= 0) frente.push(i, v)
  }
  for (let p = 0; p < passes && frente.length; p++) {
    for (let k = 0; k < frente.length; k += 2) {
      const i = frente[k], v = frente[k + 1]
      data[i * 4] = data[v * 4]
      data[i * 4 + 1] = data[v * 4 + 1]
      data[i * 4 + 2] = data[v * 4 + 2]
    }
    // Recién ahora cuentan como "con color" (si no, una vuelta avanzaría de más).
    for (let k = 0; k < frente.length; k += 2) conColor[frente[k]] = 2
    if (p === passes - 1) break
    const sig = []
    const visto = new Set()
    for (let k = 0; k < frente.length; k += 2) {
      const i = frente[k]
      const x = i % W, y = (i / W) | 0
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= H) continue
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= W) continue
          const j = yy * W + xx
          if (conColor[j] || visto.has(j)) continue
          visto.add(j)
          sig.push(j, i)
        }
      }
    }
    frente = sig
  }
  return data
}

let TABLA_CRC = null
function crc32(bytes, crc = 0xffffffff) {
  if (!TABLA_CRC) {
    TABLA_CRC = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      TABLA_CRC[n] = c >>> 0
    }
  }
  let c = crc
  for (let i = 0; i < bytes.length; i++) c = TABLA_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return c
}

function trozo(tipo, datos) {
  const out = new Uint8Array(12 + datos.length)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, datos.length)
  for (let i = 0; i < 4; i++) out[4 + i] = tipo.charCodeAt(i)
  out.set(datos, 8)
  dv.setUint32(8 + datos.length, (crc32(out.subarray(4, 8 + datos.length)) ^ 0xffffffff) >>> 0)
  return out
}

/**
 * PNG de 8 bits con transparencia (RGBA sin multiplicar), tal cual vienen los
 * datos: el color de los píxeles transparentes se conserva.
 * @param {Uint8ClampedArray|Uint8Array} data - RGBA, W×H×4
 * @returns {Promise<Uint8Array>}
 */
export async function encodePngRgba(data, W, H) {
  const fila = W * 4
  // Cada renglón con el filtro "Sub" (resta el píxel de la izquierda): los
  // colores lisos quedan en ceros y comprimen muy bien.
  const crudo = new Uint8Array(H * (fila + 1))
  for (let y = 0; y < H; y++) {
    const o = y * (fila + 1), s = y * fila
    crudo[o] = 1
    for (let x = 0; x < fila; x++) {
      crudo[o + 1 + x] = (data[s + x] - (x >= 4 ? data[s + x - 4] : 0)) & 0xff
    }
  }
  const flujo = new Blob([crudo]).stream().pipeThrough(new CompressionStream('deflate'))
  const z = new Uint8Array(await new Response(flujo).arrayBuffer())
  const ihdr = new Uint8Array(13)
  const dv = new DataView(ihdr.buffer)
  dv.setUint32(0, W); dv.setUint32(4, H)
  ihdr[8] = 8; ihdr[9] = 6 // 8 bits, color + transparencia
  const firma = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)
  const partes = [firma, trozo('IHDR', ihdr), trozo('IDAT', z), trozo('IEND', new Uint8Array(0))]
  const out = new Uint8Array(partes.reduce((n, p) => n + p.length, 0))
  let pos = 0
  for (const p of partes) { out.set(p, pos); pos += p.length }
  return out
}
