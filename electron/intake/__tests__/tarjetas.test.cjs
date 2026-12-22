// Cola de pedidos web de TARJETAS (contrato WEB-CRM §12). Cubre:
//   1) las reglas del main (cantidad → hojas, papel por catálogo, laminado,
//      medida del diseño propio, nombre del archivo);
//   2) la celda con página PDF (pdfCell.js): giro y posición exactos;
//   3) la plancha "Tarjetas web": sale EN VECTORES (sin imágenes si la tarjeta
//      no las tiene; con logo, la imagen se incrusta UNA vez), cada tarjeta cae
//      exacta en su celda, marcas y QR presentes;
//   4) DE PUNTA A PUNTA con pedidos SIMULADOS (Supabase, la web y electron
//      MOCKEADOS, nada real se escribe): servicio (main) → evento → manejador de
//      la pantalla (src/tarjetas/intakeTarjetas.js, el mismo de App.jsx) →
//      motor de TarjetasApp → PDF → guardado → confirmación → marcar procesado.
//      Plantilla + logo, diseño propio, 50/100/300 u., laminado → LAMINAR,
//      falta una fuente → error sin marcar, diseño de otra medida → error;
//   5) los rieles de la cola nueva: marca que falla (no se rearma, queda en
//      disco), carrera (en vuelo no se repite), pedido que se va, cola apagada.
//
// Usa las fuentes/fondos/plantillas REALES de TarjetasApp (shared-assets, la
// misma carpeta que publica la web) servidas por un fetch simulado.
//
// Correr:  npm run test:tarjetas

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const zlib = require('node:zlib');
const Module = require('module');
const { pathToFileURL } = require('node:url');

Module.register(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'lib', '__tests__', 'helpers', 'stubUrlImports.mjs')));

const SHARED = process.env.TARJETAS_SHARED_ASSETS || 'C:/Users/4/Desktop/TarjetasApp/shared-assets';
if (!fs.existsSync(path.join(SHARED, 'fonts', 'catalog.json'))) {
  console.error(`No encuentro los recursos de TarjetasApp en ${SHARED} (TARJETAS_SHARED_ASSETS).`);
  process.exit(1);
}

const TMP = path.join(os.tmpdir(), `pl-tarjetas-${process.pid}`);
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
const OUT = path.join(TMP, 'salida');
fs.mkdirSync(OUT);

// ---- Reloj: para saltar el backoff sin esperar ----
const realNow = Date.now;
let adelanto = 0;
Date.now = () => realNow() + adelanto;

// ---- PNG chico (para el diseño propio) ----
function png(w, h, rgb = [30, 90, 160]) {
  const crc = (buf) => zlib.crc32(buf);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td) >>> 0);
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) row.set(rgb, 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- La web (shared-assets) simulada ----
const BASE = 'https://larectaimprenta.com.ar/shared-assets/';
const webFaltan = new Set(); // rutas que la web "no tiene" (404)
let webPedidos = 0;
async function fetchWeb(url, opts = {}) {
  webPedidos++;
  if (!url.startsWith(BASE)) throw new Error(`fetch inesperado: ${url}`);
  const rel = decodeURIComponent(url.slice(BASE.length));
  if (webFaltan.has(rel)) return new Response('no', { status: 404 });
  const file = path.join(SHARED, rel);
  if (!fs.existsSync(file)) return new Response('no', { status: 404 });
  const etag = `"${fs.statSync(file).size}"`;
  if (opts.headers && opts.headers['If-None-Match'] === etag) return new Response(null, { status: 304 });
  const bytes = fs.readFileSync(file);
  return new Response(bytes, { status: 200, headers: { etag, 'content-length': String(bytes.length) } });
}

// ---- Supabase simulado ----
const cfg = {
  supabaseUrl: 'http://sb.local', serviceKey: 'k', activo: true, laRecta: true,
  tarjetasActive: true, tarjetasOutputDir: OUT, outputDir: TMP, pollSeconds: 60, modoEntrega: 'carpeta',
};
const CATALOGO = [
  { crm_precio_id: 11, faz: 'simple', cantidad: 100, papel: 'Ilustracion', papel_label: 'Ilustración 300 g', papel_id: 'ilustracion' },
  { crm_precio_id: 12, faz: 'simple', cantidad: 100, papel: 'Laminado brillo', papel_label: 'Laminado brillo', papel_id: 'laminado-brillo' },
  { crm_precio_id: 13, faz: 'simple', cantidad: 100, papel: 'Laminado mate', papel_label: 'Laminado mate', papel_id: 'laminado-mate' },
  { crm_precio_id: 14, faz: 'simple', cantidad: 100, papel: 'OPP mate', papel_label: 'OPP mate', papel_id: 'opp-mate' },
  { crm_precio_id: 15, faz: 'simple', cantidad: 100, papel: 'Obra', papel_label: 'Obra 150 g', papel_id: 'obra' },
  // El mismo slug "obra" también en doble faz (como en el catálogo real).
  { crm_precio_id: 25, faz: 'doble', cantidad: 100, papel: 'Obra', papel_label: 'Obra 150 g', papel_id: 'obra' },
];
// producto_crm como lo guarda la web (la fila EXACTA del catálogo).
const crm = (id) => ({ catProductoId: 17, catPrecioId: id, descripcion: 'x' });
const CRM = { ilustracion: crm(11), 'laminado-brillo': crm(12), 'laminado-mate': crm(13), 'opp-mate': crm(14), obra: crm(15) };
const BUCKET = {
  'disenos/d-ok.png': png(356, 216),      // 89 × 54 (proporción exacta)
  'disenos/d-cuadrado.png': png(300, 300), // proporción equivocada
  'logos/l-1.jpg': fs.readFileSync(path.join(SHARED, 'sample-logos', 'larecta.jpg')),
};
let pending = [];
const marcados = [];
let marcaFalla = 0; // cuántas marcas seguidas fallan
const configStub = {
  load: () => ({ ...cfg }),
  save: (p) => Object.assign(cfg, p || {}),
  isLaRecta: () => true,
  MIN_POLL: 15, DEFAULTS: {},
};
const supaStub = {
  listPendingOrders: async () => [],
  listPendingDobble: async () => [],
  listPendingRotulos: async () => [],
  listPendingTarjetas: async () => pending.map((o) => ({ ...o })),
  listCatalogoTarjetas: async () => CATALOGO.map((c) => ({ ...c })),
  markProcessedTarjetas: async (_cfg, id) => {
    if (marcaFalla > 0) { marcaFalla--; throw new Error('PATCH 503 (simulado)'); }
    marcados.push(String(id)); return true;
  },
  downloadBucketObject: async (_cfg, bucket, p) => {
    const b = BUCKET[`${bucket}/${p}`];
    if (!b) throw new Error(`Storage GET (${bucket}/${p}): 404`);
    return Buffer.from(b);
  },
  upsertCatalog: async () => true,
  upsertConfig: async () => true,
};
const electronStub = {
  app: { getPath: () => TMP },
  net: { fetch: fetchWeb },
};
const origLoad = Module._load;
Module._load = function (request) {
  if (request === 'electron') return electronStub;
  if (request.endsWith('config-store.cjs')) return configStub;
  if (request.endsWith('supabase.cjs')) return supaStub;
  return origLoad.apply(this, arguments);
};

const service = require('../service.cjs');
const T = require('../tarjetas.cjs');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };

