// Hoja en blanco (estilo Corel): cuentas puras.
//   node src/lib/__tests__/freeSheet.test.mjs
import {
  PAPELES, freeSheetPapers, paperSize, paperIdOf, naturalSizeMm, naturalSizeOf, placeNew, printQuality,
  scalePercent, isStretched, snapLines, moveItem, resizeItem, setItemSize, setItemScale,
  restoreProportion, rotateItem, alignToPaper, outsidePaper, duplicateItem, reorder, itemAt,
  measure, snapPoint, rulerTicks, fitScale, fmtMm, parseMm,
  groupBox, mapToBox, rotateGroup, itemsInRect, alignItems, distributeItems, reorderMany,
} from '../freeSheet.js';
import { drawSpec, buildFreeSheetPdfBytes } from '../freeSheetPdf.js';
import { PDFDocument } from 'pdf-lib';

let ok = 0;
let mal = 0;
function check(nombre, cond, extra = '') {
  if (cond) { ok++; } else { mal++; console.log('  FALLA:', nombre, extra); }
}
const cerca = (a, b, tol = 0.011) => Math.abs(a - b) <= tol;
const J = JSON.stringify;
const A4 = { w: 210, h: 297 };

console.log('1) Papel');
{
  check('hay A4 y A3', ['A4', 'A3'].every((id) => PAPELES.some((p) => p.id === id)));
  check('ya no está el SRA3 320×450 inventado', !PAPELES.some((p) => p.w === 320 && p.h === 450));
  const app = [
    { id: 'a4', label: 'A4 (210×297)', w: 210, h: 297, builtin: true },
    { id: 'a3', label: 'A3 (297×420)', w: 297, h: 420, builtin: true },
    { id: 'a3l', label: 'A3 horizontal (420×297)', w: 420, h: 297, builtin: true },
    { id: 'pp_sa3', label: 'Super A3', w: 322, h: 472 },
    { id: 'pp_auto', label: 'Super A3 Autoadhesivo', w: 325, h: 500 },
  ];
  const lista = freeSheetPapers(app);
  check('primero los tamaños de la app, sin repetir el A3 horizontal', J(lista.filter((p) => p.grupo === 'app').map((p) => p.id)) === J(['app:a4', 'app:a3', 'app:pp_sa3', 'app:pp_auto']), J(lista.map((p) => p.id)));
  check('los "otros" no repiten A4 ni A3', !lista.some((p) => p.grupo === 'otros' && (p.id === 'A4' || p.id === 'A3')) && lista.some((p) => p.id === 'A5'));
  check('Super A3 con su medida', lista.find((p) => p.id === 'app:pp_sa3').nombre === 'Super A3 (322 × 472)');
  check('reconoce el Super A3 (también apaisado)', paperIdOf({ w: 472, h: 322 }, lista) === 'app:pp_sa3');
  check('320×450 ahora es "a medida"', paperIdOf({ w: 320, h: 450 }, lista) === null);
  check('vertical: el lado corto es el ancho', J(paperSize(297, 210)) === J({ w: 210, h: 297 }));
  check('apaisada: al revés', J(paperSize(210, 297, true)) === J({ w: 297, h: 210 }));
  check('medida inválida → null', paperSize('x', 100) === null && paperSize(0, 100) === null);
  check('no deja un papel ridículo', paperSize(1, 99999).w === 20 && paperSize(1, 99999).h === 2000);
  check('reconoce un A4 (también apaisado)', paperIdOf({ w: 297, h: 210 }) === 'A4' && paperIdOf(A4) === 'A4');
  check('una medida rara no es ningún papel', paperIdOf({ w: 123, h: 456 }) === null);
}

