// Prepara una imagen elegida, arrastrada o pegada para mandarla a un motor
// (Vectorizar, Mejorar imagen, Quitar fondo): tal como la ve la app (perfil de
// color aplicado, derecha según el celular, HEIC convertido), como PNG.
import { prepareIncomingImageFiles } from './heic.js';

export const esPdf = (f) => /\.pdf$/i.test(f?.name || '') || f?.type === 'application/pdf';

/**
 * @param {File} file
 * @param {number} ladoMax  lado mayor máximo en píxeles (más grande se achica)
 * @returns {Promise<{ blob: Blob, w: number, h: number, srcW: number, srcH: number }>}
 *   w/h = lo que se manda; srcW/srcH = el tamaño original del archivo.
 */
export async function prepararImagen(file, ladoMax = 4096) {
  if (esPdf(file)) throw new Error('Elegí una imagen (JPG, PNG, WebP o foto de iPhone). Un PDF se abre desde "Nuevo trabajo".');
  let motivo = null;
  const [lista] = await prepareIncomingImageFiles([file], { onSkip: (s) => { motivo = s?.reason || 'no se pudo leer'; } });
  if (!lista) throw new Error(`No se pudo abrir la imagen${motivo ? `: ${motivo}` : '.'}`);
  let bmp;
  try {
    bmp = await createImageBitmap(lista, { colorSpaceConversion: 'default', imageOrientation: 'from-image' });
  } catch (_) {
    throw new Error('Ese archivo no es una imagen que se pueda abrir.');
  }
  const srcW = bmp.width; const srcH = bmp.height;
  const k = Math.min(1, ladoMax / Math.max(srcW, srcH));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(srcW * k));
  canvas.height = Math.max(1, Math.round(srcH * k));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.(); // recién ahora: cerrarlo antes de dibujar deja la imagen vacía
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) throw new Error('No se pudo preparar la imagen.');
  return { blob, w: canvas.width, h: canvas.height, srcW, srcH };
}
