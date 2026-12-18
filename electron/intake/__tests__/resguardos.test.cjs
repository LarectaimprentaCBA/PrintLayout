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
  let catalogoFalla = false;
  let desmarcar = 'ok';
  const desmarcados = [];
  let armadosWeb = [];
  let pendientesFotos = [];
  let marcaFotos = 'ok';
  let bajadas = 0;
  const procesadasWeb = new Set();
  supaStub = {
    SERVER_UA: 'test',
    listPendingOrders: async () => pendientesFotos.filter((o) => !marcados.includes(`fotos:${o.id}`)).map((o) => ({ ...o })),
    downloadObject: async () => Buffer.from('foto'),
    listPendingDobble: async () => [],
    listPendingRotulos: async () => pendientesRot.map((o) => ({ ...o })),
    // Como la base: lo marcado procesado deja de venir; lo desmarcado vuelve.
    listPendingTarjetas: async () => pendientes.filter((o) => !procesadasWeb.has(String(o.id))).map((o) => ({ ...o })),
    listCatalogoTarjetas: async () => {
      if (catalogoFalla) throw new Error('REST tarjetas_web 503');
      return catalogo.map((c) => ({ ...c }));
    },
    unmarkTarjetas: async (_c, id) => {
      if (desmarcar === 'falla') throw new Error('PATCH 503');
      desmarcados.push(String(id)); procesadasWeb.delete(String(id)); return true;
    },
    listProcessedTarjetas: async (_c, { numero }) => armadosWeb.filter((o) => !numero || String(o.numero_presupuesto) === String(numero)),
    downloadBucketObject: async (_c, bucket, p) => {
      bajadas += 1;
      if (bajadaFalla) throw new Error(`Storage GET (${bucket}/${p}) 404`);
      return Buffer.from('x');
    },
    markProcessedTarjetas: async (_c, id) => {
      if (marca === 'cuelga') return new Promise(() => {});
      if (marca === 'falla') throw new Error('PATCH 503');
      marcados.push(`tarjetas:${id}`); procesadasWeb.add(String(id)); return true;
    },
    markProcessedRotulos: async (_c, id) => { marcados.push(`rotulos:${id}`); return true; },
    markProcessed: async (_c, id) => {
      if (marcaFotos === 'falla') throw new Error('PATCH 503');
      marcados.push(`fotos:${id}`); return true;
    },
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
  const errTarj = (code) => events.filter((e) => e.ch === 'intake:tarjeta-order-error' && e.payload.code === code);
  ok(!listos().includes('t1') && !listos().includes('t2'), 'los que ya imprimió TarjetasApp NO se mandan a armar');
  ok(listos().includes('t3'), 'el que no imprimió, sí');
  ok(errTarj('FASE2_IMPRESO').length === 2 && errTarj('FASE2_IMPRESO').every((e) => !/sigue procesando/.test(e.payload.mensaje) && /Volver a armar/.test(e.payload.mensaje)),
    'los que ya llegaron impresos (de antes del cambio) se listan SIN la alarma de Fase 2, con "Volver a armar"');
  ok(errTarj('FASE2_ACTIVA').length === 0, 'no hay alarma: nadie imprimió nada mientras PrintLayout miraba');
  await service.pollNow();
  await service.pollNow();
  ok(errTarj('FASE2_IMPRESO').length === 2, 'otras dos vueltas: el aviso no se repite');
  const g1 = service.getErrored();
  ok(['t1', 't2'].every((id) => g1.errored.some((e) => e.id === id && e.cola === 'tarjetas' && e.tipo === 'datos' && /FASE2_IMPRESO/.test(e.error))), 'quedan en la lista de pedidos con error');
  // al PRENDER la cola: contar y marcar EXACTAMENTE los que se mostraron
  const cuenta = await service.tarjetasYaImpresas();
  ok(cuenta.ok && cuenta.count === 2 && cuenta.pedidos.map((p) => p.numero).join() === '5001,5002', `al prender: cuenta los ya impresos (${cuenta.count})`);
  // Entre la pregunta y el "sí", aparece otro ya impreso: NO se marca (no se mostró).
  pendientes.push({ ...base, id: 't11', numero_presupuesto: '5011', impreso: true });
  const nLog = events.filter((e) => e.ch === 'intake:log').length;
  const m = await service.marcarTarjetasYaImpresas(cuenta.pedidos);
  ok(m.ok && m.marcados === 2 && marcados.includes('tarjetas:t1') && marcados.includes('tarjetas:t2'), 'los marca procesados');
  ok(!marcados.includes('tarjetas:t11'), 'el que apareció después de la pregunta NO se marca (antes se volvía a listar)');
  const logsMarca = events.filter((e) => e.ch === 'intake:log').slice(nLog).filter((e) => /ya lo había impreso TarjetasApp/.test(e.payload.message));
  ok(logsMarca.length === 2, 'uno por uno, con una línea de log cada uno');
  ok(!service.getErrored().errored.some((e) => ['t1', 't2'].includes(e.id)), 'y salen de la lista de errores');
  ok(!marcados.includes('tarjetas:t3'), 'el que no imprimió TarjetasApp no se toca');
  ok((await service.marcarTarjetasYaImpresas()).ok === false, 'sin la lista de lo que se mostró, no marca nada');
  pendientes = pendientes.filter((o) => !['t1', 't2'].includes(o.id));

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

  // 5b) La alarma de verdad: otro sistema imprime un pedido que estaba pendiente acá.
  console.log('\n5b) Alarma solo cuando de verdad hay otro sistema marcando');
  pendientes.push({ ...base, id: 't12', numero_presupuesto: '5012', impreso: false });
  adelanto += 60 * 60 * 1000;
  await service.pollCycle();
  ok(listos().includes('t12'), 'pedido nuevo sin imprimir: se manda a armar');
  pendientes = pendientes.map((o) => (o.id === 't12' ? { ...o, impreso: true } : o)); // la Fase 2 lo imprimió a la vez
  await service.pollCycle();
  const alarma = errTarj('FASE2_ACTIVA');
  ok(alarma.length === 1 && /TarjetasApp sigue procesando pedidos: apagá su Fase 2/.test(alarma[0].payload.mensaje) && /5012/.test(alarma[0].payload.mensaje),
    `lo vimos sin imprimir y aparece impreso → alarma "TarjetasApp sigue procesando pedidos: apagá su Fase 2" (${alarma.length})`);
  await service.pollCycle();
  ok(errTarj('FASE2_ACTIVA').length === 1, 'la alarma sale una vez por pedido');
  ok(!errTarj('FASE2_IMPRESO').some((e) => e.payload.id === 't12'), 'y no se repite como "ya impreso"');
  await service.tarjetaOrderBuilt({ id: 't12', ok: true, hojas: 4 });
  ok(marcados.includes('tarjetas:t12'), 'el armado que ya estaba en curso termina y se marca');

  // 2b) "Volver a armar"
  console.log('\n2b) Volver a armar un pedido (sin tocar la base a mano)');
  // t11: pendiente y ya impreso por TarjetasApp → no se arma solo.
  await service.pollCycle();
  ok(!listos().includes('t11') && service.getErrored().errored.some((e) => e.id === 't11' && /FASE2_IMPRESO/.test(e.error)), 't11 (impreso por TarjetasApp) no se arma solo: queda en la lista');
  const rv1 = await service.volverAArmar({ cola: 'tarjetas', id: 't11', numero: '5011' });
  await espera(50);
  ok(rv1.ok && desmarcados.includes('t11'), 'lo desmarca en la web');
  ok(listos().includes('t11'), 'y lo arma enseguida AUNQUE figure impreso');
  ok(!service.getErrored().errored.some((e) => e.id === 't11'), 'sale de la lista de errores');
  ok(events.some((e) => e.ch === 'intake:log' && /VOLVER A ARMAR/.test(e.payload.message) && /5011/.test(e.payload.message)), 'queda en el log');
  const rvEnCurso = await service.volverAArmar({ cola: 'tarjetas', id: 't11' });
  ok(rvEnCurso.ok === false && /armando/.test(rvEnCurso.error), 'mientras se arma, no se deja pedir de nuevo');
  await service.tarjetaOrderBuilt({ id: 't11', ok: true, hojas: 4 });
  ok(marcados.filter((x) => x === 'tarjetas:t11').length === 1, 'armado y marcado');
  // Uno ya armado y marcado (no está entre los pendientes): se desmarca y vuelve.
  armadosWeb = [{ id: 't1', numero_presupuesto: '5001', cantidad: 100, created_at: '2026-12-16T10:00:00Z', impreso: true }];
  const arm = await service.tarjetasArmadas({ numero: '5001' });
  ok(arm.ok && arm.pedidos.length === 1 && arm.pedidos[0].id === 't1' && arm.pedidos[0].impreso === true, 'busca los ya armados por número (solo lee)');
  pendientes.push({ ...base, id: 't1', numero_presupuesto: '5001', impreso: true });
  procesadasWeb.add('t1');
  await service.volverAArmar({ cola: 'tarjetas', id: 't1', numero: '5001' });
  await espera(50);
  ok(listos().filter((x) => x === 't1').length === 1, 'un pedido ya procesado (PR-1954 de la prueba) se vuelve a armar con el botón');
  await service.tarjetaOrderBuilt({ id: 't1', ok: true, hojas: 4 });
  desmarcar = 'falla';
  const rvMal = await service.volverAArmar({ cola: 'tarjetas', id: 't2', numero: '5002' });
  ok(rvMal.ok === false && !listos().includes('t2'), 'si la web no deja desmarcarlo: avisa y no se arma');
  desmarcar = 'ok';
  ok((await service.volverAArmar({ cola: 'rotulos', id: 'r1' })).ok === false, 'por ahora es solo para tarjetas');
  // Con la cola apagada: lo desmarca y avisa que se arma al prenderla.
  cfg.tarjetasActive = false;
  const rvApagada = await service.volverAArmar({ cola: 'tarjetas', id: 't2', numero: '5002' });
  ok(rvApagada.ok && /apagada/.test(rvApagada.nota || ''), `cola apagada: "${rvApagada.nota}"`);
  cfg.tarjetasActive = true;
  await espera(20);
  pendientes = pendientes.filter((o) => o.id !== 't2');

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

  // ===================================================================
  console.log('\n10) Un pedido que no se puede armar se AVISA (aunque el panel esté cerrado)');
  const fallidos = (id, etapa) => events.filter((e) => e.ch === 'intake:order-failed' && e.payload.id === id && (!etapa || e.payload.etapa === etapa));
  const notifDesde = (n, re) => notificaciones.slice(n).filter((x) => re.test(x.title));
  pendientes = [{ ...base, id: 't20', numero_presupuesto: '5020', impreso: false, logo_path: 'l20.png' }];
  bajadaFalla = true;
  adelanto += 2 * 60 * 60 * 1000;
  let nN = notificaciones.length;
  await service.pollCycle();
  ok(fallidos('t20', 'primer').length === 1 && fallidos('t20', 'primer')[0].payload.code === 'BAJADA_LOGO', 'primer fallo → evento a la pantalla con su código (BAJADA_LOGO)');
  ok(notifDesde(nN, /sin armar/).length === 1 && /5020/.test(notifDesde(nN, /sin armar/)[0].body), 'y aviso de Windows');
  for (let i = 2; i <= 5; i++) { adelanto += 31 * 60 * 1000; await service.pollCycle(); }
  ok(fallidos('t20', 'primer').length === 1, 'los intentos 2 a 4 no repiten el aviso');
  ok(fallidos('t20', 'enError').length === 1 && /cada hora/.test(fallidos('t20', 'enError')[0].payload.mensaje), 'al 5to intento: "quedó EN ERROR… se reintenta solo cada hora"');
  ok(notifDesde(nN, /EN ERROR/).length === 1, 'con su aviso de Windows');
  ok(service.getErrored().errored.some((e) => e.id === 't20' && e.tipo === 'fallo'), 'figura en la lista (y en el contador del botón Pedidos)');
  const b0 = bajadas;
  adelanto += 10 * 60 * 1000;
  await service.pollCycle();
  ok(bajadas === b0, 'en error: no se reintenta antes de la hora');
  adelanto += 55 * 60 * 1000;
  await service.pollCycle();
  ok(bajadas === b0 + 1, 'pasada la hora, se reintenta solo (antes: nunca más hasta reiniciar)');
  ok(fallidos('t20', 'enError').length === 1, 'sigue fallando igual: no se repite el aviso');
  bajadaFalla = false;
  adelanto += 61 * 60 * 1000;
  await service.pollCycle();
  ok(listos().includes('t20'), 'cuando la web vuelve, el reintento de la hora lo arma');
  await service.tarjetaOrderBuilt({ id: 't20', ok: true, hojas: 4 });
  ok(!service.getErrored().errored.some((e) => e.id === 't20'), 'armado y marcado: sale de la lista');

  console.log('\n11) El catálogo que no se puede leer es un fallo de la VUELTA, no de cada pedido');
  pendientes = [
    { ...base, id: 't21', numero_presupuesto: '5021', impreso: false },
    { ...base, id: 't22', numero_presupuesto: '5022', impreso: false },
  ];
  catalogoFalla = true;
  nN = notificaciones.length;
  for (let i = 0; i < 6; i++) { adelanto += 2 * 60 * 1000; await service.pollCycle(); }
  ok(!service.getErrored().errored.some((e) => ['t21', 't22'].includes(e.id)) && fallidos('t21').length === 0,
    '6 vueltas sin catálogo: ningún pedido suma intentos ni queda "en error"');
  ok(service.getErrored().avisos.some((a) => /catálogo de papeles/.test(a)), 'desde la 3ra vuelta seguida: aviso en el panel');
  ok(notifDesde(nN, /sin leer/).length === 1, 'y UN aviso de Windows por racha');
  catalogoFalla = false;
  adelanto += 2 * 60 * 1000;
  await service.pollCycle();
  ok(!service.getErrored().avisos.some((a) => /catálogo/.test(a)), 'cuando vuelve, el aviso se va solo');
  ok(listos().includes('t21') && listos().includes('t22'), 'y los pedidos se arman');

  console.log('\n12) Fallos que avisa la pantalla: el main no los repite, salvo "en error"');
  for (let i = 1; i <= 5; i++) {
    await service.tarjetaOrderBuilt({ id: 't22', ok: false, error: '[MOTOR] se rompió' });
    if (i < 5) { adelanto += 31 * 60 * 1000; await service.pollCycle(); }
  }
  ok(fallidos('t22', 'primer').length === 0, 'el primer fallo de la pantalla no se repite desde el main (ya lo avisó ella)');
  ok(fallidos('t22', 'enError').length === 1, 'pero sí el "quedó EN ERROR"');
  await service.tarjetaOrderBuilt({ id: 't21', ok: true });
  pendientes = pendientes.filter((o) => o.id !== 't22');

  console.log('\n13) Un pedido armándose no se reenvía a los 5 minutos');
  pendientes = [{ ...base, id: 't23', numero_presupuesto: '5023', impreso: false }];
  adelanto += 2 * 60 * 60 * 1000;
  await service.pollCycle();
  const veces23 = () => listos().filter((x) => x === 't23').length;
  ok(veces23() === 1, 'se manda a armar');
  adelanto += 10 * 60 * 1000;
  await service.pollCycle();
  ok(veces23() === 1, 'a los 10 minutos sin confirmar: NO se reenvía (antes, a los 5, sí)');
  nN = notificaciones.length;
  adelanto += 25 * 60 * 1000;
  await service.pollCycle();
  await service.pollCycle();
  ok(veces23() === 1 && events.filter((e) => e.ch === 'intake:log' && /5023.*lleva más de 30 minutos/.test(e.payload.message)).length === 1,
    'a los 35 minutos tampoco: se avisa UNA vez que lleva más de 30 minutos');
  ok(notifDesde(nN, /hace mucho/).length === 1, 'con aviso de Windows');
  ok(service.pantallaRecargada() === 1, 'la pantalla se recarga: lo que estaba armando se suelta');
  await service.pollCycle();
  ok(veces23() === 2, 'y se vuelve a mandar');
  const svcSrc = fs.readFileSync(path.join(__dirname, '..', 'service.cjs'), 'utf8');
  ok(/'did-navigate'/.test(svcSrc) && /'render-process-gone'/.test(svcSrc), 'la recarga o caída de la pantalla se escucha en el arranque');
  ok(!/STALE_MS/.test(svcSrc), 'ya no queda el vencimiento de 5 minutos');
  await service.tarjetaOrderBuilt({ id: 't23', ok: true });
  // La pantalla ignora un pedido que YA está armando.
  const { createTarjetasIntakeHandler } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'tarjetas', 'intakeTarjetas.js')).href);
  let soltar;
  const compuerta = new Promise((r) => { soltar = r; });
  const confT = [];
  const hT = createTarjetasIntakeHandler({
    intake: { getConfig: () => compuerta, tarjetaOrderBuilt: async (p) => { confT.push(p); return { ok: true }; } },
    qrcut: {}, buildPdf: async () => null, countPdfPages: async () => 0,
    toast: () => {}, notify: () => {}, log: () => {},
  });
  const pr1 = hT({ id: 'dup', numero_presupuesto: '9', hojas: 1 });
  const r2 = await hT({ id: 'dup', numero_presupuesto: '9', hojas: 1 });
  soltar({ tarjetasOutputDir: '' });
  await pr1;
  ok(r2.ignorado === true && confT.length === 1, 'tarjetas: el segundo envío del mismo pedido se ignora (una sola confirmación)');
  const r3 = await (async () => { const p = hT({ id: 'dup', numero_presupuesto: '9', hojas: 1 }); return p; })();
  ok(!r3.ignorado, 'terminado el armado, el pedido se puede volver a armar');
  const { createRotuloIntakeHandler: crearRot } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'rotulos', 'intakeOrder.js')).href);
  let soltarR;
  const compuertaR = new Promise((r) => { soltarR = r; });
  const confR = [];
  const hR = crearRot({
    intake: { getConfig: () => compuertaR, rotuloOrderBuilt: async (p) => { confR.push(p); return { ok: true }; } },
    qrcut: {}, buildTemplate: () => null, buildPdf: async () => null, repeatPdfPage: async (b) => b,
    toast: () => {}, notify: () => {}, log: () => {},
  });
  const pR = hR({ id: 'dupR', numero_presupuesto: '8' });
  const rR2 = await hR({ id: 'dupR', numero_presupuesto: '8' });
  soltarR({ rotulosOutputDir: '' });
  await pR;
  ok(rR2.ignorado === true && confR.length === 1, 'rótulos: igual');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'App.jsx'), 'utf8');
  ok(/onOrderReady\(unaVezPorPedido\(armandoFotosRef\.current/.test(appSrc) && /onDobbleOrderReady\(unaVezPorPedido\(armandoDobbleRef\.current/.test(appSrc),
    'fotos y busca2: la pantalla ignora un pedido que ya está armando');

  console.log('\n14) Corte base con candado por plancha');
  const { crearEnsureBaseCut } = require('../../qrcut/baseCut.cjs');
  const CORTES = path.join(TMP, 'cortes');
  fs.mkdirSync(CORTES, { recursive: true });
  let llamadasPy = 0; let enParalelo = 0; let maxParalelo = 0; let romper = false;
  const ensure = crearEnsureBaseCut({
    getConfig: () => ({ cortesDir: CORTES }),
    runPython: async (_s, { stdin }) => {
      llamadasPy += 1; enParalelo += 1; maxParalelo = Math.max(maxParalelo, enParalelo);
      await espera(60);
      enParalelo -= 1;
      if (romper) { romper = false; throw new Error('python se cayó'); }
      const { outPath } = JSON.parse(stdin);
      fs.writeFileSync(outPath, 'PLT');
      return { stdout: JSON.stringify({ ok: true, path: outPath }) };
    },
  });
  const pedidoCorte = (id, m = 10) => ({ planchaId: id, cortes: [[0, 0, 1, 1]], pageWidthMm: 322, pageHeightMm: 472, markMarginMm: m, bladeOffsetMm: 0.25, markType: 5 });
  const [c1, c2, c3] = await Promise.all([ensure(pedidoCorte('tarjetas-web')), ensure(pedidoCorte('tarjetas-web')), ensure(pedidoCorte('tarjetas-web'))]);
  ok(llamadasPy === 1 && maxParalelo === 1, `tres pedidos a la vez, misma plancha: el .plt se genera UNA vez (${llamadasPy})`);
  ok(c1.ok && c1.existed === false && c2.ok && c2.existed === true && c3.existed === true, 'los otros esperan y lo encuentran hecho');
  llamadasPy = 0; maxParalelo = 0;
  await Promise.all([ensure(pedidoCorte('plancha-a')), ensure(pedidoCorte('plancha-b'))]);
  ok(llamadasPy === 2 && maxParalelo === 2, 'planchas distintas no se esperan entre sí');
  llamadasPy = 0;
  romper = true;
  const [ec1, ec2] = await Promise.all([ensure(pedidoCorte("plancha-c")), ensure(pedidoCorte("plancha-c"))]);
  ok(ec1.ok === false && /python/.test(ec1.error) && ec2.ok === true && llamadasPy === 2, 'si el primero falla, el segundo igual lo intenta (no queda trabado)');
  llamadasPy = 0;
  const cambio = await ensure(pedidoCorte('tarjetas-web', 25));
  ok(cambio.ok && cambio.existed === false && llamadasPy === 1, 'si cambian los parámetros (margen), se regenera');

  const mainSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'main.cjs'), 'utf8');
  ok(/ipcMain\.handle\('qrcut:ensure-base-cut', \(_evt, payload\) => ensureBaseCut\(payload\)\)/.test(mainSrc), 'la app usa el corte base con candado');

  console.log('\n15) "Ya lo resolví a mano": rótulos en vuelo y fotos armadas sin marcar');
  pendientesRot = [{ id: 'r30', numero_presupuesto: '7030', cantidad: 1, plancha_id: 'plancha1', modelo_id: 'm1', nombre: 'Ana' }];
  adelanto += 2 * 60 * 60 * 1000;
  await service.pollCycle();
  ok(events.some((e) => e.ch === 'intake:rotulo-order-ready' && e.payload.id === 'r30'), 'r30 mandado a armar');
  const rRot = await service.resolverAMano({ cola: 'rotulos', id: 'r30' });
  ok(rRot.ok === false && /armando/.test(rRot.error) && !marcados.includes('rotulos:r30'), 'rótulos armándose: no se deja marcar a mano (antes no miraba)');
  await service.rotuloOrderBuilt({ id: 'r30', ok: true });
  pendientesRot = [];
  pendientesFotos = [{ id: 'f30', numero_presupuesto: '8030', items: [{ tamano: '10x15', fotos: [{ path: 'pedidos/f30/a.jpg', copias: 1 }] }] }];
  await service.pollCycle();
  ok(events.some((e) => e.ch === 'intake:order-ready' && e.payload.id === 'f30'), 'f30 bajado y mandado a armar');
  marcaFotos = 'falla';
  const rbF = await service.orderBuilt({ id: 'f30', ok: true, built: 1, delivered: 1 });
  ok(rbF.ok === false && rbF.code === 'MARCAR_FALLO', 'armado pero sin marcar');
  marcaFotos = 'ok';
  const rF = await service.resolverAMano({ cola: 'fotos', id: 'f30' });
  const reten = JSON.parse(fs.readFileSync(path.join(TMP, 'intake-retention.json'), 'utf8'));
  const ent = (Array.isArray(reten) ? reten : reten.list || []).find((e) => String(e.id) === 'f30');
  ok(rF.ok && ent && ent.paths && ent.paths.includes('pedidos/f30/a.jpg'),
    'a mano un "armado sin marcar" de fotos: sus originales van a la retención (antes quedaban para siempre en el bucket)');
  pendientesFotos = [];

  console.log('\n16) Panel: "Buscar ahora" y "Probar conexión" no guardan');
  const { firmaCfg, tarjetasPrendidaEn, CONFIG_VACIA } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'intake', 'panelConfig.js')).href);
  const guardadaCfg = { ...CONFIG_VACIA, pollSeconds: 60, tarjetasActive: false, dobbleMazoPdfMap: { a: 'A.pdf', b: 'B.pdf' } };
  const f0 = firmaCfg(guardadaCfg);
  ok(firmaCfg({ ...guardadaCfg, pollSeconds: '60' }) === f0, 'el número escrito como texto no cuenta como cambio');
  ok(firmaCfg(guardadaCfg, [{ mazoId: 'b', pdfPath: 'B.pdf' }, { mazoId: 'a', pdfPath: 'A.pdf' }, { mazoId: '', pdfPath: '' }]) === f0, 'el orden de las filas mazo → PDF tampoco');
  ok(firmaCfg({ ...guardadaCfg, tarjetasActive: true }) !== f0, 'tildar una cola sí es un cambio sin guardar');
  ok(!tarjetasPrendidaEn(f0) && tarjetasPrendidaEn(firmaCfg({ ...guardadaCfg, tarjetasActive: true })), 'se sabe si la guardada tiene tarjetas prendida');
  const panel = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'components', 'IntakePanelModal.jsx'), 'utf8');
  const cuerpoFn = (nombre) => { const i = panel.indexOf(`const ${nombre} = async`); return panel.slice(i, panel.indexOf('\n  };', i)); };
  ok(!/setConfig/.test(cuerpoFn('pollNow')) && !/setConfig/.test(cuerpoFn('testConnection')), '"Buscar ahora" y "Probar conexión" ya no llaman a setConfig');
  ok(/AVISO_SIN_GUARDAR/.test(cuerpoFn('pollNow')) && /AVISO_SIN_GUARDAR/.test(cuerpoFn('testConnection')), 'si hay cambios sin guardar, lo avisan');
  const toggle = panel.slice(panel.indexOf('const toggleTarjetas'), panel.indexOf('};', panel.indexOf('const toggleTarjetas')));
  ok(!/tarjetasYaImpresas/.test(toggle) && /revisarTarjetasYaImpresas\(\)/.test(cuerpoFn('save')), 'la revisión de los ya impresos corre al Guardar, no al tildar');
  ok(/marcarTarjetasYaImpresas\(r\.pedidos\)/.test(panel), 'se marcan los mismos pedidos que se mostraron');
  ok(!/procesado_printlayout = false/.test(panel.slice(panel.indexOf('PASOS_CAMBIO_TARJETAS'), panel.indexOf('export default'))), 'los pasos ya no mandan a tocar la base para rehacer un pedido');
  const docCambio = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'docs', 'cambio-tarjetas.md'), 'utf8');
  ok(/Volver a armar/.test(docCambio) && /aunque figure `impreso = true`/.test(docCambio), 'el documento explica "Volver a armar"');
  for (const c of ['FAZ', 'CANTIDAD', 'DISENO_FALTA', 'LOGO', 'DISENO', 'MEDIDA_TARJETA', 'QR', 'PDF_PAGINAS', 'GUARDAR', 'SIN_CARPETA', 'MOTOR', 'ARMADO', 'PDF_INVALIDO', 'PDF_INCOMPLETO', 'MARCAR_FALLO', 'FASE2_ACTIVA']) {
    if (!new RegExp(`\`${c}\``).test(docCambio)) ok(false, `falta el código ${c} en la tabla del documento`);
  }
  ok(true, 'la tabla de códigos del documento está completa');

  // ===================================================================
  console.log('\n17) Texto debajo de la foto: llega a la pantalla, y si no se puede dibujar se ve el motivo');
  let letrasWeb = [{ id: 'cookie', familia: 'Cookie', archivo_url: 'https://web/cookie.ttf', ext: 'ttf' }];
  const ttf = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'lib', '__tests__', 'fixtures', 'letras', 'cookie.ttf'));
  supaStub.listFuentesFotos = async () => letrasWeb;
  supaStub.fetchConTiempo = async () => new Response(ttf, { status: 200 });
  pendientesFotos = [{ id: 'f50', numero_presupuesto: '8050', items: [{ tamano: { tipo: 'preset', id: 'polaroid-8x5' }, fotos: [{ path: 'pedidos/f50/a.jpg', copias: 2, texto: { contenido: 'Ñandú', fuente: 'cookie' } }, { path: 'pedidos/f50/b.jpg', copias: 1 }] }] }];
  await service.pollCycle();
  await espera(100);
  const listo = events.filter((e) => e.ch === 'intake:order-ready' && e.payload.id === 'f50').pop();
  ok(listo?.payload.items[0].fotos[0].texto?.contenido === 'Ñandú' && listo.payload.items[0].fotos[1].texto === null, 'el texto de cada foto viaja con el pedido');
  letrasWeb = [];
  const letra = await service.fuenteFoto('cookie');
  ok(letra.ok && letra.bytes.length === ttf.length, 'la vuelta guardó la letra: sigue disponible después de apagarla en la web');
  const avisosAntes = notificaciones.length;
  await service.orderBuilt({ id: 'f50', ok: false, error: '[FUENTE_FALTA] polaroid-8x5: plancha sin armar: la letra "x" no está' });
  const av = events.filter((e) => e.ch === 'intake:order-failed' && e.payload.id === 'f50').pop();
  ok(av?.payload.code === 'FUENTE_FALTA' && notificaciones.length === avisosAntes + 1 && /FUENTE_FALTA/.test(notificaciones[notificaciones.length - 1].body), 'sin armar: código de motivo y aviso de Windows; no se marca procesado');
  ok(!marcados.includes('fotos:f50'), 'el pedido sigue pendiente en la web');
  pendientesFotos = [];

  service.stop?.();
  console.log(`\nRESGUARDOS: ${pass} OK, ${fail} fallas`);
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
