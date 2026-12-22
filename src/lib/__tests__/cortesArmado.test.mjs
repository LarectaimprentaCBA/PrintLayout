// Auditoría v0.1.242, tanda 3 (lo que quedó afuera): cortes y armado.
//   1  corte lineal solo con Rect          4  tirador del agujero con corte lineal
//   2  "Cantidad por foto" pierde ajustes  5  aviso al apagar el corte en S
//   3  dorso cabeza abajo al posar imágenes ya cargadas (como M7.7)
// Corre con: node src/lib/__tests__/cortesArmado.test.mjs
import {
  regenerateGridCuts, linearCutIgnores, linearCutApplies, shapeChangeExtras, editGeometryShape,
  repackCarryFor, serpentineShapeNotice, buildCutPages,
} from '../cutRegen.js';
import { contourCarryFor } from '../contourSheet.js';
import {
  quarterTurnsForPose, AUTO_ROTATED_MARK, BACK_EXTRA_TURNS, backsToTurn, turnedBackId, withTurnedBacks,
} from '../poseRotation.js';

let pass = 0; let fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); } else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};

const grilla = (cols, rows, w = 40, h = 40, x0 = 15, y0 = 15) => {
  const out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ id: out.length, x: x0 + c * w, y: y0 + r * h, w, h });
  return out;
};
const sonLineas = (cortes) => cortes.length > 0 && cortes.every((p) => p.length === 2);
const troquel = { enabled: true, diameterMm: 5, fromTopMm: 4, dxMm: 0 };

// ---------------------------------------------------------------- 1
console.log('1 corte lineal: solo con Forma Rect');
{
  const base = { celdas: grilla(3, 2), markMarginMm: 10, cutMarginMm: 0, linearCut: true };
  check('Rect + lineal: líneas de lado a lado', sonLineas(regenerateGridCuts({ ...base, cutShape: 'rect' }).cortes));
  const circ = regenerateGridCuts({ ...base, cutShape: 'circle' }).cortes;
  check('Círculo + lineal (plantilla vieja): salen círculos, no líneas', circ.length === 6 && circ.every((p) => p.length > 10), circ.map((p) => p.length).join(','));
  const red = regenerateGridCuts({ ...base, cutShape: 'rounded', cornerRadiusMm: 3 }).cortes;
  check('Redond. + lineal: salen las piezas redondeadas', red.length === 6 && red.every((p) => p.length > 5), red.map((p) => p.length).join(','));
  check('Círculo + lineal: el panel NO apaga Forma/Margen/Agujero', linearCutIgnores({ ...base, cutShape: 'circle' }) === false);
  check('Rect + lineal: el panel sí los apaga (M9.9 sigue)', linearCutIgnores({ ...base, cutShape: 'rect' }) === true);
  check('lineal manda solo con Rect', linearCutApplies({ linearCut: true }) && !linearCutApplies({ linearCut: true, cutShape: 'rounded' }) && !linearCutApplies({ linearCut: false }));
  // Círculo + lineal + agujero: el agujero se corta (antes lo tapaba el lineal).
  const conAgujero = regenerateGridCuts({ ...base, cutShape: 'circle', troquel }).cortes;
  check('Círculo + lineal + agujero: agujero + círculo por pieza', conAgujero.length === 12, String(conAgujero.length));

  // Cambiar la Forma con el lineal dormido lo borra (si no, al pasar a Rect
  // aparecía la guillotina y la Forma quedaba trabada).
  check('Círculo (lineal dormido) → Rect: se borra el lineal', shapeChangeExtras({ ...base, cutShape: 'circle' }, { cutShape: 'rect' }).linearCut === false);
  check('Contorno (lineal dormido) → Círculo: se borra', shapeChangeExtras({ ...base, cutShape: 'contour' }, { cutShape: 'circle' }).linearCut === false);
  check('otros cambios (margen) no tocan el lineal', !('linearCut' in shapeChangeExtras({ ...base, cutShape: 'circle' }, { cutMarginMm: 1 })));
  check('sin lineal: nada', Object.keys(shapeChangeExtras({ cutShape: 'circle' }, { cutShape: 'rect' })).length === 0);

  // "Editar medidas" (el editor solo conoce Rect y Círculo).
  check('Editar medidas: redondeada + lineal tildado → Rect (si no, el tilde no cortaba)', editGeometryShape('rounded', 'rect', true) === 'rect');
  check('Editar medidas: redondeada sin lineal → sigue redondeada', editGeometryShape('rounded', 'rect', false) === 'rounded');
  check('Editar medidas: contorno se conserva', editGeometryShape('contour', 'rect', true) === 'contour');
  check('Editar medidas: Círculo elegido → Círculo', editGeometryShape('rect', 'circle', false) === 'circle');
}

