// Quita-fondo con PNG transparente: el contorno negro del dibujo NO es fondo.
// Corre con: node src/lib/__tests__/solidBgTransparent.test.mjs
import { applySolidBgRemoval, detectBorderColor, hasRealTransparency } from '../contour/solidBgRemoval.js';

let pass = 0, fail = 0;
const ok = (c, n) => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}`); }
};

const NEGRO = [0, 0, 0], BLANCO = [255, 255, 255], AMARILLO = [250, 210, 40], ROJO = [220, 40, 40];

// Disco con contorno negro (de `aro` px) y relleno de color, con un "ojo" negro
// adentro. Fuera del disco: `fondo` (null = transparente con RGB 0,0,0, como
// lo devuelve getImageData de un PNG sin fondo).
function sticker(W, H, r, aro, relleno, fondo) {
  const d = new Uint8ClampedArray(W * H * 4);
  const cx = (W - 1) / 2, cy = (H - 1) / 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, dist = Math.hypot(x - cx, y - cy);
    let c = null;
    if (dist <= r - aro) c = Math.hypot(x - cx, y - (cy - r / 3)) <= r / 5 ? NEGRO : relleno;
    else if (dist <= r) c = NEGRO;
    else c = fondo;
    if (c) { d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; }
  }
  return { d, cx, cy };
}
const alpha = (d, W, x, y) => d[(Math.round(y) * W + Math.round(x)) * 4 + 3];

console.log('\n1) PNG transparente con contorno negro');
{
  const W = 120, H = 120, r = 45, aro = 5;
  const { d, cx, cy } = sticker(W, H, r, aro, AMARILLO, null);
  const bg = applySolidBgRemoval(d, W, H, { tolerance: 32, detectHoles: true, defringe: true });
  ok(bg === null, 'usa la transparencia como silueta (no busca color de fondo)');
  ok(alpha(d, W, cx + r - 2, cy) === 255, 'el contorno negro queda (no es fondo)');
  ok(alpha(d, W, cx + r - 0.5, cy) === 255, 'el borde de afuera del contorno queda (sin defringe)');
  ok(alpha(d, W, cx, cy - r / 3) === 255, 'el ojo negro de adentro queda (no es un hueco)');
  ok(alpha(d, W, cx, cy + r / 3) === 255, 'el relleno queda');
  ok(alpha(d, W, 2, 2) === 0, 'afuera sigue transparente');
}

console.log('\n2) PNG transparente con el contorno negro tocando el borde');
{
  const W = 100, H = 100, r = 50, aro = 6;
  const { d, cx, cy } = sticker(W, H, r, aro, BLANCO, null);
  ok(hasRealTransparency(d, W, H), 'detecta que la imagen trae transparencia');
  applySolidBgRemoval(d, W, H, { tolerance: 32, detectHoles: true, defringe: true });
  ok(alpha(d, W, 0, cy) === 255 && alpha(d, W, cx, 0) === 255, 'el contorno que toca el borde queda');
  ok(alpha(d, W, cx + r - 3, cy) === 255, 'el contorno queda entero');
  ok(alpha(d, W, cx, cy - r / 3) === 255, 'el ojo negro queda');
  ok(alpha(d, W, 1, 1) === 0, 'las esquinas siguen transparentes');
}

console.log('\n3) Color de borde: lo transparente no vota');
{
  const W = 50, H = 50;
  const d = new Uint8ClampedArray(W * H * 4); // todo transparente, RGB 0
  for (let x = 10; x < 20; x++) { const i = x * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = 255; }
  const c = detectBorderColor(d, W, H);
  ok(c.r === 255 && c.g === 255 && c.b === 255, 'gana el blanco opaco, no el negro del vacío');
}

console.log('\n4) Sticker opaco sobre fondo BLANCO (como antes)');
{
  const W = 120, H = 120, r = 40, aro = 4;
  const { d, cx, cy } = sticker(W, H, r, aro, ROJO, BLANCO);
  ok(!hasRealTransparency(d, W, H), 'imagen opaca: no se toma como transparente');
  const bg = applySolidBgRemoval(d, W, H, { tolerance: 32, detectHoles: true, defringe: true });
  ok(bg && bg.r === 255 && bg.g === 255 && bg.b === 255, 'detecta fondo blanco');
  ok(alpha(d, W, 2, 2) === 0 && alpha(d, W, cx + r + 5, cy) === 0, 'saca el fondo blanco');
  ok(alpha(d, W, cx + r - 2, cy) === 255, 'el contorno negro queda');
  ok(alpha(d, W, cx, cy + r / 3) === 255, 'el relleno rojo queda');
}

console.log('\n5) Sticker opaco sobre fondo NEGRO (como antes)');
{
  const W = 120, H = 120, r = 40;
  // Disco blanco con relleno rojo, sin aro negro (aro = 0 → el "contorno" es el fondo).
  const d = new Uint8ClampedArray(W * H * 4);
  const cx = (W - 1) / 2, cy = (H - 1) / 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, dist = Math.hypot(x - cx, y - cy);
    const c = dist <= r - 4 ? ROJO : dist <= r ? BLANCO : NEGRO;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  const bg = applySolidBgRemoval(d, W, H, { tolerance: 32, detectHoles: true, defringe: true });
  ok(bg && bg.r === 0 && bg.g === 0 && bg.b === 0, 'detecta fondo negro');
  ok(alpha(d, W, 2, 2) === 0 && alpha(d, W, cx + r + 5, cy) === 0, 'saca el fondo negro');
  ok(alpha(d, W, cx + r - 2, cy) === 255, 'el aro blanco queda');
  ok(alpha(d, W, cx, cy) === 255, 'el relleno rojo queda');
}

console.log(`\nsolidBgTransparent: ${pass} OK, ${fail} fallas`);
if (fail) process.exit(1);