const events = [];
const fakeWin = { isDestroyed: () => false, webContents: { send: (ch, payload) => events.push({ ch, payload }) } };

const MM = 72 / 25.4;
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;

// ---- Lector mínimo de PDF: imágenes, y dónde cae cada Form XObject ----
async function analizarPdf(bytes) {
  const { PDFDocument, PDFName, PDFDict, PDFRawStream, PDFArray, decodePDFRawStream } = await import('pdf-lib');
  const doc = await PDFDocument.load(bytes);
  let imagenes = 0;
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFRawStream ? obj.dict : (obj instanceof PDFDict ? obj : null);
    if (!dict) continue;
    const sub = dict.get(PDFName.of('Subtype'));
    if (sub && sub.toString() === '/Image') imagenes++;
  }
  const paginas = [];
  for (const page of doc.getPages()) {
    const contents = page.node.Contents();
    const streams = contents instanceof PDFArray
      ? contents.asArray().map((r) => doc.context.lookup(r))
      : [contents];
    let src = '';
    for (const s of streams) {
      src += Buffer.from(s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents()).toString('latin1') + '\n';
    }
    const xobjs = page.node.Resources().lookup(PDFName.of('XObject'), PDFDict);
    const forms = new Map();
    if (xobjs) {
      for (const [k, ref] of xobjs.entries()) {
        const st = doc.context.lookup(ref);
        const d = st.dict;
        if (String(d.get(PDFName.of('Subtype'))) !== '/Form') continue;
        const bb = d.lookup(PDFName.of('BBox'), PDFArray).asArray().map((n) => n.asNumber());
        forms.set(k.toString().slice(1), { bb, ref: ref.toString() });
      }
    }
    // Seguimiento de la matriz (q / Q / cm) → caja final de cada Do de un Form.
    const toks = src.match(/\/[^\s/<>[\]()]+|<[0-9A-Fa-f\s]*>|[-+]?\d*\.?\d+(?:e[-+]?\d+)?|[A-Za-z'"*]+/g) || [];
    let ctm = [1, 0, 0, 1, 0, 0];
    const pila = [];
    const nums = [];
    const dibujos = [];
    let nombre = null;
    const mult = (m, n) => [
      m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
      m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
      m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
    ];
    for (const t of toks) {
      if (/^[-+]?\d*\.?\d+(e[-+]?\d+)?$/i.test(t)) { nums.push(Number(t)); continue; }
      if (t.startsWith('/')) { nombre = t.slice(1); nums.length = 0; continue; }
      if (t === 'q') pila.push(ctm);
      else if (t === 'Q') ctm = pila.pop() || [1, 0, 0, 1, 0, 0];
      else if (t === 'cm') ctm = mult(nums.slice(-6), ctm);
      else if (t === 'Do' && forms.has(nombre)) {
        const { bb: [x0, y0, x1, y1], ref } = forms.get(nombre);
        const pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]]);
        const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
        dibujos.push({ nombre, ref, x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), giro: Math.round(Math.atan2(ctm[1], ctm[0]) * 180 / Math.PI) });
      }
      nums.length = 0;
    }
    paginas.push({ w: page.getWidth(), h: page.getHeight(), src, dibujos });
  }
  return { imagenes, paginas, nPaginas: doc.getPageCount() };
}

const hex = (s) => Buffer.from(s, 'latin1').toString('hex').toUpperCase();

