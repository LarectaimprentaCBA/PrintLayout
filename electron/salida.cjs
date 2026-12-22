// Salir de la app (menú "Salir" de la bandeja) o "Reiniciar e instalar".
//
// Antes (auditoría M8.10) se salía sin mirar si había un corte yendo al
// plotter, un corte de otra PC pasando por esta (portero) o una impresión
// mandándose: se cortaban a la mitad. Y el auto-guardado espera 800 ms después
// del último cambio, así que lo último que se tocó podía no llegar al disco.
//
// Acá está la parte que se puede probar sin Electron: qué hay en curso, cómo se
// pregunta, y pedirle a la ventana que guarde YA (con tope de tiempo).
'use strict';

// Lo que está pasando ahora, en palabras para la persona. Vacío = nada.
//   qr: qrCutServer.getStatus() ({ lockOwner, plotterQueue, relayClient, relayQueue })
//   impresiones: cuántas impresiones se están mandando (print-core)
function trabajosEnCurso({ qr, impresiones } = {}) {
  const out = [];
  const s = qr || {};
  const dueno = typeof s.lockOwner === 'string' ? s.lockOwner : '';
  if (dueno.startsWith('relay')) out.push('un corte de otra PC está pasando por esta al plotter');
  else if (dueno) out.push('un corte se está mandando al plotter');
  else if (s.relayClient) out.push('otra PC está mandando un corte al plotter a través de esta');
  // Los del portero que esperan el candado figuran en las dos colas: el mayor.
  const enEspera = Math.max(Number(s.plotterQueue) || 0, Number(s.relayQueue) || 0);
  if (enEspera > 0) out.push(enEspera === 1 ? 'hay 1 corte esperando turno para el plotter' : `hay ${enEspera} cortes esperando turno para el plotter`);
  const n = Number(impresiones) || 0;
  if (n > 0) out.push(n === 1 ? 'se está mandando una impresión' : `se están mandando ${n} impresiones`);
  return out;
}

// El cartel para preguntar. accion: 'salir' | 'actualizar'.
// Botón 0 = seguir igual, 1 = Cancelar (el que queda marcado).
function cartelEnCurso(enCurso, accion) {
  const actualizar = accion === 'actualizar';
  return {
    type: 'warning',
    buttons: [actualizar ? 'Reiniciar igual' : 'Salir igual', 'Cancelar'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    title: 'Hay trabajo en curso',
    message: actualizar
      ? 'Si reiniciás ahora para instalar la actualización, se corta lo que está en curso:'
      : 'Si salís ahora, se corta lo que está en curso:',
    detail: `${enCurso.map((t) => `• ${t}`).join('\n')}\n\nEsperá a que termine y volvé a intentar, o elegí "${actualizar ? 'Reiniciar igual' : 'Salir igual'}".`,
  };
}

// Le pide a la ventana principal que guarde ya lo pendiente y espera a que
// termine (o el tope). Usa window.printlayoutFlushPendingSaves(), que expone el
// lado React (devuelve {ok,count} y nunca falla); si la ventana es vieja y no la
// tiene, no hace nada. Nunca rechaza: si la ventana no está o no contesta, sigue.
//   win: BrowserWindow (usa win.webContents.executeJavaScript)
// Devuelve 'listo' | 'sin-funcion' | 'tope' | 'error' | 'sin-ventana'.
const VACIAR_JS = 'window.printlayoutFlushPendingSaves ? Promise.resolve(window.printlayoutFlushPendingSaves()).then(() => true) : false';
function pedirGuardadoYEsperar(win, topeMs = 3000) {
  return new Promise((resolve) => {
    if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed()) || !win.webContents
      || typeof win.webContents.executeJavaScript !== 'function') {
      resolve('sin-ventana');
      return;
    }
    let fin = false;
    const terminar = (v) => { if (!fin) { fin = true; clearTimeout(reloj); resolve(v); } };
    const reloj = setTimeout(() => terminar('tope'), topeMs);
    let p;
    try { p = win.webContents.executeJavaScript(VACIAR_JS, true); } catch (_) { terminar('error'); return; }
    Promise.resolve(p).then((hubo) => terminar(hubo ? 'listo' : 'sin-funcion'), () => terminar('error'));
  });
}

// ── Actualización (auditoría M8.4) ──────────────────────────────────────────
// "Reiniciar e instalar" solo sirve cuando electron-updater TERMINÓ de bajar el
// instalador en esta sesión (evento update-downloaded). Antes el cartel salía
// apenas se sabía que había una nueva; apretarlo a mitad de descarga marcaba la
// app como "cerrándose" sin cerrarla, y la X dejaba de esconderla: quedaba en la
// bandeja sin ventana.
//   descargada: versión (o true) que avisó update-downloaded, o null
//   version: la nueva que se conoce (del chequeo o del instalador pendiente)
function estadoActualizacion({ descargada, version, actual }) {
  const hayNueva = !!version && version !== actual;
  return { hayNueva, lista: !!descargada && hayNueva, bajando: !descargada && hayNueva };
}

// Después de autoUpdater.quitAndInstall(): ¿lanzó el instalador? Si no pudo
// (no hay archivo, el antivirus lo borró), electron-updater no cierra la app y
// deja quitAndInstallCalled en false.
function instaladorLanzado(updater) {
  return !(updater && updater.quitAndInstallCalled === false);
}

// Cuando quitAndInstall() no puede lanzar el instalador, electron-updater
// además emite su 'error' ("No update filepath provided, can't quit and
// install") y la pantalla mostraba un SEGUNDO cartel, engañoso: "No se pudo
// buscar actualizaciones: …" (no estaba buscando nada). El aviso que vale es el
// que ya da "Reiniciar e instalar". Para eso el main llama quitAndInstall por
// acá (marca que se está instalando mientras dura la llamada) y en su 'error'
// pregunta errorUpdaterVisible: los de la instalación quedan solo en el log.
//   estado: objeto del main, { instalando } (lo maneja esta función)
function quitAndInstallSinCartel(updater, estado) {
  estado.instalando = true;
  try {
    updater.quitAndInstall();
  } finally {
    estado.instalando = false;
  }
  return instaladorLanzado(updater);
}

// ¿Este 'error' del updater va a la pantalla como "No se pudo buscar
// actualizaciones"? No si salió de la instalación (mientras se llamaba a
// quitAndInstall, o el mensaje de "no hay instalador"), que ya se avisa aparte.
function errorUpdaterVisible(err, estado) {
  if (estado && estado.instalando) return false;
  const msg = String((err && err.message) || err || '');
  return !/No update filepath provided/i.test(msg);
}

module.exports = {
  trabajosEnCurso, cartelEnCurso, pedirGuardadoYEsperar, estadoActualizacion, instaladorLanzado, VACIAR_JS,
  quitAndInstallSinCartel, errorUpdaterVisible,
};
