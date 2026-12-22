// Auditoría v0.1.242, tanda de hallazgos MEDIOS: contorno y armado de hojas.
//   M2.6  contorno con borde blanco          M7.5  "Cantidad por foto" y la reserva del QR
//   M2.7  "Cantidad por foto" en contorno    M7.6  medidas múltiples ≠ acomodo por tamaño
//   M2.8  dos trazados a la vez              M7.7  posar mazo: giro del dorso
//   m2.9  "Vaciar" y el corte de contorno    M7.8  corte lineal/continuo ocultos
//                                            M7.10 dorso propio de PDF espejado
//                                            m7.12 grilla con calce exacto
// Corre con: node src/lib/__tests__/contornoArmado.test.mjs
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
register(pathToFileURL(path.join(AQUI, 'helpers', 'fakeReactLoader.mjs')));

const { contourCutsByAssignments } = await import('../stickerContour.js');
const { huella } = await import('../pdfRegion.js');
const { contourBorderSignature, createLatestWins, contourCarryFor, contourClearPatch } = await import('../contourSheet.js');
const { packImagesByFixedDimension, sizeRecipeOf, qrReserveMm } = await import('../imagePacking.js');
const { quarterTurnsForPose } = await import('../poseRotation.js');
const { computeGrid, cutsForGridMode, gridCutModes } = await import('../grid.js');
const { backPairOrder, cellPositions } = await import('../templates.js');
const { renderHook } = await import('./helpers/fakeReact.mjs');
const { useLayoutEditor } = await import('../../hooks/useLayoutEditor.js');

let pass = 0; let fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); } else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const bbox = (polys) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};
const casi = (a, b, tol = 0.02) => Math.abs(a - b) <= tol;

// ---------------------------------------------------------------- M2.6
console.log('M2.6 contorno con borde blanco');
{
  // Trazado = la imagen entera (foto sin fondo recortable): el corte tiene que
  // ir donde se IMPRIME la foto, que con borde va achicada adentro de la celda.
  const dataUrl = 'data:image/png;base64,' + 'Q'.repeat(300);
  const sc = { maskedW: 1000, maskedH: 1000, contours: [{ isOuter: true, area: 1, points: [[0, 0], [1, 0], [1, 1], [0, 1]] }] };
  const cache = new Map([['a', { sc, traceKey: 'x', contentKey: huella(dataUrl) }]]);
  const cells = [{ x: 0, y: 0, w: 60, h: 60 }];
  const params = { outerBorder: true, smoothMm: 0 };
  const corte = async (image, extra = {}) => bbox(await contourCutsByAssignments(['a'], cells, new Map([['a', image]]), {
    params: { ...params, ...extra }, cache, cacheOnly: true,
  }));
  const sin = await corte({ dataUrl, width: 1000, height: 1000 });
  check('sin borde: el corte ocupa la celda (como siempre)', casi(sin.x, 0) && casi(sin.w, 60), JSON.stringify(sin));
  const hoja = await corte({ dataUrl, width: 1000, height: 1000 }, { whiteBorderMm: 5 });
  check('borde de la hoja 5 mm: el corte va sobre la foto (5..55)', casi(hoja.x, 5) && casi(hoja.y, 5) && casi(hoja.w, 50) && casi(hoja.h, 50), JSON.stringify(hoja));
  const propio = await corte({ dataUrl, width: 1000, height: 1000, frame: { whiteBorderMm: 8 } }, { whiteBorderMm: 5 });
  check('borde propio de la imagen (8 mm) manda sobre el de la hoja', casi(propio.x, 8) && casi(propio.w, 44), JSON.stringify(propio));
  const scAp = { maskedW: 2000, maskedH: 1000, contours: sc.contours };
  const cacheAp = new Map([['a', { sc: scAp, traceKey: 'x', contentKey: huella(dataUrl) }]]);
  const apaisada = bbox(await contourCutsByAssignments(['a'], cells, new Map([['a', { dataUrl, width: 2000, height: 1000 }]]), {
    params: { ...params, whiteBorderMm: 5 }, cache: cacheAp, cacheOnly: true,
  }));
  // Foto 2:1 "Enteras" en 50×50 → 50×25 centrada → x 5..55, y 17,5..42,5.
  check('foto apaisada con borde: entera dentro de la caja interior', casi(apaisada.x, 5) && casi(apaisada.w, 50) && casi(apaisada.y, 17.5) && casi(apaisada.h, 25), JSON.stringify(apaisada));

  const tpl = { cutShape: 'contour', cellWhiteBorderMm: 0 };
  const im = new Map([['a', { dataUrl }], ['b', { dataUrl, frame: { whiteBorderMm: 0 } }]]);
  check('firma: sin ningún borde no cambia la firma de siempre', contourBorderSignature(tpl, ['a', 'b'], im) === undefined);
  const s1 = JSON.stringify(contourBorderSignature({ ...tpl, cellWhiteBorderMm: 3 }, ['a'], im));
  const s2 = JSON.stringify(contourBorderSignature({ ...tpl, cellWhiteBorderMm: 4 }, ['a'], im));
  check('firma: cambiar el borde de la hoja la cambia (re-mapea)', !!s1 && s1 !== s2, `${s1} / ${s2}`);
  const im2 = new Map([['a', { dataUrl, frame: { whiteBorderMm: 2 } }]]);
  check('firma: el borde propio de una imagen también cuenta', contourBorderSignature(tpl, ['a'], im2) !== undefined);
  check('firma: en grillas no hay firma de contorno', contourBorderSignature({ cutShape: 'rect', cellWhiteBorderMm: 3 }, ['a'], im) === undefined);
}