async function main() {
  const pdfCell = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'lib', 'pdfCell.js')).href);
  const plancha = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'tarjetas', 'planchaTarjetas.js')).href);
  const { createTarjetasIntakeHandler } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'tarjetas', 'intakeTarjetas.js')).href);
  const { dibujarTarjetaPedido } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'tarjetas', 'dibujarTarjetaPedido.js')).href);
  const { buildPdf, countPdfPages } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'lib', 'exportPdf.js')).href);

  // =====================================================================
  console.log('\n1) Reglas del main');
  for (const [c, h] of [[1, 1], [25, 1], [26, 2], [50, 2], [100, 4], [300, 12], [1000, 40]]) {
    ok(T.validarCantidadTarjetas(c).ok && T.hojasDeTarjetas(c) === h, `${c} tarjetas → ${h} hoja(s)`);
  }
  for (const c of [0, -5, 2.5, 'abc', null, undefined, 20001]) ok(!T.validarCantidadTarjetas(c).ok, `cantidad ${JSON.stringify(c)} → inválida`);
  const pIl = T.papelDelPedido({ papel_id: 'ilustracion' }, CATALOGO);
  ok(pIl && pIl.nombre === 'Ilustracion' && pIl.laminado === false, 'ilustracion → "Ilustracion", sin laminar');
  for (const id of ['laminado-brillo', 'laminado-mate', 'opp-mate']) ok(T.papelDelPedido({ papel_id: id }, CATALOGO).laminado === true, `${id} → LAMINAR`);
  ok(T.papelDelPedido({ papel_id: 'obra', producto_crm: CRM.obra }, CATALOGO).laminado === false, 'obra → sin laminar');
  ok(pIl.faz === 'simple', 'ilustracion (solo simple en el catálogo) → simple faz');
  ok(T.papelDelPedido({ papel_id: 'obra', producto_crm: crm(25) }, CATALOGO).faz === 'doble', 'precio del CRM de la fila doble → doble faz');
  ok(T.papelDelPedido({ papel_id: 'obra', producto_crm: JSON.stringify(CRM.obra) }, CATALOGO).faz === 'simple', 'producto_crm como texto JSON → se lee igual');
  ok(T.papelDelPedido({ papel_id: 'obra' }, CATALOGO).faz === null, '"obra" sin precio del CRM (está en simple y doble) → faz desconocida');
  {
    const e = (o) => { try { T.prepararPedidoTarjetas(o, CATALOGO); return null; } catch (err) { return err.code; } };
    ok(e({ cantidad: 100, papel_id: 'obra', producto_crm: crm(25), template_id: 'x' }) === 'DOBLE_FAZ', 'pedido doble faz → error DOBLE_FAZ (la web no manda dorso)');
    ok(e({ cantidad: 100, papel_id: 'obra', template_id: 'x' }) === 'FAZ', 'faz desconocida → error FAZ');
    ok(e({ cantidad: 100, papel_id: 'obra', producto_crm: CRM.obra, template_id: 'x' }) === null, 'simple faz → se arma');
  }
  ok(T.papelDelPedido({ papel_id: 'renombrado', producto_crm: { catPrecioId: 12 } }, CATALOGO).id === 'laminado-brillo', 'papel renombrado → se encuentra por el precio del CRM');
  ok(T.papelDelPedido({ papel_id: 'no-existe' }, CATALOGO) === null, 'papel que no está en el catálogo → null (no se adivina)');
  ok(T.validarMedidaDiseno({ width: 85, height: 50, bleed: 2 }).ok, 'diseño 85 × 50 + 2 → sirve');
  ok(T.validarMedidaDiseno({ width: 89, height: 54, bleed: 0 }).ok, 'diseño 89 × 54 sin sangrado → sirve (misma medida total)');
  ok(!T.validarMedidaDiseno({ width: 90, height: 50, bleed: 2 }).ok, 'diseño 90 × 50 + 2 → no sirve');
  ok(!T.validarMedidaDiseno(null).ok, 'diseño sin medida → no sirve');
  ok(T.tarjetasPdfFileName('1954', 100, 'Ilustracion', false) === 'PR-1954 - Tarjetas 100u Ilustracion.pdf', 'nombre: PR-1954 - Tarjetas 100u Ilustracion.pdf');
  ok(T.tarjetasPdfFileName('1960', 300, 'Laminado brillo', true) === 'PR-1960 - Tarjetas 300u Laminado brillo - LAMINAR.pdf', 'nombre laminado: … - LAMINAR.pdf');
  ok(T.tarjetasPdfFileName('7', 50, 'A/B: c', false) === 'PR-7 - Tarjetas 50u A_B_ c.pdf', 'caracteres prohibidos de Windows → _');
  ok(T.tarjetasPdfFileName('1960', 300, 'Laminado brillo', true, 2002) === 'PR-1960 - Tarjetas 300u Laminado brillo - LAMINAR (pedido 2002).pdf', 'con el id del pedido: … - LAMINAR (pedido 2002).pdf');
  ok(T.tarjetasPdfFileName('1954', 100, 'Ilustracion', false, 'a') !== T.tarjetasPdfFileName('1954', 100, 'Ilustracion', false, 'b'), 'mismo presupuesto, cantidad y papel pero otro pedido → otro nombre');

  // =====================================================================
  console.log('\n2) Celda con página PDF (cuentas)');
  ok(pdfCell.pdfCellNeedsRotation(54, 89, 89, 54) === true, 'celda parada + tarjeta acostada → se gira');
  ok(pdfCell.pdfCellNeedsRotation(89, 54, 89, 54) === false, 'misma orientación → no se gira');
  {
    const box = { x: 100, y: 200, w: 54 * MM, h: 89 * MM };
    const r = pdfCell.placePdfPage({ box, pageW: 89 * MM, pageH: 54 * MM, fit: 'contain', quarter: true });
    ok(r.rotate === 270 && near(r.width, 89 * MM) && near(r.height, 54 * MM), `giro 90° horario (pdf-lib 270°), tamaño 1:1 (${r.rotate}°)`);
    ok(near(r.drawn.x, box.x) && near(r.drawn.y, box.y) && near(r.drawn.w, box.w) && near(r.drawn.h, box.h), 'ocupa la celda exacta');
    // Con rotate 270 (= -90) el ancla va arriba a la izquierda: (x, y + alto).
    ok(near(r.x, box.x) && near(r.y, box.y + box.h), 'ancla corrida para que la página girada caiga en la celda');
    ok(r.clip === null, 'entera: sin recorte');
    const c = pdfCell.placePdfPage({ box: { x: 0, y: 0, w: 100, h: 50 }, pageW: 100, pageH: 100, fit: 'cover' });
    ok(c.clip && near(c.drawn.w, 100) && near(c.drawn.h, 100) && near(c.drawn.y, -25), '"Rellenar": llena y recorta a la celda');
  }

  // =====================================================================
  console.log('\n3) La plancha "Tarjetas web" en vectores');
  const tpl = plancha.tarjetasWebTemplate();
  ok(tpl.pageWidthMm === 322 && tpl.pageHeightMm === 472 && tpl.celdas.length === 25, 'papel 322 × 472, 25 celdas');
  ok(tpl.celdas[0].x === 26 && tpl.celdas[0].y === 13.5 && tpl.celdas[24].x === 26 + 4 * 54 && tpl.celdas[24].y === 13.5 + 4 * 89, 'mismas posiciones que "Tarjetas doble faz" (corridas 1,5 mm al papel real)');
  ok(tpl.cortes.every((c, i) => near(c[0][0], tpl.celdas[i].x + 2) && near(c[2][1], tpl.celdas[i].y + tpl.celdas[i].h - 2)), 'corte rectangular 2 mm adentro de cada celda (85 × 50)');
  ok(tpl.catalogoId === 'tarjetas-web' && tpl.cutId === 'tarjetas-web' && tpl.oficial === true, 'oficial, catalogoId/corte "tarjetas-web"');

  const depsLocal = {
    asset: async (rel) => { try { return { ok: true, bytes: new Uint8Array(fs.readFileSync(path.join(SHARED, rel))) }; } catch (e) { return { ok: false, error: e.code }; } },
    readFile: async (p) => new Uint8Array(fs.readFileSync(p)),
  };
  // Fondo de color liso (override, como cuando el cliente elige color): sin ninguna foto.
  const sinLogo = await dibujarTarjetaPedido({ template_id: 'corporativo-geometrico', background_override: { type: 'color', colorRef: 'background' }, values: { name: 'Ana Prueba', role: 'Diseño', phone: '351 555 0000' } }, depsLocal);
  ok(sinLogo.medidas.anchoTotalMm === 89 && sinLogo.medidas.altoTotalMm === 54, 'la tarjeta del motor mide 89 × 54 con sangrado');
  const aTarjeta = await analizarPdf(sinLogo.frente);
  ok(aTarjeta.imagenes === 0, 'la tarjeta (sin logo) no tiene ninguna imagen: es todo vector');

  const qrOpts = { text: 'tarjetas-web', sizeMm: 8, bottomMm: 9.5, centered: true, showText: true };
  const armar = async (frente, hojas) => buildPdf(tpl, plancha.asignacionesTarjetas('t', hojas), new Map([['t', { id: 't', width: 89, height: 54, pdfPage: { bytes: frente, key: 't' } }]]), { face: 'front', embedBackground: false, qr: qrOpts });
  const pl1 = await analizarPdf(await armar(sinLogo.frente, 1));
  const pg = pl1.paginas[0];
  ok(near(pg.w, 322 * MM) && near(pg.h, 472 * MM), 'hoja de 322 × 472 mm');
  ok(pl1.imagenes === 0, 'la plancha sigue sin imágenes: vectores de punta a punta');
  ok(pg.dibujos.length === 25 && new Set(pg.dibujos.map((d) => d.ref)).size === 1, `25 tarjetas, la MISMA página incrustada una sola vez (${pg.dibujos.length} dibujos, ${new Set(pg.dibujos.map((d) => d.ref)).size} objeto)`);
  let exactas = 0;
  for (let i = 0; i < 25; i++) {
    const c = tpl.celdas[i];
    const esp = { x: c.x * MM, y: (472 - c.y - c.h) * MM, w: c.w * MM, h: c.h * MM };
    if (pg.dibujos.some((d) => near(d.x, esp.x, 0.02) && near(d.y, esp.y, 0.02) && near(d.w, esp.w, 0.02) && near(d.h, esp.h, 0.02))) exactas++;
  }
  ok(exactas === 25, `cada tarjeta cae exacta en su celda (±0,01 mm) (${exactas}/25)`);
  ok(pg.dibujos.every((d) => Math.abs(d.giro) === 90), 'giradas 90° (celdas paradas)');
  ok(pg.src.includes(hex('tarjetas-web')), 'QR del plotter con el texto "tarjetas-web"');
  // Marcas de registro: círculos (curvas "c") en las esquinas del margen.
  ok((pg.src.match(/ c\b/g) || []).length >= 12, 'marcas de registro dibujadas');

  // Con el fondo de foto de la plantilla + logo: la tarjeta trae 2 imágenes y el
  // PDF de 2 hojas / 50 tarjetas también 2 (cada una incrustada UNA vez).
  const conLogo = await dibujarTarjetaPedido({ template_id: 'corporativo-geometrico', values: { name: 'Ana' }, logoLocalPath: path.join(SHARED, 'sample-logos', 'larecta.jpg') }, depsLocal);
  const aLogo = await analizarPdf(conLogo.frente);
  const pl2 = await analizarPdf(await armar(conLogo.frente, 2));
  ok(aLogo.imagenes === 2 && pl2.imagenes === 2, `fondo + logo: las mismas 2 imágenes en todo el PDF de 2 hojas / 50 tarjetas (${aLogo.imagenes} → ${pl2.imagenes})`);
  ok(pl2.nPaginas === 2 && pl2.paginas.every((p) => p.dibujos.length === 25), '2 hojas de 25');

  // =====================================================================
  console.log('\n4) De punta a punta (pedidos simulados)');
  service.start(fakeWin);
  // Este test arma varios pedidos juntos: sin el tope de armados a la vez
  // (el tope se prueba en topes-pedidos.test.cjs).
  service.__setTope({ rotulos: 99, tarjetas: 99 });
  const toasts = [];
  const notifs = [];
  const handler = createTarjetasIntakeHandler({
    intake: {
      getConfig: async () => ({ ...cfg }),
      saveTarjetasPdf: async (...a) => T.saveTarjetasPdf(...a),
      tarjetaOrderBuilt: (p) => service.tarjetaOrderBuilt(p),
      readFile: (p) => service.readFile(p),
      tarjetasAsset: (rel) => service.tarjetasAsset(rel),
    },
    qrcut: {
      getConfig: async () => ({ qrSizeMm: 8, qrBottomMm: 9.5, qrCentered: true }),
      ensureBaseCut: async (a) => { baseCuts.push(a); return { ok: true }; },
    },
    buildPdf: (...a) => { ultimoArmado = a; return buildPdf(...a); },
    countPdfPages,
    markType: 5,
    getBladeOffsetMm: () => 0.25,
    toast: (t) => toasts.push(t),
    notify: (title, body) => notifs.push({ title, body }),
    log: () => {},
  });
  const baseCuts = [];
  let ultimoArmado = null;
  // Igual que App.jsx: el evento del main llama al manejador.
  const resultados = new Map();
  const correrListos = async () => {
    const listos = events.filter((e) => e.ch === 'intake:tarjeta-order-ready' && !e.visto);
    for (const e of listos) { e.visto = true; resultados.set(String(e.payload.id), await handler(e.payload)); }
    for (const e of events.filter((x) => x.ch === 'intake:tarjeta-order-error' && !x.visto)) { e.visto = true; handler.datosInvalidos(e.payload); }
    for (const e of events.filter((x) => x.ch === 'intake:order-done' && x.payload.cola === 'tarjetas' && !x.visto)) { e.visto = true; handler.ordenHecha(e.payload); }
    for (const e of events.filter((x) => x.ch === 'intake:orders-gone' && x.payload.cola === 'tarjetas' && !x.visto)) { e.visto = true; handler.ordenesIdas(e.payload.ids); }
    return listos.length;
  };
  const listosDe = (id) => events.filter((e) => e.ch === 'intake:tarjeta-order-ready' && String(e.payload.id) === id);
  const errorDe = (id) => events.filter((e) => e.ch === 'intake:tarjeta-order-error' && String(e.payload.id) === id);
  const archivo = (n) => path.join(OUT, n);

  const base = { procesado_printlayout: false, impreso: false, palette_id: null, background_override: null, client_template: null };
  pending = [
    { ...base, id: 1954, numero_presupuesto: '1954', cantidad: 100, papel_id: 'ilustracion', producto_crm: CRM['ilustracion'] ?? null, template_id: 'diseno-propio', diseno_propio: true, diseno_path: 'disenos/d-ok.png', diseno_size: { bleed: 2, width: 85, height: 50 } },
    { ...base, id: 2001, numero_presupuesto: '2001', cantidad: 50, papel_id: 'obra', producto_crm: CRM['obra'] ?? null, template_id: 'corporativo-geometrico', logo_path: 'l-1.jpg', values: { name: 'Juan Logo', role: 'Gerente' } },
    { ...base, id: 2004, numero_presupuesto: '2001', cantidad: 50, papel_id: 'obra', producto_crm: CRM['obra'] ?? null, template_id: 'corporativo-geometrico', values: { name: 'Otra persona', role: 'Ventas' } },
    { ...base, id: 2002, numero_presupuesto: '2002', cantidad: 300, papel_id: 'laminado-brillo', producto_crm: CRM['laminado-brillo'] ?? null, template_id: 'floral-marina-centrada', values: { name: 'María Flores' } },
    { ...base, id: 2003, numero_presupuesto: '2003', cantidad: 100, papel_id: 'laminado-mate', producto_crm: CRM['laminado-mate'] ?? null, template_id: 'corporativo-geometrico', values: { name: 'Mate' } },
    { ...base, id: 2010, numero_presupuesto: '2010', cantidad: 100, papel_id: 'obra', producto_crm: CRM['obra'] ?? null, template_id: 'diseno-propio', diseno_propio: true, diseno_path: 'disenos/d-ok.png', diseno_size: { bleed: 2, width: 90, height: 55 } },
    { ...base, id: 2011, numero_presupuesto: '2011', cantidad: 100, papel_id: 'obra', producto_crm: CRM['obra'] ?? null, template_id: 'diseno-propio', diseno_propio: true, diseno_path: 'disenos/d-cuadrado.png', diseno_size: { bleed: 2, width: 85, height: 50 } },
    { ...base, id: 2012, numero_presupuesto: '2012', cantidad: 100, papel_id: 'papel-raro', producto_crm: CRM['papel-raro'] ?? null, template_id: 'corporativo-geometrico' },
    { ...base, id: 2013, numero_presupuesto: '2013', cantidad: 100, papel_id: 'obra', producto_crm: crm(25), template_id: 'corporativo-geometrico', values: { name: 'Doble' } },
  ];
  const r1 = await service.pollNow();
  ok(r1 && r1.tarjetas && r1.tarjetas.ok, 'buscar pedidos de tarjetas anduvo');
  await correrListos();

  // 1954: diseño propio, 100 u.
  ok(resultados.get('1954')?.ok && fs.existsSync(archivo('PR-1954 - Tarjetas 100u Ilustracion (pedido 1954).pdf')), 'PR-1954 (diseño propio, 100 u.) → "PR-1954 - Tarjetas 100u Ilustracion (pedido 1954).pdf"');
  const a1954 = await analizarPdf(fs.readFileSync(archivo('PR-1954 - Tarjetas 100u Ilustracion (pedido 1954).pdf')));
  ok(a1954.nPaginas === 4 && a1954.imagenes === 1, `100 u. → 4 hojas, el PNG del cliente incrustado una vez (${a1954.nPaginas} hojas, ${a1954.imagenes} imagen)`);
  ok(a1954.paginas.every((p) => p.dibujos.length === 25), 'la última hoja también sale completa (25)');
  // 2001: plantilla + logo, 50 u.
  ok(resultados.get('2001')?.ok && fs.existsSync(archivo('PR-2001 - Tarjetas 50u Obra (pedido 2001).pdf')), 'PR-2001 (plantilla + logo, 50 u.) armado');
  const a2001 = await analizarPdf(fs.readFileSync(archivo('PR-2001 - Tarjetas 50u Obra (pedido 2001).pdf')));
  ok(a2001.nPaginas === 2 && a2001.imagenes === 2, `50 u. → 2 hojas, fondo y logo una sola vez cada uno (${a2001.nPaginas}, ${a2001.imagenes})`);
  // 2004: OTRO pedido del mismo presupuesto (2001), misma cantidad y papel. Antes
  // daba el mismo nombre y pisaba el PDF de 2001 sin avisar.
  const n2004 = 'PR-2001 - Tarjetas 50u Obra (pedido 2004).pdf';
  ok(resultados.get('2004')?.ok && fs.existsSync(archivo(n2004)), `otro pedido del mismo presupuesto → su propio PDF "${n2004}"`);
  ok(fs.readdirSync(OUT).filter((f) => f.startsWith('PR-2001 - ')).length === 2, 'quedan los DOS PDF del presupuesto 2001 (ninguno pisó al otro)');
  const a2004 = await analizarPdf(fs.readFileSync(archivo(n2004)));
  const a2001bis = await analizarPdf(fs.readFileSync(archivo('PR-2001 - Tarjetas 50u Obra (pedido 2001).pdf')));
  ok(a2004.imagenes === 1 && a2001bis.imagenes === 2, `cada PDF es el de su pedido (2001 con fondo + logo: ${a2001bis.imagenes} imágenes; 2004 sin logo: ${a2004.imagenes})`);
  // 2002: 300 u., laminado brillo, con fondo de imagen.
  const n2002 = 'PR-2002 - Tarjetas 300u Laminado brillo - LAMINAR (pedido 2002).pdf';
  ok(resultados.get('2002')?.ok && fs.existsSync(archivo(n2002)), `PR-2002 (300 u., laminado brillo) → "${n2002}"`);
  const a2002 = await analizarPdf(fs.readFileSync(archivo(n2002)));
  ok(a2002.nPaginas === 12, `300 u. → 12 hojas (${a2002.nPaginas})`);
  ok(fs.existsSync(archivo('PR-2003 - Tarjetas 100u Laminado mate - LAMINAR (pedido 2003).pdf')), 'laminado mate → también "- LAMINAR"');
  ok(['1954', '2001', '2004', '2002', '2003'].every((id) => marcados.includes(id)), 'los cinco armados quedaron marcados procesados');
  ok(notifs.some((n) => n.title === 'Pedido de tarjetas listo' && /LAMINAR/.test(n.body) && /2002/.test(n.body)), 'el aviso del laminado dice "LAMINAR antes de cortar"');
  ok(baseCuts.length >= 1 && baseCuts.every((b) => b.planchaId === 'tarjetas-web' && b.cortes.length === 25 && b.markType === 5), 'deja el corte base tarjetas-web (25 rectángulos, marcas círculo)');

  // Errores de datos (main): no se arman ni se marcan, aviso con código.
  const e2010 = errorDe('2010');
  ok(listosDe('2010').length === 0 && e2010.length === 1 && e2010[0].payload.code === 'MEDIDA_DISENO', `diseño propio de otra medida (90 × 55) → error MEDIDA_DISENO, no se arma`);
  ok(/89 × 54/.test(e2010[0]?.payload.mensaje || ''), `el aviso explica la medida: "${e2010[0]?.payload.mensaje}"`);
  ok(errorDe('2012')[0]?.payload.code === 'PAPEL', 'papel fuera del catálogo → error PAPEL');
  ok(listosDe('2013').length === 0 && errorDe('2013')[0]?.payload.code === 'DOBLE_FAZ' && /DOBLE FAZ.*a mano/.test(errorDe('2013')[0].payload.mensaje), `doble faz → no se arma, avisa: "${errorDe('2013')[0]?.payload.mensaje}"`);
  // Error de armado (pantalla): PNG de otra proporción.
  ok(resultados.get('2011')?.ok === false && resultados.get('2011').code === 'MEDIDA_DISENO', 'PNG del diseño de otra proporción → error MEDIDA_DISENO al armar');
  ok(!['2010', '2011', '2012', '2013'].some((id) => marcados.includes(id)), 'ninguno de los que fallaron quedó marcado');
  ok(!fs.readdirSync(OUT).some((f) => /PR-201[0-3]/.test(f)), 'y no dejaron PDF');
  const st = events.filter((e) => e.ch === 'intake:status' && Array.isArray(e.payload.errored)).pop();
  ok(st && ['2010', '2012', '2013'].every((id) => st.payload.errored.some((x) => String(x.id) === id && x.cola === 'tarjetas')), 'los de datos inválidos aparecen en el panel de pedidos con error (cola tarjetas)');
  ok(notifs.filter((n) => /2011/.test(n.body)).length === 1, 'el de armado fallido avisa (se reintenta con espera, como las otras colas)');

  // Falta una fuente en la web → FUENTE, sin marcar, aviso UNA vez.
  console.log('\n4b) Falta una fuente');
  const nFont = await (async () => {
    const t = JSON.parse(fs.readFileSync(path.join(SHARED, 'templates', 'public', 'corporativo-geometrico.json'), 'utf8'));
    const cat = JSON.parse(fs.readFileSync(path.join(SHARED, 'fonts', 'catalog.json'), 'utf8'));
    const { recursosNecesarios } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'vendor', 'tarjetas-motor', 'pdf', 'dibujarTarjeta.js')).href);
    return recursosNecesarios(t, { fontCatalog: cat }).fuentes[0].archivo;
  })();
  webFaltan.add(`fonts/${nFont}`);
  // El caché ya la tiene de los pedidos anteriores: se borra para simular una PC nueva.
  fs.rmSync(path.join(TMP, 'tarjetas-assets'), { recursive: true, force: true });
  pending = pending.filter((o) => !marcados.includes(String(o.id)));
  pending.push({ ...base, id: 2020, numero_presupuesto: '2020', cantidad: 100, papel_id: 'obra', producto_crm: CRM['obra'] ?? null, template_id: 'corporativo-geometrico', values: { name: 'Sin fuente' } });
  await service.pollNow();
  await correrListos();
  ok(resultados.get('2020')?.ok === false && resultados.get('2020').code === 'FUENTE', `falta ${nFont} → error FUENTE (${resultados.get('2020')?.error})`);
  ok(!marcados.includes('2020') && !fs.readdirSync(OUT).some((f) => f.startsWith('PR-2020')), 'no se marca ni deja PDF');
  const notif2020 = () => notifs.filter((n) => /2020/.test(n.body)).length;
  ok(notif2020() === 1, 'una notificación de Windows');
  adelanto += 10 * 60 * 1000; // pasa el backoff
  await service.pollNow();
  await correrListos();
  ok(listosDe('2020').length === 2 && notif2020() === 1, 'reintenta después del backoff, sin repetir la notificación');
  webFaltan.clear();
  adelanto += 60 * 60 * 1000;
  await service.pollNow();
  await correrListos();
  ok(resultados.get('2020')?.ok === true && marcados.includes('2020'), 'cuando la web vuelve a tener la fuente, sale y se marca');

  // =====================================================================
  console.log('\n5) Rieles de la cola nueva');
  // 5a) La marca falla: el PDF queda, NO se rearma, queda guardado en disco.
  pending = pending.filter((o) => !marcados.includes(String(o.id)));
  pending.push({ ...base, id: 2030, numero_presupuesto: '2030', cantidad: 25, papel_id: 'obra', producto_crm: CRM['obra'] ?? null, template_id: 'corporativo-geometrico', values: { name: 'Marca falla' } });
  marcaFalla = 1;
  await service.pollNow();
  await correrListos();
  ok(resultados.get('2030')?.armado === true && resultados.get('2030').code === 'MARCAR_FALLO', 'PDF armado pero la web no deja marcar → MARCAR_FALLO');
  ok(fs.existsSync(archivo('PR-2030 - Tarjetas 25u Obra (pedido 2030).pdf')), 'el PDF quedó en la carpeta');
  const enDisco = JSON.parse(fs.readFileSync(path.join(TMP, 'intake-sin-marcar.json'), 'utf8'));
  ok(enDisco.some((s) => s.cola === 'tarjetas' && s.id === '2030'), 'queda anotado en disco como "armado sin marcar" (sobrevive un reinicio)');
  adelanto += 60 * 60 * 1000;
  await service.pollNow();
  await correrListos();
  ok(listosDe('2030').length === 1, 'la vuelta siguiente NO lo rearma');
  ok(marcados.includes('2030'), 'solo reintenta marcar, y queda marcado');
  const done2030 = events.filter((e) => e.ch === 'intake:order-done' && e.payload.cola === 'tarjetas' && String(e.payload.id) === '2030');
  ok(done2030.length === 1 && done2030[0].payload.remarcado === true, 'avisa "quedó marcado" (remarcado)');
  ok(toasts.some((t) => /2030.*marcado procesado en la web/.test(t.text)), 'la pantalla lo anuncia');

  // 5b) Carrera: mientras está en vuelo (armándose), otra vuelta no lo repite.
  pending = pending.filter((o) => !marcados.includes(String(o.id)));
  pending.push({ ...base, id: 2040, numero_presupuesto: '2040', cantidad: 25, papel_id: 'obra', producto_crm: CRM['obra'] ?? null, template_id: 'corporativo-geometrico', values: { name: 'En vuelo' } });
  await service.pollNow();
  ok(listosDe('2040').length === 1, 'se manda a armar una vez');
  await service.pollNow();
  await service.pollNow();
  ok(listosDe('2040').length === 1, 'dos vueltas más mientras se arma: no se repite');
  // Y si mientras tanto desaparece de la lista, la confirmación igual marca.
  pending = pending.filter((o) => String(o.id) !== '2040');
  await service.pollNow();
  await correrListos();
  ok(resultados.get('2040')?.ok === true && marcados.includes('2040'), 'si se va de la lista mientras se arma, al terminar igual se marca');

  // 5c) Un pedido con error que se va (lo borraron en la web) sale del panel.
  pending = pending.filter((o) => String(o.id) !== '2012');
  await service.pollNow();
  await correrListos();
  const gone = events.filter((e) => e.ch === 'intake:orders-gone' && e.payload.cola === 'tarjetas' && e.payload.ids.map(String).includes('2012'));
  ok(gone.length === 1, 'pedido con error que ya no viene → orders-gone');
  const st2 = events.filter((e) => e.ch === 'intake:status' && Array.isArray(e.payload.errored)).pop();
  ok(st2 && !st2.payload.errored.some((x) => String(x.id) === '2012'), 'y sale del panel de errores');

  // 5d) Cola apagada: limpia sus errores y le avisa a la pantalla.
  const nListos = events.filter((e) => e.ch === 'intake:tarjeta-order-ready').length;
  cfg.tarjetasActive = false;
  const rOff = await service.pollNow();
  ok(rOff.tarjetas && rOff.tarjetas.skipped === true, 'apagada: no busca pedidos de tarjetas');
  const goneOff = events.filter((e) => e.ch === 'intake:orders-gone' && e.payload.cola === 'tarjetas' && e.payload.apagada);
  ok(goneOff.length >= 1 && ['2010', '2011'].every((id) => goneOff.some((g) => g.payload.ids.map(String).includes(id))), 'avisa orders-gone (apagada) con los que tenían error');
  const st3 = events.filter((e) => e.ch === 'intake:status' && Array.isArray(e.payload.errored)).pop();
  ok(st3 && !st3.payload.errored.some((x) => x.cola === 'tarjetas'), 'el panel queda sin errores de tarjetas');
  ok(events.filter((e) => e.ch === 'intake:tarjeta-order-ready').length === nListos, 'no se arma nada con la cola apagada');

  // 5e) Nunca se toca `impreso`: los únicos PATCH a `pedidos` son marcar y
  // desmarcar (Volver a armar), y los dos escriben solo procesado_printlayout.
  const src = fs.readFileSync(path.join(__dirname, '..', 'supabase.cjs'), 'utf8');
  const cuerpo = (nombre) => {
    const i = src.indexOf(`async function ${nombre}`);
    const fin = /\r?\n\}\r?\n/.exec(src.slice(i));
    return src.slice(i, i + (fin ? fin.index : 0)).replace(/\/\/.*$/gm, '');
  };
  for (const f of ['markProcessedTarjetas', 'unmarkTarjetas']) {
    const fn = cuerpo(f);
    ok(/procesado_printlayout/.test(fn) && !/impreso/.test(fn), `${f} solo escribe procesado_printlayout (nunca impreso)`);
  }
  const patchsPedidos = (src.match(/rest\/v1\/pedidos\?id=eq\./g) || []).length;
  ok(patchsPedidos === 2, `solo dos escrituras a pedidos (marcar y desmarcar): ${patchsPedidos}`);
  const cfgSrc = fs.readFileSync(path.join(__dirname, '..', 'config-store.cjs'), 'utf8');
  ok(/tarjetasActive:\s*false/.test(cfgSrc), 'la cola de tarjetas arranca APAGADA por defecto');

  // Caché de la web: con todo bajado, la vuelta siguiente usa 304.
  console.log('\n6) Recursos de la web con caché');
  const antes = webPedidos;
  const r = await service.tarjetasAsset('fonts/catalog.json');
  ok(r.ok && r.bytes.length > 100 && webPedidos === antes + 1, 'pide a la web (con If-None-Match) y devuelve los bytes');
  const nada = await service.tarjetasAsset('../secreto.txt');
  ok(!nada.ok, 'ruta fuera de fonts/backgrounds/templates → rechazada');

  // =====================================================================
  console.log('\n7) QR que no pisa ninguna celda (todas las planchas oficiales del código)');
  const { qrPisaCeldas, qrFootprintMm } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'lib', 'qrGeometry.js')).href);
  const tplT = plancha.tarjetasWebTemplate();
  const qrOpts8 = { pageWmm: 322, pageHmm: 472, text: 'tarjetas-web', showText: true, centered: true };
  ok(qrPisaCeldas(tplT.celdas, { ...qrOpts8, sizeMm: 8, bottomMm: 9.5 }).length === 1, 'con la config general (8 mm a 9,5) el recuadro pisaba la tarjeta central de abajo (lo que se arregla)');
  for (const s of [6, 7, 8, 9, 10, 12]) {
    const q = plancha.qrDeLaPlancha(s);
    const f = q && qrFootprintMm({ ...qrOpts8, sizeMm: q.sizeMm, bottomMm: q.bottomMm });
    const bajoCeldas = f && (472 - Math.max(...tplT.celdas.map((c) => c.y + c.h))) - (472 - f.recuadro.y) >= 0.2;
    ok(q && qrPisaCeldas(tplT.celdas, { ...qrOpts8, sizeMm: q.sizeMm, bottomMm: q.bottomMm }).length === 0 && bajoCeldas && (q.bottomMm - q.sizeMm / 2) >= 4.5 - 1e-9,
      `QR de ${s} mm → ${q && q.sizeMm} mm a ${q && q.bottomMm.toFixed(3)} mm: ni módulos, ni recuadro, ni texto tocan una celda; módulos a ≥ 4,5 mm del borde`);
  }
  ok(plancha.qrDeLaPlancha(8).sizeMm === 7.75 && plancha.qrDeLaPlancha(8).bottomMm === 8.375, 'con la config de hoy (8 mm): 7,75 mm, centro a 8,375 mm');
  const { PLANCHAS, planchaCeldas } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'rotulos', 'planchas.js')).href);
  for (const id of Object.keys(PLANCHAS)) {
    const p = planchaCeldas(id);
    ok(qrPisaCeldas(p.celdas, { pageWmm: p.pageWidthMm, pageHmm: p.pageHeightMm, sizeMm: 8, bottomMm: 9.5, centered: true, text: p.qrId, showText: true }).length === 0, `rótulos ${id}: el QR (8 mm a 9,5) no pisa ninguna celda`);
  }
  // El pedido armado usó la altura propia de la plancha.
  const qrUsado = ultimoArmado && ultimoArmado[3] && ultimoArmado[3].qr;
  ok(qrUsado && qrUsado.sizeMm === 7.75 && qrUsado.bottomMm === 8.375 && qrUsado.centered === true, `el PDF del pedido lleva el QR a la altura de la plancha (${JSON.stringify(qrUsado)})`);
  const aQr = await analizarPdf(fs.readFileSync(archivo('PR-2040 - Tarjetas 25u Obra (pedido 2040).pdf')));
  // pdf-lib dibuja el rectángulo como: 1 0 0 1 x y cm (+ giros nulos)  0 0 m  0 h l  w h l  w 0 l  h f
  const blancos = [...aQr.paginas[0].src.matchAll(/1 1 1 rg\s+[^]*?1 0 0 1 ([-\d.]+) ([-\d.]+) cm\s+(?:1 0 0 1 0 0 cm\s+)*0 0 m\s+0 ([-\d.]+) l\s+([-\d.]+) [-\d.]+ l/g)]
    .map((m) => [Number(m[1]), Number(m[2]), Number(m[4]), Number(m[3])]);
  const recuadro = blancos.find((r) => Math.abs(r[2] - 9.75 * MM) < 0.05 && Math.abs(r[3] - 9.75 * MM) < 0.05);
  ok(recuadro && (recuadro[1] + recuadro[3]) / MM <= 13.5 - 0.2 + 1e-6 && recuadro[1] / MM >= 3 - 1e-6, `en el PDF el recuadro blanco termina a ${recuadro && ((recuadro[1] + recuadro[3]) / MM).toFixed(2)} mm del borde (las tarjetas empiezan a 13,5)`);

  console.log('\n8) Nombres de corte reservados');
  const { esCorteReservado, CORTES_RESERVADOS } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'lib', 'cortesReservados.js')).href);
  ok(esCorteReservado('tarjetas-web') && esCorteReservado(' Tarjetas-Web ') && esCorteReservado('plancha1'), '"tarjetas-web" y las planchas de rótulos están reservadas');
  ok(!esCorteReservado('tarjetas-doble-faz') && !esCorteReservado('') && !esCorteReservado(null), 'los demás nombres, no');
  ok(CORTES_RESERVADOS.includes(plancha.TARJETAS_CATALOGO_ID), 'el catalogoId de la plancha de tarjetas está en la lista');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'App.jsx'), 'utf8');
  ok((appSrc.match(/esCorteReservado\(/g) || []).length >= 4, 'la app lo controla al hacer oficial, al editar el id, al derivar y al escribir el nombre de corte');
  const jobSrc = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'intake', 'buildOrderJob.js'), 'utf8');
  ok(/esCorteReservado\(planchaId\)/.test(jobSrc), 'los pedidos de fotos no usan una plantilla con id reservado');

  console.log('\n9) CORTE, DORSO y códigos del motor');
  const confirm2 = [];
  const mk = (ensure) => createTarjetasIntakeHandler({
    intake: {
      getConfig: async () => ({ ...cfg }),
      saveTarjetasPdf: async (...a) => T.saveTarjetasPdf(...a),
      tarjetaOrderBuilt: async (p) => { confirm2.push(p); return { ok: true }; },
      readFile: async (p) => new Uint8Array(fs.readFileSync(p)),
      tarjetasAsset: depsLocal.asset,
    },
    qrcut: { getConfig: async () => ({ qrSizeMm: 8 }), ensureBaseCut: ensure },
    buildPdf, countPdfPages, markType: 5, getBladeOffsetMm: () => 0,
    toast: () => {}, notify: () => {}, log: () => {},
  });
  const pedidoBase = { numero_presupuesto: '7001', cantidad: 25, hojas: 1, papel: { nombre: 'Obra', laminado: false }, template_id: 'corporativo-geometrico', values: { name: 'Corte' } };
  const rc1 = await mk(async () => ({ ok: false, error: 'No hay carpeta de cortes configurada.' }))({ ...pedidoBase, id: 'c1' });
  ok(rc1.ok === false && rc1.code === 'CORTE' && confirm2.at(-1).ok === false && /\[CORTE\]/.test(confirm2.at(-1).error), `ensureBaseCut {ok:false} → CORTE, confirmación ok:false (${confirm2.at(-1).error})`);
  ok(!fs.readdirSync(OUT).some((f) => f.startsWith('PR-7001')), 'y no deja el PDF');
  const rc2 = await mk(async () => { throw new Error('python no anda'); })({ ...pedidoBase, id: 'c2' });
  ok(rc2.code === 'CORTE', 'ensureBaseCut que tira error → CORTE');
  const rc3 = await mk(async () => undefined)({ ...pedidoBase, id: 'c3' });
  ok(rc3.code === 'CORTE', 'ensureBaseCut sin respuesta → CORTE');
  const tJson = JSON.parse(fs.readFileSync(path.join(SHARED, 'templates', 'public', 'corporativo-geometrico.json'), 'utf8'));
  const conDorso = { ...tJson, back: { background: { type: 'color', colorRef: 'background' }, fields: [] } };
  const rd = await mk(async () => ({ ok: true }))({ ...pedidoBase, id: 'd1', client_template: conDorso });
  ok(rd.ok === false && rd.code === 'DORSO', `plantilla con dorso → DORSO (no se tira el dorso en silencio): ${rd.error}`);
  const motor = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'tarjetas', 'dibujarTarjetaPedido.js')).href);
  ok(typeof motor.dibujarTarjetaPedido === 'function', 'módulo del dibujo cargado');
  const dSrc = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'tarjetas', 'dibujarTarjetaPedido.js'), 'utf8');
  ok(/CODIGOS_DEL_MOTOR = new Set\(\[[^\]]*'CARACTER'[^\]]*'PALETA'/.test(dSrc), 'los códigos nuevos del motor (CARACTER, PALETA) se toman tal cual');
  const { CODIGOS } = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'src', 'vendor', 'tarjetas-motor', 'pdf', 'errores.js')).href);
  const conjunto = dSrc.match(/CODIGOS_DEL_MOTOR = new Set\(\[([^\]]*)\]/)[1];
  const sinMapear = Object.values(CODIGOS).filter((c) => !conjunto.includes(`'${c}'`));
  ok(sinMapear.length === 0, `todos los códigos del motor copiado están mapeados${sinMapear.length ? ` (faltan: ${sinMapear.join(', ')})` : ''}`);
  // Un pedido con paleta inexistente: el motor nuevo lo dice con su código.
  const rpal = await mk(async () => ({ ok: true }))({ ...pedidoBase, id: 'p1', palette_id: 'no-existe-esta-paleta' });
  ok(rpal.ok === true || rpal.code === 'PALETA', `paleta inexistente → ${rpal.ok ? 'el motor usa la primera' : rpal.code}`);
  // Un texto con una letra que la fuente no tiene: el motor actual lo dice por mensaje.
  const rcar = await mk(async () => ({ ok: true }))({ ...pedidoBase, id: 'k1', values: { name: 'Ana \u{1F600}' } }).catch((e) => ({ ok: false, code: e.code }));
  ok(rcar.ok === true || ['CARACTER', 'FUENTE', 'MOTOR'].includes(rcar.code), `texto con un emoji → ${rcar.ok ? 'el motor lo resuelve' : rcar.code}`);

  console.log('\n10) Caché de recursos (tarjetas-assets.cjs)');
  const { crearAssets } = require('../tarjetas-assets.cjs');
  const CACHE = path.join(TMP, 'cache-prueba');
  let respuesta = null; const pedidosWeb = []; const logsA = [];
  const assets = crearAssets({ cacheDir: CACHE, fetch: async (url, opts) => { pedidosWeb.push({ url, opts }); return respuesta(url, opts); }, log: (m, l) => logsA.push({ m, l }) });
  respuesta = () => new Response('v1', { status: 200, headers: { etag: '"e1"', 'content-length': '2' } });
  const a1 = await assets.get('fonts/x.ttf');
  ok(a1.ok && a1.origen === 'web' && Buffer.from(a1.bytes).toString() === 'v1' && fs.existsSync(path.join(CACHE, 'fonts', 'x.ttf')), '200: lo baja y lo guarda con su ETag');
  respuesta = (_u, o) => (o.headers['If-None-Match'] === '"e1"' ? new Response(null, { status: 304 }) : new Response('mal', { status: 200 }));
  const a2 = await assets.get('fonts/x.ttf');
  ok(a2.ok && a2.origen === 'cache' && Buffer.from(a2.bytes).toString() === 'v1', '304: manda If-None-Match y usa la copia guardada');
  respuesta = () => new Response('v2', { status: 200, headers: { etag: '"e2"' } });
  const a3 = await assets.get('fonts/x.ttf');
  ok(a3.ok && a3.origen === 'web' && Buffer.from(a3.bytes).toString() === 'v2', 'si cambió en la web (200 con otro ETag): baja la nueva');
  respuesta = () => { throw new Error('getaddrinfo ENOTFOUND'); };
  const a4 = await assets.get('fonts/x.ttf');
  ok(a4.ok && a4.origen === 'cache' && Buffer.from(a4.bytes).toString() === 'v2' && logsA.some((l) => /no contestó/.test(l.m)), 'sin internet: usa la copia guardada (avisa en el log)');
  respuesta = () => new Response('no', { status: 404 });
  const a5 = await assets.get('fonts/x.ttf');
  ok(a5.ok && a5.origen === 'cache' && logsA.some((l) => /ya no tiene fonts\/x\.ttf \(404\)/.test(l.m) && l.l === 'warn'), '404 CON copia guardada: usa la copia (la que existía) y avisa en el log');
  const a6 = await assets.get('fonts/nunca.ttf');
  ok(!a6.ok && a6.code === 'NO_EXISTE', '404 SIN copia: NO_EXISTE (el pedido no se arma)');
  respuesta = () => new Response('caido', { status: 503 });
  const a7 = await assets.get('fonts/x.ttf');
  ok(a7.ok && a7.origen === 'cache', '503 con copia: usa la copia');
  respuesta = () => ({ status: 200, ok: true, headers: new Headers({ etag: '"e3"' }), arrayBuffer: async () => { throw new Error('se cortó'); } });
  const a8 = await assets.get('fonts/x.ttf');
  ok(a8.ok && a8.origen === 'cache' && Buffer.from(a8.bytes).toString() === 'v2', 'descarga cortada a la mitad: usa la copia (no guarda basura)');
  respuesta = () => new Response('ab', { status: 200, headers: { 'content-length': '10' } });
  const a9 = await assets.get('fonts/x.ttf');
  ok(a9.ok && a9.origen === 'cache' && Buffer.from(a9.bytes).toString() === 'v2', 'descarga incompleta (menos bytes que content-length): usa la copia');
  ok(!(await assets.get('../../secreto')).ok && !(await assets.get('otra/x.ttf')).ok, 'rutas fuera de fonts/backgrounds/templates: rechazadas');

  service.stop?.();
  console.log(`\n${pass} OK, ${fail} FALLAS`);
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
