// Pedidos de rótulos de la web con más de una plancha igual (columna `cantidad`
// de pedido_rotulo, 1 a 10). El PDF del pedido lleva una página por plancha,
// todas iguales —cada una con sus marcas y su QR—, así al imprimir el archivo
// salen todas sin tener que acordarse de poner copias. Puro (sin DOM) para
// poder probarlo en node.
import { PDFDocument } from 'pdf-lib';

export const ROTULO_CANTIDAD_MAX = 10;

// Misma regla que rotuloCantidad de electron/intake/save-pdf.cjs (el main ya la
// manda normalizada; acá se vuelve a mirar por las dudas): entero de 1 a 10, y
// cualquier otra cosa vale 1, que es lo que se armaba siempre.
export function rotuloCantidad(v) {
  const n = typeof v === 'string' && /^\s*\d+\s*$/.test(v) ? Number(v) : v;
  return Number.isInteger(n) && n >= 1 && n <= ROTULO_CANTIDAD_MAX ? n : 1;
}

// Devuelve un PDF con la primera página de `bytes` repetida `cantidad` veces.
// Con 1 (o inválido) devuelve los mismos bytes, sin tocarlos. Las copias
// comparten las imágenes y fuentes de la original (no pesa N veces más).
export async function repeatPdfPage(bytes, cantidad) {
  const n = rotuloCantidad(cantidad);
  if (n <= 1) return bytes;
  const src = await PDFDocument.load(bytes);
  const out = await PDFDocument.create();
  const pages = await out.copyPages(src, new Array(n).fill(0));
  for (const p of pages) out.addPage(p);
  return out.save();
}
