// HOJA EN BLANCO → PDF (una sola hoja, del tamaño del papel elegido, con cada
// imagen en su lugar, a su tamaño y con su giro). Lo usan "Exportar PDF" e
// "Imprimir". La parte de cuentas (drawSpec) es pura y está testeada.

import { PDFDocument, degrees } from 'pdf-lib';

const MM_TO_PT = 72 / 25.4;

/**
 * PURO. Cómo dibujar un objeto en el PDF (medidas en puntos, origen abajo a la
 * izquierda, como pide pdf-lib): la imagen se dibuja de `width`×`height` con su
 * esquina de abajo-izquierda en (x, y) y girada `rotate` grados (antihorario)
 * alrededor de esa esquina. El resultado ocupa exactamente la caja del objeto.
 */
export function drawSpec(item, paperHmm) {
  const rot = [90, 180, 270].includes(item.rot) ? item.rot : 0;
  const girada = rot === 90 || rot === 270;
  // Tamaño de la imagen SIN girar.
  const iw = (girada ? item.h : item.w) * MM_TO_PT;
  const ih = (girada ? item.w : item.h) * MM_TO_PT;
  // Centro de la caja, en puntos y con la Y hacia arriba.
  const cx = (item.x + item.w / 2) * MM_TO_PT;
  const cy = (paperHmm - (item.y + item.h / 2)) * MM_TO_PT;
  // En pantalla el giro es horario → en el PDF (Y hacia arriba) es −rot.
  const t = (-rot * Math.PI) / 180;
  const dx = -iw / 2;
  const dy = -ih / 2;
  const x = cx + dx * Math.cos(t) - dy * Math.sin(t);
  const y = cy + dx * Math.sin(t) + dy * Math.cos(t);
  return { x, y, width: iw, height: ih, rotate: -rot };
}

function dataUrlToBytes(dataUrl) {
  const base64 = String(dataUrl).slice(String(dataUrl).indexOf(',') + 1);
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * @param {{w:number,h:number}} paper  mm
 * @param {Array} items                objetos de la hoja (ver freeSheet.js)
 * @param {Map} imageMap               id → { dataUrl, mime }
 * @returns {Promise<Uint8Array>}
 */
export async function buildFreeSheetPdfBytes(paper, items, imageMap) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([paper.w * MM_TO_PT, paper.h * MM_TO_PT]);
  const yaPuestas = new Map(); // una imagen repetida se guarda una sola vez
  for (const it of items || []) {
    const img = imageMap?.get?.(it.imageId);
    if (!img?.dataUrl || !(it.w > 0) || !(it.h > 0)) continue;
    let emb = yaPuestas.get(it.imageId);
    if (!emb) {
      const bytes = dataUrlToBytes(img.dataUrl);
      const esJpg = /^data:image\/jpe?g/i.test(img.dataUrl);
      emb = esJpg ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
      yaPuestas.set(it.imageId, emb);
    }
    const s = drawSpec(it, paper.h);
    page.drawImage(emb, { x: s.x, y: s.y, width: s.width, height: s.height, rotate: degrees(s.rotate) });
  }
  return doc.save();
}
