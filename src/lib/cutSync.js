// El .plt de la carpeta de cortes QR se reescribe solo cuando el corte de la
// pestaña cambia (ver el efecto "cutSync" de App.jsx). Para saber si cambió se
// recuerda el último corte visto.
//
// Antes se recordaba por NOMBRE de corte (cutId): con dos pestañas del mismo
// nombre y distinto corte (el mismo trabajo abierto dos veces, un nombre puesto
// a mano igual en dos trabajos…), solo CAMBIAR de pestaña "cambiaba" el corte y
// se reescribía el .plt con el de la pestaña que quedaba en pantalla
// (auditoría M9.11). Ahora se recuerda por pestaña + nombre: lo primero que se
// ve de cada pestaña no se escribe (como al abrir), y solo un cambio hecho EN
// la pestaña reescribe el archivo.

/** Clave del último corte visto: plantilla de la pestaña + nombre de corte. */
export function cutSyncKey(tpl) {
  if (!tpl?.cutId) return null;
  return `${tpl.id ?? ''}|${tpl.cutId}`;
}

/**
 * ¿Hay que reescribir el .plt? Anota la firma vista.
 *   seen  objeto donde se recuerda (se modifica)
 *   key   cutSyncKey(tpl)
 *   sig   firma del corte (cortes + cortes por hoja + troquelado)
 */
export function cutSyncShouldWrite(seen, key, sig) {
  if (!key) return false;
  if (seen[key] === undefined) { seen[key] = sig; return false; } // primera vez: no escribir
  if (seen[key] === sig) return false;                            // sin cambios reales
  seen[key] = sig;
  return true;
}
