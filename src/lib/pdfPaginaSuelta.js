// PDF importado A MANO (importar archivos, arrastrar un PDF a la plantilla):
// cada página se guarda también como un PDF de UNA página, para que la celda
// salga en VECTORES (ver usarPaginaPdf en pdfCell.js) como en la cola de
// tarjetas, en lugar de la foto a 300 ppp. La vista previa en pantalla sigue
// siendo la foto.
//
// Por qué una página suelta y no el PDF entero: un PDF de 30 páginas importado
// guardaría las 30 en cada una de sus 30 imágenes (en memoria, en las pestañas
// y en el .pljob).
//
// Dos diferencias entre pdf-lib (que incrusta) y pdf.js (que hace la vista
// previa) que hay que emparejar, o la celda saldría distinta de lo que se ve:
//   - pdf-lib incrusta el MediaBox; pdf.js muestra el CropBox → la página
//     suelta queda con MediaBox = CropBox.
//   - pdf-lib NO aplica el giro de la página (/Rotate); pdf.js sí → una página
//     girada queda en píxeles, como hasta ahora.
// Si algo falla (PDF protegido, roto…), esa página queda en píxeles.
//
// Usa pdf-lib, sin pantalla → se prueba en node.

import { PDFDocument } from 'pdf-lib';
import { huella } from './pdfRegion.js';

function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let bin = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  }
  return btoa(bin);
}

/**
 * Extractor de páginas de un PDF (carga el PDF una sola vez).
 * → async (pageIndex1) => base64 del PDF de esa sola página, o null si esa
 *   página tiene que quedar en píxeles.
 */
export function crearExtractorPaginas(bytes) {
  let src = null;
  let roto = false;
  return async function paginaSuelta(pageIndex1) {
    if (roto) return null;
    try {
      if (!src) src = await PDFDocument.load(bytes, { updateMetadata: false });
      const i = Number(pageIndex1) - 1;
      if (!Number.isInteger(i) || i < 0 || i >= src.getPageCount()) return null;
      const original = src.getPage(i);
      const giro = (((original.getRotation()?.angle || 0) % 360) + 360) % 360;
      if (giro !== 0) return null;
      const dst = await PDFDocument.create({ updateMetadata: false });
      const [copia] = await dst.copyPages(src, [i]);
      const crop = original.getCropBox();
      const media = original.getMediaBox();
      const igual = (a, b) => Math.abs(a - b) < 0.01;
      if (!(igual(crop.x, media.x) && igual(crop.y, media.y) && igual(crop.width, media.width) && igual(crop.height, media.height))) {
        copia.setMediaBox(crop.x, crop.y, crop.width, crop.height);
        copia.setCropBox(crop.x, crop.y, crop.width, crop.height);
      }
      dst.addPage(copia);
      return bytesToBase64(await dst.save({ useObjectStreams: true }));
    } catch (err) {
      if (!src) roto = true; // no se pudo ni abrir: ninguna página en vectores
      console.warn('PDF importado: la página queda en píxeles (no se pudo separar en vectores):', err?.message || err);
      return null;
    }
  };
}

/**
 * Anota en la imagen (vista previa de la página) su página en vectores. La
 * huella ata el vector a ESA vista previa: si la imagen se edita, deja de valer.
 */
export function adjuntarPaginaPdf(img, base64, origen = null) {
  if (!img || !base64) return img;
  img.pdfPage = { base64, pageIndex: 0, key: img.id, huella: huella(img.dataUrl) };
  // origen 'vectorizar': dibujo de la herramienta Vectorizar (su vista tiene la
  // misma transparencia que el PDF → en la hoja en blanco también sale en vectores).
  if (origen) img.pdfPage.origen = origen;
  return img;
}
