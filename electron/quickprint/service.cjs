// "Imprimir con PrintLayout" desde el clic derecho de Windows (fotos + PDF).
//
// Abre una ventana chica APARTE (no toca la ventana principal ni sus pestañas)
// que imprime por el camino de PrintLayout → así la corrección de color de la
// Ricoh calibrada se aplica sola. Fotos: como "Imprimir imágenes" de Windows.
// PDF: rasterizado con el Ghostscript embebido (no pdf.js — ignora ICC, no
// dibuja algunos degradés y revienta con PDF gigantes).
//
// El main llama a init({deps}) una vez (con las funciones que viven en main.cjs)
// y luego enqueue(files) cada vez que llegan archivos por --imprimir.
'use strict';
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const printCore = require('../print-core.cjs');
const qrcutConfig = require('../qrcut/config-store.cjs');
const { ordenarCopias, trabajosFotosDobleFaz, ordenarHojas } = require('./orden-copias.cjs');
const { topeGsMs, conTope, duracionTexto, avisoTopeRasterizar, TOPE_CONTAR_MS } = require('./gs-tope.cjs');

const PHOTO_EXTS = ['.jpg', '.jpeg', '.png', '.heic', '.heif'];

let deps = null;         // { resolvePrintHelper, devmodeFilePath, ghostscriptBin, GHOSTSCRIPT_DIR, appendDebugLog, isDev }
// Una ventana POR PEDIDO: si mandás a imprimir otro archivo mientras ya tenés
// uno abierto, se abre otra ventana y podés trabajar con las dos. Antes había
// una sola y el archivo nuevo quedaba en una fila detrás del viejo.
const wins = new Set();          // ventanas de impresión abiertas (en orden)
const payloadPorWin = new WeakMap(); // ventana → { photos, pdfs, unsupported }
const MAX_VENTANAS = 8;          // tope: más que esto es llenar la pantalla
let coalesceBuffer = []; // archivos acumulados mientras Explorer los va soltando
let coalesceTimer = null;
// Ráfaga = una misma selección del Explorador llegando en pedazos. Windows
// arranca una copia de PrintLayout POR ARCHIVO (el verbo es "%1"), y cada copia
// tarda lo suyo en avisarle a esta: con 32 fotos los avisos llegan repartidos
// en varios segundos, con huecos más largos que la espera de 250 ms. Antes cada
// hueco abría OTRA ventana (32 fotos → 8 ventanas). Ahora, lo que llega hasta
// RAFAGA_MS después del último archivo se suma a la ventana que ya se abrió.
// Un pedido NUEVO de verdad (otro clic derecho) tarda más que eso en llegar.
const RAFAGA_MS = 4000;
let rafagaMs = RAFAGA_MS;
let rafaga = null;       // { win, inicio, ultimo } del último pedido
let loteEmpezo = 0;      // cuándo llegó el primer archivo del lote en espera
let ultimaLlegada = 0;   // cuándo llegó el último
const allowedPaths = new Set(); // rutas que el renderer puede leer (seguridad)

function ventanasVivas() {
  for (const w of [...wins]) if (!w || w.isDestroyed()) wins.delete(w);
  return [...wins];
}

// ── argv ────────────────────────────────────────────────────────────────────
// Extrae las rutas de archivos existentes que siguen a `--imprimir`. Si no está
// el flag, devuelve []. Acepta rutas sueltas (Explorer con MultiSelectModel=Player
// las pasa todas en una sola invocación) o una por invocación (coalescemos).
function filesFromArgv(argv) {
  const out = [];
  const arr = Array.isArray(argv) ? argv : [];
  const idx = arr.indexOf('--imprimir');
  if (idx < 0) return out;
  for (let i = idx + 1; i < arr.length; i++) {
    const a = arr[i];
    if (typeof a !== 'string' || a.startsWith('--')) continue;
    try { if (fs.existsSync(a)) out.push(a); } catch (_) { /* ruta rara */ }
  }
  return out;
}

function classify(files) {
  const photos = [], pdfs = [], unsupported = [];
  const seen = new Set();
  for (const f of files) {
    if (seen.has(f)) continue;
    seen.add(f);
    const ext = path.extname(f).toLowerCase();
    const item = { path: f, name: path.basename(f) };
    if (PHOTO_EXTS.includes(ext)) photos.push(item);
    else if (ext === '.pdf') pdfs.push(item);
    else unsupported.push(item);
  }
  return { photos, pdfs, unsupported };
}

