// Modo "Contorno" de Recortar imagen: vista rápida y borde en milímetros.
// Corre con: npm run test:recorte-contorno
import { signedDistance, keptBBox, paintRemoved, marginMmToPx, placementFor, polysBBox, mmPerPx } from '../contourCrop.js';

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const cerca = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;

// Un cuadrado opaco de 20×20 (x,y de 20 a 39) en una imagen de 60×60 sin fondo.
function cuadrado() {
  const W = 60, H = 60;
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 20; y < 40; y++) for (let x = 20; x < 40; x++) d[(y * W + x) * 4 + 3] = 255;
  return { d, W, H };
}

console.log('\n1) Mapa de distancias');
{
  const { d, W, H } = cuadrado();
  const { dist, vacia } = signedDistance(d, W, H);
  const en = (x, y) => dist[y * W + x];
  check('no está vacía', vacia === false);
  check('pegado por afuera: medio píxel', cerca(en(19, 30), 0.5) && cerca(en(40, 30), 0.5), `${en(19, 30)}`);
  check('5 píxeles afuera', cerca(en(15, 30), 4.5), `${en(15, 30)}`);
  check('pegado por adentro: menos medio píxel', cerca(en(20, 30), -0.5) && cerca(en(39, 30), -0.5), `${en(20, 30)}`);
  check('en el medio: bien negativo', en(30, 30) < -9);
  check('sin borde queda justo el cuadrado', JSON.stringify(keptBBox(dist, W, H, 0)) === '{"x":20,"y":20,"w":20,"h":20}', JSON.stringify(keptBBox(dist, W, H, 0)));
  check('borde +5: crece 5 de cada lado', JSON.stringify(keptBBox(dist, W, H, 5)) === '{"x":15,"y":15,"w":30,"h":30}', JSON.stringify(keptBBox(dist, W, H, 5)));
  check('borde −5: achica 5 de cada lado', JSON.stringify(keptBBox(dist, W, H, -5)) === '{"x":25,"y":25,"w":10,"h":10}', JSON.stringify(keptBBox(dist, W, H, -5)));
  check('borde que se come todo: no queda nada', keptBBox(dist, W, H, -30) === null);
  // Dibujo que llega al borde de la imagen: ese borde cuenta como fondo.
  const lleno = new Uint8ClampedArray(20 * 20 * 4).fill(255);
  const r = signedDistance(lleno, 20, 20);
  check('imagen sin fondo que sacar: el borde de la imagen es el límite', cerca(r.dist[10 * 20 + 0], -0.5) && cerca(r.dist[10 * 20 + 4], -4.5));
  const nada = signedDistance(new Uint8ClampedArray(10 * 10 * 4), 10, 10);
  check('imagen que queda vacía: avisa', nada.vacia === true && keptBBox(nada.dist, 10, 10, 0) === null);
}

console.log('\n2) La vista (lo que se saca queda cuadriculado)');
{
  const { d, W, H } = cuadrado();
  const { dist } = signedDistance(d, W, H);
  const out = new Uint8ClampedArray(W * H * 4);
  const a = (x, y) => out[(y * W + x) * 4 + 3];
  const rgb = (x, y) => [...out.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)].join();
  paintRemoved(out, dist, W, H, 0, 8);
  check('lo que queda: transparente (se ve la imagen)', a(30, 30) === 0 && a(20, 20) === 0 && a(39, 39) === 0);
  check('lo que se saca: tapado', a(5, 5) === 255 && a(50, 30) === 255);
  check('cuadriculado de dos tonos', rgb(2, 2) !== rgb(10, 2) && rgb(2, 2) === rgb(10, 10));
  check('línea clara justo en el recorte', rgb(19, 30) === '255,255,255' && rgb(40, 30) === '255,255,255' && rgb(17, 30) !== '255,255,255');
  paintRemoved(out, dist, W, H, 6, 8);
  check('borde +6: lo de alrededor pasa a quedar', a(15, 30) === 0 && a(44, 30) === 0 && a(10, 30) === 255);
  paintRemoved(out, dist, W, H, -6, 8);
  check('borde −6: se come el filo', a(22, 30) === 255 && a(30, 30) === 0);
}

