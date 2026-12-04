// Recortar antes de acomodar: cuentas puras (medidas reales y ajuste del borde).
//   node src/lib/__tests__/packFiles.test.mjs
import {
  sizeFromDpi, scaledSizeMm, croppedName, formatSizeMm, setFileSizeMm, getFileSizeMm, originalOf,
} from '../packFiles.js';
import { tightenRect } from '../imageCropTools.js';

let ok = 0;
let mal = 0;
function check(nombre, cond, extra = '') {
  if (cond) { ok++; } else { mal++; console.log('  FALLA:', nombre, extra); }
}
const cerca = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;

console.log('1) Tamaño real según la resolución del archivo');
{
  const a4 = sizeFromDpi(2480, 3508, { xDpi: 300, yDpi: 300 });
  check('A4 a 300 ppp mide 210 × 297', a4 && cerca(a4.w, 209.97, 0.05) && cerca(a4.h, 297.01, 0.05), JSON.stringify(a4));
  check('72 ppp no dice nada', sizeFromDpi(1241, 1754, { xDpi: 72, yDpi: 72 }) === null);
  check('96 ppp no dice nada', sizeFromDpi(1241, 1754, { xDpi: 96, yDpi: 96 }) === null);
  check('sin resolución → null', sizeFromDpi(100, 100, null) === null);
  check('resolución en cero → null', sizeFromDpi(100, 100, { xDpi: 0, yDpi: 300 }) === null);
  check('sin píxeles → null', sizeFromDpi(0, 100, { xDpi: 300, yDpi: 300 }) === null);
}

console.log('2) Tamaño del recorte');
{
  const mm = scaledSizeMm({ w: 210, h: 297 }, 2480, 3508, 591, 591);
  check('el cuadrado de 591 px de una A4 mide ~50 mm', mm && cerca(mm.w, 50.04, 0.05) && cerca(mm.h, 50.04, 0.05), JSON.stringify(mm));
  check('sin medida de origen → null', scaledSizeMm(null, 100, 100, 50, 50) === null);
  check('medidas en cero → null', scaledSizeMm({ w: 210, h: 297 }, 0, 100, 50, 50) === null);
}

console.log('3) Nombre y texto de la medida');
{
  check('jpg → png', croppedName('Logo Cliente.JPG') === 'Logo Cliente.png');
  check('con puntos en el nombre', croppedName('diseño v2.final.jpeg') === 'diseño v2.final.png');
  check('sin extensión', croppedName('escaneo') === 'escaneo.png');
  check('vacío', croppedName('') === 'imagen.png');
  check('entero sin decimales', formatSizeMm({ w: 50, h: 50.04 }) === '50 × 50 mm', formatSizeMm({ w: 50, h: 50.04 }));
  check('un decimal con coma', formatSizeMm({ w: 70.26, h: 40 }) === '70,3 × 40 mm', formatSizeMm({ w: 70.26, h: 40 }));
  check('sin medida → vacío', formatSizeMm(null) === '');
}

console.log('4) Lo que se anota de cada archivo');
{
  const f = { name: 'a.png' };
  check('sin anotar → null', getFileSizeMm(f) === null);
  setFileSizeMm(f, { w: 210, h: 297 });
  check('anotado', getFileSizeMm(f)?.w === 210 && getFileSizeMm(f)?.h === 297);
  const g = { name: 'b.png' };
  setFileSizeMm(g, { w: 0, h: 10 });
  check('una medida inválida no se anota', getFileSizeMm(g) === null);
  setFileSizeMm(g, null);
  check('null no se anota', getFileSizeMm(g) === null);
  check('un archivo sin recortar no tiene original', originalOf(f) === null);
}