// ── ventana ───────────────────────────────────────────────────────────────
function boundsFile() {
  return path.join(app.getPath('userData'), 'quickprint-window.json');
}
function loadBounds() {
  try { return JSON.parse(fs.readFileSync(boundsFile(), 'utf-8')); } catch (_) { return null; }
}
function saveBounds(w) {
  try {
    if (!w || w.isDestroyed()) return;
    fs.writeFileSync(boundsFile(), JSON.stringify(w.getBounds()), 'utf-8');
  } catch (_) { /* best-effort */ }
}

// Título con el archivo adentro: con varias ventanas abiertas hay que poder
// distinguirlas en la barra de tareas.
function tituloDe(payload) {
  const p = payload || {};
  const pdfs = p.pdfs || [], fotos = p.photos || [];
  if (pdfs.length === 1 && !fotos.length) return `Imprimir — ${pdfs[0].name}`;
  if (fotos.length === 1 && !pdfs.length) return `Imprimir — ${fotos[0].name}`;
  const partes = [];
  if (fotos.length) partes.push(`${fotos.length} fotos`);
  if (pdfs.length) partes.push(`${pdfs.length} PDF`);
  return partes.length ? `Imprimir — ${partes.join(' + ')}` : 'Imprimir con PrintLayout';
}

function createWindow(payload) {
  const saved = loadBounds();
  // Cascada: si ya hay una ventana abierta, corremos la nueva respecto de ESA
  // (no del tamaño guardado, que la primera vez no existe) para que no queden
  // una justo encima de la otra.
  const vivas = ventanasVivas();
  let x = saved?.x;
  let y = saved?.y;
  if (vivas.length) {
    try {
      const b = vivas[vivas.length - 1].getBounds();
      x = b.x + 28;
      y = b.y + 28;
    } catch (_) { /* si no se puede leer, que la centre Windows */ }
  }
  const win = new BrowserWindow({
    width: saved?.width || 760,
    height: saved?.height || 820,
    x, y,
    minWidth: 560,
    minHeight: 620,
    backgroundColor: '#0b0d10',
    title: tituloDe(payload),
    icon: deps.appIconImage ? deps.appIconImage() : undefined,
    show: false,
    // Ventana INDEPENDIENTE: sin parent, así no arrastra ni bloquea la principal.
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // Tapada o minimizada tiene que seguir preparando las fotos: si no, Chromium la
      // frena a una cada 2 segundos, y al minuto casi la detiene.
      backgroundThrottling: false,
    },
  });
  win.setMenuBarVisibility(false);

  if (deps.isDev) {
    win.loadURL('http://localhost:5174/quickprint.html');
  } else {
    win.loadFile(path.join(__dirname, '..', '..', 'dist', 'quickprint.html'));
  }

  // El <title> de la página pisaría el nuestro: lo dejamos como está para que
  // cada ventana siga mostrando su archivo.
  win.on('page-title-updated', (e) => e.preventDefault());
  payloadPorWin.set(win, payload);
  wins.add(win);
  win.once('ready-to-show', () => { win.show(); win.focus(); });
  win.on('close', () => saveBounds(win));
  win.on('closed', () => { wins.delete(win); });
  return win;
}

function log(msg) {
  try { if (deps && deps.appendDebugLog) deps.appendDebugLog('[quickprint] ' + msg); } catch (_) { /* noop */ }
}

// Le suma archivos a una ventana que ya existe (sin repetir los que ya tiene).
// `traer`: además la trae al frente (cuando el pedido es otro y no hay lugar
// para más ventanas). En una ráfaga NO: la ventana se está abriendo sola.
function sumarAVentana(w, payload, traer) {
  const prev = payloadPorWin.get(w) || { photos: [], pdfs: [], unsupported: [] };
  const ya = new Set([...prev.photos, ...prev.pdfs, ...prev.unsupported].map((f) => f.path));
  const nuevos = (lista) => lista.filter((f) => !ya.has(f.path));
  const extra = { photos: nuevos(payload.photos), pdfs: nuevos(payload.pdfs), unsupported: nuevos(payload.unsupported) };
  const total = {
    photos: [...prev.photos, ...extra.photos],
    pdfs: [...prev.pdfs, ...extra.pdfs],
    unsupported: [...prev.unsupported, ...extra.unsupported],
  };
  payloadPorWin.set(w, total);
  try {
    w.setTitle(tituloDe(total));
    if (traer) {
      if (w.isMinimized()) w.restore();
      w.show();
      w.focus();
    }
    // Si la página todavía no cargó, este aviso se pierde y no pasa nada: al
    // cargar pide get-files y recibe el total. Si llegan los dos, la ventana
    // descarta los repetidos.
    w.webContents.send('quickprint:files-added', extra);
  } catch (_) { /* noop */ }
}