console.log('2) Tamaño real y cómo cae al tirarla');
{
  const foto = { width: 1181, height: 1772 }; // 10×15 a 300 ppp
  const n = naturalSizeMm(foto);
  check('sin medida propia: como impresa a 300 ppp', cerca(n.w, 100, 0.05) && cerca(n.h, 150.03, 0.05) && n.origen === 'ppp', J(n));
  const pdf = { width: 3000, height: 2000, physicalSizeMm: { w: 90, h: 60 } };
  check('con medida propia: esa', J(naturalSizeMm(pdf)) === J({ w: 90, h: 60, origen: 'real' }));
  check('girada: se dan vuelta', J(naturalSizeOf({ rot: 90 }, pdf)) === J({ w: 60, h: 90, origen: 'real' }));

  const p = placeNew(A4, foto);
  check('entra: cae a tamaño real y centrada', !p.achicada && cerca(p.w, 100, 0.05) && cerca(p.x + p.w / 2, 105, 0.05) && cerca(p.y + p.h / 2, 148.5, 0.05), J(p));
  const grande = { width: 6000, height: 4000 }; // 508 × 339 mm a 300 ppp
  const g = placeNew(A4, grande);
  check('no entra: se achica pareja y queda adentro', g.achicada && cerca(g.w / g.h, 1.5, 0.01) && g.w <= 190.01 && g.x >= 0 && g.x + g.w <= 210.01, J(g));
  const p2 = placeNew(A4, foto, 1);
  check('la segunda cae un poco corrida', p2.x > p.x && p2.y > p.y);
}

console.log('3) Calidad y escala');
{
  const img = { width: 1200, height: 600 };
  let q = printQuality({ w: 101.6, h: 50.8 }, img); // 4" × 2"
  check('300 ppp: buena', q.ppi === 300 && q.calidad === 'buena', J(q));
  q = printQuality({ w: 203.2, h: 101.6 }, img);
  check('150 ppp: regular', q.ppi === 150 && q.calidad === 'regular', J(q));
  q = printQuality({ w: 406.4, h: 203.2 }, img);
  check('75 ppp: baja', q.ppi === 75 && q.calidad === 'baja', J(q));
  q = printQuality({ w: 50.8, h: 101.6, rot: 90 }, img);
  check('girada: usa los lados cruzados', q.ppi === 300, J(q));
  q = printQuality({ w: 203.2, h: 50.8 }, img);
  check('deformada: manda el lado peor', q.ppi === 150, J(q));
  const s = scalePercent({ w: 50.8, h: 25.4 }, img);
  check('escala respecto del tamaño real', cerca(s.w, 50, 0.01) && cerca(s.h, 50, 0.01), J(s));
  check('pareja no es deformada', !isStretched({ w: 50.8, h: 25.4 }, img));
  check('con otra proporción sí', isStretched({ w: 60, h: 25.4 }, img));
}

console.log('4) Mover con imán');
{
  const otro = { id: 'b', x: 150, y: 20, w: 40, h: 40 };
  const lines = snapLines(A4, [{ id: 'a', x: 10, y: 10, w: 50, h: 30 }, otro], 'a');
  check('líneas: hoja + los otros (no el que se mueve)', lines.xs.includes(0) && lines.xs.includes(105) && lines.xs.includes(210) && lines.xs.includes(150) && !lines.xs.includes(60), J(lines.xs));
  const start = { x: 10, y: 10, w: 50, h: 30 };
  let m = moveItem(start, 20, 5);
  check('sin imán: va donde va el mouse', m.x === 30 && m.y === 15 && m.guiaX === null);
  m = moveItem(start, 69.2, 0, { lines, snapDist: 2 }); // centro en 104,2 → se pega a 105
  check('se pega al centro de la hoja', cerca(m.x + 25, 105) && m.guiaX === 105, J(m));
  m = moveItem(start, 89, 0, { lines, snapDist: 2 }); // lado derecho en 149 → 150
  check('se pega al borde de otro objeto', cerca(m.x + 50, 150) && m.guiaX === 150, J(m));
  m = moveItem(start, 40, 0, { lines, snapDist: 2 });
  check('lejos de todo no se pega', m.x === 50 && m.guiaX === null);
  m = moveItem(start, 30, 12, { eje: 'x' });
  check('en una sola dirección', m.x === 40 && m.y === 10);
  m = moveItem(start, -9.5, -9, { lines, snapDist: 2 });
  check('se pega al borde de la hoja', m.x === 0 && m.y === 0 && m.guiaX === 0 && m.guiaY === 0, J(m));
}

