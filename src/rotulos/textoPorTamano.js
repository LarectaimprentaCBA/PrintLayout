// Otro texto para un solo tamaño (contrato web-CRM §16.7): la plancha lleva un texto
// general y, si hace falta, uno propio en algún tamaño (p. ej. en el chico sólo el
// nombre). Lo usan la ventana de planchas, la pestaña, el PDF y los pedidos de la web.

export const CLAVES_TEXTO = ['grande', 'intermedio', 'chico'];

const conAlgo = (t) => typeof t === 'string' && t.trim().length > 0;

// Lo que trae la receta → sólo los tamaños con texto propio, o null si no hay ninguno.
// Uno vacío no cuenta: ahí va el general.
export function limpiarTextos(v) {
  if (!v || typeof v !== 'object') return null;
  const out = {};
  for (const k of CLAVES_TEXTO) if (Object.hasOwn(v, k) && conAlgo(v[k])) out[k] = v[k];
  return Object.keys(out).length ? out : null;
}

// ¿Ese tamaño lleva texto propio?
export const tienePropio = (textos, size) => !!textos && typeof textos === 'object' && Object.hasOwn(textos, size) && conAlgo(textos[size]);

// El texto que va en un tamaño.
export const textoDe = (general, textos, size) => (tienePropio(textos, size) ? textos[size] : general);

// Lo que se guarda en el trabajo: sin los tamaños que la plancha no usa ni los que
// dicen lo mismo que el general.
export function textosParaGuardar(general, textos, usados) {
  const t = limpiarTextos(textos);
  if (!t) return null;
  return limpiarTextos(Object.fromEntries(Object.entries(t).filter(([k, x]) => usados.includes(k) && x !== general)));
}
