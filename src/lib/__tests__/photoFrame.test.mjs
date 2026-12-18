// Foto en plantilla CON MARCO (Polaroid): entra derecha, nunca se gira sola.
//   - qué plantilla tiene marco (medidas reales de las planchas oficiales);
//   - entrada a mano del escritorio: shouldAutoRotate + withFrameFit;
//   - entrada por la cola web: buildOrderJobs, con y sin encuadre;
//   - 10×15 (sin marco) se sigue girando como siempre.
// Correr: npm run test:foto-con-marco

import { register } from 'node:module';

// buildOrderJob usa la pantalla (canvas, caras): acá se reemplaza la lectura de
// fotos (el archivo de prueba dice su medida: "ANCHOxALTO") y el giro.
const STUB_IMAGES = `
let n = 0;
export async function readAnyFileToImage(file) {
  const [w, h] = (await file.text()).split('x').map(Number);
  return { id: 'img' + (++n), name: file.name, dataUrl: 'derecha', width: w, height: h,
    faces: [{ x: 10, y: 20, width: 30, height: 40 }] };
}`;
const STUB_ROTATE = `
export const rotateFaces90CW = (f, w, h) => f.map((c) => ({ x: h - (c.y + c.height), y: c.x, width: c.height, height: c.width }));
let dims = null;
export const __dims = (d) => { dims = d; };
export async function rotateImageDataUrl90CW(u) { const d = dims; dims = { w: d.h, h: d.w }; return { dataUrl: u + '+90', width: d.h, height: d.w }; }`;
const url = (src) => `data:text/javascript,${encodeURIComponent(src)}`;
const ROT = url(STUB_ROTATE);
register(url(`
export async function resolve(spec, ctx, next) {
  if (spec.endsWith('/lib/images.js')) return { url: ${JSON.stringify(url(STUB_IMAGES))}, shortCircuit: true };
  if (spec.endsWith('/lib/imageRotate.js')) return { url: ${JSON.stringify(ROT)}, shortCircuit: true };
  return next(spec, ctx);
}`));

const { frameForTemplate, templateHasFrame, templateHasFixedUp, shouldAutoRotate, withFrameFit, releaseAutoFit, shownFitMode } = await import('../photoFrame.js');
const { hasMixedOrientations, cellNeedsRotation } = await import('../templates.js');
const { catalogRowForTemplate } = await import('../../intake/catalog.js');
const { buildOrderJobs } = await import('../../intake/buildOrderJob.js');
const { __dims } = await import(ROT);

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };

const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
// Celda + corte por pieza, repetidos `n` veces con paso (px, py).
function plancha(id, cell, cut, n, px, py, extra = {}) {
  const celdas = []; const cortes = [];
  for (let i = 0; i < n; i++) {
    const dx = (i % 2) * px; const dy = Math.floor(i / 2) * py;
    celdas.push({ x: cell[0] + dx, y: cell[1] + dy, w: cell[2], h: cell[3] });
    cortes.push(rect(cut[0] + dx, cut[1] + dy, cut[2], cut[3]));
  }
  return { id: `t-${id}`, catalogoId: id, name: id, oficial: true, celdas, cortes, pageWidthMm: 325, pageHeightMm: 475, ...extra };
}
// Medidas reales de las plantillas oficiales.
const POLA_H = plancha('polaroid-9-5x9x5', [18, 43.5, 85, 70], [13, 38.5, 95, 95], 4, 102, 102);
const POLA_V = plancha('polaroid-8x5', [36.5, 36.5, 40, 60], [31.5, 31.5, 50, 80], 4, 55, 83);
const SQ_10x14 = plancha('fotos-square-10x14', [22.4, 26.1, 130, 90], [17.4, 21.1, 140, 100], 4, 150, 110);
const F10x15 = plancha('fotos-10x15', [29, 45, 152, 102], [30, 46, 150, 100], 2, 160, 105);
const VERT = { id: 'v', width: 3000, height: 4000 };
const HORI = { id: 'h', width: 4000, height: 3000 };

