// Troquelado (línea de puntos). Corre con: npm run test:troquelado
import {
  normPerforations, lineDashes, perforationCuts, plotterCutsForPage, newPerfLine,
  moveLine, moveLineEnd, setLineLength, setLineStart, rotateLine90, duplicateLine,
  snapTo, snapGuides, scalePerforations, perfBounds, lineLength, lineKind, orientLine, describeLine,
} from '../perforations.js';
import { scaleTemplateToSheet } from '../templateResize.js';

let pass = 0; let fail = 0;
const check = (n, c, e = '') => { if (c) { pass++; console.log(`  ok   ${n}`); } else { fail++; console.log(`  FALLA ${n}  ${e}`); } };
const near = (a, b, t = 0.011) => Math.abs(a - b) <= t;
const cuadrado = (x, y, l) => [[x, y], [x + l, y], [x + l, y + l], [x, y + l], [x, y]];
const W = 320; const H = 450;
const B = { x0: 0, y0: 0, x1: W, y1: H }; // sin margen, para las cuentas

console.log('\n1) Tramos de una línea (2 cortado / 2 sin cortar)');
const v = { id: 'a', x1: 100, y1: 50, x2: 100, y2: 70 };
let d = lineDashes(v, 2, 2);
check('20 mm → 5 tramos', d.length === 5, d.length);
check('cada tramo mide 2 mm', d.every(([a, b]) => near(Math.hypot(b[0] - a[0], b[1] - a[1]), 2)));
check('arranca en la punta', d[0][0][0] === 100 && d[0][0][1] === 50);
check('entre tramos quedan 2 mm', d.slice(1).every((t, i) => near(t[0][1] - d[i][1][1], 2)));
check('todos sobre la línea', d.every(([a, b]) => a[0] === 100 && b[0] === 100));
d = lineDashes({ x1: 0, y1: 0, x2: 21, y2: 0 }, 2, 2);
check('21 mm → el último tramo se acorta a 1 mm', d.length === 6 && near(d[5][1][0] - d[5][0][0], 1), JSON.stringify(d[5]));
d = lineDashes({ x1: 0, y1: 0, x2: 20.2, y2: 0 }, 2, 2);
check('una pizca al final no se corta', d.length === 5, d.length);
d = lineDashes({ x1: 0, y1: 0, x2: 30, y2: 40 }, 3, 1);
check('inclinada: tramos de 3 mm', d.length === 13 && near(Math.hypot(d[0][1][0], d[0][1][1]), 3), d.length);
check('línea sin largo → nada', lineDashes({ x1: 5, y1: 5, x2: 5, y2: 5 }, 2, 2).length === 0);

console.log('\n2) Lo que va al plotter');
const tpl = {
  pageWidthMm: W, pageHeightMm: H, markMarginMm: 10,
  cortes: [cuadrado(30, 40, 100), cuadrado(150, 40, 100)],
  perforaciones: { lineas: [{ id: 'a', x1: 80, y1: 40, x2: 80, y2: 140 }, { id: 'b', x1: 200, y1: 40, x2: 200, y2: 140 }] },
};
let pc = plotterCutsForPage(tpl, 0);
check('troquelado primero, cortes después', pc.primeros === 50 && pc.cortes.length === 52, `${pc.primeros}/${pc.cortes.length}`);
check('los cortes de siempre quedan igual y al final', JSON.stringify(pc.cortes.slice(50)) === JSON.stringify(tpl.cortes));
check('no toca template.cortes', tpl.cortes.length === 2);
const perf = perforationCuts(tpl, 0);
check('1ra línea de arriba hacia abajo', perf[0][0][1] === 40 && perf[24][1][1] === 138);
check('2da línea vuelve (de abajo hacia arriba)', perf[25][0][1] === 138 && perf[25][1][1] === 136 && perf[49][1][1] === 40, JSON.stringify([perf[25], perf[49]]));
pc = plotterCutsForPage({ ...tpl, perforaciones: undefined }, 0);
check('sin troquelado: igual que antes', pc.primeros === 0 && JSON.stringify(pc.cortes) === JSON.stringify(tpl.cortes));
pc = plotterCutsForPage({ ...tpl, cortes: [] }, 0);
check('plantilla sin corte: no manda nada', pc.cortes.length === 0 && pc.primeros === 0);
const porHoja = { ...tpl, cortesPorPagina: [tpl.cortes, []] };
check('hoja que se corta: lleva troquelado', plotterCutsForPage(porHoja, 0).primeros === 50);
check('hoja que no se corta: tampoco se troquela', plotterCutsForPage(porHoja, 1).cortes.length === 0);
pc = plotterCutsForPage({ ...tpl, perforaciones: { corteMm: 5, puenteMm: 1, lineas: [tpl.perforaciones.lineas[0]] } }, 0);
check('medidas propias (5 / 1)', pc.primeros === 17 && near(pc.cortes[0][1][1] - pc.cortes[0][0][1], 5), pc.primeros);

