// "Sin guardar": todo cambio que hace el usuario en el trabajo de la pestaña
// (forma, margen, agujero, borde blanco, Enteras/Rellenar, doble faz, nombre,
// zona segura…) tiene que marcarla, si no se cierra sin preguntar y el cambio
// se pierde (auditoría M9.8). Los cambios de la plantilla de la pestaña pasan
// por updateActiveTab(tab => ({ template })): esto le suma la marca a la
// respuesta cuando de verdad cambia la plantilla. Los cambios automáticos (el
// contorno que se recalcula solo, el nombre de corte que se genera) NO lo usan.

/** Respuesta de updateActiveTab marcada como cambio del usuario (si cambia la plantilla). */
export function asUserChange(partial) {
  if (!partial || typeof partial !== 'object' || !partial.template) return partial;
  return { ...partial, isDirty: true };
}

// "Tamaño de hoja" (customPaper) de la pestaña: elegir otra hoja es un cambio
// del trabajo (viaja en el .pljob), así que marca "sin guardar". Elegir la que
// ya estaba no cambia nada. → respuesta para updateActiveTab.
export function customPaperChange(actual, nueva) {
  const a = actual && actual.widthMm > 0 && actual.heightMm > 0 ? actual : null;
  const n = nueva && nueva.widthMm > 0 && nueva.heightMm > 0
    ? { widthMm: nueva.widthMm, heightMm: nueva.heightMm }
    : null;
  const igual = (!a && !n) || (a && n && a.widthMm === n.widthMm && a.heightMm === n.heightMm);
  if (igual) return {};
  return { customPaper: n, isDirty: true };
}