console.log('\n1) Qué plantilla tiene marco');
ok(templateHasFrame(POLA_H) && templateHasFrame(POLA_V) && templateHasFrame(SQ_10x14), 'Polaroid 9,5×9,5, Polaroid 8×5 y Square 10×14: con marco');
ok(!templateHasFrame(F10x15), '10×15 (corte hacia adentro de la foto): sin marco');
ok(templateHasFixedUp(POLA_H) && templateHasFixedUp(POLA_V), 'las dos Polaroid: franja ancha abajo (hay un "arriba")');
ok(!templateHasFixedUp(SQ_10x14) && !templateHasFixedUp(F10x15), 'Square 10×14 (borde parejo) y 10×15: sin "arriba" fijo');
const f = frameForTemplate(POLA_H);
ok(f.wmm === 95 && f.hmm === 95 && f.left === 5 && f.top === 5, 'el marco que se publica no cambió (95×95, foto a 5 y 5)');
const fila = catalogRowForTemplate(POLA_H, true);
ok(fila.marco_wmm === 95 && fila.foto_top_mm === 5 && catalogRowForTemplate(F10x15, true).marco_wmm === null, 'la fila del catálogo web sale igual');
ok(!templateHasFrame({ ...F10x15, cortes: [...F10x15.cortes, rect(5, 5, 315, 465)] }), 'un corte que encierra varias fotos (recorte de hoja) no es un marco');
ok(!templateHasFrame({ ...POLA_H, cutShape: 'contour' }), 'corte por contorno: no cuenta como marco');
ok(!templateHasFrame({ ...POLA_H, cortes: [] }) && !templateHasFrame(null) && !templateHasFrame({}), 'sin cortes, sin plantilla: sin marco');

console.log('\n2) A mano en el escritorio');
ok(!shouldAutoRotate(POLA_H, VERT), 'foto vertical en Polaroid de recuadro horizontal: entra DERECHA');
ok(!shouldAutoRotate(POLA_V, HORI), 'foto horizontal en Polaroid de recuadro vertical: entra DERECHA');
ok(shouldAutoRotate(F10x15, VERT), '10×15: la foto vertical se gira como siempre');
ok(!shouldAutoRotate(F10x15, HORI) && !shouldAutoRotate(F10x15, { width: 100, height: 100 }), '10×15: horizontal o cuadrada no se gira');
ok(shouldAutoRotate(SQ_10x14, VERT) && !shouldAutoRotate(SQ_10x14, HORI), 'Square 10×14 (borde parejo): la vertical se gira, la horizontal no');
ok(withFrameFit(SQ_10x14, HORI).fitOverride === 'cover', 'Square 10×14: entra en "Rellenar", sin franjas blancas');
const CUADRADA = plancha('square-9-5x9-5', [22, 48, 85.002, 84.991], [17, 43, 95, 95], 4, 100, 98);
const C4x4 = plancha('fotos-4x4', [9.5, 28, 40.99, 41.004], [10, 28.5, 40, 40], 4, 50, 50);
ok(![CUADRADA, C4x4].some((t) => shouldAutoRotate(t, VERT) || shouldAutoRotate(t, HORI)), 'casilleros cuadrados (aunque el PDF redondee en centésimas): ninguna foto se gira');
const mixta = { celdas: [{ x: 0, y: 0, w: 50, h: 80 }, { x: 60, y: 0, w: 80, h: 50 }], cortes: [] };
ok(!shouldAutoRotate(mixta, HORI), 'medidas múltiples: no se gira al cargar (como siempre)');
ok(hasMixedOrientations(mixta) && cellNeedsRotation(mixta.celdas[0], HORI, hasMixedOrientations(mixta)), 'medidas múltiples: el casillero opuesto se sigue girando solo');
const mixtaMarco = { ...mixta, cortes: [rect(-5, -5, 60, 105), rect(55, -5, 90, 75)] };
ok(!hasMixedOrientations(mixtaMarco), 'medidas múltiples CON marco: ningún casillero se gira solo');
const entra = withFrameFit(POLA_H, VERT);
ok(entra.fitOverride === 'cover' && entra.fitAuto === true, 'con marco entra en "Rellenar"');
ok(withFrameFit(F10x15, VERT) === VERT, 'sin marco: el modo de la hoja, como siempre');
ok(withFrameFit({ ...POLA_H, fitMode: 'contain' }, VERT) === VERT, 'si la persona ya eligió "Enteras" en la hoja, se respeta');
ok(withFrameFit(POLA_H, { ...VERT, fitOverride: 'contain' }).fitOverride === 'contain', 'si la foto ya trae su modo, se respeta');
const sueltas = releaseAutoFit([entra, { ...HORI, fitOverride: 'cover' }]);
ok(sueltas.length === 1 && sueltas[0].id === 'v' && sueltas[0].updates.fitOverride === undefined, 'el botón Enteras / Rellenar vuelve a mandar sobre las que entraron solas, y no toca las elegidas a mano');
ok(shownFitMode('contain', [entra]) === 'cover' && shownFitMode('contain', [entra, VERT]) === 'contain' && shownFitMode('contain', []) === 'contain', 'el botón prendido arriba dice lo que se ve');