// ---------------------------------------------------------------- 2
console.log('2 "Cantidad por foto" conserva agujero, radio, lineal, borde y Enteras/Rellenar');
{
  const src = {
    cutShape: 'rounded', cornerRadiusMm: 4, troquel, linearOvercutMm: 2, cellWhiteBorderMm: 3,
    fitMode: 'contain', name: 'no se copia', markMarginMm: 10, cutMarginMm: 1,
  };
  const c = repackCarryFor(src, { uniforme: true });
  check('forma y radio', c.cutShape === 'rounded' && c.cornerRadiusMm === 4);
  check('agujero', c.troquel === troquel);
  check('borde blanco y Enteras/Rellenar', c.cellWhiteBorderMm === 3 && c.fitMode === 'contain');
  check('no copia otras cosas', !('name' in c));
  // Hoja nueva por cantidad (2 hojas de casilleros iguales).
  const pages = buildCutPages([grilla(2, 1), grilla(1, 1)], [0, 0, 1]).pages;
  const r = regenerateGridCuts({ ...c, celdas: pages[0].celdas, pages, cutMarginMm: 1, markMarginMm: 10 });
  check('el corte nuevo lleva el agujero de cada pieza (antes solo el contorno)', r.cortes.length === 4, String(r.cortes.length));
  const sinCarry = regenerateGridCuts({ celdas: pages[0].celdas, pages, cutShape: 'rounded', cutMarginMm: 1, markMarginMm: 10 });
  check('ANTES (0.1.244): sin agujero', sinCarry.cortes.length === 2);

  const lin = { cutShape: 'rect', linearCut: true, linearBleedMm: 1.5 };
  check('lineal con casilleros iguales: pasa', repackCarryFor(lin, { uniforme: true }).linearCut === true);
  check('lineal con anchos mezclados: NO pasa (las líneas cruzarían otras fotos)', repackCarryFor(lin, { uniforme: false }).linearCut === undefined);
  const rl = regenerateGridCuts({ ...repackCarryFor(lin, { uniforme: true }), celdas: pages[0].celdas, pages, markMarginMm: 10 });
  check('lineal: la hoja nueva corta con líneas', sonLineas(rl.cortes));
  check('contorno sigue por su camino (contourCarryFor)', contourCarryFor({ cutShape: 'contour', fitMode: 'cover' })?.fitMode === 'cover');
}

