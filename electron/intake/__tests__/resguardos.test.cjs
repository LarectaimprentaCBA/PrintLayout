// Resguardos del intake (orden "cola de tarjetas: instalar, resguardos del
// cambio y cierre de 0.1.233 y 0.1.235"). Cubre:
//   1) TIEMPO MÁXIMO de las llamadas a la web (supabase.cjs): una lista o una
//      marca colgada falla con TIMEOUT (respete o no el fetch la señal);
//   2) una marca colgada en el servicio → MARCAR_FALLO → "sin marcar" en disco
//      (el pedido no queda trabado en `marcando`);
//   3) la lista "sin marcar" del disco ilegible → se aparta como .corrupto (sin
//      pisar otro), se avisa en el panel y en el log;
//   4) la cola de tarjetas no se puede prender sin carpeta (config) y el
//      servicio no arma nada sin carpeta;
//   5) resguardo contra el DOBLE procesamiento con TarjetasApp (Fase 2): al
//      prender (contar y marcar uno por uno) y con la cola prendida (no armar
//      y avisar una vez);
//   6) "Ya lo resolví a mano" (todas las colas) y el TIPO de cada pedido con
//      error (el panel ya no dice "de la última búsqueda a mano" a los "sin
//      marcar");
//   7) laminado por la columna del catálogo, o por el nombre avisando UNA vez;
//   8) códigos de bajada (BAJADA_LOGO, BAJADA_DISENO);
//   9) rótulos: PLANCHA_INEXISTENTE y TAMANO_INEXISTENTE (celda en blanco).
//
// Todo con Supabase, la web y electron SIMULADOS: no se escribe nada real.
// Correr:  npm run test:resguardos

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const Module = require('module');
const { pathToFileURL } = require('node:url');

const TMP = path.join(os.tmpdir(), `pl-resguardos-${process.pid}`);
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
const OUT = path.join(TMP, 'salida');
fs.mkdirSync(OUT);

const realNow = Date.now;
let adelanto = 0;
Date.now = () => realNow() + adelanto;

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- electron simulado (net.fetch controlable) ----
let netFetch = async () => { throw new Error('sin red'); };
const notificaciones = [];
const electronStub = {
  app: { getPath: () => TMP },
  net: { fetch: (...a) => netFetch(...a) },
  Notification: class { constructor(o) { this.o = o; } static isSupported() { return true; } show() { notificaciones.push(this.o); } },
};

// Fase A: los módulos REALES de supabase.cjs y config-store.cjs (solo electron simulado).
let stubSupabase = false;
const origLoad = Module._load;
let supaStub = null; let configStub = null;
Module._load = function (request) {
  if (request === 'electron') return electronStub;
  if (stubSupabase && request.endsWith('config-store.cjs')) return configStub;
  if (stubSupabase && request.endsWith('supabase.cjs')) return supaStub;
  return origLoad.apply(this, arguments);
};
const supaReal = require('../supabase.cjs');
const configReal = require('../config-store.cjs');