// ---------------------------------------------------------------- M2.7
console.log('M2.7 "Cantidad por foto" sobre una hoja por contorno');
{
  const src = {
    cutShape: 'contour', cortes: [[[0, 0], [1, 1]]], contourBleedMm: 1.5, contourTolerance: 40,
    contourByImage: { a: { bleedMm: 2 } }, cellWhiteBorderMm: 2, fitMode: 'contain', name: 'x',
  };
  const c = contourCarryFor(src);
  check('la hoja nueva sigue por contorno', c?.cutShape === 'contour');
  check('…sin el corte viejo (se traza con las fotos en su lugar nuevo)', Array.isArray(c?.cortes) && c.cortes.length === 0 && c.cortesPorPagina === undefined);
  check('…con los mismos ajustes', c.contourBleedMm === 1.5 && c.contourTolerance === 40 && c.contourByImage?.a?.bleedMm === 2 && c.cellWhiteBorderMm === 2);
  check('…sin copiar otras cosas de la plantilla', !('name' in c));
  check('grilla normal: no aplica (arma su corte de casilleros)', contourCarryFor({ cutShape: 'rect' }) === null);
}

// ---------------------------------------------------------------- M2.8
console.log('M2.8 dos trazados a la vez: gana el último pedido');
{
  const t = createLatestWins();
  // Trazado viejo (lento) y nuevo (rápido): el nuevo termina primero.
  const viejo = t.start('tab1');
  const nuevo = t.start('tab1');
  check('el nuevo escribe', nuevo.commit() === true);
  check('el viejo, que termina después, NO pisa', viejo.commit() === false);
  // En orden normal escriben los dos.
  const a = t.start('tab1'); const b = t.start('tab1');
  check('en orden: primero el viejo…', a.commit() === true);
  check('…y después el nuevo', b.commit() === true);
  // Otra pestaña no anula lo de esta.
  const tab1 = t.start('tab1'); const tab2 = t.start('tab2');
  check('otra pestaña escribe', tab2.commit() === true);
  check('…y no anula el cálculo de esta', tab1.commit() === true);
  // Un pedido nuevo que no llega a escribir no anula al anterior.
  const lento = t.start('tab1'); t.start('tab1'); // re-mapeo que no escribe
  check('pedido nuevo sin escribir: el anterior escribe igual', lento.commit() === true);

  // Carrera real con el motor de contorno: el trazado viejo termina último.
  const dataUrl = 'data:image/png;base64,' + 'R'.repeat(200);
  const sc = (f) => ({ maskedW: 100, maskedH: 100, contours: [{ isOuter: true, area: 1, points: [[f, f], [1 - f, f], [1 - f, 1 - f], [f, 1 - f]] }] });
  const cells = [{ x: 0, y: 0, w: 50, h: 50 }];
  let escrito = null;
  const correr = async (scImg, demoraMs) => {
    const turno = t.start('tabC');
    const cache = new Map([['a', { sc: scImg, traceKey: 'k', contentKey: huella(dataUrl) }]]);
    const cortes = await contourCutsByAssignments(['a'], cells, new Map([['a', { dataUrl, width: 100, height: 100 }]]), {
      params: { outerBorder: true, smoothMm: 0 }, cache, cacheOnly: true,
    });
    await new Promise((r) => setTimeout(r, demoraMs));
    if (turno.commit()) escrito = cortes;
  };
  await Promise.all([correr(sc(0.1), 40), correr(sc(0.3), 5)]);
  const bb = bbox(escrito);
  check('carrera: queda el corte del ÚLTIMO pedido (no el del trazado lento)', casi(bb.w, 20), JSON.stringify(bb));
}