// Abre la ventana (o la actualiza si ya está abierta) con la selección coalescida.
function flushCoalesce() {
  coalesceTimer = null;
  const files = coalesceBuffer.slice();
  coalesceBuffer = [];
  if (files.length === 0) return;
  for (const f of files) allowedPaths.add(f);

  const payload = classify(files);
  const vivas = ventanasVivas();
  const empezo = loteEmpezo;
  const termino = ultimaLlegada;

  // ¿Es la MISMA selección, que Windows todavía está soltando? Entonces va a la
  // ventana que abrió el primer pedazo, no a una nueva.
  if (rafaga && rafaga.win && !rafaga.win.isDestroyed() && empezo - rafaga.ultimo <= rafagaMs) {
    sumarAVentana(rafaga.win, payload, false);
    rafaga.ultimo = termino;
    log(`+${files.length} archivo(s) a la misma ventana (seguían llegando, ${empezo - rafaga.inicio} ms después del primero)`);
    return;
  }

  // Pasado el tope, en vez de tapar la pantalla de ventanas le sumamos los
  // archivos a la última y la traemos al frente (lo que hacía siempre).
  if (vivas.length >= MAX_VENTANAS) {
    const w = vivas[vivas.length - 1];
    sumarAVentana(w, payload, true);
    rafaga = { win: w, inicio: empezo, ultimo: termino };
    log(`${files.length} archivo(s) sumados a la última ventana (tope de ${MAX_VENTANAS})`);
    return;
  }

  const win = createWindow(payload);
  rafaga = { win, inicio: empezo, ultimo: termino };
  log(`ventana nueva con ${files.length} archivo(s)`);
}

function enqueue(files) {
  if (!Array.isArray(files) || files.length === 0) return;
  const ahora = Date.now();
  if (coalesceBuffer.length === 0) loteEmpezo = ahora;
  ultimaLlegada = ahora;
  coalesceBuffer.push(...files);
  // Explorer invoca el verbo una vez POR ARCHIVO. Esperamos un cuarto de
  // segundo de silencio para abrir la ventana con lo que haya llegado; lo que
  // siga llegando de la misma selección se le suma (ver `rafaga`).
  if (coalesceTimer) clearTimeout(coalesceTimer);
  coalesceTimer = setTimeout(flushCoalesce, 250);
}

// Solo para los tests: achicar la espera de la ráfaga.
function _setRafagaMs(ms) { rafagaMs = Number.isFinite(ms) && ms >= 0 ? ms : RAFAGA_MS; }

// ── PrintHelper: pageinfo ────────────────────────────────────────────────────
function getPageInfo(deviceName) {
  return new Promise((resolve) => {
    const helperExe = deps.resolvePrintHelper();
    if (!helperExe) return resolve({ ok: false, error: 'Falta un archivo de PrintLayout (PrintHelper.exe), que es el que manda las hojas a la impresora. Casi siempre lo borra el antivirus: agregá una exclusión para la carpeta de PrintLayout y volvé a instalarlo.' });
    if (!deviceName) return resolve({ ok: false, error: 'Falta la impresora.' });
    const dm = deps.devmodeFilePath(deviceName);
    const lines = ['MODE=pageinfo', `DEVICE=${deviceName}`];
    if (dm && fs.existsSync(dm)) lines.push(`DEVMODE_FILE=${dm}`);
    lines.push('END=1');
    let out = '', err = '';
    let proc;
    try { proc = spawn(helperExe, [], { windowsHide: true }); }
    catch (e) { return resolve({ ok: false, error: e.message }); }
    proc.stdout.on('data', (d) => { out += d.toString('utf-8'); });
    proc.stderr.on('data', (d) => { err += d.toString('utf-8'); });
    proc.on('error', (e) => resolve({ ok: false, error: e.message }));
    proc.on('close', () => {
      const r = {};
      for (const ln of out.split(/\r?\n/)) { const eq = ln.indexOf('='); if (eq > 0) r[ln.slice(0, eq)] = ln.slice(eq + 1); }
      if (r.OK !== '1') return resolve({ ok: false, error: r.ERROR || 'no se pudo leer la impresora' });
      resolve({
        ok: true,
        paperWmm: +r.PAPER_W_MM, paperHmm: +r.PAPER_H_MM,
        printWmm: +r.PRINT_W_MM, printHmm: +r.PRINT_H_MM,
        marginLmm: +r.MARGIN_L_MM, marginTmm: +r.MARGIN_T_MM,
        orientation: r.ORIENTATION || 'portrait',
        duplex: r.DUPLEX === '1',
      });
    });
    try { proc.stdin.write(lines.join('\n') + '\n', 'utf-8'); proc.stdin.end(); }
    catch (e) { resolve({ ok: false, error: e.message }); }
  });
}

