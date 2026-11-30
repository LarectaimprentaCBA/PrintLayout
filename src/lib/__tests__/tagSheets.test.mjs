// Planchas de tags: qué corte es silueta y cuál agujero, y cómo queda el corte
// con / sin agujero. node src/lib/__tests__/tagSheets.test.mjs
import {
  classifyTagCuts, tagSheetInfo, tagHoleDefaults, buildTagCuts,
  mirrorCutsX, mirrorCellsX, checkTagSheet, isTagSheet,
  detectBackLayout, tagBackPlacements, backCellsFor, upgradeTagSheet, withBackLayout, tagBackLayout,
} from '../tagSheets.js';

let ok = 0; let fail = 0;
function t(cond, msg) {
  if (cond) { ok++; console.log(`ok   - ${msg}`); } else { fail++; console.log(`FAIL - ${msg}`); }
}

const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
const circle = (cx, cy, r, n = 32) => {
  const p = [];
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2; p.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return p;
};
// Silueta de tag: rectángulo con la punta de arriba en pico.
const tag = (x, y, w, h) => [[x, y + 12], [x + w / 2, y], [x + w, y + 12], [x + w, y + h], [x, y + h], [x, y + 12]];

// --- Plancha con agujeros dibujados: 3 tags, cada uno con su agujero. El PDF los
//     trae en cualquier orden (primero las siluetas, después los agujeros).
const conAgujero = [
  tag(20, 20, 40, 70), tag(70, 20, 40, 70), tag(120, 20, 40, 70),
  circle(40, 32, 2), circle(90, 32, 2), circle(140, 32, 2),
];
{
  const piezas = classifyTagCuts(conAgujero);
  t(piezas.length === 3, '3 siluetas = 3 piezas');
  t(piezas.every((p) => p.holes.length === 1), 'cada pieza tiene su agujero');
  t(piezas[0].outer === 0 && piezas[0].holes[0] === 3, 'el agujero queda con SU tag (no con el vecino)');
  const info = tagSheetInfo(conAgujero);
  t(info.pieces === 3 && info.withHole === 3 && info.holes === 3, 'resumen: 3 tags, 3 con agujero');
  t(tagHoleDefaults(conAgujero).cut === true, 'si la plancha trae agujero, arranca cortándolo');

  const con = buildTagCuts(conAgujero, { cut: true });
  t(con.length === 6, 'con agujero: salen las 6 líneas');
  t(con[0] === conAgujero[3] && con[1] === conAgujero[0], 'orden por pieza: primero el agujero, después la silueta');
  t(con[2] === conAgujero[4] && con[3] === conAgujero[1] && con[4] === conAgujero[5] && con[5] === conAgujero[2], 'y así con las tres');

  const sin = buildTagCuts(conAgujero, { cut: false });
  t(sin.length === 3, 'sin agujero: solo las 3 siluetas');
  t(sin[0] === conAgujero[0] && sin[1] === conAgujero[1] && sin[2] === conAgujero[2], 'las siluetas quedan tal cual');
}

// --- Plancha SIN agujero dibujado: se agrega desde la app.
const sinAgujero = [tag(20, 20, 40, 70), tag(70, 20, 40, 70)];
{
  t(tagSheetInfo(sinAgujero).holes === 0, 'sin agujeros dibujados');
  t(tagHoleDefaults(sinAgujero).cut === false, 'si no trae agujero, arranca sin cortarlo');
  t(buildTagCuts(sinAgujero, { cut: false }).length === 2, 'apagado: solo las siluetas');

  const con = buildTagCuts(sinAgujero, { cut: true, diameterMm: 4, fromTopMm: 6, dxMm: 0 });
  t(con.length === 4, 'prendido: la app agrega un agujero por tag');
  const hoyo = con[0];
  const xs = hoyo.map((p) => p[0]); const ys = hoyo.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2; const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  t(Math.abs(cx - 40) < 0.01, 'el agujero queda centrado en el ancho del tag');
  t(Math.abs(cy - 26) < 0.01, 'a 6 mm del borde de arriba de la silueta');
  t(Math.abs((Math.max(...xs) - Math.min(...xs)) - 4) < 0.05, 'de 4 mm de diámetro');
  t(con[1] === sinAgujero[0], 'después del agujero va la silueta');

  const corrido = buildTagCuts(sinAgujero, { cut: true, diameterMm: 4, fromTopMm: 6, dxMm: -5 });
  const cxs = corrido[0].map((p) => p[0]);
  t(Math.abs((Math.min(...cxs) + Math.max(...cxs)) / 2 - 35) < 0.01, 'el corrimiento horizontal lo mueve');
  t(buildTagCuts(sinAgujero, { cut: true, diameterMm: 0 }).length === 2, 'diámetro 0 = no agrega nada');
}

