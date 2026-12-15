// Pedidos de rótulos con más de una plancha (columna `cantidad` de
// pedido_rotulo). Cubre:
//   1) la regla de la cantidad, que vive SOLO en el main (save-pdf.cjs):
//      null/undefined = 1, entero 1..10 = ese, cualquier otra cosa = inválida;
//   2) el servicio: válida → la manda en intake:rotulo-order-ready; inválida →
//      no arma, no marca procesado, avisa UNA vez por pedido y valor, y el
//      pedido sigue pendiente (Supabase / electron / config MOCKEADOS);
//   3) el nombre del archivo lleva " x<N>" cuando hay más de una;
//   4) el PDF sale con N páginas iguales; uno de 2 páginas da error.
//
// Correr:  npm run test:rotulos-cantidad

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const Module = require('module');
const { pathToFileURL } = require('node:url');

const TMP = path.join(os.tmpdir(), `pl-rotulos-cantidad-${process.pid}`);
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

const cfg = {
  supabaseUrl: 'http://sb.local', serviceKey: 'k', activo: true, laRecta: true,
  rotulosActive: true, outputDir: TMP, rotulosOutputDir: TMP, pollSeconds: 60, modoEntrega: 'carpeta',
};
let pending = [];
const marcados = [];
const configStub = {
  load: () => ({ ...cfg }),
  save: (p) => Object.assign(cfg, p || {}),
  isLaRecta: () => true,
  MIN_POLL: 15, DEFAULTS: {},
};
const supaStub = {
  listPendingOrders: async () => [],
  listPendingDobble: async () => [],
  listPendingRotulos: async () => pending.map((o) => ({ ...o })),
  markProcessedRotulos: async (_cfg, id) => { marcados.push(String(id)); return true; },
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
const { validarCantidadRotulo, rotuloPdfFileName } = require('../save-pdf.cjs');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };

const events = [];
const fakeWin = { isDestroyed: () => false, webContents: { send: (ch, payload) => events.push({ ch, payload }) } };

const VALIDOS = [[undefined, 1], [null, 1], [1, 1], [3, 3], [10, 10]];
const INVALIDOS = [0, 11, 2.5, 'abc', '3,5', '3', -2, NaN, true, {}, 15, ''];

