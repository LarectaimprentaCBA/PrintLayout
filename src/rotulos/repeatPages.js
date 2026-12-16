// Pedidos de rótulos de la web con más de una plancha igual (columna `cantidad`
// de pedido_rotulo). El PDF del pedido lleva una página por plancha, todas
// iguales —cada una con sus marcas y su QR—, así al imprimir el archivo salen
// todas sin tener que acordarse de poner copias. Puro (sin DOM) para poder
// probarlo en node.
//
// La cantidad la valida el main (validarCantidadRotulo en
// electron/intake/save-pdf.cjs) y llega ya como entero: acá no se recalcula.
import { PDFDocument } from 'pdf-lib';

// Devuelve un PDF con la plancha repetida `cantidad` veces. El PDF de entrada
// tiene que ser de UNA página (una plancha); si no, error: copiar solo la
// primera perdería las demás sin avisar. Con cantidad 1 devuelve los mismos
// bytes. Las copias comparten imágenes y fuentes (no pesa N veces más).
// Los errores llevan un código fijo (`err.code`): CANTIDAD o PDF_PAGINAS.
export async function repeatPdfPage(bytes, cantidad) {
  if (!Number.isInteger(cantidad) || cantidad < 1) {
    throw Object.assign(new Error(`cantidad de planchas inválida (${String(cantidad)})`), { code: 'CANTIDAD' });
  }
  const src = await PDFDocument.load(bytes);
  const n = src.getPageCount();
  if (n !== 1) {
    throw Object.assign(new Error(`el PDF de la plancha tiene ${n} páginas, se esperaba 1`), { code: 'PDF_PAGINAS' });
  }
  if (cantidad === 1) return bytes;
  const out = await PDFDocument.create();
  const pages = await out.copyPages(src, new Array(cantidad).fill(0));
  for (const p of pages) out.addPage(p);
  return out.save();
}