console.log('\n3) Línea nueva');
let n1 = newPerfLine({ ...tpl, perforaciones: undefined });
check('vertical, en el medio de lo que se corta', lineKind(n1) === 'v' && n1.x1 === 140, JSON.stringify(n1));
check('del alto de lo que se corta', n1.y1 === 40 && n1.y2 === 140);
const n2 = newPerfLine({ ...tpl, perforaciones: { lineas: [n1] } });
check('la segunda aparece corrida', n2.x1 === 150 && n2.id !== n1.id);
n1 = newPerfLine({ pageWidthMm: W, pageHeightMm: H, markMarginMm: 10, cortes: [] });
check('sin cortes: usa la hoja menos el margen', n1.x1 === 160 && n1.y1 === 10 && n1.y2 === 440);
n1 = newPerfLine({ pageWidthMm: W, pageHeightMm: H, markMarginMm: 10, cortes: [cuadrado(2, 2, 300)] });
check('nunca nace fuera de las marcas', n1.y1 === 10 && n1.y2 === 302, JSON.stringify(n1));

console.log('\n4) Mover, alargar, girar');
let l = { id: 'a', x1: 100, y1: 50, x2: 100, y2: 150 };
let m = moveLine(l, 12.34, -5, B);
check('mover', m.x1 === 112.3 && m.y1 === 45 && m.y2 === 145, JSON.stringify(m));
m = moveLine(l, 500, -500, B);
check('no se sale de la hoja', m.x1 === 320 && m.y1 === 0 && m.y2 === 100, JSON.stringify(m));
m = moveLineEnd(l, 2, 103, 200, B);
check('punta: se alarga y queda derecha', m.x2 === 100 && m.y2 === 200, JSON.stringify(m));
m = moveLineEnd(l, 2, 220, 60, B);
check('punta llevada de costado: pasa a horizontal', m.x2 === 220 && m.y2 === 50 && lineKind(m) === 'h', JSON.stringify(m));
m = moveLineEnd(l, 2, 130, 200, B, { free: true });
check('con Alt queda inclinada', m.x2 === 130 && m.y2 === 200 && lineKind(m) === 'd');
m = moveLineEnd(l, 1, 100, 149.8, B);
check('no se puede dejar más corta que 1 mm', m === l);
m = moveLineEnd(l, 2, 100, 999, B);
check('la punta no pasa el borde', m.y2 === 450);
m = setLineLength(l, 30, B);
check('largo: la punta de arriba no se mueve', m.y1 === 50 && m.y2 === 80 && m.x2 === 100);
m = setLineLength(l, 9999, B);
check('largo: tope en el borde de la hoja', m.y2 === 450);
m = setLineLength({ id: 'a', x1: 100, y1: 150, x2: 100, y2: 50 }, 30, B);
check('largo con la línea al revés: igual deja quieta la de arriba', m.y1 === 50 && m.y2 === 80, JSON.stringify(m));
m = setLineStart(l, 40, 20, B);
check('posición: mueve la línea entera', m.x1 === 40 && m.y1 === 20 && m.y2 === 120 && near(lineLength(m), 100));
m = rotateLine90(l, B);
check('girar: queda horizontal con el mismo centro y largo', lineKind(m) === 'h' && m.y1 === 100 && m.x1 === 50 && m.x2 === 150, JSON.stringify(m));
check('girar dos veces: vuelve', JSON.stringify(rotateLine90(m, B)) === JSON.stringify(l));
m = rotateLine90({ id: 'a', x1: 10, y1: 50, x2: 10, y2: 150 }, B);
check('girar contra el borde: se acorta, no se sale', m.x1 === 0 && m.x2 === 60, JSON.stringify(m));
let c = duplicateLine(l, B);
check('duplicar: 10 mm al lado, otra identidad', c.x1 === 110 && c.y1 === 50 && c.id !== l.id);
c = duplicateLine({ id: 'a', x1: 320, y1: 50, x2: 320, y2: 150 }, B);
check('duplicar contra el borde: va para el otro lado', c.x1 === 310);
check('orientar', orientLine({ x1: 5, y1: 90, x2: 5, y2: 10 }).y1 === 10 && orientLine({ x1: 90, y1: 5, x2: 10, y2: 5 }).x1 === 10);
check('descripción', describeLine(l) === 'vertical · 100 mm' && describeLine({ x1: 0, y1: 0, x2: 12.5, y2: 0 }) === 'horizontal · 12,5 mm');

