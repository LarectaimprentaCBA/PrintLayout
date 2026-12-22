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
