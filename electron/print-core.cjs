// Núcleo de impresión REUSABLE (lo comparten print:pdf de la ventana principal y
// la ventana "Imprimir con PrintLayout" del clic derecho). Aplica la corrección
// de color por IP (best-effort, nunca corrige en silencio sin avisar) y manda las
// hojas al PrintHelper.exe. Soporta tamaño y rotación POR hoja (PDF de tamaños
// mixtos + orientación automática).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const colorStore = require('./color/store.cjs');
const colorPrinters = require('./color/printers.cjs');
const { ColorApplier } = require('./color/apply.cjs');
const { preservarBlanco } = require('./color/lut.cjs');
const { planPrintJobs } = require('./print-plan.cjs');

// Decodifica una dataURL `data:image/png;base64,xxx` a Buffer.
function dataUrlToBuffer(dataUrl) {
  const m = /^data:[^;]+;base64,(.+)$/.exec(dataUrl ?? '');
  if (!m) throw new Error('dataURL invalida (se esperaba base64).');
  return Buffer.from(m[1], 'base64');
}

// Resuelve el aplicador de corrección para una impresora.
// Mismo criterio que tenía print:pdf: solo en impresión silent (showDialog===false),
// sin noColorCorrection, y si esa impresora tiene una calibración ACTIVA en esta PC.
//
// Orden de resolución: PRIMERO la asignación manual por nombre de COLA (y ahí ni
// siquiera miramos la IP: el nombre de cola no cambia, la IP sí), y si la cola no
// está asignada, la IP como siempre.
// Rendimiento: 0 ms si no hay ninguna activa; caché cola→IP si la hay.
// Veces que se le pregunta a PowerShell la IP de una cola si se pasa de tiempo.
const INTENTOS_IDENTIFICAR = 2;
/**
 * Qué calibración le toca a esta impresora, sin construir nada. Es la parte
 * "¿cuál?" de resolveColorApplier, separada para que la pantalla pueda mostrar
 * cuál se va a aplicar antes de imprimir (IPC color:for-device) sin repetir el
 * criterio en dos lados.
 * @returns {Promise<{cal:object|null, ip:string|null, via:string, timedOut:boolean}>}
 */
async function calibracionParaImpresora(deviceName) {
  if (!deviceName || !colorStore.hasAnyActive()) return { cal: null, ip: null, via: '-', timedOut: false };
  const manualRec = colorStore.getManualPrinter()[deviceName];
  if (manualRec) {
    return { cal: colorStore.getActiveForQueue(deviceName), ip: manualRec.ip || null, via: 'cola', timedOut: false };
  }
  const manual = colorStore.getManualIp();
  let ip = colorPrinters.resolveFromCache(deviceName, manual); // ~0 ms
  // El puerto, si el listado lo sabe: dos colas de la misma máquina suelen
  // compartirlo (ver getActiveForIp).
  const enCache = colorPrinters.enCache ? colorPrinters.enCache(deviceName) : { conocida: false, ip: null, port: '' };
  let timedOut = false;
  // Si el listado ya sabe que esa cola no tiene IP (USB, Imprimir en PDF), no
  // se pregunta de nuevo. Si no la conoce, se le pregunta a PowerShell con
  // margen, y una vez más si se pasó de tiempo (M8.5: tarda 600-700 ms en
  // arrancar y con 900 de tope a veces salía sin corrección).
  if (!ip && !enCache.conocida) {
    for (let intento = 0; intento < INTENTOS_IDENTIFICAR; intento++) {
      // eslint-disable-next-line no-await-in-loop
      const r = await colorPrinters.resolveOneQueue(deviceName, manual, colorPrinters.TOPE_UNA_COLA_MS);
      ip = r.ip;
      timedOut = r.timedOut;
      if (!timedOut) break;
    }
  }
  return { cal: ip ? colorStore.getActiveForIp(ip, deviceName, enCache.port) : null, ip, via: 'ip', timedOut };
}

