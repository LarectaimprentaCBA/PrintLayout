// PDF de stickers del cliente: cuentas puras (papel, corrimiento, cortes).
//   node src/lib/__tests__/stickerSheets.test.mjs
import {
  STICKER_PAPERS, isStickerSheet, orientPaper, fitsOnPaper, artOffset, suggestPaper, shiftCuts, bboxOf,
  simplifyCut, simplifyCuts, rectCutsFrom, sortCuts, defaultModes, checkStickerPage, buildStickerTemplate, cutCounts,
} from '../stickerSheets.js';
import { cutsForPage, cutIdForPage, cutPageCount, hasCuts, fixedPageCount } from '../templates.js';

let ok = 0; let mal = 0;
const t = (nombre, cond, extra = '') => { if (cond) ok++; else { mal++; console.log('  FALLA:', nombre, extra); } };
const cerca = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];

// ---- Papel ----
const sra3 = STICKER_PAPERS.find((p) => p.id === 'SRA3');
t('papel vertical para arte vertical', orientPaper(sra3, 297, 420).w === 320 && orientPaper(sra3, 297, 420).h === 450);
t('papel apaisado para arte apaisado', orientPaper(sra3, 420, 297).w === 450 && orientPaper(sra3, 420, 297).h === 320);
t('A3 entra en SRA3', fitsOnPaper({ w: 320, h: 450 }, 297, 420));
t('A3 no entra en A4', !fitsOnPaper({ w: 210, h: 297 }, 297, 420));
const off = artOffset({ w: 320, h: 450 }, 297, 420);
t('A3 centrado en SRA3: 11,5 y 15', off.x === 11.5 && off.y === 15, JSON.stringify(off));
t('A3 → sugiere SRA3 (en A3 no hay lugar para las marcas)', suggestPaper(297, 420) === 'SRA3', suggestPaper(297, 420));
t('A3 apaisado → SRA3', suggestPaper(420, 297) === 'SRA3');
t('A4 → sugiere A3', suggestPaper(210, 297) === 'A3', suggestPaper(210, 297));
t('algo más grande que SRA3 → A3+', suggestPaper(325, 470) === 'A3+', suggestPaper(325, 470));

// ---- Mover / medir ----
const c0 = [rect(10, 20, 30, 40)];
const cs = shiftCuts(c0, 11.5, 15);
t('correr cortes', cs[0][0][0] === 21.5 && cs[0][0][1] === 35 && cs[0][2][0] === 51.5 && cs[0][2][1] === 75);
t('correr no toca el original', c0[0][0][0] === 10);
const bb = bboxOf(cs[0]);
t('caja', bb.x === 21.5 && bb.y === 35 && bb.w === 30 && bb.h === 40);
t('caja de nada', bboxOf([]) === null);

// ---- Menos puntos ----
const circulo = []; const N = 2000;
for (let i = 0; i <= N; i++) { const a = (i % N) / N * Math.PI * 2; circulo.push([50 + 20 * Math.cos(a), 50 + 20 * Math.sin(a)]); }
const cs2 = simplifyCut(circulo, 0.03);
t('círculo de 2000 puntos queda con muchos menos', cs2.length < 200 && cs2.length > 20, String(cs2.length));
t('sigue cerrado', cerca(cs2[0][0], cs2[cs2.length - 1][0]) && cerca(cs2[0][1], cs2[cs2.length - 1][1]));
let peor = 0;
for (const p of circulo) { let d = Infinity; for (let i = 0; i < cs2.length - 1; i++) { const a = cs2[i]; const b = cs2[i + 1]; const dx = b[0] - a[0]; const dy = b[1] - a[1]; const l2 = dx * dx + dy * dy; let k = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0; k = Math.max(0, Math.min(1, k)); d = Math.min(d, Math.hypot(p[0] - a[0] - k * dx, p[1] - a[1] - k * dy)); } peor = Math.max(peor, d); }
t('la línea no se mueve más de 0,03 mm', peor <= 0.0301, String(peor));
const recta = []; for (let i = 0; i <= 100; i++) recta.push([i, 5]);
t('línea recta abierta → 2 puntos', simplifyCut(recta).length === 2);
const rr = rect(0, 0, 10, 10);
t('rectángulo no pierde esquinas', simplifyCut(rr).length === 5);
const rdens = []; for (let i = 0; i < 40; i++) rdens.push([i / 4, 0]); for (let i = 0; i < 40; i++) rdens.push([10, i / 4]); for (let i = 0; i < 40; i++) rdens.push([10 - i / 4, 10]); for (let i = 0; i < 40; i++) rdens.push([0, 10 - i / 4]); rdens.push([0, 0]);
t('rectángulo con 160 puntos → 5', simplifyCut(rdens).length === 5, String(simplifyCut(rdens).length));
t('varias a la vez, 3 decimales', simplifyCuts([[[0.12345, 0], [5, 0.00004], [10, 0]]])[0][0][0] === 0.123);