console.log('5) Agrandar y achicar');
{
  const start = { x: 50, y: 50, w: 60, h: 40 };
  let r = resizeItem(start, 'se', { x: 140, y: 110 });
  check('esquina: parejo', cerca(r.w / r.h, 1.5) && r.x === 50 && r.y === 50 && r.w > 60, J(r));
  r = resizeItem(start, 'e', { x: 130, y: 0 });
  check('lado: estira ese lado solo', r.w === 80 && r.h === 40 && r.x === 50, J(r));
  r = resizeItem(start, 'se', { x: 130, y: 120 }, { alt: true });
  check('esquina con Alt: libre', r.w === 80 && r.h === 70, J(r));
  r = resizeItem(start, 'e', { x: 120, y: 0 }, { shift: true });
  check('Shift: desde el centro', cerca(r.x + r.w / 2, 80) && r.w === 80, J(r));
  r = resizeItem(start, 'e', { x: 104.3, y: 0 }, { lines: { xs: [105], ys: [] }, snapDist: 2 });
  check('el lado se pega a una línea', cerca(r.x + r.w, 105), J(r));

  r = setItemSize(start, { w: 90 });
  check('escribir el ancho: el alto acompaña y el centro queda', r.w === 90 && r.h === 60 && cerca(r.x + r.w / 2, 80) && cerca(r.y + r.h / 2, 70), J(r));
  r = setItemSize(start, { h: 20 }, { keepAspect: false });
  check('sin candado: cambia solo ese lado', r.w === 60 && r.h === 20, J(r));
  r = setItemSize(start, { w: 'x' });
  check('una medida inválida no cambia nada', J(r) === J(start));
  r = setItemSize(start, { w: 0.001 });
  check('no queda más chico que el mínimo', r.w >= 1);

  const img = { width: 1200, height: 600 }; // real: 101,6 × 50,8
  r = setItemScale({ x: 0, y: 0, w: 101.6, h: 50.8, rot: 0 }, img, 50);
  check('escala 50 %: la mitad, mismo centro', cerca(r.w, 50.8) && cerca(r.h, 25.4) && cerca(r.x + r.w / 2, 50.8), J(r));
  r = restoreProportion({ x: 0, y: 0, w: 100, h: 90, rot: 0 }, img);
  check('sin deformar: mismo ancho, alto de la imagen', r.w === 100 && cerca(r.h, 50) && cerca(r.y + r.h / 2, 45), J(r));
}

console.log('6) Girar, acomodar, copiar, capas');
{
  const it = { id: 'a', x: 50, y: 50, w: 60, h: 40, rot: 0 };
  let r = rotateItem(it);
  check('girar: se dan vuelta ancho y alto, mismo centro', r.w === 40 && r.h === 60 && r.rot === 90 && cerca(r.x + r.w / 2, 80) && cerca(r.y + r.h / 2, 70), J(r));
  r = rotateItem({ ...it, rot: 270 });
  check('cuatro giros vuelven a 0', r.rot === 0);
  r = rotateItem(it, false);
  check('para el otro lado', r.rot === 270);

  check('centrar en la hoja', J(alignToPaper(it, A4, 'centro')) === J({ x: 75, y: 128.5 }));
  check('a la derecha', alignToPaper(it, A4, 'der').x === 150 && alignToPaper(it, A4, 'der').y === 50);
  check('abajo', alignToPaper(it, A4, 'abajo').y === 257);
  check('adentro de la hoja', !outsidePaper(it, A4));
  check('afuera de la hoja', outsidePaper({ ...it, x: 180 }, A4) && outsidePaper({ ...it, y: -1 }, A4));

  const d = duplicateItem(it, 'b');
  check('la copia queda corrida y con otro nombre', d.id === 'b' && d.x === 55 && d.y === 55 && d.w === 60);

  const lista = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const ids = (l) => l.map((x) => x.id).join('');
  check('al frente', ids(reorder(lista, 'a', 'frente')) === 'bca');
  check('al fondo', ids(reorder(lista, 'c', 'fondo')) === 'cab');
  check('un paso arriba', ids(reorder(lista, 'a', 'subir')) === 'bac');
  check('un paso abajo', ids(reorder(lista, 'c', 'bajar')) === 'acb');
  check('ya está arriba: queda', ids(reorder(lista, 'c', 'subir')) === 'abc');
  check('uno que no existe: queda igual', reorder(lista, 'z', 'frente') === lista);

  const pila = [{ id: 'abajo', x: 0, y: 0, w: 100, h: 100 }, { id: 'arriba', x: 50, y: 50, w: 100, h: 100 }];
  check('donde se pisan, agarra el de arriba', itemAt(pila, { x: 60, y: 60 }).id === 'arriba');
  check('donde no, el de abajo', itemAt(pila, { x: 10, y: 10 }).id === 'abajo');
  check('en el papel vacío, nada', itemAt(pila, { x: 180, y: 10 }) === null);
}

