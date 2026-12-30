// Rótulos: el lugar del nombre llena la franja pintada en el arte y el programa la tapa
// con un fondo fijo (contrato web-CRM §16.6). Imágenes armadas acá: no hay arte de clientes.
// Correr: node src/lib/__tests__/rotulosFranja.test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import rotulosModelo from '../../../electron/rotulos-modelo.cjs';
import rotulosCarpeta from '../../../electron/rotulos-carpeta.cjs';
import { PPM, SANGRADO_MM, TAMANOS, detectarRecuadro, medidaDeTrabajo } from '../../rotulos/detectarRecuadro.js';
import { compararPlaca, cubreEnElArte, cubreSugerido, medirPlaca } from '../../rotulos/placa.js';
import { cubreDe, cubresDe, esObligatorio, esObligatorioSuelto, limpiarCubre, limpiarCubres, obligatoriosDe, recuadroQueVa } from '../../rotulos/marcaRecuadro.js';
import { calcularLlenado, cambiosDeLlenado, candidatos, decidirTamano, vieneTildada } from '../../rotulos/llenarFranja.js';
import { createRotuloIntakeHandler } from '../../rotulos/intakeOrder.js';
import { loadRotulosInputs } from '../../rotulos/rotulosInputs.js';
import { analizarCarpeta, elegirRecuadro, guardarLote } from '../../rotulos/cargaCarpeta.js';
import { anotarMedida, cambiosDesdeRespaldo, diferenciasConRespaldo, estaPendiente } from '../../rotulos/paraRevisar.js';
import { ponerImagen } from '../../rotulos/imagenQueVuelve.js';

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };
const igual = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : `  → ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`}`);
const ver = (c) => (c ? `(${c.x}, ${c.y}, ${c.w}×${c.h}, ${c.rotation}°, r ${c.r || 0})` : 'nada');

// ---- imágenes de prueba (mm del corte) ----
function lienzo(key, color = [40, 60, 90]) {
  const { W, H } = medidaDeTrabajo(key); const d = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { d.set([...color, 255], i * 4); }
  return { W, H, d, key };
}
const P = (mm) => (mm + SANGRADO_MM) * PPM;
function pintar(im, dentro, color) {
  for (let y = 0; y < im.H; y++) for (let x = 0; x < im.W; x++) if (dentro((x + 0.5) / PPM - SANGRADO_MM, (y + 0.5) / PPM - SANGRADO_MM)) im.d.set(typeof color === 'function' ? color(x, y) : color, (y * im.W + x) * 4);
}
// ¿El punto cae en el rectángulo de puntas redondeadas? (giros de a 90°)
const enCaja = (c) => (px, py) => {
  const g = Math.abs(Math.round(c.rotation || 0)) % 180 === 90; const w = g ? c.h : c.w; const h = g ? c.w : c.h;
  const dx = Math.abs(px - (c.x + c.w / 2)); const dy = Math.abs(py - (c.y + c.h / 2)); const r = c.r || 0;
  if (dx > w / 2 || dy > h / 2) return false;
  const ex = dx - (w / 2 - r); const ey = dy - (h / 2 - r);
  return !(ex > 0 && ey > 0 && ex * ex + ey * ey > r * r);
};
const ruido = (x, y) => { const n = (Math.imul((x >> 2) * 73856093 ^ (y >> 2) * 19349663, 1664525) >>> 8) & 255; return [n, 255 - n, (n * 7) & 255]; };
const BLANCO = [255, 255, 255]; const AZUL = [29, 78, 216];
const conFranja = (key, franja, color = BLANCO) => { const im = lienzo(key); pintar(im, () => true, ruido); pintar(im, enCaja({ rotation: 0, ...franja }), color); return im; };
const buscar = (im, op) => detectarRecuadro(im.d, im.W, im.H, im.key, op);
// Blanco puro que queda pegado al fondo (a menos de 0,8 mm) después de pintarlo de azul.
function blancoQueAsoma(im, cubre) {
  const c = { ...im, d: im.d.slice() }; pintar(c, enCaja(cubre), AZUL);
  const cerca = enCaja({ ...cubre, x: cubre.x - 0.8, y: cubre.y - 0.8, w: cubre.w + 1.6, h: cubre.h + 1.6, r: 0 });
  let n = 0; for (let y = 0; y < c.H; y++) for (let x = 0; x < c.W; x++) { const i = (y * c.W + x) * 4; if (c.d[i] === 255 && c.d[i + 1] === 255 && c.d[i + 2] === 255 && cerca((x + 0.5) / PPM - 1, (y + 0.5) / PPM - 1)) n += 1; }
  return n;
}

console.log('A. La placa se mide entera, y el nombre la llena');
{
  for (const [key, f] of [['grande', { x: 5, y: 28, w: 50, h: 6.6, r: 0.7 }], ['intermedio', { x: 3.5, y: 14, w: 31, h: 3.8, r: 0.6 }], ['chico', { x: 13, y: 1.6, w: 24, h: 3.7, r: 0.5 }], ['chico', { x: 13, y: 0.9, w: 24, h: 5.4, r: 0 }], ['grande', { x: 30, y: 10, w: 26, h: 20, r: 3 }]]) {
    const im = conFranja(key, f); const r = buscar(im); const p = r.placa; const c = cubreSugerido(p);
    ok(r.tipo === 'recuadro' && p?.clase === 'placa' && !p.motivos.length, `${key} ${f.w}×${f.h}: la encuentra, sin dudas`);
    ok(['x', 'y', 'w', 'h'].every((k) => Math.abs(p.placa[k] - f[k]) <= 0.15), `  mide lo que mide (${p.placa.w}×${p.placa.h})`);
    ok(r.textBox.h >= f.h - 0.45 && r.textBox.h < f.h && r.textBox.y > f.y && r.textBox.y + r.textBox.h < f.y + f.h && r.textBox.x > f.x && r.textBox.x + r.textBox.w < f.x + f.w, `  el nombre la ocupa casi entera sin salirse ${ver(r.textBox)}; antes, ${r.cajaBuscador.h} mm de alto`);
    ok(r.textBox.h > r.cajaBuscador.h + 0.5, '  y es más alto que con la regla de antes');
    ok(blancoQueAsoma(im, c) === 0, `  en azul no asoma blanco por ningún borde ni punta ${ver(c)}`);
    ok(Math.abs((c.r || 0) - f.r) <= 0.36 && c.w - f.w < 0.6 && c.h - f.h < 0.6, `  y el fondo es apenas más grande, con las puntas parecidas (${f.r} → ${c.r || 0})`);
  }
  const bajo = conFranja('intermedio', { x: 4, y: 15, w: 32, h: 4.9, r: 0 }); const b = buscar(bajo).textBox;
  ok(b.y + b.h <= 20 - 0.79, `la letra nunca a menos de 0,8 mm del corte ${ver(b)}`);
}

console.log('B. Franja que llega al borde, arte parado y casos que no son una franja');
{
  const largo = conFranja('grande', { x: -2, y: 30, w: 64, h: 12, r: 0 }); const c = cubreSugerido(buscar(largo).placa);
  ok(c && c.x === -1 && c.x + c.w === 61 && c.y + c.h === 41 && c.y < 30 && !c.r, `de lado a lado: tapa todo el sangrado, con puntas rectas ${ver(c)}`);
  ok(blancoQueAsoma(largo, c) === 0, '  y no asoma nada en el sangrado');
  const parado = conFranja('grande', { x: 48, y: 2, w: 6, h: 36, r: 0.5 }); const d = buscar(parado, { vertical: 'izq' });
  ok(d.placa?.clase === 'placa' && d.textBox.rotation === -90 && d.textBox.w > 34 && d.textBox.h > 5.4 && d.textBox.h < 6, `arte parado: el renglón corre a lo alto ${ver(d.textBox)}`);
  ok(d.placa.cubre.rotation === -90 && blancoQueAsoma(parado, d.placa.cubre) === 0, `  y el fondo va girado igual ${ver(d.placa.cubre)}`);
  const fondo = lienzo('intermedio', BLANCO); pintar(fondo, enCaja({ x: 0, y: 0, w: 16, h: 20 }), ruido);
  const f = medirPlaca(fondo.d, fondo.W, fondo.H, 'intermedio', { x: 20, y: 3, w: 16, h: 14, rotation: 0 });
  ok(f?.clase === 'fondo' && cubreSugerido(f) === null, 'el blanco es el fondo de medio rótulo: no se tapa');
  const rosa = buscar(conFranja('grande', { x: 26, y: 12, w: 28, h: 20, r: 1 }, [236, 64, 150]));
  ok(rosa.placa.clase === 'placa' && cubreSugerido(rosa.placa) === null && rosa.textBox.h > 19, 'franja de color: el nombre la llena, pero no se tapa (en blanco no quedaría igual)');
  ok(medirPlaca(conFranja('grande', { x: 0, y: 0, w: 1, h: 1 }).d, 620, 420, 'grande', { x: 10, y: 10, w: 20, h: 8, rotation: 0 }) === null, 'debajo hay dibujo: no hay franja');
}

console.log('C. Las que hay que mirar');
{
  const pincel = conFranja('intermedio', { x: 4, y: 13, w: 32, h: 5, r: 0 });
  pintar(pincel, (x, y) => x > 8 && x < 20 && y >= 11.5 && y < 13.2, BLANCO); // pincelada que sigue para arriba
  const p = medirPlaca(pincel.d, pincel.W, pincel.H, 'intermedio', { x: 6, y: 14, w: 28, h: 3, rotation: 0 });
  ok(p?.clase === 'placa' && p.motivos.some((m) => /sigue más allá/.test(m)), `borde a pincel: queda blanco afuera (${p?.asoma})`);
  const tapado = conFranja('intermedio', { x: 4, y: 13, w: 32, h: 5, r: 0 }); pintar(tapado, enCaja({ x: 30, y: 12, w: 4, h: 3 }), [200, 20, 20]);
  const q = medirPlaca(tapado.d, tapado.W, tapado.H, 'intermedio', { x: 6, y: 14, w: 22, h: 3, rotation: 0 });
  ok(q?.motivos.length === 1, `un dibujo que pisa la franja: a mirar (${q?.motivos[0]})`);
  const pegado = conFranja('grande', { x: 5, y: 28, w: 50, h: 7, r: 1.5 }); pintar(pegado, enCaja({ x: 4, y: 33, w: 3, h: 3 }), BLANCO);
  const s = medirPlaca(pegado.d, pegado.W, pegado.H, 'grande', { x: 8, y: 29, w: 44, h: 5, rotation: 0 });
  ok(!s.cubre.r && s.motivos.some((m) => /puntas/.test(m)), 'una punta redonda pegada a algo blanco: fondo de puntas rectas, y a mirar');
  ok(estaPendiente({ tipo: 'recuadro', confianza: 'alta', fondoDudoso: true, visto: false }) && !estaPendiente({ tipo: 'recuadro', confianza: 'alta', fondoDudoso: true, visto: true }), 'y va a «Para revisar» hasta que se mire');
}

const CLAVES = ['grande', 'intermedio', 'chico'];
const caja = { x: 6, y: 6, w: 30, h: 8, rotation: 0 };
const cubre = { x: 4, y: 5, w: 34, h: 10, rotation: 0, r: 0.5 };
const modelo = (id, por = {}, extra = {}) => ({ id, nombre: id, updatedAt: 'f1', arteIncluyeRecuadro: true, sizes: Object.fromEntries(CLAVES.map((k) => [k, { arteFile: `${k}.png`, artePath: 'x', ext: 'png', wPx: 100, hPx: 100, cutMm: { w: 60, h: 40 }, textBox: caja, deteccion: { tipo: 'recuadro', confianza: 'alta', visto: false }, ...(por[k] || {}) }])), ...extra });

console.log('D. Qué fondo va, y la receta manda');
{
  const m = modelo('3', { grande: { recuadroCubre: cubre, recuadroObligatorio: true }, chico: { recuadroObligatorio: true } });
  igual([cubreDe(m, 'grande'), cubreDe(m, 'chico'), cubresDe(m), cubresDe(modelo('9'))], [cubre, null, { grande: cubre }, null], 'se lee por tamaño');
  igual(esObligatorioSuelto(modelo('2', { grande: { recuadroCubre: cubre, recuadroObligatorio: true, arteIncluyeRecuadro: false } }), 'grande'), false, 'con el fondo que tapa, la casilla suelta no cuenta: al sacarlo no aparece tildada');
  igual([esObligatorio(m, 'grande'), esObligatorioSuelto(m, 'grande'), esObligatorio(m, 'chico'), obligatoriosDe(m)], [true, false, false, { grande: true }], 'con fondo que tapa es obligatorio aunque el arte traiga el recuadro; sin él, no');
  igual(esObligatorio(modelo('2', { grande: { recuadroCubre: cubre, arteIncluyeRecuadro: false } }), 'grande'), true, 'y también con la marca destildada (modelo 2)');
  igual(recuadroQueVa(m, 'grande', { noBox: true, boxColor: '#00f', cubres: { grande: cubre } }), { drawBox: true, boxColor: '#00f', cubre }, 'va siempre, con el color elegido');
  igual(recuadroQueVa(m, 'grande', { cubres: { grande: cubre } }).boxColor, '#ffffff', 'sin color: blanco');
  igual(recuadroQueVa(m, 'grande', { noBox: false, boxColor: '#00f' }), { drawBox: false, boxColor: '#00f' }, 'una receta sin el dato no cambia, aunque el modelo lo tenga');
  igual([limpiarCubre({ ...cubre, r: 99 }).r, limpiarCubre({ ...cubre, r: -1 }).r, limpiarCubre({ ...cubre, r: 'x' }).r, limpiarCubre({ ...cubre, w: 0 }), limpiarCubre({ ...cubre, x: 'a' }), limpiarCubre({ ...cubre, x: null }), limpiarCubre({ ...cubre, h: 1e9 }), limpiarCubre([]), limpiarCubre('x')], [5, undefined, undefined, null, null, null, null, null, null], 'un rectángulo roto se ignora y el radio se acota');
  igual(limpiarCubres({ grande: { ...cubre, x: '4', extra: 1 }, otro: cubre, chico: null }), { grande: cubre }, 'de la receta se toma sólo lo conocido');

  const armar = async (overrides) => {
    let spec = null;
    const h = createRotuloIntakeHandler({
      intake: { getConfig: async () => ({ rotulosOutputDir: 'C:/x' }), saveRotuloPdf: async () => ({ ok: true, path: 'x' }), rotuloOrderBuilt: async () => ({ ok: true }) },
      qrcut: { ensureBaseCut: async () => ({ ok: true }) },
      buildTemplate: () => ({ cutId: 'p', cortes: [] }), buildPdf: async (s) => { spec = s; return new Uint8Array(1); }, repeatPdfPage: async (b) => b,
      markType: 0, getBladeOffsetMm: () => 0, toast: () => {}, notify: () => {},
    });
    await h({ id: 1, numero_presupuesto: 1, plancha_id: 'plancha1', modelo_id: '3', tipografia_id: 'f', nombre: 'Ana', cantidad: 1, overrides });
    return spec;
  };
  const api = { modelsList: async () => [m, modelo('9')], readFont: async () => ({ ok: false }), readImage: async () => ({ ok: true, dataUrl: 'data:image/png;base64,AA==' }) };
  const entradas = async (spec) => (await loadRotulosInputs({ ...spec, text: '' }, { api })).sizesInput;
  const viejo = await armar({ boxColor: '#ff0000' });
  ok(!('recuadroCubre' in viejo) && !('cubre' in (await entradas(viejo)).grande) && (await entradas(viejo)).grande.drawBox === false, 'un pedido viejo no lleva fondo aunque el catálogo ya lo tenga');
  const mia = { x: 1, y: 2, w: 20, h: 5, rotation: 0 };
  const nuevo = await armar(JSON.stringify({ boxColor: '#0000ff', recuadroObligatorio: { grande: true }, recuadroCubre: { grande: { ...cubre, w: 30 } }, boxOverrides: { grande: mia, intermedio: mia } }));
  const e = await entradas(nuevo);
  igual([e.grande.cubre, e.grande.boxColor, e.grande.drawBox], [{ ...cubre, w: 30 }, '#0000ff', true], 'un pedido nuevo usa el rectángulo de SU receta, no el del catálogo');
  igual([e.grande.textBox, e.intermedio.textBox], [mia, mia], 'y el lugar del nombre de la receta, en cualquier tamaño, con fondo o sin él');
  igual((await entradas({ ...nuevo, modeloId: '9' })).grande.cubre.w, 30, 'también si hoy el modelo no lo tiene');
}

console.log('E. Guardar, anotar, copias');
{
  const { anotarEnLista, escribirTamanos } = rotulosModelo;
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-franja-'));
  try {
    const dir = path.join(TMP, 'models', 'a');
    const g = (sizes, previo = null) => escribirTamanos({ dir, previo, sizes, escribir: async (r, b) => fs.writeFileSync(r, b), aBuffer: (d) => Buffer.from(d) });
    const { savedSizes } = await g({ grande: { dataUrl: 'g', textBox: caja, arteIncluyeRecuadro: true, recuadroCubre: { ...cubre, malo: 1 } }, intermedio: { dataUrl: 'i', textBox: caja, arteIncluyeRecuadro: true, recuadroObligatorio: true }, chico: { dataUrl: 'c', textBox: caja, arteIncluyeRecuadro: true, recuadroCubre: { x: 1 } } });
    igual(CLAVES.map((k) => [savedSizes[k].recuadroCubre, savedSizes[k].recuadroObligatorio]), [[cubre, true], [undefined, undefined], [undefined, undefined]], 'se guarda limpio, siempre con fondo obligatorio; uno roto no se guarda');
    const m = { id: 'a', nombre: '3', arteIncluyeRecuadro: true, sizes: savedSizes };
    igual((await g({ grande: { conservar: true } }, m)).savedSizes.grande.recuadroCubre, cubre, 'el tamaño que no viene en la carpeta lo conserva');
    await g({ grande: { dataUrl: 'g' }, intermedio: { dataUrl: 'i' }, chico: { dataUrl: 'c' } });
    const an = (d, k = 'grande') => { const s = anotarEnLista([m], [{ id: 'a', sizes: { [k]: d } }]).lista[0].sizes[k]; return [s.recuadroCubre?.w, s.recuadroObligatorio]; };
    igual([an({ recuadroCubre: { ...cubre, w: 20 } }), an({ recuadroCubre: null }), an({ recuadroCubre: { x: 1 } }), an({ deteccion: { tipo: 'mano' } }), an({ recuadroCubre: cubre }, 'chico')], [[20, true], [undefined, undefined], [34, true], [34, true], [34, true]], 'anotar: se pone, se cambia y se saca; uno roto no lo pisa');
    igual(anotarEnLista([m], [{ id: 'a', sizes: { grande: { recuadroCubre: cubre } } }]).tocados, 0, 'el mismo rectángulo no cuenta como cambio');

    const idx = path.join(TMP, 'models-index.json'); const guardar = (l) => fs.writeFileSync(idx, JSON.stringify(l));
    const sin = anotarEnLista([m], [{ id: 'a', sizes: { grande: { recuadroCubre: null, textBox: { ...caja, h: 4 } } } }]).lista[0];
    guardar([sin]); const copia = path.basename(rotulosCarpeta.respaldarIndice(TMP, new Date(Date.now() + 1000)));
    guardar([m]); rotulosCarpeta.restaurarCopiaDeLista(TMP, copia, { escribirIndice: guardar, ahora: new Date(Date.now() + 9000) });
    const v = JSON.parse(fs.readFileSync(idx, 'utf8'))[0].sizes.grande;
    igual([v.recuadroCubre, v.recuadroObligatorio, v.textBox.h], [undefined, undefined, 4], 'volver a la copia de antes saca el fondo y devuelve el lugar del nombre');
    const con = rotulosCarpeta.respaldarIndice(TMP, new Date(Date.now() + 20000)); fs.writeFileSync(con, JSON.stringify([m]));
    rotulosCarpeta.restaurarCopiaDeLista(TMP, path.basename(con), { escribirIndice: guardar, ahora: new Date(Date.now() + 30000) });
    igual(JSON.parse(fs.readFileSync(idx, 'utf8'))[0].sizes.grande.recuadroCubre, cubre, 'y una copia que lo tenía lo trae');
    const difs = diferenciasConRespaldo([m], [sin]);
    igual([difs.map((d) => d.key), cambiosDesdeRespaldo(difs)[0].sizes.grande.recuadroCubre], [['grande'], null], '"Traer solo los recuadros" también lo saca');
    const vuelta = anotarEnLista([m], cambiosDesdeRespaldo(difs)).lista[0].sizes.grande;
    igual([vuelta.recuadroCubre, vuelta.recuadroObligatorio], [undefined, undefined], '  sin dejar el fondo obligatorio colgado');
  } finally { fs.rmSync(TMP, { recursive: true, force: true }); }
}

console.log('F. "Llenar la franja": calcula sin guardar, respeta lo hecho a mano');
{
  const f = { x: 5, y: 28, w: 50, h: 6.6, r: 0.7 }; const buena = conFranja('grande', f);
  const deAntes = buscar(buena).cajaBuscador;
  const ims = { a: buena, b: buena, c: buena, d: (() => { const im = lienzo('grande', BLANCO); pintar(im, enCaja({ x: 0, y: 0, w: 20, h: 40 }), ruido); return im; })(), e: buena, r: null };
  const uno = (id, s, extra) => ({ id, nombre: id, updatedAt: 'f1', arteIncluyeRecuadro: true, sizes: { grande: { arteFile: `${id}.png`, ext: 'png', wPx: 1, hPx: 1, cutMm: { w: 60, h: 40 }, textBox: deAntes, deteccion: { tipo: 'recuadro', confianza: 'alta' }, ...s } }, ...extra });
  const corrida = { ...deAntes, x: deAntes.x + 3, w: deAntes.w - 6 };
  const models = [
    uno('a', {}), uno('b', { textBox: corrida }), uno('c', { arteIncluyeRecuadro: false, recuadroObligatorio: true, deteccion: { tipo: 'mano', confianza: 'alta', visto: true } }),
    uno('d', { textBox: { x: 24, y: 4, w: 30, h: 30, rotation: 0 } }), uno('e', { recuadroCubre: cubre }), uno('r', {}), uno('z', { arteIncluyeRecuadro: false }),
  ];
  const copia = JSON.stringify(models);
  igual(candidatos(models).map((x) => x.m.id), ['a', 'b', 'c', 'd', 'r'], 'entran los que dicen que el arte lo trae y los de fondo obligatorio; no los que ya lo tienen ni los demás');
  const api = { readImage: async ({ modelId }) => (ims[modelId] ? { ok: true, dataUrl: modelId } : { ok: false, error: 'falta' }) };
  const preparar = async (id, key, o) => { const im = ims[id]; const r = buscar(im, { vertical: o.vertical }); return { ...r, placaEn: medirPlaca(im.d, im.W, im.H, key, o.medirEn) }; };
  const r = await calcularLlenado({ api, models, preparar });
  igual(JSON.stringify(models) === copia, true, 'no toca el catálogo');
  const por = Object.fromEntries(r.filas.map((x) => [x.id, x]));
  ok(por.a.estado === 'cambia' && !por.a.aMano && por.a.despues.textBox.h > deAntes.h + 0.5 && por.a.despues.cubre && !por.a.motivos.length, 'el que puso el programa: nombre más grande y fondo, sin dudas');
  ok(por.b.aMano && por.b.despues.textBox === models[1].sizes.grande.textBox && por.b.despues.cubre, 'corrido a mano (no es el del buscador de antes): el nombre no se mueve, sí se propone el fondo');
  ok(por.c.aMano && por.c.despues.textBox === models[2].sizes.grande.textBox && por.c.motivos.length === 1, 'el del modelo 2 (destildado a mano): igual, y para revisar');
  ok(por.d.estado === 'queda' && /fondo de todo el rótulo/.test(por.d.porque), 'donde el blanco es el fondo del rótulo: queda como está, y dice por qué');
  igual(r.sinLeer.map((x) => x.id), ['r'], 'el dibujo que no se puede leer se nombra');
  const { cambios, vencidos } = cambiosDeLlenado(r.filas.filter((x) => x.id !== 'b'), models.map((m) => (m.id === 'c' ? { ...m, updatedAt: 'f2' } : m)));
  igual([cambios.map((c) => c.id), vencidos], [['a'], ['c']], 'guarda sólo lo aceptado que no haya cambiado desde otra PC');
  const nueva = rotulosModelo.anotarEnLista(models, cambiosDeLlenado(r.filas, models).cambios).lista;
  igual([nueva[0].sizes.grande.textBox, nueva[0].sizes.grande.recuadroCubre, nueva[0].sizes.grande.recuadroObligatorio, nueva[1].sizes.grande.textBox, nueva[2].sizes.grande.arteIncluyeRecuadro], [por.a.despues.textBox, por.a.despues.cubre, true, corrida, false], 'al guardar queda lo que se vio');
  {
    const base = por.a; const conD = (dudas, d = models[0].sizes.grande.deteccion) => {
      const mm = uno('a', { deteccion: d }); const f = { ...base, ...decidirTamano(mm, 'grande', { ...buscar(buena), placaEn: { ...buscar(buena).placa, dudas, motivos: dudas.map(String) } }) };
      return [vieneTildada(f), rotulosModelo.anotarEnLista([mm], cambiosDeLlenado([f], [mm]).cambios).lista[0].sizes.grande.deteccion];
    };
    igual([conD([])[0], conD(['sigue'])[0], conD(['tapa'])[0], conD(['puntas'])[0], conD(['sigue', 'tapa'])[0]], [true, true, false, false, false], 'los que tapan dibujo o con puntas sin medir vienen destildados');
    igual([conD([])[1].fondoDudoso, conD(['sigue'])[1], conD(['tapa'])[1]], [undefined, ...[0, 1].map(() => ({ tipo: 'recuadro', confianza: 'alta', visto: false, fondoDudoso: true }))], 'y si se guardan, la duda queda anotada');
    ok(estaPendiente(conD(['tapa'])[1]) && !estaPendiente(conD([])[1]), 'así siguen en «Para revisar»');
    igual(conD(['tapa'], { tipo: 'nada', confianza: 'baja', visto: true })[1], { tipo: 'mano', confianza: 'alta', visto: false, fondoDudoso: true }, 'sin que vuelva lo que ya se había dado por bueno');
  }
  igual(candidatos(nueva).map((x) => x.m.id), ['d', 'r'], 'y una segunda pasada ya no los ofrece');
  igual(await calcularLlenado({ api, models, preparar, sigue: () => false }), null, 'se puede cortar');
  const sinDet = { ...models[0], sizes: { grande: { ...models[0].sizes.grande, deteccion: undefined } } };
  igual(anotarMedida(sinDet, { grande: buscar(buena) }).sizes.grande.deteccion.tipo, 'recuadro', 'un catálogo sin medir: la caja de la versión de antes se sigue reconociendo como del programa');
}

console.log('G. Volver a cargar la carpeta sin el blanco pintado');
{
  const firma = new Array(480).fill(5); const mapa = { nx: 62, ny: 42, dibujo: new Uint8Array(62 * 42), color: new Uint8Array(62 * 42 * 3).fill(5) };
  const franja = { x: 5, y: 28, w: 50, h: 6.6, r: 0.7 }; const con = conFranja('grande', franja);
  const sin = lienzo('grande'); pintar(sin, () => true, ruido); const azul = conFranja('grande', franja, [30, 60, 200]);
  const deAntes = buscar(con).textBox; const suCubre = buscar(con).placa.cubre;
  const cargar = async (nueva, s = {}, otroDibujo = true) => { // otroDibujo: también cambió lo que hay debajo del nombre
    const ims = { viejo: con, nuevo: nueva };
    const preparar = async (d, k, o = {}) => { const im = ims[d]; const r = k === 'grande' ? buscar(im) : { textBox: caja, tipo: 'libre' }; return { dataUrl: d, ext: 'png', wPx: 100, hPx: 100, giro: 0, confianza: 'alta', notas: {}, thumb: 't', firma, mapa: o.conMapa ? { ...mapa, color: mapa.color.map((v) => (im === con || !otroDibujo ? v : 200)) } : null, ...r, placaEn: o.medirEn ? medirPlaca(im.d, im.W, im.H, k, o.medirEn) : null }; };
    const cat = [{ id: 'rot_a', nombre: '50', updatedAt: 'f', arteIncluyeRecuadro: true, sizes: { grande: { arteFile: 'g.png', textBox: deAntes, arteIncluyeRecuadro: true, recuadroCubre: suCubre, recuadroObligatorio: true, deteccion: { tipo: 'recuadro', confianza: 'alta' }, ...s } } }];
    const guardados = [];
    const api = { carpetaLeer: async () => ({ ok: true, dataUrl: 'nuevo', ext: 'png' }), readImage: async () => ({ ok: true, dataUrl: 'viejo' }), modelsRespaldar: async () => ({ ok: true }), modelsOrdenar: async () => {}, modelSave: async (p) => { guardados.push(p); return { ok: true, model: { id: p.id || 'n' } }; } };
    const { items } = await analizarCarpeta({ api, listado: { modelos: [{ numero: '50', archivos: { grande: { rel: 'g', nombre: 'g.png' } } }] }, modelosCargados: cat, preparar });
    await guardarLote({ api, items, modelosCargados: cat, preparar });
    return { slot: items[0].slots.grande, item: items[0], g: guardados[0].sizes.grande, marca: guardados[0].arteIncluyeRecuadro };
  };
  const igualArte = await cargar(con);
  igual([igualArte.g.recuadroCubre, igualArte.g.arteIncluyeRecuadro, igualArte.g.textBox], [suCubre, true, deAntes], 'el mismo dibujo: conserva el fondo, la marca y el lugar del nombre');
  for (const [n, im] of [['con dibujo donde estaba el blanco', sin], ['con la franja pintada de otro color', azul]]) {
    const r = await cargar(im);
    igual([r.slot.sinFranja, 'recuadroCubre' in r.g, r.g.arteIncluyeRecuadro, 'recuadroObligatorio' in r.g, r.marca, r.g.textBox, r.slot.duda], [true, false, false, false, false, deAntes, false], `${n}: es arte sin recuadro, sin fondo que tape, y el nombre sigue en su lugar`);
  }
  const sinMigrar = await cargar(sin, { recuadroCubre: undefined, recuadroObligatorio: undefined });
  igual([sinMigrar.g.arteIncluyeRecuadro, 'recuadroCubre' in sinMigrar.g], [false, false], 'también si el modelo todavía no había pasado por «Llenar la franja»');
  const elegido = elegirRecuadro((await cargar(sin)).item, 'grande', 'anterior').slots.grande;
  igual([elegido.incluye, elegido.cubre], [false, null], 'y elegir "el de antes" no se los devuelve');
  const nuevo = await analizarCarpeta({ api: { carpetaLeer: async () => ({ ok: true, dataUrl: 'n', ext: 'png' }) }, listado: { modelos: [{ numero: '99', archivos: { grande: { rel: 'g', nombre: 'g.png' } } }] }, modelosCargados: [], preparar: async (d, k) => ({ dataUrl: d, giro: 0, confianza: 'alta', notas: {}, firma, ...buscar(con) }) });
  igual([nuevo.items[0].slots.grande.cubre, nuevo.items[0].slots.grande.textBox], [suCubre, deAntes], 'un modelo nuevo con la franja pintada ya entra con el nombre llenándola y su fondo');
  const placaDe = (f) => buscar(conFranja('grande', f)).placa; const P = buscar(con).placa;
  igual([compararPlaca(P, P), compararPlaca(P, placaDe({ ...franja, y: 28.4 })), compararPlaca(P, placaDe({ ...franja, w: 47 })), compararPlaca(P, placaDe({ ...franja, y: 12 })), compararPlaca(P, buscar(azul).placa), compararPlaca(P, null)], ['igual', 'corrida', 'corrida', 'no', 'no', 'no'], 'comparar franjas: igual, corrida o no está');
  for (const [n, f] of [['corrida 0,4 mm', { ...franja, y: 28.4 }], ['corrida 1,5 mm', { ...franja, y: 29.5 }], ['un poco más grande', { ...franja, x: 4.4, w: 51.2, h: 7 }]]) {
    const im = conFranja('grande', f); const r = await cargar(im, {}, false); const p = buscar(im).placa;
    igual([r.g.recuadroCubre, r.g.textBox, r.g.arteIncluyeRecuadro, !!r.g.deteccion?.fondoDudoso, r.slot.duda], [p.cubre, p.textBox, true, false, false], `franja ${n}: el fondo y el nombre se rehacen con la de ahora`);
    const c = r.g.recuadroCubre;
    ok(c.x <= p.placa.x && c.y <= p.placa.y && c.x + c.w >= p.placa.x + p.placa.w && c.y + c.h >= p.placa.y + p.placa.h, '  y la tapa entera: no asoma blanco');
  }
  const aMano = { ...suCubre, w: suCubre.w + 3 };
  const mano = await cargar(conFranja('grande', { ...franja, y: 28.4 }), { recuadroCubre: aMano }, false);
  igual([mano.g.deteccion.fondoDudoso, mano.g.deteccion.visto], [true, false], 'si el fondo estaba acomodado a mano, se rehace y queda en «Para revisar»');
  igual((await cargar(con, { recuadroCubre: aMano })).g.recuadroCubre, aMano, 'con la franja igual, el acomodado a mano no se toca');
  const distinto = await cargar(conFranja('grande', { ...franja, y: 28.4 }));
  igual([distinto.slot.duda, estaPendiente(distinto.g.deteccion)], [true, true], 'franja corrida y además otro dibujo: se pregunta, y mientras tanto queda en «Para revisar»');
  const dos = await cargar(sin, { arteIncluyeRecuadro: false });
  igual(['recuadroCubre' in dos.g, 'recuadroObligatorio' in dos.g], [false, false], 'el del modelo 2 (sin la marca): al irse el blanco no queda «Fondo obligatorio» puesto');
}

console.log('H. El editor: cambiar la imagen de un tamaño y mover el fondo');
{
  const con = buscar(conFranja('grande', { x: 5, y: 28, w: 50, h: 6.6, r: 0.7 }));
  const p = (placaEn) => ({ dataUrl: 'n', ext: 'png', wPx: 100, hPx: 100, textBox: caja, tipo: 'recuadro', placa: placaEn, placaEn });
  const antes = { textBox: con.textBox, incluye: true, cubre: { ...con.placa.cubre, w: 40 }, guardado: { textBox: con.textBox, incluye: true, wPx: 100, hPx: 100 } };
  const a = ponerImagen({ key: 'grande', antes, p: p(con.placa), original: { dataUrl: 'o', ext: 'png' }, nombreNuevo: 'x' });
  igual([a.slot.cubre, a.slot.incluye, a.aviso], [con.placa.cubre, true, ''], 'la imagen nueva trae la franja: el fondo se mide de nuevo');
  const b = ponerImagen({ key: 'grande', antes, p: p(null), original: { dataUrl: 'o', ext: 'png' }, nombreNuevo: 'x' });
  ok(b.slot.cubre === null && b.slot.incluye === false && /ya no trae pintada la franja/.test(b.aviso), 'no la trae: se saca y se avisa');
  igual([cubreEnElArte({ x: -5, y: 38, w: 90, h: 9, rotation: 0, r: 20 }, 'grande'), cubreEnElArte({ x: 55, y: 10, w: 30, h: 4, rotation: 90 }, 'grande')], [{ x: -1, y: 32, w: 62, h: 9, rotation: 0, r: 4.5 }, { x: 44, y: 12, w: 30, h: 4, rotation: 90 }], 'a mano no se puede salir del dibujo con su sangrado, sí del corte');
  igual(TAMANOS.grande.cutW, 60, 'fin');
}

console.log(`\n${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