console.log('\n4b) No se sale de entre las marcas');
const Z = perfBounds({ pageWidthMm: W, pageHeightMm: H, markMarginMm: 10 });
check('zona = hoja menos el margen de marcas', Z.x0 === 10 && Z.y0 === 10 && Z.x1 === 310 && Z.y1 === 440);
check('sin margen cargado: 10 mm', perfBounds({ pageWidthMm: W, pageHeightMm: H }).x0 === 10);
check('margen absurdo: toda la hoja', perfBounds({ pageWidthMm: 30, pageHeightMm: 30, markMarginMm: 20 }).x0 === 0);
m = moveLine(l, -500, 900, Z);
check('mover: frena en las marcas', m.x1 === 10 && m.y2 === 440 && m.y1 === 340, JSON.stringify(m));
m = moveLineEnd(l, 1, 100, -50, Z);
check('punta: frena en las marcas', m.y1 === 10);
m = setLineLength(l, 9999, Z);
check('largo: frena en las marcas', m.y2 === 440);
m = rotateLine90({ id: 'a', x1: 160, y1: 20, x2: 160, y2: 430 }, Z);
check('girar una línea más larga que el ancho: se acorta a la zona', m.x1 === 10 && m.x2 === 310 && m.y1 === 225, JSON.stringify(m));
m = moveLine({ id: 'a', x1: 2, y1: 5, x2: 2, y2: 448 }, 3, 0, Z);
check('una línea que ya estaba afuera se puede mover sin que salte', m.x1 === 5 && m.y1 === 5, JSON.stringify(m));

console.log('\n5) Imán');
const g = snapGuides([{ x: 30, y: 40, w: 100, h: 60 }], W, H);
check('guías: bordes y centro de la pieza + centro de hoja', [30, 80, 130, 160].every((x) => g.xs.includes(x)) && [40, 70, 100, 225].every((y) => g.ys.includes(y)));
check('se pega si está cerca', snapTo(80.6, g.xs) === 80 && snapTo(129.2, g.xs) === 130);
check('si está lejos no', snapTo(85, g.xs) === 85);

