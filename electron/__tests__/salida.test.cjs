// Salir / "Reiniciar e instalar" con cosas en curso (auditoría M8.10).
//
// Antes se salía sin mirar si había un corte yendo al plotter, un corte de otra
// PC pasando por esta (portero) o una impresión mandándose; y lo último que se
// tocó (esperando los 800 ms del auto-guardado) podía no llegar al disco.
// Se prueba la parte que no necesita Electron (electron/salida.cjs) con una
// ventana y un ipcMain de mentira.
//
// Corre con: node electron/__tests__/salida.test.cjs
'use strict';
const { EventEmitter } = require('node:events');
const {
  trabajosEnCurso, cartelEnCurso, pedirGuardadoYEsperar, estadoActualizacion, instaladorLanzado,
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

  console.log('\n3) Guardar ya antes de salir');
  {
    // Ventana que contesta como la de verdad: guarda (manda el guardado al main)
    // y después el "listo", en ese orden.
    const ipc = new EventEmitter();
    const orden = [];
    const win = {
      isDestroyed: () => false,
      webContents: {
        send: (canal, id) => {
          if (canal !== 'app:guardar-ya') return;
          setTimeout(() => {
            orden.push('guardado de la pestaña');
            orden.push('listo');
            ipc.emit('app:guardado-listo', {}, id);
          }, 20);
        },
      },
    };
    const t0 = Date.now();
    const r = await pedirGuardadoYEsperar(win, ipc, 3000);
    check('espera el "listo" de la ventana', r === 'listo', r);
    check('y no espera de más', Date.now() - t0 < 1000, `${Date.now() - t0} ms`);
    check('el guardado llegó antes del listo', orden.join(',') === 'guardado de la pestaña,listo', orden.join());
    check('no queda escuchando', ipc.listenerCount('app:guardado-listo') === 0);

    // Un "listo" de un pedido viejo no cuenta.
    const ipc2 = new EventEmitter();
    const win2 = { isDestroyed: () => false, webContents: { send: () => { setTimeout(() => ipc2.emit('app:guardado-listo', {}, 'otro-pedido'), 5); } } };
    const t1 = Date.now();
    const r2 = await pedirGuardadoYEsperar(win2, ipc2, 200);
    check('un "listo" de otro pedido no cuenta: espera hasta el tope', r2 === 'tope' && Date.now() - t1 >= 190, `${r2} ${Date.now() - t1} ms`);

    // Ventana colgada: se sale igual al tope.
    const r3 = await pedirGuardadoYEsperar({ isDestroyed: () => false, webContents: { send: () => {} } }, new EventEmitter(), 150);
    check('si la ventana no contesta, se sale igual (tope)', r3 === 'tope', r3);
    check('sin ventana no espera', (await pedirGuardadoYEsperar(null, new EventEmitter(), 5000)) === 'sin-ventana');
    check('ventana ya cerrada no espera', (await pedirGuardadoYEsperar({ isDestroyed: () => true, webContents: {} }, new EventEmitter(), 5000)) === 'sin-ventana');
    const r4 = await pedirGuardadoYEsperar({ isDestroyed: () => false, webContents: { send: () => { throw new Error('se fue'); } } }, new EventEmitter(), 5000);
    check('si mandar el pedido falla, no espera', r4 === 'sin-ventana', r4);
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

  console.log(`\nsalida: ${ok} OK, ${mal} fallas`);
  process.exit(mal ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