async function resolveColorApplier({ deviceName, showDialog, noColorCorrection, colorCalId }) {
  let applier = null, colorCal = null, colorIp = null, colorVia = '-';
  let colorStatus = { state: 'no-active' };
  const t0 = Date.now();
  try {
    // Elegida A MANO en la ventana de impresión: manda sobre la automática, y
    // vale aunque esa calibración esté desactivada o sea de otra impresora (el
    // usuario sabe lo que está haciendo; para eso la eligió).
    if (showDialog === false && !noColorCorrection && colorCalId) {
      const cal = colorStore.get(colorCalId);
      colorVia = 'elegida';
      if (!cal) {
        colorStatus = { state: 'fallo', reason: 'la corrección de color elegida ya no está en esta PC' };
      } else {
        const S = cal.lutSize || 17;
        if (Array.isArray(cal.lut) && cal.lut.length === S * S * S * 3) {
          applier = new ColorApplier({ V: preservarBlanco(cal.lut, S), S });
          colorCal = cal;
          colorIp = (cal.correctPrinter && cal.correctPrinter.ip) || null;
          colorStatus = { state: 'no-active' }; // lo pisa runPrintJob al aplicar
        } else {
          colorStatus = { state: 'fallo', reason: 'la tabla de la calibración elegida es inválida' };
        }
      }
      return { applier, colorCal, colorIp, colorVia, colorStatus, colorResolveMs: Date.now() - t0 };
    }
    if (showDialog === false && !noColorCorrection && deviceName && colorStore.hasAnyActive()) {
      const r = await calibracionParaImpresora(deviceName);
      const cal = r.cal;
      const timedOut = r.timedOut;
      colorVia = r.via;
      colorIp = r.ip;
      if (cal) {
        const S = cal.lutSize || 17;
        const expected = S * S * S * 3;
        if (Array.isArray(cal.lut) && cal.lut.length === expected) {
          applier = new ColorApplier({ V: preservarBlanco(cal.lut, S), S });
          colorCal = cal;
        } else {
          colorStatus = { state: 'fallo', reason: 'la tabla de la calibración es inválida' };
        }
      } else if (timedOut) {
        colorStatus = { state: 'fallo', reason: 'no se pudo identificar la impresora (IP) a tiempo' };
      } else {
        colorStatus = { state: 'no-corresponde' };
      }
    } else if (showDialog !== false || noColorCorrection) {
      colorStatus = { state: 'no-corresponde' };
    }
  } catch (err) {
    colorStatus = { state: 'fallo', reason: err.message || 'error al resolver la calibración' };
  }
  return { applier, colorCal, colorIp, colorVia, colorStatus, colorResolveMs: Date.now() - t0 };
}

