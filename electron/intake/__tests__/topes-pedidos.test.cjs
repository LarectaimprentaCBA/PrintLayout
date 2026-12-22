// Pedidos de la web: cuántos se arman a la vez y avisos que se pierden
// (auditoría v0.1.242). Servicio real del main con Supabase / electron / config
// MOCKEADOS, y el puente real (preload.cjs) con un ipcRenderer falso.
//   M5.5  sin tope, una vuelta con varios pedidos los bajaba y mandaba a armar
//         TODOS juntos. Ahora: fotos y busca2 de a uno, rótulos y tarjetas de a
//         dos; los demás esperan (sin bajar nada) y salen apenas se libera el
//         lugar, sin esperar la vuelta siguiente del timer.
//   M5.6  un aviso "listo para armar" que sale antes de que la pantalla escuche
//         se perdía y el pedido quedaba "en vuelo" para siempre. Ahora el puente
//         confirma lo que recibe y, al empezar a escuchar, el main le reenvía lo
//         que no le llegó (sin duplicar lo que sí le llegó).
//
// Correr:  node electron/intake/__tests__/topes-pedidos.test.cjs

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const Module = require('module');

const TMP = path.join(os.tmpdir(), `pl-topes-pedidos-${process.pid}`);
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

// Las vueltas las da el test a mano (sin el timer del servicio).
global.setInterval = () => ({ unref() {} });
global.clearInterval = () => {};
const realSetTimeout = global.setTimeout;
global.setTimeout = (fn, ms, ...a) => (ms === 4000 ? 0 : realSetTimeout(fn, ms, ...a));
const esperar = (ms = 30) => new Promise((r) => realSetTimeout(r, ms));

const cfg = {
  supabaseUrl: 'http://sb.local', serviceKey: 'k', activo: true, laRecta: true,
  dobbleActive: true, rotulosActive: true, tarjetasActive: false, outputDir: TMP, pollSeconds: 60,
  modoEntrega: 'carpeta', retentionDays: 7,
};
const pend = { fotos: [], dobble: [], rotulos: [] };
const marcados = [];
const bajadas = [];
const supaStub = {
  listPendingOrders: async () => pend.fotos.map((o) => ({ ...o })),
  listPendingDobble: async () => pend.dobble.map((o) => ({ ...o })),
  listPendingRotulos: async () => pend.rotulos.map((o) => ({ ...o })),
  downloadObject: async (_c, p) => { bajadas.push(p); return Buffer.from([0xff, 0xd8, 0xff]); },
  downloadDobbleObject: async (_c, p) => { bajadas.push(p); return Buffer.from('{}'); },
  markProcessed: async (_c, id) => { marcados.push(`fotos:${id}`); return true; },
  markProcessedDobble: async (_c, id) => { marcados.push(`dobble:${id}`); return true; },
  markProcessedRotulos: async (_c, id) => { marcados.push(`rotulos:${id}`); return true; },
  removeObjects: async () => true,
  removeDobbleObjects: async () => true,
};
const configStub = {
  load: () => ({ ...cfg }),
  save: (p) => Object.assign(cfg, p || {}),
  isLaRecta: () => true,
  MIN_POLL: 15, DEFAULTS: {},
};
// Puente (preload): contextBridge e ipcRenderer falsos.
let puente = null;
const enviados = []; // ipcRenderer.send del puente al main
const escuchas = new Map(); // canal → [handler]
const electronStub = {
  app: { getPath: () => TMP },
  net: { fetch: async () => { throw new Error('sin red en el test'); } },
  contextBridge: { exposeInMainWorld: (_k, api) => { puente = api; } },
  ipcRenderer: {
    invoke: async () => null,
    send: (canal, payload) => enviados.push({ canal, payload }),
    on: (canal, h) => { escuchas.set(canal, [...(escuchas.get(canal) || []), h]); },
    removeListener: (canal, h) => { escuchas.set(canal, (escuchas.get(canal) || []).filter((x) => x !== h)); },
  },
};
const origLoad = Module._load;
Module._load = function (request) {
  if (request === 'electron') return electronStub;
  if (request.endsWith('config-store.cjs')) return configStub;
  if (request.endsWith('supabase.cjs')) return supaStub;
  return origLoad.apply(this, arguments);
};

const service = require('../service.cjs');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };

const events = [];
const fakeWin = { isDestroyed: () => false, webContents: { send: (ch, payload) => events.push({ ch, payload }) } };
const readyDe = (canal, id) => events.filter((e) => e.ch === canal && String(e.payload.id) === String(id));
const FOTOS = 'intake:order-ready';
const DOBBLE = 'intake:dobble-order-ready';
const ROTULOS = 'intake:rotulo-order-ready';
const pedido = {
  fotos: (id) => ({ id, numero_presupuesto: `F${id}`, items: [{ tamano: { tipo: 'preset', id: 'x' }, fotos: [{ path: `f/${id}/1.jpg` }] }] }),
  dobble: (id) => ({ id, numero_presupuesto: `D${id}`, origen: 'propio', receta_path: `d/${id}/receta.json`, nombre_mazo: 'Mazo' }),
  rotulos: (id) => ({ id, numero_presupuesto: `R${id}`, plancha_id: 'plancha1', modelo_id: 'm1', nombre: 'Juan', tipografia_id: 'f1', color: '#000000', cantidad: 1 }),
};
async function hasta(cond, ms = 2000) {
  const t0 = Date.now();
  while (!cond() && Date.now() - t0 < ms) await esperar(10);
  return cond();
}

async function main() {
  service.start(fakeWin);

  // ------------------------------------------------------------------ M5.5
  console.log('\nM5.5) Tope de pedidos armándose a la vez');
  pend.fotos = [pedido.fotos('f1'), pedido.fotos('f2'), pedido.fotos('f3')];
  await service.pollCycle();
  ok(readyDe(FOTOS, 'f1').length === 1 && readyDe(FOTOS, 'f2').length === 0 && readyDe(FOTOS, 'f3').length === 0, 'fotos: de 3 pendientes se manda a armar UNO');
  ok(bajadas.filter((b) => b.startsWith('f/')).length === 1, '…y solo se bajan las fotos de ese (los otros esperan sin bajar nada)');
  await service.pollCycle();
  ok(readyDe(FOTOS, 'f2').length === 0, 'otra vuelta con el primero armándose: sigue esperando');
  await service.orderBuilt({ id: 'f1', ok: true });
  ok(await hasta(() => readyDe(FOTOS, 'f2').length === 1), 'termina el primero → el segundo sale enseguida (sin esperar al timer)');
  ok(readyDe(FOTOS, 'f3').length === 0, '…y el tercero sigue esperando');
  await service.orderBuilt({ id: 'f2', ok: false, error: 'foto rota' });
  ok(await hasta(() => readyDe(FOTOS, 'f3').length === 1), 'un armado que FALLA también libera el lugar → sale el tercero');
  ok(readyDe(FOTOS, 'f2').length === 1, '…y el que falló espera su reintento (no se reenvía al toque)');
  await service.orderBuilt({ id: 'f3', ok: true });
  pend.fotos = [];
  await service.pollCycle();

  pend.dobble = [pedido.dobble('d1'), pedido.dobble('d2')];
  await service.pollCycle();
  ok(readyDe(DOBBLE, 'd1').length === 1 && readyDe(DOBBLE, 'd2').length === 0, 'busca2: de a uno');
  await service.dobbleOrderBuilt({ id: 'd1', ok: true });
  ok(await hasta(() => readyDe(DOBBLE, 'd2').length === 1), 'busca2: al terminar sale el siguiente');
  await service.dobbleOrderBuilt({ id: 'd2', ok: true });
  pend.dobble = [];

  pend.rotulos = [pedido.rotulos('r1'), pedido.rotulos('r2'), pedido.rotulos('r3')];
  await service.pollCycle();
  ok(readyDe(ROTULOS, 'r1').length === 1 && readyDe(ROTULOS, 'r2').length === 1 && readyDe(ROTULOS, 'r3').length === 0, 'rótulos: de a dos');
  await service.rotuloOrderBuilt({ id: 'r1', ok: true });
  ok(await hasta(() => readyDe(ROTULOS, 'r3').length === 1), 'rótulos: al terminar uno sale el tercero');
  await service.rotuloOrderBuilt({ id: 'r2', ok: true });
  await service.rotuloOrderBuilt({ id: 'r3', ok: true });
  pend.rotulos = [];
  await service.pollCycle();

  // "Buscar ahora" con el servicio en pausa: los que esperan también salen.
  service.setConfig({ activo: false });
  pend.fotos = [pedido.fotos('p1'), pedido.fotos('p2')];
  await service.pollNow();
  ok(readyDe(FOTOS, 'p1').length === 1 && readyDe(FOTOS, 'p2').length === 0, 'en pausa, "Buscar ahora": manda uno');
  await service.orderBuilt({ id: 'p1', ok: true });
  ok(await hasta(() => readyDe(FOTOS, 'p2').length === 1), '…y al terminar, el siguiente también (aunque esté en pausa: lo pidió "Buscar ahora")');
  await service.orderBuilt({ id: 'p2', ok: true });
  pend.fotos = [];
  service.setConfig({ activo: true });
  await service.pollCycle();

  // ------------------------------------------------------------------ M5.6
  console.log('\nM5.6) Aviso que sale antes de que la pantalla escuche');
  pend.fotos = [pedido.fotos('e1')];
  await service.pollCycle(); // la pantalla todavía no escucha: el aviso se pierde
  ok(readyDe(FOTOS, 'e1').length === 1, 'el main mandó el aviso (nadie lo recibió)');
  await service.pollCycle();
  ok(readyDe(FOTOS, 'e1').length === 1, 'antes quedaba así para siempre: la vuelta siguiente no lo reenvía (está "en vuelo")');
  service.pantallaEscucha(FOTOS); // la pantalla monta y se suscribe
  ok(readyDe(FOTOS, 'e1').length === 2, 'la pantalla empieza a escuchar → se le reenvía');
  service.pedidoRecibido({ canal: FOTOS, id: 'e1' });
  service.pantallaEscucha(FOTOS); // se re-suscribe (cambió el manejador)
  ok(readyDe(FOTOS, 'e1').length === 2, 'si ya lo recibió, una nueva suscripción NO lo reenvía (no se arma dos veces)');
  await service.orderBuilt({ id: 'e1', ok: true });
  ok(marcados.includes('fotos:e1'), '…y el pedido termina normal');
  pend.fotos = [];
  await service.pollCycle();
  pend.rotulos = [pedido.rotulos('e2')];
  await service.pollCycle();
  service.pantallaEscucha(FOTOS);
  ok(readyDe(ROTULOS, 'e2').length === 1, 'escuchar FOTOS no reenvía los de otra cola');
  service.pantallaEscucha(ROTULOS);
  ok(readyDe(ROTULOS, 'e2').length === 2, 'escuchar RÓTULOS sí');
  ok(service.pedidoRecibido({ canal: 'intake:otro', id: 'e2' }) === false && service.pantallaEscucha('intake:otro') === 0, 'canales desconocidos: no hacen nada');
  await service.rotuloOrderBuilt({ id: 'e2', ok: true });
  pend.rotulos = [];

  console.log('\nM5.6) El puente (preload) avisa solo');
  require('../../preload.cjs');
  ok(puente && puente.intake, 'el puente se carga');
  const vistos = [];
  const off = puente.intake.onOrderReady((p) => vistos.push(p.id));
  ok(enviados.some((e) => e.canal === 'intake:escuchando' && e.payload === FOTOS), 'al suscribirse le avisa al main que ya escucha');
  for (const h of escuchas.get(FOTOS) || []) h({}, { id: 'x9' });
  ok(vistos.join() === 'x9', 'el pedido llega a la pantalla');
  ok(enviados.some((e) => e.canal === 'intake:recibido' && e.payload.canal === FOTOS && e.payload.id === 'x9'), '…y le confirma al main que lo recibió');
  off();
  ok((escuchas.get(FOTOS) || []).length === 0, 'desuscribirse saca el manejador');
  for (const [fn, canal] of [['onDobbleOrderReady', DOBBLE], ['onRotuloOrderReady', ROTULOS], ['onTarjetaOrderReady', 'intake:tarjeta-order-ready']]) {
    puente.intake[fn](() => {});
    ok(enviados.some((e) => e.canal === 'intake:escuchando' && e.payload === canal), `${fn}: también avisa`);
  }
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'main.cjs'), 'utf8');
  ok(/ipcMain\.on\('intake:escuchando', \(_evt, canal\) => \{ intakeService\.pantallaEscucha\(canal\); \}\)/.test(mainSrc)
    && /ipcMain\.on\('intake:recibido', \(_evt, payload\) => \{ intakeService\.pedidoRecibido\(payload\); \}\)/.test(mainSrc), 'el main los atiende');

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* da igual */ }
  console.log(`\nTOPES DE PEDIDOS: ${pass} OK, ${fail} fallas`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error('FALLO:', e); process.exit(1); });
