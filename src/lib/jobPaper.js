// "Tamaño de hoja" (customPaper) dentro del trabajo (.pljob).
//
// La hoja elegida en la pestaña (p. ej. la plantilla es SRA3 pero se imprime en
// una hoja algo más chica) vivía solo en la pestaña: el .pljob guardaba la
// plantilla y al reabrirlo volvía al tamaño de la plantilla (auditoría, tanda 3).
// Ahora el trabajo la lleva en `customPaper` (null = la de la plantilla).
// Un .pljob viejo, sin ese dato, abre igual que antes: con la hoja que tenga
// fijada su plantilla (o la de la plantilla).

/** {widthMm, heightMm} si es una hoja válida, o null. */
export function hojaValida(cp) {
  if (!cp || typeof cp !== 'object') return null;
  const w = Number(cp.widthMm);
  const h = Number(cp.heightMm);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  return { widthMm: w, heightMm: h };
}

/** Hoja con la que se abre un trabajo guardado. */
export function customPaperAlAbrir(job) {
  if (job && typeof job === 'object' && Object.prototype.hasOwnProperty.call(job, 'customPaper')) {
    return hojaValida(job.customPaper);
  }
  return hojaValida(job?.template?.customPaper);
}