// ── Ghostscript: PDF → PNG ──────────────────────────────────────────────────
function gsIncludeArgs() {
  const G = deps.GHOSTSCRIPT_DIR;
  return [
    `-I${path.join(G, 'lib')}`,
    `-I${path.join(G, 'Resource', 'Init')}`,
    `-I${path.join(G, 'Resource')}`,
    `-I${path.join(G, 'iccprofiles')}`,
  ];
}

// Cuenta las páginas de un PDF con Ghostscript (streaming, sin cargar el archivo
// entero en RAM → sirve para el PDF de 2,7 GB). Devuelve 0 si falla.
function getPdfPageCount(inPath) {
  return new Promise((resolve) => {
    const gs = deps.ghostscriptBin();
    if (!gs) return resolve(0);
    // En un string PostScript hay que usar / y escapar ( ) \ (nombres con
    // paréntesis como "Mazo (3 hojas).pdf" romperían el string).
    const psPath = inPath.replace(/\\/g, '/').replace(/[()\\]/g, (m) => '\\' + m);
    const args = ['-q', '-dNODISPLAY', '-dNOSAFER', '-dBATCH', '-dNOPAUSE', '-c',
      `(${psPath}) (r) file runpdfbegin pdfpagecount = quit`];
    let out = '';
    let proc;
    try { proc = spawn(gs, args, { windowsHide: true }); }
    catch (_) { return resolve(0); }
    const tope = conTope(proc, TOPE_CONTAR_MS, () => log(`Ghostscript no terminó de contar las páginas en ${duracionTexto(TOPE_CONTAR_MS)}: se cortó (pid ${proc.pid})`));
    proc.stdout.on('data', (d) => { out += d.toString('utf-8'); });
    proc.on('error', () => { tope.listo(); resolve(0); });
    proc.on('close', () => {
      tope.listo();
      if (tope.vencido()) return resolve(0);
      const m = out.match(/\d+/); resolve(m ? parseInt(m[0], 10) : 0);
    });
  });
}

// Rasteriza un rango CONTIGUO [first,last] en un solo proceso GS. Prefijo por
// rango para no chocar cuando corren varios en paralelo en el mismo dir.
function rasterizeRange(inPath, outDir, dpi, first, last) {
  return new Promise((resolve) => {
    const gs = deps.ghostscriptBin();
    if (!gs) return resolve({ ok: false, error: 'Ghostscript no disponible.', pages: [] });
    const prefix = `r${first}_`;
    const cmyk = path.join(deps.GHOSTSCRIPT_DIR, 'iccprofiles', 'default_cmyk.icc');
    const args = [
      ...gsIncludeArgs(),
      '-sDEVICE=png16m', `-r${dpi}`,
      '-dTextAlphaBits=4', '-dGraphicsAlphaBits=4',
      '-dNOPAUSE', '-dBATCH', '-dQUIET',
      `-dFirstPage=${first}`, `-dLastPage=${last}`,
    ];
    if (fs.existsSync(cmyk)) args.push(`-sDefaultCMYKProfile=${cmyk}`);
    args.push(`-sOutputFile=${path.join(outDir, prefix + '%04d.png')}`, inPath);
    let err = '';
    let proc;
    try { proc = spawn(gs, args, { windowsHide: true }); }
    catch (e) { return resolve({ ok: false, error: e.message, pages: [] }); }
    // Tope proporcional a las páginas de ESTE proceso: si se cuelga, se corta
    // solo él (su PID) y se avisa, en vez de quedar "Preparando…" para siempre.
    const topeMs = topeGsMs(last - first + 1);
    const tope = conTope(proc, topeMs, () => log(`Ghostscript pasó ${duracionTexto(topeMs)} con las páginas ${first}-${last}: se cortó (pid ${proc.pid})`));
    proc.stderr.on('data', (d) => { err += d.toString('utf-8'); });
    proc.on('error', (e) => { tope.listo(); resolve({ ok: false, error: e.message, pages: [] }); });
    proc.on('close', (code) => {
      tope.listo();
      if (tope.vencido()) return resolve({ ok: false, error: avisoTopeRasterizar(first, last, topeMs), pages: [], timedOut: true });
      if (code !== 0) return resolve({ ok: false, error: `Ghostscript salió con código ${code}: ${err.slice(0, 300)}`, pages: [] });
      const pages = [];
      for (let n = first; n <= last; n++) {
        const p = path.join(outDir, prefix + String(n - first + 1).padStart(4, '0') + '.png');
        if (fs.existsSync(p)) pages.push({ pageIndex: n, path: p });
      }
      resolve({ ok: true, pages });
    });
  });
}