console.log('\n3) Borde en milímetros (como queda en la hoja)');
{
  // Sticker de 800×800 px en el medio de una imagen de 1000×1000, casillero de 50×50 mm.
  const bbox = { x: 100, y: 100, w: 800, h: 800 };
  const lugar = { wMm: 50, hMm: 50, fit: 'contain' };
  // Después del recorte queda (800+2o) px en 50 mm; se pide que o px sean 1 mm:
  // o × 50/(800+2o) = 1  →  o = 800/48 = 16,667.
  const o = marginMmToPx(1, bbox, 1000, 1000, lugar);
  check('1 mm afuera = 16,67 px', cerca(o, 800 / 48, 0.05), String(o));
  check('y en la hoja mide 1 mm de verdad', cerca(o * 50 / (800 + 2 * o), 1, 0.002));
  const neg = marginMmToPx(-1, bbox, 1000, 1000, lugar);
  check('1 mm adentro = −15,38 px', cerca(neg, -800 / 52, 0.05), String(neg));
  check('y también mide 1 mm', cerca(-neg * 50 / (800 + 2 * neg), 1, 0.002));
  check('0 mm = 0 px', marginMmToPx(0, bbox, 1000, 1000, lugar) === 0);
  // El borde no puede salirse de la imagen: la caja frena en el borde.
  const justo = { x: 0, y: 0, w: 1000, h: 1000 };
  check('sin lugar para crecer: la imagen queda igual, 1 mm = 20 px', cerca(marginMmToPx(1, justo, 1000, 1000, lugar), 20, 0.05), String(marginMmToPx(1, justo, 1000, 1000, lugar)));
  // Casillero apaisado, sticker alto: manda el alto.
  const alto = marginMmToPx(2, { x: 500, y: 500, w: 300, h: 600 }, 2000, 2000, { wMm: 80, hMm: 40, fit: 'contain' });
  check('"entera": manda el lado que limita (el alto)', cerca(alto * 40 / (600 + 2 * alto), 2, 0.005), String(alto));
  const rell = marginMmToPx(2, { x: 500, y: 500, w: 300, h: 600 }, 2000, 2000, { wMm: 80, hMm: 40, fit: 'cover' });
  check('"rellenar": manda el otro lado (el ancho)', cerca(rell * 80 / (300 + 2 * rell), 2, 0.005), String(rell));
  check('borde negativo enorme: no da vuelta la imagen', marginMmToPx(-500, bbox, 1000, 1000, lugar) >= -400);
  check('sin datos: 0', marginMmToPx(1, null, 10, 10, lugar) === 0 && marginMmToPx(1, bbox, 10, 10, null) === 0);
}

console.log('\n4) De dónde sale la medida');
{
  const img = { width: 600, height: 300 };
  check('puesta en la hoja: el casillero', JSON.stringify(placementFor(img, { wMm: 40, hMm: 30, fit: 'cover' })) === '{"wMm":40,"hMm":30,"fit":"cover","origen":"hoja"}');
  check('sin casillero pero con tamaño físico: ese', placementFor({ ...img, physicalSizeMm: { w: 90, h: 45 } }, null).origen === 'fisico');
  const p = placementFor(img, null);
  check('sin nada: como impresa a 300 ppp', p.origen === 'ppp' && cerca(p.wMm, 50.8) && cerca(p.hMm, 25.4));
  check('caja de polígonos', JSON.stringify(polysBBox([[[10, 20], [30, 5]], [[-2, 8], [4, 40]]])) === '{"x":-2,"y":5,"w":32,"h":35}');
  check('sin polígonos: nada', polysBBox([]) === null);
  // Medidas del recorte en mm: cuánto mide hoy cada píxel de la imagen en la hoja.
  check('"entera": 1000×500 px en 50×50 mm → 0,05 mm por px', cerca(mmPerPx(1000, 500, { wMm: 50, hMm: 50, fit: 'contain' }), 0.05, 1e-9));
  check('"rellenar": manda el otro lado → 0,1 mm por px', cerca(mmPerPx(1000, 500, { wMm: 50, hMm: 50, fit: 'cover' }), 0.1, 1e-9));
  check('sin lugar: 0 (el que llama decide)', mmPerPx(1000, 500, null) === 0);
}

console.log(`\nRESULTADO: ${pass} OK, ${fail} FALLAS`);
process.exitCode = fail ? 1 : 0;