console.log('\n3) Cola de pedidos web');
const pedir = async (id, medida, encuadre, copias = 1) => {
  const [w, h] = medida.split('x').map(Number);
  __dims({ w, h });
  const r = await buildOrderJobs(
    { id: 'x', numero_presupuesto: 77, items: [{ tamano: { tipo: 'preset', id }, fotos: [{ path: 'p', localPath: medida, nombre: 'foto.jpg', copias, ...(encuadre ? { encuadre } : {}) }] }] },
    { templates: [POLA_H, POLA_V, SQ_10x14, F10x15], readFileBytes: async (p) => new TextEncoder().encode(p) },
  );
  return { ...r, img: r.specs[0]?.images[0] };
};
let r = await pedir('polaroid-9-5x9x5', '3000x4000', { fit: 'cover', rotation: 0, focalPoint: { x: 0.5, y: 0.3 } });
ok(r.img.dataUrl === 'derecha' && r.img.width === 3000 && r.img.height === 4000, 'Polaroid con rotation 0: entra derecha');
ok(r.img.fitOverride === 'cover' && r.img.focalPoint.y === 0.3, 'Polaroid: en "Rellenar" y con el foco que mandó la web');
r = await pedir('polaroid-9-5x9x5', '3000x4000');
ok(r.img.dataUrl === 'derecha' && r.img.fitOverride === 'cover' && r.img.focalPoint === null && r.img.faces.length === 1, 'Polaroid SIN encuadre: derecha, en "Rellenar", centrada en las caras');
r = await pedir('polaroid-8x5', '4000x3000');
ok(r.img.dataUrl === 'derecha', 'foto horizontal en Polaroid vertical sin encuadre: derecha');
r = await pedir('polaroid-9-5x9x5', '3000x4000', { fit: 'cover', rotation: 90 });
ok(r.img.dataUrl === 'derecha+90' && r.img.width === 4000, 'si el cliente la giró a mano (rotation 90), se respeta');
r = await pedir('fotos-square-10x14', '3000x4000', { fit: 'cover', rotation: 90 });
ok(r.img.dataUrl === 'derecha+90' && r.img.width === 4000, 'Square 10×14: se gira cuando la web manda el giro');
r = await pedir('fotos-10x15', '3000x4000', { fit: 'cover', rotation: 90 });
ok(r.img.dataUrl === 'derecha+90' && r.img.width === 4000 && r.img.height === 3000, '10×15: se gira como hoy (el giro lo manda la web)');
r = await pedir('polaroid-9-5x9x5', '3000x4000', { fit: 'cover', rotation: 0 }, 3);
ok(r.specs[0].assignmentsFront.filter((x) => x === r.img.id).length === 3, 'las copias repiten la misma foto derecha');

console.log(`\n${pass} ok, ${fail} fallas`);
process.exit(fail ? 1 : 0);
