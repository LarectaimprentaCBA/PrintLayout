// Dónde cae el QR del plotter en la hoja (con su recuadro blanco y su texto) y
// a qué altura ponerlo para que NO pise ninguna celda. Cuentas PURAS, en mm, con
// la Y medida desde ARRIBA de la hoja (como las celdas de las plantillas).
//
// La fórmula de la posición es la misma de exportPdf.js (qrPlacementMm + drawQr):
//   - centro horizontal de la hoja (o 10 mm del borde izquierdo si no va centrado);
//   - `bottomMm` = distancia del CENTRO del QR al borde de abajo;
//   - recuadro blanco ("quiet zone") de 1 mm alrededor de los módulos;
//   - texto opcional a la derecha (Helvetica 7,5 pt, 2 mm después del recuadro).

export const QR_QUIET_MM = 1;
const PT_A_MM = 25.4 / 72;
const TEXTO_PT = 7.5;
// Ancho aproximado de Helvetica: ~0,6 del cuerpo por carácter (generoso a propósito).
const ANCHO_LETRA = 0.6;

/** Recuadros que ocupa el QR: { modulos, recuadro, texto|null } en mm (y desde arriba). */
export function qrFootprintMm({ pageWmm, pageHmm, sizeMm = 8, bottomMm = 9.5, centered = true, text = '', showText = false }) {
  const x = centered ? (pageWmm - sizeMm) / 2 : 10;
  const yTop = pageHmm - bottomMm - sizeMm / 2;
  const modulos = { x, y: yTop, w: sizeMm, h: sizeMm };
  const q = QR_QUIET_MM;
  const recuadro = { x: x - q, y: yTop - q, w: sizeMm + 2 * q, h: sizeMm + 2 * q };
  let texto = null;
  if (showText && text) {
    const altoMm = TEXTO_PT * PT_A_MM;
    const anchoMm = String(text).length * TEXTO_PT * ANCHO_LETRA * PT_A_MM;
    // Centrado vertical con el QR (con margen para las letras que bajan).
    texto = { x: x + sizeMm + q + 2, y: yTop + sizeMm / 2 - altoMm * 0.75, w: anchoMm, h: altoMm * 1.2 };
  }
  return { modulos, recuadro, texto };
}

const seTocan = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Celdas (índices) que el QR, su recuadro o su texto tocan. Vacío = no pisa nada. */
export function qrPisaCeldas(celdas, opts) {
  const f = qrFootprintMm(opts);
  const partes = [f.recuadro, f.modulos, f.texto].filter(Boolean);
  const pisadas = [];
  (celdas || []).forEach((c, i) => { if (partes.some((p) => seTocan(p, c))) pisadas.push(i); });
  return pisadas;
}

/**
 * Altura (centro, desde abajo) y tamaño del QR para que su recuadro quede
 * `holguraMm` por DEBAJO de la celda más baja que tenga encima, sin bajar los
 * módulos a menos de `bordeMinMm` del borde del papel (zona que la impresora
 * puede no imprimir). Si con el tamaño pedido no entra, se achica hasta `minMm`.
 * → { bottomMm, sizeMm, achicado } | null (no entra ni con el mínimo)
 */
export function qrBajoLasCeldas(celdas, { pageWmm, pageHmm, sizeMm = 8, centered = true, holguraMm = 0.25, bordeMinMm = 4.5, minMm = 6 }) {
  // Franja horizontal del QR + texto (con el tamaño pedido, el más ancho).
  const f = qrFootprintMm({ pageWmm, pageHmm, sizeMm, bottomMm: sizeMm, centered });
  const x0 = f.recuadro.x;
  const x1 = f.recuadro.x + f.recuadro.w + 40; // + el texto de la derecha
  let libre = pageHmm; // distancia libre desde abajo hasta la celda más baja de esa franja
  for (const c of celdas || []) {
    if (c.x < x1 && x0 < c.x + c.w) libre = Math.min(libre, pageHmm - (c.y + c.h));
  }
  const techo = libre - holguraMm - QR_QUIET_MM; // hasta dónde pueden llegar los módulos
  let s = Math.min(sizeMm, techo - bordeMinMm);
  if (!(s >= minMm)) return null;
  s = Math.floor(s * 100) / 100;
  return { bottomMm: techo - s / 2, sizeMm: s, achicado: s < sizeMm };
}
