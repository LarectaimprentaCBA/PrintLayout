// Medida de letra DE PRUEBA para los "casos de regla" de casos.json.
// No es ninguna tipografía: es una cuenta fija, igual en cualquier máquina, para
// poder comprobar el reparto en renglones sin depender de cómo cada navegador
// mide una letra. Devuelve el ancho EN PUNTOS del texto a ese cuerpo.
//   espacio 280 · angostas (i l j t f r I y signos finos) 300 · anchas (m w M W @) 850
//   mayúsculas 680 · números 560 · el resto 520      (milésimas del cuerpo)
const ANGOSTAS = new Set([...'iljtfrI.,;:!|\'']);
const ANCHAS = new Set([...'mwMW@']);

export function anchoDeLetra(c) {
  if (c === ' ') return 280;
  if (ANGOSTAS.has(c)) return 300;
  if (ANCHAS.has(c)) return 850;
  if (c >= '0' && c <= '9') return 560;
  if (c !== c.toLowerCase() && c === c.toUpperCase()) return 680;
  return 520;
}

export function medidaDePrueba(texto, cuerpoPt) {
  let milesimas = 0;
  for (const c of String(texto ?? '')) milesimas += anchoDeLetra(c);
  return (milesimas * cuerpoPt) / 1000;
}
