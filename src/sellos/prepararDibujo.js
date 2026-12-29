// PREPARAR UN DIBUJO PARA EL CATÁLOGO DE SELLOS: negro puro y aviso de trazos finos.
// Puro JS, sin pantalla. La lectura y los rechazos están en svgDibujo.js.
import { leerDibujoSvg } from './svgDibujo.js';

// Por debajo de esto un trazo puede no salir en el sello. El dibujo se mide como
// quedaría en su tamaño más chico (dibujo_min_mm de lado mayor).
export const TRAZO_FINO_MM = 0.1;
// Cuánta tinta tiene que estar en trazos finos para avisar (los picos de una punta
// siempre son finos y no molestan).
export const PARTE_FINA = 0.12;
const LADO_PX = 700;

const n3 = (v) => String(Math.round(v * 1000) / 1000).replace(/^-0$/, '0');
const camino = (pasos) => pasos.map((p) => p[0] + p.slice(1).map(n3).join(' ')).join('');

/** El dibujo escrito de nuevo: sólo trazos, en negro puro, medido en mm. */
export function svgLimpio(dibujo) {
  const w = n3(dibujo.ancho_mm); const h = n3(dibujo.alto_mm);
  const cuerpo = dibujo.trazos.map((t) => (t.pinta === 'linea'
    ? `<path fill="none" stroke="#000" stroke-width="${n3(t.grosor_mm)}" stroke-linecap="${['butt', 'round', 'square'][t.punta]}" stroke-linejoin="${['miter', 'round', 'bevel'][t.union]}" stroke-miterlimit="${n3(t.inglete)}" d="${camino(t.pasos)}"/>`
    : `<path fill="#000" fill-rule="${t.regla}" d="${camino(t.pasos)}"/>`)).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">\n${cuerpo}\n</svg>\n`;
}

// Los bordes de un trazo como segmentos, en píxeles.
function segmentos(pasos, esc) {
  const out = [];
  let x = 0; let y = 0; let x0 = 0; let y0 = 0;
  const linea = (a, b) => { out.push([x, y, a, b]); x = a; y = b; };
  for (const p of pasos) {
    const q = p.slice(1).map((v) => v * esc);
    if (p[0] === 'M') { if (x !== x0 || y !== y0) linea(x0, y0); [x, y] = q; x0 = x; y0 = y; }
    else if (p[0] === 'L') linea(q[0], q[1]);
    else if (p[0] === 'C') {
      const [ax, ay] = [x, y];
      for (let i = 1; i <= 10; i++) {
        const t = i / 10; const s = 1 - t;
        linea(s * s * s * ax + 3 * s * s * t * q[0] + 3 * s * t * t * q[2] + t * t * t * q[4],
          s * s * s * ay + 3 * s * s * t * q[1] + 3 * s * t * t * q[3] + t * t * t * q[5]);
      }
    } else linea(x0, y0);
  }
  if (x !== x0 || y !== y0) linea(x0, y0);
  return out;
}

function rellenar(px, W, H, segs, evenodd) {
  const filas = Array.from({ length: H }, () => []);
  for (const [xa, ya, xb, yb] of segs) {
    if (ya === yb) continue;
    const dir = ya < yb ? 1 : -1;
    const [x1, y1, x2, y2] = dir > 0 ? [xa, ya, xb, yb] : [xb, yb, xa, ya];
    for (let f = Math.max(0, Math.ceil(y1 - 0.5)); f < H && f + 0.5 < y2; f++) {
      filas[f].push([x1 + ((f + 0.5 - y1) * (x2 - x1)) / (y2 - y1), dir]);
    }
  }
  filas.forEach((c, f) => {
    c.sort((a, b) => a[0] - b[0]);
    let v = 0;
    for (let i = 0; i + 1 < c.length; i++) {
      v += evenodd ? 1 : c[i][1];
      if (!(evenodd ? v % 2 : v)) continue;
      const hasta = Math.min(W, Math.ceil(c[i + 1][0] - 0.5));
      for (let k = Math.max(0, Math.ceil(c[i][0] - 0.5)); k < hasta; k++) px[f * W + k] = 1;
    }
  });
}