console.log('7) Medir');
{
  let m = measure({ x: 10, y: 10 }, { x: 40, y: 50 });
  check('distancia', cerca(m.dist, 50) && m.dx === 30 && m.dy === 40, J(m));
  m = measure({ x: 10, y: 10 }, { x: 40, y: 12 }, { recta: true });
  check('Shift: se endereza a horizontal', m.b.y === 10 && cerca(m.dist, 30) && m.dy === 0, J(m));
  m = measure({ x: 10, y: 10 }, { x: 12, y: 60 }, { recta: true });
  check('Shift: o a vertical', m.b.x === 10 && cerca(m.dist, 50), J(m));
  check('ángulo hacia arriba = 90°', cerca(measure({ x: 0, y: 10 }, { x: 0, y: 0 }).angulo, 90));
  check('ángulo hacia la derecha = 0°', cerca(measure({ x: 0, y: 0 }, { x: 10, y: 0 }).angulo, 0));
  check('sin moverse: 0', measure({ x: 5, y: 5 }, { x: 5, y: 5 }).dist === 0);
  const p = snapPoint({ x: 104.2, y: 33 }, { xs: [105], ys: [0] }, 2);
  check('el punto se pega a la línea cercana', p.x === 105 && p.y === 33, J(p));
}

console.log('8) Reglas y textos');
{
  const t = rulerTicks(0, 210, 3); // 3 px por mm → un número cada 20 mm
  const grandes = t.filter((x) => x.grande).map((x) => x.mm);
  check('los números van cada 20 mm', J(grandes.slice(0, 4)) === J([0, 20, 40, 60]), J(grandes.slice(0, 6)));
  check('las marcas chicas van cada 2 mm', t[1].mm === 2 && !t[1].grande && t[1].texto === '');
  const cerca2 = rulerTicks(0, 20, 60); // muy acercado → cada 1 mm
  check('muy acercado: un número por mm', cerca2.filter((x) => x.grande).length === 21, String(cerca2.filter((x) => x.grande).length));
  const lejos = rulerTicks(0, 2000, 0.2);
  check('muy alejado: no se llena de números', lejos.filter((x) => x.grande).length <= 6);
  check('tramo vacío → nada', rulerTicks(10, 10, 3).length === 0);
  check('la hoja entra en el lugar', cerca(fitScale(A4, 1000, 800, 40), (800 - 80) / 297, 0.001));
  check('medida con coma', fmtMm(12.345) === '12,3' && fmtMm(12.345, 2) === '12,35');
  check('leer una medida', parseMm('12,5') === 12.5 && parseMm(' 30 mm ') === 30 && parseMm('7.25') === 7.25);
  check('texto que no es medida', Number.isNaN(parseMm('abc')) && Number.isNaN(parseMm('')));
}

