// Otro texto para un solo tamaño (contrato web-CRM §16.7): receta, avisos y armado.
// Correr: node src/lib/__tests__/rotulosTextoTamano.test.mjs
import fs from 'node:fs';
import { limpiarTextos, textoDe, textosParaGuardar, tienePropio } from '../../rotulos/textoPorTamano.js';

const TTF = fs.readFileSync(new URL('./fixtures/letras/cookie.ttf', import.meta.url));
globalThis.FontFace = class { async load() { return this; } };
globalThis.document = { fonts: { add() {} } };
const { loadRotulosInputs, planchaUsedSizes } = await import('../../rotulos/rotulosInputs.js');
const { createRotuloIntakeHandler } = await import('../../rotulos/intakeOrder.js');
const { PLANCHA_LIST } = await import('../../rotulos/planchas.js');

let oks = 0; let fallas = 0;
const igual = (a, b, m) => { if (JSON.stringify(a) === JSON.stringify(b)) oks += 1; else { fallas += 1; console.log(`  FALLA ${m}\n    ${JSON.stringify(a)}\n    ${JSON.stringify(b)}`); } };

console.log('A. Qué texto va en cada tamaño');
igual(limpiarTextos({ chico: 'Ana', grande: '  ', intermedio: 5, otro: 'x' }), { chico: 'Ana' }, 'sólo los tamaños con texto; vacíos, raros y desconocidos no cuentan');
igual([null, undefined, {}, 'Ana', [], { chico: '\n ' }].map(limpiarTextos), Array(6).fill(null), 'sin ninguno: nada');
igual(['grande', 'chico'].map((k) => textoDe('Ana López', { chico: 'Ana\n4° A' }, k)), ['Ana López', 'Ana\n4° A'], 'el propio si está; si no, el general (con sus Enter)');
igual([textoDe('G', { chico: ' ' }, 'chico'), textoDe('G', null, 'chico'), textoDe('G', undefined, 'chico'), tienePropio({ chico: ' ' }, 'chico')], ['G', 'G', 'G', false], 'vacío o sin receta: el general');
igual(textosParaGuardar('Ana López', { chico: 'Ana', grande: 'Ana López', intermedio: 'Anita' }, ['grande', 'chico']), { chico: 'Ana' }, 'se guarda sólo lo distinto, de los tamaños que usa la plancha');
igual(textosParaGuardar('Ana', { chico: 'Ana' }, ['chico']), null, 'si dice lo mismo, no se guarda nada');

console.log('B. El pedido de la web');
const SIZES = ['grande', 'intermedio', 'chico'];
const modelo = { id: 'm1', nombre: '1', sizes: Object.fromEntries(SIZES.map((t) => [t, { artePath: 'a', arteFile: `${t}.png`, textBox: { x: 1, y: 1, w: 10, h: 5 }, wPx: 9, hPx: 9, cutMm: { w: 20, h: 20 } }])) };
const api = { modelsList: async () => [modelo], readFont: async (id) => (id === 'cookie' ? { ok: true, dataUrl: `data:font/ttf;base64,${TTF.toString('base64')}` } : { ok: false }), readImage: async () => ({ ok: true, dataUrl: 'data:image/png;base64,iVBORw0KGgo=' }) };
const pedir = async (overrides, extra = {}) => {
  let spec = null; let nombre = null; let error = '';
  const h = createRotuloIntakeHandler({
    intake: { getConfig: async () => ({ rotulosOutputDir: 'C:/x' }), saveRotuloPdf: async (_d, _n, n) => { nombre = n; return { ok: true, fileName: 'x.pdf' }; }, rotuloOrderBuilt: async (p) => { error = p.error || ''; return { ok: true }; } },
    qrcut: { ensureBaseCut: async () => ({ ok: true }) }, buildTemplate: () => ({ cutId: 'p', cortes: [] }),
    buildPdf: async (s) => { spec = s; await loadRotulosInputs(s, { estricto: true, api }); return new Uint8Array(1); },
    repeatPdfPage: async (b) => b, markType: 0, getBladeOffsetMm: () => 0, toast: () => {}, notify: () => {},
  });
  const r = await h({ id: 'a', numero_presupuesto: '7', plancha_id: 'plancha1', modelo_id: 'm1', tipografia_id: 'cookie', nombre: 'Juan Pérez', cantidad: 1, overrides, ...extra });
  return { r, spec, nombre, error };
};
const viejo = await pedir({ motorTexto: 2, noBox: true });
igual(['nombrePorTamano' in viejo.spec, viejo.r.ok], [false, true], 'un pedido sin texto propio arma la misma receta que antes');
igual(JSON.stringify((await pedir({ motorTexto: 2, noBox: true, nombrePorTamano: { chico: '' } })).spec), JSON.stringify(viejo.spec), 'y uno con textos vacíos, también');
for (const ov of [{ motorTexto: 2, nombrePorTamano: { chico: 'Juan' } }, JSON.stringify({ nombrePorTamano: { chico: 'Juan' } })]) {
  const p = await pedir(ov);
  igual([p.r.ok, p.spec.text, p.spec.nombrePorTamano, p.nombre], [true, 'Juan Pérez', { chico: 'Juan' }, 'Juan Pérez'], 'con texto propio: va en su tamaño, y el archivo se llama por el general');
}
let p = await pedir({ nombrePorTamano: { chico: 'Juan 漢' } });
igual([p.r.code, /«Juan 漢» \(el texto propio del tamaño chico\)/.test(p.error)], ['CARACTER_FALTA', true], 'una letra que falta en el texto propio frena y dice cuál es');
p = await pedir({ nombrePorTamano: { intermedio: '漢' } });
igual(/tamaño mediano/.test(p.error), true, 'con el nombre del tamaño que se usa en la web');
igual((await pedir({ nombrePorTamano: { chico: 'Juan' } }, { nombre: ' ' })).r.code, 'NOMBRE_VACIO', 'el general sigue siendo obligatorio');
igual((await pedir({ nombrePorTamano: { chico: 'Juan' } }, { tipografia_id: 'no' })).r.code, 'FUENTE', 'sin tipografía no se arma');
const parcial = PLANCHA_LIST.map((x) => x.id).find((id) => planchaUsedSizes(id).length < 3);
if (parcial) {
  const usa = planchaUsedSizes(parcial); const no = SIZES.find((k) => !usa.includes(k));
  igual((await pedir({ nombrePorTamano: { [no]: '漢' } }, { plancha_id: parcial })).r.ok, true, 'el texto de un tamaño que la plancha no usa no frena');
  igual((await pedir({ nombrePorTamano: Object.fromEntries(usa.map((k) => [k, 'Juan'])) }, { plancha_id: parcial, nombre: 'Juan 漢' })).r.ok, true, 'ni el general si todos los tamaños tienen el suyo');
}

console.log(`\n${oks} OK, ${fallas} fallas`);
process.exit(fallas ? 1 : 0);