// --- Plancha mezclada: un tag con agujero dibujado y otro sin.
{
  const mezcla = [tag(20, 20, 40, 70), circle(40, 32, 2), tag(70, 20, 40, 70)];
  const info = tagSheetInfo(mezcla);
  t(info.withHole === 1 && info.withoutHole === 1, 'mezcla: 1 con y 1 sin');
  const con = buildTagCuts(mezcla, { cut: true, diameterMm: 4, fromTopMm: 5 });
  t(con.length === 4, 'el que no lo trae recibe el de la app');
  t(con[0] === mezcla[1], 'el que lo trae usa el SUYO (no se le agrega otro)');
}

// --- Cortes repetidos (Corel exporta la misma curva dos veces): ninguno se toma
//     por agujero del otro, así apagar el agujero no borra la silueta.
{
  const repetido = [rect(20, 20, 40, 60), rect(20, 20, 40, 60), circle(40, 30, 2)];
  const sin = buildTagCuts(repetido, { cut: false });
  t(sin.length === 2, 'silueta repetida: se conservan las dos');
  t(tagSheetInfo(repetido).holes === 1, 'y el agujero se cuenta una sola vez');
}

// --- Un corte adentro del agujero (arandela) sigue siendo de la misma pieza.
{
  const anidado = [rect(10, 10, 60, 60), circle(40, 40, 10), circle(40, 40, 3)];
  const piezas = classifyTagCuts(anidado);
  t(piezas.length === 1 && piezas[0].holes.length === 2, 'los cortes anidados van todos a la pieza de afuera');
  t(buildTagCuts(anidado, { cut: false }).length === 1, 'sin agujero queda solo la silueta');
}

// --- Vacío / basura.
{
  t(buildTagCuts([], { cut: true }).length === 0, 'sin cortes no rompe');
  t(buildTagCuts(null, null).length === 0, 'null no rompe');
  t(isTagSheet({ tags: { cortesBase: [] } }) === true && isTagSheet({ celdas: [] }) === false && isTagSheet(null) === false, 'isTagSheet');
}

// --- Espejos.
{
  const m = mirrorCutsX([rect(10, 20, 30, 40)], 200);
  t(Math.min(...m[0].map((p) => p[0])) === 160 && Math.max(...m[0].map((p) => p[0])) === 190, 'espejar corte en X');
  const c = mirrorCellsX([{ id: 7, x: 10, y: 20, w: 30, h: 15 }], 200);
  t(c[0].x === 160 && c[0].y === 20 && c[0].w === 30 && c[0].id === 7, 'espejar recuadros en X');
}