console.log('9) Al PDF');
{
  const PT = 72 / 25.4;
  // La caja que ocupa lo dibujado (en mm, con la Y hacia abajo como en la hoja).
  const cajaDibujada = (it, paperH) => {
    const s = drawSpec(it, paperH);
    const t = (s.rotate * Math.PI) / 180;
    const pts = [[0, 0], [s.width, 0], [s.width, s.height], [0, s.height]].map(([u, v]) => [
      s.x + u * Math.cos(t) - v * Math.sin(t), s.y + u * Math.sin(t) + v * Math.cos(t),
    ]);
    const xs = pts.map((q) => q[0] / PT);
    const ys = pts.map((q) => paperH - q[1] / PT);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), pts, s };
  };
  for (const rot of [0, 90, 180, 270]) {
    const it = { x: 30, y: 40, w: 80, h: 50, rot };
    const c = cajaDibujada(it, 297);
    check(`giro ${rot}°: lo dibujado ocupa justo su caja`, cerca(c.x, 30, 1e-6) && cerca(c.y, 40, 1e-6) && cerca(c.w, 80, 1e-6) && cerca(c.h, 50, 1e-6), J([c.x, c.y, c.w, c.h]));
  }
  const s0 = drawSpec({ x: 30, y: 40, w: 80, h: 50, rot: 0 }, 297);
  check('sin giro: esquina de abajo a la izquierda', cerca(s0.x, 30 * PT, 1e-6) && cerca(s0.y, (297 - 90) * PT, 1e-6) && s0.rotate === 0);
  const s90 = drawSpec({ x: 30, y: 40, w: 80, h: 50, rot: 90 }, 297);
  check('girada 90°: la imagen se dibuja con los lados cruzados', cerca(s90.width, 50 * PT, 1e-6) && cerca(s90.height, 80 * PT, 1e-6) && s90.rotate === -90);
  // Girada 90° horario: la esquina de ARRIBA-IZQUIERDA de la imagen queda ARRIBA-DERECHA de la caja.
  const c90 = cajaDibujada({ x: 30, y: 40, w: 80, h: 50, rot: 90 }, 297);
  const arribaIzq = c90.pts[3];
  check('girada 90°: lo de arriba-izquierda pasa arriba a la derecha', cerca(arribaIzq[0] / PT, 110, 1e-6) && cerca(297 - arribaIzq[1] / PT, 40, 1e-6), J(arribaIzq));
  check('un giro raro se toma como 0', drawSpec({ x: 0, y: 0, w: 10, h: 10, rot: 45 }, 100).rotate === 0);

  // Un PDF de verdad: tamaño de hoja exacto y una sola página.
  const png1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const mapa = new Map([['a', { dataUrl: png1 }]]);
  const bytes = await buildFreeSheetPdfBytes({ w: 210, h: 297 }, [
    { id: '1', imageId: 'a', x: 10, y: 10, w: 50, h: 30, rot: 0 },
    { id: '2', imageId: 'a', x: 100, y: 100, w: 30, h: 50, rot: 90 },
    { id: '3', imageId: 'no-esta', x: 0, y: 0, w: 10, h: 10, rot: 0 },
  ], mapa);
  const doc = await PDFDocument.load(bytes);
  const pg = doc.getPage(0);
  check('PDF: una hoja del tamaño del papel', doc.getPageCount() === 1 && cerca(pg.getWidth() / PT, 210, 0.01) && cerca(pg.getHeight() / PT, 297, 0.01), `${pg.getWidth() / PT} × ${pg.getHeight() / PT}`);
  const vacio = await PDFDocument.load(await buildFreeSheetPdfBytes({ w: 100, h: 150 }, [], mapa));
  check('PDF: hoja vacía también sale', vacio.getPageCount() === 1);
}

console.log('10) PDF a su medida');
{
  const pag = (w, h) => ({ width: 900, height: 900, physicalSizeMm: { w, h }, physicalSizeMmTrusted: true });
  let p = placeNew(A4, pag(210, 297));
  check('un A4 en una hoja A4 entra entero, justo en la hoja', J([p.x, p.y, p.w, p.h, p.achicada]) === J([0, 0, 210, 297, false]), J(p));
  p = placeNew(A4, pag(200, 290), 3);
  check('casi del tamaño de la hoja: no se achica ni se sale', p.w === 200 && p.h === 290 && p.x === 10 && p.y === 7, J(p));
  p = placeNew(A4, pag(297, 420));
  check('más grande que la hoja: igual a su medida, centrado', p.w === 297 && p.h === 420 && p.x === -43.5 && p.y === -61.5, J(p));
  p = placeNew(A4, pag(90, 50), 0, { punto: { x: 60, y: 200 } });
  check('soltado con el mouse: centrado ahí', p.x === 15 && p.y === 175 && p.w === 90, J(p));
  p = placeNew(A4, pag(90, 50), 0, { punto: { x: 5, y: 5 } });
  check('soltado en la punta: no se sale', p.x === 0 && p.y === 0, J(p));
  p = placeNew(A4, { width: 4000, height: 3000, physicalSizeMm: { w: 1411, h: 1058 } });
  check('foto con una medida disparatada: se sigue achicando', p.achicada && p.w <= 190.01, J(p));
}

