// Recortar una página de PDF sin perder calidad: cuentas puras.
//   node src/lib/__tests__/pdfRegion.test.mjs
import {
  huella, registerPdfSource, pdfSourceOf, setFilePdfSource, filePdfSource,
  composeRegion, regionRenderSize, cropBBox, scalePolys, REGION_ENTERA,
  unrotateFrac, carryPdfSourceRotated90,
} from '../pdfRegion.js';

let ok = 0;
let mal = 0;
function check(nombre, cond, extra = '') {
  if (cond) { ok++; } else { mal++; console.log('  FALLA:', nombre, extra); }
}
const cerca = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const J = JSON.stringify;
const url = (semilla, n = 4000) => 'data:image/png;base64,' + Array.from({ length: n }, (_, i) => 'ABCDEFGHIJKLMNOP'[(i * semilla + (i >> 3)) % 16]).join('');

console.log('1) De qué PDF salió cada imagen');
{
  const bytes = new Uint8Array([1, 2, 3]);
  const a = url(3);
  const b = url(5);
  check('sin anotar → null', pdfSourceOf(a) === null);
  check('se anota', registerPdfSource(a, { bytes, pageIndex: 2 }) === true);
  const f = pdfSourceOf(a);
  check('se recupera con la página entera', f && f.pageIndex === 2 && f.bytes === bytes && J(f.region) === J(REGION_ENTERA), J(f?.region));
  check('otra imagen no la tiene', pdfSourceOf(b) === null);
  // Editada: mismo largo, otro contenido (en un PNG de verdad cambia además el
  // final, que lleva la suma de control de toda la imagen).
  const fin = a.length - 20;
  check('la misma imagen editada ya no la tiene', pdfSourceOf(a.slice(0, fin) + 'ZZZZ' + a.slice(fin + 4)) === null);
  check('un texto cualquiera no tiene huella', huella('hola') === null && pdfSourceOf('hola') === null);
  check('sin bytes no se anota', registerPdfSource(b, { bytes: new Uint8Array(0), pageIndex: 1 }) === false);
  check('página inválida no se anota', registerPdfSource(b, { bytes, pageIndex: 0 }) === false);
  check('zona inválida no se anota', registerPdfSource(b, { bytes, pageIndex: 1, region: { x: 0, y: 0, w: 0, h: 1 } }) === false);
  // Muchas imágenes: las más viejas se olvidan, las nuevas quedan.
  for (let i = 0; i < 260; i++) registerPdfSource(url(7 + i * 2, 3000 + i), { bytes, pageIndex: 1 });
  check('las más viejas se olvidan', pdfSourceOf(a) === null);
  check('las nuevas quedan', pdfSourceOf(url(7 + 259 * 2, 3000 + 259)) !== null);
  // Archivos.
  const archivo = { name: 'pag 1.png' };
  check('archivo sin anotar', filePdfSource(archivo) === null);
  setFilePdfSource(archivo, { bytes, pageIndex: 3 });
  check('archivo anotado', filePdfSource(archivo)?.pageIndex === 3);
  setFilePdfSource(null, { bytes, pageIndex: 3 });
  check('null no rompe', filePdfSource(null) === null);
}

console.log('2) Una parte de una parte');
{
  const r = composeRegion({ x: 0.5, y: 0.25, w: 0.5, h: 0.5 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 });
  check('se componen', cerca(r.x, 0.75) && cerca(r.y, 0.25) && cerca(r.w, 0.25) && cerca(r.h, 0.25), J(r));
  const e = composeRegion(REGION_ENTERA, { x: 0.1, y: 0.2, w: 0.3, h: 0.4 });
  check('sobre la página entera queda igual', cerca(e.x, 0.1) && cerca(e.y, 0.2) && cerca(e.w, 0.3) && cerca(e.h, 0.4), J(e));
}

