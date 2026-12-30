// Encuentra SOLO el recuadro del nombre en el arte de un rótulo, mirando la
// imagen (sin internet y sin IA). Lo usa "Cargar carpeta" de Rótulos escolares:
// Mariano tenía 91 modelos × 3 tamaños para marcar a mano (12/2026).
//
// Qué busca, en este orden:
//   1. Un RECUADRO YA PINTADO en el arte (blanco o de color): una zona lisa con
//      forma de rectángulo. Se toma ese recuadro.
//   2. Si no hay, la ZONA LIBRE más grande (fondo liso al lado del dibujo).
//   3. Si el arte es todo un fondo suave (acuarela, sin bordes marcados), todo
//      el rótulo.
//   4. Si no hay lugar, una franja por defecto y queda marcado "para revisar".
//
// Todo es matemática sobre píxeles (funciones puras): se prueba con node. La
// parte de lienzo (leer el archivo, girarlo, agregarle sangrado) está en
// prepararArte.js.
//
// La imagen que recibe es la "de trabajo": el arte ya encuadrado como lo imprime
// la app (corte + 1 mm de sangrado por lado), a PPM píxeles por mm, sobre blanco.
// La caja que devuelve está en mm, relativa al CORTE, como la guarda el catálogo.

import { CLAVES_TAMANO, PPM, SANGRADO_MM, TAMANOS } from './medidasRotulo.js';
import { medirPlaca } from './placa.js';

export { CLAVES_TAMANO, PPM, SANGRADO_MM, TAMANOS };
const Q = 2; // la búsqueda de rectángulos va a PPM / Q (celdas de 0,2 mm)

// Un recuadro YA PINTADO en el arte manda: el nombre va ahí aunque esté más
// cerca del borde que la zona segura. Solo se le deja este margen al corte.
const MARGEN_PINTADO = 1.2;
// Margen de la zona segura (mm desde el corte) y alto mínimo de un recuadro.
const MARGEN = { grande: [2, 2], intermedio: [2, 2], chico: [2, 1.1] };
const ALTO_MIN = { grande: 4.5, intermedio: 2.5, chico: 2 };
// Sin lugar claro: donde Mariano los puso a mano (franja de abajo; en el chico,
// la parte derecha porque el dibujo va a la izquierda).
const POR_DEFECTO = {
  grande: { x: 2.8, y: 28, w: 54.4, h: 9 },
  intermedio: { x: 2.6, y: 13.4, w: 34.8, h: 4.6 },
  chico: { x: 8.6, y: 1.4, w: 29.2, h: 4.2 },
};

const r2 = (n) => Math.round(n * 100) / 100;

// Tamaño en px de la imagen de trabajo de un tamaño.
export function medidaDeTrabajo(key) {
  const t = TAMANOS[key];
  return { W: Math.round((t.cutW + 2 * SANGRADO_MM) * PPM), H: Math.round((t.cutH + 2 * SANGRADO_MM) * PPM) };
}

// ¿Qué forma tiene la imagen respecto del rótulo?
//   sinSangrado: mide como el CORTE (le falta el milímetro de sangrado)
//   rara: no se parece ni al corte ni al corte con sangrado
export function formaDeImagen(w, h, key) {
  const t = TAMANOS[key];
  const r = w / h;
  const dCorte = Math.abs(r / (t.cutW / t.cutH) - 1);
  const dArte = Math.abs(r / ((t.cutW + 2 * SANGRADO_MM) / (t.cutH + 2 * SANGRADO_MM)) - 1);
  return { sinSangrado: dCorte < dArte, rara: Math.min(dCorte, dArte) > 0.04, vertical: h > w };
}

// ---------- piezas de imagen ----------

// Desenfoque 3×3 ([1 2 1]/4 en cada eje) de los 3 colores → Float32Array (W*H*3).
function suavizar(rgba, W, H) {
  const n = W * H;
  const tmp = new Float32Array(n * 3);
  const out = new Float32Array(n * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const a = y * W + (x > 0 ? x - 1 : 0);
      const b = y * W + (x < W - 1 ? x + 1 : W - 1);
      for (let c = 0; c < 3; c++) {
        tmp[i * 3 + c] = (rgba[a * 4 + c] + 2 * rgba[i * 4 + c] + rgba[b * 4 + c]) / 4;
      }
    }
  }
  for (let y = 0; y < H; y++) {
    const ya = (y > 0 ? y - 1 : 0) * W;
    const yb = (y < H - 1 ? y + 1 : H - 1) * W;
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      for (let c = 0; c < 3; c++) {
        out[i * 3 + c] = (tmp[(ya + x) * 3 + c] + 2 * tmp[i * 3 + c] + tmp[(yb + x) * 3 + c]) / 4;
      }
    }
  }
  return out;
}