console.log('\n6) Datos');
let np = normPerforations(undefined);
check('vacío → 2 / 2 sin líneas', np.corteMm === 2 && np.puenteMm === 2 && np.lineas.length === 0);
np = normPerforations({ corteMm: 'x', puenteMm: -3, lineas: [{ x1: 1, y1: 2, x2: 3, y2: 4 }, { x1: 'a' }, null] });
check('descarta líneas rotas y medidas imposibles', np.lineas.length === 1 && np.corteMm === 2 && np.puenteMm === 0.3 && !!np.lineas[0].id);
const esc = scalePerforations(tpl.perforaciones, 0.5, 2);
check('escalar', esc.lineas[0].x1 === 40 && esc.lineas[0].y2 === 280);
const chico = scaleTemplateToSheet(tpl, 160, 225);
check('al adaptar la plantilla a otra hoja las líneas acompañan', chico.perforaciones.lineas[1].x1 === 100 && chico.perforaciones.lineas[1].y2 === 70);
check('…y la plantilla sin troquelado sigue sin el campo', !('perforaciones' in scaleTemplateToSheet({ ...tpl, perforaciones: undefined }, 160, 225)) || scaleTemplateToSheet({ ...tpl, perforaciones: undefined }, 160, 225).perforaciones === undefined);

console.log('\n7) Agujero interno con corte con forma (Contorno)');
{
  const { contourPieces, contourHoleCuts } = await import('../perforations.js');
  const rombo = (cx, cy, r) => [[cx, cy - r], [cx + r, cy], [cx, cy + r], [cx - r, cy], [cx, cy - r]];
  const tc = {
    pageWidthMm: W, pageHeightMm: H, markMarginMm: 10, cutShape: 'contour',
    cortes: [rombo(80, 100, 40), rombo(80, 100, 5), rombo(220, 120, 30), rombo(280, 300, 1.5)],
    troquel: { enabled: true, diameterMm: 4, fromTopMm: 8, dxMm: 2 },
  };
  const pz = contourPieces(tc, 0);
  check('piezas: las de afuera, no los huecos', pz.length === 3 && pz[0].x === 40 && pz[0].w === 80, JSON.stringify(pz));
  const ag = contourHoleCuts(tc, 0);
  check('un agujero por pieza donde entra (la de 3 mm no)', ag.length === 2, ag.length);
  const centro = (p) => [p.reduce((a, q) => a + q[0], 0) / p.length, (Math.min(...p.map((q) => q[1])) + Math.max(...p.map((q) => q[1]))) / 2];
  const c0 = centro(ag[0].slice(0, -1)); const c1 = centro(ag[1].slice(0, -1));
  check('medido desde la pieza: centro + 2 mm, 8 mm desde su punto más alto', near(c0[0], 82, 0.05) && near(c0[1], 68, 0.05) && near(c1[0], 222, 0.05) && near(c1[1], 98, 0.05), JSON.stringify([c0, c1]));
  check('diámetro 4 mm', near(Math.max(...ag[0].map((q) => q[0])) - Math.min(...ag[0].map((q) => q[0])), 4, 0.02));
  let pp = plotterCutsForPage(tc, 0);
  check('al plotter: agujeros primero, piezas después', pp.primeros === 2 && pp.cortes.length === 6 && JSON.stringify(pp.cortes.slice(2)) === JSON.stringify(tc.cortes));
  pp = plotterCutsForPage({ ...tc, perforaciones: { lineas: [{ id: 'a', x1: 20, y1: 20, x2: 20, y2: 40 }] } }, 0);
  check('con líneas de puntos: puntos, agujeros, piezas', pp.primeros === 7 && pp.cortes[0].length === 2 && pp.cortes[5].length > 10);
  check('agujero apagado: nada', contourHoleCuts({ ...tc, troquel: { ...tc.troquel, enabled: false } }, 0).length === 0 && plotterCutsForPage({ ...tc, troquel: null }, 0).primeros === 0);
  check('en grilla común no se suma acá (ya viene en los cortes)', contourHoleCuts({ ...tc, cutShape: 'rect' }, 0).length === 0 && contourPieces({ ...tc, cutShape: 'rect' }, 0).length === 0);
  const ph = { ...tc, cortesPorPagina: [tc.cortes.slice(0, 2), tc.cortes.slice(2, 3), []] };
  check('por hoja: cada una con sus piezas', contourHoleCuts(ph, 0).length === 1 && contourHoleCuts(ph, 1).length === 1 && contourHoleCuts(ph, 2).length === 0);
}

console.log(`\nTROQUELADO: ${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
