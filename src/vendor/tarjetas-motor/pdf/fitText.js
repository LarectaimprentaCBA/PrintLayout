// Auto-shrink + truncate de texto para que entre en un ancho dado.
// Agnostico de plataforma: el caller pasa la funcion `measure(text, fontSize)`
// que devuelve el ancho — pdf-lib usa font.widthOfTextAtSize, Konva usa el
// 2d context del canvas.
//
// Algoritmo:
//   1. Probar el fontSize maximo. Si entra, devolverlo.
//   2. Sino, bajar de a `step` (default 0.5pt) hasta el piso. Devolver el
//      mas grande que entra.
//   3. Si ni siquiera al piso entra, truncar con `elipsis` hasta que entre.
//      `elipsis` (default "…") lo elige el caller según la fuente: si la fuente no
//      tiene "…" hay que pasar "..." (si no, se imprime un cuadradito).
//
// Piso (orden de precedencia):
//   - minFontSize explicito del caller, si esta y es > 0
//   - sino max(2pt, fontSize * 0.4) como default razonable estilo Canva
//   - si el piso resultante >= fontSize, no hay shrink — devuelve el texto tal cual.

const DEFAULT_MIN_RATIO = 0.4;
const ABSOLUTE_FLOOR_PT = 2;

export function fitTextToWidth({
  text,
  maxWidth,
  fontSize,
  minFontSize,
  step = 0.5,
  measure,
  elipsis = '…',
}) {
  if (!text) return { text, fontSize };
  // Sin ancho disponible (ej. un icono mas ancho que el field) no hay nada que
  // dibujar: devolvemos vacio en vez de truncar a "…" o entrar en un loop raro.
  if (!(maxWidth > 0)) return { text: '', fontSize };
  const min = (minFontSize != null && minFontSize > 0)
    ? minFontSize
    : Math.max(ABSOLUTE_FLOOR_PT, fontSize * DEFAULT_MIN_RATIO);
  if (min >= fontSize) return { text, fontSize };
  let size = fontSize;
  while (true) {
    if (measure(text, size) <= maxWidth) return { text, fontSize: size };
    if (size <= min) break;
    size = Math.max(min, size - step);
  }
  let s = text;
  // Recorta por caracteres completos (no parte un emoji/surrogate a la mitad).
  const chars = [...s];
  while (chars.length > 1 && measure(chars.join('') + elipsis, min) > maxWidth) {
    chars.pop();
  }
  s = chars.join('');
  return { text: s + elipsis, fontSize: min };
}