// Fuerza del borde en cada píxel (Sobel, el color que más cambia), en "saltos
// de color por píxel" (0-255).
function bordes(f, W, H) {
  const mag = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const y0 = (y > 0 ? y - 1 : 0) * W;
    const y1 = y * W;
    const y2 = (y < H - 1 ? y + 1 : H - 1) * W;
    for (let x = 0; x < W; x++) {
      const x0 = x > 0 ? x - 1 : 0;
      const x2 = x < W - 1 ? x + 1 : W - 1;
      let m = 0;
      for (let c = 0; c < 3; c++) {
        const a = f[(y0 + x0) * 3 + c]; const b = f[(y0 + x) * 3 + c]; const d = f[(y0 + x2) * 3 + c];
        const e = f[(y1 + x0) * 3 + c]; const g = f[(y1 + x2) * 3 + c];
        const h = f[(y2 + x0) * 3 + c]; const k = f[(y2 + x) * 3 + c]; const l = f[(y2 + x2) * 3 + c];
        const gx = (d + 2 * g + l) - (a + 2 * e + h);
        const gy = (h + 2 * k + l) - (a + 2 * b + d);
        const v = gx * gx + gy * gy;
        if (v > m) m = v;
      }
      mag[y1 + x] = Math.sqrt(m) / 4;
    }
  }
  return mag;
}

// Valor por debajo del cual queda la fracción `p` de los datos (0-255).
function percentil(mag, p) {
  const CAJAS = 1024;
  const h = new Uint32Array(CAJAS);
  for (let i = 0; i < mag.length; i++) {
    const k = Math.min(CAJAS - 1, Math.floor(mag[i] * 4));
    h[k] += 1;
  }
  const tope = mag.length * p;
  let ac = 0;
  for (let k = 0; k < CAJAS; k++) {
    ac += h[k];
    if (ac >= tope) return k / 4;
  }
  return 255;
}

// Saca las motas sueltas (grupos de menos de `min` píxeles, vecindad de 8).
function quitarMotas(m, W, H, min) {
  const visto = new Uint8Array(W * H);
  const pila = new Int32Array(W * H);
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || visto[s]) continue;
    let n = 0; let tope = 0;
    pila[tope++] = s; visto[s] = 1;
    while (n < tope) {
      const i = pila[n++];
      const x = i % W; const y = (i - x) / W;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy; if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx; if (xx < 0 || xx >= W) continue;
          const j = yy * W + xx;
          if (m[j] && !visto[j]) { visto[j] = 1; pila[tope++] = j; }
        }
      }
    }
    if (tope < min) for (let k = 0; k < tope; k++) m[pila[k]] = 0;
  }
}

// Engrosa la máscara con una "elipse" de 5×5 (la de OpenCV: cruz de 5 + bloque 3×5).
function engrosar(m, W, H) {
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!m[y * W + x]) continue;
      for (let dy = -2; dy <= 2; dy++) {
        const yy = y + dy; if (yy < 0 || yy >= H) continue;
        const ancho = (dy === -2 || dy === 2) ? 0 : 2;
        for (let dx = -ancho; dx <= ancho; dx++) {
          const xx = x + dx; if (xx < 0 || xx >= W) continue;
          out[yy * W + xx] = 1;
        }
      }
    }
  }
  return out;
}

// Rectángulo más grande que entra TODO dentro de la máscara (histograma + pila).
// Devuelve { area, x, y, w, h } en celdas.
export function mayorRectangulo(mask, W, H) {
  const alto = new Int32Array(W + 1);
  const pilaX = new Int32Array(W + 2);
  const pilaH = new Int32Array(W + 2);
  let mejor = { area: 0, x: 0, y: 0, w: 0, h: 0 };
  for (let y = 0; y < H; y++) {
    const fila = y * W;
    for (let x = 0; x < W; x++) alto[x] = mask[fila + x] ? alto[x] + 1 : 0;
    alto[W] = 0;
    let n = 0;
    for (let x = 0; x <= W; x++) {
      const hh = alto[x];
      let ini = x;
      while (n > 0 && pilaH[n - 1] >= hh) {
        n -= 1;
        const ix = pilaX[n]; const ih = pilaH[n];
        const area = ih * (x - ix);
        if (area > mejor.area) mejor = { area, x: ix, y: y - ih + 1, w: x - ix, h: ih };
        ini = ix;
      }
      pilaX[n] = ini; pilaH[n] = hh; n += 1;
    }
  }
  return mejor;
}

