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

// Ctrl+Z / Ctrl+Y de la hoja principal → 'undo' | 'redo' | null (no es para la
// hoja). No es para la hoja si se está escribiendo en un casillero (el texto
// tiene su propio deshacer) ni si hay una ventana abierta encima: antes, con el
// editor de imagen o Imprimir abiertos, Ctrl+Z deshacía también la hoja de
// atrás sin que se viera (misma regla que la hoja en blanco, 0.1.244).
const ESCRIBIENDO = 'input, textarea, select, [contenteditable="true"]';

export function undoRedoAction(e, doc = typeof document !== 'undefined' ? document : null) {
  if (!e || !(e.ctrlKey || e.metaKey)) return null;
  const key = String(e.key || '').toLowerCase();
  if (key !== 'z' && key !== 'y') return null;
  const t = e.target;
  if (t && typeof t.closest === 'function' && t.closest(ESCRIBIENDO)) return null;
  const active = doc?.activeElement;
  if (active && typeof active.matches === 'function' && active.matches(ESCRIBIENDO)) return null;
  if (windowOpen(doc)) return null;
  return key === 'z' ? 'undo' : 'redo';
}
