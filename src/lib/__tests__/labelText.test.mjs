// Texto en la etiqueta (un texto distinto por hoja): el cálculo puro.
// Corre con: npm run test:texto-etiqueta
import {
  hasLabelText, defaultBox, normLabelText, sheetOf, withSheet, withoutSheet, withNewSheet,
  clampBox, balancedLines, layoutLabel, placeLines, hexToRgb01, clampSizePt, ptToMm,
  normRot, layoutBox, rotatePoint,
} from '../labelText.js';

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const cerca = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;

// Tipografía de mentira: cada letra mide medio tamaño de ancho.
const measurePt = (s, size) => s.length * size * 0.5;
const MM_TO_PT = 72 / 25.4;

console.log('\n1) Prendido / apagado y valores de arranque');
{
  const cell = { x: 10, y: 10, w: 50, h: 40 };
  check('sin nada: no lleva texto', hasLabelText({}) === false && hasLabelText(null) === false);
  check('apagado: no lleva', hasLabelText({ labelText: { on: false, box: { x: 0, y: 0, w: 10, h: 5 } } }) === false);
  check('prendido con recuadro: lleva', hasLabelText({ labelText: { on: true, box: { x: 0, y: 0, w: 10, h: 5 } } }) === true);
  const b = defaultBox(cell);
  check('recuadro de arranque: adentro del casillero', b.x >= 0 && b.y >= 0 && b.x + b.w <= cell.w && b.y + b.h <= cell.h, JSON.stringify(b));
  check('…centrado a lo ancho', cerca(b.x + b.w / 2, cell.w / 2));
  const n = normLabelText({ on: true }, cell);
  check('completa lo que falta', n.on === true && n.color === '#000000' && n.align === 'center' && n.sizePt === 14 && n.sheets.length === 0 && n.font === null);
  const raro = normLabelText({ on: true, color: 'rojo', align: 'arriba', sizePt: -3, sheets: [{ text: 5 }, null] }, cell);
  check('valores raros: vuelve a lo seguro', raro.color === '#000000' && raro.align === 'center' && raro.sizePt === 14 && raro.sheets[0].text === '5' && raro.sheets[1].text === '');
  check('tamaño: de a medio punto y con topes', clampSizePt(14.3) === 14.5 && clampSizePt(1) === 3 && clampSizePt(9999) === 300 && clampSizePt('x', 10) === 10);
}

console.log('\n2) Un texto por hoja');
{
  let lt = { on: true, sizePt: 12, sheets: [] };
  check('hoja sin escribir: vacía, con el tamaño general', JSON.stringify(sheetOf(lt, 3)) === '{"text":"","sizePt":12}');
  lt = withSheet(lt, 2, { text: 'Durazno' });
  check('escribir en la hoja 3 crea las anteriores vacías', lt.sheets.length === 3 && lt.sheets[0].text === '' && lt.sheets[2].text === 'Durazno');
  lt = withSheet(lt, 0, { text: 'Frutilla', sizePt: 20 });
  lt = withSheet(lt, 2, { sizePt: 9 });
  check('cada hoja con SU tamaño', lt.sheets[0].sizePt === 20 && lt.sheets[1].sizePt === 12 && lt.sheets[2].sizePt === 9);
  check('cambiar el tamaño no borra el texto', lt.sheets[2].text === 'Durazno');
  const mas = withNewSheet(lt, 3);
  check('hoja nueva al final: vacía, con el tamaño de la anterior', mas.sheets.length === 4 && mas.sheets[3].text === '' && mas.sheets[3].sizePt === 9);
  const menos = withoutSheet(lt, 1);
  check('quitar la hoja 2: las de abajo suben', menos.sheets.length === 2 && menos.sheets[0].text === 'Frutilla' && menos.sheets[1].text === 'Durazno');
  check('no cambia el original', lt.sheets.length === 3);
}

console.log('\n3) El recuadro no se sale del casillero');
{
  const cell = { w: 50, h: 40 };
  check('adentro: queda igual', JSON.stringify(clampBox({ x: 5, y: 5, w: 20, h: 10 }, cell)) === '{"x":5,"y":5,"w":20,"h":10}');
  check('se sale por la derecha: vuelve', clampBox({ x: 45, y: 5, w: 20, h: 10 }, cell).x === 30);
  check('más grande que el casillero: se achica', clampBox({ x: -5, y: -5, w: 90, h: 90 }, cell).w === 50 && clampBox({ x: -5, y: -5, w: 90, h: 90 }, cell).h === 40);
  check('mínimo 2 mm', clampBox({ x: 5, y: 5, w: 0.1, h: 0.1 }, cell).w === 2);
}