// ---------- el buscador ----------

// Analiza una imagen de trabajo (rgba, W×H a PPM, con el sangrado incluido) de un
// rótulo de cw×ch mm. `p` = { cw, ch, mx, my, minH, defecto }.
// Devuelve { tipo, confianza, incluye, x, y, w, h, fuerte }.
//   tipo: 'recuadro' (ya pintado) | 'libre' (zona libre) | 'suave' | 'nada'
export function analizarImagen(rgba, W, H, p) {
  const { cw, ch, mx, my } = p;
  const f = suavizar(rgba, W, H);
  const mag = bordes(f, W, H);
  const fuerte = percentil(mag, 0.995);
  const borde = new Uint8Array(W * H);
  for (let i = 0; i < mag.length; i++) borde[i] = mag[i] > 6 ? 1 : 0;
  quitarMotas(borde, W, H, 5);
  const ocupado = engrosar(borde, W, H);

  // Zona segura, en px. Y la "amplia", para un recuadro ya pintado en el arte.
  const sx0 = Math.round((SANGRADO_MM + mx) * PPM); const sx1 = Math.round((SANGRADO_MM + cw - mx) * PPM);
  const sy0 = Math.round((SANGRADO_MM + my) * PPM); const sy1 = Math.round((SANGRADO_MM + ch - my) * PPM);
  const ax = Math.min(mx, MARGEN_PINTADO); const ay = Math.min(my, MARGEN_PINTADO);
  const ax0 = Math.round((SANGRADO_MM + ax) * PPM); const ax1 = Math.round((SANGRADO_MM + cw - ax) * PPM);
  const ay0 = Math.round((SANGRADO_MM + ay) * PPM); const ay1 = Math.round((SANGRADO_MM + ch - ay) * PPM);

  // Celdas de Q×Q: calma solo si todos sus píxeles lo son.
  const Wq = Math.floor(W / Q); const Hq = Math.floor(H / Q); const nq = Wq * Hq;
  const calma = new Uint8Array(nq); const segura = new Uint8Array(nq); const amplia = new Uint8Array(nq);
  const color = new Float32Array(nq * 3);
  for (let j = 0; j < Hq; j++) {
    for (let i = 0; i < Wq; i++) {
      let libre = 1; let r = 0; let g = 0; let b = 0;
      for (let dy = 0; dy < Q; dy++) {
        for (let dx = 0; dx < Q; dx++) {
          const k = (j * Q + dy) * W + (i * Q + dx);
          if (ocupado[k]) libre = 0;
          r += rgba[k * 4]; g += rgba[k * 4 + 1]; b += rgba[k * 4 + 2];
        }
      }
      const c = j * Wq + i;
      calma[c] = libre;
      color[c * 3] = r / (Q * Q); color[c * 3 + 1] = g / (Q * Q); color[c * 3 + 2] = b / (Q * Q);
      segura[c] = (i * Q >= sx0 && i * Q + Q <= sx1 && j * Q >= sy0 && j * Q + Q <= sy1) ? 1 : 0;
      amplia[c] = (i * Q >= ax0 && i * Q + Q <= ax1 && j * Q >= ay0 && j * Q + Q <= ay1) ? 1 : 0;
    }
  }

  // Zonas lisas (grupos de celdas calmas, vecindad de 4).
  const etiqueta = new Int32Array(nq);
  const pila = new Int32Array(nq);
  const zonas = [];
  for (let s = 0; s < nq; s++) {
    if (!calma[s] || etiqueta[s]) continue;
    const id = zonas.length + 1;
    let n = 0; let tope = 0; let toca = false; let r = 0; let g = 0; let b = 0;
    pila[tope++] = s; etiqueta[s] = id;
    while (n < tope) {
      const c = pila[n++];
      const x = c % Wq; const y = (c - x) / Wq;
      if (x === 0 || y === 0 || x === Wq - 1 || y === Hq - 1) toca = true;
      r += color[c * 3]; g += color[c * 3 + 1]; b += color[c * 3 + 2];
      if (x > 0 && calma[c - 1] && !etiqueta[c - 1]) { etiqueta[c - 1] = id; pila[tope++] = c - 1; }
      if (x < Wq - 1 && calma[c + 1] && !etiqueta[c + 1]) { etiqueta[c + 1] = id; pila[tope++] = c + 1; }
      if (y > 0 && calma[c - Wq] && !etiqueta[c - Wq]) { etiqueta[c - Wq] = id; pila[tope++] = c - Wq; }
      if (y < Hq - 1 && calma[c + Wq] && !etiqueta[c + Wq]) { etiqueta[c + Wq] = id; pila[tope++] = c + Wq; }
    }
    zonas.push({ id, area: tope, toca, r: r / tope, g: g / tope, b: b / tope });
  }

  const cel = PPM / Q; // celdas por mm
  const areaCorte = cw * ch * cel * cel;
  const cands = [];
  const entera = new Uint8Array(nq); const enZona = new Uint8Array(nq);
  const enMm = (r) => ({ area: r.area, x: r.x / cel - SANGRADO_MM, y: r.y / cel - SANGRADO_MM, w: r.w / cel, h: r.h / cel });
  for (const z of zonas.sort((a, b) => b.area - a.area).slice(0, 8)) {
    if (z.area < 0.03 * areaCorte) continue;
    for (let c = 0; c < nq; c++) entera[c] = etiqueta[c] === z.id ? 1 : 0;
    const total = mayorRectangulo(entera, Wq, Hq); // la forma de la zona entera
    const min = Math.min(z.r, z.g, z.b); const max = Math.max(z.r, z.g, z.b);
    const blanco = min >= 236 && max - min <= 14;
    const caja = total.area / z.area >= 0.78; // la zona ES un rectángulo (un recuadro)
    // Recuadro ya pintado: liso, con forma de rectángulo, y blanco o encerrado.
    const pintado = caja && (blanco || !z.toca);
    const zona = pintado ? amplia : segura;
    for (let c = 0; c < nq; c++) enZona[c] = entera[c] && zona[c] ? 1 : 0;
    const rect = mayorRectangulo(enZona, Wq, Hq); // lo que entra en su zona
    if (rect.area === 0) continue;
    cands.push({ ...enMm(rect), toca: z.toca, blanco, pintado });
  }

  const sirven = cands.filter((c) => c.h >= p.minH && c.w >= 0.25 * cw);
  if (fuerte < 22) {
    // Arte sin bordes marcados (fondo de acuarela): el nombre va en todo el rótulo.
    return { tipo: 'suave', confianza: 'media', incluye: false, x: mx, y: my, w: r2(cw - 2 * mx), h: r2(ch - 2 * my), fuerte };
  }
  const pintados = sirven.filter((c) => c.pintado);
  let res = null; let achicar = 0.3; let bx = mx; let by = my;
  if (pintados.length) {
    const m = pintados.reduce((a, c) => ((c.blanco === a.blanco ? c.area > a.area : c.blanco) ? c : a));
    res = { ...m, tipo: 'recuadro', incluye: true, confianza: (m.blanco && !m.toca) ? 'alta' : 'media' };
    achicar = p.chico ? 0.1 : 0.3; bx = ax; by = ay;
  } else if (sirven.length) {
    const m = sirven.reduce((a, c) => (c.area > a.area ? c : a));
    res = { ...m, tipo: 'libre', incluye: false, confianza: (m.w * m.h) / (cw * ch) >= 0.18 ? 'media' : 'baja' };
  }
  if (!res) return { tipo: 'nada', confianza: 'baja', incluye: false, ...p.defecto, fuerte };

  // Un respiro chico y nunca fuera de su zona.
  let x = res.x + achicar; let y = res.y + achicar;
  const x2 = Math.min(x + res.w - 2 * achicar, cw - bx); const y2 = Math.min(y + res.h - 2 * achicar, ch - by);
  x = Math.max(x, bx); y = Math.max(y, by);
  return { tipo: res.tipo, confianza: res.confianza, incluye: res.incluye, x: r2(x), y: r2(y), w: r2(x2 - x), h: r2(y2 - y), fuerte };
}

