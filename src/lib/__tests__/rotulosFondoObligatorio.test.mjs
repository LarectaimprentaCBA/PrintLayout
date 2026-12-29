// Rótulos: "Fondo obligatorio" por tamaño (contrato web-CRM §16.5).
// Correr: node src/lib/__tests__/rotulosFondoObligatorio.test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import rotulosModelo from '../../../electron/rotulos-modelo.cjs';
import rotulosCarpeta from '../../../electron/rotulos-carpeta.cjs';
import { esObligatorio, limpiarObligatorios, obligatoriosDe, recuadroQueVa, dibujaRecuadro, marcasAlSubir } from '../../rotulos/marcaRecuadro.js';
import { createRotuloIntakeHandler } from '../../rotulos/intakeOrder.js';
import { loadRotulosInputs } from '../../rotulos/rotulosInputs.js';
import { analizarCarpeta, guardarLote, elegirRecuadro, separarDelCargado } from '../../rotulos/cargaCarpeta.js';
import { diferenciasConRespaldo, cambiosDesdeRespaldo, avisosDeRestaurar } from '../../rotulos/paraRevisar.js';

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };
const igual = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : `  → ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`}`);
const CLAVES = ['grande', 'intermedio', 'chico'];
const caja = { x: 6, y: 6, w: 30, h: 8, rotation: 0 };
const modelo = (id, por = {}, extra = {}) => ({ id, nombre: id, arteIncluyeRecuadro: false, sizes: Object.fromEntries(CLAVES.map((k) => [k, { arteFile: `${k}.png`, artePath: 'x', ext: 'png', wPx: 100, hPx: 100, cutMm: { w: 60, h: 40 }, textBox: caja, ...(por[k] || {}) }])), ...extra });

console.log('A. La marca y lo que se dibuja');
{
  const m = modelo('50', { grande: { recuadroObligatorio: true }, chico: { recuadroObligatorio: true, arteIncluyeRecuadro: true }, intermedio: { recuadroObligatorio: 'sí' } });
  igual([obligatoriosDe(m), obligatoriosDe(modelo('9')), obligatoriosDe(null)], [{ grande: true }, null, null], 'sólo la marcada de verdad; apagada si no está, y nunca donde el arte ya trae el recuadro');
  igual([limpiarObligatorios({ grande: true, intermedio: 'true', chico: 1, otro: true }), limpiarObligatorios('x'), limpiarObligatorios({}), limpiarObligatorios(null)], [{ grande: true }, null, null, null], 'de la receta se toma sólo true');
  const op = { noBox: true, boxColor: '#ff0000', obligatorios: { grande: true } };
  igual([recuadroQueVa(m, 'grande', op), recuadroQueVa(m, 'intermedio', op)], [{ drawBox: true, boxColor: '#ff0000' }, { drawBox: false, boxColor: '#ff0000' }], 'obligatorio: se dibuja aunque pidan sin recuadro, con el color elegido; en los demás vale lo elegido');
  igual(recuadroQueVa(m, 'grande', { noBox: true, obligatorios: { grande: true } }), { drawBox: true, boxColor: '#ffffff' }, 'sin color elegido: blanco');
  let distintos = 0;
  for (const a of [true, false, undefined]) for (const b of [true, false]) for (const noBox of [true, false]) for (const k of CLAVES) {
    const x = modelo('z', { grande: { arteIncluyeRecuadro: a, recuadroObligatorio: true } }, { arteIncluyeRecuadro: b });
    const r = recuadroQueVa(x, k, { noBox, boxColor: '#abcdef' });
    if (r.drawBox !== dibujaRecuadro(x, k, noBox) || r.boxColor !== '#abcdef') distintos += 1;
  }
  igual(distintos, 0, 'sin el dato en la receta, igual que siempre (aunque el catálogo esté marcado)');
  const s = marcasAlSubir({ grande: { tipo: 'recuadro', incluye: false, obligatorio: true } }, 'grande', { modeloNuevo: false, yaEstaba: false });
  ok(s.grande.incluye === false, 'la marca automática no pisa un fondo obligatorio');
}

console.log('B. Los pedidos de la web: manda la receta');
{
  const armar = async (overrides) => {
    let spec = null;
    const h = createRotuloIntakeHandler({
      intake: { getConfig: async () => ({ rotulosOutputDir: 'C:/x' }), saveRotuloPdf: async () => ({ ok: true, path: 'x' }), rotuloOrderBuilt: async () => ({ ok: true }) },
      qrcut: { ensureBaseCut: async () => ({ ok: true }) },
      buildTemplate: () => ({ cutId: 'p', cortes: [] }), buildPdf: async (s) => { spec = s; return new Uint8Array(1); }, repeatPdfPage: async (b) => b,
      markType: 0, getBladeOffsetMm: () => 0, toast: () => {}, notify: () => {},
    });
    await h({ id: 1, numero_presupuesto: 1, plancha_id: 'plancha1', modelo_id: '50', tipografia_id: 'f', nombre: 'Ana', cantidad: 1, overrides });
    return spec;
  };
  const marcado = modelo('50', { grande: { recuadroObligatorio: true }, intermedio: { recuadroObligatorio: true } });
  const api = { modelsList: async () => [marcado, modelo('9')], readFont: async () => ({ ok: false }), readImage: async () => ({ ok: true, dataUrl: 'data:image/png;base64,AA==' }) };
  const cajas = async (spec) => { const { sizesInput } = await loadRotulosInputs({ ...spec, text: '' }, { api }); return ['grande', 'intermedio'].map((k) => [sizesInput[k].drawBox, sizesInput[k].boxColor]); };
  const viejo = await armar({ noBox: true, boxColor: '#ff0000' });
  ok(viejo && !('recuadroObligatorio' in viejo), 'un pedido sin el dato: la receta queda como hoy, sin nada nuevo');
  igual(await cajas(viejo), [[false, '#ff0000'], [false, '#ff0000']], 'y no cambia aunque el modelo se haya marcado después');
  const nuevo = await armar(JSON.stringify({ noBox: true, boxColor: '#ff0000', recuadroObligatorio: { grande: true, intermedio: false } }));
  igual([nuevo.recuadroObligatorio, await cajas(nuevo)], [{ grande: true }, [[true, '#ff0000'], [false, '#ff0000']]], 'con el dato: va siempre en ese tamaño, con su color, y en los demás lo que eligió el cliente');
  igual(await cajas(await armar({ noBox: true, recuadroObligatorio: { grande: true } })), [[true, '#ffffff'], [false, '#ffffff']], 'sin boxColor en la receta: blanco');
  igual(await cajas({ ...nuevo, modeloId: '9' }), [[true, '#ff0000'], [false, '#ff0000']], 'y vale aunque hoy el modelo no esté marcado');
}

console.log('C. Guardar, anotar, respaldos');
{
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fondo-'));
  try {
    const { escribirTamanos, anotarEnLista } = rotulosModelo;
    const dir = path.join(TMP, 'models', 'a');
    const g = (sizes, previo = null) => escribirTamanos({ dir, previo, sizes, escribir: async (r, b) => fs.writeFileSync(r, b), aBuffer: (d) => Buffer.from(d) });
    const { savedSizes } = await g({ grande: { dataUrl: 'g', textBox: caja, arteIncluyeRecuadro: false, recuadroObligatorio: true }, intermedio: { dataUrl: 'i', textBox: caja, arteIncluyeRecuadro: true, recuadroObligatorio: true }, chico: { dataUrl: 'c', textBox: caja, arteIncluyeRecuadro: false } });
    igual(CLAVES.map((k) => savedSizes[k].recuadroObligatorio), [true, undefined, undefined], 'se guarda sólo en el marcado, y no junto con "el arte ya trae el recuadro"');
    const m = { id: 'a', nombre: '50', arteIncluyeRecuadro: false, sizes: savedSizes };
    igual((await g({ grande: { conservar: true } }, m)).savedSizes.grande.recuadroObligatorio, true, 'el tamaño que no viene en la carpeta la conserva');
    await g({ grande: { dataUrl: 'g' }, intermedio: { dataUrl: 'i' }, chico: { dataUrl: 'c' } });
    const an = (d) => anotarEnLista([m], [{ id: 'a', sizes: { grande: d } }]).lista[0].sizes.grande.recuadroObligatorio;
    igual([an({ recuadroObligatorio: false }), an({ arteIncluyeRecuadro: true }), an({ deteccion: { tipo: 'mano', confianza: 'alta' } })], [undefined, undefined, true], 'anotar: se puede sacar, se va si el arte pasa a traer el recuadro, y "Está bien así" no la toca');

    const idx = path.join(TMP, 'models-index.json'); const guardar = (l) => fs.writeFileSync(idx, JSON.stringify(l));
    guardar([m]);
    const con = path.basename(rotulosCarpeta.respaldarIndice(TMP, new Date(Date.now() + 1000)));
    const sin = JSON.parse(JSON.stringify(m)); delete sin.sizes.grande.recuadroObligatorio; guardar([sin]);
    const copiaSin = path.basename(rotulosCarpeta.respaldarIndice(TMP, new Date(Date.now() + 5000)));
    rotulosCarpeta.restaurarCopiaDeLista(TMP, con, { escribirIndice: guardar, ahora: new Date(Date.now() + 9000) });
    igual(JSON.parse(fs.readFileSync(idx, 'utf8'))[0].sizes.grande.recuadroObligatorio, true, 'volver a una copia trae la marca de ese día');
    const mira = rotulosCarpeta.restaurarCopiaDeLista(TMP, copiaSin, { simular: true });
    igual(mira.blancos, [{ nombre: '50', key: 'grande' }], 'y si ese día no estaba, avisa cuáles se destildan');
    ok(/«Fondo obligatorio» y se destilda: 50 \(grande\)/.test(avisosDeRestaurar(mira).join('')), 'en palabras');
    const difs = diferenciasConRespaldo([sin], [m]);
    igual([difs.map((d) => d.key), cambiosDesdeRespaldo(difs)[0].sizes.grande.recuadroObligatorio], [['grande'], true], '"Traer solo los recuadros" también la muestra y la trae');
    igual('recuadroObligatorio' in cambiosDesdeRespaldo(diferenciasConRespaldo([m], [{ ...m, sizes: { ...m.sizes, grande: { ...m.sizes.grande, textBox: { ...caja, w: 10 } } } }]))[0].sizes.grande, false, 'si no cambió, no se manda nada de más');
  } finally { fs.rmSync(TMP, { recursive: true, force: true }); }
}

console.log('D. Volver a cargar la carpeta');
{
  const firma = new Array(480).fill(5);
  const mapa = { nx: 62, ny: 42, dibujo: new Uint8Array(62 * 42), color: new Uint8Array(62 * 42 * 3).fill(5) };
  const preparar = async (d, k, o = {}) => ({ dataUrl: d, ext: 'png', wPx: 100, hPx: 100, giro: 0, textBox: { ...caja, w: 20 }, tipo: 'recuadro', confianza: 'alta', notas: {}, thumb: 't', firma, mapa: o.conMapa ? mapa : null });
  const cat = [{ ...modelo('rot_a', { grande: { recuadroObligatorio: true }, chico: { recuadroObligatorio: true } }), nombre: '50' }];
  const guardados = [];
  const api = { carpetaLeer: async (rel) => ({ ok: true, dataUrl: rel, ext: 'png' }), readImage: async () => ({ ok: true, dataUrl: 'v' }), modelsRespaldar: async () => ({ ok: true, carpeta: 'c' }), modelSave: async (p) => { guardados.push(p); return { ok: true, model: { id: p.id || 'n' } }; } };
  const arch = (k) => ({ rel: `50/${k}`, nombre: `${k}.png` });
  const listado = { modelos: [{ numero: '50', archivos: { grande: arch('grande'), intermedio: arch('intermedio') } }] };
  const { items } = await analizarCarpeta({ api, listado, modelosCargados: cat, preparar, sigue: () => true });
  ok(items[0].idExistente === 'rot_a' && items[0].slots.grande.obligatorio === true && !items[0].slots.intermedio.obligatorio, 'el modelo que ya estaba conserva la marca en su tamaño');
  const otro = elegirRecuadro(items[0], 'grande', 'detectado');
  await guardarLote({ api, items: [otro], modelosCargados: cat, preparar });
  igual([guardados[0].sizes.grande.recuadroObligatorio, guardados[0].sizes.grande.arteIncluyeRecuadro, guardados[0].sizes.intermedio.recuadroObligatorio, guardados[0].sizes.chico], [true, false, undefined, { conservar: true }], 'se guarda, también si elige el recuadro nuevo que el buscador da como "ya lo trae"');
  await guardarLote({ api, items: [separarDelCargado(items[0])], modelosCargados: cat, preparar });
  ok(!guardados[1].id && !('recuadroObligatorio' in guardados[1].sizes.grande), 'si es otro modelo, arranca apagada');
}

console.log('E. Las pantallas');
{
  const leer = (x) => fs.readFileSync(new URL(`../../${x}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const gestor = leer('components/RotulosManagerModal.jsx'); const plancha = leer('components/RotulosPlanchaModal.jsx');
  ok(/obligatorio: !!si, \.\.\.\(si \? \{ incluye: false, incluyeTocada: true \} : \{\}\)/.test(gestor) && /\.\.\.\(incluye \? \{ obligatorio: false \} : \{\}\)/.test(gestor), 'en el editor, tildar una destilda la otra');
  ok(/obligatoriosDe\(selectedModel\)/.test(plancha) && /\.\.\.\(obligatorios \? \{ recuadroObligatorio: obligatorios \} : \{\}\)/.test(plancha), 'mostrador: vale la marca del catálogo y queda en el trabajo');
  ok(esObligatorio(modelo('x', { chico: { recuadroObligatorio: true } }), 'chico'), 'fin');
}

console.log(`\n${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
