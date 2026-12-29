// ¿Este sugerido se puede armar? Lo usan la pantalla y el proceso principal (al guardar y
// al publicar), así que sólo depende de las reglas.
import { APARATOS, armarSello, enMayusculas } from './armadoSello.js';

/** Si ni con este nombre entra, el sugerido no sirve: no se guarda ni se publica. */
export const NOMBRE_CORTO = 'Ana';
/** Con éste sólo se avisa: un 910 vertical, por ejemplo, es para nombres cortos. */
export const NOMBRE_COMUN = 'Valentina';

const NO_ENTRA = { ancho: 'no entra a lo ancho', alto: 'no entra a lo alto', dibujo: 'no entra con ese dibujo' };

/** El sugerido con un nombre, por las reglas. `medidas` = { ancho, alto } del dibujo, en mm. */
export function armarSugerido({ sugerido, nombre, metricas, medidas }) {
  return armarSello({
    aparato: sugerido.aparato, orientacion: sugerido.orientacion, nombre: sugerido.mayusculas ? enMayusculas(nombre) : nombre,
    datos: (sugerido.datos || []).filter((d) => String(d.texto || '').trim()), dibujo: medidas || null, tipografia: metricas,
  });
}

export function motivoDe(r) {
  if (r.entra) return '';
  if (r.motivo === 'sin_nombre') return 'escribí un nombre de prueba';
  if (r.motivo === 'letra_que_falta') return `la tipografía no tiene ${r.faltan.join(' ')}`;
  return `${NO_ENTRA[r.falla] || 'no entra'} con letra de 8 pt`;
}

/** '' si se puede armar; si no, por qué. */
export function motivoDeSugerido({ sugerido, metricas, medidas, nombre = NOMBRE_CORTO }) {
  if (!APARATOS[sugerido.aparato]) return 'el aparato no existe';
  return motivoDe(armarSugerido({ sugerido, nombre, metricas, medidas }));
}