// Gira la imagen de trabajo (apaisada) a como era el arte VERTICAL original.
//   'izq': el arte se giró a la izquierda (la parte de arriba quedó a la izquierda)
//   'der': se giró a la derecha (la parte de arriba quedó a la derecha)
function aVertical(rgba, W, H, vertical) {
  const out = new Uint8ClampedArray(W * H * 4); // mide H de ancho × W de alto
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < H; x++) {
      const sx = vertical === 'izq' ? y : W - 1 - y;
      const sy = vertical === 'izq' ? H - 1 - x : x;
      const s = (sy * W + sx) * 4; const d = (y * H + x) * 4;
      out[d] = rgba[s]; out[d + 1] = rgba[s + 1]; out[d + 2] = rgba[s + 2]; out[d + 3] = rgba[s + 3];
    }
  }
  return out;
}

// Busca el recuadro del nombre en la imagen de trabajo de un tamaño.
// `vertical` ('izq' | 'der' | null): el arte era vertical y se giró para entrar
// en el rótulo; el nombre se busca con el arte parado y la caja vuelve girada.
// Devuelve { textBox:{x,y,w,h,rotation}, tipo, confianza, incluyeRecuadro, cajaBuscador, placa }.
//   Si el arte trae la placa pintada, el lugar del nombre es la placa ENTERA (placa.js,
//   contrato §16.6) y no el rectángulo que entró en la grilla del buscador, que queda
//   más de medio milímetro adentro por lado (con eso la letra salía muy chica).
//   cajaBuscador = la caja sin ese ajuste: la que ponían las versiones de antes.
//   placa        = lo que midió medirPlaca, o null (cuando no hay placa).
export function detectarRecuadro(rgba, W, H, key, { vertical = null } = {}) {
  const r = buscarRecuadro(rgba, W, H, key, { vertical });
  const placa = r.tipo === 'recuadro' ? medirPlaca(rgba, W, H, key, r.textBox) : null;
  const llena = placa?.clase === 'placa' ? placa.textBox : null;
  return { ...r, cajaBuscador: r.textBox, textBox: llena || r.textBox, placa };
}
function buscarRecuadro(rgba, W, H, key, { vertical }) {
  const t = TAMANOS[key];
  const [mx, my] = MARGEN[key];
  const minH = ALTO_MIN[key];
  if (!vertical) {
    const r = analizarImagen(rgba, W, H, { cw: t.cutW, ch: t.cutH, mx, my, minH, chico: key === 'chico', defecto: POR_DEFECTO[key] });
    return { textBox: { x: r.x, y: r.y, w: r.w, h: r.h, rotation: 0 }, tipo: r.tipo, confianza: r.confianza, incluyeRecuadro: r.incluye };
  }
  // Rótulo parado: ancho = alto del corte, alto = ancho del corte.
  const cw = t.cutH; const ch = t.cutW;
  const altoDef = Math.min(POR_DEFECTO[key].h, ch * 0.3);
  const defecto = { x: 2.8, y: r2(ch - altoDef - 3), w: r2(cw - 5.6), h: altoDef };
  const r = analizarImagen(aVertical(rgba, W, H, vertical), H, W, { cw, ch, mx: my, my: mx, minH, chico: false, defecto });
  const cx = r.x + r.w / 2; const cy = r.y + r.h / 2;
  // Centro de la caja en el rótulo apaisado; la caja queda girada 90°.
  const centro = vertical === 'izq' ? { x: cy, y: cw - cx } : { x: ch - cy, y: cx };
  return {
    textBox: { x: r2(centro.x - r.w / 2), y: r2(centro.y - r.h / 2), w: r.w, h: r.h, rotation: vertical === 'izq' ? -90 : 90 },
    tipo: r.tipo, confianza: r.confianza, incluyeRecuadro: r.incluye,
  };
}