// --- Avisos de la plancha.
{
  const W = 325; const H = 500; const m = 15;
  // Bien armada y simétrica: dos tags centrados, logos detrás.
  const bien = [tag(100, 100, 50, 80), tag(175, 100, 50, 80)];
  const cajasBien = [{ x: 110, y: 150, w: 30, h: 15 }, { x: 185, y: 150, w: 30, h: 15 }];
  t(checkTagSheet({ cortesBase: bien, cajas: cajasBien, backLayout: 'same', pageWidthMm: W, pageHeightMm: H, markMarginMm: m }).length === 0, 'plancha bien armada (dorso como el frente): sin avisos');
  t(checkTagSheet({ cortesBase: bien, cajas: cajasBien, backLayout: 'printed', pageWidthMm: W, pageHeightMm: H, markMarginMm: m }).length === 0, 'simétrica: tampoco avisa si se carga como ya espejada');

  // Tag pegado al borde.
  const borde = [tag(5, 100, 50, 80)];
  const w1 = checkTagSheet({ cortesBase: borde, cajas: [], pageWidthMm: W, pageHeightMm: H, markMarginMm: m });
  t(w1.length === 1 && /a menos de 15 mm del borde/.test(w1[0]), 'avisa si un tag queda en la zona de las marcas');

  // Tag sobre una marca de esquina.
  const esquina = [rect(16, 16, 40, 40)];
  const w2 = checkTagSheet({ cortesBase: esquina, cajas: [], pageWidthMm: W, pageHeightMm: H, markMarginMm: m });
  t(w2.length === 1 && /pisa una marca/.test(w2[0]), 'avisa si un tag pisa una marca');

  // Recuadro perdido.
  const asim = [tag(30, 100, 50, 80)];
  const w4 = checkTagSheet({ cortesBase: asim, cajas: [{ x: 150, y: 300, w: 20, h: 10 }], backLayout: 'same', pageWidthMm: W, pageHeightMm: H, markMarginMm: m });
  t(w4.length === 1 && /no cae detrás de ningún tag/.test(w4[0]), 'avisa si un recuadro de logo queda suelto');
}

