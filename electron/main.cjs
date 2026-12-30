const {
  app, BrowserWindow, ipcMain, dialog, shell, Tray, Menu, nativeImage, clipboard,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { autoUpdater } = require('electron-updater');
const potrace = require('potrace');
const templatesStore = require('./templates-store.cjs');
const templatesSync = require('./templates-sync.cjs');
const paperPresetsStore = require('./paper-presets-store.cjs');
const paperPresetsSync = require('./paper-presets-sync.cjs');
const workStatesStore = require('./work-states-store.cjs');
const jobsStore = require('./jobs-store.cjs');
const stickerPdfStore = require('./sticker-pdf-store.cjs');
const openTabsStore = require('./open-tabs-store.cjs');
const { escribirTextoAtomico } = require('./json-safe.cjs');
const { syncPullTemplates, marcarEdicionLocal } = require('./templates-pull.cjs');
const rotulosStore = require('./rotulos-store.cjs');
const rotulosConfig = require('./rotulos-config-store.cjs');
const rotulosCarpeta = require('./rotulos-carpeta.cjs');
const rotulosModelo = require('./rotulos-modelo.cjs');
const intakeService = require('./intake/service.cjs');
const supabase = require('./intake/supabase.cjs');
const publicarWeb = require('./intake/publicar-web.cjs');
const qrCutServer = require('./qrcut/server.cjs');
const { crearEnsureBaseCut } = require('./qrcut/baseCut.cjs');
const qrCutRelay = require('./qrcut/relay.cjs');
const { writePdfSilent, saveDobblePdf, saveRotuloPdf } = require('./intake/save-pdf.cjs');
const { saveTarjetasPdf } = require('./intake/tarjetas.cjs');
const colorStore = require('./color/store.cjs');
const colorPrinters = require('./color/printers.cjs');
const colorSync = require('./color/sync.cjs');
const colorSincronizar = require('./color/sincronizar.cjs');
const { ColorApplier } = require('./color/apply.cjs');
const printCore = require('./print-core.cjs');
const { buscarPrintHelper, MSG_SIN_HELPER } = require('./helper-path.cjs');
const qrcutConfig = require('./qrcut/config-store.cjs');
const quickPrint = require('./quickprint/service.cjs');
const revistaMaker = require('./revistamaker.cjs');
const { correrPsJson } = require('./powershell-utf8.cjs');
const salida = require('./salida.cjs');
const { crearUltimasCarpetas, kindValido } = require('./ultimas-carpetas.cjs');
const { crearElegirArchivos } = require('./elegir-archivos.cjs');
const { crearVectorizar } = require('./vectorizar.cjs');
const { crearImagenIA } = require('./imagenIA.cjs');

// Cada tipo de ventana de elegir/guardar archivo recuerda su ultima carpeta,
// aparte (cargar fotos desde Descargas no mueve donde se guardan los trabajos).
const ultimasCarpetas = crearUltimasCarpetas({
  archivo: () => path.join(app.getPath('userData'), 'ultimas-carpetas.json'),
});
const elegirArchivos = crearElegirArchivos({ carpetas: ultimasCarpetas, dialog });

autoUpdater.autoDownload = true;
autoUpdater.autoInstallOnAppQuit = true;

const isDev = process.env.NODE_ENV === 'development';

// Localizacion de scripts y runtime de Python.
//
// - dev: viven en ../python y ../python-runtime relativo a electron/main.cjs.
// - electron-packager (build "pack"): mismos paths, todo plano en resources/app/.
// - electron-builder + asar (instalador NSIS): van como extraResources y
//   quedan en process.resourcesPath/python y .../python-runtime.
//
// Probamos primero el path adyacente; si no existe, caemos a resourcesPath.
function resolveResourcePath(rel) {
  const candidates = [
    path.join(__dirname, '..', rel),
    path.join(process.resourcesPath || '', rel),
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return candidates[0];
}

const PYTHON_DIR = resolveResourcePath('python');

function resolvePythonBin() {
  if (process.env.PRINTLAYOUT_PYTHON) return process.env.PRINTLAYOUT_PYTHON;
  const embedded = path.join(
    resolveResourcePath('python-runtime'),
    'python.exe',
  );
  if (fs.existsSync(embedded)) return embedded;
  return 'python';
}
const PYTHON_BIN = resolvePythonBin();

// Ghostscript embebido (bundle en ghostscript/, ver scripts/setup-ghostscript.ps1).
// Se usa para "Reparar PDF (para Corel)": re-destila PDFs de Canva (limpia la
// estructura, re-embebe fuentes, saca protecciones) manteniendo vectores/textos
// editables, para que abran en CorelDRAW sin el "archivo bloqueado".
const GHOSTSCRIPT_DIR = resolveResourcePath('ghostscript');
function ghostscriptBin() {
  const exe = path.join(GHOSTSCRIPT_DIR, 'bin', 'gswin64c.exe');
  return fs.existsSync(exe) ? exe : null;
}
function runGhostscriptRepair(inPath, outPath) {
  return new Promise((resolve, reject) => {
    const gs = ghostscriptBin();
    if (!gs) {
      reject(new Error('El motor de PDF (Ghostscript) no está disponible en esta instalación.'));
      return;
    }
    // Rutas de recursos EXPLÍCITAS → GS portable, no depende de una instalación
    // del sistema ni del registro. CompatibilityLevel 1.4 mantiene la
    // transparencia viva (editable); /prepress = máxima calidad.
    const args = [
      `-I${path.join(GHOSTSCRIPT_DIR, 'lib')}`,
      `-I${path.join(GHOSTSCRIPT_DIR, 'Resource', 'Init')}`,
      `-I${path.join(GHOSTSCRIPT_DIR, 'Resource')}`,
      `-I${path.join(GHOSTSCRIPT_DIR, 'iccprofiles')}`,
      '-sDEVICE=pdfwrite',
      '-dCompatibilityLevel=1.4',
      '-dPDFSETTINGS=/prepress',
      '-dDetectDuplicateImages=true',
      '-dNOPAUSE', '-dBATCH', '-dQUIET',
      `-sOutputFile=${outPath}`,
      inPath,
    ];
    let proc;
    try {
      proc = spawn(gs, args, { windowsHide: true });
    } catch (err) {
      reject(err);
      return;
    }
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString('utf-8'); });
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`Ghostscript salió con código ${code}: ${stderr.slice(0, 400)}`));
        return;
      }
      resolve();
    });
  });
}

// Ícono de la app (bandeja + ventana). PNG 32×32 embebido en base64: el proyecto
// no trae archivo de ícono, así el ícono es autocontenido (dev e instalado) y no
// depende de configurar el build.
const APP_ICON_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAZUlEQVR4nO3RMQ4AIAgDQCf/'
  + '/xpf4n90cgUkYDFpEyYTepHWmMrpY66IgRW7INKCE++7CQEFaF8YARARBJQBZOUfAPwEBBA'
  + 'AB2TlHwD8BATAABoiAiCWlwBYTuEdU3kG5LqYeZkNxYpURqvulikAAAAASUVORK5CYII=';
function appIconImage() {
  try {
    const img = nativeImage.createFromDataURL(`data:image/png;base64,${APP_ICON_B64}`);
    return img.isEmpty() ? nativeImage.createEmpty() : img;
  } catch (_) {
    return nativeImage.createEmpty();
  }
}

let mainWindow = null;
let tray = null;
let trayBalloonShown = false;
// app.isQuitting = true SÓLO en un cierre real (menú "Salir" o instalar update).
// La X esconde en la bandeja; este flag hace que el 'close' deje cerrar de verdad.
app.isQuitting = false;

let dirtyTabCount = 0;

// El renderer reporta cuántas tabs tienen cambios sin guardar. Lo usamos al
// SALIR de verdad para avisar (el cierre no depende del renderer).
ipcMain.on('app:dirty-count', (_evt, n) => {
  dirtyTabCount = Math.max(0, Number(n) || 0);
});

// Instancia única: si ya hay una corriendo (en la bandeja) y el operario hace
// doble clic en el acceso directo, esta segunda instancia se cierra y le pide a
// la primera que muestre/enfoque su ventana (no abre una segunda).
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  // Salimos YA, sin eventos. app.quit() no alcanza: es asincrónico, y como esta
  // app sobrevive a window-all-closed (vive en la bandeja), la copia de más
  // llegaba igual a correr su whenReady. El argv ya viajó a la primera
  // instancia adentro de requestSingleInstanceLock(), así que no se pierde nada.
  app.exit(0);
} else {
  // Segunda instancia (doble clic en un .pljob mientras la app ya corre): Windows
  // arranca una copia nueva con el archivo en argv; esa copia no obtiene el lock y
  // avisa a la primera. Enfocamos la ventana y, si venía un .pljob, lo abrimos.
  app.on('second-instance', (_evt, argv) => {
    // "Imprimir con PrintLayout": NO tocamos la ventana principal (ni sus
    // pestañas) — solo abrimos/actualizamos la ventana de impresión aparte.
    const toPrint = quickPrint.filesFromArgv(argv);
    if (toPrint.length) { quickPrint.enqueue(toPrint); return; }
    showMainWindow();
    const p = pljobPathFromArgv(argv);
    // Queda anotado: si alguna vez el doble clic "no hace nada", acá se ve si
    // llegó el aviso y con qué ruta.
    appendDebugLog(`[open] segunda instancia: ${p ? `.pljob="${p}"` : 'sin .pljob'} argv=${JSON.stringify(argv)}`);
    if (p) openJobFileInRenderer(p);
  });
}

// ¿Pidieron arrancar ESCONDIDA en la bandeja? Solo con el argumento --bandeja
// (lo usa el arranque automático de Windows, para que al prender la PC no
// aparezca una ventana). Si la abre una persona (acceso directo, menú Inicio),
// no viene el argumento y la ventana SE MUESTRA: antes arrancaba siempre oculta
// y parecía que "no abría".
function pidioArrancarEnBandeja(argv) {
  return (argv || []).some((a) => typeof a === 'string' && /^--(bandeja|tray|hidden|oculta)$/i.test(a));
}

// Muestra la ventana apenas tenga algo para pintar (sin el fogonazo de una
// ventana vacía). Si por lo que sea ese aviso no llega, se muestra igual.
function showMainWindowWhenReady() {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  let hecho = false;
  const mostrar = () => {
    if (hecho) return;
    hecho = true;
    if (mainWindow === win) showMainWindow();
  };
  win.once('ready-to-show', mostrar);
  setTimeout(mostrar, 5000);
}

// Muestra/enfoca la ventana principal (desde el tray, el segundo-instance, etc.).
function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// Busca en los argumentos de línea de comando una ruta a un archivo .pljob que
// exista. Windows pasa el archivo así cuando el usuario hace doble clic en un
// .pljob asociado a la app (o "Abrir con → PrintLayout").
function pljobPathFromArgv(argv) {
  try {
    for (const a of argv || []) {
      if (typeof a === 'string' && /\.pljob$/i.test(a) && fs.existsSync(a)) return a;
    }
  } catch (_) { /* argv raro: ignoramos */ }
  return null;
}

// Le pide al renderer que abra un .pljob desde su ruta (doble clic en el archivo).
// Muestra la ventana (el usuario quiere VER el trabajo, no que quede en bandeja) y
// espera a que el renderer termine de cargar si todavía está arrancando.
function openJobFileInRenderer(filePath) {
  if (!filePath) return;
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  showMainWindow();
  const send = () => { try { win.webContents.send('open-pljob-file', filePath); } catch (_) {} };
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send);
  else send();
}

// ¿Hay un corte, el portero o una impresión en curso? Si hay, pregunta (con la
// ventana a la vista). true = seguir con la salida. Ver salida.cjs.
function confirmarSiHayTrabajoEnCurso(accion) {
  let enCurso = [];
  try {
    enCurso = salida.trabajosEnCurso({ qr: qrCutServer.getStatus(), impresiones: printCore.impresionesEnCurso() });
  } catch (_) { enCurso = []; }
  if (!enCurso.length) return true;
  appendDebugLog(`[salir] ${accion} con trabajo en curso: ${enCurso.join(' | ')}`);
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  if (win) showMainWindow();
  const opciones = salida.cartelEnCurso(enCurso, accion);
  const choice = win ? dialog.showMessageBoxSync(win, opciones) : dialog.showMessageBoxSync(opciones);
  return choice === 0;
}

// Antes de cerrar: que el renderer guarde YA lo que tenía esperando los 800 ms
// del auto-guardado (pestañas y su trabajo). Con tope: si no contesta, se sale igual.
async function guardarPendienteAntesDeSalir() {
  const r = await salida.pedirGuardadoYEsperar(mainWindow, 3000);
  if (r !== 'listo') appendDebugLog(`[salir] guardado pendiente: ${r}`);
}

let saliendo = false;

// Cierre REAL (menú "Salir"). Avisa si hay algo en curso (corte, portero,
// impresión) y si hay cambios sin guardar (que igual se auto-guardan y
// restauran al reabrir). Cancelar → sigue viva en la bandeja.
async function quitApp() {
  if (saliendo) return;
  if (!confirmarSiHayTrabajoEnCurso('salir')) return;
  if (dirtyTabCount > 0 && mainWindow && !mainWindow.isDestroyed()) {
    showMainWindow();
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'warning',
      buttons: ['Salir', 'Cancelar'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
      title: 'Cambios sin guardar',
      message: `Hay ${dirtyTabCount} trabajo${dirtyTabCount === 1 ? '' : 's'} con cambios sin guardar.`,
      detail: 'Se guardan automáticamente y se restauran al reabrir la app.',
    });
    if (choice !== 0) return; // Cancelar → no salir
  }
  saliendo = true;
  try { await guardarPendienteAntesDeSalir(); } catch (_) { /* se sale igual */ }
  app.isQuitting = true;
  app.quit();
}

// Ícono en la bandeja del sistema. Clic (o doble clic) → mostrar la ventana.
// Menú contextual → Abrir / Salir. Si crear la bandeja falla, NO dejamos la app
// inaccesible (oculta sin ícono): mostramos la ventana como fallback.
function createTray() {
  if (tray) return;
  try {
    tray = new Tray(appIconImage());
    tray.setToolTip('PrintLayout');
    const menu = Menu.buildFromTemplate([
      { label: 'Abrir PrintLayout', click: () => showMainWindow() },
      { type: 'separator' },
      { label: 'Salir', click: () => quitApp() },
    ]);
    tray.setContextMenu(menu);
    tray.on('click', () => showMainWindow());
    tray.on('double-click', () => showMainWindow());
  } catch (err) {
    console.error('No se pudo crear el ícono de bandeja:', err);
    tray = null;
    showMainWindow();
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    backgroundColor: '#0b0d10',
    title: 'PrintLayout',
    icon: appIconImage(),
    // Se crea OCULTA y la muestra whenReady (salvo que hayan pedido --bandeja o
    // sea "Imprimir con PrintLayout"). El renderer igual se carga, así el trabajo
    // de fondo (intake de fotos, server QR) corre con la ventana oculta.
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // Que Chromium NO frene los timers del renderer cuando la ventana está
      // oculta: el armado de pedidos del intake corre en el renderer y tiene que
      // funcionar a pleno aunque no se vea la ventana.
      backgroundThrottling: false,
    },
  });
  const win = mainWindow;

  // La X ESCONDE en la bandeja, no cierra. Solo cierra de verdad cuando
  // app.isQuitting = true (menú "Salir" o instalar update). Así el trabajo de
  // fondo sigue corriendo y el instalador puede cerrar la app sin depender del
  // renderer (el flag hace que el 'close' no se cancele).
  win.on('close', (e) => {
    if (app.isQuitting) return;
    e.preventDefault();
    win.hide();
    // La primera vez, avisamos dónde quedó (globo de la bandeja).
    if (!trayBalloonShown) {
      trayBalloonShown = true;
      try {
        tray?.displayBalloon({
          title: 'PrintLayout sigue corriendo',
          content: 'Quedó en la bandeja (al lado del reloj). Clic en el ícono para volver a abrirla.',
        });
      } catch (_) { /* el globo no está soportado en este SO */ }
    }
  });

  win.on('closed', () => { mainWindow = null; });

  if (isDev) {
    win.loadURL('http://localhost:5174');
    win.webContents.openDevTools({ mode: 'detach' });
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  // Conveniencia para probar localmente: con PRINTLAYOUT_DEV_SHOW=1 la ventana se
  // abre al arrancar (en producción la app arranca oculta en la bandeja). No
  // afecta al build normal instalado.
  if (process.env.PRINTLAYOUT_DEV_SHOW) {
    win.once('ready-to-show', () => { win.show(); win.focus(); });
  }
}

