// Limpieza de errores y avisos de los pedidos de la web (las 3 colas: fotos,
// busca2/dobble y rótulos). Servicio real del main con Supabase / electron /
// config MOCKEADOS, y para rótulos el manejador real de la pantalla
// (src/rotulos/intakeOrder.js). Cubre:
//   A) un pedido con fallos que DEJA DE VENIR sale de los reintentos y del
//      panel, en cada cola; si vuelve, se lo trata como nuevo;
//   B) cola apagada o servicio en pausa: sus errores no quedan como actuales;
//      al volver a encenderla, la primera vuelta recalcula todo;
//   C) armado OK pero la marca en la web falla: no se anuncia "procesado", no
//      se vuelve a armar (ni bajar, ni copiar), la vuelta siguiente solo marca;
//   D) avisos de rótulos: se olvidan al procesarse o al dejar de venir (y si
//      vuelve a fallar, se avisa de nuevo); se agrupan por un código FIJO de
//      motivo, no por el texto (que trae números que cambian).
//
// Correr:  npm run test:limpieza-pedidos

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const Module = require('module');
const { pathToFileURL } = require('node:url');

const TMP = path.join(os.tmpdir(), `pl-limpieza-pedidos-${process.pid}`);
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
const SALIDA_DOBBLE = path.join(TMP, 'salida-busca2');
const SALIDA_ROTULOS = path.join(TMP, 'salida-rotulos');
const PDF_CATALOGO = path.join(TMP, 'mundial.pdf');
fs.writeFileSync(PDF_CATALOGO, Buffer.from('%PDF-1.4\n% catalogo\n'));

// Los timers del servicio (vuelta inicial a los 4 s y cada N s) no corren en el
// test: las vueltas las da el test a mano, para que no se pisen.
global.setInterval = () => ({ unref() {} });
global.clearInterval = () => {};
const realSetTimeout = global.setTimeout;
global.setTimeout = (fn, ms, ...a) => (ms === 4000 ? 0 : realSetTimeout(fn, ms, ...a));

// Reloj adelantable (para que venza el backoff sin esperar).
const realNow = Date.now;
let adelanto = 0;
Date.now = () => realNow() + adelanto;
const adelantar = (ms) => { adelanto += ms; };

const cfg = {
  supabaseUrl: 'http://sb.local', serviceKey: 'k', activo: true, laRecta: true,
  dobbleActive: true, rotulosActive: true, outputDir: TMP, pollSeconds: 60, modoEntrega: 'carpeta',
  dobbleOutputDir: SALIDA_DOBBLE, rotulosOutputDir: SALIDA_ROTULOS, dobbleMazoPdfMap: { m1: PDF_CATALOGO },
  retentionDays: 7,
};
const pend = { fotos: [], dobble: [], rotulos: [] };
const marcados = { fotos: [], dobble: [], rotulos: [] };
const fallaMarca = { fotos: 0, dobble: 0, rotulos: 0 }; // cuántas veces más falla marcar
const bajadas = [];
const marcar = (cola) => async (_cfg, id) => {
  if (fallaMarca[cola] > 0) { fallaMarca[cola] -= 1; throw new Error('la web no contestó (timeout)'); }
  marcados[cola].push(String(id));
  return true;
};
const configStub = {
  load: () => ({ ...cfg }),
  save: (p) => Object.assign(cfg, p || {}),
  isLaRecta: () => true,
  MIN_POLL: 15, DEFAULTS: {},
};
const supaStub = {
  listPendingOrders: async () => pend.fotos.map((o) => ({ ...o })),
  listPendingDobble: async () => pend.dobble.map((o) => ({ ...o })),
  listPendingRotulos: async () => pend.rotulos.map((o) => ({ ...o })),
  downloadObject: async (_c, p) => { bajadas.push(p); return Buffer.from([0xff, 0xd8, 0xff]); },
  downloadDobbleObject: async (_c, p) => { bajadas.push(p); return Buffer.from('{}'); },
  markProcessed: marcar('fotos'),
  markProcessedDobble: marcar('dobble'),
  markProcessedRotulos: marcar('rotulos'),
  removeObjects: async () => true,
  removeDobbleObjects: async () => true,
  upsertCatalog: async () => true,
  upsertConfig: async () => true,
};
const electronStub = {
  app: { getPath: () => TMP },
  net: { fetch: async () => { throw new Error('sin red en el test'); } },
};
const origLoad = Module._load;
Module._load = function (request) {
  if (request === 'electron') return electronStub;
  if (request.endsWith('config-store.cjs')) return configStub;
  if (request.endsWith('supabase.cjs')) return supaStub;
  return origLoad.apply(this, arguments);
};