// --- Cómo está dibujado el dorso. Caso real de Mariano: hoja 322 mm, 7 columnas
//     de 37,25 con 5 de separación, corridas (19,31 a la izquierda, 11,9 a la
//     derecha) y el dorso dibujado EN EL MISMO LUGAR que el frente.
{
  const W = 322;
  const cols = [19.31, 61.56, 103.82, 146.08, 188.33, 230.59, 272.84];
  const cortes = cols.map((x) => rect(x, 31.8, 37.25, 78));
  const cajas = cols.map((x, i) => ({ id: i, x: x + 3.63, y: 75.07, w: 30, h: 30 }));
  t(detectBackLayout(cortes, cajas, W) === 'same', 'plancha corrida con el dorso como el frente → se detecta "same"');

  const cajasEspejadas = cajas.map((c) => ({ ...c, x: W - c.x - c.w }));
  t(detectBackLayout(cortes, cajasEspejadas, W) === 'printed', 'mismo caso con el dorso ya espejado → "printed"');

  const simetrica = [rect(100, 50, 50, 80), rect(172, 50, 50, 80)];
  const cajasSim = [{ x: 110, y: 90, w: 30, h: 20 }, { x: 182, y: 90, w: 30, h: 20 }];
  t(detectBackLayout(simetrica, cajasSim, 322) === 'both', 'plancha simétrica: calza de las dos maneras');
  t(detectBackLayout(cortes, [{ x: 0, y: 0, w: 5, h: 5 }], W) === 'none', 'recuadro en cualquier lado: no calza de ninguna');
  t(detectBackLayout([], cajas, W) === 'none' && detectBackLayout(cortes, [], W) === 'none', 'sin cortes o sin recuadros: none');

  // Logos: con el dorso como el frente, cada recuadro va al lugar espejado.
  const dorso = backCellsFor(cajas, W, 'same');
  t(Math.abs(dorso[0].x - (W - 22.94 - 30)) < 0.01 && dorso[0].y === 75.07 && dorso[0].id === 0, 'el logo del tag 1 pasa al lado derecho (espejado)');
  t(backCellsFor(cajas, W, 'printed')[0].x === cajas[0].x, 'ya espejado: los recuadros no se tocan');
  // Y queda CENTRADO en su tag visto desde el dorso.
  const tag1Dorso = { x: W - 19.31 - 37.25, w: 37.25 };
  t(Math.abs((dorso[0].x - tag1Dorso.x) - (tag1Dorso.x + tag1Dorso.w - dorso[0].x - dorso[0].w)) < 0.01, 'el logo queda centrado en su tag al dar vuelta la hoja');

  // Arte del dorso: un dibujo por columna, corrido al lugar espejado.
  const giros = tagBackPlacements(cortes, W);
  t(giros.length === 7, 'una pasada por columna (7), no una por tag');
  const g1 = giros.find((g) => Math.abs(g.dxMm - (W - 2 * 19.31 - 37.25)) < 0.01);
  t(!!g1, 'la columna 1 se corre W − 2·x − ancho');
  t(g1 && g1.rects.length === 1 && Math.abs(g1.rects[0].x - (W - 19.31 - 37.25 - 2.5)) < 0.02, 'su zona es la caja espejada, agrandada 2,5 mm (mitad de los 5 de separación)');
  t(g1 && Math.abs(g1.rects[0].w - 42.25) < 0.02 && Math.abs(g1.rects[0].y - 29.3) < 0.02, 'zona: ancho y alto con la demasía');
  // Las zonas vecinas no se pisan.
  const zonas = giros.flatMap((g) => g.rects).sort((p, q) => p.x - q.x);
  let pisan = 0;
  for (let k = 1; k < zonas.length; k++) if (zonas[k].x < zonas[k - 1].x + zonas[k - 1].w - 0.02) pisan++;
  t(pisan === 0, 'las zonas de tags vecinos no se pisan');

  // Dos filas: los de una misma columna comparten pasada.
  const dosFilas = [...cortes, ...cols.map((x) => rect(x, 114.8, 37.25, 78))];
  const g2 = tagBackPlacements(dosFilas, W);
  t(g2.length === 7 && g2.every((g) => g.rects.length === 2), 'dos filas: 7 pasadas con 2 zonas cada una');
  t(tagBackPlacements([], W).length === 0, 'sin cortes: nada');
  // Tags pegados (sin separación): sin demasía, no se pisan.
  const pegados = tagBackPlacements([rect(50, 50, 40, 60), rect(90, 50, 40, 60)], 300);
  t(pegados.every((g) => Math.abs(g.rects[0].w - 40) < 0.01), 'tags pegados: la zona es justo la caja');

  // Plancha cargada con la versión anterior (sin backLayout): se corrige sola.
  const vieja = {
    pageWidthMm: W, celdas: mirrorCellsX(cajas, W), celdasDorso: cajas,
    tags: { pdfBase64: 'x', cortesBase: cortes, hole: { cut: false } },
  };
  const arreglada = upgradeTagSheet(vieja);
  t(arreglada.tags.backLayout === 'same' && tagBackLayout(arreglada) === 'same', 'plancha vieja con el dorso como el frente → pasa a "same"');
  t(Math.abs(arreglada.celdasDorso[0].x - (W - 22.94 - 30)) < 0.01 && Math.abs(arreglada.celdas[0].x - 22.94) < 0.01, 'y los logos se reubican');
  t(arreglada.tags.cajas[0].x === cajas[0].x, 'guarda los recuadros originales del PDF');
  t(upgradeTagSheet(arreglada) === arreglada, 'una plancha ya arreglada no se toca');
  const viejaEspejada = { ...vieja, celdasDorso: cajasEspejadas, celdas: mirrorCellsX(cajasEspejadas, W) };
  const igual = upgradeTagSheet(viejaEspejada);
  t(igual.tags.backLayout === 'printed' && igual.celdasDorso[0].x === cajasEspejadas[0].x, 'plancha vieja ya espejada → queda como estaba');
  t(upgradeTagSheet({ celdas: [] }).tags === undefined, 'una plantilla común no se toca');

  // Cambiar a mano de una manera a la otra y volver.
  const aPrinted = withBackLayout(arreglada, 'printed');
  t(aPrinted.celdasDorso[0].x === cajas[0].x && aPrinted.tags.backLayout === 'printed', 'cambiar a "ya espejado" deja los recuadros como en el PDF');
  const deVuelta = withBackLayout(aPrinted, 'same');
  t(Math.abs(deVuelta.celdasDorso[0].x - arreglada.celdasDorso[0].x) < 1e-9, 'y volver a "como el frente" da lo mismo que antes');
  t(deVuelta.celdasDorso.length === 7 && deVuelta.celdas.length === 7, 'misma cantidad de recuadros (no se pierde el logo puesto)');
}

console.log(`\n${ok} OK, ${fail} FALLARON`);
process.exit(fail ? 1 : 0);
