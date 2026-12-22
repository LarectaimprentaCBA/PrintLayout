// Guardados automáticos que todavía están esperando su turno (el auto-guardado
// espera 800 ms después del último cambio). Al salir de la app o al instalar
// una actualización hay que hacerlos YA, si no el último cambio se pierde
// (auditoría m4.12 / M8.10).
//
// Cada parte que auto-guarda (el trabajo de cada pestaña, la lista de pestañas)
// anota acá una función que hace su guardado pendiente en el momento y devuelve
// una promesa. Se corren:
//   - solas en el 'beforeunload' de la ventana (cada parte escucha el suyo), y
//   - a pedido del proceso principal antes de cerrar, que puede esperarlas:
//       await win.webContents.executeJavaScript(
//         'window.printlayoutFlushPendingSaves ? window.printlayoutFlushPendingSaves() : null')
//     → resuelve cuando terminaron de escribirse (o fallaron), nunca rechaza.

const flushers = new Set();

/** Ejecuta YA todos los guardados pendientes. Resuelve cuando terminaron. */
export async function flushPendingSaves() {
  const promesas = [];
  for (const f of [...flushers]) {
    try { promesas.push(Promise.resolve(f())); } catch (err) { promesas.push(Promise.reject(err)); }
  }
  const r = await Promise.allSettled(promesas);
  return { ok: r.every((x) => x.status === 'fulfilled'), count: r.length };
}

/** Anota una función de guardado pendiente. Devuelve cómo sacarla. */
export function registerPendingSave(fn) {
  flushers.add(fn);
  if (typeof window !== 'undefined' && window) window.printlayoutFlushPendingSaves = flushPendingSaves;
  return () => { flushers.delete(fn); };
}