// Imprime un conjunto de hojas.
//   pages: array de items { dataUrl } | { buffer } | { path }  (uno de los tres)
//          + opcionales { wMm, hMm, rot } (tamaño/rotación de ESA hoja).
//   helperExe: ruta a PrintHelper.exe.
//   savedDevmodePath: ruta al DEVMODE guardado de la impresora (o null).
//   devmodeB64: DEVMODE de sesión (prioridad sobre el guardado; no lo pisa).
//   collate: false = "hoja por hoja" (las N copias de cada hoja juntas). Va UN
//          trabajo por hoja, ver print-plan.cjs. Cualquier otro valor = juegos
//          completos en un solo trabajo, como siempre.
//   pageWidthMm/pageHeightMm: tamaño de DIBUJO (ya con el "Ajuste de tamaño de
//          impresión (%)" aplicado, si corresponde).
//   paperWidthMm/paperHeightMm: la hoja REAL, sin el ajuste. Con ella el helper,
//          si la impresora no tiene preferencias guardadas, pide un papel de la
//          lista del driver (A4, SRA3...) en vez de uno a medida (M8.6/m3.8).
//          Opcional: sin ella el helper hace lo de antes.
// Los `path` de entrada NO se borran (los limpia el llamador); sí se borra el tmp
// propio. Devuelve { ok, color, error?, canceled? }.
async function runPrintJob({
  pages, pageWidthMm, pageHeightMm, deviceName, copies, showDialog, docName,
  devmodeB64, noColorCorrection, colorCalId, helperExe, savedDevmodePath, appendDebugLog,
  collate, paperWidthMm, paperHeightMm,
}) {
  const log = typeof appendDebugLog === 'function' ? appendDebugLog : () => {};
  if (!Array.isArray(pages) || pages.length === 0) return { ok: false, error: 'No hay paginas para imprimir.' };
  if (!pageWidthMm || !pageHeightMm) return { ok: false, error: 'Tamano de hoja no definido.' };
  if (!helperExe) return { ok: false, error: 'Falta un archivo de PrintLayout (PrintHelper.exe), que es el que manda las hojas a la impresora. Casi siempre lo borra el antivirus: agregá una exclusión para la carpeta de PrintLayout y volvé a instalarlo.' };

  let { applier, colorCal, colorIp, colorVia, colorStatus, colorResolveMs } =
    await resolveColorApplier({ deviceName, showDialog, noColorCorrection, colorCalId });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printlayout-print-'));
  const pagePaths = [];
  const pageMeta = [];
  const msPerPage = [];

  const toBuf = (pg) => {
    if (pg.buffer) return Buffer.isBuffer(pg.buffer) ? pg.buffer : Buffer.from(pg.buffer);
    if (pg.dataUrl) return dataUrlToBuffer(pg.dataUrl);
    if (pg.path) return fs.readFileSync(pg.path);
    throw new Error('página sin datos');
  };

  // Hoja de origen ya corregida → su archivo corregido. Hace falta para imprimir
  // sin intercalar: ahí la MISMA hoja se repite N veces y corregirla 99 veces
  // tardaría minutos en vez de un segundo.
  const corregidas = new Map();

  try {
    for (let i = 0; i < pages.length; i++) {
      const pg = pages[i];
      pageMeta.push({ wMm: Number(pg.wMm) || 0, hMm: Number(pg.hMm) || 0, rot: Number(pg.rot) || 0 });
      if (applier) {
        const yaHecha = pg.path ? corregidas.get(pg.path) : null;
        if (yaHecha) { pagePaths.push(yaHecha); msPerPage.push(0); continue; }
        const r = await applier.applyPng(toBuf(pg));
        const outP = path.join(tmpDir, `page-${String(i).padStart(3, '0')}.png`);
        fs.writeFileSync(outP, r.buffer);
        if (pg.path) corregidas.set(pg.path, outP);
        pagePaths.push(outP);
        msPerPage.push(r.ms);
        if (!r.ok && colorStatus.state !== 'fallo') colorStatus = { state: 'fallo', reason: r.reason, page: i + 1 };
      } else if (pg.path) {
        // Sin corrección y ya está en disco (rasterizado por GS): pasarlo directo.
        pagePaths.push(pg.path);
      } else {
        const outP = path.join(tmpDir, `page-${String(i).padStart(3, '0')}.png`);
        fs.writeFileSync(outP, toBuf(pg));
        pagePaths.push(outP);
      }
    }
  } catch (err) {
    if (applier) applier.dispose();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    return { ok: false, error: `No se pudieron preparar las hojas: ${err.message}` };
  }
  if (applier) applier.dispose();
  if (applier && colorStatus.state !== 'fallo') colorStatus = { state: 'aplicada' };

  if (colorStatus.state === 'aplicada') {
    log(`[color] OK impresora="${deviceName}" via=${colorVia} ip=${colorIp} cal=${colorCal && colorCal.id} hojas=${pages.length} resolveMs=${colorResolveMs} msPorHoja=[${msPerPage.join(',')}]`);
  } else if (colorStatus.state === 'fallo') {
    log(`[color] FALLO impresora="${deviceName}" via=${colorVia} ip=${colorIp} cal=${colorCal && colorCal.id} motivo="${colorStatus.reason}"${colorStatus.page ? ' hoja=' + colorStatus.page : ''}`);
  }

  // DEVMODE de sesión (prioridad) o el guardado de la impresora.
  let devmodeLine = null;
  if (typeof devmodeB64 === 'string' && devmodeB64) {
    try {
      const dmSession = path.join(tmpDir, 'devmode-sesion.bin');
      fs.writeFileSync(dmSession, Buffer.from(devmodeB64, 'base64'));
      devmodeLine = `DEVMODE_FILE=${dmSession}`;
    } catch (err) { /* seguimos con el default del driver */ }
  } else if (savedDevmodePath && fs.existsSync(savedDevmodePath)) {
    devmodeLine = `DEVMODE_FILE=${savedDevmodePath}`;
  }
  const docBase = (typeof docName === 'string' && docName.trim())
    ? docName.replace(/[\r\n]+/g, ' ').trim()
    : '';

  // Lo que se le dicta al helper para UN trabajo (un subconjunto de hojas).
  const linesFor = (job) => {
    const lines = ['MODE=print'];
    if (deviceName) lines.push(`DEVICE=${deviceName}`);
    lines.push(`COPIES=${job.copies}`);
    lines.push(`SHOW_DIALOG=${showDialog === false ? '0' : '1'}`);
    lines.push(`WIDTH_MM=${pageWidthMm}`);
    lines.push(`HEIGHT_MM=${pageHeightMm}`);
    if (Number(paperWidthMm) > 0 && Number(paperHeightMm) > 0) {
      lines.push(`PAPER_MM=${Number(paperWidthMm)},${Number(paperHeightMm)}`);
    }
    const nombre = [docBase, job.label ? `(${job.label})` : ''].filter(Boolean).join(' ');
    if (nombre) lines.push(`DOC_NAME=${nombre.slice(0, 120)}`);
    if (devmodeLine) lines.push(devmodeLine);
    // Hojas con tamaño/rotación por hoja (PDF mixto / orientación auto).
    for (const i of job.pages) {
      const m = pageMeta[i];
      if (m && m.wMm > 0 && m.hMm > 0) lines.push(`PAGE_MM=${m.wMm},${m.hMm}`);
      if (m && m.rot) lines.push(`PAGE_ROT=${m.rot}`);
      lines.push(`PAGE=${pagePaths[i]}`);
    }
    lines.push('END=1');
    return lines;
  };

  const runHelper = (lines) => new Promise((resolve) => {
    let stdout = '', stderr = '', settled = false;
    const settle = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    let proc;
    try {
      proc = spawn(helperExe, [], { windowsHide: false });
    } catch (err) {
      settle({ ok: false, error: `No se pudo iniciar PrintHelper: ${err.message}` });
      return;
    }
    proc.stdout.on('data', (d) => { stdout += d.toString('utf-8'); });
    proc.stderr.on('data', (d) => { stderr += d.toString('utf-8'); });
    proc.on('error', (err) => settle({ ok: false, error: `PrintHelper fallo: ${err.message}` }));
    proc.on('close', (code) => {
      const result = {};
      for (const ln of stdout.split(/\r?\n/)) {
        const eq = ln.indexOf('=');
        if (eq <= 0) continue;
        result[ln.slice(0, eq)] = ln.slice(eq + 1);
      }
      if (result.OK === '1') settle({ ok: true });
      else if (result.CANCELED === '1' || code === 2) settle({ ok: false, canceled: true });
      else settle({ ok: false, error: result.ERROR || stderr.trim() || `PrintHelper exit ${code}` });
    });
    try {
      proc.stdin.write(lines.join('\n') + '\n', 'utf-8');
      proc.stdin.end();
    } catch (err) {
      settle({ ok: false, error: `No se pudo enviar input al helper: ${err.message}` });
    }
  });

  // Un trabajo (juegos completos) o uno por hoja (hoja por hoja). El pedido de
  // copias va tal cual venía si no es un número válido (el helper usa 1).
  const plan = (typeof copies === 'number' && copies > 0)
    ? planPrintJobs(pagePaths.length, copies, showDialog === false ? collate : true)
    : planPrintJobs(pagePaths.length, 1, true);
  try {
    for (let k = 0; k < plan.length; k++) {
      const r = await runHelper(linesFor(plan[k]));
      if (r.ok) continue;
      if (plan.length === 1) return r.canceled ? r : { ok: false, error: r.error };
      // Hoja por hoja y falló a mitad de camino: decir hasta dónde llegó, porque
      // las hojas anteriores YA están en la impresora.
      const motivo = r.canceled ? 'se canceló' : (r.error || 'error desconocido');
      const antes = k === 0
        ? 'No se mandó ninguna hoja'
        : `Se mandaron las hojas 1 a ${k} de ${plan.length}; desde la ${k + 1} no se mandó`;
      log(`[print] hoja por hoja cortado en ${k + 1}/${plan.length}: ${motivo}`);
      return { ok: false, error: `${antes}: ${motivo}`, sentJobs: k, totalJobs: plan.length };
    }
    return { ok: true, color: colorStatus, jobs: plan.length };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

// Cuántas impresiones se están mandando ahora (ventana principal + "Imprimir
// con PrintLayout"). Lo mira el "Salir" para no cortar una a la mitad (M8.10).
let impresionesEnCurso = 0;
async function runPrintJobContado(args) {
  impresionesEnCurso++;
  try { return await runPrintJob(args); } finally { impresionesEnCurso--; }
}

module.exports = {
  runPrintJob: runPrintJobContado, resolveColorApplier, calibracionParaImpresora, dataUrlToBuffer,
  impresionesEnCurso: () => impresionesEnCurso,
};