async function main() {
  const app = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'rotulos', 'repeatPages.js')).href);
  const { PDFDocument, StandardFonts } = await import('pdf-lib');

  console.log('\n1) La cantidad (una sola regla, en el main)');
  for (const [v, esp] of VALIDOS) {
    const r = validarCantidadRotulo(v);
    ok(r.ok === true && r.cantidad === esp, `${JSON.stringify(v) ?? 'undefined'} → ${esp}`);
  }
  for (const v of INVALIDOS) {
    const r = validarCantidadRotulo(v);
    ok(r.ok === false && typeof r.error === 'string' && r.error.includes(r.valor), `${typeof v === 'string' ? `"${v}"` : String(v)} → inválida (${r.error})`);
  }
  ok(!('rotuloCantidad' in app), 'la app ya no tiene su propia regla de cantidad');

  console.log('\n2) El servicio');
  service.start(fakeWin);
  const base = {
    numero_presupuesto: '700', plancha_id: 'p1', modelo_id: 'm1', nombre: 'Juan Pérez',
    tipografia_id: 'f1', color: '#112233', overrides: null, procesado_printlayout: false,
  };
  const invalidos = [['r-0', '710', 0], ['r-11', '711', 11], ['r-25', '712', 2.5], ['r-abc', '713', 'abc'], ['r-35', '714', '3,5']];
  pending = [
    { ...base, id: 'r-3', numero_presupuesto: '701', cantidad: 3 },
    { ...base, id: 'r-sin', numero_presupuesto: '702' },
    { ...base, id: 'r-null', numero_presupuesto: '703', cantidad: null },
    ...invalidos.map(([id, pr, c]) => ({ ...base, id, numero_presupuesto: pr, cantidad: c })),
  ];
  const res = await service.pollNow();
  ok(res && res.ok, 'buscar pedidos anduvo');
  ok(res.found === 3, `se mandan a armar 3 de los 8 (found=${res.found})`);
  const readyEv = (id) => events.filter((e) => e.ch === 'intake:rotulo-order-ready' && e.payload.id === id);
  const ready = (id) => (readyEv(id)[0] || {}).payload;
  ok(ready('r-3') && ready('r-3').cantidad === 3, 'pedido con cantidad 3 → cantidad 3');
  ok(ready('r-sin') && ready('r-sin').cantidad === 1, 'pedido sin cantidad (como los de hoy) → 1');
  ok(ready('r-null') && ready('r-null').cantidad === 1, 'pedido con cantidad null → 1');
  ok(ready('r-3') && ready('r-3').nombre === 'Juan Pérez' && ready('r-3').plancha_id === 'p1' && ready('r-3').color === '#112233', 'el resto de la fila viaja igual que antes');
  const avisos = () => events.filter((e) => e.ch === 'intake:rotulo-order-invalid');
  const logsInv = () => events.filter((e) => e.ch === 'intake:log' && /cantidad de planchas inválida/.test(e.payload.message));
  for (const [id, pr, c] of invalidos) {
    const av = avisos().filter((e) => e.payload.id === id);
    ok(readyEv(id).length === 0 && av.length === 1, `cantidad ${JSON.stringify(c)}: no se arma y avisa una vez`);
  }
  const av11 = avisos().find((e) => e.payload.id === 'r-11');
  ok(av11 && av11.payload.mensaje === 'PR-711: cantidad de planchas inválida (11). No se armó; revisalo.', `texto del aviso: ${av11 && av11.payload.mensaje}`);
  ok(logsInv().length === 5 && logsInv().every((e) => e.payload.level === 'error'), `queda en el log como error, uno por pedido (${logsInv().length})`);
  const st = events.filter((e) => e.ch === 'intake:status' && Array.isArray(e.payload.errored)).pop();
  ok(st && invalidos.every(([id]) => st.payload.errored.some((x) => x.id === id)), 'aparecen en la lista de pedidos con error del panel');
  // El renderer confirma los válidos → se marcan procesados; los inválidos no.
  for (const id of ['r-3', 'r-sin', 'r-null']) await service.rotuloOrderBuilt({ id, ok: true });
  ok(['r-3', 'r-sin', 'r-null'].every((id) => marcados.includes(id)), 'los válidos armados se marcan procesados');
  ok(invalidos.every(([id]) => !marcados.includes(id)), 'los inválidos NO se marcan procesados');

  // Siguen pendientes: otra vuelta (y otra, y "Buscar ahora") no repite el aviso.
  pending = pending.filter((o) => !marcados.includes(String(o.id)));
  const nAv = avisos().length; const nLog = logsInv().length;
  for (let k = 0; k < 3; k++) await service.pollNow();
  ok(avisos().length === nAv && logsInv().length === nLog, `3 vueltas más: ni un aviso ni un log nuevo (${avisos().length - nAv}/${logsInv().length - nLog})`);
  ok(invalidos.every(([id]) => readyEv(id).length === 0) && marcados.length === 3, 'siguen sin armarse ni marcarse');
  // Cambia a otro valor inválido → se avisa de nuevo (es otro problema).
  pending = pending.map((o) => (o.id === 'r-11' ? { ...o, cantidad: 12 } : o));
  await service.pollNow();
  ok(avisos().filter((e) => e.payload.id === 'r-11').length === 2, 'si cambia a otro valor inválido (12) se avisa de nuevo');
  // Lo corrigen en la web → sale solo en la vuelta siguiente.
  pending = pending.map((o) => (o.id === 'r-11' ? { ...o, cantidad: 4 } : o));
  await service.pollNow();
  ok(ready('r-11') && ready('r-11').cantidad === 4, 'corregido en la web (4): se arma solo en la vuelta siguiente');
  const st2 = events.filter((e) => e.ch === 'intake:status' && Array.isArray(e.payload.errored)).pop();
  ok(st2 && !st2.payload.errored.some((x) => x.id === 'r-11'), '…y sale de la lista de pedidos con error');

  console.log('\n3) El nombre del archivo');
  ok(rotuloPdfFileName('701', 'Juan Pérez', 3) === 'PR-701 - Juan Pérez x3.pdf', `con 3: ${rotuloPdfFileName('701', 'Juan Pérez', 3)}`);
  ok(rotuloPdfFileName('702', 'Juan Pérez') === 'PR-702 - Juan Pérez.pdf', 'sin cantidad: igual que antes');
  ok(rotuloPdfFileName('702', 'Juan Pérez', 1) === 'PR-702 - Juan Pérez.pdf', 'con 1: igual que antes');
  ok(rotuloPdfFileName('703', 'Juan Pérez', 25.5) === 'PR-703 - Juan Pérez.pdf', 'algo que no es entero: sin xN');
  ok(rotuloPdfFileName('12/34', 'A:B*C', 2) === 'PR-12_34 - A_B_C x2.pdf', 'saneo de caracteres + x2');
  const largo = rotuloPdfFileName('1', 'N'.repeat(400), 10);
  ok(largo.length <= 180 && largo.endsWith(' x10.pdf'), `nombre larguísimo: se corta el nombre pero queda " x10.pdf" (${largo.length} letras)`);
  ok(rotuloPdfFileName('1', 'N'.repeat(400)).length === 180 && rotuloPdfFileName('1', 'N'.repeat(400)).endsWith('.pdf'), 'nombre larguísimo sin cantidad: 180 letras y termina en .pdf');

  console.log('\n4) El PDF');
  // Una plancha de mentira: una página con texto y dibujos.
  const doc = await PDFDocument.create();
  const page = doc.addPage([320 * 2.83465, 450 * 2.83465]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('PLANCHA', { x: 50, y: 50, size: 30, font });
  for (let i = 0; i < 200; i++) page.drawRectangle({ x: (i % 20) * 40, y: 100 + Math.floor(i / 20) * 40, width: 30, height: 30 });
  const uno = await doc.save();
  const tres = await app.repeatPdfPage(uno, 3);
  const d3 = await PDFDocument.load(tres);
  ok(d3.getPageCount() === 3, `cantidad 3 → 3 páginas (${d3.getPageCount()})`);
  const sz = (p) => { const s = p.getSize(); return `${s.width.toFixed(2)}x${s.height.toFixed(2)}`; };
  ok(d3.getPages().every((p) => sz(p) === sz(page)), 'las 3 del mismo tamaño que la original');
  // El contenido de cada página es el mismo dibujo.
  const contenido = (p) => {
    const c = p.node.Contents();
    const arr = c && c.asArray ? c.asArray() : [c];
    return arr.map((r) => { const o = d3.context.lookup(r); return Buffer.from(o.getContents ? o.getContents() : o.contents || []).toString('latin1'); }).join('|');
  };
  const c0 = contenido(d3.getPage(0));
  ok(c0.length > 100 && contenido(d3.getPage(1)) === c0 && contenido(d3.getPage(2)) === c0, 'las 3 páginas tienen el mismo dibujo');
  ok(tres.length < uno.length * 3, `no pesa 3 veces más (${uno.length} → ${tres.length} bytes)`);
  ok((await app.repeatPdfPage(uno, 1)) === uno, 'cantidad 1: los mismos bytes, sin tocar');
  const dos = await PDFDocument.create(); dos.addPage(); dos.addPage();
  const dosBytes = await dos.save();
  let err = null; try { await app.repeatPdfPage(dosBytes, 3); } catch (e) { err = e.message; }
  ok(err === 'el PDF de la plancha tiene 2 páginas, se esperaba 1', `PDF de 2 páginas: error (${err})`);
  err = null; try { await app.repeatPdfPage(dosBytes, 1); } catch (e) { err = e.message; }
  ok(!!err, 'PDF de 2 páginas con cantidad 1: también error');
  err = null; try { await app.repeatPdfPage(uno, 2.5); } catch (e) { err = e.message; }
  ok(!!err, 'una cantidad que no es entero no se arma (error)');
  const diez = await PDFDocument.load(await app.repeatPdfPage(uno, 10));
  ok(diez.getPageCount() === 10, 'cantidad 10 → 10 páginas');

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* da igual */ }
  console.log(`\nRÓTULOS CANTIDAD: ${pass} OK, ${fail} fallas`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
