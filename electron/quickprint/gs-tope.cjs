// Tope de tiempo para el Ghostscript de "Imprimir con PrintLayout" (PDF).
//
// Antes GS corría sin límite: con un PDF dañado o que lo hace colgar, la
// ventana quedaba "Preparando…" para siempre y el proceso seguía comiendo CPU.
// Ahora cada proceso GS que lanza la app tiene un tope proporcional a las
// páginas que le tocan; si se pasa, se corta ESE proceso (por su PID, nunca por
// nombre) y se avisa. Sin Electron, para poder probarlo solo con node.
'use strict';

// Generoso a propósito: una hoja SRA3 a 240 ppp tarda de 1 a 15 s, y un PDF
// pesadísimo (2,7 GB) bastante más. El tope es para lo que NO termina nunca, no
// para apurar a los pesados.
const TOPE_BASE_MS = 2 * 60 * 1000;     // arrancar y abrir el PDF
const TOPE_POR_PAGINA_MS = 60 * 1000;   // cada página que rasteriza ese proceso
const TOPE_CONTAR_MS = 2 * 60 * 1000;   // contar páginas (no rasteriza)

function topeGsMs(paginas) {
  const n = Math.max(1, Math.floor(Number(paginas) || 1));
  return TOPE_BASE_MS + TOPE_POR_PAGINA_MS * n;
}

// "3 min", "1 min 30 s", "45 s": para el aviso.
function duracionTexto(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60), r = s % 60;
  return r ? `${m} min ${r} s` : `${m} min`;
}

/**
 * Le pone un reloj a un proceso ya lanzado. Si no terminó a los `topeMs`, lo
 * corta (proc.kill(): en Windows, TerminateProcess sobre ESE PID solamente).
 * @returns {{ vencido: () => boolean, listo: () => void }}
 *   vencido(): si se cortó por tiempo. listo(): llamarlo al terminar (para el reloj).
 */
function conTope(proc, topeMs, alCortar) {
  let corto = false;
  const reloj = setTimeout(() => {
    corto = true;
    try { proc.kill(); } catch (_) { /* ya no estaba */ }
    try { if (typeof alCortar === 'function') alCortar(); } catch (_) { /* noop */ }
  }, Math.max(1, Number(topeMs) || 1));
  if (reloj && typeof reloj.unref === 'function') reloj.unref();
  return {
    vencido: () => corto,
    listo: () => clearTimeout(reloj),
  };
}

function avisoTopeRasterizar(first, last, topeMs) {
  const cuales = first === last ? `la página ${first}` : `las páginas ${first} a ${last}`;
  return `Ghostscript tardó más de ${duracionTexto(topeMs)} con ${cuales} y se cortó. `
    + 'El PDF puede estar dañado o ser demasiado pesado: probá abrirlo y guardarlo de nuevo, o imprimir menos páginas por vez.';
}

module.exports = {
  topeGsMs, conTope, duracionTexto, avisoTopeRasterizar,
  TOPE_CONTAR_MS, TOPE_BASE_MS, TOPE_POR_PAGINA_MS,
};