// ---------------------------------------------------------------- m2.9
console.log('m2.9 "Vaciar" en una hoja por contorno');
{
  const p = contourClearPatch({ cutShape: 'contour', cortes: [[[0, 0], [1, 0]]], cortesPorPagina: [[[[0, 0], [1, 0]]]] });
  check('borra el corte de las fotos que se sacaron', p && p.cortes.length === 0 && p.cortesPorPagina === undefined);
  check('…y olvida la firma de las fotos (vuelven → se traza de nuevo)', 'contourAppliedAssignSig' in p && p.contourAppliedAssignSig === undefined);
  check('grilla: el corte es de los casilleros, no se toca', contourClearPatch({ cutShape: 'rect', cortes: [[[0, 0], [1, 0]]] }) === null);
  check('contorno ya sin corte: nada que hacer', contourClearPatch({ cutShape: 'contour', cortes: [] }) === null);
}

// ---------------------------------------------------------------- M7.5
console.log('M7.5 "Cantidad por foto" conserva la reserva del QR');
{
  const qr = { qrBottomMm: 9.5, qrSizeMm: 8 };
  // Plantilla como la deja Auto-acomodar con "Con QR" (receta sin la reserva).
  const tpl = { conQr: true, autoPack: { mode: 'size', fixedDim: 'alto', fixedValueMm: 46, marginX: 5, marginY: 5, spacingX: 2, spacingY: 2 } };
  const receta = sizeRecipeOf(tpl);
  const reserva = qrReserveMm({ conQr: tpl.conQr, ...qr, marginY: receta.marginY });
  check('reserva = misma cuenta que el modal (9,5 + 4 + 2 − 5 = 10,5 mm)', casi(reserva, 10.5), String(reserva));
  check('sin QR no reserva', qrReserveMm({ conQr: false, ...qr, marginY: 5 }) === 0);
  const imgs = Array.from({ length: 60 }, () => ({ naturalWidth: 1500, naturalHeight: 1000 }));
  const base = { images: imgs, fixedDim: receta.fixedDim, fixedValueMm: receta.fixedValueMm, paperW: 210, paperH: 297, marginX: receta.marginX, spacingX: receta.spacingX, spacingY: receta.spacingY, multiPage: true };
  const antes = packImagesByFixedDimension({ ...base, marginY: receta.marginY });
  const ahora = packImagesByFixedDimension({ ...base, marginY: receta.marginY + reserva });
  const zonaQr = 297 - (qr.qrBottomMm + qr.qrSizeMm / 2 + 1); // arriba del QR
  const pisa = (pk) => pk.cells.some((c) => c.y + c.h > zonaQr + 0.01);
  check('ANTES (como en 0.1.243): la última fila caía sobre el QR', pisa(antes));
  check('AHORA: ninguna celda entra en la franja del QR', !pisa(ahora));
}

// ---------------------------------------------------------------- M7.6
console.log('M7.6 medidas múltiples no es "acomodar por tamaño"');
{
  const celdas = [
    { id: 0, x: 5, y: 5, w: 90, h: 50, shape: 'rect' },
    { id: 1, x: 100, y: 5, w: 60, h: 50, shape: 'rect' },
  ];
  check('medidas múltiples con un alto común → NO es por tamaño', sizeRecipeOf({ multiSize: true, pages: [{ celdas }] }) === null);
  check('casilleros con forma propia (sin la marca) → tampoco', sizeRecipeOf({ pages: [{ celdas }] }) === null);
  check('plantilla de PDF → tampoco', sizeRecipeOf({ pdfBase64: 'x', celdas: celdas.map(({ shape, ...c }) => c) }) === null);
  const vieja = { pages: [{ celdas: celdas.map(({ shape, ...c }) => c) }] };
  const r = sizeRecipeOf(vieja);
  check('acomodo por tamaño viejo (sin receta guardada) se sigue reconociendo', r?.fixedDim === 'alto' && r.fixedValueMm === 50, JSON.stringify(r));
  check('con receta guardada, manda la receta', sizeRecipeOf({ autoPack: { mode: 'size', fixedDim: 'ancho', fixedValueMm: 30 } })?.fixedDim === 'ancho');
}