const service = require('../service.cjs');
const savePdf = require('../save-pdf.cjs');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };

const events = [];
const fakeWin = { isDestroyed: () => false, webContents: { send: (ch, payload) => events.push({ ch, payload }) } };
const ev = (ch) => events.filter((e) => e.ch === ch).map((e) => e.payload);
const errored = () => {
  const st = events.filter((e) => e.ch === 'intake:status' && Array.isArray(e.payload.errored)).pop();
  return st ? st.payload.errored : [];
};
const enPanel = (cola, id) => errored().some((x) => x.cola === cola && String(x.id) === String(id));
const readyDe = (canal, id) => ev(canal).filter((p) => String(p.id) === String(id));
const idos = (cola) => ev('intake:orders-gone').filter((p) => p.cola === cola).flatMap((p) => p.ids);
const hechos = (cola, id) => ev('intake:order-done').filter((p) => p.cola === cola && String(p.id) === String(id));
const BUILT = { fotos: 'orderBuilt', dobble: 'dobbleOrderBuilt', rotulos: 'rotuloOrderBuilt' };
const READY = { fotos: 'intake:order-ready', dobble: 'intake:dobble-order-ready', rotulos: 'intake:rotulo-order-ready' };

const pedido = {
  fotos: (id) => ({ id, numero_presupuesto: `F${id}`, items: [{ tamano: '10x15', fotos: [{ path: `f/${id}/1.jpg` }] }] }),
  dobble: (id) => ({ id, numero_presupuesto: `D${id}`, origen: 'propio', receta_path: `d/${id}/receta.json`, nombre_mazo: 'Mazo' }),
  rotulos: (id) => ({
    id, numero_presupuesto: `R${id}`, plancha_id: 'p1', modelo_id: 'm1', nombre: 'Juan',
    tipografia_id: 'f1', color: '#000000', overrides: null, cantidad: 1,
  }),
};

