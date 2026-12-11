// Pedidos de rótulos con más de una plancha (columna `cantidad` de
// pedido_rotulo). Cubre:
//   1) la regla de la cantidad (1 a 10; sin dato o inválido = 1), igual en el
//      main (save-pdf.cjs) y en la app (src/rotulos/repeatPages.js);
//   2) el servicio la lee de la fila y la manda en intake:rotulo-order-ready
//      (Supabase / electron / config MOCKEADOS);
//   3) el nombre del archivo lleva " x<N>" cuando hay más de una;
//   4) el PDF sale con N páginas iguales (y con 1, intacto).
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
  markProcessedRotulos: async () => true,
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
const { rotuloCantidad, rotuloPdfFileName } = require('../save-pdf.cjs');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };

const events = [];
const fakeWin = { isDestroyed: () => false, webContents: { send: (ch, payload) => events.push({ ch, payload }) } };

const CASOS = [
  [3, 3], [1, 1], [10, 10], [undefined, 1], [null, 1], [0, 1], [11, 1], [-2, 1],
  [2.5, 1], ['3', 3], [' 4 ', 4], ['abc', 1], ['', 1], ['2.5', 1], [NaN, 1], [true, 1], [{}, 1],
];

async function main() {
  const app = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'rotulos', 'repeatPages.js')).href);
  const { PDFDocument, StandardFonts } = await import('pdf-lib');

  console.log('\n1) La cantidad');
  for (const [v, esp] of CASOS) {
    ok(rotuloCantidad(v) === esp && app.rotuloCantidad(v) === esp, `${JSON.stringify(v) ?? 'undefined'} → ${esp} (main y app iguales)`);
  }

  console.log('\n2) El servicio la manda');
  service.start(fakeWin);
  const base = {
    numero_presupuesto: '700', plancha_id: 'p1', modelo_id: 'm1', nombre: 'Juan Pérez',
    tipografia_id: 'f1', color: '#112233', overrides: null, procesado_printlayout: false,
  };
  pending = [
    { ...base, id: 'r-3', numero_presupuesto: '701', cantidad: 3 },
    { ...base, id: 'r-sin', numero_presupuesto: '702' },
    { ...base, id: 'r-mal', numero_presupuesto: '703', cantidad: 25 },
  ];
  const res = await service.pollNow();
  ok(res && res.ok, 'buscar pedidos anduvo');
  const ready = (id) => (events.find((e) => e.ch === 'intake:rotulo-order-ready' && e.payload.id === id) || {}).payload;
  ok(ready('r-3') && ready('r-3').cantidad === 3, 'pedido con cantidad 3 → cantidad 3');
  ok(ready('r-sin') && ready('r-sin').cantidad === 1, 'pedido sin cantidad (como los de hoy) → 1');
  ok(ready('r-mal') && ready('r-mal').cantidad === 1, 'cantidad inválida (25) → 1');
  ok(ready('r-3') && ready('r-3').nombre === 'Juan Pérez' && ready('r-3').plancha_id === 'p1' && ready('r-3').color === '#112233', 'el resto de la fila viaja igual que antes');

  console.log('\n3) El nombre del archivo');
  ok(rotuloPdfFileName('701', 'Juan Pérez', 3) === 'PR-701 - Juan Pérez x3.pdf', `con 3: ${rotuloPdfFileName('701', 'Juan Pérez', 3)}`);
  ok(rotuloPdfFileName('702', 'Juan Pérez') === 'PR-702 - Juan Pérez.pdf', 'sin cantidad: igual que antes');
  ok(rotuloPdfFileName('702', 'Juan Pérez', 1) === 'PR-702 - Juan Pérez.pdf', 'con 1: igual que antes');
  ok(rotuloPdfFileName('703', 'Juan Pérez', 25) === 'PR-703 - Juan Pérez.pdf', 'cantidad inválida: igual que antes');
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
  ok((await app.repeatPdfPage(uno, undefined)) === uno, 'sin cantidad: los mismos bytes');
  ok((await app.repeatPdfPage(uno, 'x')) === uno && (await app.repeatPdfPage(uno, 0)) === uno && (await app.repeatPdfPage(uno, 11)) === uno, 'cantidad inválida: los mismos bytes (una página)');
  const diez = await PDFDocument.load(await app.repeatPdfPage(uno, 10));
  ok(diez.getPageCount() === 10, 'cantidad 10 → 10 páginas');

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* da igual */ }
  console.log(`\nRÓTULOS CANTIDAD: ${pass} OK, ${fail} fallas`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