// ---------------------------------------------------------------- M7.7
console.log('M7.7 posar mazo: el dorso queda derecho al dar vuelta la hoja');
{
  // Vectores en la vista del FRENTE (x a la derecha, y hacia abajo).
  // Girar 90° horario en pantalla: (x, y) → (−y, x). "Arriba" = (0, −1).
  const giraCW = ([x, y]) => [-y, x];
  const arribaCon = (vueltas) => { let v = [0, -1]; for (let k = 0; k < vueltas % 4; k++) v = giraCW(v); return v; };
  const igual = (a, b) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
  // El dorso se dibuja derecho en SU vista; al dar vuelta la hoja esa vista
  // queda espejada respecto de la del frente (eje x = libro, eje y = calendario).
  const fisico = (v, eje) => (eje === 'x' ? [-v[0], v[1]] : [v[0], -v[1]]);
  // Relación frente/dorso de UNA tarjeta: ¿el "arriba" del dorso, puesto en la
  // hoja, coincide con el del frente? (true = derecho al dar vuelta la tarjeta
  // sobre su eje vertical).
  const relacion = (eje, rot180, vFrente, vDorso) => igual(
    fisico(arribaCon(vDorso + (rot180 ? 2 : 0)), eje),
    arribaCon(vFrente),
  );
  for (const [eje, rot180] of [['x', false], ['y', true], ['x', true], ['y', false]]) {
    const sinGirar = relacion(eje, rot180, 0, 0);
    const antes = relacion(eje, rot180, 1, 1);
    const ahora = relacion(eje, rot180, quarterTurnsForPose('front', true), quarterTurnsForPose('back', true));
    const nombre = `espejo ${eje}${rot180 ? ' + rotar dorso' : ''}`;
    check(`${nombre}: girada queda IGUAL que sin girar`, ahora === sinGirar);
    if (eje === 'x' && !rot180) {
      check('libro sin rotar (el del taller): sin girar el dorso queda derecho', sinGirar === true);
      check('ANTES (los dos horario): dorso cabeza abajo', antes === false);
    }
  }
  check('sin giro no se toca nada', quarterTurnsForPose('back', false) === 0 && quarterTurnsForPose('front', false) === 0);
}

// ---------------------------------------------------------------- M7.8
console.log('M7.8 grilla: corte lineal / continuo ocultos no mandan');
{
  check('círculo con "Corte lineal" tildado de antes → no vale', gridCutModes({ cutShape: 'circle', linearCut: true }).linearCut === false);
  check('rectángulo con "Corte continuo" tildado de antes → no vale', gridCutModes({ cutShape: 'rect', serpentineCut: true }).serpentineCut === false);
  check('cada uno con su forma sí vale', gridCutModes({ cutShape: 'rect', linearCut: true }).linearCut && gridCutModes({ cutShape: 'circle', serpentineCut: true }).serpentineCut);
  const cells = [{ x: 10, y: 10, w: 40, h: 40 }, { x: 50, y: 10, w: 40, h: 40 }];
  const cortes = cutsForGridMode(cells, { cutShape: 'circle', linearCut: true });
  check('círculos con lineal tildado: salen círculos, no líneas rectas', cortes.length === 2 && cortes.every((p) => p.length > 10), cortes.map((p) => p.length).join(','));
}