// ---------- ¿el recuadro de antes sigue cayendo bien en el dibujo nuevo? ----------
//
// Al volver a cargar un modelo que ya estaba, el recuadro que Mariano puso a
// mano se conserva. Salvo que el dibujo haya cambiado justo ahí: entonces la
// pantalla muestra el de antes y el detectado, y él elige.
//
// Medido con el respaldo del 29/12/2026 (7 modelos) contra la carpeta nueva,
// bajo el recuadro de antes:
//   mismo dibujo vuelto a exportar → color cambia 0 a 7,7 y el dibujo no crece;
//   dibujo cambiado (50, 15, 23 grande) → color 17 a 42;
//   arte de OTRO modelo → color 19 a 194 (salvo fondos igual de lisos).

// Mapa chico del arte: por cada milímetro, cuánto dibujo hay (0-255) y su color.
// `rgba` es la imagen de trabajo (W×H a PPM, con el sangrado).
export function mapaDeArte(rgba, W, H) {
  const mag = bordes(suavizar(rgba, W, H), W, H);
  const borde = new Uint8Array(W * H);
  for (let i = 0; i < mag.length; i++) borde[i] = mag[i] > 6 ? 1 : 0;
  quitarMotas(borde, W, H, 5);
  const ocupado = engrosar(borde, W, H);
  const nx = Math.floor(W / PPM); const ny = Math.floor(H / PPM);
  const dibujo = new Uint8Array(nx * ny); const color = new Uint8Array(nx * ny * 3);
  const n = PPM * PPM;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      let o = 0; let r = 0; let g = 0; let b = 0;
      for (let dy = 0; dy < PPM; dy++) {
        for (let dx = 0; dx < PPM; dx++) {
          const k = (j * PPM + dy) * W + (i * PPM + dx);
          o += ocupado[k]; r += rgba[k * 4]; g += rgba[k * 4 + 1]; b += rgba[k * 4 + 2];
        }
      }
      const c = j * nx + i;
      dibujo[c] = Math.round((o / n) * 255);
      color[c * 3] = Math.round(r / n); color[c * 3 + 1] = Math.round(g / n); color[c * 3 + 2] = Math.round(b / n);
    }
  }
  return { nx, ny, dibujo, color };
}

