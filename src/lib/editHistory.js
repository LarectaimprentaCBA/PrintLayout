// Historial de cambios de una ventana (recortar / editar imagen): deshacer y
// rehacer con Ctrl+Z / Ctrl+Y. PURO: guarda "fotos" del estado como texto.
//
//   const h = createHistory();
//   record(h, foto)        → anota un paso nuevo (si cambió algo)
//   undo(h, fotoDeAhora)   → la foto a la que hay que volver (o null)
//   redo(h, fotoDeAhora)   → la foto siguiente (o null)

export const HISTORY_MAX = 100;

export function createHistory() {
  return { entries: [], index: -1 };
}

/** Anota un paso. Devuelve true si se anotó (false si era igual al actual). */
export function record(h, snap) {
  if (typeof snap !== 'string') return false;
  if (h.index >= 0 && h.entries[h.index] === snap) return false;
  // Un cambio nuevo después de deshacer borra lo que se podía rehacer.
  h.entries = h.entries.slice(0, h.index + 1);
  h.entries.push(snap);
  if (h.entries.length > HISTORY_MAX) h.entries = h.entries.slice(h.entries.length - HISTORY_MAX);
  h.index = h.entries.length - 1;
  return true;
}

// `current` = la foto de AHORA. Puede no estar anotada todavía (los pasos se
// anotan un instante después del cambio): en ese caso cuenta como un paso más.
function sinAnotar(h, current) {
  return typeof current === 'string' && h.index >= 0 && h.entries[h.index] !== current;
}

export function canUndo(h, current) {
  return h.index > 0 || sinAnotar(h, current);
}

export function canRedo(h, current) {
  return h.index < h.entries.length - 1 && !sinAnotar(h, current);
}

/** Un paso atrás. Devuelve la foto a restaurar, o null si no hay más. */
export function undo(h, current) {
  if (sinAnotar(h, current)) record(h, current);
  if (h.index <= 0) return null;
  h.index -= 1;
  return h.entries[h.index];
}

/** Un paso adelante. Devuelve la foto a restaurar, o null si no hay. */
export function redo(h, current) {
  if (!canRedo(h, current)) return null;
  h.index += 1;
  return h.entries[h.index];
}