function runPython(scriptName, { args = [], stdin = null } = {}) {
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(PYTHON_DIR, scriptName);
    if (!fs.existsSync(scriptPath)) {
      reject(new Error(`No se encontró el script: ${scriptPath}`));
      return;
    }
    const proc = spawn(PYTHON_BIN, [scriptPath, ...args], {
      cwd: PYTHON_DIR,
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d) => { stdout += d.toString('utf-8'); });
    proc.stderr.on('data', (d) => { stderr += d.toString('utf-8'); });
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`Python salió con código ${code}: ${stderr || stdout}`));
        return;
      }
      resolve({ stdout, stderr });
    });

    if (stdin !== null) {
      proc.stdin.write(stdin);
      proc.stdin.end();
    }
  });
}

// Registro de diagnóstico (temporal) para cazar bugs de uso intermitentes
// (p.ej. pestañas que se vacían al abrir un .pljob). Escribe líneas con hora a
// userData/state-debug.log. Fire-and-forget (send, no invoke) para no frenar la
// UI. Rota el archivo si pasa ~4MB. QUITAR cuando se encuentre la causa raíz.
const DEBUG_LOG_PATH = path.join(app.getPath('userData'), 'state-debug.log');
function appendDebugLog(msg) {
  try {
    try {
      const st = fs.statSync(DEBUG_LOG_PATH);
      if (st.size > 4 * 1024 * 1024) {
        // Conservar la cola (lo más reciente) y descartar el principio.
        const buf = fs.readFileSync(DEBUG_LOG_PATH);
        fs.writeFileSync(DEBUG_LOG_PATH, buf.subarray(buf.length - 1024 * 1024));
      }
    } catch (_) { /* archivo nuevo */ }
    fs.appendFileSync(DEBUG_LOG_PATH, `${new Date().toISOString()} ${msg}\n`);
  } catch (_) { /* best-effort */ }
}
ipcMain.on('debug:log', (_evt, msg) => appendDebugLog(msg));

require('./clipboard.cjs').registerClipboard({ ipcMain, clipboard, nativeImage });
ipcMain.handle('templates:list', () => templatesStore.list());
// Guardar desde la pantalla = cambio de esta PC: localEditedAt avisa al sync que
// no pise esta copia con la compartida mientras no se comparta (templates-pull.cjs).
ipcMain.handle('templates:save', (_evt, template) => templatesStore.save(marcarEdicionLocal(template)));
ipcMain.handle('templates:delete', (_evt, id) => templatesStore.remove(id));

// Trabajo en curso por plantilla (auto-save). Cada plantilla tiene su propio
// archivo JSON, asi guardar uno no toca a los demas.
ipcMain.handle('work-states:list', () => workStatesStore.list());
ipcMain.handle('work-states:load', (_evt, templateId) => workStatesStore.load(templateId));
ipcMain.handle('work-states:save', (_evt, { templateId, state }) =>
  workStatesStore.save(templateId, state),
);
ipcMain.handle('work-states:delete', (_evt, templateId) => workStatesStore.remove(templateId));

