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

  // Lo que veía la persona: además del aviso de "Reiniciar e instalar", ese
  // 'error' llegaba a la pantalla como "No se pudo buscar actualizaciones: No
  // update filepath…". Con el mismo manejador que el main, ya no.
  console.log('\n2) Ese error NO sale como segundo cartel ("No se pudo buscar actualizaciones")');
  const { quitAndInstallSinCartel, errorUpdaterVisible } = require('../salida.cjs');
  const estado = { instalando: false };
  const carteles = [];
  autoUpdater.on('error', (e) => { if (errorUpdaterVisible(e, estado)) carteles.push(String(e && e.message || e)); });
  const antes = errores.length;
  const lanzado = quitAndInstallSinCartel(autoUpdater, estado);
  await new Promise((r) => setTimeout(r, 300));
  check('devuelve "no se lanzó"', lanzado === false);
  check('la librería volvió a avisar su error', errores.length > antes, `${antes} -> ${errores.length}`);
  check('pero no llega a la pantalla', carteles.length === 0, JSON.stringify(carteles));
  check('y la marca de "instalando" quedó apagada', estado.instalando === false);
  check('la app sigue abierta', !seCerro);
  // Un error de verdad al BUSCAR (red, servidor) se sigue mostrando.
  autoUpdater.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED'));
  check('un error de red al buscar sí se muestra', carteles.length === 1 && /INTERNET/.test(carteles[0]), JSON.stringify(carteles));

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* nada */ }
  console.log(`\nactualizarSinDescarga: ${pass} OK, ${fail} fallas`);
  app.exit(fail ? 1 : 0);
});
