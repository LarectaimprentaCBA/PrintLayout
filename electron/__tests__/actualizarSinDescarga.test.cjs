// "Reiniciar e instalar" con la descarga sin terminar (auditoría M8.4), contra
// el electron-updater DE VERDAD (no baja nada ni instala: en esta sesión no hay
// ningún instalador descargado, que es justamente el caso a probar).
//
// Lo que hay que saber de la librería para que el arreglo funcione: sin
// instalador, quitAndInstall() NO cierra la app y deja quitAndInstallCalled en
// false. Con eso el main deshace el "me estoy cerrando" (si no, la X cerraba la
// ventana en vez de esconderla y la app quedaba en la bandeja sin ventana).
//
// Corre con: npx electron electron/__tests__/actualizarSinDescarga.test.cjs
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-update-'));
app.setPath('userData', tmp);

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};

let seCerro = false;
app.on('before-quit', () => { seCerro = true; });
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  const { autoUpdater } = require('electron-updater');
  const { instaladorLanzado } = require('../salida.cjs');
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  const errores = [];
  autoUpdater.on('error', (e) => errores.push(String(e && e.message || e)));

  console.log('\n1) Apretar "Reiniciar e instalar" sin instalador descargado');
  autoUpdater.quitAndInstall();
  await new Promise((r) => setTimeout(r, 300));
  check('la librería no cierra la app', !seCerro);
  check('y deja quitAndInstallCalled en false', autoUpdater.quitAndInstallCalled === false, String(autoUpdater.quitAndInstallCalled));
  check('el main lo detecta como "no se lanzó"', instaladorLanzado(autoUpdater) === false);
  check('(avisa un error, que el main traduce)', errores.length >= 1, JSON.stringify(errores));

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* nada */ }
  console.log(`\nactualizarSinDescarga: ${pass} OK, ${fail} fallas`);
  app.exit(fail ? 1 : 0);
});