// Rasteriza [first,last] en paralelo (núcleos-1, máx 6). Todo o nada: si un
// chunk falla, devuelve error (no imprimir páginas de menos en silencio).
async function rasterizePages(inPath, outDir, dpi, first, last) {
  const total = last - first + 1;
  const N = Math.min(Math.max((os.cpus().length || 2) - 1, 1), 6);
  const chunkSize = Math.ceil(total / N);
  const tasks = [];
  for (let s = first; s <= last; s += chunkSize) {
    tasks.push(rasterizeRange(inPath, outDir, dpi, s, Math.min(s + chunkSize - 1, last)));
  }
  const results = await Promise.all(tasks);
  const bad = results.find((r) => !r.ok);
  if (bad) return { ok: false, error: bad.error, pages: [] };
  const pages = [];
  for (const r of results) pages.push(...r.pages);
  pages.sort((a, b) => a.pageIndex - b.pageIndex);
  if (!pages.length) return { ok: false, error: 'No se rasterizó ninguna página.', pages: [] };
  return { ok: true, pages };
}

// Lee ancho/alto en px de un PNG (IHDR).
function pngSizePx(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(24);
    fs.readSync(fd, buf, 0, 24, 0);
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  } finally { fs.closeSync(fd); }
}

function getPrintScale() {
  try {
    const pct = Number(qrcutConfig.load().printScalePct);
    return (Number.isFinite(pct) && pct >= 90 && pct <= 110) ? pct / 100 : 1;
  } catch (_) { return 1; }
}

// ── impresión ────────────────────────────────────────────────────────────────
// Prefija el nombre de máquina (config Corte QR) al nombre del trabajo, para que
// en la cola de la impresora se vea de qué PC salió (igual que la ventana grande).
function withMachine(docName) {
  try {
    const m = (qrcutConfig.load().machineName || '').trim();
    return m ? `${m} - ${docName}` : docName;
  } catch (_) { return docName; }
}

// Impresión de fotos por STREAMING: el renderer manda cada hoja (PNG) apenas la
// arma; acá se escribe a un dir temporal. Así la memoria queda plana (una hoja a
// la vez) y no viaja un mensaje IPC gigante. Al final, un solo trabajo de impresión.
const photoSessions = new Map(); // id -> { dir, paths[] }
let photoSessionSeq = 0;