console.log('11) Varias a la vez');
{
  const its = [
    { id: 'a', x: 10, y: 10, w: 20, h: 10, rot: 0 },
    { id: 'b', x: 50, y: 40, w: 40, h: 20, rot: 90 },
    { id: 'c', x: 120, y: 100, w: 10, h: 30, rot: 0 },
  ];
  const T = ['a', 'b', 'c'];
  const de = (l, id) => l.find((i) => i.id === id);
  check('el recuadro que las encierra', J(groupBox(its)) === J({ x: 10, y: 10, w: 120, h: 120 }) && groupBox([]) === null);
  const g = groupBox(its);
  check('agrandar el doble: todo proporcional', J(mapToBox(its[1], g, { x: 10, y: 10, w: 240, h: 240 })) === J({ x: 90, y: 70, w: 80, h: 40 }));
  check('mover: mismo tamaño', J(mapToBox(its[2], g, { ...g, x: 15 })) === J({ x: 125, y: 100, w: 10, h: 30 }));
  let v = its;
  for (let k = 0; k < 4; k++) v = rotateGroup(v);
  check('cuatro giros juntos: como al principio', J(v) === J(its), J(v));
  const una = rotateGroup(its);
  check('girar juntas: mismo centro, cada una girada', J(groupBox(una)) === J(g) && de(una, 'b').rot === 180 && de(una, 'a').w === 10, J(una));
  check('girar una sola: igual que siempre', J(rotateGroup([its[0]])[0]) === J({ ...its[0], ...rotateItem(its[0]) }));

  check('recuadro: solo las que entran enteras', J(itemsInRect(its, { x: 95, y: 65 }, { x: 5, y: 5 }).map((i) => i.id)) === J(['a', 'b']));
  check('con Alt: también las que toca', itemsInRect(its, { x: 25, y: 5 }, { x: 60, y: 45 }, { tocar: true }).length === 2
    && itemsInRect(its, { x: 25, y: 5 }, { x: 60, y: 45 }).length === 0);

  let r = alignItems(its, ['a', 'c', 'b'], 'izq', A4);
  check('a la izquierda: manda la última elegida', de(r, 'a').x === 50 && de(r, 'c').x === 50 && de(r, 'b').x === 50 && de(r, 'a').y === 10, J(r));
  r = alignItems(its, T, 'der', A4);
  check('a la derecha', de(r, 'a').x === 110 && de(r, 'b').x === 90 && de(r, 'c').x === 120);
  r = alignItems(its, T, 'centroH', A4);
  check('al centro', T.every((id) => de(r, id).x + de(r, id).w / 2 === 125));
  r = alignItems(its, T, 'arriba', A4);
  check('arriba', T.every((id) => de(r, id).y === 100) && de(r, 'a').x === 10);
  r = alignItems(its, T, 'abajo', A4);
  check('abajo', T.every((id) => de(r, id).y + de(r, id).h === 130));
  r = alignItems(its, T, 'centroV', A4);
  check('al medio', T.every((id) => de(r, id).y + de(r, id).h / 2 === 115));
  r = alignItems(its, T, 'der', A4, true);
  check('con la hoja', T.every((id) => de(r, id).x + de(r, id).w === 210));
  r = alignItems(its, ['a'], 'abajo', A4);
  check('una sola: con la hoja, y las demás no se mueven', de(r, 'a').y === 287 && de(r, 'b') === its[1]);

  r = distributeItems(its, T, 'h');
  check('mismo espacio a lo ancho, puntas quietas', de(r, 'a').x === 10 && de(r, 'c').x === 120 && de(r, 'b').x === 55, J(r));
  r = distributeItems(its, T, 'v');
  check('mismo espacio a lo alto', de(r, 'b').y === 50 && de(r, 'c').y === 100);
  check('con dos no hace nada', distributeItems(its, ['a', 'b'], 'h') === its);
  check('varias al frente y al fondo, sin mezclarse', reorderMany(its, ['a', 'b'], 'frente').map((i) => i.id).join('') === 'cab'
    && reorderMany(its, ['b', 'c'], 'fondo').map((i) => i.id).join('') === 'bca');
  check('imán: no se pega a las que se mueven', !snapLines(A4, its, ['a', 'b']).xs.includes(50) && snapLines(A4, its, ['a', 'b']).xs.includes(120));
}

console.log(mal ? `\n${mal} FALLARON (${ok} OK)` : `\nTodo OK (${ok})`);
process.exit(mal ? 1 : 0);
