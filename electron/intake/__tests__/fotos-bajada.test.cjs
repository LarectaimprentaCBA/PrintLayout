// Bajada de las fotos de un pedido de la web (cola de fotos). Servicio real del
// main con Supabase / electron / config MOCKEADOS (cero red). Cubre:
//   A) dos fotos del MISMO pedido con el mismo nombre en carpetas distintas del
//      bucket no se pisan (antes: path.basename → salía una dos veces y se
//      perdía la otra); conservan extensión y orden, y el nombre es estable;
//   B) un reintento reusa lo ya bajado y completo (no vuelve a bajar todo); lo
//      roto o cambiado se vuelve a bajar; si el pedido trae tamaño/hash, cuenta;
//   C) una bajada cortada a mitad: lo que sí bajó se reusa;
//   D) pedido terminado bien → su carpeta temporal se borra; sin marcar → queda;
//   E) "tomar" el pedido (dos PCs, opcional y apagado por defecto): solo se usa
//      si se prende Y la columna existe; si otra PC lo tiene, no se arma; si
//      falla, se libera; si quedó sin marcar, NO se libera.
//
// Correr:  node electron/intake/__tests__/fotos-bajada.test.cjs

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const Module = require('module');

const TMP = path.join(os.tmpdir(), `pl-fotos-bajada-${process.pid}`);
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

global.setInterval = () => ({ unref() {} });
global.clearInterval = () => {};
const realSetTimeout = global.setTimeout;
global.setTimeout = (fn, ms, ...a) => (ms === 4000 ? 0 : realSetTimeout(fn, ms, ...a));

const realNow = Date.now;
let adelanto = 0;
Date.now = () => realNow() + adelanto;

const cfg = {
  supabaseUrl: 'http://sb.local', serviceKey: 'k', activo: true, laRecta: true,
  outputDir: TMP, pollSeconds: 60, modoEntrega: 'carpeta', retentionDays: 7,
};
const pend = { fotos: [] };
const bajadas = [];
const contenido = (p) => Buffer.from(`foto de ${p} `.repeat(20));
let fallaBajada = null; // objectPath que falla al bajar
let fallaMarca = 0;
const marcados = [];
// "Tomar" el pedido (E): estado de la base simulada.
const tomas = { columna: false, chequeos: 0, tomar: [], liberar: [], dueno: new Map(), errorTomar: false };
const configStub = {
  load: () => ({ ...cfg }),
  save: (p) => Object.assign(cfg, p || {}),
  isLaRecta: () => true,
  MIN_POLL: 15, DEFAULTS: {},
};
const supaStub = {
  listPendingOrders: async () => pend.fotos.map((o) => JSON.parse(JSON.stringify(o))),
  listPendingDobble: async () => [],
  listPendingRotulos: async () => [],
  downloadObject: async (_c, p) => {
    if (fallaBajada === p) throw new Error(`Storage GET (${p}) cortado`);
    bajadas.push(p);
    return contenido(p);
  },
  markProcessed: async (_c, id) => {
    if (fallaMarca > 0) { fallaMarca -= 1; throw new Error('la web no contestó'); }
    marcados.push(String(id));
    return true;
  },
  removeObjects: async () => true,
  removeDobbleObjects: async () => true,
  hayColumnaTomado: async (_c, tabla) => { tomas.chequeos += 1; return tabla === 'pedido_fotos' && tomas.columna; },
  tomarPedido: async (_c, tabla, id, maquina) => {
    tomas.tomar.push({ tabla, id: String(id), maquina });
    if (tomas.errorTomar) throw new Error('la web no contestó');
    const d = tomas.dueno.get(String(id));
    if (d && d !== maquina) return false;
    tomas.dueno.set(String(id), maquina);
    return true;
  },
  liberarPedido: async (_c, tabla, id, maquina) => {
    tomas.liberar.push({ tabla, id: String(id), maquina });
    if (tomas.dueno.get(String(id)) === maquina) tomas.dueno.delete(String(id));
    return true;
  },
};
let fetchFalso = null; // F
const electronStub = {
  app: { getPath: () => TMP },
  net: { fetch: async (...a) => { if (fetchFalso) return fetchFalso(...a); throw new Error('sin red en el test'); } },
};
let usarSupaReal = false; // F: el cliente real de Supabase con un fetch falso
const origLoad = Module._load;
Module._load = function (request) {
  if (request === 'electron') return electronStub;
  if (request.endsWith('config-store.cjs')) return configStub;
  if (request.endsWith('supabase.cjs') && !usarSupaReal) return supaStub;
  return origLoad.apply(this, arguments);
};

