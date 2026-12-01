// En cuántos trabajos se manda una impresión y qué lleva cada uno. Función pura
// (sin Electron ni disco) para poder testearla sola.
//
// "Juegos completos" (lo de siempre): UN trabajo con todas las hojas y COPIES=N;
// la impresora repite el juego entero (1, 2, 3 … y otra vez).
//
// "Hoja por hoja": UN TRABAJO POR HOJA, cada uno con COPIES=N. Así salen las N
// copias de la hoja 1, después las N de la 2, etc. Se hace así —y no pidiéndole
// "sin intercalar" al driver— porque cada driver intercala a su manera (el de la
// Ricoh ignora ese dato y manda juegos igual). Un trabajo de una sola hoja no
// tiene nada que intercalar: sale igual en todas las máquinas. Además cada hoja
// viaja UNA sola vez (no N veces) y la impresora la repite sin frenar mientras
// le llega la siguiente.
'use strict';

/**
 * @param {number} pageCount  hojas a imprimir (ya filtradas por el rango elegido)
 * @param {number} copies     copias pedidas
 * @param {boolean} [collate] false = hoja por hoja; cualquier otra cosa = juegos
 * @returns {{pages:number[], copies:number, label:string}[]}  pages = índices 0-based
 */
function planPrintJobs(pageCount, copies, collate) {
  const n = Math.max(0, Math.floor(Number(pageCount) || 0));
  const c = Math.max(1, Math.floor(Number(copies) || 1));
  if (n === 0) return [];
  const todas = Array.from({ length: n }, (_, i) => i);
  if (collate === false && c > 1 && n > 1) {
    return todas.map((i) => ({ pages: [i], copies: c, label: `hoja ${i + 1} de ${n}` }));
  }
  return [{ pages: todas, copies: c, label: '' }];
}

module.exports = { planPrintJobs };
