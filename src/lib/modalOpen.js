// ¿Hay una ventana abierta encima de la pantalla principal (imprimir, editor de
// imagen, nuevo trabajo, avisos…)? Todas las ventanas de la app son un fondo
// "fixed inset-0" con z-50 (o z-[60] las que van encima de otra). Mientras hay
// una, las teclas son de esa ventana: Supr no borra el casillero de atrás,
// Ctrl+W no cierra la pestaña, Ctrl+Tab no cambia de trabajo (auditoría m9.12).
// `doc` se puede pasar para probar sin navegador.

const SELECTOR = '.fixed.inset-0.z-50, .fixed.inset-0.z-\\[60\\]';

export function windowOpen(doc = typeof document !== 'undefined' ? document : null) {
  try {
    return !!doc?.querySelector?.(SELECTOR);
  } catch {
    return false;
  }
}

export const MODAL_SELECTOR = SELECTOR;
