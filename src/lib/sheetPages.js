// "Hojas" de una grilla (plantillas de casilleros iguales en todas las hojas):
// cuántas hojas hay = largo de las asignaciones / casilleros por hoja, con un
// piso pedido a mano (minPages).
//
// fitSheetsToMinPages deja frente y dorso con el largo que corresponde a ese
// piso: agrega hojas vacías hasta llegar y saca las vacías del final que sobran.
// Es lo mismo que hacían las mutaciones del editor, pero en el MISMO paso en que
// cambia "Hojas": antes se hacía en un segundo paso y eso dejaba dos pasos en el
// deshacer (había que apretar Ctrl+Z dos veces), cortaba el rehacer y marcaba
// "sin guardar" un trabajo recién abierto con Hojas > 1 (auditoría M4.10b).
//
// Devuelve los MISMOS arreglos si no hace falta tocar nada (así no cuenta como
// un cambio). Puro, se prueba en node.

export function fitSheetsToMinPages(front, back, cellsPerPage, minPages, { compact = true } = {}) {
  const cpp = Math.floor(Number(cellsPerPage) || 0);
  if (!(cpp > 0)) return [front, back];
  const f0 = Array.isArray(front) ? front : [];
  const b0 = Array.isArray(back) ? back : [];
  const floor = cpp * Math.max(1, Math.floor(Number(minPages) || 1));
  let want = Math.max(f0.length, b0.length, floor);
  want = Math.ceil(want / cpp) * cpp;
  const pad = (arr) => (arr.length >= want ? arr : arr.concat(Array(want - arr.length).fill(null)));
  let f = pad(f0);
  let b = pad(b0);
  if (compact) {
    const vacia = (arr) => arr.slice(-cpp).every((id) => id == null);
    while (f.length > floor && b.length > floor && vacia(f) && vacia(b)) {
      f = f.slice(0, f.length - cpp);
      b = b.slice(0, b.length - cpp);
    }
  }
  return [f, b];
}
