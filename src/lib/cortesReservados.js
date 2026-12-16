// Nombres de corte (catalogoId / cutId = texto del QR = nombre del .plt en la
// carpeta del server QR) que pertenecen a planchas FIJAS definidas en el código.
// Ninguna otra plantilla puede usarlos: si los tomara, al imprimirla pisaría el
// .plt de esa plancha y el plotter cortaría con la forma equivocada.
//   tarjetas-web             plancha de los pedidos web de tarjetas (src/tarjetas)
//   plancha1/2/3             planchas de rótulos (src/rotulos/planchas.js, qrId)

export const CORTES_RESERVADOS = Object.freeze(['tarjetas-web', 'plancha1', 'plancha2', 'plancha3']);

const norm = (id) => String(id ?? '').trim().toLowerCase();

/** ¿Este nombre de corte / id de catálogo es de una plancha fija? */
export function esCorteReservado(id) {
  const n = norm(id);
  return !!n && CORTES_RESERVADOS.includes(n);
}

export function avisoCorteReservado(id) {
  return `El nombre "${String(id).trim()}" está reservado para una plancha fija de la app (no se puede usar en otra plantilla). Elegí otro.`;
}
