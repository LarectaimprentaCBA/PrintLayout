// Suavizado de la línea de corte por contorno: las esquinas no se comen.
// Corre con: npm run test:suavizado-contorno
import { contourWorkingDim } from '../contour/solidBgRemoval.js';
import { mergeContours, rectIfRect, CLIPPER_SCALE as S } from '../contour/offset.js';

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const P = (pts) => pts.map(([x, y]) => ({ X: Math.round(x * S), Y: Math.round(y * S) }));
const mm = (r) => r.map((p) => [p.X / S, p.Y / S]);
const area = (r) => {
  let a = 0;
  for (let i = 0; i < r.length; i++) { const q = r[(i + 1) % r.length]; a += r[i][0] * q[1] - q[0] * r[i][1]; }
  return Math.abs(a / 2);
};
const alSegmento = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
// Lo más lejos que queda un vértice de `de` de la línea `a`.
const lejos = (de, a) => Math.max(...de.map((p) => Math.min(...a.map((q, i) => alSegmento(p, q, a[(i + 1) % a.length])))));

console.log('\n1) Etiqueta rectangular con un punto de más (el caso real: 24,5 × 39,4 mm)');
{
  // Un escalón de un píxel del trazado (0,2 mm) deja 6 puntos clave.
  const e = [[0, 0], [24.5, 0], [24.5, 39.4], [10, 39.4], [10, 39.55], [0, 39.55]];
  const r = mm(mergeContours([P(e)], 0, { simplifyMm: 0.12 })[0]);
  check('sale un rectángulo de 4 puntos', r.length === 4, JSON.stringify(r));
  check('no pierde superficie', area(r) > area(e) * 0.995, `${area(r)} de ${area(e)}`);
  const conCorte = mm(mergeContours([P(e)], -0.3, { simplifyMm: 0.12 })[0]);
  check('con sangrado −0,3 también', conCorte.length === 4 && Math.abs(area(conCorte) - 23.9 * 38.88) < 4, `${conCorte.length} ${area(conCorte)}`);
}

console.log('\n2) Figuras de lados largos que no son un rectángulo derecho');
{
  const casos = {
    'hexágono alargado': [[0, 10], [10, 0], [50, 0], [60, 10], [50, 20], [10, 20]],
    'rectángulo girado, con un punto en un lado': [[0, 0], [20, 5], [40, 10.3], [35, 30], [15, 24.8], [-5, 20]],
    'flecha': [[0, 10], [30, 10], [30, 0], [50, 20], [30, 40], [30, 30], [0, 30]],
  };
  for (const [n, c] of Object.entries(casos)) {
    for (const eps of [0.12, 0.3]) {
      const r = mm(mergeContours([P(c)], 0, { simplifyMm: eps })[0]);
      check(`${n} (suavizado ${eps}): la línea nunca se aparta más que eso`,
        lejos(c, r) <= eps * 1.6 && lejos(r, c) <= eps * 1.6, `${lejos(c, r).toFixed(3)} / ${lejos(r, c).toFixed(3)}`);
    }
  }
}

console.log('\n3) Las curvas siguen saliendo suaves');
{
  const circulo = Array.from({ length: 720 }, (_, i) => [20 + 15 * Math.cos(i * Math.PI / 360), 20 + 15 * Math.sin(i * Math.PI / 360)]);
  const r = mm(mergeContours([P(circulo)], 0, { simplifyMm: 0.12 })[0]);
  check('círculo: redondeado, no facetado', r.length >= 60, String(r.length));
  const radios = r.map(([x, y]) => Math.hypot(x - 20, y - 20));
  check('círculo: el radio no se mueve más que 0,2 mm', Math.min(...radios) > 14.8 && Math.max(...radios) < 15.05, `${Math.min(...radios)} ${Math.max(...radios)}`);
  let giro = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[(i + r.length - 1) % r.length], v = r[i], b = r[(i + 1) % r.length];
    const g = Math.abs(Math.atan2((v[0] - a[0]) * (b[1] - v[1]) - (v[1] - a[1]) * (b[0] - v[0]), (v[0] - a[0]) * (b[0] - v[0]) + (v[1] - a[1]) * (b[1] - v[1])));
    giro = Math.max(giro, g);
  }
  check('círculo: sin ángulos marcados (menos de 10°)', giro < Math.PI / 18, `${(giro * 180 / Math.PI).toFixed(1)}°`);
}

console.log('\n4) Qué cuenta como rectángulo');
{
  const T = 0.18 * S;
  check('uno exacto', rectIfRect(P([[0, 0], [30, 0], [30, 20], [0, 20]]), T)?.length === 4);
  const red = [];
  for (const [cx, cy, a0] of [[28, 2, -90], [28, 18, 0], [2, 18, 90], [2, 2, 180]]) {
    for (let k = 0; k <= 8; k++) { const a = (a0 + k * 11.25) * Math.PI / 180; red.push([cx + 2 * Math.cos(a), cy + 2 * Math.sin(a)]); }
  }
  check('esquinas redondeadas de 2 mm: NO se cuadran', rectIfRect(P(red), T) === null);
  check('un óvalo: no', rectIfRect(P(Array.from({ length: 90 }, (_, i) => [15 + 15 * Math.cos(i * Math.PI / 45), 10 + 10 * Math.sin(i * Math.PI / 45)])), T) === null);
  check('una punta de menos (esquina cortada 3 mm): no', rectIfRect(P([[3, 0], [30, 0], [30, 20], [0, 20], [0, 3]]), T) === null);
  check('una muesca: no', rectIfRect(P([[0, 0], [12, 0], [12, 4], [15, 4], [15, 0], [30, 0], [30, 20], [0, 20]]), T) === null);
  check('un triángulo: no', rectIfRect(P([[0, 0], [30, 0], [0, 20]]), T) === null);
  const alReves = rectIfRect(P([[0, 20], [30, 20], [30, 0], [0, 0]]), T);
  const signo = (r) => Math.sign(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p.X * q.Y - q.X * p.Y; }, 0));
  check('conserva el sentido de giro (huecos)', signo(alReves) === -1 && signo(rectIfRect(P([[0, 0], [30, 0], [30, 20], [0, 20]]), T)) === 1);
}

console.log('\n5) Suavizado en 0: la línea queda tal cual');
{
  const e = [[0, 0], [24.5, 0], [24.5, 39.4], [10, 39.4], [10, 39.55], [0, 39.55]];
  check('mismos 6 puntos', mergeContours([P(e)], 0, { simplifyMm: 0 })[0].length === 6);
}

console.log('\n6) A qué resolución se busca el contorno');
{
  const A4 = { w: 297, h: 210 };
  check('lámina A4: en alta', contourWorkingDim(A4, { width: 3000, height: 2122 }) === 3000);
  check('sticker de 4 cm: como siempre', contourWorkingDim({ w: 40, h: 40 }, { width: 3000, height: 3000 }) === 1400);
  check('foto parada en un casillero acostado: cuenta lo que mide impresa', contourWorkingDim({ w: 297, h: 100 }, { width: 1000, height: 1000 }) === 1400);
  check('sin medidas: como siempre', contourWorkingDim(null, null) === 1400);
}

console.log(`\n${pass} OK, ${fail} con error`);
process.exit(fail ? 1 : 0);