// ---- Rectángulos ----
const rc = rectCutsFrom([circulo], 2);
t('rectángulo alrededor de un círculo + 2 mm', rc.length === 1 && cerca(rc[0][0][0], 28, 0.01) && cerca(rc[0][0][1], 28, 0.01) && cerca(rc[0][2][0], 72, 0.01) && cerca(rc[0][2][1], 72, 0.01), JSON.stringify(rc[0]));
t('rectángulo cerrado de 5 puntos', rc[0].length === 5 && rc[0][0][0] === rc[0][4][0]);
t('figura vacía no da rectángulo', rectCutsFrom([[]], 2).length === 0);

// ---- Orden ----
const desorden = [rect(100, 100, 20, 20), rect(10, 10, 20, 20), rect(100, 11, 20, 20), rect(10, 101, 20, 20)];
const ord = sortCuts(desorden).map((p) => `${p[0][0]},${p[0][1]}`).join(' ');
t('orden de lectura (filas, izq → der)', ord === '10,10 100,11 10,101 100,100', ord);

// ---- Modos por defecto ----
t('con línea del cliente → cliente; sin → contorno', defaultModes([{ cortes: [rr] }, { cortes: [] }, {}]).join() === 'cliente,contorno,contorno');

// ---- Avisos ----
const papel = { w: 320, h: 450 };
t('corte bien adentro: sin avisos', checkStickerPage([rect(50, 50, 40, 40)], papel).length === 0);
t('sin cortes: sin avisos', checkStickerPage([], papel).length === 0);
const afuera = checkStickerPage([rect(2, 50, 40, 40)], papel);
t('corte fuera de las marcas: avisa', afuera.length === 1 && /fuera/.test(afuera[0]), afuera[0]);
const marca = checkStickerPage([rect(11, 11, 30, 30)], papel);
t('corte pegado a una marca: avisa', marca.length === 1 && /marca/.test(marca[0]), marca[0]);

// ---- La plantilla del trabajo ----
const paginas = [{ widthMm: 297, heightMm: 420 }, { widthMm: 297, heightMm: 420 }, { widthMm: 297, heightMm: 420 }];
const tpl = buildStickerTemplate({
  name: 'Prueba', pdfId: 'a'.repeat(40), paginas, paper: { w: 320, h: 450 },
  cortesArte: [[], [rect(10, 10, 50, 50), rect(70, 10, 50, 50)], [rect(20, 20, 30, 30)]],
  receta: { paperId: 'SRA3', modos: ['ninguno', 'cliente', 'contorno'], bordeMm: 2 },
});
t('es hoja de stickers', isStickerSheet(tpl));
t('una grilla no lo es', !isStickerSheet({ celdas: [] }) && !isStickerSheet(null));
t('con el PDF adentro también cuenta (trabajos viejos / tests)', isStickerSheet({ stickers: { pdfBase64: 'AAAA' } }));
t('la hoja es el papel', tpl.pageWidthMm === 320 && tpl.pageHeightMm === 450);
t('sin fondo propio (las marcas las dibuja la app)', tpl.pdfBase64 === null);
t('el PDF va por id, no adentro', tpl.stickers.pdfId === 'a'.repeat(40) && !('pdfBase64' in tpl.stickers));
t('corrimiento guardado', tpl.stickers.offsetXmm === 11.5 && tpl.stickers.offsetYmm === 15 && tpl.stickers.artWmm === 297);
t('3 hojas fijas', fixedPageCount(tpl) === 3 && tpl.pageCount === 3);
t('cortes por hoja', cutCounts(tpl).join() === '0,2,1');
t('cortes corridos al papel', cutsForPage(tpl, 1)[0][0][0] === 21.5 && cutsForPage(tpl, 1)[0][0][1] === 25);
t('hoja sin corte: lista vacía', cutsForPage(tpl, 0).length === 0);
t('"se corta": sí, aunque la primera hoja no tenga', hasCuts(tpl) && tpl.cortes.length === 2);
t('un corte por hoja', cutPageCount(tpl) === 3);
const conId = { ...tpl, cutId: 'abc' };
t('nombre del corte por hoja', cutIdForPage(conId, 0) === 'abc' && cutIdForPage(conId, 1) === 'abc-h2' && cutIdForPage(conId, 2) === 'abc-h3');
t('marcas a 10 mm, con QR', tpl.markMarginMm === 10 && tpl.conQr === true);
t('recuerda lo elegido', tpl.stickers.receta.modos[2] === 'contorno' && tpl.stickers.receta.bordeMm === 2);
const sinNada = buildStickerTemplate({ name: 'x', pdfId: 'b'.repeat(40), paginas, paper: { w: 320, h: 450 }, cortesArte: [[], [], []] });
t('ninguna hoja con corte → no se corta', !hasCuts(sinNada));

console.log(`${ok} OK, ${mal} fallas`);
process.exit(mal ? 1 : 0);