console.log('2b) Imágenes giradas');
{
  const igual = (a, b) => ['x', 'y', 'w', 'h'].every((k) => cerca(a[k], b[k]));
  const f = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
  check('sin giro queda igual', igual(unrotateFrac(f, 0), f));
  // Girada 90° horario: la esquina de arriba a la izquierda de la página queda
  // arriba a la DERECHA de la imagen.
  let r = unrotateFrac({ x: 0.9, y: 0, w: 0.1, h: 0.2 }, 90);
  check('90°: arriba-derecha de la imagen = arriba-izquierda de la página', igual(r, { x: 0, y: 0, w: 0.2, h: 0.1 }), J(r));
  r = unrotateFrac({ x: 0.9, y: 0.8, w: 0.1, h: 0.2 }, 180);
  check('180°: abajo-derecha = arriba-izquierda', igual(r, { x: 0, y: 0, w: 0.1, h: 0.2 }), J(r));
  r = unrotateFrac({ x: 0, y: 0.8, w: 0.1, h: 0.2 }, 270);
  check('270°: abajo-izquierda = arriba-izquierda', igual(r, { x: 0, y: 0, w: 0.2, h: 0.1 }), J(r));
  // Cuatro giros de 90° vuelven al principio.
  let g = f;
  for (let i = 0; i < 4; i++) g = unrotateFrac(g, 90);
  check('cuatro giros de 90° = sin giro', igual(g, f), J(g));
  check('un giro raro se toma como sin giro', igual(unrotateFrac(f, 45), f));
  // Al girar una imagen que viene de un PDF, la girada lo recuerda.
  const bytes = new Uint8Array([9, 9, 9]);
  const derecha = url(11, 5000);
  const girada = url(13, 5100);
  const girada2 = url(17, 5200);
  check('una imagen cualquiera girada no gana fuente', carryPdfSourceRotated90(url(19, 5300), girada) === false && pdfSourceOf(girada) === null);
  registerPdfSource(derecha, { bytes, pageIndex: 4 });
  check('la página girada recuerda el PDF', carryPdfSourceRotated90(derecha, girada) === true && pdfSourceOf(girada)?.rot === 90 && pdfSourceOf(girada)?.pageIndex === 4);
  carryPdfSourceRotated90(girada, girada2);
  check('dos giros suman 180°', pdfSourceOf(girada2)?.rot === 180);
  check('la original sigue derecha', pdfSourceOf(derecha)?.rot === 0);
}

console.log('3) Con cuánta definición se vuelve a dibujar');
{
  const MM = 72 / 25.4;
  const A3 = [297 * MM, 420 * MM];
  // Una etiqueta de 38,5 mm en una A3: tope de 1200 ppp → ~1819 px.
  let t = regionRenderSize(A3[0], A3[1], { x: 0, y: 0, w: 38.5 / 297, h: 38.5 / 420 });
  check('pieza chica: 1200 ppp', cerca(t.dpi, 1200) && Math.abs(t.w - 1819) <= 1 && Math.abs(t.h - 1819) <= 1, J(t));
  // La página entera: manda el tope de 3000 px.
  t = regionRenderSize(A3[0], A3[1], REGION_ENTERA);
  check('página entera: 3000 px de largo', t.h === 3000 && Math.abs(t.w - 2121) <= 1 && t.dpi < 200, J(t));
  // Media página.
  t = regionRenderSize(A3[0], A3[1], { x: 0, y: 0, w: 1, h: 0.5 });
  check('media página: 3000 px en el lado largo', Math.max(t.w, t.h) === 3000, J(t));
  check('zona vacía → null', regionRenderSize(A3[0], A3[1], { x: 0, y: 0, w: 0, h: 0 }) === null);
  t = regionRenderSize(A3[0], A3[1], { x: 0, y: 0, w: 0.1, h: 0.1 }, { maxPx: 1000, maxDpi: 300 });
  check('respeta los topes que le pasan', t.dpi <= 300 && Math.max(t.w, t.h) <= 1000, J(t));
}

console.log('4) La zona que ocupa un recorte');
{
  let b = cropBBox({ mode: 'rect', rect: { x: 10.4, y: 20.6, w: 100.2, h: 50.5 } }, 1000, 800);
  check('rectángulo: redondea', J(b) === J({ x: 10, y: 21, w: 100, h: 51 }), J(b));
  b = cropBBox({ mode: 'circle', rect: { x: 950, y: 780, w: 200, h: 200 } }, 1000, 800);
  check('no se sale de la imagen', b.x + b.w <= 1000 && b.y + b.h <= 800, J(b));
  b = cropBBox({ mode: 'poly', polys: [{ x: 10.5, y: 5.2 }, { x: 60.1, y: 5.2 }, { x: 30, y: 44.9 }] }, 1000, 800);
  check('polígono: caja que lo contiene', J(b) === J({ x: 10, y: 5, w: 51, h: 40 }), J(b));
  b = cropBBox({ mode: 'poly', polys: [[{ x: 10, y: 10 }, { x: 20, y: 10 }, { x: 15, y: 20 }], [{ x: 100, y: 100 }, { x: 140, y: 100 }, { x: 120, y: 130 }]] }, 1000, 800);
  check('varios polígonos: caja común', J(b) === J({ x: 10, y: 10, w: 130, h: 120 }), J(b));
  check('polígono vacío → null', cropBBox({ mode: 'poly', polys: [] }, 100, 100) === null);
  const esc = scalePolys([{ x: 10, y: 10 }, { x: 20, y: 10 }, { x: 15, y: 20 }], { x: 10, y: 10, w: 10, h: 10 }, 4, 4);
  check('polígono pasado al dibujo nuevo', J(esc) === J([[{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 20, y: 40 }]]), J(esc));
}

console.log(mal ? `\n${mal} FALLARON (${ok} OK)` : `\nTodo OK (${ok})`);
process.exit(mal ? 1 : 0);
