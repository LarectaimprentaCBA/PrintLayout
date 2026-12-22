// Remapea bounding boxes de caras (x, y, w, h) por una rotacion 90 CW.
// La imagen vieja era (oldW x oldH); la nueva es (oldH x oldW).
// Conserva el resto de las propiedades de cada cara (ej. score).
export function rotateFaces90CW(faces, oldWidth, oldHeight) {
  if (!Array.isArray(faces) || faces.length === 0) return [];
  return faces.map((f) => ({
    ...f,
    x: oldHeight - (f.y + f.height),
    y: f.x,
    width: f.height,
    height: f.width,
  }));
}

// Encuadre de la imagen YA GIRADA 90° (horario) que se usa en un casillero de
// la otra orientación (medidas mezcladas, ver exportPdf rotatedVariant): las
// caras se giran con la imagen (si no, "Rellenar" recortaba según caras que
// estaban en otro lado) y se llevan a la medida en píxeles de la girada
// (newWidth × newHeight). El reencuadre manual (focalPoint) NO se usa en estos
// casilleros —tampoco en pantalla—, así que queda en null.
export function rotatedCellFraming(image, newWidth, newHeight) {
  const w = Number(image?.width) > 0 ? Number(image.width) : newHeight;
  const h = Number(image?.height) > 0 ? Number(image.height) : newWidth;
  const sx = newWidth / h;
  const sy = newHeight / w;
  const faces = rotateFaces90CW(image?.faces, w, h).map((f) => ({
    ...f, x: f.x * sx, y: f.y * sy, width: f.width * sx, height: f.height * sy,
  }));
  return { faces, focalPoint: null };
}

// El punto de enfoque elegido a mano (x, y de 0 a 1, ver faceDetection.js
// focalPoint) por la misma rotación 90 CW: lo que estaba a la izquierda queda
// arriba. Sin punto (null) queda null.
export function rotateFocalPoint90CW(fp) {
  if (!fp || !Number.isFinite(fp.x) || !Number.isFinite(fp.y)) return fp ?? null;
  return { ...fp, x: 1 - fp.y, y: fp.x };
}

import { carryPdfSourceRotated90 } from './pdfRegion.js';

// Rota una imagen (dataUrl) 90 grados en sentido horario y devuelve
// el nuevo dataUrl, ancho y alto.
export function rotateImageDataUrl90CW(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const canvas = document.createElement('canvas');
      canvas.width = h;
      canvas.height = w;
      const ctx = canvas.getContext('2d');
      // Sin relleno blanco: conserva la transparencia del PNG al rotar. El
      // blanco para impresion lo pone el rasterizador (ver normalizeImageToSrgb).
      ctx.translate(h / 2, w / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, -w / 2, -h / 2);
      // PNG para preservar el snap-a-blanco-puro que hace normalizeImageToSrgb.
      // JPEG corre (255,255,255) a (254,254,254) por compresion y vuelve el bug.
      const girada = canvas.toDataURL('image/png');
      // Si era una página de PDF, la girada lo sigue siendo (para recortarla
      // después con toda la definición).
      carryPdfSourceRotated90(dataUrl, girada);
      resolve({
        dataUrl: girada,
        width: h,
        height: w,
      });
    };
    img.onerror = () => reject(new Error('No se pudo rotar la imagen.'));
    img.src = dataUrl;
  });
}
