// ¿La hoja del trabajo entra en el papel elegido en "Configurar impresora"?
//
// Con preferencias guardadas manda el papel del driver: el trabajo se dibuja a su
// tamaño real, centrado y sin girar (PrintHelper, PrintViaCreateDC), así que lo que
// sobra se corta. Sin preferencias guardadas el papel lo pide PrintLayout según la
// hoja, y no hay nada que avisar.

// Diferencias de hasta 1 mm no se avisan: los drivers redondean la medida del papel.
export const TOLERANCIA_MM = 1;

const mm = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
export const medida = (w, h) => `${mm(w)} × ${mm(h)} mm`;

/**
 * @param {{w:number,h:number}|null} hoja    La hoja del trabajo, en mm.
 * @param {{w:number,h:number}|null} papel   El papel del driver, ya con su orientación.
 * @returns null si entra (o no se sabe), o { girada, cortaAncho, cortaAlto }:
 *   mm que se pierden de cada lado; `girada` = entraría si el papel estuviera girado.
 */
export function papelMasChico(hoja, papel) {
  if (!(hoja?.w > 0) || !(hoja?.h > 0) || !(papel?.w > 0) || !(papel?.h > 0)) return null;
  const entra = (w, h) => hoja.w <= w + TOLERANCIA_MM && hoja.h <= h + TOLERANCIA_MM;
  if (entra(papel.w, papel.h)) return null;
  return {
    girada: entra(papel.h, papel.w),
    cortaAncho: Math.max(0, (hoja.w - papel.w) / 2),
    cortaAlto: Math.max(0, (hoja.h - papel.h) / 2),
  };
}

/** Lo que queda afuera del papel, en palabras (puede ser sólo margen blanco). */
export function textoDelCorte(r) {
  const partes = [];
  if (r.cortaAncho > TOLERANCIA_MM / 2) partes.push(`${mm(r.cortaAncho)} mm de cada costado`);
  if (r.cortaAlto > TOLERANCIA_MM / 2) partes.push(`${mm(r.cortaAlto)} mm de arriba y de abajo`);
  return partes.join(' y ');
}
