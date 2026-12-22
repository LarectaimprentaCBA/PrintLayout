// Textos del aviso de la sincronización de plantillas (lo que contesta
// electron/templates-pull.cjs). Puro, para probarlo sin pantalla.

const lista = (nombres) => nombres.map((n) => `“${n}”`).join(', ');
const unicos = (arr) => [...new Set((arr ?? []).map((x) => x?.name).filter(Boolean))];

/** Plantillas compartidas que NO se actualizaron porque esta PC las cambió y no las compartió. */
export function avisoSinCompartir(r) {
  const n = unicos(r?.keptLocal);
  if (!n.length) return '';
  return n.length === 1
    ? `${lista(n)} tiene cambios tuyos sin compartir; no se actualizó con la versión del equipo.`
    : `${lista(n)} tienen cambios tuyos sin compartir; no se actualizaron con la versión del equipo.`;
}

/** Plantillas propias que cambiaron de nombre de corte (QR) para no pisar a una compartida. */
export function avisoCortesRenombrados(r) {
  const arr = (r?.cutIdRenamed ?? []).filter((x) => x && x.name && x.to);
  if (!arr.length) return '';
  const partes = arr.map((x) => `“${x.name}” → QR “${x.to}”`).join(', ');
  return `Para no pisar el corte de una compartida con el mismo nombre, cambió el QR de: ${partes}.`;
}