console.log('\n4) Renglones parejos');
{
  const m = (s) => s.length;
  check('1 renglón: todo junto', balancedLines(['a', 'b', 'c'], 1, m).join('|') === 'a b c');
  check('2 renglones: parte parejo', balancedLines('Mermelada de frutilla casera'.split(' '), 2, m).join('|') === 'Mermelada de|frutilla casera', balancedLines('Mermelada de frutilla casera'.split(' '), 2, m).join('|'));
  check('3 renglones', balancedLines('uno dos tres cuatro cinco seis'.split(' '), 3, m).length === 3);
  check('más renglones que palabras: uno por palabra', balancedLines(['hola', 'mundo'], 3, m).join('|') === 'hola|mundo');
  check('una sola palabra: no se parte', balancedLines(['Supercalifragilístico'], 2, m).length === 1);
}

console.log('\n5) Tamaño de la letra dentro del recuadro');
{
  // Recuadro de 40 × 10 mm = 113,4 × 28,3 pt.
  const base = { boxWmm: 40, boxHmm: 10, measurePt };
  const corto = layoutLabel({ ...base, text: 'Miel', sizePt: 14 });
  check('texto corto: un renglón al tamaño pedido', corto.lines.join('|') === 'Miel' && corto.fontSizePt === 14 && corto.shrunk === false);
  const nunca = layoutLabel({ ...base, text: 'Miel', sizePt: 8 });
  check('nunca agranda más que lo pedido', nunca.fontSizePt === 8);
  // 30 letras a 14 pt = 210 pt de ancho: no entra en 113 pt en un renglón.
  const largo = layoutLabel({ ...base, text: 'Mermelada de frutilla sin azucar', sizePt: 14 });
  check('texto largo: pasa a dos renglones antes que achicar', largo.lines.length === 2, JSON.stringify(largo));
  check('…y entra a lo ancho', largo.lines.every((l) => measurePt(l, largo.fontSizePt) <= 40 * MM_TO_PT + 0.1));
  check('…y a lo alto', largo.lines.length * largo.fontSizePt * 1.15 <= 10 * MM_TO_PT + 0.01);
  const enorme = layoutLabel({ ...base, text: 'Supercalifragilisticoespialidoso', sizePt: 14 });
  check('una palabra larguísima: se achica lo justo', enorme.lines.length === 1 && enorme.shrunk === true && cerca(measurePt(enorme.lines[0], enorme.fontSizePt), 40 * MM_TO_PT, 0.2), JSON.stringify(enorme));
  const conEnter = layoutLabel({ ...base, text: 'Dulce de\nleche', sizePt: 10 });
  check('con Enter: respeta esos renglones', conEnter.lines.join('|') === 'Dulce de|leche' && conEnter.fontSizePt === 10);
  const enterDeMas = layoutLabel({ ...base, text: '\nDulce\n\n', sizePt: 10 });
  check('Enter de más al principio o al final: no cuentan', enterDeMas.lines.join('|') === 'Dulce');
  const vacio = layoutLabel({ ...base, text: '   ', sizePt: 10 });
  check('hoja sin texto: no dibuja nada', vacio.lines.length === 0 && vacio.shrunk === false);
  const alto = layoutLabel({ boxWmm: 80, boxHmm: 4, measurePt, text: 'Miel', sizePt: 40 });
  check('recuadro bajito: se achica por el alto', alto.shrunk && alto.fontSizePt * 1.15 <= 4 * MM_TO_PT + 0.01, JSON.stringify(alto));
}