async function main() {
  // ===================================================================
  console.log('\n1) Tiempo máximo de las llamadas a la web');
  supaReal.__setTiempos(150);
  const cfgSb = { supabaseUrl: 'http://sb.local', serviceKey: 'k' };
  // a) un fetch que respeta la señal y no contesta nunca
  netFetch = (_url, opts) => new Promise((_, reject) => {
    if (opts && opts.signal) opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'TimeoutError' })));
  });
  let t0 = realNow();
  let e1 = null;
  try { await supaReal.markProcessedTarjetas(cfgSb, 'x1'); } catch (err) { e1 = err; }
  ok(e1 && e1.code === 'TIMEOUT' && realNow() - t0 < 2000, `marca colgada → TIMEOUT en ${realNow() - t0} ms (${e1 && e1.message})`);
  // b) un fetch que NO respeta la señal (el respaldo corta igual)
  netFetch = () => new Promise(() => {});
  t0 = realNow();
  let e2 = null;
  try { await supaReal.listPendingTarjetas(cfgSb); } catch (err) { e2 = err; }
  ok(e2 && e2.code === 'TIMEOUT' && realNow() - t0 < 3000, `lista colgada (fetch que ignora la señal) → TIMEOUT en ${realNow() - t0} ms`);
  let e3 = null;
  try { await supaReal.markProcessed(cfgSb, 'f1'); } catch (err) { e3 = err; }
  let e4 = null;
  try { await supaReal.markProcessedRotulos(cfgSb, 'r1'); } catch (err) { e4 = err; }
  let e5 = null;
  try { await supaReal.listPendingOrders(cfgSb); } catch (err) { e5 = err; }
  ok([e3, e4, e5].every((e) => e && e.code === 'TIMEOUT'), 'fotos, rótulos y la lista de fotos también tienen tope');
  // c) contesta bien → sin cambios
  netFetch = async () => new Response('[{"id":1}]', { status: 200, headers: { 'content-type': 'application/json' } });
  const lista = await supaReal.listPendingTarjetas(cfgSb);
  ok(Array.isArray(lista) && lista.length === 1, 'si la web contesta, todo igual');
  const src = fs.readFileSync(path.join(__dirname, '..', 'supabase.cjs'), 'utf8');
  ok((src.match(/net\.fetch\(/g) || []).length === 1, 'ninguna llamada a net.fetch queda sin tope (la única es la del envoltorio)');

  // ===================================================================
  console.log('\n4a) Sin carpeta no se prende la cola de tarjetas (config)');
  ok(configReal.sanitize({ tarjetasActive: true, tarjetasOutputDir: '' }).tarjetasActive === false, 'prendida sin carpeta → queda apagada');
  ok(configReal.sanitize({ tarjetasActive: true, tarjetasOutputDir: '   ' }).tarjetasActive === false, 'carpeta en blanco → queda apagada');
  ok(configReal.sanitize({ tarjetasActive: true, tarjetasOutputDir: 'D:\\Tarjetas' }).tarjetasActive === true, 'con carpeta → se prende');
  ok(configReal.sanitize({}).tarjetasActive === false, 'por defecto: apagada');

  // ===================================================================
  // Fase B: el SERVICIO con Supabase y config simulados.
  const cfg = {
    supabaseUrl: 'http://sb.local', serviceKey: 'k', activo: true, laRecta: true,
    tarjetasActive: true, tarjetasOutputDir: OUT, rotulosActive: true, rotulosOutputDir: OUT,
    outputDir: TMP, pollSeconds: 60, modoEntrega: 'carpeta',
  };
  configStub = { load: () => ({ ...cfg }), save: (p) => Object.assign(cfg, p || {}), isLaRecta: () => true, MIN_POLL: 15, DEFAULTS: {} };
  let pendientes = [];
  let pendientesRot = [];
  const marcados = [];
  let marca = 'ok'; // 'ok' | 'cuelga' | 'falla'
  let catalogo = [
    { crm_precio_id: 1, faz: 'simple', papel: 'Obra', papel_label: 'Obra', papel_id: 'obra' },
    { crm_precio_id: 2, faz: 'simple', papel: 'Laminado mate', papel_label: 'Laminado mate', papel_id: 'laminado-mate' },
  ];
  let bajadaFalla = false;
  supaStub = {
    SERVER_UA: 'test',
    listPendingOrders: async () => [],
    listPendingDobble: async () => [],
    listPendingRotulos: async () => pendientesRot.map((o) => ({ ...o })),
    listPendingTarjetas: async () => pendientes.map((o) => ({ ...o })),
    listCatalogoTarjetas: async () => catalogo.map((c) => ({ ...c })),
    downloadBucketObject: async (_c, bucket, p) => {
      if (bajadaFalla) throw new Error(`Storage GET (${bucket}/${p}) 404`);
      return Buffer.from('x');
    },
    markProcessedTarjetas: async (_c, id) => {
      if (marca === 'cuelga') return new Promise(() => {});
      if (marca === 'falla') throw new Error('PATCH 503');
      marcados.push(`tarjetas:${id}`); return true;
    },
    markProcessedRotulos: async (_c, id) => { marcados.push(`rotulos:${id}`); return true; },
    markProcessed: async (_c, id) => { marcados.push(`fotos:${id}`); return true; },
    markProcessedDobble: async (_c, id) => { marcados.push(`dobble:${id}`); return true; },
    upsertCatalog: async () => true,
    upsertConfig: async () => true,
  };
  stubSupabase = true;

  // 3) la lista "sin marcar" del disco, ilegible ANTES de arrancar
  console.log('\n3) La lista "sin marcar" del disco ilegible');
  const SM = path.join(TMP, 'intake-sin-marcar.json');
  fs.writeFileSync(SM, '{ esto no es JSON');
  fs.writeFileSync(`${SM}.corrupto`, 'uno anterior que no hay que pisar');
  const service = require('../service.cjs');
  const events = [];
  service.start({ isDestroyed: () => false, webContents: { send: (ch, payload) => events.push({ ch, payload }) } });
  const apartados = fs.readdirSync(TMP).filter((f) => f.startsWith('intake-sin-marcar.json.corrupto'));
  ok(!fs.existsSync(SM) && apartados.length === 2, `se apartó como .corrupto-<fecha> sin pisar el .corrupto anterior (${apartados.join(', ')})`);
  ok(fs.readFileSync(`${SM}.corrupto`, 'utf8') === 'uno anterior que no hay que pisar', 'el .corrupto anterior quedó intacto');
  const g0 = service.getErrored();
  ok(g0.avisos.length === 1 && /ilegible/.test(g0.avisos[0]), 'el panel muestra el aviso');
  ok(events.some((e) => e.ch === 'intake:log' && e.payload.level === 'error' && /ilegible/.test(e.payload.message)), 'queda en el log como error');
  ok(notificaciones.some((n) => /sin marcar/.test(n.title)), 'notificación de Windows');

  // 5) Fase 2 con la cola prendida
  console.log('\n5) Resguardo contra el doble procesamiento (Fase 2)');
  const base = { procesado_printlayout: false, template_id: 'corporativo-geometrico', papel_id: 'obra', producto_crm: { catPrecioId: 1 }, cantidad: 100 };
  pendientes = [
    { ...base, id: 't1', numero_presupuesto: '5001', impreso: true },
    { ...base, id: 't2', numero_presupuesto: '5002', impreso: true },
    { ...base, id: 't3', numero_presupuesto: '5003', impreso: false },
  ];
  await service.pollNow();
  const listos = () => events.filter((e) => e.ch === 'intake:tarjeta-order-ready').map((e) => String(e.payload.id));
  const avisosF2 = () => events.filter((e) => e.ch === 'intake:tarjeta-order-error' && e.payload.code === 'FASE2_IMPRESO');
  ok(!listos().includes('t1') && !listos().includes('t2'), 'los que ya imprimió TarjetasApp NO se mandan a armar');
  ok(listos().includes('t3'), 'el que no imprimió, sí');
  ok(avisosF2().length === 2 && avisosF2().every((e) => /TarjetasApp sigue procesando pedidos: apagá su Fase 2/.test(e.payload.mensaje)), `avisa "TarjetasApp sigue procesando pedidos: apagá su Fase 2" (${avisosF2().length})`);
  await service.pollNow();
  await service.pollNow();
  ok(avisosF2().length === 2, 'otras dos vueltas: el aviso no se repite');
  const g1 = service.getErrored();
  ok(['t1', 't2'].every((id) => g1.errored.some((e) => e.id === id && e.cola === 'tarjetas' && e.tipo === 'datos' && /FASE2_IMPRESO/.test(e.error))), 'quedan en la lista de pedidos con error');
  // al PRENDER la cola: contar y marcar uno por uno
  const cuenta = await service.tarjetasYaImpresas();
  ok(cuenta.ok && cuenta.count === 2 && cuenta.pedidos.map((p) => p.numero).join() === '5001,5002', `al prender: cuenta los ya impresos (${cuenta.count})`);
  const nLog = events.filter((e) => e.ch === 'intake:log').length;
  const m = await service.marcarTarjetasYaImpresas();
  ok(m.ok && m.marcados === 2 && marcados.includes('tarjetas:t1') && marcados.includes('tarjetas:t2'), 'los marca procesados');
  const logsMarca = events.filter((e) => e.ch === 'intake:log').slice(nLog).filter((e) => /ya lo había impreso TarjetasApp/.test(e.payload.message));
  ok(logsMarca.length === 2, 'uno por uno, con una línea de log cada uno');
  ok(!service.getErrored().errored.some((e) => ['t1', 't2'].includes(e.id)), 'y salen de la lista de errores');
  ok(!marcados.includes('tarjetas:t3'), 'el que no imprimió TarjetasApp no se toca');

  // 2) Marca colgada en el servicio
  console.log('\n2) Marca colgada → "sin marcar" en disco');
  service.__setMarcaTiempoMs(200);
  marca = 'cuelga';
  t0 = realNow();
  const rb = await service.tarjetaOrderBuilt({ id: 't3', ok: true, hojas: 4 });
  ok(rb.ok === false && rb.code === 'MARCAR_FALLO' && realNow() - t0 < 2000, `no queda colgada: MARCAR_FALLO en ${realNow() - t0} ms (${rb.error})`);
  const enDisco = JSON.parse(fs.readFileSync(SM, 'utf8'));
  ok(enDisco.some((s) => s.cola === 'tarjetas' && s.id === 't3' && /timeout/.test(s.error)), 'queda en disco como "armado sin marcar"');
  const g2 = service.getErrored();
  const it3 = g2.errored.find((e) => e.id === 't3');
  ok(it3 && it3.tipo === 'sinMarcar', 'en el panel figura con tipo "sinMarcar" (no "de la última búsqueda a mano")');
  marca = 'ok';
  adelanto += 60 * 60 * 1000;
  const nListos = listos().length;
  await service.pollNow();
  ok(marcados.includes('tarjetas:t3') && listos().length === nListos, 'la vuelta siguiente solo lo marca (no lo rearma)');

  // 6) "Ya lo resolví a mano"
  console.log('\n6) "Ya lo resolví a mano"');
  pendientes = [{ ...base, id: 't4', numero_presupuesto: '5004', impreso: false, papel_id: 'raro', producto_crm: { catPrecioId: 99 } }];
  await service.pollNow();
  ok(service.getErrored().errored.some((e) => e.id === 't4' && /PAPEL/.test(e.error)), 'pedido con papel inválido en la lista');
  marca = 'falla';
  const rf = await service.resolverAMano({ cola: 'tarjetas', id: 't4' });
  ok(rf.ok === false && service.getErrored().errored.some((e) => e.id === 't4'), 'si la web no deja marcar: avisa y el pedido sigue en la lista');
  marca = 'ok';
  const nLog2 = events.filter((e) => e.ch === 'intake:log').length;
  const rm = await service.resolverAMano({ cola: 'tarjetas', id: 't4' });
  ok(rm.ok && marcados.includes('tarjetas:t4'), 'marca el pedido procesado en la web');
  ok(!service.getErrored().errored.some((e) => e.id === 't4'), 'sale de la lista');
  ok(events.filter((e) => e.ch === 'intake:log').slice(nLog2).some((e) => /A MANO/.test(e.payload.message) && /5004/.test(e.payload.message) && /PAPEL/.test(e.payload.message)), 'queda en el log con el motivo que tenía');
  ok(events.some((e) => e.ch === 'intake:order-done' && e.payload.cola === 'tarjetas' && e.payload.id === 't4'), 'avisa a la pantalla (order-done)');
  const rr = await service.resolverAMano({ cola: 'rotulos', id: 'r9' });
  ok(rr.ok && marcados.includes('rotulos:r9'), 'vale para rótulos');
  const rfo = await service.resolverAMano({ cola: 'fotos', id: 'f9' });
  ok(rfo.ok && marcados.includes('fotos:f9'), 'vale para fotos');
  ok((await service.resolverAMano({ cola: 'otra', id: 'x' })).ok === false, 'cola desconocida → error');
  // en vuelo (armándose) → no se deja
  pendientes = [{ ...base, id: 't5', numero_presupuesto: '5005', impreso: false }];
  await service.pollNow();
  ok(listos().includes('t5'), 't5 mandado a armar');
  const rv = await service.resolverAMano({ cola: 'tarjetas', id: 't5' });
  ok(rv.ok === false && /armando/.test(rv.error), 'si se está armando, no se deja marcar a mano');
  await service.tarjetaOrderBuilt({ id: 't5', ok: true });

  // 7) Laminado
  console.log('\n7) Laminado: columna del catálogo o nombre (avisando una vez)');
  const T = require('../tarjetas.cjs');
  ok(T.papelDelPedido({ producto_crm: { catPrecioId: 2 } }, catalogo).laminadoPorNombre === true, 'sin columna: se decide por el nombre (y se marca)');
  ok(T.papelDelPedido({ producto_crm: { catPrecioId: 2 } }, [{ ...catalogo[1], laminado: false }]).laminado === false, 'con columna: manda la columna (aunque el nombre diga laminado)');
  ok(T.papelDelPedido({ producto_crm: { catPrecioId: 1 } }, [{ ...catalogo[0], laminado: true }]).laminado === true, 'con columna en true: LAMINAR');
  ok(T.papelDelPedido({ producto_crm: { catPrecioId: 1 } }, [{ ...catalogo[0], laminado: true }]).laminadoPorNombre === false, 'con columna: no se avisa nada');
  const avisoLam = () => events.filter((e) => e.ch === 'intake:log' && /todavía no tiene la columna "laminado"/.test(e.payload.message));
  ok(avisoLam().length === 1 && avisoLam()[0].payload.level === 'warn', `el aviso del log salió UNA vez en todas las vueltas (${avisoLam().length})`);
  pendientes = [{ ...base, id: 't6', numero_presupuesto: '5006', impreso: false }];
  await service.pollNow();
  ok(avisoLam().length === 1, 'otro pedido: no se repite');
  await service.tarjetaOrderBuilt({ id: 't6', ok: true });

  // 8) Códigos de bajada
  console.log('\n8) Códigos de bajada');
  bajadaFalla = true;
  pendientes = [
    { ...base, id: 't7', numero_presupuesto: '5007', impreso: false, logo_path: 'l.png' },
    { ...base, id: 't8', numero_presupuesto: '5008', impreso: false, template_id: 'diseno-propio', diseno_propio: true, diseno_path: 'disenos/d.png', diseno_size: { width: 85, height: 50, bleed: 2 } },
  ];
  await service.pollNow();
  const logBaj = (code, num) => events.some((e) => e.ch === 'intake:log' && e.payload.level === 'error' && e.payload.message.includes(`[${code}]`) && e.payload.message.includes(num));
  ok(logBaj('BAJADA_LOGO', '5007'), 'logo que no baja → [BAJADA_LOGO]');
  ok(logBaj('BAJADA_DISENO', '5008'), 'diseño que no baja → [BAJADA_DISENO]');
  ok(!listos().includes('t7') && !listos().includes('t8'), 'no se mandan a armar (se reintentan con espera)');
  bajadaFalla = false;

  // 4b) Sin carpeta: el servicio no arma nada
  console.log('\n4b) Sin carpeta el servicio no arma');
  adelanto += 60 * 60 * 1000;
  cfg.tarjetasOutputDir = '';
  pendientes = [{ ...base, id: 't9', numero_presupuesto: '5009', impreso: false }];
  const rsc = await service.pollNow();
  ok(rsc.tarjetas && rsc.tarjetas.ok === false && /carpeta/.test(rsc.tarjetas.error), `no busca pedidos: "${rsc.tarjetas && rsc.tarjetas.error}"`);
  ok(!listos().includes('t9'), 'nada mandado a armar (antes fallaba 5 veces con SIN_CARPETA)');
  cfg.tarjetasOutputDir = OUT;

  // 9) Rótulos: plancha inexistente y tamaño que el modelo no tiene
  console.log('\n9) Rótulos: PLANCHA_INEXISTENTE y TAMANO_INEXISTENTE');
  const { loadRotulosInputs } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'rotulos', 'rotulosInputs.js')).href);
  const { existePlancha, planchaCeldas } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'rotulos', 'planchas.js')).href);
  const tamanos = [...new Set(planchaCeldas('plancha1').celdas.map((c) => c.size))];
  const tam = (lista) => Object.fromEntries(lista.map((t) => [t, { artePath: `a-${t}.png`, arteFile: `a-${t}.png`, textBox: { x: 1, y: 1, w: 10, h: 5 }, wPx: 100, hPx: 100 }]));
  let modelo = { id: 'm1', nombre: 'Modelo 1', sizes: tam(tamanos) };
  const apiRot = {
    modelsList: async () => [modelo],
    readFont: async () => ({ ok: false }),
    readImage: async () => ({ ok: true, dataUrl: 'data:image/png;base64,iVBORw0KGgo=' }),
  };
  const codigo = async (fn) => { try { await fn(); return 'sin error'; } catch (e) { return e.code || `(sin código) ${e.message}`; } };
  ok(existePlancha('plancha1') && !existePlancha('p1') && !existePlancha('') && !existePlancha('toString'), 'existePlancha: solo las de verdad');
  ok(await codigo(() => loadRotulosInputs({ planchaId: 'p9', modeloId: 'm1', text: '' }, { estricto: true, api: apiRot })) === 'PLANCHA_INEXISTENTE', 'plancha desconocida → PLANCHA_INEXISTENTE (antes salía en plancha1)');
  ok(await codigo(() => loadRotulosInputs({ planchaId: 'p9', modeloId: 'm1', text: '' }, { estricto: false, api: apiRot })) === 'sin error', '…a mano sigue como siempre');
  modelo = { ...modelo, sizes: tam(tamanos.slice(1)) };
  ok(await codigo(() => loadRotulosInputs({ planchaId: 'plancha1', modeloId: 'm1', text: '' }, { estricto: true, api: apiRot })) === 'TAMANO_INEXISTENTE', `al modelo le falta "${tamanos[0]}" → TAMANO_INEXISTENTE (antes, celdas en blanco)`);
  ok(await codigo(() => loadRotulosInputs({ planchaId: 'plancha1', modeloId: 'm1', text: '' }, { estricto: false, api: apiRot })) === 'sin error', '…a mano: la celda queda vacía como siempre');
  modelo = { ...modelo, sizes: tam(tamanos) };
  ok(await codigo(() => loadRotulosInputs({ planchaId: 'plancha1', modeloId: 'm1', text: '' }, { estricto: true, api: apiRot })) === 'sin error', 'modelo completo → sin error');
  // y el armado automático de un pedido con plancha desconocida no se hace ni se marca
  const { createRotuloIntakeHandler } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'rotulos', 'intakeOrder.js')).href);
  const confirmaciones = [];
  const h = createRotuloIntakeHandler({
    intake: { getConfig: async () => ({ rotulosOutputDir: OUT }), saveRotuloPdf: async () => ({ ok: true, fileName: 'x.pdf' }), rotuloOrderBuilt: async (p) => { confirmaciones.push(p); return { ok: true }; } },
    qrcut: { getConfig: async () => ({}), ensureBaseCut: async () => ({ ok: true }) },
    buildTemplate: () => ({ cutId: 'plancha1', cortes: [[0, 0]], pageWidthMm: 325, pageHeightMm: 500, markMarginMm: 10 }),
    buildPdf: async () => new Uint8Array([1]),
    repeatPdfPage: async (b) => b,
    markType: 0, getBladeOffsetMm: () => 0, toast: () => {}, notify: () => {}, log: () => {},
  });
  const rPl = await h({ id: 'rx', numero_presupuesto: '6001', plancha_id: 'p9', modelo_id: 'm1', tipografia_id: 'f1', nombre: 'Ana', cantidad: 1 });
  ok(rPl && rPl.ok === false && rPl.code === 'PLANCHA_INEXISTENTE' && confirmaciones.at(-1).ok === false, 'pedido de rótulos con plancha desconocida → PLANCHA_INEXISTENTE, no se marca');
  // CORTE en rótulos: el .plt no se pudo dejar → no se marca
  const h2 = createRotuloIntakeHandler({
    intake: { getConfig: async () => ({ rotulosOutputDir: OUT }), saveRotuloPdf: async () => ({ ok: true, fileName: 'x.pdf' }), rotuloOrderBuilt: async (p) => { confirmaciones.push(p); return { ok: true }; } },
    qrcut: { getConfig: async () => ({}), ensureBaseCut: async () => ({ ok: false, error: 'No hay carpeta de cortes configurada.' }) },
    buildTemplate: () => ({ cutId: 'plancha1', cortes: [[0, 0]], pageWidthMm: 325, pageHeightMm: 500, markMarginMm: 10 }),
    buildPdf: async () => new Uint8Array([1]),
    repeatPdfPage: async (b) => b,
    markType: 0, getBladeOffsetMm: () => 0, toast: () => {}, notify: () => {}, log: () => {},
  });
  const rCo = await h2({ id: 'ry', numero_presupuesto: '6002', plancha_id: 'plancha1', modelo_id: 'm1', tipografia_id: 'f1', nombre: 'Ana', cantidad: 1 });
  ok(rCo && rCo.ok === false && rCo.code === 'CORTE' && confirmaciones.at(-1).ok === false && /CORTE/.test(confirmaciones.at(-1).error || ''), 'rótulos: el corte base no se pudo dejar → CORTE, no se marca');

  service.stop?.();
  console.log(`\nRESGUARDOS: ${pass} OK, ${fail} fallas`);
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
