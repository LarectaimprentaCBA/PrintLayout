// Pedidos de RÓTULOS de la web con un nombre que no se puede imprimir bien
// (auditoría v0.1.242, M5.3):
//   - si la tipografía no tiene alguna letra del nombre, el lienzo del navegador
//     la dibujaba con OTRA fuente sin avisar → ahora el pedido no se arma y queda
//     con su motivo CARACTER_FALTA (a mano, la pantalla de rótulos sigue igual);
//   - un pedido sin nombre armaba la plancha con los recuadros vacíos → ahora
//     queda con su motivo NOMBRE_VACIO.
// Con una tipografía de verdad (fixtures/letras/cookie.ttf) y el manejador real
// de la pantalla (src/rotulos/intakeOrder.js); lo demás, falso.
// Correr: node src/lib/__tests__/rotulosLetras.test.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const TTF = fs.readFileSync(path.join(AQUI, 'fixtures', 'letras', 'cookie.ttf'));

// La pantalla carga la tipografía con FontFace; en node no existe: se imita.
globalThis.FontFace = class { constructor(fam) { this.family = fam; } async load() { return this; } };
globalThis.document = { fonts: { add() {} } };

const { loadRotulosInputs, caracteresSinLetra } = await import('../../rotulos/rotulosInputs.js');
const { createRotuloIntakeHandler } = await import('../../rotulos/intakeOrder.js');
const { planchaCeldas } = await import('../../rotulos/planchas.js');

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };

const tamanos = [...new Set(planchaCeldas('plancha1').celdas.map((c) => c.size))];
const modelo = {
  id: 'm1', nombre: 'Modelo 1', arteIncluyeRecuadro: false,
  sizes: Object.fromEntries(tamanos.map((t) => [t, { artePath: `a-${t}.png`, arteFile: `a-${t}.png`, textBox: { x: 1, y: 1, w: 10, h: 5 }, wPx: 100, hPx: 100, cutMm: { w: 20, h: 20 } }])),
};
let lecturasFuente = 0;
const api = {
  modelsList: async () => [modelo],
  readFont: async () => { lecturasFuente += 1; return { ok: true, dataUrl: `data:font/ttf;base64,${TTF.toString('base64')}` }; },
  readImage: async () => ({ ok: true, dataUrl: 'data:image/png;base64,iVBORw0KGgo=' }),
};
const spec = (text) => ({ planchaId: 'plancha1', modeloId: 'm1', fontId: 'cookie', text });
const codigo = async (fn) => { try { await fn(); return 'sin error'; } catch (e) { return e.code || `(sin código) ${e.message}`; } };

console.log('\n1) Letras que la tipografía no tiene');
ok((await caracteresSinLetra(api, 'cookie', 'Juan Pérez')).length === 0, 'Juan Pérez: cookie.ttf tiene todas');
const faltan = await caracteresSinLetra(api, 'cookie', 'Juan 漢 😀');
ok(faltan.join('') === '漢😀', `"Juan 漢 😀": faltan ${faltan.join(', ')}`);
ok((await caracteresSinLetra(api, 'cookie', 'Ana\nMaría')).length === 0, 'el salto de línea no cuenta');
ok(lecturasFuente === 1, `la tabla de letras se lee una sola vez por tipografía (${lecturasFuente})`);
ok(await caracteresSinLetra({ readFont: async () => ({ ok: true, dataUrl: 'data:font/ttf;base64,AAAA' }) }, 'rota', 'x') === null, 'tipografía ilegible: no se puede revisar (null), no inventa');
ok(await codigo(() => loadRotulosInputs(spec('Juan Pérez'), { estricto: true, api })) === 'sin error', 'pedido con todas las letras: se arma');
ok(await codigo(() => loadRotulosInputs(spec('Juan 漢'), { estricto: true, api })) === 'CARACTER_FALTA', 'pedido con una letra que falta → CARACTER_FALTA');
let msg = '';
try { await loadRotulosInputs(spec('Juan 漢'), { estricto: true, api }); } catch (e) { msg = e.message; }
ok(/漢 \(U\+6F22\)/.test(msg) && /otra letra/.test(msg), `el motivo dice cuál: "${msg}"`);
ok(await codigo(() => loadRotulosInputs(spec('Juan 漢'), { estricto: false, api })) === 'sin error', 'a mano (no estricto) sigue como siempre');

console.log('\n2) El pedido de la web (manejador de la pantalla)');
const confirmados = [];
const guardados = [];
const notifs = [];
const handler = createRotuloIntakeHandler({
  intake: {
    getConfig: async () => ({ rotulosOutputDir: 'C:/salida' }),
    saveRotuloPdf: async (...a) => { guardados.push(a); return { ok: true, fileName: 'x.pdf' }; },
    rotuloOrderBuilt: async (p) => { confirmados.push(p); return { ok: true }; },
  },
  qrcut: { ensureBaseCut: async () => ({ ok: true, existed: true }) },
  buildTemplate: () => ({ cutId: 'plancha1', cortes: [], pageWidthMm: 320, pageHeightMm: 450, markMarginMm: 10 }),
  // Como en la app: el PDF se arma en modo estricto (carga modelo, arte y letra).
  buildPdf: async (s) => { await loadRotulosInputs(s, { estricto: true, api }); return new TextEncoder().encode('%PDF-1.7'); },
  repeatPdfPage: async (b) => b,
  markType: 0,
  getBladeOffsetMm: () => 0,
  toast: () => {},
  notify: (title, body) => notifs.push({ title, body }),
});
const pedido = (id, nombre) => ({ id, numero_presupuesto: '700', plancha_id: 'plancha1', modelo_id: 'm1', tipografia_id: 'cookie', nombre, color: '#000000', overrides: null, cantidad: 1 });
let r = await handler(pedido('a', 'Juan 漢'));
ok(r.ok === false && r.code === 'CARACTER_FALTA' && guardados.length === 0, 'letra que falta: no se guarda el PDF');
ok(confirmados.at(-1).ok === false && /^\[CARACTER_FALTA\] /.test(confirmados.at(-1).error), `al main le llega el motivo (${confirmados.at(-1).error})`);
ok(notifs.length === 1 && /PR-700/.test(notifs[0].body), 'avisa (una notificación)');
for (const nombre of ['', '   ', null]) {
  r = await handler(pedido(`v${String(nombre)}`, nombre));
  ok(r.ok === false && r.code === 'NOMBRE_VACIO' && confirmados.at(-1).ok === false && /^\[NOMBRE_VACIO\] /.test(confirmados.at(-1).error), `nombre ${JSON.stringify(nombre)} → NOMBRE_VACIO, sin PDF`);
}
ok(guardados.length === 0, 'ninguno de esos guardó un PDF');
r = await handler(pedido('b', 'Juan Pérez'));
ok(r.ok === true && guardados.length === 1 && confirmados.at(-1).ok === true, 'el pedido bueno se arma y se confirma');

console.log(`\nRÓTULOS LETRAS: ${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