// ---------------------------------------------------------------- 3
console.log('3 "Posar frente y dorso" / juegos de cartas con imágenes ya cargadas');
{
  // Misma geometría que M7.7 (contornoArmado.test.mjs): vista del FRENTE,
  // girar 90° horario en pantalla (x, y) → (−y, x), "arriba" = (0, −1).
  const giraCW = ([x, y]) => [-y, x];
  const arribaCon = (v4) => { let v = [0, -1]; for (let k = 0; k < ((v4 % 4) + 4) % 4; k++) v = giraCW(v); return v; };
  const igual = (a, b) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
  const fisico = (v, eje) => (eje === 'x' ? [-v[0], v[1]] : [v[0], -v[1]]);
  const relacion = (eje, rot180, vF, vD) => igual(fisico(arribaCon(vD + (rot180 ? 2 : 0)), eje), arribaCon(vF));

  // La carga normal gira 90° horario (como frente) y marca la imagen.
  const cargada = (id) => ({ id, dataUrl: `data:${id}`, [AUTO_ROTATED_MARK]: true });
  const vueltasDe = (img, original) => (img.id === original.id ? 1 : 1 + BACK_EXTRA_TURNS);
  const A = cargada('A'); const D = cargada('D');
  const cards = [{ front: A, back: D }, { front: A, back: D }];
  const aGirar = backsToTurn(cards);
  check('el dorso compartido se endereza UNA vez', aGirar.length === 1 && aGirar[0].id === 'D');
  const copia = { ...D, id: turnedBackId('D'), [AUTO_ROTATED_MARK]: false };
  const out = withTurnedBacks(cards, new Map([['D', copia]]));
  check('cada tarjeta lleva la copia enderezada', out.every((c) => c.back.id === 'D__dorso' && c.front === A));
  check('vuelta que falta = media vuelta (de 1 a 3 cuartos, como M7.7)', BACK_EXTRA_TURNS === 2 && (1 + BACK_EXTRA_TURNS) % 4 === quarterTurnsForPose('back', true));
  for (const [eje, rot180] of [['x', false], ['y', true], ['x', true], ['y', false]]) {
    const sinGirar = relacion(eje, rot180, 0, 0);
    const antes = relacion(eje, rot180, 1, 1);
    const ahora = relacion(eje, rot180, 1, vueltasDe(out[0].back, D));
    const nombre = `espejo ${eje}${rot180 ? ' + rotar dorso' : ''}`;
    check(`${nombre}: ANTES distinto de sin girar (cabeza abajo)`, antes !== sinGirar);
    check(`${nombre}: AHORA igual que sin girar`, ahora === sinGirar);
  }
  // Lo que ya estaba bien no se toca.
  const sinMarca = { id: 'S', dataUrl: 'data:S' };
  check('dorso que no se giró al cargar: no se toca', backsToTurn([{ front: A, back: sinMarca }]).length === 0);
  check('frente que no se giró: el dorso no se toca', backsToTurn([{ front: sinMarca, back: D }]).length === 0);
  check('girada a mano (marca apagada): no se toca', backsToTurn([{ front: A, back: { ...D, [AUTO_ROTATED_MARK]: false } }]).length === 0);
  check('tarjeta sin dorso: nada', backsToTurn([{ front: A, back: null }]).length === 0);
  check('copia ya enderezada (re-posar): no se gira otra vez', backsToTurn([{ front: A, back: copia }]).length === 0);
}

// ---------------------------------------------------------------- 4
console.log('4 tirador del agujero con corte lineal');
{
  const t = { celdas: grilla(2, 2), markMarginMm: 10, cutShape: 'rect', linearCut: true, troquel };
  // LayoutCanvas esconde el tirador cuando linearCutIgnores(template).
  check('Rect + lineal + agujero: el corte NO lleva agujeros…', sonLineas(regenerateGridCuts(t).cortes));
  check('…y el tirador se esconde', linearCutIgnores(t) === true);
  check('sin lineal: el tirador se ve', linearCutIgnores({ ...t, linearCut: false }) === false);
  check('Círculo + lineal dormido: el agujero se corta y el tirador se ve', linearCutIgnores({ ...t, cutShape: 'circle' }) === false);
}

// ---------------------------------------------------------------- 5
console.log('5 aviso al cambiar la Forma con corte continuo en S');
{
  const s = { serpentineCut: true, cutShape: 'circle', celdas: grilla(2, 1) };
  check('Círculo → Rect: avisa que se apaga', /solo para círculos/.test(serpentineShapeNotice(s, { cutShape: 'rect' }) || ''));
  check('Círculo → Contorno: avisa', !!serpentineShapeNotice(s, { cutShape: 'contour' }));
  check('Rect → Círculo: avisa que vuelve', /Vuelve/.test(serpentineShapeNotice({ ...s, cutShape: 'rect' }, { cutShape: 'circle' }) || ''));
  check('Círculo → Círculo: nada', serpentineShapeNotice(s, { cutShape: 'circle' }) === null);
  check('sin corte en S: nada', serpentineShapeNotice({ ...s, serpentineCut: false }, { cutShape: 'rect' }) === null);
  check('cambio de margen: nada', serpentineShapeNotice(s, { cutMarginMm: 1 }) === null);
}

console.log(`\nCORTES + ARMADO (tanda 3): ${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