async function main() {
  service.start(fakeWin);
  const { PDFDocument } = await import('pdf-lib');

  // ---------------------------------------------------------------- A
  console.log('\nA) Un pedido con fallos que deja de venir sale de los reintentos y del panel (las 3 colas)');
  for (const cola of ['fotos', 'dobble', 'rotulos']) {
    const id = `a-${cola}`;
    pend[cola] = [pedido[cola](id)];
    await service.pollCycle();
    ok(readyDe(READY[cola], id).length === 1, `${cola}: se manda a armar`);
    // Falla 5 veces → queda "en error" en el panel.
    for (let k = 0; k < 5; k++) await service[BUILT[cola]]({ id, ok: false, error: `falló el armado (${k})` });
    ok(enPanel(cola, id), `${cola}: tras 5 fallos figura con error en el panel`);
    // Deja de venir (lo marcaron a mano / lo borraron en la web).
    pend[cola] = [];
    await service.pollCycle();
    ok(!enPanel(cola, id), `${cola}: deja de venir → sale del panel en la vuelta siguiente`);
    ok(idos(cola).includes(id), `${cola}: se avisa a la pantalla que ya no viene (intake:orders-gone)`);
    // Vuelve: se lo trata como nuevo (no queda salteado por los 5 fallos viejos).
    pend[cola] = [pedido[cola](id)];
    await service.pollCycle();
    ok(readyDe(READY[cola], id).length === 2, `${cola}: si vuelve, se manda a armar enseguida (los fallos viejos se olvidaron)`);
    await service[BUILT[cola]]({ id, ok: true });
    pend[cola] = [];
    await service.pollCycle();
  }
  // Mismo id en dos colas: no se mezclan.
  pend.fotos = [pedido.fotos('7')];
  pend.rotulos = [pedido.rotulos('7')];
  await service.pollCycle();
  for (let k = 0; k < 5; k++) await service.orderBuilt({ id: '7', ok: false, error: 'foto rota' });
  await service.pollCycle();
  ok(enPanel('fotos', '7') && !enPanel('rotulos', '7'), 'el pedido 7 de fotos en error no arrastra al pedido 7 de rótulos');
  ok(readyDe(READY.rotulos, '7').length === 1, '…que se manda a armar normal');
  await service.rotuloOrderBuilt({ id: '7', ok: true });
  ok(marcados.rotulos.includes('7') && !marcados.fotos.includes('7'), '…y se marca solo el de rótulos');
  pend.fotos = []; pend.rotulos = [];
  await service.pollCycle();
  ok(errored().length === 0, 'sin pendientes: el panel queda sin errores');

  // ---------------------------------------------------------------- B
  console.log('\nB) Cola apagada o servicio en pausa: sin errores viejos como actuales');
  pend.rotulos = [{ ...pedido.rotulos('b-cant'), cantidad: 0 }];
  pend.dobble = [pedido.dobble('b-dob')];
  await service.pollCycle();
  for (let k = 0; k < 5; k++) await service.dobbleOrderBuilt({ id: 'b-dob', ok: false, error: 'combo roto' });
  ok(enPanel('rotulos', 'b-cant') && enPanel('dobble', 'b-dob'), 'antes: cantidad inválida (rótulos) y busca2 en error figuran en el panel');
  const avisosCant = () => ev('intake:rotulo-order-invalid').filter((p) => p.id === 'b-cant').length;
  ok(avisosCant() === 1, 'la cantidad inválida se avisó una vez');
  service.setConfig({ rotulosActive: false });
  ok(!enPanel('rotulos', 'b-cant'), 'se apaga la cola de rótulos → su error sale del panel');
  await service.pollCycle();
  ok(!enPanel('rotulos', 'b-cant'), '…y con la cola apagada no vuelve a aparecer');
  service.setConfig({ rotulosActive: true });
  await service.pollCycle();
  ok(enPanel('rotulos', 'b-cant') && avisosCant() === 2, 'se vuelve a encender → la primera vuelta lo recalcula (figura y se avisa de nuevo)');
  service.setConfig({ activo: false });
  ok(errored().length === 0, 'servicio en pausa → el panel queda sin errores');
  await service.pollCycle();
  ok(errored().length === 0 && avisosCant() === 2, 'en pausa la vuelta automática no busca ni avisa');
  service.setConfig({ activo: true });
  await service.pollCycle();
  ok(enPanel('rotulos', 'b-cant') && avisosCant() === 3, 'al reanudar se recalcula (vuelve a figurar)');
  // Apagada por config cambiada SIN pasar por setConfig: la vuelta la limpia igual.
  for (let k = 0; k < 5; k++) await service.dobbleOrderBuilt({ id: 'b-dob', ok: false, error: 'combo roto' });
  ok(enPanel('dobble', 'b-dob'), 'busca2 vuelve a quedar en error');
  cfg.dobbleActive = false;
  await service.pollCycle();
  ok(!enPanel('dobble', 'b-dob') && enPanel('rotulos', 'b-cant'), 'cola busca2 apagada → la vuelta saca su error (rótulos sigue)');
  cfg.dobbleActive = true;
  pend.rotulos = []; pend.dobble = [];
  await service.pollCycle();
  ok(errored().length === 0, 'sin pendientes: panel vacío');

  // ---------------------------------------------------------------- C
  console.log('\nC) Armado OK pero la marca en la web falla: no se rearma, solo se reintenta marcar');
  // C1) fotos
  pend.fotos = [pedido.fotos('c-f')];
  await service.pollCycle();
  const bajadasF = bajadas.filter((p) => p.startsWith('f/c-f/')).length;
  fallaMarca.fotos = 1;
  let r = await service.orderBuilt({ id: 'c-f', ok: true, built: 1, delivered: 1 });
  ok(r && r.ok === false && r.code === 'MARCAR_FALLO', `fotos: la confirmación devuelve que NO se marcó (${JSON.stringify(r)})`);
  ok(hechos('fotos', 'c-f').length === 0, 'fotos: no se avisa "procesado"');
  ok(enPanel('fotos', 'c-f') && /no se pudo marcar/.test(errored().find((x) => x.id === 'c-f').error), 'fotos: el panel lo muestra como "armado pero sin marcar"');
  await service.pollCycle(); // backoff sin vencer: no hace nada
  ok(readyDe(READY.fotos, 'c-f').length === 1 && !marcados.fotos.includes('c-f'), 'fotos: vuelta antes del backoff → ni rearma ni marca');
  adelantar(61 * 1000);
  await service.pollCycle();
  ok(marcados.fotos.includes('c-f'), 'fotos: vencido el backoff, la vuelta lo marca');
  ok(readyDe(READY.fotos, 'c-f').length === 1, 'fotos: NO se volvió a mandar a armar');
  ok(bajadas.filter((p) => p.startsWith('f/c-f/')).length === bajadasF, 'fotos: NO se volvieron a bajar las fotos');
  ok(hechos('fotos', 'c-f').length === 1 && hechos('fotos', 'c-f')[0].remarcado === true, 'fotos: recién ahora se avisa "procesado" (remarcado)');
  ok(!enPanel('fotos', 'c-f'), 'fotos: sale del panel');
  pend.fotos = [];

  // C2) busca2 del cliente
  pend.dobble = [pedido.dobble('c-d')];
  await service.pollCycle();
  const bajadasD = bajadas.filter((p) => p.startsWith('d/c-d/')).length;
  fallaMarca.dobble = 1;
  r = await service.dobbleOrderBuilt({ id: 'c-d', ok: true, pages: 6, expectedPages: 6 });
  ok(r && r.ok === false && r.code === 'MARCAR_FALLO', 'busca2: la confirmación devuelve que NO se marcó');
  ok(hechos('dobble', 'c-d').length === 0, 'busca2: no se avisa "procesado"');
  await service.pollNow(); // "Buscar ahora": reintenta ya
  ok(marcados.dobble.includes('c-d'), 'busca2: "Buscar ahora" lo marca');
  ok(readyDe(READY.dobble, 'c-d').length === 1, 'busca2: NO se volvió a mandar a armar');
  ok(bajadas.filter((p) => p.startsWith('d/c-d/')).length === bajadasD, 'busca2: NO se volvió a bajar la receta');
  ok(hechos('dobble', 'c-d').some((p) => p.remarcado), 'busca2: recién ahora "procesado"');
  pend.dobble = [];

  // C3) busca2 de catálogo (se copia el PDF y se marca en el main)
  const destCat = path.join(SALIDA_DOBBLE, savePdf.dobblePdfFileName('Dc-cat', 'Mundial'));
  pend.dobble = [{ id: 'c-cat', numero_presupuesto: 'Dc-cat', origen: 'catalogo', mazo_id: 'm1', nombre_mazo: 'Mundial' }];
  fallaMarca.dobble = 1;
  await service.pollCycle();
  ok(fs.existsSync(destCat), 'catálogo: el PDF se copió a la carpeta');
  ok(!marcados.dobble.includes('c-cat') && hechos('dobble', 'c-cat').length === 0, 'catálogo: la marca falló → no hay "procesado"');
  fs.rmSync(destCat); // si se volviera a copiar, reaparecería
  adelantar(61 * 1000);
  await service.pollCycle();
  ok(marcados.dobble.includes('c-cat'), 'catálogo: la vuelta siguiente lo marca');
  ok(!fs.existsSync(destCat), 'catálogo: NO se volvió a copiar el PDF');
  pend.dobble = [];

  // C4) rótulos (con el manejador real de la pantalla)
  const { createRotuloIntakeHandler } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'rotulos', 'intakeOrder.js')).href);
  const { repeatPdfPage } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'rotulos', 'repeatPages.js')).href);
  const d1 = await PDFDocument.create(); d1.addPage([200, 300]);
  const uno = await d1.save();
  const d2 = await PDFDocument.create(); d2.addPage(); d2.addPage();
  const dos = await d2.save();
  let fabricar = async () => uno;
  const toasts = []; const notifs = []; const guardados = [];
  let saveRotuloPdf = async (...a) => {
    const res = savePdf.saveRotuloPdf(...a); // lo mismo que el main
    if (res.ok) guardados.push(res.path);
    return res;
  };
  const handler = createRotuloIntakeHandler({
    intake: {
      getConfig: async () => ({ rotulosOutputDir: SALIDA_ROTULOS }),
      saveRotuloPdf: (...a) => saveRotuloPdf(...a),
      rotuloOrderBuilt: (p) => service.rotuloOrderBuilt(p),
    },
    qrcut: { ensureBaseCut: async () => ({ ok: true }) },
    buildTemplate: () => ({ cutId: 'p1', cortes: [], pageWidthMm: 320, pageHeightMm: 450, markMarginMm: 10 }),
    buildPdf: () => fabricar(),
    repeatPdfPage,
    markType: 0,
    getBladeOffsetMm: () => 0,
    toast: (t) => toasts.push(t),
    notify: (title, body) => notifs.push({ title, body }),
  });
  // Lo que hace App.jsx: cada evento del main al manejador.
  let visto = 0;
  const despachar = async () => {
    while (visto < events.length) {
      const e = events[visto++];
      if (e.ch === READY.rotulos) await handler(e.payload);
      else if (e.ch === 'intake:order-done' && e.payload.cola === 'rotulos') handler.ordenHecha(e.payload);
      else if (e.ch === 'intake:orders-gone' && e.payload.cola === 'rotulos') handler.ordenesIdas(e.payload.ids);
    }
  };
  visto = events.length; // lo de A/B ya se resolvió a mano
  const notifsDe = (title, pr) => notifs.filter((n) => n.title === title && n.body.includes(pr));

  pend.rotulos = [pedido.rotulos('c-r')];
  fallaMarca.rotulos = 1;
  await service.pollCycle(); await despachar();
  ok(guardados.length === 1, 'rótulos: el PDF se guardó');
  ok(!marcados.rotulos.includes('c-r'), 'rótulos: la marca falló');
  ok(notifsDe('Pedido de rótulos procesado', 'PR-Rc-r').length === 0, 'rótulos: NO se anuncia "procesado"');
  ok(toasts.at(-1)?.kind === 'error' && /PDF armado .* no se pudo marcar en la web; se reintenta/.test(toasts.at(-1).text), `rótulos: avisa "PDF armado pero no se pudo marcar" (${toasts.at(-1)?.text})`);
  ok(notifsDe('Pedido de rótulos sin marcar', 'PR-Rc-r').length === 1, 'rótulos: una notificación de Windows de "sin marcar"');
  ok(enPanel('rotulos', 'c-r'), 'rótulos: el panel lo muestra como "armado pero sin marcar"');
  service.setConfig({ rotulosActive: false });
  ok(!enPanel('rotulos', 'c-r'), 'rótulos: con la cola apagada no figura como error actual');
  await service.pollNow(); await despachar();
  ok(!marcados.rotulos.includes('c-r') && readyDe(READY.rotulos, 'c-r').length === 1, 'rótulos: cola apagada → ni marca ni rearma');
  service.setConfig({ rotulosActive: true });
  ok(enPanel('rotulos', 'c-r'), 'rótulos: al encenderla vuelve a figurar (sigue sin marcar)');
  await service.pollCycle(); await despachar();
  ok(marcados.rotulos.includes('c-r'), 'rótulos: la vuelta siguiente lo marca');
  ok(readyDe(READY.rotulos, 'c-r').length === 1 && guardados.length === 1, 'rótulos: NO se rehízo ni se volvió a guardar el PDF');
  ok(notifsDe('Pedido de rótulos procesado', 'PR-Rc-r').length === 1, 'rótulos: recién ahora "procesado"');
  ok(handler.avisosRegistrados() === 0, 'rótulos: procesado → el registro de avisos queda limpio');
  pend.rotulos = [];
  await service.pollCycle(); await despachar();

  // ---------------------------------------------------------------- D
  console.log('\nD) Avisos de rótulos: se olvidan al procesarse o al dejar de venir; código fijo de motivo');
  const sinArmar = (pr) => notifsDe('Pedido de rótulos sin armar', pr);
  // D1) Falla → avisa una vez; reintentos con el mismo motivo no.
  fabricar = async () => dos; // plancha de 2 páginas → PDF_PAGINAS
  pend.rotulos = [pedido.rotulos('d-1')];
  await service.pollCycle(); await despachar();
  await service.pollNow(); await despachar();
  ok(readyDe(READY.rotulos, 'd-1').length === 2 && sinArmar('PR-Rd-1').length === 1, 'falla 2 veces por lo mismo → 1 notificación');
  // D2) Se procesa bien → registro limpio; vuelve a fallar → vuelve a avisar.
  fabricar = async () => uno;
  await service.pollNow(); await despachar();
  ok(marcados.rotulos.includes('d-1'), 'arreglado: se procesa');
  ok(handler.avisosRegistrados() === 0, 'procesado OK → registro de avisos limpio');
  fabricar = async () => dos;
  await service.pollNow(); await despachar(); // (la web lo volvió a dejar pendiente)
  ok(sinArmar('PR-Rd-1').length === 2, 'vuelve a fallar por lo mismo → se notifica de nuevo');
  // D3) Deja de venir → registro limpio; vuelve fallando → avisa de nuevo.
  pend.rotulos = [];
  await service.pollCycle(); await despachar();
  ok(handler.avisosRegistrados() === 0, 'deja de venir → registro de avisos limpio (lo dice el main)');
  pend.rotulos = [pedido.rotulos('d-1')];
  await service.pollCycle(); await despachar();
  ok(sinArmar('PR-Rd-1').length === 3, 'vuelve y falla → se notifica de nuevo');
  pend.rotulos = [];
  await service.pollCycle(); await despachar();
  // D4) Mismo motivo con texto distinto (números que cambian) → UNA notificación.
  fabricar = async () => uno;
  const realStat = fs.statSync;
  let corto = 1;
  fs.statSync = (p, ...a) => {
    const st = realStat(p, ...a);
    if (String(p).startsWith(SALIDA_ROTULOS) && String(p).endsWith('.pdf')) {
      return { ...st, size: st.size - (corto++) }; // cada intento "faltan" otros bytes
    }
    return st;
  };
  pend.rotulos = [pedido.rotulos('d-4')];
  for (let k = 0; k < 3; k++) { await service.pollNow(); await despachar(); }
  fs.statSync = realStat;
  const errTxt = toasts.filter((t) => t.kind === 'error' && t.text.includes('PR-Rd-4')).map((t) => t.text);
  ok(errTxt.length === 3 && new Set(errTxt).size === 3, `3 intentos con textos distintos ("incompleto: X de Y bytes" cambia): ${errTxt.map((t) => t.match(/\d+ de \d+/)?.[0]).join(', ')}`);
  ok(sinArmar('PR-Rd-4').length === 1, `…pero UNA sola notificación (mismo código PDF_INCOMPLETO) (${sinArmar('PR-Rd-4').length})`);
  ok(!marcados.rotulos.includes('d-4'), '…y no se marca procesado');
  // D5) Otro motivo para el mismo pedido → otra notificación.
  pend.rotulos = [{ ...pedido.rotulos('d-4'), tipografia_id: null }];
  await service.pollNow(); await despachar();
  ok(sinArmar('PR-Rd-4').length === 2 && /tipografia_id/.test(sinArmar('PR-Rd-4')[1].body), 'otro motivo (falta tipografía) → otra notificación');
  pend.rotulos = [];
  await service.pollCycle(); await despachar();

  // Códigos fijos del guardado.
  const malo = savePdf.saveRotuloPdf(SALIDA_ROTULOS, '1', 'x', Buffer.from('hola'), 1);
  ok(malo.ok === false && malo.code === 'PDF_INVALIDO', `bytes que no son PDF → code PDF_INVALIDO (${malo.code})`);
  const sinDir = savePdf.saveRotuloPdf('', '1', 'x', uno, 1);
  ok(sinDir.ok === false && sinDir.code === 'SIN_CARPETA', 'sin carpeta → code SIN_CARPETA');
  ok(errored().length === 0, 'al final, el panel sin errores');

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* da igual */ }
  console.log(`\nLIMPIEZA DE PEDIDOS: ${pass} OK, ${fail} fallas`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