// Trabajos guardados (jobs). Cada job es un archivo JSON auto-contenido con
// plantilla + imagenes + asignaciones, en userData/jobs/.
ipcMain.handle('jobs:list', () => jobsStore.listLight());
ipcMain.handle('jobs:load', (_evt, id) => jobsStore.load(id));
ipcMain.handle('jobs:save', (_evt, payload) => {
  try {
    return { ok: true, job: jobsStore.save(payload) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('jobs:delete', (_evt, id) => jobsStore.remove(id));

// Ventana de elegir archivos para CARGAR (reemplaza la de las <input
// type="file"> de la pantalla, que no acepta carpeta inicial). Devuelve la
// lista (nombre, tipo, fecha) sin los bytes; la pantalla los pide de a uno con
// files:read. Ver electron/elegir-archivos.cjs y src/lib/ventanaArchivos.js.
ipcMain.handle('files:pick', async (evt, { kind, filtros, multiple, titulo } = {}) => {
  try {
    const win = BrowserWindow.fromWebContents(evt.sender);
    return await elegirArchivos.elegir(win, { kind: kindValido(kind, 'cargar'), filtros, multiple: !!multiple, titulo });
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('files:read', (_evt, ruta) => elegirArchivos.leer(ruta));

// Guardar trabajo a un archivo .pljob elegido por el usuario via showSaveDialog.
// El payload va tal cual + savedAt. El archivo es un JSON con todo embebido,
// auto-contenido (igual que el formato de jobs internos).
// Diálogo "Guardar trabajo como…": devuelve la ruta elegida o null si se canceló.
// Abre en la carpeta del archivo que ya tiene la pestaña (archivoActual) o, si
// no está guardado, en la última carpeta donde se guardó un trabajo.
async function elegirRutaGuardarTrabajo(defaultName, archivoActual) {
  const win = BrowserWindow.getFocusedWindow();
  const safe = String(defaultName || 'trabajo').replace(/[<>:"/\\|?*]/g, '_');
  const result = await ultimasCarpetas.guardar(dialog, win, 'guardar-trabajo', {
    title: 'Guardar trabajo como…',
    filters: [
      { name: 'PrintLayout Job', extensions: ['pljob', 'json'] },
      { name: 'Todos los archivos', extensions: ['*'] },
    ],
  }, { nombre: `${safe}.pljob`, archivoActual });
  if (result.canceled || !result.filePath) return null;
  return result.filePath;
}

// Solo elegir DÓNDE guardar (sin escribir). La pantalla revisa que ese archivo
// no esté abierto en otra pestaña y recién ahí lo escribe con jobs:save-to-path
// (antes jobs:save-as escribía directo y podía pisar el .pljob de otra pestaña).
ipcMain.handle('jobs:pick-save-path', async (_evt, { defaultName, currentPath } = {}) => {
  try {
    const filePath = await elegirRutaGuardarTrabajo(defaultName, currentPath);
    if (!filePath) return { canceled: true };
    return { ok: true, path: filePath };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('jobs:save-as', async (_evt, { payload, defaultName, currentPath }) => {
  try {
    const filePath = await elegirRutaGuardarTrabajo(defaultName, currentPath);
    if (!filePath) {
      return { canceled: true };
    }
    const result = { filePath };
    // PDF de stickers: el archivo que se lleva a otra PC va con el PDF adentro.
    const body = { ...stickerPdfStore.embedInJob(payload), savedAt: new Date().toISOString() };
    // Si el usuario escribió "carpeta\archivo" (o eligió una carpeta que aún no
    // existe), la creamos nosotros. Así puede armar la carpeta desde el campo
    // "Nombre" sin usar el botón "Nueva carpeta" del diálogo de Windows, que a
    // veces se traba con "carpeta en uso" (lo bloquea el antivirus al crearla).
    // Atómico (.tmp + renombre): si ya existía ese archivo y algo falla a mitad
    // (corte de luz, disco lleno), el anterior queda entero (auditoría M4.11).
    escribirTextoAtomico(result.filePath, JSON.stringify(body));
    return { ok: true, path: result.filePath };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Abrir un .pljob desde el filesystem: file picker + lectura del JSON.
// El archivo es el mismo formato que jobs:save-as (payload + savedAt).
ipcMain.handle('jobs:open-from-file', async () => {
  try {
    const win = BrowserWindow.getFocusedWindow();
    const result = await ultimasCarpetas.abrir(dialog, win, 'abrir-trabajo', {
      title: 'Abrir trabajo…',
      properties: ['openFile'],
      filters: [
        { name: 'PrintLayout Job', extensions: ['pljob', 'json'] },
        { name: 'Todos los archivos', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths?.[0]) {
      return { canceled: true };
    }
    const filePath = result.filePaths[0];
    const raw = fs.readFileSync(filePath, 'utf-8');
    const job = stickerPdfStore.extractFromJob(JSON.parse(raw));
    return { ok: true, path: filePath, job };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Lee un .pljob desde un path conocido (sin pasar por el dialog). Util para
// "abrir reciente" o cuando el path ya esta resuelto.
ipcMain.handle('jobs:load-from-path', async (_evt, { path: filePath }) => {
  try {
    if (!filePath) return { ok: false, error: 'path vacio' };
    const raw = fs.readFileSync(filePath, 'utf-8');
    const job = stickerPdfStore.extractFromJob(JSON.parse(raw));
    return { ok: true, path: filePath, job };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Importar mazo Dobble: abre el JSON `recta-dobble-deck` y, si es modo 'assets',
// resuelve cada ref de simbolo a dataUrl leyendo los archivos al lado del JSON
// (o en una subcarpeta assets/). Devuelve la receta lista para renderizar inline.
function mimeDeExt(p) {
  const ext = String(p || '').toLowerCase().split('.').pop();
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'svg') return 'image/svg+xml';
  if (ext === 'gif') return 'image/gif';
  return 'image/png';
}
function leerAssetDataUrl(dir, ref) {
  const candidatos = [
    path.join(dir, ref),
    path.join(dir, 'assets', ref),
    path.join(dir, 'simbolos', ref),
  ];
  for (const c of candidatos) {
    try {
      if (fs.existsSync(c)) {
        const buf = fs.readFileSync(c);
        return `data:${mimeDeExt(c)};base64,${buf.toString('base64')}`;
      }
    } catch (_) { /* probar siguiente */ }
  }
  return null;
}
ipcMain.handle('dobble:import-recipe', async () => {
  try {
    const win = BrowserWindow.getFocusedWindow();
    const result = await ultimasCarpetas.abrir(dialog, win, 'dobble-mazo', {
      title: 'Importar mazo Dobble (recta-dobble-deck.json)…',
      properties: ['openFile'],
      filters: [
        { name: 'Mazo Dobble', extensions: ['json', 'recta-dobble-deck'] },
        { name: 'Todos los archivos', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths?.[0]) return { canceled: true };
    const filePath = result.filePaths[0];
    const dir = path.dirname(filePath);
    const receta = JSON.parse(fs.readFileSync(filePath, 'utf-8'));

    // Resolver assets → dataUrl (si la receta vino en modo 'assets').
    if (receta && receta.modo === 'assets' && Array.isArray(receta.simbolos)) {
      const faltan = [];
      receta.simbolos = receta.simbolos.map((s, i) => {
        if (s && s.dataUrl) return s; // ya inline
        const ref = s && (s.ref ?? s.url ?? s.v);
        if (!ref) { faltan.push(`simbolo ${i} (sin ref)`); return s; }
        const dataUrl = leerAssetDataUrl(dir, ref);
        if (!dataUrl) { faltan.push(String(ref)); return s; }
        return { tipo: 'img', dataUrl };
      });
      receta.modo = 'inline';
      if (faltan.length) {
        return { ok: false, error: `No se encontraron assets: ${faltan.slice(0, 8).join(', ')}${faltan.length > 8 ? '…' : ''}` };
      }
    }
    return { ok: true, path: filePath, receta };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Sobreescribe un job en un path conocido (Ctrl+S despues de un Save As).
ipcMain.handle('jobs:save-to-path', async (_evt, { path: filePath, payload }) => {
  try {
    if (!filePath) return { ok: false, error: 'path vacio' };
    // Crear la carpeta destino si no existe (p. ej. la subcarpeta "Pedidos" del
    // modo de entrega en carpeta del intake) — lo hace escribirTextoAtomico.
    const body = { ...stickerPdfStore.embedInJob(payload), savedAt: new Date().toISOString() };
    const json = JSON.stringify(body);
    // Atómico (auditoría M4.11): antes se truncaba el .pljob y después se
    // escribía; un corte a mitad dejaba el archivo vacío o cortado. Ahora se
    // escribe al lado (.tmp), se VERIFICA el tamaño (una escritura truncada por
    // disco lleno dejaría un .pljob corrupto que se daría por entregado y las
    // fotos originales se borrarían a los N días) y recién ahí se reemplaza.
    let actual;
    try {
      actual = escribirTextoAtomico(filePath, json);
    } catch (err) {
      return { ok: false, error: err.message };
    }
    return { ok: true, path: filePath, bytes: actual };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Tabs abiertas: persistimos la lista para restaurarlas al reabrir la app.
// El state del editor (images/assignments) se persiste aparte via work-states,
// indexado por el template id sintetico de cada tab.
ipcMain.handle('open-tabs:load', () => openTabsStore.load());
ipcMain.handle('open-tabs:save', (_evt, payload) => {
  try {
    return openTabsStore.save(payload);
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Sync de plantillas con GitHub.
// templates:sync-pull => pulla manifest + plantillas nuevas/cambiadas. Sobrescribe
//   las locales que esten marcadas como compartidas. Devuelve resumen.
// templates:share => sube una plantilla local al repo y la marca como sharedAt.
// templates:can-share => true si el build tiene token configurado.
ipcMain.handle('templates:can-share', () => templatesSync.hasToken());

ipcMain.handle('templates:sync-pull', async () => {
  // La logica vive en templates-pull.cjs (probada sin red). No borra nunca una
  // plantilla propia de esta PC por tener el mismo nombre (auditoria M4.9).
  try {
    return await syncPullTemplates({
      listRemote: () => templatesSync.listRemote(),
      pullTemplate: (id) => templatesSync.pullTemplate(id),
      store: templatesStore,
      hashTemplateContent: templatesSync.hashTemplateContent,
    });
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('templates:share', async (_evt, template) => {
  try {
    if (!templatesSync.hasToken()) {
      return { ok: false, error: 'Token no configurado en este build.' };
    }
    const r = await templatesSync.pushTemplate(template);
    if (!r.ok) return r;
    // Marcar la plantilla local como compartida.
    const updated = templatesStore.save({
      ...template,
      sharedAt: r.updatedAt,
      sharedHash: r.hash,
      // Ya compartida: no le quedan cambios sin compartir.
      localEditedAt: undefined, // (no queda en el disco)
    });
    return { ok: true, template: updated };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// templates:delete-shared => borra una plantilla del repo compartido (todas las
// PCs) y tambien de esta PC. Requiere token. Las otras PCs la pierden en su
// proximo sync (el pull propaga la ausencia del manifest).
ipcMain.handle('templates:delete-shared', async (_evt, id) => {
  try {
    if (!templatesSync.hasToken()) {
      return { ok: false, error: 'Esta PC no puede borrar plantillas compartidas (sin permiso de escritura).' };
    }
    const r = await templatesSync.deleteTemplate(id);
    if (!r.ok) return r;
    // Sacar tambien la copia local de esta PC.
    templatesStore.remove(id);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Paper presets: store local CRUD.
ipcMain.handle('paper-presets:list', () => paperPresetsStore.list());
ipcMain.handle('paper-presets:save', (_evt, preset) => paperPresetsStore.save(preset));
ipcMain.handle('paper-presets:delete', (_evt, id) => paperPresetsStore.remove(id));

// Sync con GitHub (mismo repo que plantillas, archivo paper-presets.json).
ipcMain.handle('paper-presets:can-sync', () => paperPresetsSync.hasToken());

ipcMain.handle('paper-presets:sync-pull', async () => {
  try {
    const remote = await paperPresetsSync.listRemote();
    const local = paperPresetsStore.list();
    const localById = new Map(local.map((p) => [p.id, p]));

    const added = [];
    const updated = [];
    const errors = [];

    for (const entry of remote) {
      const localP = localById.get(entry.id);
      // Si ya existe local con mismo hash, no hacer nada.
      if (localP && localP.sharedHash === entry.hash) continue;
      try {
        const merged = {
          id: entry.id,
          label: entry.label,
          w: Number(entry.w),
          h: Number(entry.h),
          sharedAt: entry.updatedAt,
          sharedHash: entry.hash,
        };
        const saved = paperPresetsStore.save(merged);
        if (localP) updated.push({ id: saved.id, label: saved.label });
        else added.push({ id: saved.id, label: saved.label });
      } catch (err) {
        errors.push({ id: entry.id, label: entry.label, error: err.message });
      }
    }

    // No borramos locales que no esten en remote: el usuario puede tener presets
    // privados que nunca subio. La conciliacion final es responsabilidad del push.

    return { ok: true, added, updated, errors };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('paper-presets:sync-push', async () => {
  try {
    if (!paperPresetsSync.hasToken()) {
      return { ok: false, error: 'Token no configurado en este build.' };
    }
    const local = paperPresetsStore.list();
    const r = await paperPresetsSync.pushAll(local);
    if (!r.ok) return r;
    // Marcar cada local con sharedAt + sharedHash segun lo que subio el sync.
    const byId = new Map(r.entries.map((e) => [e.id, e]));
    for (const p of local) {
      const e = byId.get(p.id);
      if (!e) continue;
      paperPresetsStore.save({
        ...p,
        sharedAt: e.updatedAt,
        sharedHash: e.hash,
      });
    }
    return { ok: true, count: r.count };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('templates:parse-pdf', async (_evt, payload) => {
  // payload = { bytes, doubleSided, tags }
  const bytes = payload?.bytes ?? payload; // backward compat
  const doubleSided = !!payload?.doubleSided;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printlayout-pdf-'));
  const tmpPdf = path.join(tmpDir, 'template.pdf');
  try {
    fs.writeFileSync(tmpPdf, Buffer.from(bytes));
    const args = [tmpPdf];
    // Plancha de tags (frente, dorso, recuadros de logo, corte): otro reparto de
    // páginas, lo resuelve el mismo parser con --tags.
    if (payload?.tags) args.push('--tags');
    else if (doubleSided) args.push('--double-sided');
    const { stdout } = await runPython('parse_template.py', { args });
    let parsed;
    try {
      parsed = JSON.parse(stdout.trim());
    } catch (e) {
      return { ok: false, error: `Salida inválida del parser: ${e.message}` };
    }
    return parsed;
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
});

// PDF de stickers del cliente: por cada hoja, su tamaño y las líneas de corte que
// el cliente haya dibujado (contornos de solo trazo). No modifica el PDF.
ipcMain.handle('stickers:store-pdf', (_evt, payload) => {
  try {
    const bytes = payload?.bytes ?? payload;
    return { ok: true, id: stickerPdfStore.store(Buffer.from(bytes)) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('stickers:load-pdf', (_evt, id) => {
  try {
    return stickerPdfStore.read(id);
  } catch {
    return null;
  }
});
// Lee el PDF ya guardado (por id): tamaño de cada hoja + líneas de corte del cliente.
ipcMain.handle('stickers:parse-pdf', async (_evt, payload) => {
  try {
    const file = stickerPdfStore.pathOf(payload?.id);
    if (!file || !fs.existsSync(file)) return { ok: false, error: 'No se encuentra el PDF.' };
    const { stdout } = await runPython('parse_sticker_pdf.py', { args: [file] });
    try {
      return JSON.parse(stdout.trim());
    } catch (e) {
      return { ok: false, error: `Salida inválida del lector: ${e.message}` };
    }
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Extrae imagenes raster embebidas de un PDF. Las deja en un dir temporal
// y devuelve metadata + thumbs. El renderer despues pide los bytes con
// pdf:read-extracted-image y limpia con pdf:cleanup-extracted.
ipcMain.handle('pdf:extract-images', async (_evt, payload) => {
  const bytes = payload?.bytes ?? payload;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printlayout-extract-'));
  const tmpPdf = path.join(tmpDir, 'source.pdf');
  const outDir = path.join(tmpDir, 'images');
  try {
    fs.writeFileSync(tmpPdf, Buffer.from(bytes));
    fs.mkdirSync(outDir);
    const { stdout } = await runPython('extract_pdf_images.py', { args: [tmpPdf, outDir] });
    let parsed;
    try {
      parsed = JSON.parse(stdout.trim());
    } catch (e) {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
      return { ok: false, error: `Salida invalida del extractor: ${e.message}` };
    }
    if (!parsed.ok) {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
      return parsed;
    }
    parsed.tmpDir = tmpDir;
    return parsed;
  } catch (err) {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    return { ok: false, error: err.message };
  }
});

// Renderiza las PIEZAS de un PDF: cada imagen embebida se rinde recortando su
// region de la pagina, asi el resultado incluye lo que este ENCIMA (mascaras de
// transparencia, texto/logos vectoriales). Resuelve el caso "tira de stickers
// donde las imagenes embebidas salen en blanco" (el fondo es un raster y la
// mascara/diseno va aparte). Misma metadata que extract para reusar el flujo.
ipcMain.handle('pdf:render-regions', async (_evt, payload) => {
  const bytes = payload?.bytes ?? payload;
  const dpi = Number(payload?.dpi) || 300;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printlayout-regions-'));
  const tmpPdf = path.join(tmpDir, 'source.pdf');
  const outDir = path.join(tmpDir, 'images');
  try {
    fs.writeFileSync(tmpPdf, Buffer.from(bytes));
    fs.mkdirSync(outDir);
    const { stdout } = await runPython('render_pdf_regions.py', { args: [tmpPdf, outDir, String(dpi)] });
    let parsed;
    try {
      parsed = JSON.parse(stdout.trim());
    } catch (e) {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
      return { ok: false, error: `Salida invalida del renderizador: ${e.message}` };
    }
    if (!parsed.ok) {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
      return parsed;
    }
    parsed.tmpDir = tmpDir;
    return parsed;
  } catch (err) {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    return { ok: false, error: err.message };
  }
});

// PDF "armado" (hoja de Corel o Canva con varias tarjetas): dónde está cada
// pieza, para traerlas sueltas a la hoja en blanco. Solo lee: no dibuja nada
// (las imágenes las dibuja el renderer con pdf.js).
ipcMain.handle('pdf:split-pieces', async (_evt, payload) => {
  const bytes = payload?.bytes ?? payload;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printlayout-piezas-'));
  const tmpPdf = path.join(tmpDir, 'source.pdf');
  try {
    fs.writeFileSync(tmpPdf, Buffer.from(bytes));
    const { stdout } = await runPython('split_pdf_pieces.py', { args: [tmpPdf] });
    try {
      return JSON.parse(stdout.trim());
    } catch (e) {
      return { ok: false, error: `Salida inválida del lector de piezas: ${e.message}` };
    }
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
});

// PDF protegido con contraseña de DUEÑO (se abre sin clave pero con
// restricciones): pdf-lib no lo puede usar y la hoja saldría sin el diseño. Se
// arma UNA copia sin la protección (python/unlock_pdf.py) y la app trabaja con
// esa copia. El archivo del cliente no se toca (se trabaja en una carpeta
// temporal). Si pide clave para abrirse: { ok:false, code:'NEEDS_PASSWORD' }.
ipcMain.handle('pdf:unlock', async (_evt, payload) => {
  const bytes = payload?.bytes ?? payload;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printlayout-destrabar-'));
  const tmpIn = path.join(tmpDir, 'source.pdf');
  const tmpOut = path.join(tmpDir, 'destrabado.pdf');
  try {
    fs.writeFileSync(tmpIn, Buffer.from(bytes));
    const { stdout } = await runPython('unlock_pdf.py', { args: [tmpIn, tmpOut] });
    let res;
    try {
      res = JSON.parse(stdout.trim());
    } catch (e) {
      return { ok: false, error: `Salida inválida al destrabar el PDF: ${e.message}` };
    }
    if (res?.ok && res.unlocked) {
      if (!fs.existsSync(tmpOut)) return { ok: false, error: 'No se pudo escribir la copia destrabada.' };
      return { ok: true, unlocked: true, bytes: fs.readFileSync(tmpOut) };
    }
    return res;
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
});

ipcMain.handle('pdf:read-extracted-image', async (_evt, payload) => {
  try {
    const filePath = payload?.path;
    if (!filePath) return { ok: false, error: 'path requerido' };
    // Exigir separador: startsWith(root) a secas dejaría pasar una carpeta
    // hermana como "<tmp>-otra". Aceptar solo el root o algo dentro de él
    // (mismo patrón que intake/service.cjs readFile).
    const root = path.resolve(os.tmpdir());
    const resolved = path.resolve(filePath);
    if (resolved !== root && !resolved.startsWith(root + path.sep)) {
      return { ok: false, error: 'path fuera de tmpdir' };
    }
    const buf = fs.readFileSync(resolved);
    return { ok: true, bytes: buf };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('pdf:cleanup-extracted', async (_evt, payload) => {
  try {
    const dir = payload?.tmpDir;
    if (!dir) return { ok: false };
    const root = path.resolve(os.tmpdir());
    const resolved = path.resolve(dir);
    if (resolved !== root && !resolved.startsWith(root + path.sep)) return { ok: false };
    fs.rmSync(resolved, { recursive: true, force: true });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ---------------------------------------------------------------------------
// Rotulos escolares — Fase 1 (CARGAR): tipografias + modelos.
// Solo carga y cataloga; la generacion (texto auto-ajustado, plancha, corte, QR)
// va en una orden posterior.
// ---------------------------------------------------------------------------
let _fontkit;
function getFontkit() {
  if (_fontkit === undefined) {
    try { _fontkit = require('fontkit'); } catch (_) { _fontkit = null; }
  }
  return _fontkit;
}

// Sellos escolares: galería, tipografías, sugeridos y su publicación (sellos/ipc.cjs).
require('./sellos/ipc.cjs').registrar({
  ipcMain, dialog, ultimasCarpetas, supabase,
  ventana: () => BrowserWindow.getFocusedWindow(),
  rotulosCompartida: () => rotulosConfig.load().rotulosSharedDir,
  localBase: path.join(app.getPath('userData'), 'sellos'),
  memoria: path.join(app.getPath('userData'), 'sellos-memoria.json'),
  config: () => intakeService.getConfig(),
  anotador: () => anotadorWeb(),
});

ipcMain.handle('rotulos:fonts-list', () => rotulosStore.listFonts());

// Las dos listas de Rótulos y cómo están: si no se pudieron leer, lo dice (no es lo mismo
// que "no hay nada"); si salieron de la copia anterior, también.
ipcMain.handle('rotulos:listas', () => {
  try { return { ok: true, ...rotulosStore.listas() }; } catch (err) { return { ok: false, error: err.message }; }
});
ipcMain.handle('rotulos:listas-confirmar', () => {
  try { return { ok: true, hechas: rotulosStore.darPorBuenas() }; } catch (err) { return { ok: false, error: err.message }; }
});

// Nombre, categoría y palabras de búsqueda de los modelos (contrato §16.8).
const nombresCsv = require('./nombres-csv.cjs');
ipcMain.handle('rotulos:nombres-elegir', async () => {
  try {
    return { ok: true, ...(await nombresCsv.elegirArchivo({ ultimasCarpetas, dialog, ventana: BrowserWindow.getFocusedWindow(), clave: 'nombres-csv' })) };
  } catch (err) { return { ok: false, error: err.message }; }
});
ipcMain.handle('rotulos:nombres-guardar', async (_evt, { cambios, copia = false } = {}) => {
  try {
    const reglas = await nombresCsv.cargarReglas();
    rotulosStore.comprobarLista('modelos');
    const copiaEn = copia ? rotulosCarpeta.respaldarIndice(rotulosStore.rotulosDir(), new Date(), 'nombres') : null;
    if (copia && !copiaEn) throw new Error('No se pudo guardar la copia de antes. No se cambió nada.');
    return { ...rotulosStore.nombrarModelos(Array.isArray(cambios) ? cambios : [], reglas), copia: copiaEn };
  } catch (err) { return { ok: false, error: err.message }; }
});

// Tipografías instaladas en Windows (texto en la etiqueta). La lista se guarda
// en userData para no releer cientos de archivos en cada arranque.
const systemFonts = require('./system-fonts.cjs');
ipcMain.handle('fonts:list-system', async () => {
  try {
    const fk = getFontkit();
    if (!fk) return { ok: false, error: 'No se pudo cargar el lector de tipografías.' };
    const fuentes = await systemFonts.listSystemFonts({
      fontkit: fk,
      cacheFile: path.join(app.getPath('userData'), 'system-fonts.json'),
    });
    return { ok: true, fuentes };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('fonts:read-system', (_evt, id) => {
  try {
    return systemFonts.readSystemFont(id);
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Elige una fuente .ttf/.otf, la valida con fontkit, la copia a userData y la
// registra. Devuelve la familia detectada para mostrarla en la lista.
ipcMain.handle('rotulos:font-add', async () => {
  try {
    const win = BrowserWindow.getFocusedWindow();
    const pick = await ultimasCarpetas.abrir(dialog, win, 'tipografia', {
      title: 'Elegir tipografía (.ttf / .otf)',
      properties: ['openFile'],
      filters: [
        { name: 'Fuentes', extensions: ['ttf', 'otf', 'ttc'] },
        { name: 'Todos los archivos', extensions: ['*'] },
      ],
    });
    if (pick.canceled || !pick.filePaths?.[0]) return { canceled: true };
    const srcPath = pick.filePaths[0];
    const ext = (path.extname(srcPath).slice(1).toLowerCase()) || 'ttf';

    // Validar + extraer familia.
    let familia = path.basename(srcPath, path.extname(srcPath));
    const fk = getFontkit();
    if (fk) {
      let font;
      try {
        font = fk.openSync(srcPath);
      } catch (err) {
        return { ok: false, error: `El archivo no es una fuente válida: ${err.message}` };
      }
      const f = font && font.fonts ? font.fonts[0] : font; // .ttc -> coleccion
      familia = (f && (f.familyName || f.fullName || f.postscriptName)) || familia;
    }

    // Avisa que se publica y lo que el archivo diga de su licencia. No bloquea.
    const { hallazgosDeArchivo, avisoDeTipografia } = require('./licencia-fuente.cjs');
    const hallazgos = hallazgosDeArchivo(srcPath);
    const resp = await dialog.showMessageBox(win, {
      type: hallazgos.length ? 'warning' : 'info', title: 'Agregar tipografía', message: avisoDeTipografia(familia, hallazgos, 'de rótulos'),
      buttons: ['Agregar', 'Cancelar'], defaultId: hallazgos.length ? 1 : 0, cancelId: 1, noLink: true,
    });
    if (resp.response !== 0) return { canceled: true };

    rotulosStore.comprobarLista('tipografías');
    rotulosStore.ensureDirs();
    const id = rotulosStore.generateId('font');
    const destPath = path.join(rotulosStore.fontsDir(), `${id}.${ext}`);
    fs.copyFileSync(srcPath, destPath);
    const entry = rotulosStore.addFont({ id, familia, archivo: destPath, ext });
    return { ok: true, font: entry };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('rotulos:font-remove', (_evt, id) => {
  try {
    // PORTABILIDAD: borra reconstruyendo la ruta desde fontsDir() (no del
    // 'archivo' absoluto guardado, que en otra PC no existe), con guarda.
    // Primero de la lista; si eso falla no se borra el archivo.
    const font = rotulosStore.listFonts().find((f) => f.id === id);
    const r = rotulosStore.removeFont(id);
    if (font) {
      const ext = (font.ext || 'ttf').toLowerCase();
      const root = path.resolve(rotulosStore.rotulosDir());
      const resolved = path.resolve(path.join(rotulosStore.fontsDir(), `${id}.${ext}`));
      if (resolved.startsWith(root + path.sep)) {
        try { fs.rmSync(resolved, { force: true }); } catch (_) { /* best-effort */ }
      }
    }
    return r;
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ¿La web ofrece esta tipografía? (antes de borrarla de la PC) Solo lee.
ipcMain.handle('rotulos:font-en-la-web', async (_evt, id) => {
  try {
    const cfg = intakeService.getConfig();
    if (!cfg?.supabaseUrl || !cfg?.serviceKey) return { ok: true, sinWeb: true, publicada: false, otras: 0 };
    return { ok: true, ...(await publicarWeb.fuenteEnLaWeb({ supabase, cfg, id })) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('rotulos:font-apagar-web', async (_evt, id) => {
  try {
    return { ok: true, ...(await publicarWeb.apagarFuente({ supabase, cfg: intakeService.getConfig(), id })) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Los artes del catálogo que faltan o están rotos (van a "Para revisar").
ipcMain.handle('rotulos:artes-mal', async () => {
  try {
    return { ok: true, artes: await rotulosModelo.artesConProblema(rotulosStore.listModels(), rotulosStore.modelDir) };
  } catch (err) {
    return { ok: false, error: err.message, artes: [] };
  }
});

ipcMain.handle('rotulos:models-list', () => rotulosStore.listModels());

// Guarda el modelo: escribe las imágenes (dataURL -> archivo full-res) al catálogo
// y persiste la entrada con la caja de texto dibujada a mano (mm, relativa al
// rótulo). Un modelo = 3 imágenes sueltas (grande/intermedio/chico), NO PDF. En
// edición, reescribe el directorio del modelo desde cero.
// Escribe un archivo reintentando ante bloqueos TRANSITORIOS (EPERM/EBUSY/EACCES),
// típicos cuando la carpeta está en OneDrive/Escritorio, la escanea un antivirus o
// el archivo quedó abierto en un visor. Espera incremental entre intentos.
async function writeFileRetry(filePath, data, tries = 6) {
  for (let i = 0; i < tries; i++) {
    try {
      fs.writeFileSync(filePath, data);
      return;
    } catch (err) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(err.code) || i === tries - 1) throw err;
      await new Promise((r) => setTimeout(r, 120 * (i + 1)));
    }
  }
}

ipcMain.handle('rotulos:model-save', async (_evt, payload) => {
  try {
    const { id: reqId, nombre, thumb, sizes, arteIncluyeRecuadro } = payload || {};
    if (!sizes || Object.keys(sizes).length === 0) {
      return { ok: false, error: 'Subí al menos una imagen para guardar el modelo.' };
    }
    rotulosStore.comprobarLista('modelos'); // antes de pisar ningún dibujo
    rotulosStore.ensureDirs();
    const id = reqId || rotulosStore.generateId('rot');
    const dir = rotulosStore.modelDir(id);
    // Sobrescribir EN EL LUGAR (no borrar+recrear la carpeta). En Windows el
    // borrado es ASÍNCRONO: si borrás un archivo/carpeta y enseguida escribís uno
    // con el MISMO nombre, el SO todavía lo tiene en "borrado pendiente" y tira
    // EPERM. Eso pasaba SOLO al EDITAR (los artes ya existen); al crear un modelo
    // nuevo la carpeta no existe y no hay carrera. Por eso: mkdir si falta,
    // writeFile PISA el archivo existente (truncate, sin recrear la entrada de
    // directorio) y al final se podan los artes viejos que ya no correspondan.
    // (rotulos-modelo.cjs: escribe cada tamaño —o conserva el que no cambia—,
    // anota su marca "el arte ya trae el recuadro" y lo que se sabe de la
    // detección, y poda los artes viejos que ya no van.)
    const previo = reqId ? (rotulosStore.listModels().find((m) => m.id === reqId) || null) : null;
    const { savedSizes } = await rotulosModelo.escribirTamanos({
      dir, sizes, previo, escribir: writeFileRetry, aBuffer: dataUrlToBuffer,
    });
    if (Object.keys(savedSizes).length === 0) {
      return { ok: false, error: 'No se pudo leer ninguna imagen del modelo.' };
    }

    const model = rotulosStore.saveModel({
      id,
      nombre: nombre || 'Modelo',
      arteIncluyeRecuadro: !!arteIncluyeRecuadro,
      thumb: thumb || null,
      sizes: savedSizes,
    });
    return { ok: true, model };
  } catch (err) {
    const locked = ['EPERM', 'EBUSY', 'EACCES'].includes(err.code);
    const arch = err.path ? path.basename(err.path) : 'la imagen';
    const msg = locked
      ? `No se pudo guardar ${arch}: el archivo está bloqueado (abierto en otro programa, o sincronizándose por OneDrive/antivirus). Cerrá la imagen si la tenés abierta y probá de nuevo. Si sigue, conviene mover el catálogo de rótulos a una carpeta que NO esté en OneDrive/Escritorio.`
      : err.message;
    return { ok: false, error: msg };
  }
});

ipcMain.handle('rotulos:model-remove', (_evt, id) => {
  try {
    const dir = rotulosStore.modelDir(id);
    const root = path.resolve(rotulosStore.modelsDir());
    const resolved = path.resolve(dir);
    const r = rotulosStore.removeModel(id); // primero de la lista: si falla, los dibujos quedan
    if (resolved.startsWith(root + path.sep)) {
      try { fs.rmSync(resolved, { recursive: true, force: true }); } catch (_) { /* noop */ }
    }
    return r;
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// --- "Cargar carpeta": muchos modelos de una vez (rotulos-carpeta.cjs) ---
// La carpeta que eligió el operador y las imágenes que se listaron de ella: la
// pantalla solo puede pedir leer ESAS (no un archivo cualquiera del disco).
let carpetaDeModelos = null; // { carpeta, permitidas:Set<rel> }

// Elegir la carpeta y listar sus imágenes agrupadas por modelo (número) y tamaño.
ipcMain.handle('rotulos:carpeta-elegir', async () => {
  try {
    const win = BrowserWindow.getFocusedWindow();
    const r = await ultimasCarpetas.abrir(dialog, win, 'carpeta-modelos-rotulos', {
      title: 'Carpeta con las imágenes de los modelos (ej: "12 grande.png")',
      properties: ['openDirectory'],
    });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { canceled: true };
    const listado = rotulosCarpeta.listarCarpeta(r.filePaths[0]);
    carpetaDeModelos = { carpeta: listado.carpeta, permitidas: rotulosCarpeta.rutasListadas(listado) };
    return { ok: true, ...listado };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Una imagen de la carpeta listada, como dataURL.
ipcMain.handle('rotulos:carpeta-leer', (_evt, rel) => {
  try {
    const r = rotulosCarpeta.leerImagen(carpetaDeModelos?.carpeta, carpetaDeModelos?.permitidas, String(rel || ''));
    return { ok: true, ...r };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Copia de resguardo de los modelos antes de reemplazar el catálogo.
ipcMain.handle('rotulos:models-respaldar', () => {
  try {
    rotulosStore.comprobarLista('modelos');
    const r = rotulosCarpeta.respaldarModelos(rotulosStore.rotulosDir());
    return { ok: true, carpeta: r?.carpeta || null, modelos: r?.modelos || 0 };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Anotar datos en tamaños de modelos sin tocar sus artes: la marca por tamaño,
// lo que se sabe de la detección ("Para revisar") o un recuadro traído de un
// respaldo. Con `copia`, antes se guarda una copia de la lista de modelos.
ipcMain.handle('rotulos:models-anotar', (_evt, { cambios, copia = false } = {}) => {
  try {
    const lista = Array.isArray(cambios) ? cambios : [];
    if (lista.length === 0) return { ok: true, tocados: 0 };
    rotulosStore.comprobarLista('modelos');
    const copiaEn = copia ? rotulosCarpeta.respaldarIndice(rotulosStore.rotulosDir()) : null;
    const r = rotulosStore.anotarModelos(lista);
    return { ok: true, tocados: r.tocados, copia: copiaEn };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Los respaldos de modelos que hay (<catálogo>/respaldos/modelos-<fecha>-<hora>).
ipcMain.handle('rotulos:respaldos-listar', () => {
  try {
    return { ok: true, respaldos: rotulosCarpeta.listarRespaldos(rotulosStore.rotulosDir()) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Los modelos de un respaldo (su lista), para comparar con el catálogo de hoy.
ipcMain.handle('rotulos:respaldo-leer', (_evt, nombre) => {
  try {
    return { ok: true, modelos: rotulosCarpeta.leerRespaldo(rotulosStore.rotulosDir(), nombre) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Qué pasaría al volver a una copia de la lista (para decirlo antes). No escribe.
ipcMain.handle('rotulos:respaldo-mirar', (_evt, nombre) => {
  try {
    if (!rotulosCarpeta.esCopiaDeLista(nombre)) return { ok: true, vistos: [], otroArte: [] };
    if (rotulosCarpeta.esCopiaDeNombres(nombre)) return { ok: true, ...rotulosCarpeta.restaurarNombres(rotulosStore.rotulosDir(), nombre, { simular: true }) };
    return { ok: true, ...rotulosCarpeta.restaurarCopiaDeLista(rotulosStore.rotulosDir(), nombre, { simular: true }) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Volver a poner un respaldo: el catálogo queda como estaba ese día (antes se
// guarda una copia del de hoy).
ipcMain.handle('rotulos:respaldo-restaurar', (_evt, nombre) => {
  try {
    rotulosStore.ensureDirs();
    const restaurar = rotulosCarpeta.esCopiaDeNombres(nombre) ? rotulosCarpeta.restaurarNombres : rotulosCarpeta.esCopiaDeLista(nombre) ? rotulosCarpeta.restaurarCopiaDeLista : rotulosCarpeta.restaurarRespaldo;
    const r = restaurar(rotulosStore.rotulosDir(), nombre, {
      escribirIndice: (lista) => rotulosStore.reemplazarModelos(lista),
    });
    return { ok: true, ...r };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Orden del catálogo (y de la web): primero estos ids, en este orden.
ipcMain.handle('rotulos:models-ordenar', (_evt, ids) => {
  try {
    return rotulosStore.reorderModels(Array.isArray(ids) ? ids : []);
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Lee un arte ya guardado como dataURL (para el preview del listado y la edición).
// PORTABILIDAD: recibe { modelId, arteFile } y RECONSTRUYE la ruta desde la base
// actual (rotulosDir), así el modelo es portable entre PC (la ruta absoluta
// guardada por otra PC no existe acá). Acepta un string absoluto como legacy.
ipcMain.handle('rotulos:read-image', (_evt, arg) => {
  try {
    const root = path.resolve(rotulosStore.rotulosDir());
    let resolved;
    if (arg && typeof arg === 'object' && arg.modelId && arg.arteFile) {
      resolved = path.resolve(path.join(rotulosStore.modelDir(arg.modelId), arg.arteFile));
    } else if (typeof arg === 'string' && arg) {
      resolved = path.resolve(arg); // legacy: ruta absoluta
    } else {
      return { ok: false, error: 'parámetros inválidos' };
    }
    if (!resolved.startsWith(root + path.sep)) {
      return { ok: false, error: 'path fuera de rótulos' };
    }
    const buf = fs.readFileSync(resolved);
    const ext = path.extname(resolved).slice(1).toLowerCase();
    const mime = (ext === 'jpg' || ext === 'jpeg') ? 'image/jpeg' : 'image/png';
    return { ok: true, dataUrl: `data:${mime};base64,${buf.toString('base64')}` };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Lee los bytes de una tipografía (dataURL). PORTABILIDAD: RECONSTRUYE la ruta
// desde fontsDir() + <id>.<ext> (no usa el 'archivo' absoluto guardado, que en
// otra PC no existe). Mantiene la guarda de estar dentro de rotulosDir().
ipcMain.handle('rotulos:read-font', (_evt, id) => {
  try {
    const font = rotulosStore.listFonts().find((f) => f.id === id);
    if (!font) return { ok: false, error: 'Fuente no encontrada.' };
    const ext = (font.ext || 'ttf').toLowerCase();
    const root = path.resolve(rotulosStore.rotulosDir());
    const resolved = path.resolve(path.join(rotulosStore.fontsDir(), `${id}.${ext}`));
    if (!resolved.startsWith(root + path.sep)) {
      return { ok: false, error: 'path fuera de rótulos' };
    }
    if (!fs.existsSync(resolved)) return { ok: false, error: 'Fuente no encontrada.' };
    const buf = fs.readFileSync(resolved);
    const mime = ext === 'otf' ? 'font/otf' : 'font/ttf';
    return { ok: true, dataUrl: `data:${mime};base64,${buf.toString('base64')}`, ext };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// --- Config del catálogo de rótulos (carpeta compartida) ---
ipcMain.handle('rotulos:get-config', () => rotulosConfig.load());
ipcMain.handle('rotulos:set-config', (_evt, patch) => {
  try {
    return { ok: true, config: rotulosConfig.save(patch) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('rotulos:choose-dir', async () => {
  try {
    const win = BrowserWindow.getFocusedWindow();
    const r = await ultimasCarpetas.abrir(dialog, win, 'carpeta-rotulos', {
      title: 'Carpeta compartida del catálogo de rótulos',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { canceled: true };
    return { ok: true, path: r.filePaths[0] };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// El registro de lo que ESTA PC subió a la web (uno por PC, en userData): qué
// archivos subió esta app y, de los que las tablas dejaron de nombrar, desde
// cuándo. La publicación borra solo los de este registro, y recién pasado un
// día (ver publicar-web.cjs).
const anotadorWeb = () => publicarWeb.crearAnotador(path.join(app.getPath('userData'), 'web-archivos-viejos.json'));

// Publica el catálogo de modelos a la web (Supabase: tabla modelos_rotulos +
// bucket público rotulos-modelos, y tipografías). Reusa la config Supabase del
// intake. TODO en main: la service key NUNCA sale al renderer ni se loguea.
// El trabajo está en intake/publicar-web.cjs: sube con caché de un año y con la
// huella del contenido en el nombre (lo que no cambió no se vuelve a subir) y
// después cambia la tabla. No corta si un modelo falla: sigue y reporta.
// `opts.apagar` = ids de los modelos que el operador confirmó apagar en la web
// (los que mostró 'rotulos:web-comparar').
ipcMain.handle('rotulos:publish-web', async (_evt, opts) => {
  try {
    const cfg = intakeService.getConfig();
    if (!cfg?.supabaseUrl || !cfg?.serviceKey) {
      return { ok: false, error: 'Configurá Supabase (URL + service key) en el panel de entrada de pedidos.' };
    }
    const apagar = Array.isArray(opts?.apagar) ? opts.apagar.map(String) : [];
    const apagarFuentes = Array.isArray(opts?.apagarFuentes) ? opts.apagarFuentes.map(String) : [];
    // Apagar "muchos" de una vez: solo si la pantalla lo confirmó aparte.
    const confirmaMuchos = opts?.confirmaMuchos === true;
    const result = await publicarWeb.publicarRotulos({ supabase, cfg, store: rotulosStore, anotador: anotadorWeb(), apagar, apagarFuentes, confirmaMuchos });
    return { ok: true, ...result };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Antes de publicar: qué modelos tiene ACTIVOS la web que el catálogo de esta
// PC no tiene (son los que la publicación apaga si el operador confirma). Solo
// lee.
ipcMain.handle('rotulos:web-comparar', async () => {
  try {
    const cfg = intakeService.getConfig();
    if (!cfg?.supabaseUrl || !cfg?.serviceKey) {
      return { ok: false, error: 'Configurá Supabase (URL + service key) en el panel de entrada de pedidos.' };
    }
    return { ok: true, ...(await publicarWeb.compararConLaWeb({ supabase, cfg, store: rotulosStore })) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Pedidos de rótulos de la web SIN ARMAR que usan alguno de esos modelos: para
// avisar antes de borrar o reemplazar un modelo. Solo lee. Una PC sin la web
// configurada no tiene pedidos que cuidar (`sinWeb`).
ipcMain.handle('rotulos:pedidos-sin-armar', async (_evt, ids) => {
  try {
    const cfg = intakeService.getConfig();
    if (!cfg?.supabaseUrl || !cfg?.serviceKey) return { ok: true, sinWeb: true, pedidos: [] };
    const pedidos = await publicarWeb.pedidosSinArmar({ supabase, cfg, ids: Array.isArray(ids) ? ids : [] });
    return { ok: true, sinWeb: false, pedidos };
  } catch (err) {
    return { ok: false, error: err.message, pedidos: [] };
  }
});

// Publica un mazo Dobble a la web /busca2 de una: guarda el PDF ya armado en un
// lugar estable (userData/busca2-mazos/<id>.pdf), lo registra en el mapa
// mazo_id→PDF (para que el exportador automático de pedidos lo copie), sube la
// preview al bucket público `mazos-busca2` (con caché de un año y la huella del
// contenido en el nombre: <id>-<huella>.png) y hace upsert de la ficha en la
// tabla `mazos_busca2`; si había una imagen anterior, queda un día más y la
// borra la limpieza de una publicación posterior. TODO en
// main: la service key NUNCA sale al renderer ni se loguea. Idempotente.
ipcMain.handle('busca2:publish-mazo', async (_evt, payload = {}) => {
  try {
    const { id, nombre, descripcion, orden, pdfBytes, previewDataUrl } = payload;
    const mazoId = String(id || '').trim();
    const name = String(nombre || '').trim();
    if (!mazoId) return { ok: false, error: 'Falta el identificador del mazo.' };
    if (!name) return { ok: false, error: 'El nombre es obligatorio.' };
    if (!pdfBytes) return { ok: false, error: 'No hay PDF del mazo para guardar.' };
    if (!previewDataUrl) return { ok: false, error: 'No hay imagen de preview del mazo.' };

    const cfg = intakeService.getConfig();
    if (!cfg?.supabaseUrl || !cfg?.serviceKey) {
      return { ok: false, error: 'Configurá Supabase (URL + service key) en el panel de entrada de pedidos.' };
    }

    // 1) Guardar el PDF en una ubicación estable + registrar mazo_id → PDF.
    const pdfPath = path.join(app.getPath('userData'), 'busca2-mazos', `${mazoId}.pdf`);
    writePdfSilent(pdfPath, Buffer.from(pdfBytes));
    intakeService.setConfig({
      dobbleMazoPdfMap: { ...(cfg.dobbleMazoPdfMap || {}), [mazoId]: pdfPath },
    });

    // 2) y 3) La preview al bucket público (caché largo, nombre con huella) y
    // después la ficha del catálogo; al final se borra la preview anterior.
    // precio_id null → la web usa armado-31.
    const ordenNum = Number.isFinite(Number(orden)) ? Math.floor(Number(orden)) : 0;
    const fila = {
      id: mazoId,
      nombre: name,
      // La columna descripcion es NOT NULL → vacío = '' (nunca null).
      descripcion: (descripcion && String(descripcion).trim()) || '',
      precio_id: null,
      activo: true,
      orden: ordenNum,
    };
    const { previewUrl, limpieza } = await publicarWeb.publicarMazo({
      supabase, cfg, fila, buf: dataUrlToBuffer(previewDataUrl), anotador: anotadorWeb(),
    });

    // aviso = la limpieza de imágenes viejas no pudo borrar (se dice en pantalla).
    return { ok: true, previewUrl, pdfPath, id: mazoId, aviso: limpieza?.aviso || '' };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Lista las fichas de mazos publicadas en /busca2 (para el panel de gestión).
ipcMain.handle('busca2:list-mazos', async () => {
  try {
    const cfg = intakeService.getConfig();
    if (!cfg?.supabaseUrl || !cfg?.serviceKey) {
      return { ok: false, error: 'Configurá Supabase (URL + service key) en el panel de entrada de pedidos.' };
    }
    const mazos = await supabase.listMazosBusca2(cfg);
    // sinCache = imágenes publicadas a la vieja (cada visita las baja enteras).
    return { ok: true, mazos, sinCache: publicarWeb.mazosSinCache(mazos) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Pasa a caché largo las imágenes de mazos ya publicadas a la vieja (botón del
// panel "Mazos publicados"). No corre solo.
ipcMain.handle('busca2:renovar-cache', async () => {
  try {
    const cfg = intakeService.getConfig();
    if (!cfg?.supabaseUrl || !cfg?.serviceKey) {
      return { ok: false, error: 'Configurá Supabase (URL + service key) en el panel de entrada de pedidos.' };
    }
    const result = await publicarWeb.renovarMazos({ supabase, cfg, anotador: anotadorWeb() });
    return { ok: true, ...result };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Edita campos de una ficha (nombre, descripción, orden, activo). No toca el PDF
// ni la preview.
ipcMain.handle('busca2:update-mazo', async (_evt, { id, fields } = {}) => {
  try {
    const mazoId = String(id || '').trim();
    if (!mazoId) return { ok: false, error: 'Falta el identificador del mazo.' };
    const cfg = intakeService.getConfig();
    if (!cfg?.supabaseUrl || !cfg?.serviceKey) {
      return { ok: false, error: 'Configurá Supabase (URL + service key) en el panel de entrada de pedidos.' };
    }
    // Solo campos editables; descripcion NUNCA null (columna NOT NULL).
    const out = {};
    if (typeof fields?.nombre === 'string') out.nombre = fields.nombre.trim();
    if (fields?.descripcion != null) out.descripcion = String(fields.descripcion).trim();
    if (fields?.orden != null && Number.isFinite(Number(fields.orden))) out.orden = Math.floor(Number(fields.orden));
    if (typeof fields?.activo === 'boolean') out.activo = fields.activo;
    if (Object.keys(out).length === 0) return { ok: false, error: 'No hay cambios para guardar.' };
    if (out.nombre === '') return { ok: false, error: 'El nombre no puede quedar vacío.' };
    await supabase.patchMazoBusca2(cfg, mazoId, out);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Borra una ficha de /busca2: saca la fila de la tabla y limpia el registro
// mazo_id→PDF (deja el PDF local por las dudas). La preview del bucket público
// no se borra en el momento: sale con la limpieza, pasado un día. Idempotente.
ipcMain.handle('busca2:delete-mazo', async (_evt, { id } = {}) => {
  try {
    const mazoId = String(id || '').trim();
    if (!mazoId) return { ok: false, error: 'Falta el identificador del mazo.' };
    const cfg = intakeService.getConfig();
    if (!cfg?.supabaseUrl || !cfg?.serviceKey) {
      return { ok: false, error: 'Configurá Supabase (URL + service key) en el panel de entrada de pedidos.' };
    }
    // Se va la ficha. Su imagen queda un día más (la web guarda la lista unos
    // minutos) y la borra la limpieza de la próxima publicación.
    const { limpieza } = await publicarWeb.borrarMazo({ supabase, cfg, id: mazoId, anotador: anotadorWeb() });
    // Sacar del mapa mazo_id→PDF (para que no quede colgado).
    const map = { ...(cfg.dobbleMazoPdfMap || {}) };
    if (map[mazoId]) { delete map[mazoId]; intakeService.setConfig({ dobbleMazoPdfMap: map }); }
    return { ok: true, aviso: limpieza?.aviso || '' };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Migración one-shot: copia el catálogo LOCAL (userData/rotulos) a la carpeta
// compartida configurada. Explícito (botón), no automático. Si el destino ya
// tiene índice, NO pisa salvo overwrite:true (el renderer avisa antes).
ipcMain.handle('rotulos:migrate-to-shared', (_evt, { overwrite = false } = {}) => {
  try {
    const localBase = path.join(app.getPath('userData'), 'rotulos');
    const shared = rotulosConfig.load().rotulosSharedDir;
    if (!shared) return { ok: false, error: 'No hay carpeta compartida configurada.' };
    const dest = path.resolve(shared);
    if (path.resolve(localBase) === dest) return { ok: false, error: 'La carpeta compartida es la misma que la local.' };
    if (!fs.existsSync(localBase)) return { ok: false, error: 'No hay catálogo local para copiar.' };

    fs.mkdirSync(dest, { recursive: true });
    const destModelsIdx = path.join(dest, 'models-index.json');
    const destFontsIdx = path.join(dest, 'fonts-index.json');
    if (!overwrite && (fs.existsSync(destModelsIdx) || fs.existsSync(destFontsIdx))) {
      return { ok: false, needsOverwrite: true, error: 'La carpeta compartida ya tiene un catálogo.' };
    }

    // Índices + carpetas completas (recursive). last-write-wins, sin locking
    // (aceptado: no se crean 2 iguales al mismo tiempo).
    // Los índices van con escritura atómica + .bak (rotulosStore.copiarIndice):
    // si la carpeta de red ya tenía uno, queda como copia.
    for (const f of ['fonts-index.json', 'models-index.json']) {
      rotulosStore.copiarIndice(path.join(localBase, f), path.join(dest, f));
    }
    for (const d of ['fonts', 'models']) {
      const src = path.join(localBase, d);
      if (fs.existsSync(src)) fs.cpSync(src, path.join(dest, d), { recursive: true });
    }
    const models = rotulosStore.listModels().length; // ya lee de la base compartida
    const fonts = rotulosStore.listFonts().length;
    return { ok: true, models, fonts, dest };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Guarda silencioso el PDF de la plancha de rótulos en una carpeta de salida y lo
// abre (clona intake:save-photo-pdf / writePdfSilent).
ipcMain.handle('rotulos:save-pdf', async (_evt, { defaultName, bytes }) => {
  try {
    const dir = path.join(app.getPath('documents'), 'PrintLayout Rotulos');
    const safe = String(defaultName || 'rotulos')
      .replace(/[<>:"/\\|?*]+/g, '_').replace(/\s+/g, ' ').trim() || 'rotulos';
    const filePath = path.join(dir, `${safe}.pdf`);
    writePdfSilent(filePath, Buffer.from(bytes));
    await shell.openPath(filePath).catch(() => {});
    return { ok: true, path: filePath };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('plotter:send-cut', async (_evt, payload) => {
  // La IP/puerto del plotter salen de la config del Servidor QR (única fuente de
  // verdad), salvo que el payload los traiga explícitos. Así el envío directo y
  // el corte por QR apuntan siempre al mismo lugar.
  const qrCfg = qrCutServer.getConfig();
  const merged = {
    ...payload,
    ip: payload?.ip || qrCfg.plotterIP,
    puerto: payload?.puerto || qrCfg.plotterPort,
  };
  // Coexistencia: tomamos el CANDADO ÚNICO del plotter (encola si el server QR o
  // el relay lo tienen) mientras dura el envío directo, y lo liberamos al final.
  // Así el envío directo local nunca se solapa con el relay ni con el QR.
  let plotterToken = null;
  if (!merged.dryRun) {
    try { plotterToken = await qrCutServer.acquirePlotter('directo-local'); } catch (_) { /* best-effort */ }
  }
  try {
    const stdin = JSON.stringify(merged);
    const { stdout } = await runPython('send_to_plotter.py', { stdin });
    let result;
    try {
      result = JSON.parse(stdout.trim());
    } catch (e) {
      return { ok: false, error: `Salida inválida del sender: ${e.message}` };
    }
    return result;
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    if (plotterToken) {
      try { qrCutServer.releasePlotter(plotterToken); } catch (_) { /* best-effort */ }
      plotterToken = null;
    }
  }
});

// Exportar el corte como .plt a la carpeta del server QR (en vez de enviarlo por
// socket). El caller arma outPath = <cortesDir>/<cutId>.plt. NO hay conexión
// directa al plotter acá (solo se escribe un archivo), así que NO se pausa el
// server QR. Mismo payload TB26 que el envío directo.
ipcMain.handle('plotter:export-cut', async (_evt, payload) => {
  if (!payload || !payload.outPath) {
    return { ok: false, error: 'Falta la ruta de salida (outPath).' };
  }
  try {
    const stdin = JSON.stringify(payload);
    const { stdout } = await runPython('send_to_plotter.py', { stdin });
    let result;
    try {
      result = JSON.parse(stdout.trim());
    } catch (e) {
      return { ok: false, error: `Salida inválida del sender: ${e.message}` };
    }
    return result;
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Corte BASE por plancha (pedidos de la web): asegura que exista
// <cortesDir>/<planchaId>.plt en la carpeta del server QR, con UN armado en
// curso por plancha (dos pedidos de la misma vuelta no lo regeneran a la vez).
// Ver qrcut/baseCut.cjs.
const ensureBaseCut = crearEnsureBaseCut({
  getConfig: () => qrCutServer.getConfig(),
  runPython: (script, opts) => runPython(script, opts),
});
ipcMain.handle('qrcut:ensure-base-cut', (_evt, payload) => ensureBaseCut(payload));

// Contorno (modo Stickers): trazar con potrace (Node) — recibe ArrayBuffer del
// PNG B/N y opts, devuelve SVG. Mejores curvas que ImageTracer (que corre en el
// renderer). Mirror del lab printlayout-contour-lab.
ipcMain.handle('contour:trace-potrace', async (_evt, arrayBuffer, opts = {}) => {
  const buffer = Buffer.from(arrayBuffer);
  return new Promise((resolve, reject) => {
    potrace.trace(buffer, {
      threshold: opts.threshold ?? 128,
      turdSize: opts.turdsize ?? 2,
      alphaMax: opts.alphamax ?? 1.0,
      optCurve: true,
      optTolerance: opts.opttolerance ?? 0.2,
      turnPolicy: 'minority',
      blackOnWhite: true,
      background: 'transparent',
      color: '#000000',
    }, (err, svg) => {
      if (err) reject(err);
      else resolve(svg);
    });
  });
});

// `kind` = qué memoria de carpeta usa ('exportar-pdf' salvo que la pantalla
// diga otra, p. ej. 'pdf-editado' del editor de PDF).
ipcMain.handle('export:save-pdf', async (evt, { defaultName, bytes, kind }) => {
  const win = BrowserWindow.fromWebContents(evt.sender);
  const result = await ultimasCarpetas.guardar(dialog, win, kindValido(kind, 'exportar-pdf'), {
    title: 'Guardar PDF',
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  }, { nombre: defaultName ?? 'PrintLayout.pdf' });
  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }
  try {
    fs.mkdirSync(path.dirname(result.filePath), { recursive: true });
    fs.writeFileSync(result.filePath, Buffer.from(bytes));
    return { canceled: false, path: result.filePath };
  } catch (err) {
    return { canceled: false, error: err.message };
  }
});

// Descargar una imagen editada a disco. El renderer manda el dataURL (PNG,
// que es el formato interno de las imagenes ya editadas). Mostramos "Guardar
// como" y escribimos los bytes. Espeja export:save-pdf.
ipcMain.handle('export:save-image', async (evt, { defaultName, dataUrl }) => {
  const win = BrowserWindow.fromWebContents(evt.sender);
  const result = await ultimasCarpetas.guardar(dialog, win, 'guardar-imagen', {
    title: 'Guardar imagen',
    filters: [{ name: 'PNG', extensions: ['png'] }],
  }, { nombre: defaultName ?? 'imagen.png' });
  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }
  try {
    fs.mkdirSync(path.dirname(result.filePath), { recursive: true });
    fs.writeFileSync(result.filePath, dataUrlToBuffer(dataUrl));
    return { canceled: false, path: result.filePath };
  } catch (err) {
    return { canceled: false, error: err.message };
  }
});

// Reparar PDF (para Corel): el usuario elige uno o varios PDF (típico: hechos en
// Canva que Corel dice "bloqueado"). Ghostscript los re-destila y guarda una
// copia "<nombre>_reparado.pdf" al lado del original, editable en Corel.
ipcMain.handle('pdf:repair', async (evt) => {
  const win = BrowserWindow.fromWebContents(evt.sender);
  if (!ghostscriptBin()) {
    return { ok: false, error: 'El motor de PDF no está disponible en esta instalación.' };
  }
  const pick = await ultimasCarpetas.abrir(dialog, win, 'reparar-pdf', {
    title: 'Elegí el/los PDF a reparar (Canva / “bloqueado” en Corel)',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (pick.canceled || !pick.filePaths?.length) return { canceled: true };
  const results = [];
  for (const inPath of pick.filePaths) {
    try {
      const dir = path.dirname(inPath);
      const base = path.basename(inPath, path.extname(inPath));
      let outPath = path.join(dir, `${base}_reparado.pdf`);
      let n = 2;
      while (fs.existsSync(outPath)) {
        outPath = path.join(dir, `${base}_reparado (${n}).pdf`);
        n++;
      }
      await runGhostscriptRepair(inPath, outPath);
      if (!fs.existsSync(outPath)) throw new Error('no se generó el archivo');
      results.push({ ok: true, name: base, path: outPath });
    } catch (err) {
      results.push({ ok: false, name: path.basename(inPath), error: err.message });
    }
  }
  return { ok: true, results };
});

ipcMain.handle('shell:show-item', (_evt, p) => {
  shell.showItemInFolder(p);
});

// Botón "Revistas": abre RevistaMaker; si esta PC no la tiene, la baja e
// instala (una sola vez). El avance va por 'revistamaker:status'.
ipcMain.handle('revistamaker:open', async (evt) => {
  const sender = evt.sender;
  const r = await revistaMaker.abrir({
    tempDir: app.getPath('temp'),
    aviso: (s) => { try { if (!sender.isDestroyed()) sender.send('revistamaker:status', s); } catch { /* ventana cerrada */ } },
  });
  if (!r.ok) console.warn('[revistamaker]', r.error);
  return r;
});

// Herramienta "Vectorizar" (imagen → vector de colores planos). El motor es un
// proceso de Python que queda abierto mientras la ventana de Vectorizar está
// abierta (ver electron/vectorizar.cjs y python/vectorize_engine.py). El avance
// va por 'vectorizar:progreso'.
const vectorizar = crearVectorizar({
  pythonBin: PYTHON_BIN,
  pythonDir: PYTHON_DIR,
  toolsDir: resolveResourcePath('vectorizar-tools'),
});
function avisoVectorizar(evt) {
  const sender = evt.sender;
  return (p) => { try { if (!sender.isDestroyed()) sender.send('vectorizar:progreso', p); } catch { /* ventana cerrada */ } };
}
ipcMain.handle('vectorizar:disponible', () => vectorizar.disponible());
ipcMain.handle('vectorizar:cargar', (evt, { bytes, mejorar } = {}) =>
  vectorizar.cargar({ bytes, mejorar }, avisoVectorizar(evt)));
ipcMain.handle('vectorizar:trazar', (evt, { grupos } = {}) =>
  vectorizar.trazar({ grupos }, avisoVectorizar(evt)));
// Guardar el vector: PDF (para Corel/imprimir) o SVG. Recuerda su carpeta aparte.
ipcMain.handle('vectorizar:guardar', async (evt, { tipo, nombre, mm } = {}) => {
  const win = BrowserWindow.fromWebContents(evt.sender);
  const t = tipo === 'svg' ? 'svg' : 'pdf';
  const result = await ultimasCarpetas.guardar(dialog, win, 'vectorizar-guardar', {
    title: t === 'svg' ? 'Guardar vector (SVG)' : 'Guardar vector (PDF)',
    filters: [t === 'svg' ? { name: 'SVG', extensions: ['svg'] } : { name: 'PDF', extensions: ['pdf'] }],
  }, { nombre: nombre || `vector.${t}` });
  if (result.canceled || !result.filePath) return { canceled: true };
  return vectorizar.guardar({ tipo: t, destino: result.filePath, mm });
});
ipcMain.handle('vectorizar:hoja', (_evt, { mm, lado } = {}) => vectorizar.paraHoja({ mm, lado }));
ipcMain.handle('vectorizar:cerrar', () => { vectorizar.cerrar(); return { ok: true }; });
// Al salir de la app no queda el motor abierto (ni Real-ESRGAN a mitad de camino).
app.on('will-quit', () => { try { vectorizar.cerrar(); } catch { /* ya cerrado */ } });

// Herramientas "Mejorar imagen" (agrandar con IA) y "Quitar fondo". Otro proceso
// de Python que vive mientras su ventana está abierta (ver electron/imagenIA.cjs y
// python/imagen_engine.py). El avance va por 'imagen:progreso'.
// El modelo que recorta FOTOS (223 MB) no viene en el instalador: se baja la
// primera vez a la carpeta de datos de la app (las actualizaciones no lo borran).
const imagenIA = crearImagenIA({
  pythonBin: PYTHON_BIN,
  pythonDir: PYTHON_DIR,
  toolsDir: resolveResourcePath('vectorizar-tools'),
  modeloFondo: path.join(app.getPath('userData'), 'modelos', 'ben2-base.onnx'),
  // El fetch de Chromium: usa los certificados de Windows (pasa por el antivirus).
  fetch: (url, op) => require('electron').net.fetch(url, op),
});
function avisoImagen(evt) {
  const sender = evt.sender;
  return (p) => { try { if (!sender.isDestroyed()) sender.send('imagen:progreso', p); } catch { /* ventana cerrada */ } };
}
ipcMain.handle('imagen:disponible', () => imagenIA.disponible());
ipcMain.handle('imagen:cargar', (_evt, { bytes } = {}) => imagenIA.cargar({ bytes }));
ipcMain.handle('imagen:procesar', (evt, { op, lado } = {}) => imagenIA.procesar({ op, lado }, avisoImagen(evt)));
// Guardar el resultado: PNG (con su transparencia) o JPG si no la tiene.
ipcMain.handle('imagen:guardar', async (evt, { nombre, transparente } = {}) => {
  const win = BrowserWindow.fromWebContents(evt.sender);
  const result = await ultimasCarpetas.guardar(dialog, win, 'imagen-ia-guardar', {
    title: 'Guardar imagen',
    filters: transparente
      ? [{ name: 'PNG (con transparencia)', extensions: ['png'] }]
      : [{ name: 'PNG', extensions: ['png'] }, { name: 'JPG', extensions: ['jpg'] }],
  }, { nombre: nombre || 'imagen.png' });
  if (result.canceled || !result.filePath) return { canceled: true };
  return imagenIA.guardar({ destino: result.filePath });
});
ipcMain.handle('imagen:completa', () => imagenIA.completa());
ipcMain.handle('imagen:cerrar', () => { imagenIA.cerrar(); return { ok: true }; });
app.on('will-quit', () => { try { imagenIA.cerrar(); } catch { /* ya cerrado */ } });

// PDF → Imagen: el renderer rasterizo las paginas y nos manda los bytes raw
// (ArrayBuffer/Uint8Array vía structured clone). Aca pedimos carpeta destino y
// guardamos cada archivo. Usar bytes directos en vez de dataURL evita el
// limite practico de canvas.toDataURL a alto DPI (V8 no construye strings
// base64 de cientos de MB).
ipcMain.handle('pdf-to-image:save-batch', async (evt, payload) => {
  const win = BrowserWindow.fromWebContents(evt.sender);
  const files = Array.isArray(payload?.files) ? payload.files : [];
  if (files.length === 0) return { canceled: true };

  const pick = await ultimasCarpetas.abrir(dialog, win, 'pdf-a-imagen', {
    title: 'Elegí carpeta donde guardar las imágenes',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (pick.canceled || !pick.filePaths?.[0]) return { canceled: true };

  const outDir = pick.filePaths[0];
  const saved = [];
  const errors = [];
  for (const f of files) {
    try {
      let buf;
      if (f.buffer) {
        // ArrayBuffer/Uint8Array via structured clone -> Buffer sin copia extra.
        buf = Buffer.from(f.buffer);
      } else if (f.dataUrl) {
        buf = dataUrlToBuffer(f.dataUrl);
      } else {
        throw new Error('Sin datos para guardar.');
      }
      const safeName = String(f.name || 'pagina.png').replace(/[\\/:*?"<>|]/g, '_');
      const fullPath = path.join(outDir, safeName);
      fs.writeFileSync(fullPath, buf);
      saved.push(fullPath);
    } catch (err) {
      errors.push({ name: f.name, error: err.message });
    }
  }
  return { canceled: false, dir: outDir, saved, errors };
});

// PrintHelper.exe: nativo .NET que muestra PrintDialog estandar (document
// mode) — los settings que el usuario toque en Preferencias del driver se
// aplican solo a ese trabajo, NUNCA persisten como defaults del sistema.
// Esto es lo que hacen Adobe Reader, Word, Notepad. webContents.print() de
// Electron no permite eso porque su path de DocumentProperties usa default
// mode y persiste — bug viejo de Chromium.
//
// El binario se compila desde helper/PrintHelper.cs con helper/build-helper.ps1
// y se commitea firmado al repo. En dev vive en helper/PrintHelper.exe; en
// packaged va como extraResource a resources/PrintHelper.exe.
// Ruta del PrintHelper. La búsqueda (y el reponerlo si el antivirus se lo
// llevó) vive en helper-path.cjs, que se puede probar aparte.
let helperCache = null;
function resolvePrintHelper() {
  if (helperCache && fs.existsSync(helperCache)) return helperCache;
  helperCache = buscarPrintHelper({
    appDir: __dirname,
    resourcesPath: process.resourcesPath || '',
    userDataDir: app.getPath('userData'),
    log: appendDebugLog,
  });
  return helperCache;
}

// Decodifica una dataURL `data:image/png;base64,xxx...` a Buffer.
function dataUrlToBuffer(dataUrl) {
  const m = /^data:[^;]+;base64,(.+)$/.exec(dataUrl ?? '');
  if (!m) throw new Error('dataURL invalida (se esperaba base64).');
  return Buffer.from(m[1], 'base64');
}

// Lista las impresoras instaladas via PowerShell (Get-Printer). El usuario
// elige cual usar desde nuestro PrintModal y nunca abrimos el dialogo nativo
// de Windows — eso evita que cualquier toqueteo a Preferencias del driver
// quede como default del sistema.
// La salida se lee en UTF-8 (powershell-utf8.cjs): con la de la consola, una
// cola con acento o eñe llegaba rota y no se podía usar (auditoría M8.7).
ipcMain.handle('print:list-printers', async () => {
  const r = await correrPsJson('Get-CimInstance -ClassName Win32_Printer | Select-Object Name, Default | ConvertTo-Json -Compress');
  if (!r.ok) {
    return { ok: false, error: `No se pudo leer la lista de impresoras: ${r.error}. ${r.stderr || ''}`.trim(), printers: [] };
  }
  if (r.data == null) return { ok: true, printers: [] };
  const list = Array.isArray(r.data) ? r.data : [r.data];
  const printers = list
    .filter((p) => p && p.Name)
    .map((p) => ({
      name: p.Name,
      displayName: p.Name,
      isDefault: !!p.Default,
    }));
  return { ok: true, printers };
});

// Path del DEVMODE guardado por PrintLayout para una impresora dada. Lo
// guardamos en userData/printer-devmodes/<hash>.bin (hash del nombre porque
// los nombres pueden tener \, /, :, etc. invalidos en filename).
function devmodeFilePath(deviceName) {
  if (!deviceName) return null;
  const crypto = require('node:crypto');
  const hash = crypto.createHash('sha1').update(deviceName, 'utf-8').digest('hex').slice(0, 16);
  const dir = path.join(app.getPath('userData'), 'printer-devmodes');
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  return path.join(dir, `${hash}.bin`);
}

// Abre Preferencias del driver para configurar una impresora — pero sobre
// una COPIA EN MEMORIA del DEVMODE. Las elecciones del usuario se guardan
// en un archivo local de PrintLayout, NO se escriben al DEVMODE del sistema.
// Comportamiento estilo Adobe Reader: lo que configures aca se usa solo en
// PrintLayout, sin pisar defaults de otras apps.
ipcMain.handle('print:open-printer-config', async (_evt, payload) => {
  const { deviceName } = payload ?? {};
  if (!deviceName || typeof deviceName !== 'string') {
    return { ok: false, error: 'Falta el nombre de la impresora.' };
  }
  const helperExe = resolvePrintHelper();
  if (!helperExe) {
    return { ok: false, error: MSG_SIN_HELPER };
  }
  const dmFile = devmodeFilePath(deviceName);

  return await new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const settle = (r) => { if (settled) return; settled = true; resolve(r); };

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
      if (result.OK === '1' && result.DEVMODE_OUT) {
        try {
          const buf = Buffer.from(result.DEVMODE_OUT, 'base64');
          fs.writeFileSync(dmFile, buf);
          settle({ ok: true, configured: true, bytes: buf.length });
        } catch (err) {
          settle({ ok: false, error: `No se pudo guardar DEVMODE: ${err.message}` });
        }
      } else if (result.CANCELED === '1' || code === 2) {
        settle({ ok: true, canceled: true });
      } else {
        const errMsg = result.ERROR || stderr.trim() || `PrintHelper exit ${code}`;
        settle({ ok: false, error: errMsg });
      }
    });

    // Input al helper.
    const lines = [
      'MODE=configure',
      `DEVICE=${deviceName}`,
    ];
    if (fs.existsSync(dmFile)) lines.push(`DEVMODE_FILE=${dmFile}`);
    lines.push('END=1');
    try {
      proc.stdin.write(lines.join('\n') + '\n', 'utf-8');
      proc.stdin.end();
    } catch (err) {
      settle({ ok: false, error: `No se pudo enviar input al helper: ${err.message}` });
    }
  });
});

// Permite resetear las preferencias guardadas por PrintLayout para una
// impresora (volver a usar los defaults del sistema).
ipcMain.handle('print:reset-printer-config', async (_evt, payload) => {
  const { deviceName } = payload ?? {};
  if (!deviceName) return { ok: false, error: 'Falta el nombre de la impresora.' };
  const dmFile = devmodeFilePath(deviceName);
  try {
    if (fs.existsSync(dmFile)) fs.unlinkSync(dmFile);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Indica si hay un DEVMODE guardado por PrintLayout para esta impresora.
ipcMain.handle('print:has-printer-config', async (_evt, payload) => {
  const { deviceName } = payload ?? {};
  if (!deviceName) return { ok: true, exists: false };
  const dmFile = devmodeFilePath(deviceName);
  return { ok: true, exists: fs.existsSync(dmFile) };
});

// Corre el PrintHelper con unas líneas de input y devuelve el key=value de salida.
function runHelperKV(lines, { windowsHide = true, timeoutMs = 15000 } = {}) {
  return new Promise((resolve) => {
    const helperExe = resolvePrintHelper();
    if (!helperExe) return resolve({ ok: false, error: MSG_SIN_HELPER });
    let out = '', err = '', settled = false;
    const settle = (r) => { if (settled) return; settled = true; resolve(r); };
    let proc;
    try { proc = spawn(helperExe, [], { windowsHide }); }
    catch (e) { return settle({ ok: false, error: e.message }); }
    const killer = setTimeout(() => { try { proc.kill(); } catch {} settle({ ok: false, error: 'La impresora no respondió a tiempo.' }); }, timeoutMs);
    proc.stdout.on('data', (d) => { out += d.toString('utf-8'); });
    proc.stderr.on('data', (d) => { err += d.toString('utf-8'); });
    proc.on('error', (e) => { clearTimeout(killer); settle({ ok: false, error: e.message }); });
    proc.on('close', (code) => {
      clearTimeout(killer);
      const r = {};
      for (const ln of out.split(/\r?\n/)) { const eq = ln.indexOf('='); if (eq > 0) r[ln.slice(0, eq)] = ln.slice(eq + 1); }
      if (r.OK !== '1') return settle({ ok: false, error: r.ERROR || err.trim() || `PrintHelper exit ${code}`, kv: r });
      settle({ ok: true, kv: r });
    });
    try { proc.stdin.write(lines.concat('END=1').join('\n') + '\n', 'utf-8'); proc.stdin.end(); }
    catch (e) { clearTimeout(killer); settle({ ok: false, error: e.message }); }
  });
}

// Qué configuración tiene hoy una impresora: la que usa PrintLayout y la que
// usa Windows (que es la que agarran Corel y el resto). Se lee del driver.
ipcMain.handle('print:printer-config-info', async (_evt, payload) => {
  const { deviceName } = payload ?? {};
  if (!deviceName) return { ok: false, error: 'Falta el nombre de la impresora.' };
  const dmFile = devmodeFilePath(deviceName);
  const tieneApp = !!dmFile && fs.existsSync(dmFile);
  const leer = async (conDevmode) => {
    const lines = ['MODE=pageinfo', `DEVICE=${deviceName}`];
    if (conDevmode) lines.push(`DEVMODE_FILE=${dmFile}`);
    const r = await runHelperKV(lines);
    if (!r.ok) return null;
    return {
      paper: r.kv.PAPER_NAME || '', media: r.kv.MEDIA_NAME || '',
      quality: r.kv.QUALITY_NAME || '', icm: r.kv.ICM_NAME || '',
      icmOn: r.kv.ICM_ON === '1' ? true : (r.kv.ICM_ON === '0' ? false : null),
    };
  };
  try {
    const windows = await leer(false);
    const app_ = tieneApp ? await leer(true) : null;
    const difiere = !!(app_ && windows) && ['paper', 'media', 'quality', 'icm']
      .some((k) => (app_[k] || '') !== (windows[k] || ''));
    return { ok: true, app: app_, windows, difiere, tieneApp };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('print:pdf', async (_evt, payload) => {
  const {
    images,
    pageWidthMm,
    pageHeightMm,
    deviceName,
    copies,
    showDialog,
    docName,
    devmodeB64,          // DEVMODE de sesión (calibración): usar sin pisar el guardado
    noColorCorrection,   // true al imprimir la carta de calibración (medir crudo)
    collate,             // false = hoja por hoja (las N copias de cada hoja juntas)
    paperWidthMm,        // hoja real SIN el ajuste de tamaño (%): elige el papel del driver
    paperHeightMm,
  } = payload ?? {};
  if (!Array.isArray(images) || images.length === 0) {
    return { ok: false, error: 'No hay paginas para imprimir.' };
  }
  // El núcleo vive en print-core.cjs (lo comparte la ventana "Imprimir con
  // PrintLayout"). Aplica corrección de color por IP + manda al PrintHelper.
  return printCore.runPrintJob({
    pages: images.map((dataUrl) => ({ dataUrl })),
    pageWidthMm, pageHeightMm, deviceName, copies, showDialog, docName,
    devmodeB64, noColorCorrection, collate, paperWidthMm, paperHeightMm,
    helperExe: resolvePrintHelper(),
    savedDevmodePath: deviceName ? devmodeFilePath(deviceName) : null,
    appendDebugLog,
  });
});

// ── Calibración de color ─────────────────────────────────────────────────────
ipcMain.handle('color:list-printers', async () => {
  try { return await colorPrinters.list(true); }
  catch (err) { return { ok: false, printers: [], error: err.message }; }
});

ipcMain.handle('color:list', async () => {
  try { return { ok: true, calibrations: colorStore.list(), manualIp: colorStore.getManualIp(), manualPrinter: colorStore.getManualPrinter() }; }
  catch (err) { return { ok: false, error: err.message, calibrations: [] }; }
});

// Qué corrección de color le tocaría a esta impresora si no se elige ninguna a
// mano. Lo usa la ventana de imprimir para poder decir "Automática (cuál)" en
// vez de dejarte adivinando. Mismo criterio que al imprimir: lo resuelve el
// propio print-core, no una copia.
ipcMain.handle('color:for-device', async (_evt, deviceName) => {
  try {
    const r = await printCore.calibracionParaImpresora(deviceName);
    return { ok: true, id: r.cal ? r.cal.id : null, ip: r.ip || null, via: r.via, timedOut: r.timedOut };
  } catch (err) { return { ok: false, error: err.message, id: null }; }
});

ipcMain.handle('color:save', async (_evt, cal) => {
  try { return { ok: true, calibration: colorStore.save(cal) }; }
  catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('color:delete', async (_evt, id) => {
  // El perfil ICC exportado se va junto con la calibración: si no, quedaría un
  // .icc huérfano en la carpeta (y peor: puesto en una cola de Windows).
  try { borrarPerfilDe(id); return colorStore.remove(id); } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('color:set-active', async (_evt, payload) => {
  const { id, active } = payload || {};
  try {
    // Activa/desactiva y, si está compartida, sube el cambio en segundo plano — junto
    // con el apagado de las otras de la misma impresora (ver color/sincronizar.cjs).
    const { r, subida } = await colorSincronizar.cambiarActiva({ store: colorStore, sync: colorSync, id, active });
    subida.catch(() => {});
    return r;
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('color:get-manual-ip', async () => {
  try { return { ok: true, manualIp: colorStore.getManualIp() }; }
  catch (err) { return { ok: false, error: err.message, manualIp: {} }; }
});

ipcMain.handle('color:set-manual-ip', async (_evt, payload) => {
  const { queue, ip } = payload || {};
  try { return colorStore.setManualIp(queue, ip); }
  catch (err) { return { ok: false, error: err.message }; }
});

// Asigna una COLA de impresión a una impresora de calibración (per-PC). La cola
// es la identidad estable: la IP del puerto puede quedar vieja sin que nadie se
// entere. Guardamos igual la IP y el puerto para poder avisar si cambian.
ipcMain.handle('color:set-manual-printer', async (_evt, payload) => {
  const { queue, ip, queueName, port } = payload || {};
  try {
    const r = colorStore.setManualPrinter(queue, (ip || queueName || port)
      ? { ip, queue: queueName, port } : null);
    return r;
  } catch (err) { return { ok: false, error: err.message }; }
});

// Resuelve la calibración activa para una cola (para el cartel "Corrección activa").
// Mismo orden que al imprimir: primero la asignación manual por cola, después la IP.
ipcMain.handle('color:resolve-active', async (_evt, payload) => {
  const { deviceName } = payload || {};
  try {
    const manualRec = colorStore.getManualPrinter()[deviceName] || null;
    let ip = manualRec ? (manualRec.ip || null) : null;
    let cal = null;
    if (manualRec) {
      cal = colorStore.getActiveForQueue(deviceName);
    } else {
      ip = await colorPrinters.resolveIp(deviceName, colorStore.getManualIp());
      cal = ip ? colorStore.getActiveForIp(ip, deviceName) : null;
    }
    return {
      ok: true, ip, via: manualRec ? 'cola' : 'ip',
      active: cal ? {
        id: cal.id, referenceIp: cal.referencePrinter && cal.referencePrinter.ip,
        paperName: cal.paperName, createdAt: cal.createdAt, updatedAt: cal.updatedAt,
        config: cal.config || null,
      } : null,
    };
  } catch (err) { return { ok: false, error: err.message, ip: null, active: null }; }
});

ipcMain.handle('color:can-share', async () => {
  try { return { ok: true, canShare: colorSync.hasToken() }; }
  catch (err) { return { ok: false, canShare: false }; }
});

ipcMain.handle('color:share', async (_evt, id) => {
  try {
    const cal = colorStore.get(id);
    if (!cal) return { ok: false, error: 'No existe la calibración.' };
    if (!colorSync.hasToken()) return { ok: false, error: 'Sin permiso para compartir (falta token).' };
    const r = await colorSync.push(cal);
    if (r.ok) colorStore.markShared(id, r.updatedAt, r.hash);
    return r;
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('color:delete-shared', async (_evt, id) => {
  try {
    if (!colorSync.hasToken()) return { ok: false, error: 'Sin permiso para borrar compartidas (falta token).' };
    const r = await colorSync.remove(id);
    colorStore.remove(id);
    borrarPerfilDe(id);
    return r;
  } catch (err) { return { ok: false, error: err.message }; }
});

// ── Perfiles ICC exportados ────────────────────────────────────────────────
// Los bytes del perfil los arma el RENDERER (el motor es ESM y vive en src/,
// que no se copia al build del main; ver src/lib/colorCalibration/iccExport.js).
// Acá sólo se escriben y se administran los archivos.
// `index.json` ata cada calibración con su archivo, para poder borrar el perfil
// cuando se borra la calibración (el nombre del .icc es "lindo", no lleva el id).
function perfilesDir() {
  return path.join(app.getPath('userData'), 'color-calibrations', 'perfiles');
}
function perfilesIndexPath() {
  return path.join(perfilesDir(), 'index.json');
}
function leerPerfilesIndex() {
  try { return JSON.parse(fs.readFileSync(perfilesIndexPath(), 'utf8')) || {}; } catch (_) { return {}; }
}
function escribirPerfilesIndex(idx) {
  try {
    fs.mkdirSync(perfilesDir(), { recursive: true });
    fs.writeFileSync(perfilesIndexPath(), JSON.stringify(idx, null, 2));
  } catch (_) { /* best-effort */ }
}
// Borra el perfil (y su .txt) de una calibración. Se llama al borrarla.
function borrarPerfilDe(id) {
  try {
    const idx = leerPerfilesIndex();
    const e = idx[id];
    if (!e) return;
    for (const f of [e.icc, e.txt]) {
      if (!f) continue;
      try { fs.unlinkSync(path.join(perfilesDir(), f)); } catch (_) { /* ya no estaba */ }
    }
    delete idx[id];
    escribirPerfilesIndex(idx);
  } catch (_) { /* best-effort */ }
}

ipcMain.handle('color:write-icc', (_evt, payload) => {
  const {
    id, fileName, bytes, txtName, txt,
  } = payload || {};
  if (!id || !fileName || !bytes) return { ok: false, error: 'Faltan datos del perfil.' };
  try {
    const dir = perfilesDir();
    fs.mkdirSync(dir, { recursive: true });
    const idx = leerPerfilesIndex();
    // Si el nombre cambió (ej. cambió el papel), sacamos el anterior.
    const prev = idx[id];
    if (prev && prev.icc && prev.icc !== fileName) {
      for (const f of [prev.icc, prev.txt]) {
        if (f) { try { fs.unlinkSync(path.join(dir, f)); } catch (_) { /* nada */ } }
      }
    }
    const buf = Buffer.from(bytes);
    const iccPath = path.join(dir, fileName);
    fs.writeFileSync(iccPath, buf);
    let txtPath = null;
    if (txtName && txt) {
      txtPath = path.join(dir, txtName);
      fs.writeFileSync(txtPath, txt, 'utf8');
    }
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    idx[id] = {
      icc: fileName, txt: txtName || null, hash, bytes: buf.length, at: new Date().toISOString(),
    };
    escribirPerfilesIndex(idx);
    appendDebugLog(`[color] perfil ICC escrito: ${fileName} (${buf.length}b, sha256 ${hash.slice(0, 12)}…)`);
    return {
      ok: true, path: iccPath, txtPath, dir, hash, bytes: buf.length,
    };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('color:save-icc-as', async (evt, payload) => {
  const { defaultName, bytes } = payload || {};
  const win = BrowserWindow.fromWebContents(evt.sender);
  const result = await ultimasCarpetas.guardar(dialog, win, 'perfil-icc', {
    title: 'Guardar perfil de color',
    filters: [{ name: 'Perfil de color', extensions: ['icc', 'icm'] }],
  }, { nombre: defaultName || 'perfil.icc' });
  if (result.canceled || !result.filePath) return { canceled: true };
  try {
    fs.mkdirSync(path.dirname(result.filePath), { recursive: true });
    fs.writeFileSync(result.filePath, Buffer.from(bytes));
    return { canceled: false, path: result.filePath };
  } catch (err) { return { canceled: false, error: err.message }; }
});

ipcMain.handle('color:open-perfiles', (_evt, id) => {
  try {
    const dir = perfilesDir();
    fs.mkdirSync(dir, { recursive: true });
    const e = id ? leerPerfilesIndex()[id] : null;
    // Si sabemos cuál es el archivo, lo dejamos seleccionado en el explorador.
    if (e && e.icc && fs.existsSync(path.join(dir, e.icc))) {
      shell.showItemInFolder(path.join(dir, e.icc));
    } else {
      shell.openPath(dir);
    }
    return { ok: true, dir };
  } catch (err) { return { ok: false, error: err.message }; }
});

// Guarda las cartas de prueba (PNG + PDF a tamaño real) para imprimirlas desde
// afuera de la app. Una carpeta por sesión, así no se mezclan cartas de
// sesiones distintas (el lector las rechazaría).
ipcMain.handle('color:write-cartas', (_evt, payload) => {
  const { sessionId, files } = payload || {};
  if (!sessionId || !Array.isArray(files) || !files.length) {
    return { ok: false, error: 'Faltan las cartas.' };
  }
  try {
    const dir = path.join(app.getPath('userData'), 'color-calibrations', 'cartas', String(sessionId));
    fs.mkdirSync(dir, { recursive: true });
    const escritos = [];
    for (const f of files) {
      if (!f?.name || !f?.bytes) continue;
      const p = path.join(dir, f.name);
      fs.writeFileSync(p, Buffer.from(f.bytes));
      escritos.push(p);
    }
    appendDebugLog(`[color] cartas de prueba guardadas en ${dir} (${escritos.length} archivos)`);
    return { ok: true, dir, archivos: escritos };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('color:open-dir', (_evt, dir) => {
  try {
    if (!dir) return { ok: false, error: 'Sin carpeta.' };
    fs.mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('color:perfiles-info', () => {
  try { return { ok: true, dir: perfilesDir(), index: leerPerfilesIndex() }; } catch (err) { return { ok: false, error: err.message }; }
});

// Baja las calibraciones compartidas (la lógica está en color/sincronizar.cjs). La
// anterior local se guarda como backup, se propagan borrados y al final queda UNA
// activa por impresora (la más nueva), igual en todas las PC.
ipcMain.handle('color:sync-pull', async () => {
  try {
    const { added, updated, removed, idsTocados, desactivadas } = await colorSincronizar.pullCalibraciones({
      store: colorStore, sync: colorSync, borrarPerfil: borrarPerfilDe,
    });
    if (added || updated || removed || desactivadas.length) {
      appendDebugLog(`[color] sync-pull: ${added} nuevas, ${updated} actualizadas, ${removed} borradas`
        + (desactivadas.length ? `, apagadas por haber otra más nueva en la misma impresora: ${desactivadas.join(', ')}` : ''));
    }
    return { ok: true, added, updated, removed, idsTocados };
  } catch (err) { return { ok: false, error: err.message, added: 0, updated: 0, removed: 0, idsTocados: [] }; }
});

// Versión (o true) del instalador que electron-updater terminó de bajar en esta
// sesión. Hasta entonces "Reiniciar e instalar" no puede hacer nada: antes se
// apretaba durante la descarga y la app quedaba marcada como "cerrándose" sin
// cerrarse, y la X ya no la escondía sino que cerraba la ventana: quedaba en la
// bandeja sin ventana (auditoría M8.4).
let actualizacionLista = null;
// Mientras se llama a quitAndInstall (ver salida.quitAndInstallSinCartel).
const estadoInstalar = { instalando: false };

function setupAutoUpdate(parentWin) {
  // Solo en builds packaged: en dev no hay app-update.yml.
  if (!app.isPackaged) return;

  autoUpdater.on('update-available', (info) => {
    parentWin?.webContents.send('updater:status', {
      kind: 'available',
      version: info?.version,
    });
  });
  autoUpdater.on('update-not-available', () => {
    parentWin?.webContents.send('updater:status', { kind: 'none' });
  });
  autoUpdater.on('download-progress', (p) => {
    parentWin?.webContents.send('updater:status', {
      kind: 'downloading',
      percent: Math.round(p.percent || 0),
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    actualizacionLista = info?.version || true;
    parentWin?.webContents.send('updater:status', {
      kind: 'ready',
      version: info?.version,
    });
  });
  autoUpdater.on('error', (err) => {
    // Los errores de "Reiniciar e instalar" ya los avisa ese botón: no repetir
    // con un "No se pudo buscar actualizaciones" que confunde.
    if (!salida.errorUpdaterVisible(err, estadoInstalar)) {
      appendDebugLog(`[update] error al instalar (no se muestra aparte): ${String(err?.message || err)}`);
      return;
    }
    parentWin?.webContents.send('updater:status', {
      kind: 'error',
      error: String(err?.message || err),
    });
  });

  // Chequeo inicial a los 3s (UI ya cargada) y despues cada 30 min.
  setTimeout(() => autoUpdater.checkForUpdates().catch(() => {}), 3000);
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 30 * 60 * 1000);
}

ipcMain.handle('updater:install-now', async () => {
  if (!app.isPackaged) return { ok: false, error: 'Solo en builds instalados.' };
  if (!actualizacionLista) {
    return { ok: false, noLista: true, error: 'La actualización todavía se está descargando. Cuando esté lista aparece el cartel amarillo para reiniciar.' };
  }
  if (saliendo) return { ok: true };
  if (!confirmarSiHayTrabajoEnCurso('actualizar')) return { ok: false, canceled: true };
  saliendo = true;
  // Lo último que se tocó (todavía en los 800 ms del auto-guardado) va al disco.
  try { await guardarPendienteAntesDeSalir(); } catch (_) { /* se sigue igual */ }
  // El usuario YA aceptó actualizar: marcamos cierre real (app.isQuitting) para
  // que el 'close' de la ventana NO la esconda en la bandeja y el instalador
  // pueda reemplazar la app.
  app.isQuitting = true;
  // Si no pudo lanzar el instalador (se borró, el antivirus), electron-updater
  // no cierra y deja quitAndInstallCalled en false: volvemos a la normalidad
  // para que la X siga escondiendo en la bandeja en vez de dejarla sin ventana.
  // (Su 'error' de ese momento no se muestra: el aviso es el de acá abajo.)
  if (!salida.quitAndInstallSinCartel(autoUpdater, estadoInstalar)) {
    app.isQuitting = false;
    saliendo = false;
    appendDebugLog('[update] quitAndInstall no lanzó el instalador');
    return { ok: false, error: 'No se pudo abrir el instalador de la actualización. Cerrá la app con "Salir" (bandeja) y se instala sola.' };
  }
  return { ok: true };
});

// ¿Hay un instalador YA descargado esperando? electron-updater lo deja en
// %LOCALAPPDATA%<app>-updaterpending y lo instala al SALIR de la app.
// Pero PrintLayout vive en la bandeja y casi nunca sale, así que el update se
// quedaba ahí para siempre y el botón "Actualizar" decía "ya tenés la última".
function pendingUpdateInfo() {
  try {
    const base = process.env.LOCALAPPDATA;
    if (!base) return null;
    const dir = path.join(base, `${app.getName().toLowerCase()}-updater`, 'pending');
    const exe = fs.readdirSync(dir).find((f) => f.toLowerCase().endsWith('.exe'));
    if (!exe) return null;
    const m = exe.match(/-(\d+\.\d+\.\d+)\.exe$/i);
    return { file: path.join(dir, exe), version: m ? m[1] : null };
  } catch (_) { return null; }
}
ipcMain.handle('updater:check-now', async () => {
  if (!app.isPackaged) return { ok: false, error: 'Solo en builds instalados.' };
  try {
    const r = await autoUpdater.checkForUpdates();
    const actual = app.getVersion();
    const pend = pendingUpdateInfo();
    const version = r?.updateInfo?.version || pend?.version || null;
    // lista = el instalador ya está bajado Y electron-updater lo tiene (si no,
    // "Reiniciar e instalar" no puede lanzarlo). Si solo está el archivo de otra
    // sesión, el chequeo de recién lo valida y enseguida avisa 'ready'.
    const { lista, bajando, hayNueva } = salida.estadoActualizacion({ descargada: actualizacionLista, version, actual });
    return { ok: true, version, actual, lista, bajando, hayNueva };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
});

// Entrada automática de pedidos de fotos (Supabase). El servicio vive en
// electron/intake/. La config (con la service key) está SOLO en userData.
ipcMain.handle('intake:get-config', () => intakeService.getConfig());
ipcMain.handle('intake:is-la-recta', () => intakeService.isLaRecta());
ipcMain.handle('intake:set-config', (_evt, patch) => {
  try {
    return { ok: true, config: intakeService.setConfig(patch) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('intake:set-active', (_evt, activo) => {
  try {
    return { ok: true, config: intakeService.setActive(activo) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('intake:choose-dir', async () => {
  try {
    const win = BrowserWindow.getFocusedWindow();
    const r = await ultimasCarpetas.abrir(dialog, win, 'carpeta-pedidos', {
      title: 'Carpeta de salida de pedidos',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { canceled: true };
    return { ok: true, path: r.filePaths[0] };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('intake:test-connection', () => intakeService.testConnection());
ipcMain.handle('intake:poll-now', () => intakeService.pollNow());
ipcMain.handle('intake:read-file', (_evt, localPath) => intakeService.readFile(localPath));
ipcMain.handle('intake:order-built', (_evt, payload) => intakeService.orderBuilt(payload));
// La pantalla empezó a escuchar un canal de "listo para armar" / recibió un
// pedido (lo manda el puente solo, ver preload.cjs): los avisos que salieron
// antes de que escuchara se le reenvían, así no quedan "en vuelo" para siempre.
ipcMain.on('intake:escuchando', (_evt, canal) => { intakeService.pantallaEscucha(canal); });
ipcMain.on('intake:recibido', (_evt, payload) => { intakeService.pedidoRecibido(payload); });
ipcMain.handle('intake:dobble-order-built', (_evt, payload) => intakeService.dobbleOrderBuilt(payload));
ipcMain.handle('intake:rotulo-order-built', (_evt, payload) => intakeService.rotuloOrderBuilt(payload));
// Tarjetas (tabla `pedidos`): confirmación del armado, guardado silencioso del
// PDF ("PR-<n> - Tarjetas <cant>u <papel>[ - LAMINAR] (pedido <id>).pdf") y recursos de la web
// (fuentes, fondos, plantillas) con caché.
ipcMain.handle('intake:tarjeta-order-built', (_evt, payload) => intakeService.tarjetaOrderBuilt(payload));
// Panel de Pedidos: lista de pedidos con error, "Ya lo resolví a mano" y el
// resguardo contra el doble procesamiento al prender la cola de tarjetas.
ipcMain.handle('intake:get-errored', () => intakeService.getErrored());
ipcMain.handle('intake:resolver-a-mano', (_evt, payload) => intakeService.resolverAMano(payload));
ipcMain.handle('intake:tarjetas-ya-impresas', () => intakeService.tarjetasYaImpresas());
ipcMain.handle('intake:marcar-tarjetas-ya-impresas', (_evt, pedidos) => intakeService.marcarTarjetasYaImpresas(pedidos));
ipcMain.handle('intake:volver-a-armar', (_evt, payload) => intakeService.volverAArmar(payload));
ipcMain.handle('intake:tarjetas-armadas', (_evt, payload) => intakeService.tarjetasArmadas(payload || {}));
ipcMain.handle('intake:save-tarjetas-pdf', (_evt, { dir, numeroPresupuesto, cantidad, papelNombre, laminado, bytes, pedidoId }) => (
  saveTarjetasPdf(dir, numeroPresupuesto, cantidad, papelNombre, laminado, bytes, pedidoId)
));
ipcMain.handle('intake:tarjetas-asset', (_evt, rel) => intakeService.tarjetasAsset(rel));
ipcMain.handle('intake:fuente-foto', (_evt, id) => intakeService.fuenteFoto(id));
// Guardado SILENCIOSO del PDF de un pedido de rótulos (sin diálogo): lo deja
// directo en la carpeta configurada, nombrado "PR-<presupuesto> - <nombre> (pedido <id>).pdf".
// Si falla devuelve también `code` (motivo fijo: PDF_INCOMPLETO, PDF_INVALIDO…),
// que la pantalla usa para no repetir la notificación por un número que cambia.
ipcMain.handle('intake:save-rotulo-pdf', (_evt, { dir, numeroPresupuesto, nombre, bytes, cantidad, pedidoId }) => (
  saveRotuloPdf(dir, numeroPresupuesto, nombre, bytes, cantidad, pedidoId)
));
// Elegir el PDF ya armado de un mazo de catálogo (mapa mazo_id → PDF).
ipcMain.handle('dobble:choose-pdf', async () => {
  try {
    const win = BrowserWindow.getFocusedWindow();
    const r = await ultimasCarpetas.abrir(dialog, win, 'dobble-pdf', {
      title: 'Elegí el PDF ya armado del mazo',
      properties: ['openFile'],
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (r.canceled || !r.filePaths?.[0]) return { canceled: true };
    return { ok: true, path: r.filePaths[0] };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
// Guardado SILENCIOSO del PDF Dobble (sin diálogo): el exportador automático lo
// deja directo en la carpeta configurada, nombrado
// "PR-<presupuesto> - <mazo> (pedido <id>).pdf". Devuelve también el tamaño real
// en disco (`size`), con el que la pantalla verifica el PDF antes de darlo por hecho.
ipcMain.handle('dobble:save-pdf-silent', (_evt, { dir, numeroPresupuesto, nombreMazo, bytes, pedidoId }) => (
  saveDobblePdf(dir, numeroPresupuesto, nombreMazo, bytes, pedidoId)
));
// PDF listo para imprimir de un pedido de fotos: guardado SILENCIOSO al path
// que arma el renderer (junto al .pljob). Reusa writePdfSilent (crea la carpeta).
ipcMain.handle('intake:save-photo-pdf', (_evt, { filePath, bytes }) => {
  try {
    if (!filePath) return { ok: false, error: 'Falta la ruta del PDF.' };
    writePdfSilent(filePath, bytes);
    return { ok: true, path: filePath };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('intake:publish-catalog', (_evt, rows) => intakeService.publishCatalog(rows));
ipcMain.handle('intake:publish-config', (_evt, { clave, valor }) => intakeService.publishConfig(clave, valor));

// Servidor de corte QR (nuestra File Center). La config vive SOLO en userData.
ipcMain.handle('qrcut:get-config', () => qrCutServer.getConfig());
ipcMain.handle('qrcut:get-status', () => qrCutServer.getStatus());
ipcMain.handle('qrcut:set-config', (_evt, patch) => {
  try {
    const config = qrCutServer.setConfig(patch);
    // Reaplicar la config del portero/relay (activar/desactivar, puerto, allowlist).
    try { qrCutRelay.applyConfig(config); } catch (_) { /* best-effort */ }
    return { ok: true, config };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('qrcut:reconnect', () => {
  try {
    return qrCutServer.reconnectNow();
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
// Botón "Forzar liberar / reconectar": cierra el cliente del relay que esté
// piping y vacía el candado, y reconecta el server QR.
ipcMain.handle('qrcut:force-release', () => {
  try { qrCutRelay.dropActiveClients(); } catch (_) { /* best-effort */ }
  try {
    return qrCutServer.forcePlotterRelease();
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('qrcut:choose-dir', async () => {
  try {
    const win = BrowserWindow.getFocusedWindow();
    const r = await ultimasCarpetas.abrir(dialog, win, 'carpeta-cortes', {
      title: 'Carpeta de cortes (.plt) del corte por QR',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { canceled: true };
    return { ok: true, path: r.filePaths[0] };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// --- Firewall: permitir que OTRAS PC manden cortes al relay (puerto entrante) ---
// Windows bloquea por default la conexión entrante al relay → anda en loopback
// pero NO desde otra PC. Estos handlers consultan/crean una regla de entrada
// para el puerto del relay. El nombre (sin espacios ni acentos) hace que la
// detección sea independiente del idioma de Windows.
const FW_RULE_NAME = 'PrintLayout-cortes-de-otras-PC';

ipcMain.handle('qrcut:check-firewall', () => new Promise((resolve) => {
  try {
    const ps = spawn('netsh', ['advfirewall', 'firewall', 'show', 'rule', `name=${FW_RULE_NAME}`], { windowsHide: true });
    let out = '';
    ps.stdout.on('data', (d) => { out += d.toString(); });
    ps.on('error', () => resolve({ ok: true, exists: false }));
    ps.on('close', () => resolve({ ok: true, exists: out.includes(FW_RULE_NAME) }));
  } catch (e) {
    resolve({ ok: false, error: e.message });
  }
}));

// Crea la regla de firewall (entrada TCP al puerto del relay) con ELEVACIÓN: se
// lanza cmd elevado (aparece el cartel de permisos de Windows/UAC una vez). Hace
// delete+add para no duplicar si se aprieta dos veces. Devolvemos ok apenas se
// lanza; el panel re-consulta el estado con check-firewall tras aceptar el UAC.
ipcMain.handle('qrcut:allow-firewall', () => {
  try {
    const cfg = qrCutServer.getConfig();
    const port = Number(cfg.relayPort) || 8080;
    // Nombres/valores sin espacios → no hace falta comillas internas (evita el
    // infierno de escapes al pasar por PowerShell → Start-Process → cmd).
    const chained = `/c netsh advfirewall firewall delete rule name=${FW_RULE_NAME} & netsh advfirewall firewall add rule name=${FW_RULE_NAME} dir=in action=allow protocol=TCP localport=${port} profile=private,domain`;
    const launcher = `Start-Process cmd -Verb RunAs -WindowStyle Hidden -ArgumentList '${chained}'`;
    const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', launcher], { windowsHide: true });
    p.on('error', (e) => {
      try { qrCutServer.emitLog?.(`Firewall: no se pudo lanzar el permiso (${e.message}).`, 'error'); } catch (_) { /* ignore */ }
    });
    return { ok: true, port };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ── "Imprimir con PrintLayout": verbo del clic derecho (menú clásico) ─────────
// El instalador (build/installer.nsh) lo registra; esto lo REPARA al arrancar si
// falta o apunta a otro exe (p. ej. lo borraron a mano, o se movió la instalación).
// Va en HKCU (no requiere admin). En dev el exe es electron.exe → no registramos.
const CONTEXT_MENU_EXTS = ['.jpg', '.jpeg', '.png', '.heic', '.heif', '.pdf'];

function regEscape(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function contextMenuRegText(exe) {
  const iconVal = `"${regEscape(exe)},0"`;
  const cmdVal = `"\\"${regEscape(exe)}\\" --imprimir \\"%1\\""`;
  let out = 'Windows Registry Editor Version 5.00\r\n\r\n';
  for (const ext of CONTEXT_MENU_EXTS) {
    const base = `[HKEY_CURRENT_USER\\Software\\Classes\\SystemFileAssociations\\${ext}\\shell\\PrintLayout.Print]`;
    out += base + '\r\n';
    out += '@="Imprimir con PrintLayout"\r\n';
    out += `"Icon"=${iconVal}\r\n`;
    out += '"MultiSelectModel"="Player"\r\n\r\n';
    out += base.slice(0, -1) + '\\command]\r\n';
    out += `@=${cmdVal}\r\n\r\n`;
  }
  return out;
}

function repairContextMenuVerb() {
  // Solo en la app INSTALADA (no en dev ni al correr scripts): el exe tiene que
  // ser PrintLayout.exe, no electron.exe.
  if (!app.isPackaged || process.platform !== 'win32') return;
  try {
    const exe = process.execPath;
    const cmdKey = 'HKCU\\Software\\Classes\\SystemFileAssociations\\.pdf\\shell\\PrintLayout.Print\\command';
    const q = spawnSync('reg', ['query', cmdKey, '/ve'], { windowsHide: true, encoding: 'utf-8' });
    if (q.status === 0 && q.stdout && q.stdout.includes(exe)) return; // ya está y apunta al exe correcto
    const regFile = path.join(app.getPath('userData'), 'quickprint-verb.reg');
    fs.writeFileSync(regFile, contextMenuRegText(exe), 'utf-8');
    spawnSync('reg', ['import', regFile], { windowsHide: true });
    appendDebugLog('[quickprint] verbo del clic derecho (re)registrado -> ' + exe);
  } catch (err) {
    appendDebugLog('[quickprint] no se pudo reparar el verbo: ' + (err && err.message));
  }
}

app.whenReady().then(() => {
  // Si no obtuvimos el lock de instancia única, esta copia ya llamó app.quit():
  // no armamos nada (la primera instancia es la que corre).
  if (!gotSingleInstanceLock) return;
  createWindow();   // se crea oculta (show:false); más abajo se decide si se muestra
  // Limpieza de los PDF de stickers que ya no usa nadie (ni pestañas ni trabajos).
  setTimeout(() => {
    try {
      const ud = app.getPath('userData');
      // + su copia .bak: si el principal se rompió, las pestañas vuelven de ahí.
      const refs = [path.join(ud, 'open-tabs.json'), path.join(ud, 'open-tabs.json.bak')];
      const jobsDir = path.join(ud, 'jobs');
      if (fs.existsSync(jobsDir)) for (const f of fs.readdirSync(jobsDir)) refs.push(path.join(jobsDir, f));
      stickerPdfStore.purge(refs);
    } catch {}
  }, 60000);
  createTray();     // ícono en la bandeja

  // "Imprimir con PrintLayout" (clic derecho de Windows). Registramos el
  // servicio con las funciones de impresión que viven en este archivo.
  quickPrint.init({
    resolvePrintHelper, devmodeFilePath, ghostscriptBin,
    GHOSTSCRIPT_DIR, appendDebugLog, appIconImage, isDev,
  });

  // Arranque por doble clic en un .pljob: abrimos ese trabajo apenas cargue el
  // renderer (openJobFileInRenderer también muestra la ventana).
  const initialJob = pljobPathFromArgv(process.argv);
  if (initialJob) openJobFileInRenderer(initialJob);
  // Arranque por "Imprimir con PrintLayout": abrimos la ventana de impresión
  // aparte (la app queda en la bandeja; NO mostramos la ventana principal).
  const initialPrint = quickPrint.filesFromArgv(process.argv);
  if (initialPrint.length) quickPrint.enqueue(initialPrint);

  // La abrió una persona → se ve la ventana. Queda en la bandeja solo si lo
  // pidieron (--bandeja, arranque de Windows) o si vino a imprimir del clic derecho.
  const enBandeja = pidioArrancarEnBandeja(process.argv) || initialPrint.length > 0;
  appendDebugLog(`[arranque] ${enBandeja ? 'en la bandeja (sin ventana)' : 'con ventana'} argv=${JSON.stringify(process.argv.slice(1))}`);
  if (!enBandeja) showMainWindowWhenReady();

  // Reparar el verbo del clic derecho si falta (diferido: no retrasa la ventana).
  setTimeout(repairContextMenuVerb, 3000);

  // Chequear el PrintHelper al arrancar: si el antivirus se lo llevó, lo
  // reponemos ACÁ y no cuando el operario ya está por imprimir.
  setTimeout(() => {
    const h = resolvePrintHelper();
    appendDebugLog(h ? `[helper] ok en ${h}` : '[helper] NO HAY PrintHelper y no se pudo reponer');
  }, 1500);

  setupAutoUpdate(mainWindow);
  intakeService.start(mainWindow);
  qrCutServer.start(mainWindow);
  qrCutRelay.start();   // portero: escucha en 0.0.0.0:relayPort si relayActivo

  // Corrección de color: si hay alguna calibración activa, armar el mapa cola→IP en
  // segundo plano (para no sumar demora al imprimir) y refrescarlo cada 3 minutos.
  const refreshColorMap = () => { try { if (colorStore.hasAnyActive()) colorPrinters.refresh(); } catch (_) {} };
  setTimeout(refreshColorMap, 2000);
  setInterval(refreshColorMap, 3 * 60 * 1000);

  app.on('activate', () => {
    // macOS (dock): si no hay ventana, la creamos; si está oculta, la mostramos.
    if (!mainWindow || mainWindow.isDestroyed()) createWindow();
    showMainWindow();
  });
});

app.on('window-all-closed', () => {
  // NO cerramos: la app sigue viva en la bandeja aunque no haya ventana visible.
  // El cierre real pasa por quitApp() / el updater (app.isQuitting + app.quit()).
});