function photosBegin() {
  const id = `ps${Date.now().toString(36)}_${photoSessionSeq++}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'printlayout-photos-'));
  photoSessions.set(id, { dir, paths: [] });
  return { ok: true, id };
}
function photosAdd(id, buffer) {
  const s = photoSessions.get(id);
  if (!s) return { ok: false, error: 'sesión inválida' };
  const p = path.join(s.dir, `sheet-${String(s.paths.length).padStart(3, '0')}.png`);
  fs.writeFileSync(p, Buffer.from(buffer));
  s.paths.push(p);
  return { ok: true, index: s.paths.length - 1 };
}

// ordenarHojas (en qué orden salen las hojas de fotos) vive en orden-copias.cjs.

// Si la impresora está en doble faz, los trabajos con las hojas de fotos ya
// emparejadas (null = simple faz o no se pudo saber: como siempre).
async function planDobleFazFotos(paths, order, copies, deviceName) {
  if (!deviceName) return null;
  // Sin la misma hoja dos veces seguidas no hay nada que arreglar: ni se pregunta.
  if (!trabajosFotosDobleFaz(paths, order, copies)) return null;
  let info = null;
  try { info = await getPageInfo(deviceName); } catch (_) { info = null; }
  if (!info || !info.ok || info.duplex !== true) return null;
  return trabajosFotosDobleFaz(paths, order, copies);
}

async function photosPrint(id, { pageWidthMm, pageHeightMm, paperWidthMm, paperHeightMm, deviceName, copies, docName, order, colorCalId, noColorCorrection }) {
  const s = photoSessions.get(id);
  if (!s || !s.paths.length) return { ok: false, error: 'no hay hojas para imprimir' };
  const scale = getPrintScale();
  const mandar = (paths, copias) => printCore.runPrintJob({
    pages: paths.map((p) => ({ path: p })),
    pageWidthMm: pageWidthMm * scale,
    pageHeightMm: pageHeightMm * scale,
    // La hoja real (sin el ajuste %): sin preferencias guardadas el helper pide
    // ese papel de la lista del driver en vez de uno a medida (M8.6).
    paperWidthMm, paperHeightMm,
    deviceName, copies: copias, showDialog: false, docName: withMachine(docName),
    colorCalId, noColorCorrection,
    helperExe: deps.resolvePrintHelper(),
    savedDevmodePath: deviceName ? deps.devmodeFilePath(deviceName) : null,
    appendDebugLog: deps.appendDebugLog,
  });
  try {
    // Tira error si el orden pide una hoja que no se armó: no se imprime nada.
    const plan = ordenarHojas(s.paths, order, copies);
    if (!plan.paths.length) return { ok: false, error: 'no hay hojas para imprimir' };
    // Doble faz (sale del DEVMODE guardado, como en el PDF): que la misma hoja
    // no quede de los dos lados del papel. Ver ordenarHojasDobleFaz.
    const trabajosDobleFaz = await planDobleFazFotos(s.paths, order, copies, deviceName);
    if (!trabajosDobleFaz) return await mandar(plan.paths, plan.copias);
    let res = null;
    let colorFallo = null;
    for (let k = 0; k < trabajosDobleFaz.length; k++) {
      res = await mandar(trabajosDobleFaz[k].paths, trabajosDobleFaz[k].copias);
      if (!res || !res.ok) {
        if (k === 0) return res;
        const motivo = res && res.canceled ? 'se canceló' : ((res && res.error) || 'error desconocido');
        return { ok: false, error: `Se mandaron las hojas de frente y dorso; las que van de un solo lado no se mandaron: ${motivo}` };
      }
      if (!colorFallo && res.color && res.color.state === 'fallo') colorFallo = res.color;
    }
    return colorFallo ? { ...res, color: colorFallo } : res;
  } catch (err) {
    log(`fotos: no se imprimió: ${err.message}`);
    return { ok: false, error: err.message };
  } finally {
    try { fs.rmSync(s.dir, { recursive: true, force: true }); } catch {}
    photoSessions.delete(id);
  }
}
function photosCancel(id) {
  const s = photoSessions.get(id);
  if (s) { try { fs.rmSync(s.dir, { recursive: true, force: true }); } catch {} photoSessions.delete(id); }
  return { ok: true };
}

// sizeMode: 'fit' | 'actual' | 'fitlarge' | 'custom'. orientation: 'auto'|'vertical'|'horizontal'.
// collate (intercalar): true = juegos completos (1,2 · 1,2 · …), que es lo de
// siempre y lo resuelve el driver con COPIES. false = todas las copias de cada
// hoja juntas (1,1,1… y después 2,2,2…); eso lo armamos NOSOTROS repitiendo las
// hojas y mandando COPIES=1, porque cada driver intercala a su manera y así sale
// igual en todas las máquinas. Con doble faz se repite el PAR de páginas (frente
// y dorso), no cada página: ver orden-copias.cjs.

async function printPdf({ path: pdfPath, pages, dpi, sizeMode, scalePct, orientation, deviceName, copies, docName, collate, colorCalId, noColorCorrection }) {
  if (!pdfPath || !allowedPaths.has(pdfPath)) return { ok: false, error: 'Archivo no permitido.' };
  const info = await getPageInfo(deviceName);
  if (!info.ok) return info;
  const count = await getPdfPageCount(pdfPath);
  let wanted = (Array.isArray(pages) && pages.length)
    ? pages.filter((p) => p >= 1 && (!count || p <= count))
    : (count ? Array.from({ length: count }, (_, i) => i + 1) : null);
  if (!wanted || !wanted.length) return { ok: false, error: 'No se pudo determinar las páginas del PDF.' };

  // La doble faz sale del DEVMODE guardado (el mismo que usa la impresión).
  const orden = ordenarCopias(wanted, copies, collate, info.duplex === true);
  wanted = orden.paginas;

  const first = Math.min(...wanted), last = Math.max(...wanted);
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printlayout-gs-'));
  try {
    const rr = await rasterizePages(pdfPath, outDir, dpi || 240, first, last);
    if (!rr.ok) return { ok: false, error: `No se pudo procesar el PDF: ${rr.error}` };
    const byPage = new Map(rr.pages.map((r) => [r.pageIndex, r]));
    const scale = getPrintScale();
    const { printWmm, printHmm } = info;
    const sheetLandscape = printWmm > printHmm;

    // Tamaño/rotación de cada página, calculado una vez aunque se repita.
    const medidas = new Map();
    const hojaDe = (pnum) => {
      if (medidas.has(pnum)) return medidas.get(pnum);
      const r = byPage.get(pnum);
      if (!r) { medidas.set(pnum, null); return null; }
      const dim = pngSizePx(r.path);
      const d = dpi || 240;
      const nativeWmm = dim.w / d * 25.4;
      const nativeHmm = dim.h / d * 25.4;
      const pageLandscape = nativeWmm > nativeHmm;
      let rot = 0;
      if (orientation === 'vertical' && pageLandscape) rot = 90;
      else if (orientation === 'horizontal' && !pageLandscape) rot = 90;
      else if ((orientation || 'auto') === 'auto' && pageLandscape !== sheetLandscape) rot = 90;
      let ewMm = nativeWmm, ehMm = nativeHmm;
      if (rot === 90 || rot === 270) { ewMm = nativeHmm; ehMm = nativeWmm; }

      let twMm, thMm;
      if (sizeMode === 'actual') { twMm = ewMm; thMm = ehMm; }
      else if (sizeMode === 'custom') { const s = (Number(scalePct) || 100) / 100; twMm = ewMm * s; thMm = ehMm * s; }
      else if (sizeMode === 'fitlarge') { const f = Math.min(printWmm / ewMm, printHmm / ehMm, 1); twMm = ewMm * f; thMm = ehMm * f; }
      else { const f = Math.min(printWmm / ewMm, printHmm / ehMm); twMm = ewMm * f; thMm = ehMm * f; } // 'fit'

      const hoja = { path: r.path, wMm: twMm * scale, hMm: thMm * scale, rot };
      medidas.set(pnum, hoja);
      return hoja;
    };

    const trabajos = orden.trabajos
      .map((t) => ({ pages: t.paginas.map(hojaDe).filter(Boolean), copias: t.copias }))
      .filter((t) => t.pages.length);
    if (!trabajos.length) return { ok: false, error: 'No se pudo preparar ninguna página.' };

    // Casi siempre es UN trabajo. Dos solo con doble faz + hoja por hoja +
    // cantidad impar: el segundo es la última página sola (ver orden-copias.cjs).
    // WIDTH_MM/HEIGHT_MM global = fallback; cada página lleva su PAGE_MM real.
    // OJO: el await es OBLIGATORIO — sin await, el finally borraría la carpeta
    // de PNG ANTES de que la impresión los lea (ENOENT).
    let res = null;
    let colorFallo = null; // si algún trabajo salió sin corrección, que se avise
    for (let k = 0; k < trabajos.length; k++) {
      res = await printCore.runPrintJob({
        pages: trabajos[k].pages,
        pageWidthMm: info.paperWmm, pageHeightMm: info.paperHmm,
        // La hoja es la de la impresora (pageinfo): sin preferencias guardadas el
        // helper pide ESE papel y no uno a medida del tamaño de cada página (M8.6).
        paperWidthMm: info.paperWmm, paperHeightMm: info.paperHmm,
        deviceName, copies: trabajos[k].copias, showDialog: false, docName: withMachine(docName),
        colorCalId, noColorCorrection,
        helperExe: deps.resolvePrintHelper(),
        savedDevmodePath: deviceName ? deps.devmodeFilePath(deviceName) : null,
        appendDebugLog: deps.appendDebugLog,
      });
      if (!res || !res.ok) {
        if (k === 0) return res;
        // Lo anterior YA está en la impresora: decir qué faltó.
        const motivo = res && res.canceled ? 'se canceló' : ((res && res.error) || 'error desconocido');
        return { ok: false, error: `Se mandaron las hojas de frente y dorso; la última página (sola) no se mandó: ${motivo}` };
      }
      if (!colorFallo && res.color && res.color.state === 'fallo') colorFallo = res.color;
    }
    return colorFallo ? { ...res, color: colorFallo } : res;
  } finally {
    try { fs.rmSync(outDir, { recursive: true, force: true }); } catch {}
  }
}

// Renderiza UNA página del PDF a dataURL (preview, baja resolución). Cachea el
// renderer; acá solo hacemos una página por llamada.
async function renderPdfPage(pdfPath, pageIndex, dpi) {
  if (!pdfPath || !allowedPaths.has(pdfPath)) return { ok: false, error: 'Archivo no permitido.' };
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printlayout-gsprev-'));
  try {
    const rr = await rasterizeRange(pdfPath, outDir, dpi || 96, pageIndex, pageIndex);
    if (!rr.ok || !rr.pages.length) return { ok: false, error: rr.error || 'no se pudo renderizar la página' };
    const p = rr.pages[0].path;
    const dim = pngSizePx(p);
    const d = dpi || 96;
    const buf = fs.readFileSync(p);
    return {
      ok: true,
      dataUrl: `data:image/png;base64,${buf.toString('base64')}`,
      wMm: dim.w / d * 25.4, hMm: dim.h / d * 25.4,
    };
  } finally {
    try { fs.rmSync(outDir, { recursive: true, force: true }); } catch {}
  }
}

// ── IPC ───────────────────────────────────────────────────────────────────
function registerIpc() {
  // Cada ventana pide LO SUYO: se resuelve por quién manda el mensaje.
  ipcMain.handle('quickprint:get-files', (evt) => {
    const w = BrowserWindow.fromWebContents(evt.sender);
    return (w && payloadPorWin.get(w)) || { photos: [], pdfs: [], unsupported: [] };
  });
  ipcMain.handle('quickprint:read-file', (_evt, filePath) => {
    try {
      if (!filePath || !allowedPaths.has(filePath)) return { ok: false, error: 'archivo no permitido' };
      return { ok: true, bytes: fs.readFileSync(filePath) };
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('quickprint:page-info', (_evt, { deviceName }) => getPageInfo(deviceName));
  ipcMain.handle('quickprint:pdf-info', async (_evt, { path: pdfPath }) => {
    if (!pdfPath || !allowedPaths.has(pdfPath)) return { ok: false, error: 'archivo no permitido' };
    const count = await getPdfPageCount(pdfPath);
    return { ok: true, pageCount: count };
  });
  ipcMain.handle('quickprint:render-pdf-page', (_evt, { path: pdfPath, pageIndex, dpi }) =>
    renderPdfPage(pdfPath, pageIndex, dpi));
  ipcMain.handle('quickprint:photos-begin', () => photosBegin());
  ipcMain.handle('quickprint:photos-add', (_evt, { id, buffer }) => photosAdd(id, buffer));
  ipcMain.handle('quickprint:photos-print', (_evt, { id, ...opts }) => photosPrint(id, opts));
  ipcMain.handle('quickprint:photos-cancel', (_evt, { id }) => photosCancel(id));
  ipcMain.handle('quickprint:print-pdf', (_evt, payload) => printPdf(payload));
  // Cerrar = cerrar LA ventana que lo pidió, no "la" ventana.
  ipcMain.handle('quickprint:close', (evt) => {
    try {
      const w = BrowserWindow.fromWebContents(evt.sender);
      if (w && !w.isDestroyed()) w.close();
    } catch (_) { /* noop */ }
  });
}

function init(d) {
  deps = d;
  registerIpc();
}

module.exports = {
  init, filesFromArgv, enqueue, ordenarCopias, ordenarHojas, _setRafagaMs,
  // Solo para los tests (tope del Ghostscript).
  _rasterizeRange: rasterizeRange, _getPdfPageCount: getPdfPageCount,
};
