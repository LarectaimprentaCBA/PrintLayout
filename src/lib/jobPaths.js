// Rutas de .pljob: saber si un archivo ya está abierto en alguna pestaña.
//
// Dos pestañas apuntando al mismo .pljob es un problema real: al guardar en una
// se pisa lo que se hizo en la otra (auditoría M4.11). Tanto el doble clic en el
// archivo como el botón "Abrir" usan esto para ir a la pestaña que ya estaba.

// Windows no distingue mayúsculas en las rutas y acepta / o \ como separador.
// Se compara en una forma común: minúsculas, todo con \, sin \ repetidas (salvo
// el \\ inicial de una ruta de red) ni \ al final.
export function normalizarRutaJob(ruta) {
  let s = String(ruta || '').trim().replace(/\//g, '\\');
  if (!s) return '';
  const red = s.startsWith('\\\\');
  s = s.replace(/\\{2,}/g, '\\');
  if (red) s = `\\${s}`;
  s = s.replace(/\\+$/, '');
  return s.toLowerCase();
}

export function mismaRutaJob(a, b) {
  const na = normalizarRutaJob(a);
  return !!na && na === normalizarRutaJob(b);
}

// La pestaña que ya tiene abierto ese archivo (o null).
export function pestanaConJob(tabs, ruta) {
  if (!Array.isArray(tabs)) return null;
  return tabs.find((t) => t && mismaRutaJob(t.jobPath, ruta)) || null;
}

// "Guardar como" de la pestaña `tabId` sobre `ruta`: la OTRA pestaña que ya
// tiene abierto ese archivo (o null). Guardar encima la dejaba apuntando al
// mismo .pljob que esta: al guardar en una se pisaba lo de la otra. Guardar
// como sobre el archivo de la misma pestaña sí se puede (es como Guardar).
export function choqueGuardarComo(tabs, tabId, ruta) {
  if (!Array.isArray(tabs)) return null;
  return pestanaConJob(tabs.filter((t) => t && t.id !== tabId), ruta);
}

// La pestaña que ya tiene abierto el trabajo `jobId` de la lista interna de
// trabajos (o null). Abrirlo otra vez dejaba dos pestañas del mismo trabajo.
export function pestanaConJobId(tabs, jobId) {
  if (!Array.isArray(tabs) || !jobId) return null;
  return tabs.find((t) => t && t.jobId === jobId) || null;
}