console.log('5) Ajuste fino del borde (píxeles reales)');
{
  // Hoja blanca de 400×300 con un rectángulo de color en x 103..296, y 81..230 (exclusivo).
  const W = 400, H = 300;
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  const X0 = 103, X1 = 297, Y0 = 81, Y1 = 231;
  for (let y = Y0; y < Y1; y++) {
    for (let x = X0; x < X1; x++) {
      const i = (y * W + x) * 4;
      data[i] = 200; data[i + 1] = 30; data[i + 2] = 60;
    }
  }
  const blanco = { r: 255, g: 255, b: 255 };
  const exacto = { x: X0, y: Y0, w: X1 - X0, h: Y1 - Y0 };
  const igual = (r) => r.x === exacto.x && r.y === exacto.y && r.w === exacto.w && r.h === exacto.h;
  // La pasada rápida quedó "gorda" (con blanco de más en los cuatro lados).
  let r = tightenRect(data, W, H, { x: 100, y: 78, w: 201, h: 156 }, blanco, { pad: 8 });
  check('rect con blanco de más → justo', igual(r), JSON.stringify(r));
  // …o quedó corta (mordiendo el diseño).
  r = tightenRect(data, W, H, { x: 106, y: 84, w: 186, h: 143 }, blanco, { pad: 8 });
  check('rect que mordía el diseño → justo', igual(r), JSON.stringify(r));
  // Ya estaba justo.
  r = tightenRect(data, W, H, exacto, blanco, { pad: 8 });
  check('rect justo → igual', igual(r), JSON.stringify(r));
  // Una mota suelta en el blanco (1 px) no corre el borde.
  const sucio = new Uint8ClampedArray(data);
  { const i = (79 * W + 150) * 4; sucio[i] = 0; sucio[i + 1] = 0; sucio[i + 2] = 0; }
  r = tightenRect(sucio, W, H, { x: 100, y: 78, w: 201, h: 156 }, blanco, { pad: 8 });
  check('una mota de 1 px no cuenta', igual(r), JSON.stringify(r));
  // Blanco "casi blanco" (ruido de JPG) dentro de la tolerancia no cuenta.
  const ruido = new Uint8ClampedArray(data);
  for (let x = 0; x < W; x++) { const i = (79 * W + x) * 4; ruido[i] = 250; ruido[i + 1] = 249; ruido[i + 2] = 251; }
  r = tightenRect(ruido, W, H, { x: 100, y: 78, w: 201, h: 156 }, blanco, { pad: 8 });
  check('el ruido del blanco no cuenta', igual(r), JSON.stringify(r));
  // Lejos de todo (la franja no encuentra nada): el rect queda como estaba.
  r = tightenRect(data, W, H, { x: 10, y: 10, w: 40, h: 30 }, blanco, { pad: 4 });
  check('sin contenido cerca → no cambia', r.x === 10 && r.y === 10 && r.w === 40 && r.h === 30, JSON.stringify(r));
  // Borde "a medias" (suavizado): una fila/columna con el 30 % del color es
  // papel; con el 70 % es diseño.
  const pinta = (arr, x, y, k) => {
    const i = (y * W + x) * 4;
    arr[i] = Math.round(255 + (200 - 255) * k); arr[i + 1] = Math.round(255 + (30 - 255) * k); arr[i + 2] = Math.round(255 + (60 - 255) * k);
  };
  const suave = new Uint8ClampedArray(data);
  for (let x = X0; x < X1; x++) { pinta(suave, x, Y0 - 1, 0.3); pinta(suave, x, Y1, 0.7); }
  for (let y = Y0; y < Y1; y++) { pinta(suave, X0 - 1, y, 0.3); pinta(suave, X1, y, 0.7); }
  r = tightenRect(suave, W, H, { x: 100, y: 78, w: 201, h: 156 }, blanco, { pad: 8 });
  check('borde suavizado: el 30 % queda afuera y el 70 % adentro',
    r.x === X0 && r.y === Y0 && r.x + r.w === X1 + 1 && r.y + r.h === Y1 + 1, JSON.stringify(r));

  // Pegado a los bordes de la imagen: no se sale.
  r = tightenRect(data, W, H, { x: 0, y: 0, w: W, h: H }, blanco, { pad: 8 });
  check('rect = imagen entera → adentro de la imagen', r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H, JSON.stringify(r));
}

console.log(mal ? `\n${mal} FALLARON (${ok} OK)` : `\nTodo OK (${ok})`);
process.exit(mal ? 1 : 0);