// Distancia al cuadrado de cada punto al más cercano con valor 0 en `f` (exacta, 2 pasadas).
function distancias(f, W, H) {
  const pasada = (n, leer, poner) => {
    const v = new Int32Array(n); const z = new Float64Array(n + 1); const g = new Float64Array(n);
    for (let i = 0; i < n; i++) g[i] = leer(i);
    let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < n; q++) {
      let s;
      do { const r = v[k]; s = (g[q] + q * q - (g[r] + r * r)) / (2 * q - 2 * r); } while (s <= z[k] && --k >= 0);
      k += 1; v[k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) { while (z[k + 1] < q) k += 1; poner(q, (q - v[k]) ** 2 + g[v[k]]); }
  };
  for (let x = 0; x < W; x++) pasada(H, (y) => f[y * W + x], (y, d) => { f[y * W + x] = d; });
  for (let y = 0; y < H; y++) pasada(W, (x) => f[y * W + x], (x, d) => { f[y * W + x] = d; });
  return f;
}

/** Qué parte de la tinta (0 a 1) está en trazos de menos de `finoMm` con el dibujo a `ladoMm`. */
export function parteFina(dibujo, { ladoMm = 7, finoMm = TRAZO_FINO_MM } = {}) {
  const mayor = Math.max(dibujo.ancho_mm, dibujo.alto_mm);
  const aPx = LADO_PX / mayor; const pxPorMm = LADO_PX / ladoMm;
  const M = 4;
  const W = Math.ceil(dibujo.ancho_mm * aPx) + 2 * M; const H = Math.ceil(dibujo.alto_mm * aPx) + 2 * M;
  const px = new Uint8Array(W * H);
  let finas = 0; let lineas = 0;
  for (const t of dibujo.trazos) {
    if (t.pinta === 'linea') { lineas += 1; if ((t.grosor_mm * ladoMm) / mayor < finoMm) finas += 1; continue; }
    rellenar(px, W, H, segmentos(t.pasos, aPx).map((s) => s.map((v) => v + M)), t.regla === 'evenodd');
  }
  if (finas) return 1; // una línea con grosor declarado: se sabe exacto
  const total = px.reduce((s, v) => s + v, 0);
  if (!total) return 0;
  // Lo grueso = lo que cubre un disco de ese diámetro sin salirse de la tinta.
  const r = (finoMm * pxPorMm) / 2;
  const LEJOS = 1e12;
  const adentro = distancias(Float64Array.from(px, (v) => (v ? LEJOS : 0)), W, H);
  const cubre = distancias(Float64Array.from(adentro, (d) => (d >= r * r ? 0 : LEJOS)), W, H);
  let sueltos = 0;
  for (let i = 0; i < px.length; i++) if (px[i] && cubre[i] > r * r) sueltos += 1;
  return sueltos / total;
}

/**
 * Prepara un archivo de la carpeta. Lanza lo mismo que leerDibujoSvg si no sirve.
 * → { svg, ancho, alto, avisos } con el SVG ya en negro puro y las medidas en mm.
 */
export function prepararDibujo(texto, { ladoMm = 7 } = {}) {
  const d = leerDibujoSvg(texto);
  const avisos = [...d.avisos];
  const fina = parteFina(d, { ladoMm });
  if (fina > PARTE_FINA) avisos.push(`Tiene trazos muy finos: a ${String(ladoMm).replace('.', ',')} mm, ${Math.round(fina * 100)} % de la tinta mide menos de ${String(TRAZO_FINO_MM).replace('.', ',')} mm y puede no salir en el sello.`);
  return { svg: svgLimpio(d), ancho: Number(n3(d.ancho_mm)), alto: Number(n3(d.alto_mm)), avisos };
}
