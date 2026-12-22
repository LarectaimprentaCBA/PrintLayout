// "Guardá ya": al salir de la app (menú Salir de la bandeja, o Reiniciar e
// instalar), el main le pide a la ventana que escriba en el disco lo que el
// auto-guardado todavía tenía esperando sus 800 ms, y espera el "listo" antes
// de cerrar (auditoría M8.10). Cada auto-guardado escucha este evento y guarda
// en el momento (useTabs, useLayoutEditor).
//
// El orden importa y es lo que hace que funcione: los guardados salen hacia el
// main ANTES que el "listo" (mismo canal, en orden), y el main los escribe al
// disco al recibirlos.

export const EVENTO_GUARDAR_YA = 'printlayout:guardar-ya';

// Para los hooks: corre `fn` cuando el main pide guardar ya. Devuelve la baja.
export function escucharGuardarYa(fn) {
  if (typeof window === 'undefined' || !window.addEventListener) return () => {};
  window.addEventListener(EVENTO_GUARDAR_YA, fn);
  return () => window.removeEventListener(EVENTO_GUARDAR_YA, fn);
}

// Para el arranque de la ventana principal: conecta el pedido del main con el
// evento. Sin preload (navegador, pruebas) no hace nada.
export function conectarGuardarYa() {
  const api = typeof window !== 'undefined' ? window.printlayout?.app : null;
  if (!api?.onGuardarYa) return () => {};
  return api.onGuardarYa(() => {
    try {
      const ev = typeof Event === 'function' ? new Event(EVENTO_GUARDAR_YA) : { type: EVENTO_GUARDAR_YA };
      window.dispatchEvent(ev);
    } catch (err) {
      console.warn('[guardar-ya] fallo al guardar antes de salir:', err);
    }
  });
}
