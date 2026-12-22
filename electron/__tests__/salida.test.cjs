// Salir / "Reiniciar e instalar" con cosas en curso (auditoría M8.10).
//
// Antes se salía sin mirar si había un corte yendo al plotter, un corte de otra
// PC pasando por esta (portero) o una impresión mandándose; y lo último que se
// tocó (esperando los 800 ms del auto-guardado) podía no llegar al disco.
// Se prueba la parte que no necesita Electron (electron/salida.cjs) con una
// ventana de mentira.
//
// Corre con: node electron/__tests__/salida.test.cjs
'use strict';
const {
  trabajosEnCurso, cartelEnCurso, pedirGuardadoYEsperar, estadoActualizacion, instaladorLanzado, VACIAR_JS,
} = require('../salida.cjs');

let ok = 0, mal = 0;
const check = (n, c, e = '') => {
  if (c) { ok++; console.log(`  ok   ${n}`); }
  else { mal++; console.log(`  FALLA ${n}  ${e}`); }
};

(async () => {
  console.log('\n1) Qué hay en curso');
  {
    check('nada en curso → no se pregunta', trabajosEnCurso({ qr: { lockOwner: null, plotterQueue: 0 }, impresiones: 0 }).length === 0);
    check('sin datos → no se pregunta (no rompe)', trabajosEnCurso().length === 0 && trabajosEnCurso({ qr: null }).length === 0);
    const corte = trabajosEnCurso({ qr: { lockOwner: 'directo-local' } });
    check('corte directo al plotter', corte.length === 1 && /plotter/.test(corte[0]), corte.join());
    const portero = trabajosEnCurso({ qr: { lockOwner: 'relay:192.168.100.40' } });
    check('corte de otra PC por el portero', portero.length === 1 && /otra PC/.test(portero[0]), portero.join());
    const conectado = trabajosEnCurso({ qr: { relayClient: '192.168.100.40' } });
    check('otra PC conectada al portero', conectado.length === 1 && /otra PC/.test(conectado[0]), conectado.join());
    const cola = trabajosEnCurso({ qr: { lockOwner: 'directo-local', plotterQueue: 2, relayQueue: 1 } });
    check('cortes en espera (sin contar dos veces los del portero)', cola.length === 2 && /2 cortes/.test(cola[1]), cola.join(' | '));
    const imp = trabajosEnCurso({ impresiones: 1 });
    check('una impresión mandándose', imp.length === 1 && /impresión/.test(imp[0]), imp.join());
    check('varias impresiones', /2 impresiones/.test(trabajosEnCurso({ impresiones: 2 })[0] || ''));
  }

  console.log('\n2) El cartel');
  {
    const c = cartelEnCurso(['un corte se está mandando al plotter', 'se está mandando una impresión'], 'salir');
    check('nombra cada cosa', c.detail.includes('corte') && c.detail.includes('impresión'), c.detail);
    check('lo marcado es Cancelar (no se corta nada por apretar Enter)', c.buttons[c.defaultId] === 'Cancelar' && c.cancelId === c.defaultId);
    check('dice "Salir igual"', c.buttons[0] === 'Salir igual');
    const a = cartelEnCurso(['x'], 'actualizar');
    check('al actualizar dice "Reiniciar igual"', a.buttons[0] === 'Reiniciar igual' && /actualizaci/.test(a.message));
  }

  console.log('\n3) Guardar ya antes de salir (window.printlayoutFlushPendingSaves)');
  {
    // Ventana falsa que evalúa el JS que manda el main contra un "window" propio.
    const ventana = (win) => ({
      isDestroyed: () => false,
      webContents: { executeJavaScript: (code) => Promise.resolve(new Function('window', `return (${code});`)(win)) },
    });
    const guardados = [];
    const conFuncion = { printlayoutFlushPendingSaves: () => new Promise((r) => setTimeout(() => { guardados.push('pestañas y trabajo'); r({ ok: true, count: 2 }); }, 20)) };
    const t0 = Date.now();
    const r = await pedirGuardadoYEsperar(ventana(conFuncion), 3000);
    check('espera a que termine de guardar', r === 'listo' && guardados.length === 1, `${r} ${guardados.join()}`);
    check('y no espera de más', Date.now() - t0 < 1000, `${Date.now() - t0} ms`);
    check('el código que manda chequea que la función exista', /printlayoutFlushPendingSaves \?/.test(VACIAR_JS));

    const r2 = await pedirGuardadoYEsperar(ventana({}), 3000);
    check('ventana sin la función (versión vieja): sigue sin esperar', r2 === 'sin-funcion', r2);

    const colgada = { printlayoutFlushPendingSaves: () => new Promise(() => {}) };
    const t1 = Date.now();
    const r3 = await pedirGuardadoYEsperar(ventana(colgada), 150);
    check('si no termina, se sale igual al tope', r3 === 'tope' && Date.now() - t1 >= 140, `${r3} ${Date.now() - t1} ms`);

    const r4 = await pedirGuardadoYEsperar({ isDestroyed: () => false, webContents: { executeJavaScript: () => Promise.reject(new Error('se fue')) } }, 5000);
    check('si la ventana falla, no espera', r4 === 'error', r4);
    check('sin ventana no espera', (await pedirGuardadoYEsperar(null, 5000)) === 'sin-ventana');
    check('ventana ya cerrada no espera', (await pedirGuardadoYEsperar({ isDestroyed: () => true, webContents: {} }, 5000)) === 'sin-ventana');
  }

  console.log('\n4) "Reiniciar e instalar" recién con la descarga terminada (M8.4)');
  {
    const bajando = estadoActualizacion({ descargada: null, version: '0.1.244', actual: '0.1.243' });
    check('hay nueva pero bajando: NO está lista (no sale el cartel)', bajando.hayNueva && !bajando.lista && bajando.bajando, JSON.stringify(bajando));
    const lista = estadoActualizacion({ descargada: '0.1.244', version: '0.1.244', actual: '0.1.243' });
    check('descargada: lista', lista.lista && !lista.bajando, JSON.stringify(lista));
    const igual = estadoActualizacion({ descargada: '0.1.243', version: '0.1.243', actual: '0.1.243' });
    check('la misma versión que la instalada: nada', !igual.hayNueva && !igual.lista && !igual.bajando, JSON.stringify(igual));
    const sinDato = estadoActualizacion({ descargada: null, version: null, actual: '0.1.243' });
    check('sin versión conocida: nada', !sinDato.hayNueva && !sinDato.lista);
    check('instalador lanzado (quitAndInstallCalled true)', instaladorLanzado({ quitAndInstallCalled: true }) === true);
    check('no lo pudo lanzar (quitAndInstallCalled false)', instaladorLanzado({ quitAndInstallCalled: false }) === false);
    check('sin el dato: se asume que sí (como antes)', instaladorLanzado({}) === true && instaladorLanzado(null) === true);
  }

  console.log('\n5) Si "Reiniciar e instalar" no puede lanzar el instalador, un solo cartel');
  {
    const { quitAndInstallSinCartel, errorUpdaterVisible } = require('../salida.cjs');
    // Un updater de mentira que hace lo mismo que electron-updater sin instalador:
    // emite su 'error' DURANTE quitAndInstall y deja quitAndInstallCalled en false.
    const estado = { instalando: false };
    const carteles = [];
    const falso = {
      quitAndInstallCalled: false,
      quitAndInstall() { const e = new Error('Instalador borrado por el antivirus'); if (errorUpdaterVisible(e, estado)) carteles.push(e.message); },
    };
    const lanzado = quitAndInstallSinCartel(falso, estado);
    check('no se lanzó', lanzado === false);
    check('el error de ese momento no sale como "No se pudo buscar actualizaciones"', carteles.length === 0, JSON.stringify(carteles));
    check('la marca se apaga al volver', estado.instalando === false);
    check('el mensaje de "no hay instalador" nunca sale como cartel de búsqueda', !errorUpdaterVisible(new Error("No update filepath provided, can't quit and install"), { instalando: false }));
    check('un error al buscar (red) sí se muestra', errorUpdaterVisible(new Error('net::ERR_NAME_NOT_RESOLVED'), { instalando: false }));
    const explota = { quitAndInstall() { throw new Error('boom'); } };
    let tiro = false;
    try { quitAndInstallSinCartel(explota, estado); } catch (_) { tiro = true; }
    check('si quitAndInstall tira, la marca igual se apaga', tiro && estado.instalando === false);
  }

  console.log(`\nsalida: ${ok} OK, ${mal} fallas`);
  process.exit(mal ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
