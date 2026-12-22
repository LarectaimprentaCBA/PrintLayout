// Pantalla principal / pestañas (auditoría v0.1.242, tanda de medios):
//   M9.11  cambiar entre dos pestañas con el mismo nombre de corte NO reescribe el .plt
//   M9.9   con corte lineal, Margen/Forma/Radio/Agujero no se usan (se muestran apagados)
//   M9.10  "Adaptar a otra hoja" aparece en las pestañas de plantillas guardadas,
//          y adaptar escala también el corte de cada hoja
//   M3.5   Ctrl+Z de "Quitar hoja" devuelve el texto de esa hoja a su lugar
//   M9.8   los cambios del usuario marcan "sin guardar"
//   m9.12  Supr / Ctrl+W / Ctrl+Tab con una ventana abierta; QR "10,5"
// Corre con: node src/lib/__tests__/pantallaPrincipal.test.mjs
import { cutSyncKey, cutSyncShouldWrite } from '../cutSync.js';
import { linearCutIgnores, regenerateGridCuts } from '../cutRegen.js';
import { canAdaptSheet, scaleTemplateToSheet } from '../templateResize.js';
import { withSheetAt, withoutSheet, sheetOf } from '../labelText.js';
import { asUserChange } from '../tabDirty.js';
import { windowOpen } from '../modalOpen.js';
import { parseDecimal, normalizeQrConfigNumbers } from '../qrConfigForm.js';

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};

console.log('\n1) .plt al cambiar de pestaña (M9.11)');
{
  // Dos pestañas con el mismo nombre de corte y distinto corte.
  const A = { id: 'tabtpl_A', cutId: 'tarjetas', cortes: [[[0, 0], [10, 0]]] };
  const B = { id: 'tabtpl_B', cutId: 'tarjetas', cortes: [[[0, 0], [20, 0]]] };
  const sig = (t) => JSON.stringify(t.cortes);
  // Como era antes: recordado solo por nombre de corte.
  const viejo = {};
  const escribeViejo = (t) => {
    if (viejo[t.cutId] === undefined) { viejo[t.cutId] = sig(t); return false; }
    if (viejo[t.cutId] === sig(t)) return false;
    viejo[t.cutId] = sig(t); return true;
  };
  escribeViejo(A);
  check('(antes) solo cambiar a B reescribía el .plt', escribeViejo(B) === true);
  check('(antes) y volver a A lo reescribía otra vez', escribeViejo(A) === true);
  const seen = {};
  check('ver A por primera vez: no escribe', cutSyncShouldWrite(seen, cutSyncKey(A), sig(A)) === false);
  check('cambiar a B: no escribe', cutSyncShouldWrite(seen, cutSyncKey(B), sig(B)) === false);
  check('volver a A: no escribe', cutSyncShouldWrite(seen, cutSyncKey(A), sig(A)) === false);
  const A2 = { ...A, cortes: [[[0, 0], [30, 0]]] };
  check('cambiar el corte EN A: sí escribe', cutSyncShouldWrite(seen, cutSyncKey(A2), sig(A2)) === true);
  check('y una sola vez', cutSyncShouldWrite(seen, cutSyncKey(A2), sig(A2)) === false);
  check('sin nombre de corte: nada', cutSyncKey({ id: 'x' }) === null && cutSyncShouldWrite(seen, null, 'x') === false);
}

console.log('\n2) Corte lineal: qué controles no se usan (M9.9)');
{
  const celdas = [{ x: 10, y: 10, w: 50, h: 30 }, { x: 60, y: 10, w: 50, h: 30 }];
  const base = { celdas, markMarginMm: 10, cutMarginMm: 0, linearCut: true };
  check('lineal + rect: apagados', linearCutIgnores(base) === true);
  check('lineal + contorno: no (manda el contorno)', linearCutIgnores({ ...base, cutShape: 'contour' }) === false);
  check('sin lineal: no', linearCutIgnores({ ...base, linearCut: false }) === false);
  check('corte en S (círculos): no', linearCutIgnores({ ...base, cutShape: 'circle', serpentineCut: true }) === false);
  // Confirmación de que de verdad no hacen nada: el corte sale igual.
  const r0 = JSON.stringify(regenerateGridCuts(base).cortes);
  const otros = [
    { cutMarginMm: 3 }, { cornerRadiusMm: 4 },
    { troquel: { enabled: true, diameterMm: 4, fromTopMm: 5, dxMm: 0 } },
  ];
  check('margen / radio / agujero no cambian el corte lineal',
    otros.every((o) => JSON.stringify(regenerateGridCuts({ ...base, ...o }).cortes) === r0));
  // Con otra Forma el lineal ya no manda (tanda 3, punto 1: solo con Rect).
  check('Círculo / Redond. con lineal tildado: el lineal se ignora',
    [{ cutShape: 'circle' }, { cutShape: 'rounded', cornerRadiusMm: 4 }]
      .every((o) => JSON.stringify(regenerateGridCuts({ ...base, ...o }).cortes) !== r0 && linearCutIgnores({ ...base, ...o }) === false));
}

