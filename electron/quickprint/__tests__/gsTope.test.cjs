// Tope de tiempo del Ghostscript en "Imprimir con PrintLayout" (PDF).
//
// Antes GS corría sin límite: un PDF que lo cuelga dejaba la ventana
// "Preparando…" para siempre. Ahora cada proceso GS tiene un tope proporcional a
// sus páginas; si se pasa, se corta SOLO ese proceso (por su PID) y se avisa.
//
// Se prueba con procesos de verdad (node que no termina nunca) en lugar de GS,
// con topes cortos.
//
// Corre con: node electron/quickprint/__tests__/gsTope.test.cjs
'use strict';
const { spawn } = require('node:child_process');
const {
  topeGsMs, conTope, duracionTexto, avisoTopeRasterizar, TOPE_BASE_MS, TOPE_POR_PAGINA_MS,
} = require('../gs-tope.cjs');

let ok = 0, mal = 0;
const check = (nombre, cond, extra = '') => {
  if (cond) { ok++; console.log('  OK  ', nombre); }
  else { mal++; console.log('  FALLA', nombre, extra); }
};
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch (_) { return false; } };
const colgado = () => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { windowsHide: true });
const terminado = (proc) => new Promise((r) => {
  if (proc.exitCode !== null || proc.signalCode !== null) return r();
  proc.on('close', () => r());
});

(async () => {
  console.log('\n1) El tope crece con las páginas y es generoso');
  check('1 página: 3 min', topeGsMs(1) === TOPE_BASE_MS + TOPE_POR_PAGINA_MS && topeGsMs(1) === 3 * 60 * 1000, String(topeGsMs(1)));
  check('10 páginas: más que 1', topeGsMs(10) > topeGsMs(1));
  check('proporcional: cada página suma lo mismo', topeGsMs(10) - topeGsMs(9) === TOPE_POR_PAGINA_MS);
  check('dato raro (0, NaN): como 1 página', topeGsMs(0) === topeGsMs(1) && topeGsMs(NaN) === topeGsMs(1));
  check('texto del tiempo', duracionTexto(180000) === '3 min' && duracionTexto(90000) === '1 min 30 s' && duracionTexto(45000) === '45 s',
    `${duracionTexto(180000)} / ${duracionTexto(90000)} / ${duracionTexto(45000)}`);
  const aviso = avisoTopeRasterizar(3, 7, topeGsMs(5));
  check('el aviso dice qué páginas y cuánto se esperó', /páginas 3 a 7/.test(aviso) && /7 min/.test(aviso), aviso);
  check('una sola página en singular', /la página 4 /.test(avisoTopeRasterizar(4, 4, 1000)));

  console.log('\n2) Un proceso colgado se corta al tope (y solo ése)');
  {
    const victima = colgado();
    const vecino = colgado(); // otro proceso que NO es de este tope: no se toca
    let avisado = false;
    const t0 = Date.now();
    const tope = conTope(victima, 400, () => { avisado = true; });
    await terminado(victima);
    tope.listo();
    const ms = Date.now() - t0;
    check('se cortó por tiempo', tope.vencido() === true);
    check('avisó', avisado);
    check('alrededor del tope (no antes)', ms >= 380 && ms < 5000, `${ms} ms`);
    check('el proceso ya no existe', !vivo(victima.pid), String(victima.pid));
    check('el otro proceso sigue vivo', vivo(vecino.pid), String(vecino.pid));
    vecino.kill();
    await terminado(vecino);
  }

  console.log('\n3) Un proceso que termina a tiempo no se marca ni se corta');
  {
    const rapido = spawn(process.execPath, ['-e', 'process.exit(0)'], { windowsHide: true });
    let avisado = false;
    const tope = conTope(rapido, 5000, () => { avisado = true; });
    await terminado(rapido);
    tope.listo();
    await esperar(50);
    check('no vencido', tope.vencido() === false);
    check('sin aviso', !avisado);
    check('salió con su código normal', rapido.exitCode === 0, String(rapido.exitCode));
  }

  console.log('\n4) listo() a tiempo desarma el reloj');
  {
    const p = colgado();
    let avisado = false;
    const tope = conTope(p, 200, () => { avisado = true; });
    tope.listo();
    await esperar(400);
    check('no lo cortó', vivo(p.pid) && !tope.vencido() && !avisado);
    p.kill();
    await terminado(p);
  }

  console.log('\n5) Cableado en la impresión rápida: el "Ghostscript" se cuelga → error claro');
  {
    // Electron de mentira (solo lo que service.cjs toca al cargar e iniciar).
    const handlers = new Map();
    require.cache[require.resolve('electron')] = {
      id: 'electron', filename: 'electron', loaded: true,
      exports: { app: { getPath: () => require('node:os').tmpdir() }, BrowserWindow: { fromWebContents: () => null }, ipcMain: { handle: (n, f) => handlers.set(n, f) } },
    };
    // Tope corto para la prueba (service.cjs lo toma al cargarse).
    const gsTope = require('../gs-tope.cjs');
    const topeReal = gsTope.topeGsMs;
    gsTope.topeGsMs = (n) => 300 * Math.max(1, n);
    delete require.cache[require.resolve('../service.cjs')];
    const service = require('../service.cjs');
    gsTope.topeGsMs = topeReal;
    const logs = [];
    // cmd.exe con argumentos que no entiende queda esperando para siempre: hace
    // de Ghostscript colgado. Solo se corta ESE proceso.
    const cmd = require('node:path').join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
    const os = require('node:os');
    const fs = require('node:fs');
    const outDir = fs.mkdtempSync(require('node:path').join(os.tmpdir(), 'pl-gstope-'));
    service.init({
      ghostscriptBin: () => cmd, GHOSTSCRIPT_DIR: outDir,
      appendDebugLog: (m) => logs.push(m), resolvePrintHelper: () => null, devmodeFilePath: () => null,
    });
    const t0 = Date.now();
    const r = await service._rasterizeRange('C:/no/existe.pdf', outDir, 240, 2, 3);
    const ms = Date.now() - t0;
    check('vuelve con error (no se queda esperando)', r && r.ok === false && r.timedOut === true, JSON.stringify(r));
    check('a los ~600 ms (2 páginas × 300)', ms >= 550 && ms < 8000, `${ms} ms`);
    check('el aviso nombra las páginas', /páginas 2 a 3/.test(r.error || ''), r.error);
    check('queda anotado en el registro con el pid', logs.some((m) => /se cortó \(pid \d+\)/.test(m)), logs.join(' | '));
    const pid = Number(((logs.join(' ').match(/pid (\d+)/) || [])[1]) || 0);
    check('ese proceso ya no existe', pid > 0 && !vivo(pid), String(pid));
    try { fs.rmSync(outDir, { recursive: true, force: true }); } catch (_) { /* nada */ }
  }

  console.log(`\ngsTope: ${ok} OK, ${mal} fallas`);
  process.exit(mal ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