// Lo que hay bajo una caja (mm, relativa al corte) en el arte de antes y en el
// de ahora. Se le saca medio milímetro de borde a la caja (el filo del recuadro
// pintado no cuenta). → { dibujoAntes, dibujoAhora, color } o null si no se
// puede medir (caja sin lugar, mapas de distinto tamaño).
//   dibujoAntes / dibujoAhora: parte de la caja tapada por dibujo (0 a 1)
//   color: cuánto cambió el color, en promedio (0 a 255)
export function medirBajoCaja(antes, ahora, caja, borde = 0.5) {
  if (!antes || !ahora || !caja || antes.nx !== ahora.nx || antes.ny !== ahora.ny) return null;
  const girada = Math.abs(Math.round(caja.rotation || 0)) % 180 === 90;
  const w = girada ? caja.h : caja.w; const h = girada ? caja.w : caja.h;
  const cx = caja.x + caja.w / 2; const cy = caja.y + caja.h / 2;
  // En milímetros de la imagen de trabajo (el corte empieza en SANGRADO_MM).
  const x0 = Math.max(0, cx - w / 2 + borde + SANGRADO_MM); const x1 = Math.min(antes.nx, cx + w / 2 - borde + SANGRADO_MM);
  const y0 = Math.max(0, cy - h / 2 + borde + SANGRADO_MM); const y1 = Math.min(antes.ny, cy + h / 2 - borde + SANGRADO_MM);
  if (!(x1 > x0) || !(y1 > y0)) return null;
  let peso = 0; let da = 0; let dn = 0; let col = 0;
  for (let j = Math.floor(y0); j < Math.ceil(y1); j++) {
    const py = Math.min(y1, j + 1) - Math.max(y0, j);
    if (py <= 0) continue;
    for (let i = Math.floor(x0); i < Math.ceil(x1); i++) {
      const p = (Math.min(x1, i + 1) - Math.max(x0, i)) * py;
      if (p <= 0) continue;
      const c = j * antes.nx + i;
      peso += p;
      da += p * antes.dibujo[c]; dn += p * ahora.dibujo[c];
      col += p * (Math.abs(antes.color[c * 3] - ahora.color[c * 3])
        + Math.abs(antes.color[c * 3 + 1] - ahora.color[c * 3 + 1])
        + Math.abs(antes.color[c * 3 + 2] - ahora.color[c * 3 + 2])) / 3;
    }
  }
  if (!(peso > 0)) return null;
  return { dibujoAntes: r2(da / peso / 255), dibujoAhora: r2(dn / peso / 255), color: r2(col / peso) };
}

// Desde cuánto cambio se le pregunta al operador (ver las medidas de arriba).
export const CAMBIO_DE_COLOR = 12; // de 0 a 255
export const MAS_DIBUJO = 0.08; // 8 % más de la caja tapada por dibujo

