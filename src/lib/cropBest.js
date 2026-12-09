// Recortar una imagen con la mejor calidad que se pueda conseguir.
//
// Si la imagen salió de una página de PDF (ver pdfRegion.js), la zona recortada
// se VUELVE A DIBUJAR desde el PDF a alta definición en vez de recortar los
// píxeles de la página ya achicada. Si no, o si algo falla, se recortan los
// píxeles como siempre.

import {
  cropRectFromDataUrl, cropEllipseFromDataUrl, cropPolygonFromDataUrl,
} from './imageCropTools.js';
import {
  pdfSourceOf, registerPdfSource, composeRegion, unrotateFrac, cropBBox, scalePolys,
} from './pdfRegion.js';
import { renderPdfRegion } from './pdfPreview.js';

// El dibujo nuevo tiene que mejorar de verdad lo que ya hay (si no, no vale la
// pena): al menos un 20 % más de píxeles por lado.
const MEJORA_MINIMA = 1.2;

// Igual que al cargar cualquier imagen (images.js): los casi-blancos pasan a
// blanco puro, para que la impresora no ponga una pizca de tinta donde va papel.
function blancoPuro(canvas) {
  const ctx = canvas.getContext('2d');
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i];
    const g = px[i + 1];
    const b = px[i + 2];
    const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
    const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
    if (min >= 251 && max - min <= 3) {
      px[i] = 255;
      px[i + 1] = 255;
      px[i + 2] = 255;
    }
  }
  ctx.putImageData(data, 0, 0);
}

// El dibujo sale con la página derecha; si la imagen está girada, se gira igual.
function girar(canvas, rot) {
  if (!rot) return canvas;
  const w = canvas.width;
  const h = canvas.height;
  const out = document.createElement('canvas');
  out.width = rot === 180 ? w : h;
  out.height = rot === 180 ? h : w;
  const ctx = out.getContext('2d');
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(canvas, -w / 2, -h / 2);
  return out;
}

async function recortarPixeles(dataUrl, op) {
  if (op.mode === 'rect') return cropRectFromDataUrl(dataUrl, op.rect);
  if (op.mode === 'circle') return cropEllipseFromDataUrl(dataUrl, op.rect);
  return cropPolygonFromDataUrl(dataUrl, op.polys, { evenOdd: !!op.evenOdd });
}

/** ¿Esta imagen se puede volver a dibujar desde un PDF al recortarla? */
export function hasBetterSource(image) {
  return !!pdfSourceOf(image?.dataUrl);
}

/**
 * Recorta `image` ({ dataUrl, width, height }).
 *   op: { mode: 'rect' | 'circle', rect: {x,y,w,h} }            (px de la imagen)
 *     | { mode: 'poly', polys, evenOdd }                         (px de la imagen)
 * Devuelve { dataUrl, width, height, frac: { w, h }, hiRes }.
 *   frac  = qué parte del ancho/alto de la imagen quedó (para pasar los mm).
 *   hiRes = true si se volvió a dibujar desde el PDF.
 */
export async function cropBest(image, op) {
  const W = image.width;
  const H = image.height;
  const bb = cropBBox(op, W, H);
  if (!bb) throw new Error('No hay nada para recortar.');
  const frac = { x: bb.x / W, y: bb.y / H, w: bb.w / W, h: bb.h / H };

  const src = pdfSourceOf(image.dataUrl);
  if (src) {
    try {
      const region = composeRegion(src.region, unrotateFrac(frac, src.rot));
      const hi = await renderPdfRegion(src.bytes, src.pageIndex, region, {
        minPx: Math.ceil(Math.max(bb.w, bb.h) * MEJORA_MINIMA),
      });
      if (hi) {
        blancoPuro(hi.canvas);
        const lienzo = girar(hi.canvas, src.rot);
        const hiUrl = lienzo.toDataURL('image/png');
        const hw = lienzo.width;
        const hh = lienzo.height;
        if (hiUrl && hiUrl.length > 64) {
          let res;
          if (op.mode === 'rect') {
            res = { dataUrl: hiUrl, width: hw, height: hh };
            // Sigue siendo una parte limpia de la página: se puede volver a
            // recortar con la misma calidad.
            registerPdfSource(res.dataUrl, { bytes: src.bytes, pageIndex: src.pageIndex, region, rot: src.rot });
          } else if (op.mode === 'circle') {
            res = await cropEllipseFromDataUrl(hiUrl, { x: 0, y: 0, w: hw, h: hh });
          } else {
            res = await cropPolygonFromDataUrl(
              hiUrl, scalePolys(op.polys, bb, hw / bb.w, hh / bb.h), { evenOdd: !!op.evenOdd },
            );
          }
          return { ...res, frac, hiRes: true, dpi: hi.dpi };
        }
      }
    } catch (err) {
      console.warn('No se pudo volver a dibujar desde el PDF; se recortan los píxeles:', err);
    }
  }
  const res = await recortarPixeles(image.dataUrl, op);
  return { ...res, frac, hiRes: false };
}