console.log('\n6) Dónde va cada renglón');
{
  const box = { x: 5, y: 20, w: 40, h: 10 };
  const size = ptToMm(10); // 3,53 mm
  const uno = placeLines({ lines: ['Miel'], fontSizePt: 10, box, align: 'center', ascent: 0.8, descent: 0.2 });
  check('centrado: al medio del recuadro', uno[0].anchor === 'middle' && cerca(uno[0].x, 25));
  // Un renglón: el bloque mide 1 × tamaño; centrado → arriba = 20 + (10 − 3,53)/2; base = arriba + 0,8 × tamaño.
  check('centrado en alto', cerca(uno[0].y, 20 + (10 - size) / 2 + 0.8 * size), String(uno[0].y));
  const izq = placeLines({ lines: ['Miel'], fontSizePt: 10, box, align: 'left' });
  const der = placeLines({ lines: ['Miel'], fontSizePt: 10, box, align: 'right' });
  check('izquierda y derecha: pegado a cada borde', izq[0].anchor === 'start' && izq[0].x === 5 && der[0].anchor === 'end' && der[0].x === 45);
  const dos = placeLines({ lines: ['Dulce de', 'leche'], fontSizePt: 10, box, ascent: 0.8, descent: 0.2 });
  check('dos renglones: separados 1,15 × tamaño', cerca(dos[1].y - dos[0].y, size * 1.15));
  const medio = (dos[0].y - 0.8 * size + dos[1].y + 0.2 * size) / 2;
  check('…y el bloque centrado en el recuadro', cerca(medio, 25), String(medio));
  check('sin renglones: nada', placeLines({ lines: [], fontSizePt: 10, box }).length === 0);
  check('color para el PDF', hexToRgb01('#ff8000').map((v) => Math.round(v * 100)).join() === '100,50,0' && hexToRgb01('nada').join() === '0,0,0');
}

console.log('\n7) Texto girado (etiquetas puestas de costado)');
{
  check('giro: solo cuartos de vuelta', normRot(90) === 90 && normRot(360) === 0 && normRot(-90) === 270 && normRot(100) === 90 && normRot('x') === 0 && normRot(undefined) === 0);
  check('plantilla vieja sin giro: derecho', normLabelText({ on: true }, { w: 50, h: 40 }).rot === 0);
  check('se guarda el giro', normLabelText({ on: true, rot: 270 }, { w: 50, h: 40 }).rot === 270);
  const box = { x: 10, y: 20, w: 40, h: 10 }; // centro (30, 25)
  check('derecho o cabeza abajo: el mismo recuadro', JSON.stringify(layoutBox(box, 0)) === JSON.stringify(box) && JSON.stringify(layoutBox(box, 180)) === JSON.stringify(box));
  const ac = layoutBox(box, 90);
  check('de costado: ancho y alto cambiados, mismo centro', ac.w === 10 && ac.h === 40 && cerca(ac.x + ac.w / 2, 30) && cerca(ac.y + ac.h / 2, 25), JSON.stringify(ac));
  // Un recuadro ALTO (10 × 40) con el texto de costado deja escribir a lo largo.
  const alto = { x: 0, y: 0, w: 10, h: 40 };
  const vb = layoutBox(alto, 90);
  const lay = layoutLabel({ text: 'Frutilla', sizePt: 14, boxWmm: vb.w, boxHmm: vb.h, measurePt });
  check('en un recuadro alto, girado entra al tamaño pedido', lay.fontSizePt === 14 && lay.lines.length === 1);
  const sinGirar = layoutLabel({ text: 'Frutilla', sizePt: 14, boxWmm: alto.w, boxHmm: alto.h, measurePt });
  check('…y sin girar tendría que achicarse', sinGirar.shrunk === true);
  // Giro horario con la Y hacia abajo: lo que está a la derecha del centro pasa a estar abajo.
  const p90 = rotatePoint(40, 25, 30, 25, 90);
  check('90°: la derecha pasa abajo', cerca(p90.x, 30) && cerca(p90.y, 35), JSON.stringify(p90));
  const p180 = rotatePoint(40, 27, 30, 25, 180);
  check('180°: al otro lado del centro', cerca(p180.x, 20) && cerca(p180.y, 23));
  const p270 = rotatePoint(40, 25, 30, 25, 270);
  check('270°: la derecha pasa arriba', cerca(p270.x, 30) && cerca(p270.y, 15));
  const p0 = rotatePoint(40, 27, 30, 25, 0);
  check('0°: no se mueve', p0.x === 40 && p0.y === 27);
}

console.log(`\nRESULTADO: ${pass} OK, ${fail} FALLAS`);
process.exitCode = fail ? 1 : 0;
