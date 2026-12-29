// VISTA PREVIA: abre la app que está en esta carpeta (lo que todavía NO se
// publicó) al lado de la instalada, para mirar cambios de aspecto antes de
// publicarlos. Se usa así (lo hace el acceso directo del Escritorio):
//
//   electron -r "C:\Users\4\Desktop\PrintLayout\scripts\vista-previa.cjs" .
//
// OJO: la ruta del -r va COMPLETA. Con una ruta relativa Electron no carga ni
// este archivo ni la app: se queda colgado mostrando un cartel de error.
//
// Qué garantiza:
//   · Trabaja sobre una COPIA de las pestañas abiertas, en una carpeta temporal
//     que se arma de nuevo en cada arranque: lo que se toque acá no se guarda en
//     la app de verdad.
//   · NO imprime, NO manda nada al plotter, NO atiende el corte por QR ni el
//     relay, NO busca pedidos y NO comparte ni borra plantillas compartidas.
//   · Al cerrar la ventana se cierra del todo (no queda en la bandeja).
//
// PREVIEW_OCULTA=1 → modo de prueba automática: no muestra la ventana, anota
// en PREVIEW_LOG lo que encontró y se cierra sola.

const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const OCULTA = process.env.PREVIEW_OCULTA === '1';
const LOG = process.env.PREVIEW_LOG || '';
const log = (...a) => { if (LOG) { try { fs.appendFileSync(LOG, a.join(' ') + '\n'); } catch { /* noop */ } } };
if (LOG) { try { fs.writeFileSync(LOG, ''); } catch { /* noop */ } }

const REAL = path.join(process.env.APPDATA || '', 'printlayout');
const UD = path.join(os.tmpdir(), 'printlayout-vista-previa');
const TITULO = 'PrintLayout — VISTA PREVIA (no imprime ni corta, no guarda)';

// ── Copia de trabajo, nueva en cada arranque ────────────────────────────────
try { fs.rmSync(UD, { recursive: true, force: true }); } catch { /* si quedó algo abierto, se pisa abajo */ }
fs.mkdirSync(path.join(UD, 'work-states'), { recursive: true });
const copiar = (rel) => {
  try { fs.cpSync(path.join(REAL, rel), path.join(UD, rel), { recursive: true }); return true; } catch { return false; }
};
let pestanas = 0;
try {
  const tabs = JSON.parse(fs.readFileSync(path.join(REAL, 'open-tabs.json'), 'utf8'));
  fs.writeFileSync(path.join(UD, 'open-tabs.json'), JSON.stringify(tabs));
  for (const t of tabs.tabs || []) {
    const id = t?.template?.id;
    if (id && copiar(path.join('work-states', `${id}.json`))) pestanas++;
  }
} catch { /* sin pestañas guardadas: arranca vacía */ }
copiar('templates.json');
copiar('paper-presets.json');
copiar('jobs');
// A PROPÓSITO no se copian: intake-config.json (pedidos), rotulos-config.json
// (apunta a la carpeta compartida de rótulos), color-calibrations (corrección de
// color) ni printer-devmodes. Así la vista previa no puede tocar nada de eso.

// Plotter: corte por QR y relay APAGADOS, y los cortes "guardados" van a la copia.
let q = {};
try { q = JSON.parse(fs.readFileSync(path.join(REAL, 'qrcut-config.json'), 'utf8')); } catch { /* sin config */ }
fs.mkdirSync(path.join(UD, 'cortes'), { recursive: true });
fs.writeFileSync(path.join(UD, 'qrcut-config.json'), JSON.stringify({
  ...q, activo: false, relayActivo: false, cortesDir: path.join(UD, 'cortes'),
}));

app.setPath('userData', UD);

if (OCULTA) {
  BrowserWindow.prototype.show = function () {};
  BrowserWindow.prototype.focus = function () {};
}

// ── Acciones que salen de la PC: bloqueadas ────────────────────────────────
const NO = 'Esto es la VISTA PREVIA: acá no se imprime, no se corta y no se comparte nada. Hacelo desde la app de siempre.';
const BLOQUEADAS = [
  'print:pdf', 'quickprint:print-pdf', 'quickprint:photos-print',
  'plotter:send-cut',
  'templates:share', 'templates:delete-shared',
  'color:share', 'color:delete-shared', 'color:set-manual-printer',
  'paper-presets:sync-push',
  'intake:set-active', 'intake:set-config', 'intake:poll-now', 'intake:publish-catalog', 'intake:publish-config',
  'rotulos:publish-web', 'rotulos:web-quitar-modelo', 'rotulos:migrate-to-shared',
  'busca2:publish-mazo', 'busca2:update-mazo', 'busca2:delete-mazo', 'busca2:renovar-cache',
  'qrcut:set-config', 'qrcut:reconnect', 'qrcut:force-release', 'qrcut:allow-firewall',
  'print:open-printer-config', 'print:reset-printer-config',
];
app.whenReady().then(() => {
  const hechas = [];
  for (const canal of BLOQUEADAS) {
    try {
      ipcMain.removeHandler(canal);
      ipcMain.handle(canal, () => ({ ok: false, error: NO }));
      hechas.push(canal);
    } catch { /* canal que no existe en esta versión */ }
  }
  log('userData:', app.getPath('userData'));
  log('pestañas copiadas:', pestanas);
  log('acciones bloqueadas:', hechas.length, 'de', BLOQUEADAS.length);
  log('empaquetada (buscaría actualizaciones):', app.isPackaged);
});

// ── Ventana: título claro y cierre de verdad ───────────────────────────────
app.on('browser-window-created', (_e, win) => {
  win.on('page-title-updated', (e) => { e.preventDefault(); win.setTitle(TITULO); });
  try { win.setTitle(TITULO); } catch { /* noop */ }
  // Cerrar = salir (la app de verdad se esconde en la bandeja; acá no).
  win.on('close', () => { app.isQuitting = true; });
  win.on('closed', () => { app.quit(); });
});

if (OCULTA) {
  app.on('web-contents-created', (_e, wc) => {
    wc.once('did-finish-load', () => {
      if (!wc.getURL().includes('index.html')) return;
      setTimeout(async () => {
        try {
          const win = BrowserWindow.fromWebContents(wc);
          log('título de la ventana:', win.getTitle());
          log('barra nueva a la vista:', await wc.executeJavaScript(`!!document.querySelector('[data-barra=arriba]')`, true));
          log('pestañas abiertas en la ventana:', await wc.executeJavaScript(`document.querySelectorAll('[data-fila=trabajo]').length ? document.title + ' / ' + [...document.querySelectorAll('button')].filter(b => b.title === 'Cerrar pestaña' || /Cerrar/.test(b.getAttribute('aria-label') || '')).length : '?'`, true));
          const r = await wc.executeJavaScript(`window.printlayout.print ? 'hay api de impresión' : 'sin api'`, true).catch((e) => 'err ' + e.message);
          log('api:', r);
          const qc = JSON.parse(fs.readFileSync(path.join(UD, 'qrcut-config.json'), 'utf8'));
          log('corte por QR activo:', qc.activo, '| relay activo:', qc.relayActivo);
          log('hay config de pedidos en la copia:', fs.existsSync(path.join(UD, 'intake-config.json')));
        } catch (err) { log('FALLO', err && err.stack || err); }
        log('FIN');
        app.isQuitting = true;
        app.exit(0);
      }, 9000);
    });
  });
  setTimeout(() => { log('TIEMPO AGOTADO'); app.exit(2); }, 60000);
}
