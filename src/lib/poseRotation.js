// Giro de las tarjetas al POSAR frente y dorso sobre una plantilla doble faz
// cuando la tarjeta viene en la orientación opuesta al casillero (ej. tarjeta
// apaisada en casilleros verticales). Puro → se prueba en node
// (src/lib/__tests__/contornoArmado.test.mjs).
//
// El frente gira 90° horario, como cualquier foto que se carga. El dorso NO
// puede girar igual: la hoja se da vuelta (como libro o como calendario) y eso
// invierte el sentido del giro visto desde atrás. Si el dorso también gira
// horario, al dar vuelta la tarjeta cortada el dorso queda CABEZA ABAJO
// respecto del frente (auditoría M7.7). Girándolo 90° antihorario (= 3 cuartos
// de vuelta horario) frente y dorso guardan la misma relación que una tarjeta
// sin girar, que es la que el taller ya validó (izq-der, dorso sin rotar).

/** Cuartos de vuelta HORARIOS a aplicar a una pieza al posarla. */
export function quarterTurnsForPose(role, needsRotation) {
  if (!needsRotation) return 0;
  return role === 'back' ? 3 : 1;
}

// ---------------------------------------------------------------------------
// "Posar frente y dorso" y "Juegos de cartas" con imágenes YA cargadas en la
// hoja. Esas imágenes entraron por la carga normal, que las gira 90° horario
// si vienen en la orientación opuesta a los casilleros (como frente). Si una de
// ellas se usa de DORSO de una tarjeta cuyo frente también se giró, quedaba
// cabeza abajo al dar vuelta la hoja: el mismo problema de M7.7, por otro
// camino. La carga normal marca la imagen (AUTO_ROTATED_MARK) y al posar el
// dorso se le da la vuelta que falta (de 1 a 3 cuartos = media vuelta más).
// Solo cuando frente y dorso se giraron los dos: si el dorso no se giró, la
// app no sabe cuál es su "arriba" y no lo toca.
// ---------------------------------------------------------------------------

/** Marca que deja la carga normal en una imagen que giró 90° horario sola. */
export const AUTO_ROTATED_MARK = 'autoRotatedCW';

/** Cuartos de vuelta horarios que le faltan a un dorso girado como frente. */
export const BACK_EXTRA_TURNS = (quarterTurnsForPose('back', true) - quarterTurnsForPose('front', true) + 4) % 4;

const girada = (img) => !!img && img[AUTO_ROTATED_MARK] === true;

/** Id de la copia enderezada de un dorso. */
export function turnedBackId(id) { return `${id}__dorso`; }

/** Dorsos (imágenes únicas) a los que hay que darles la vuelta que falta. */
export function backsToTurn(cards) {
  const out = new Map();
  for (const c of cards || []) {
    if (girada(c?.front) && girada(c?.back) && !out.has(c.back.id)) out.set(c.back.id, c.back);
  }
  return [...out.values()];
}

/** Las tarjetas con cada dorso cambiado por su copia enderezada (fixedById: id original → copia). */
export function withTurnedBacks(cards, fixedById) {
  return (cards || []).map((c) => (girada(c?.front) && girada(c?.back) && fixedById.has(c.back.id)
    ? { ...c, back: fixedById.get(c.back.id) }
    : c));
}
