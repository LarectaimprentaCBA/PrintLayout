// Vista previa con "Tamaño de hoja" distinto: el diseño centrado en el papel
// real, como sale impreso. Las cuentas tienen que coincidir con las de la
// impresión (exportPdf centra igual) y con el corte (cutForPaper).
// Corre con: node src/lib/__tests__/paperPreview.test.mjs
import { paperLayout } from '../paperPreview.js';
import { cutForPaper } from '../cutRegen.js';

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); } else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const cerca = (a, b) => Math.abs(a - b) < 1e-9;

const tpl = { pageWidthMm: 325, pageHeightMm: 475 };

// Sin hoja distinta: todo igual que siempre.
{
  const l = paperLayout(tpl, null);
  check('sin papel → no hay hoja distinta', l.hasPaper === false);
  check('sin papel → papel = plantilla', l.paperWmm === 325 && l.paperHmm === 475);
  check('sin papel → sin corrimiento', l.paperOffXmm === 0 && l.paperOffYmm === 0);
  check('sin papel → caja = plantilla', l.boxWmm === 325 && l.boxHmm === 475);
  check('sin papel → todo en 0,0', l.paperXmm === 0 && l.tplXmm === 0 && l.paperYmm === 0 && l.tplYmm === 0);
}
check('papel igual a la plantilla → no cuenta como distinto', paperLayout(tpl, { widthMm: 325, heightMm: 475 }).hasPaper === false);
check('papel con medidas vacías → se ignora', paperLayout(tpl, { widthMm: 0, heightMm: null }).hasPaper === false);
check('sin plantilla → no rompe', paperLayout(null, null).hasPaper === false);

// Papel MÁS CHICO (el caso del taller: plantillas de 325×475 en hojas 322×472).
{
  const l = paperLayout(tpl, { widthMm: 322, heightMm: 472 });
  check('más chico → hoja distinta', l.hasPaper === true);
  check('más chico → el diseño se sale 1,5 mm por lado', cerca(l.paperOffXmm, -1.5) && cerca(l.paperOffYmm, -1.5));
  check('más chico → la caja es el diseño', l.boxWmm === 325 && l.boxHmm === 475);
  check('más chico → el papel queda centrado adentro', cerca(l.paperXmm, 1.5) && cerca(l.paperYmm, 1.5));
  check('más chico → el diseño arranca en la caja', l.tplXmm === 0 && l.tplYmm === 0);
}

// Papel MÁS GRANDE.
{
  const l = paperLayout({ pageWidthMm: 297, pageHeightMm: 420 }, { widthMm: 320, heightMm: 450 });
  check('más grande → diseño corrido hacia adentro', cerca(l.paperOffXmm, 11.5) && cerca(l.paperOffYmm, 15));
  check('más grande → la caja es el papel', l.boxWmm === 320 && l.boxHmm === 450);
  check('más grande → el diseño centrado en la caja', cerca(l.tplXmm, 11.5) && cerca(l.tplYmm, 15));
}

// Coincide con el corte: en las grillas (marcas de la app) cutForPaper corre los
// cortes lo mismo que el diseño, así que en la pantalla siguen pegados al diseño.
{
  const grilla = { pageWidthMm: 325, pageHeightMm: 475 };
  const papel = { widthMm: 322, heightMm: 472 };
  const l = paperLayout(grilla, papel);
  const r = cutForPaper(grilla, [[[10, 20], [30, 40]]], papel);
  check('corte de grilla corrido igual que el diseño',
    cerca(r.cortes[0][0][0], 10 + l.paperOffXmm) && cerca(r.cortes[0][0][1], 20 + l.paperOffYmm));
  check('corte de grilla medido contra el papel', r.pageWidthMm === l.paperWmm && r.pageHeightMm === l.paperHmm);
  // Plantilla con corte dentro del PDF: el corte no se toca (viaja con el diseño).
  const pdf = { ...grilla, pdfBase64: 'x' };
  const r2 = cutForPaper(pdf, [[[10, 20]]], papel);
  check('corte de PDF sin tocar', r2.cortes[0][0][0] === 10 && r2.cortes[0][0][1] === 20);
}

console.log(`\n${pass} OK, ${fail} fallas`);
if (fail) process.exit(1);
