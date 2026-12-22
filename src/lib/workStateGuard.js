// Reglas del auto-guardado del "trabajo en curso" de cada pestaña (work-states).
// Auditoría G4.3: al reabrir la app cada pestaña lee su trabajo del disco en
// segundo plano. Mientras no terminó de leerse (o si la lectura falló) la
// pestaña está vacía EN MEMORIA, pero en el disco sigue el trabajo: el
// auto-guardado no puede tomar ese vacío por "el usuario lo vació" y borrarlo
// o pisarlo. Puro (sin React ni electron) para poder probarlo en node.
//
// Estado de la lectura del disco, por plantilla:
//   'pending' → se está leyendo; 'loaded' → leída (había algo o no había nada);
//   'failed'  → no se pudo leer (archivo roto, disco): NO es "no hay nada".
//   undefined → nunca se leyó porque no hay disco (navegador sin electron).

// ¿El estado tiene trabajo? (alguna imagen o alguna celda asignada)
export function workStateHasContent(state) {
  if (!state) return false;
  if (Array.isArray(state.images) && state.images.length > 0) return true;
  // Mismo criterio que tenía el auto-guardado: celda ocupada = distinta de null.
  const ocupada = (arr) => Array.isArray(arr) && arr.some((x) => x !== null);
  return ocupada(state.assignmentsFront) || ocupada(state.assignmentsBack);
}

// Qué hace el auto-guardado: 'save' (escribir), 'delete' (borrar el archivo
// porque el usuario la vació) o 'skip' (no tocar el disco).
export function decideAutosave({ loadStatus, hasContent, onDisk }) {
  // Todavía se está leyendo: lo que hay en pantalla no es el trabajo real.
  if (loadStatus === 'pending') return 'skip';
  // Con trabajo se guarda, aunque la lectura haya fallado: el guardado aparta
  // el archivo roto antes de escribir (work-states-store.cjs), no lo pierde.
  if (hasContent) return 'save';
  // Vacía porque no se pudo leer: jamás borrar lo que quedó en el disco.
  if (loadStatus === 'failed') return 'skip';
  return onDisk ? 'delete' : 'skip';
}

// Al volver a una pestaña que ya tiene estado en memoria: ¿se usa ese estado,
// o se vuelve a leer del disco? Si la lectura había fallado y en memoria no
// hay nada, se reintenta (puede haber sido un error de un momento).
export function shouldRestoreFromMemory({ inMemory, loadStatus }) {
  if (!inMemory) return false;
  if (loadStatus === 'failed' && !workStateHasContent(inMemory)) return false;
  return true;
}

// ¿Lo leído del disco tiene la forma de un trabajo? null = no había nada.
export function isValidDiskState(disk) {
  return !!disk && Array.isArray(disk.images) && Array.isArray(disk.assignmentsFront);
}
