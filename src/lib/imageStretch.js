// Estira de verdad los píxeles de una imagen (deformar). `ratio` = proporción
// nueva / proporción de la imagen (1,1 = 10 % más ancha; 0,9 = más alta). Se
// agranda el lado que crece y el otro queda igual: ningún lado pierde
// definición. Conserva la transparencia (sale PNG).

import { stretchedPixelSize } from './imageBleed.js';

function cargar(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo abrir la imagen para deformarla.'));
    img.src = dataUrl;
  });
}

export async function stretchDataUrl(dataUrl, ratio) {
  const img = await cargar(dataUrl);
  const { w, h } = stretchedPixelSize(img.naturalWidth, img.naturalHeight, ratio);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  return { dataUrl: canvas.toDataURL('image/png'), width: w, height: h };
}