console.log('\n3) "Adaptar a otra hoja" (M9.10)');
{
  const guardada = { id: 'tabtpl_1', temporal: true, sourceTemplateId: 'tpl_x', pageWidthMm: 325, pageHeightMm: 475, celdas: [] };
  check('pestaña de una plantilla guardada: aparece', canAdaptSheet(guardada) === true);
  check('(antes pedía "no temporal" y todas las pestañas lo son)', guardada.temporal === true);
  check('grilla suelta sin guardar: no', canAdaptSheet({ ...guardada, sourceTemplateId: undefined }) === false);
  check('hoja en blanco: no', canAdaptSheet({ ...guardada, freeSheet: { items: [] } }) === false);
  check('rótulos / mazo / stickers / tags: no',
    !canAdaptSheet({ ...guardada, rotulos: {} }) && !canAdaptSheet({ ...guardada, dobble: {} })
    && !canAdaptSheet(guardada, { isSticker: true }) && !canAdaptSheet(guardada, { isTag: true }));
  const cpp = [[[[0, 0], [100, 0]]], [[[0, 0], [200, 0]]]];
  const t = { pageWidthMm: 200, pageHeightMm: 100, celdas: [], cortes: cpp[0], cortesPorPagina: cpp };
  const s = scaleTemplateToSheet(t, 100, 50);
  check('adaptar escala también el corte de cada hoja', s.cortesPorPagina[1][0][1][0] === 100 && s.cortesPorPagina[0][0][1][0] === 50, JSON.stringify(s.cortesPorPagina));
  check('sin cortes por hoja no agrega nada', scaleTemplateToSheet({ ...t, cortesPorPagina: undefined }, 100, 50).cortesPorPagina === undefined);
}

console.log('\n4) Texto de etiqueta: deshacer "Quitar hoja" (M3.5)');
{
  const lt = { on: true, sizePt: 14, sheets: [{ text: 'Frutilla', sizePt: 14 }, { text: 'Durazno', sizePt: 20 }, { text: 'Limón', sizePt: 14 }] };
  const sacada = lt.sheets[1];
  const sin = withoutSheet(lt, 1);
  check('al quitar la hoja 2, la 2 pasa a ser Limón', sheetOf(sin, 1).text === 'Limón');
  const vuelta = withSheetAt(sin, 1, sacada);
  check('Ctrl+Z: la hoja 2 vuelve con su texto y tamaño', sheetOf(vuelta, 1).text === 'Durazno' && sheetOf(vuelta, 1).sizePt === 20);
  check('y la 3 vuelve a ser Limón (no quedan corridos)', sheetOf(vuelta, 2).text === 'Limón' && vuelta.sheets.length === 3);
  check('hoja que no estaba en la lista: no se toca', withSheetAt(sin, 5, null).sheets.length === 2);
  check('no modifica el original', lt.sheets.length === 3 && sin.sheets.length === 2);
}

console.log('\n5) "Sin guardar" (M9.8)');
{
  const r = asUserChange({ template: { id: 't', cellWhiteBorderMm: 2 } });
  check('un cambio de la plantilla de la pestaña marca sin guardar', r.isDirty === true && r.template.cellWhiteBorderMm === 2);
  check('si no cambia nada, no marca', asUserChange({}).isDirty === undefined);
}

console.log('\n6) Ventana abierta encima (m9.12)');
{
  const docCon = (sel) => ({ querySelector: (q) => (q.split(',').some((p) => sel.includes(p.trim())) ? {} : null) });
  check('con una ventana z-50: hay ventana', windowOpen(docCon(['.fixed.inset-0.z-50'])) === true);
  check('con una ventana z-[60] (encima de otra): hay ventana', windowOpen(docCon(['.fixed.inset-0.z-\\[60\\]'])) === true);
  check('sin ventanas: no', windowOpen(docCon([])) === false);
  check('sin documento: no', windowOpen(null) === false);
}

console.log('\n7) QR: números con coma (m9.12)');
{
  check('"10,5" → 10.5', parseDecimal('10,5') === 10.5);
  check('"9.5" → 9.5', parseDecimal('9.5') === 9.5);
  check('número tal cual', parseDecimal(8) === 8);
  check('"abc" → no es número', Number.isNaN(parseDecimal('abc')));
  check('"" → no es número', Number.isNaN(parseDecimal('')));
  const ok = normalizeQrConfigNumbers({ qrSizeMm: '10,5', qrBottomMm: '9,5', printScalePct: '100,2', plotterSettleMs: 1200, plotterIP: '1.2.3.4' });
  check('se guarda con los números convertidos', ok.ok && ok.cfg.qrSizeMm === 10.5 && ok.cfg.qrBottomMm === 9.5 && ok.cfg.printScalePct === 100.2 && ok.cfg.plotterIP === '1.2.3.4');
  const mal = normalizeQrConfigNumbers({ qrSizeMm: '10,5mm' });
  check('mal escrito: no se guarda y dice cuál', mal.ok === false && /Tamaño del QR/.test(mal.error), mal.error);
  // Lo que hacía el guardado con "10,5": Number('10,5') = NaN → valor de fábrica.
  check('(antes) Number("10,5") no era número', Number.isNaN(Number('10,5')));
}

console.log(`\nPANTALLA PRINCIPAL: ${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
