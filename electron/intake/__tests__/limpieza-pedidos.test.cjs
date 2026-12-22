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
//   E) carrera: un pedido con la marca en vuelo (o recién marcada) no se
//      vuelve a armar, en las 3 colas; F) cada motivo conocido de rótulos con
//      su código; G) "Buscar ahora" en pausa muestra sus errores; H) apagar una
//      cola olvida los avisos; I) marca aplicada con la respuesta perdida →
//      "quedó marcado"; J) "sin marcar" sobrevive a un reinicio.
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
const frenarMarca = { fotos: null, dobble: null, rotulos: null }; // promesa: la marca espera (y si rechaza, falla)
const frenarLista = { fotos: null, dobble: null, rotulos: null }; // promesa: la lista se baja y espera
const marcar = (cola) => async (_cfg, id) => {
  if (frenarMarca[cola]) await frenarMarca[cola];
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
  listPendingOrders: async () => { const l = pend.fotos.map((o) => ({ ...o })); if (frenarLista.fotos) await frenarLista.fotos; return l; },
  listPendingDobble: async () => { const l = pend.dobble.map((o) => ({ ...o })); if (frenarLista.dobble) await frenarLista.dobble; return l; },
  listPendingRotulos: async () => { const l = pend.rotulos.map((o) => ({ ...o })); if (frenarLista.rotulos) await frenarLista.rotulos; return l; },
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
    id, numero_presupuesto: `R${id}`, plancha_id: 'plancha1', modelo_id: 'm1', nombre: 'Juan',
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
  const destCat = path.join(SALIDA_DOBBLE, savePdf.dobblePdfFileName('Dc-cat', 'Mundial', 'c-cat'));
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
    buildPdf: (sp) => fabricar(sp),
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
  pend.rotulos = []; // marcado: la web deja de traerlo…
  await service.pollCycle(); await despachar();
  pend.rotulos = [pedido.rotulos('d-1')]; // …y después lo vuelve a dejar pendiente
  fabricar = async () => dos;
  await service.pollNow(); await despachar();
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

  // ---------------------------------------------------------------- E
  console.log('\nE) Carrera: un pedido no se arma dos veces mientras (o justo después de) se marca');
  const portero = () => { let abrir; const p = new Promise((r) => { abrir = r; }); return { p, abrir }; };
  const armar = {
    fotos: (id, ok = true) => service.orderBuilt({ id, ok, built: 1, delivered: 1 }),
    dobble: (id, ok = true) => service.dobbleOrderBuilt({ id, ok, pages: 6, expectedPages: 6 }),
    rotulos: (id, ok = true) => service.rotuloOrderBuilt({ id, ok }),
  };
  for (const cola of ['fotos', 'dobble', 'rotulos']) {
    // E1) La marca está en vuelo (lenta) y llega una vuelta, aunque pasen más de
    //     5 minutos (el vencimiento del "en vuelo").
    const id1 = `e1-${cola}`;
    pend[cola] = [pedido[cola](id1)];
    await service.pollCycle();
    const g1 = portero(); frenarMarca[cola] = g1.p;
    const p1 = armar[cola](id1);
    await new Promise((r) => setImmediate(r));
    adelantar(6 * 60 * 1000);
    await service.pollCycle();
    ok(readyDe(READY[cola], id1).length === 1, `${cola}: marca en vuelo + vuelta del poll (aun pasados 5 min) → NO se vuelve a armar`);
    g1.abrir(); frenarMarca[cola] = null;
    const r1 = await p1;
    ok(r1.ok && marcados[cola].includes(id1), `${cola}: la marca termina bien`);
    pend[cola] = []; await service.pollCycle();

    // E2) La vuelta bajó la lista ANTES de que se marcara y llega al pedido
    //     cuando la marca ya terminó.
    const id2 = `e2-${cola}`;
    pend[cola] = [pedido[cola](id2)];
    await service.pollCycle();
    const gl = portero(); frenarLista[cola] = gl.p;
    const vuelta = service.pollCycle(); // baja la lista (con id2) y espera
    await new Promise((r) => setTimeout(r, 20));
    const r2 = await armar[cola](id2); // la marca sale bien mientras tanto
    gl.abrir(); frenarLista[cola] = null;
    await vuelta;
    ok(r2.ok && readyDe(READY[cola], id2).length === 1, `${cola}: lista bajada antes + marca terminada → NO se vuelve a armar`);
    pend[cola] = []; await service.pollCycle();

    // E3) La marca lenta FALLA: mientras está en vuelo no se toca; al fallar
    //     pasa a "sin marcar" sin hueco, y después solo se remarca.
    const id3 = `e3-${cola}`;
    pend[cola] = [pedido[cola](id3)];
    await service.pollCycle();
    const g3 = portero();
    frenarMarca[cola] = g3.p.then(() => { throw new Error('la web no contestó (timeout)'); });
    frenarMarca[cola].catch(() => {});
    const p3 = armar[cola](id3);
    await new Promise((r) => setImmediate(r));
    await service.pollCycle();
    g3.abrir();
    const r3 = await p3; frenarMarca[cola] = null;
    await service.pollCycle();
    ok(r3.ok === false && readyDe(READY[cola], id3).length === 1, `${cola}: marca lenta que falla → no se rearmó ni durante ni después`);
    ok(enPanel(cola, id3), `${cola}: queda "armado, sin marcar" en el panel`);
    adelantar(61 * 1000);
    await service.pollCycle();
    ok(marcados[cola].includes(id3) && readyDe(READY[cola], id3).length === 1, `${cola}: la vuelta siguiente solo lo marca`);
    pend[cola] = []; await service.pollCycle();
  }

  // ---------------------------------------------------------------- F
  console.log('\nF) Cada motivo conocido tiene su código (no todo es "ARMADO")');
  const { loadRotulosInputs } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'rotulos', 'rotulosInputs.js')).href);
  const { planchaCeldas } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'rotulos', 'planchas.js')).href);
  const tamanos = [...new Set(planchaCeldas('plancha1').celdas.map((c) => c.size))];
  const modelo = {
    id: 'm1', nombre: 'Modelo 1', arteIncluyeRecuadro: false,
    sizes: Object.fromEntries(tamanos.map((t) => [t, { artePath: `a-${t}.png`, arteFile: `a-${t}.png`, textBox: { x: 1, y: 1, w: 10, h: 5 }, wPx: 100, hPx: 100, cutMm: { w: 20, h: 20 } }])),
  };
  let hayModelo = false, hayFuente = false, hayArte = true;
  const apiRot = {
    modelsList: async () => (hayModelo ? [modelo] : []),
    readFont: async () => ({ ok: hayFuente, dataUrl: 'data:font/ttf;base64,' }),
    readImage: async () => (hayArte ? { ok: true, dataUrl: 'data:image/png;base64,iVBORw0KGgo=' } : { ok: false }),
  };
  const spec = { planchaId: 'plancha1', modeloId: 'm1', fontId: 'f1', text: 'Juan' };
  const codigo = async (fn) => { try { await fn(); return 'sin error'; } catch (e) { return e.code || `(sin código) ${e.message}`; } };
  ok(await codigo(() => loadRotulosInputs(spec, { estricto: true, api: null })) === 'API_NO_DISPONIBLE', 'sin API → API_NO_DISPONIBLE');
  ok(await codigo(() => loadRotulosInputs(spec, { estricto: true, api: { ...apiRot, modelsList: async () => { throw new Error('disco'); } } })) === 'MODELOS_NO_DISPONIBLES', 'no se puede leer la lista de modelos → MODELOS_NO_DISPONIBLES');
  ok(await codigo(() => loadRotulosInputs(spec, { estricto: true, api: apiRot })) === 'MODELO_INEXISTENTE', 'el modelo no está → MODELO_INEXISTENTE');
  hayModelo = true;
  ok(await codigo(() => loadRotulosInputs(spec, { estricto: true, api: apiRot })) === 'FUENTE', 'hay nombre y la tipografía no carga → FUENTE');
  ok(await codigo(() => loadRotulosInputs(spec, { estricto: false, api: apiRot })) === 'sin error', '…a mano (no estricto) sigue como siempre');
  hayArte = false;
  ok(await codigo(() => loadRotulosInputs({ ...spec, text: '' }, { estricto: true, api: apiRot })) === 'ARTE', 'el arte de un tamaño no se puede leer → ARTE');
  hayArte = true;
  ok(await codigo(() => loadRotulosInputs({ ...spec, text: '' }, { estricto: true, api: apiRot })) === 'sin error', 'con todo en su lugar (sin nombre) → sin error');
  // El escenario de la orden: falla por el modelo, Mariano lo publica, falla
  // por la tipografía → DOS notificaciones.
  hayModelo = false; hayFuente = false;
  fabricar = async (sp) => { await loadRotulosInputs(sp, { estricto: true, api: apiRot }); return uno; };
  pend.rotulos = [pedido.rotulos('f-1')];
  await service.pollNow(); await despachar();
  ok(sinArmar('PR-Rf-1').length === 1 && /modelo de rótulos ya no existe/.test(sinArmar('PR-Rf-1')[0].body), 'falla porque el modelo no existe → avisa');
  hayModelo = true; // Mariano publica el modelo
  await service.pollNow(); await despachar();
  ok(sinArmar('PR-Rf-1').length === 2 && /tipografía/.test(sinArmar('PR-Rf-1')[1].body), 'publicado el modelo, falla por la tipografía → avisa de nuevo (otro código)');
  await service.pollNow(); await despachar();
  ok(sinArmar('PR-Rf-1').length === 2, '…y la tipografía otra vez no repite');
  ok(!marcados.rotulos.includes('f-1'), '…y no se marca procesado');
  pend.rotulos = []; await service.pollCycle(); await despachar();
  fabricar = async () => uno;

  // ---------------------------------------------------------------- G
  console.log('\nG) "Buscar ahora" con el servicio en pausa: procesa y sus errores se ven en el panel');
  service.setConfig({ activo: false });
  ok(errored().length === 0, 'en pausa, panel vacío');
  pend.rotulos = [{ ...pedido.rotulos('g-cant'), cantidad: 0 }, pedido.rotulos('g-ok')];
  await service.pollNow(); await despachar();
  ok(marcados.rotulos.includes('g-ok'), '"Buscar ahora" en pausa procesa los pedidos buenos');
  ok(enPanel('rotulos', 'g-cant'), '…y el que tiene error aparece en el panel');
  service.setConfig({ activo: true });
  pend.rotulos = []; await service.pollCycle(); await despachar();

  // ---------------------------------------------------------------- H
  console.log('\nH) Apagar una cola también olvida qué notificaciones sonaron');
  pend.rotulos = [{ ...pedido.rotulos('h-1'), tipografia_id: null }];
  await service.pollCycle(); await despachar();
  ok(sinArmar('PR-Rh-1').length === 1, 'falla (falta tipografía) → una notificación');
  service.setConfig({ rotulosActive: false }); await despachar();
  ok(ev('intake:orders-gone').some((p) => p.cola === 'rotulos' && p.apagada && p.ids.includes('h-1')), 'al apagar, el main avisa a la pantalla con sus pedidos');
  ok(handler.avisosRegistrados() === 0, '…y la pantalla olvida los avisos');
  service.setConfig({ rotulosActive: true });
  await service.pollCycle(); await despachar();
  ok(sinArmar('PR-Rh-1').length === 2, 'al prenderla y fallar igual → avisa de nuevo (igual que la cantidad inválida)');
  pend.rotulos = []; await service.pollCycle(); await despachar();

  // ---------------------------------------------------------------- I
  console.log('\nI) La marca se aplicó pero se perdió la respuesta → se avisa "quedó marcado"');
  pend.rotulos = [pedido.rotulos('i-r')];
  fallaMarca.rotulos = 1;
  await service.pollCycle(); await despachar();
  ok(enPanel('rotulos', 'i-r') && notifsDe('Pedido de rótulos sin marcar', 'PR-Ri-r').length === 1, 'rótulos: "no se pudo marcar"');
  const procesadoAntes = notifsDe('Pedido de rótulos procesado', 'PR-Ri-r').length;
  pend.rotulos = []; // en la web SÍ quedó marcado
  await service.pollCycle(); await despachar();
  ok(hechos('rotulos', 'i-r').some((p) => p.remarcado), 'rótulos: deja de venir → el main avisa "quedó marcado"');
  ok(notifsDe('Pedido de rótulos procesado', 'PR-Ri-r').length === procesadoAntes + 1 && /marcado/.test(toasts.at(-1)?.text || ''), `rótulos: toast "${toasts.at(-1)?.text}"`);
  ok(!enPanel('rotulos', 'i-r') && handler.avisosRegistrados() === 0, 'rótulos: sale del panel y de los avisos');
  pend.fotos = [pedido.fotos('i-f')];
  await service.pollCycle();
  fallaMarca.fotos = 1;
  await service.orderBuilt({ id: 'i-f', ok: true, built: 1, delivered: 1 });
  pend.fotos = [];
  await service.pollCycle();
  ok(hechos('fotos', 'i-f').some((p) => p.remarcado) && !enPanel('fotos', 'i-f'), 'fotos: igual (aviso "quedó marcado" y sale del panel)');

  // ---------------------------------------------------------------- J
  console.log('\nJ) "Sin marcar" sobrevive a un reinicio: al arrancar se marca, no se rearma');
  pend.rotulos = [pedido.rotulos('j-r')];
  pend.fotos = [pedido.fotos('j-f')];
  await service.pollCycle(); await despachar();
  fallaMarca.fotos = 1;
  await service.orderBuilt({ id: 'j-f', ok: true, built: 1, delivered: 1 });
  ok(!marcados.fotos.includes('j-f'), 'fotos j-f: armado pero sin marcar');
  // rótulos j-r: el manejador ya lo armó y la marca… falla
  fallaMarca.rotulos = 1;
  pend.rotulos = [pedido.rotulos('j-r2')];
  await service.pollCycle(); await despachar();
  pend.rotulos = [pedido.rotulos('j-r'), pedido.rotulos('j-r2')];
  const archivo = path.join(TMP, 'intake-sin-marcar.json');
  const guardado = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  ok(guardado.some((s) => s.cola === 'fotos' && s.id === 'j-f') && guardado.some((s) => s.cola === 'rotulos' && s.id === 'j-r2'), `se guardó en disco (${guardado.map((s) => s.cola + ':' + s.id).join(', ')})`);
  const readyAntes = { f: readyDe(READY.fotos, 'j-f').length, r: readyDe(READY.rotulos, 'j-r2').length };
  const bajadasJ = bajadas.filter((p) => p.startsWith('f/j-f/')).length;
  // "Reinicio": se carga el servicio de cero (mapas vacíos) y arranca.
  delete require.cache[require.resolve('../service.cjs')];
  const service2 = require('../service.cjs');
  service2.start(fakeWin);
  ok(enPanel('fotos', 'j-f') && enPanel('rotulos', 'j-r2'), 'al arrancar, el panel los muestra como "armado, sin marcar"');
  await service2.pollCycle();
  ok(marcados.fotos.includes('j-f') && marcados.rotulos.includes('j-r2'), 'la primera vuelta los marca');
  ok(readyDe(READY.fotos, 'j-f').length === readyAntes.f && readyDe(READY.rotulos, 'j-r2').length === readyAntes.r, 'y NO los vuelve a mandar a armar');
  ok(bajadas.filter((p) => p.startsWith('f/j-f/')).length === bajadasJ, 'ni vuelve a bajar las fotos');
  ok(JSON.parse(fs.readFileSync(archivo, 'utf8')).length === 0, 'el archivo queda vacío');
  ok(readyDe(READY.rotulos, 'j-r').length >= 1, '(el otro pedido, que no había llegado a marcarse, sigue su curso normal)');
  pend.fotos = []; pend.rotulos = [];
  await service2.pollCycle();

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