// ---------------------------------------------------------------- M7.10
console.log('M7.10 dorso propio de PDF con posado asimétrico');
{
  // Hoja 300×200, dos tarjetas de 90×50 corridas a la izquierda (asimétrico).
  // Como lee el PDF parse_template.py: cajas ordenadas arriba→abajo, izq→der.
  const ordenar = (cs) => cs.slice().sort((a, b) => (Math.round(a.y / 5) - Math.round(b.y / 5)) || (a.x - b.x)).map((c, i) => ({ ...c, id: i }));
  const frente = ordenar([{ x: 10, y: 20, w: 90, h: 50 }, { x: 110, y: 20, w: 90, h: 50 }, { x: 10, y: 80, w: 90, h: 50 }]);
  // El dorso dibujado como se imprime (espejo izquierda-derecha del frente).
  const dorso = ordenar(frente.map((c) => ({ ...c, x: 300 - c.x - c.w })));
  const tpl = { pageWidthMm: 300, pageHeightMm: 200, doubleSided: true, celdas: frente, celdasDorso: dorso };
  const detras = (i) => { const c = frente[i]; return { x: 300 - c.x - c.w, y: c.y }; };
  const enLugar = (cell, p) => casi(cell.x, p.x, 0.5) && casi(cell.y, p.y, 0.5);
  check('ANTES: la caja 0 del dorso NO está detrás de la 0 del frente', !enLugar(dorso[0], detras(0)));
  const orden = backPairOrder(tpl);
  check('se encuentra el par de cada caja', Array.isArray(orden) && orden.length === 3, JSON.stringify(orden));
  check('cada frente con el dorso que tiene DETRÁS', orden.every((j, i) => enLugar(dorso[j], detras(i))), JSON.stringify(orden));
  check('sin dorso propio (se espeja solo): nada que cambiar', backPairOrder({ ...tpl, celdasDorso: [] }) === null);
  check('tags (frente = espejo del dorso por construcción): nada que cambiar', backPairOrder({ ...tpl, backMirror: 'x', celdas: dorso.map((c) => ({ ...c, x: 300 - c.x - c.w })) }) === null);
  check('dorso que no calza con ningún espejo: no se adivina', backPairOrder({ ...tpl, celdasDorso: dorso.map((c) => ({ ...c, y: c.y + 7 })) }) === null);

  // El posado de verdad (hook): cada dorso cae detrás de su frente.
  globalThis.window = {
    printlayout: { workStates: { list: async () => [], load: async () => null, save: async () => ({ ok: true }), delete: async () => ({ ok: true }) } },
    addEventListener: () => {}, removeEventListener: () => {},
  };
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const T = { id: 'tabtpl_pdf', name: 'pdf', ...tpl };
  const h = renderHook((t) => useLayoutEditor(t), T);
  await espera(20);
  const cards = ['A', 'B', 'C'].map((k) => ({ front: { id: `f${k}` }, back: { id: `b${k}` } }));
  h.result.applyFrontBackPairs(cards);
  await espera(10);
  const back = h.result.assignmentsBack;
  const celdasDorso = cellPositions(T, 'back');
  const bien = ['A', 'B', 'C'].every((k, i) => {
    const j = back.indexOf(`b${k}`);
    return h.result.assignmentsFront[i] === `f${k}` && j >= 0 && enLugar(celdasDorso[j], detras(i));
  });
  check('posar frente/dorso: el dorso de cada tarjeta queda detrás de su frente', bien, JSON.stringify(back));
  // Agregar más tarjetas conserva los pares ya posados.
  h.result.appendFrontBackPairs([{ front: { id: 'fD' }, back: { id: 'bD' } }]);
  await espera(10);
  const b2 = h.result.assignmentsBack;
  const bien2 = ['A', 'B', 'C', 'D'].every((k, i) => {
    const j = b2.indexOf(`b${k}`);
    const p = Math.floor(i / 3); const iEnHoja = i % 3; const jEnHoja = j - p * 3;
    return h.result.assignmentsFront[i] === `f${k}` && jEnHoja >= 0 && jEnHoja < 3 && enLugar(celdasDorso[jEnHoja], detras(iEnHoja));
  });
  check('agregar tarjetas: los pares viejos y el nuevo siguen detrás de su frente', bien2, JSON.stringify(b2));
  h.unmount();
}

// ---------------------------------------------------------------- m7.12
console.log('m7.12 grilla con calce exacto');
{
  check('3 × 70 en 210 → 3 columnas', computeGrid({ paperW: 210, paperH: 100, cellW: 70, cellH: 10 }).cols === 3);
  check('caso de la auditoría (210 − 2·4,2) / 67,2 → 3 columnas', computeGrid({ paperW: 210, paperH: 297, cellW: 67.2, cellH: 50, marginX: 4.2, marginY: 0 }).cols === 3);
  let total = 0, mal = 0, pasada = 0;
  for (const P of [210, 297, 320, 450, 330, 480]) for (let m = 0; m <= 100; m += 5) for (let s = 0; s <= 30; s += 5) for (let c = 100; c <= 1500; c += 7) {
    const U = P * 10 - 2 * m; if (U <= 0 || (U + s) % (c + s) !== 0) continue;
    total++;
    const g = computeGrid({ paperW: P, paperH: P, cellW: c / 10, cellH: c / 10, marginX: m / 10, marginY: m / 10, spacingX: s / 10, spacingY: s / 10 });
    if (g.cols !== (U + s) / (c + s)) mal++;
    const ancho = g.cols * c / 10 + (g.cols - 1) * s / 10;
    if (ancho > P - 2 * m / 10 + 0.011) pasada++;
  }
  check(`calces exactos: ninguna columna perdida (${total} casos)`, total > 50 && mal === 0, `${mal} mal`);
  check('…y la grilla no se pasa del área útil más de 0,01 mm', pasada === 0, String(pasada));
  check('lo que no entra sigue sin entrar (faltan 0,02 mm: no da otra columna)', computeGrid({ paperW: 209.98, paperH: 100, cellW: 70, cellH: 10 }).cols === 2);
}

console.log(`\nCONTORNO + ARMADO (medios): ${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