const service = require('../service.cjs');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };

const events = [];
const fakeWin = { isDestroyed: () => false, webContents: { send: (ch, payload) => events.push({ ch, payload }) } };
const listos = (id) => events.filter((e) => e.ch === 'intake:order-ready' && String(e.payload.id) === String(id)).map((e) => e.payload);
const ultimo = (id) => listos(id).at(-1);
const fotosDe = (payload) => payload.items.flatMap((it) => it.fotos);
const bajadasDe = (id) => bajadas.filter((p) => p.startsWith(`pedidos/${id}/`)).length;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

async function main() {
  service.start(fakeWin);

  // ---------------------------------------------------------------- A
  console.log('\nA) Fotos con el mismo nombre en carpetas distintas no se pisan');
  pend.fotos = [{
    id: 'p1', numero_presupuesto: '9001',
    items: [
      { tamano: '10x15', fotos: [
        { path: 'pedidos/p1/a/IMG_0001.jpg', copias: 1 },
        { path: 'pedidos/p1/b/IMG_0001.jpg', copias: 1 },
        { path: 'pedidos/p1/a/IMG_0001.jpg', copias: 2 }, // la misma foto otra vez
      ] },
      { tamano: '13x18', fotos: [{ path: 'pedidos/p1/c.PNG', nombre: 'mi foto.PNG' }] },
    ],
  }];
  await service.pollCycle();
  const p1 = ultimo('p1');
  ok(!!p1, 'el pedido se manda a armar');
  const f = p1 ? fotosDe(p1) : [];
  ok(f.length === 4, `4 fotos en el pedido (${f.length})`);
  ok(f[0] && f[1] && f[0].localPath !== f[1].localPath, 'a/IMG_0001.jpg y b/IMG_0001.jpg tienen archivos locales distintos');
  ok(f[0] && fs.existsSync(f[0].localPath) && fs.readFileSync(f[0].localPath).equals(contenido('pedidos/p1/a/IMG_0001.jpg')), 'el archivo de a/ tiene la foto de a/');
  ok(f[1] && fs.existsSync(f[1].localPath) && fs.readFileSync(f[1].localPath).equals(contenido('pedidos/p1/b/IMG_0001.jpg')), 'el archivo de b/ tiene la foto de b/ (antes la pisaba)');
  ok(f[2] && f[2].localPath === f[0].localPath && f[2].copias === 2, 'la misma foto repetida usa el mismo archivo (bajada una vez)');
  ok(f.every((x) => path.extname(x.localPath).toLowerCase() === path.extname(x.path).toLowerCase()), 'cada archivo conserva su extensión');
  const orden = [f[0], f[1], f[3]].map((x) => path.basename(x.localPath));
  ok(JSON.stringify([...orden].sort()) === JSON.stringify(orden), `los nombres ordenan como el pedido (${orden.join(', ')})`);
  ok(f[0].nombre === 'IMG_0001.jpg' && f[3].nombre === 'mi foto.PNG', 'el nombre que ve el operador no cambia');
  ok(bajadasDe('p1') === 3, `3 bajadas (una por foto distinta) (${bajadasDe('p1')})`);

  // ---------------------------------------------------------------- B
  console.log('\nB) Un reintento reusa lo ya bajado');
  await service.orderBuilt({ id: 'p1', ok: false, error: 'falló el armado' });
  await service.pollNow();
  const p1b = ultimo('p1');
  ok(listos('p1').length === 2, 'se vuelve a mandar a armar');
  ok(bajadasDe('p1') === 3, `NO se volvió a bajar nada (${bajadasDe('p1')} bajadas)`);
  ok(JSON.stringify(fotosDe(p1b).map((x) => x.localPath)) === JSON.stringify(f.map((x) => x.localPath)), 'mismos nombres locales que la primera vez (estables)');
  // Un archivo quedó roto (más corto) y otro cambió sin cambiar de tamaño.
  fs.writeFileSync(f[1].localPath, Buffer.from('corto'));
  const buf3 = fs.readFileSync(f[3].localPath); buf3[0] ^= 0xff; fs.writeFileSync(f[3].localPath, buf3);
  await service.orderBuilt({ id: 'p1', ok: false, error: 'otra vez' });
  await service.pollNow();
  ok(bajadasDe('p1') === 5, `solo se vuelven a bajar el roto y el cambiado (${bajadasDe('p1')} bajadas)`);
  ok(fs.readFileSync(f[1].localPath).equals(contenido('pedidos/p1/b/IMG_0001.jpg')), '…y quedan bien');
  // El manifiesto también se puede perder: entonces se baja de nuevo (no se adivina).
  fs.rmSync(path.join(path.dirname(f[0].localPath), '.descargas.json'));
  await service.orderBuilt({ id: 'p1', ok: false, error: 'otra más' });
  await service.pollNow();
  ok(bajadasDe('p1') === 8, `sin el registro de bajadas, se baja todo de nuevo (${bajadasDe('p1')})`);
  await service.orderBuilt({ id: 'p1', ok: true });
  ok(marcados.includes('p1'), 'p1 armado y marcado');

  // Tamaño / hash que trae el pedido.
  const pmeta = (meta) => ({ id: 'p3', numero_presupuesto: '9003', items: [{ tamano: '10x15', fotos: [{ path: 'pedidos/p3/x.jpg', ...meta }] }] });
  const real = contenido('pedidos/p3/x.jpg');
  pend.fotos = [pmeta({ size: real.length, sha256: sha(real) })];
  await service.pollNow();
  await service.orderBuilt({ id: 'p3', ok: false, error: 'x' });
  await service.pollNow();
  ok(bajadasDe('p3') === 1, 'el pedido trae tamaño y hash que coinciden → se reusa');
  pend.fotos = [pmeta({ size: real.length + 1 })];
  await service.orderBuilt({ id: 'p3', ok: false, error: 'x' });
  await service.pollNow();
  ok(bajadasDe('p3') === 2, 'el pedido dice otro tamaño → se vuelve a bajar');
  pend.fotos = [pmeta({ sha256: 'a'.repeat(64) })];
  await service.orderBuilt({ id: 'p3', ok: false, error: 'x' });
  await service.pollNow();
  ok(bajadasDe('p3') === 3, 'el pedido dice otro hash → se vuelve a bajar');
  ok(listos('p3').length === 4, '…y el pedido se arma igual (los datos del pedido nunca lo hacen fallar)');
  await service.orderBuilt({ id: 'p3', ok: true });

  // ---------------------------------------------------------------- C
  console.log('\nC) Bajada cortada a mitad');
  pend.fotos = [{ id: 'p2', numero_presupuesto: '9002', items: [{ tamano: '10x15', fotos: [
    { path: 'pedidos/p2/1.jpg' }, { path: 'pedidos/p2/2.jpg' }, { path: 'pedidos/p2/3.jpg' },
  ] }] }];
  fallaBajada = 'pedidos/p2/2.jpg';
  await service.pollNow();
  ok(listos('p2').length === 0, 'falla la 2da foto → no se manda a armar');
  ok(bajadasDe('p2') === 1, 'bajó solo la 1ra');
  fallaBajada = null;
  await service.pollNow();
  ok(listos('p2').length === 1, 'reintento → se manda a armar');
  ok(bajadasDe('p2') === 3, `la 1ra se reusa: bajan solo la 2da y la 3ra (${bajadasDe('p2')} en total)`);
  const dirP2 = path.dirname(fotosDe(ultimo('p2'))[0].localPath);
  ok(!fs.readdirSync(dirP2).some((n) => n.endsWith('.part') || n.endsWith('.tmp')), 'no quedan archivos a medio escribir');

  // ---------------------------------------------------------------- D
  console.log('\nD) Pedido terminado bien → se borra su carpeta temporal');
  await service.orderBuilt({ id: 'p2', ok: true, built: 1, delivered: 1 });
  ok(marcados.includes('p2'), 'p2 marcado procesado');
  ok(!fs.existsSync(dirP2), 'su carpeta temporal se borró');
  pend.fotos = [pend.fotos[0], {
    id: 'p4', numero_presupuesto: '9004', items: [{ tamano: '10x15', fotos: [{ path: 'pedidos/p4/1.jpg' }] }],
  }];
  pend.fotos = pend.fotos.filter((o) => o.id !== 'p2');
  await service.pollNow();
  const dirP4 = path.dirname(fotosDe(ultimo('p4'))[0].localPath);
  fallaMarca = 1;
  const r4 = await service.orderBuilt({ id: 'p4', ok: true, built: 1, delivered: 1 });
  ok(r4.ok === false && fs.existsSync(dirP4), 'armado pero sin marcar → la carpeta queda (se reintenta solo marcar)');
  await service.pollNow();
  ok(marcados.includes('p4') && !fs.existsSync(dirP4), 'cuando por fin se marca, se borra');
  ok(bajadasDe('p4') === 1, '…sin haber vuelto a bajar nada');
  pend.fotos = [];
  await service.pollCycle();

  // ---------------------------------------------------------------- E
  console.log('\nE) "Tomar" el pedido para que dos PCs no lo armen las dos (opcional)');
  const pE = (id) => ({ id, numero_presupuesto: `E${id}`, items: [{ tamano: '10x15', fotos: [{ path: `pedidos/${id}/1.jpg` }] }] });
  pend.fotos = [pE('e1')];
  await service.pollNow();
  ok(tomas.chequeos === 0 && tomas.tomar.length === 0, 'opción apagada (por defecto) → ni pregunta por la columna ni toma nada');
  ok(listos('e1').length === 1, '…y el pedido se arma como siempre');
  await service.orderBuilt({ id: 'e1', ok: true });
  pend.fotos = []; await service.pollCycle();

  service.setConfig({ tomarPedidos: true });
  pend.fotos = [pE('e2')];
  await service.pollNow();
  ok(tomas.chequeos >= 1 && tomas.tomar.length === 0, 'prendida pero la columna NO existe → no intenta tomar');
  ok(listos('e2').length === 1, '…y el pedido se arma como siempre');
  await service.orderBuilt({ id: 'e2', ok: true });
  pend.fotos = []; await service.pollCycle();

  tomas.columna = true;
  service.setConfig({ tomarPedidos: true }); // vuelve a preguntar por la columna
  tomas.dueno.set('e3', 'OTRA-PC');
  pend.fotos = [pE('e3'), pE('e4')];
  await service.pollNow();
  ok(tomas.tomar.some((t) => t.id === 'e3' && t.tabla === 'pedido_fotos'), 'columna existe → intenta tomar e3');
  ok(listos('e3').length === 0 && bajadasDe('e3') === 0, 'e3 lo tiene otra PC → no se baja ni se arma');
  ok(listos('e4').length === 1 && tomas.dueno.get('e4') === os.hostname(), 'e4 se toma (con el nombre de esta PC) y se arma');
  await service.orderBuilt({ id: 'e4', ok: false, error: 'falló el armado' });
  ok(tomas.liberar.some((t) => t.id === 'e4') && !tomas.dueno.has('e4'), 'el armado de e4 falla → se libera (otra PC puede tomarlo)');
  await service.pollNow();
  ok(listos('e4').length === 2, 'e4 se reintenta (se vuelve a tomar)');
  fallaMarca = 1;
  const nLib = tomas.liberar.length;
  await service.orderBuilt({ id: 'e4', ok: true });
  ok(tomas.liberar.length === nLib && tomas.dueno.get('e4') === os.hostname(), 'armado pero sin marcar → NO se libera (si no, otra PC lo rearmaría)');
  await service.pollNow();
  ok(marcados.includes('e4'), 'la vuelta siguiente lo marca');
  tomas.dueno.delete('e3');
  await service.pollNow();
  ok(listos('e3').length === 1, 'la otra PC soltó e3 → esta lo toma y lo arma');
  await service.orderBuilt({ id: 'e3', ok: true });
  tomas.errorTomar = true;
  pend.fotos = [pE('e5')];
  await service.pollNow();
  ok(listos('e5').length === 0, 'no se puede tomar (la web no contesta) → se saltea esta vuelta (no se arma a ciegas)');
  tomas.errorTomar = false;
  await service.pollNow();
  ok(listos('e5').length === 1, '…y en la vuelta siguiente sí');
  const tomasE5 = () => tomas.tomar.filter((t) => t.id === 'e5').length;
  const antesE5 = tomasE5();
  await service.pollCycle();
  ok(tomasE5() === antesE5, 'armándose hace poco → no se renueva la toma');
  adelanto += 11 * 60 * 1000;
  await service.pollCycle();
  await new Promise((r) => setImmediate(r));
  ok(tomasE5() === antesE5 + 1, 'armándose hace más de 10 min → se renueva la toma (no vence a los 30)');
  await service.orderBuilt({ id: 'e5', ok: true });
  pend.fotos = []; await service.pollCycle();

  // ---------------------------------------------------------------- F
  console.log('\nF) Los pedidos a la web para tomar/soltar (cliente real, fetch falso: cero red)');
  usarSupaReal = true;
  const supa = require(path.join(__dirname, '..', 'supabase.cjs'));
  const pedidos = [];
  let respuesta = () => ({ status: 200, body: '[]' });
  fetchFalso = async (url, opts) => {
    pedidos.push({ url: String(url), opts });
    const r = respuesta(url, opts);
    return {
      ok: r.status >= 200 && r.status < 300, status: r.status,
      headers: { get: () => null },
      text: async () => r.body, json: async () => JSON.parse(r.body),
    };
  };
  const q = (u) => new URL(u).searchParams;
  ok(await supa.hayColumnaTomado(cfg, 'pedido_fotos') === true, 'columna: la web contesta 200 → existe');
  const p0 = pedidos.at(-1);
  ok(p0.opts.method === 'GET' && q(p0.url).get('limit') === '0' && /tomado_por/.test(q(p0.url).get('select')), 'columna: es un GET con limit=0 (solo lee, no trae filas)');
  respuesta = () => ({ status: 400, body: '{"code":"42703","message":"column pedido_fotos.tomado_por does not exist"}' });
  ok(await supa.hayColumnaTomado(cfg, 'pedido_fotos') === false, 'columna: 400 "column does not exist" → no existe');
  respuesta = () => ({ status: 500, body: 'caído' });
  let tiro = false;
  try { await supa.hayColumnaTomado(cfg, 'pedido_fotos'); } catch { tiro = true; }
  ok(tiro, 'columna: otro error (500) → excepción (no se toma por sabido)');
  tiro = false;
  try { await supa.hayColumnaTomado(cfg, 'usuarios'); } catch { tiro = true; }
  ok(tiro, 'una tabla que no es de pedidos se rechaza');

  respuesta = () => ({ status: 200, body: '[{"id":"x1"}]' });
  ok(await supa.tomarPedido(cfg, 'pedido_rotulo', 'x1', 'PC "TALLER", 2', 30) === true, 'tomar: la web devuelve la fila → tomado');
  const pt = pedidos.at(-1);
  const qt = q(pt.url);
  ok(pt.opts.method === 'PATCH' && new URL(pt.url).pathname === '/rest/v1/pedido_rotulo', 'tomar: PATCH a la tabla del pedido');
  ok(qt.get('id') === 'eq.x1' && qt.get('procesado_printlayout') === 'is.false', 'tomar: solo ese pedido y solo si sigue sin procesar');
  ok(/^\(tomado_por\.is\.null,tomado_por\.eq\."PC \\"TALLER\\", 2",tomado_at\.lt\."\d{4}-\d\d-\d\dT[^"]+Z"\)$/.test(qt.get('or')), `tomar: libre, mío o vencido (${qt.get('or')})`);
  const venc = Date.parse(/tomado_at\.lt\."([^"]+)"/.exec(qt.get('or'))[1]);
  ok(Math.abs(Date.now() - venc - 30 * 60 * 1000) < 5000, 'tomar: vence a los 30 minutos');
  ok(/return=representation/.test(pt.opts.headers.Prefer), 'tomar: pide la fila de vuelta (return=representation)');
  const cuerpo = JSON.parse(pt.opts.body);
  ok(cuerpo.tomado_por === 'PC "TALLER", 2' && !Number.isNaN(Date.parse(cuerpo.tomado_at)) && Object.keys(cuerpo).length === 2, 'tomar: solo escribe tomado_por y tomado_at');
  respuesta = () => ({ status: 200, body: '[]' });
  ok(await supa.tomarPedido(cfg, 'pedido_rotulo', 'x1', 'PC1', 30) === false, 'tomar: la web no devuelve filas → lo tiene otra PC');
  ok(await supa.liberarPedido(cfg, 'pedidos', 'x2', 'PC1') === true, 'soltar: ok');
  const pl = pedidos.at(-1);
  ok(pl.opts.method === 'PATCH' && q(pl.url).get('id') === 'eq.x2' && q(pl.url).get('tomado_por') === 'eq.PC1', 'soltar: solo si lo tiene esta PC');
  ok(JSON.stringify(JSON.parse(pl.opts.body)) === '{"tomado_por":null,"tomado_at":null}', 'soltar: vacía las dos columnas');
  ok(pedidos.every((p) => !String(p.url).startsWith('http') || String(p.url).startsWith('http://sb.local/')), 'todo va al Supabase falso de la prueba');

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* da igual */ }
  console.log(`\nBAJADA DE FOTOS: ${pass} OK, ${fail} fallas`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