// ¿El recuadro de antes sigue cayendo en un lugar razonable? `medida` = lo que
// devolvió medirBajoCaja. Sin medida (no se pudo comparar) → no: se pregunta.
export function cajaCaeBien(medida) {
  return !!medida && medida.color < CAMBIO_DE_COLOR && (medida.dibujoAhora - medida.dibujoAntes) < MAS_DIBUJO;
}

// ---------- ¿es el mismo dibujo? ----------

// Firma chica del arte (16×10 colores promedio de la zona del corte), para
// reconocer un modelo ya cargado aunque venga con otro número o re-exportado.
export function firmaDeArte(rgba, W, H) {
  const NX = 16; const NY = 10;
  const b = Math.round(SANGRADO_MM * PPM);
  const w = W - 2 * b; const h = H - 2 * b;
  const out = new Array(NX * NY * 3).fill(0);
  for (let j = 0; j < NY; j++) {
    const y0 = b + Math.floor((j * h) / NY); const y1 = b + Math.floor(((j + 1) * h) / NY);
    for (let i = 0; i < NX; i++) {
      const x0 = b + Math.floor((i * w) / NX); const x1 = b + Math.floor(((i + 1) * w) / NX);
      let r = 0; let g = 0; let bl = 0; let n = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) { const k = (y * W + x) * 4; r += rgba[k]; g += rgba[k + 1]; bl += rgba[k + 2]; n += 1; }
      }
      const o = (j * NX + i) * 3;
      out[o] = Math.round(r / n); out[o + 1] = Math.round(g / n); out[o + 2] = Math.round(bl / n);
    }
  }
  return out;
}

export function distanciaFirmas(a, b) {
  if (!a || !b || a.length !== b.length || a.length === 0) return Infinity;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

// Empareja los modelos YA CARGADOS con los que vienen en la carpeta, para que el
// que es el mismo dibujo conserve su identidad (la web y los pedidos lo nombran
// por ese id). Reglas, medidas con el catálogo real del 28/12/2026:
//   - mismo número y dibujo parecido (diferencia < 30) → es el mismo;
//   - otro número pero dibujo casi idéntico (< 10) → es el mismo, renumerado
//     (el "86" viejo es el "92" de la carpeta nueva).
// Dos modelos distintos de la carpeta nunca bajaron de 14.
//   viejos: [{ id, nombre, firma }]   nuevos: [{ numero, firma }]
// Devuelve Map(numero → id). Cada id se usa una sola vez.
export function emparejarModelos(viejos, nuevos) {
  const pares = [];
  for (const v of viejos || []) {
    for (const n of nuevos || []) {
      const d = distanciaFirmas(v.firma, n.firma);
      const mismoNumero = String(v.nombre).trim() === String(n.numero).trim();
      if (d < (mismoNumero ? 30 : 10)) pares.push({ d, id: v.id, numero: n.numero });
    }
  }
  pares.sort((a, b) => a.d - b.d);
  const porNumero = new Map(); const usados = new Set();
  for (const par of pares) {
    if (usados.has(par.id) || porNumero.has(par.numero)) continue;
    porNumero.set(par.numero, par.id); usados.add(par.id);
  }
  return porNumero;
}

// El modelo entero: ¿el arte ya trae el recuadro? Sí cuando en la mayoría de sus
// tamaños se encontró un recuadro pintado.
export function arteIncluyeRecuadroDe(porTamano) {
  const vistos = CLAVES_TAMANO.map((k) => porTamano?.[k]).filter(Boolean);
  if (vistos.length === 0) return false;
  const si = vistos.filter((s) => s.tipo === 'recuadro').length;
  return si * 2 > vistos.length;
}

// ¿Hay que mirarlo? Motivos en palabras, o lista vacía si quedó listo.
export function motivosParaRevisar(porTamano) {
  const motivos = [];
  const nombres = { grande: 'grande', intermedio: 'mediano', chico: 'chico' };
  for (const k of CLAVES_TAMANO) {
    const s = porTamano?.[k];
    if (!s) { motivos.push(`falta el ${nombres[k]}`); continue; }
    if (s.notas?.rara) motivos.push(`el ${nombres[k]} no tiene la forma del rótulo`);
    if (s.confianza === 'baja') motivos.push(`${nombres[k]}: no encontré un lugar claro para el nombre`);
  }
  return motivos;
}
