// CELDA CON PÁGINA PDF (en vectores).
//
// Hasta ahora una celda solo llevaba imágenes (fotos, o un PDF rasterizado a
// 300 ppp). Una "imagen" puede traer en cambio `pdfPage`: una página de un PDF
// que se INCRUSTA tal cual (pdf-lib embedPdf/drawPage) → sale vectorial, con
// sus tipografías y sus vectores, sin pasar por píxeles. Sirve para cualquier
// plancha (la usa la cola de pedidos web de TARJETAS: la tarjeta la dibuja el
// motor de TarjetasApp en vectores y se repite en la plancha).
//
//   image.pdfPage = {
//     bytes | base64,   el PDF (Uint8Array o base64)
//     pageIndex = 0,    qué página
//     key,              opcional: clave para no incrustarla dos veces
//   }
//   image.width / image.height = tamaño de la página (cualquier unidad, solo
//   cuenta la proporción) para la vista previa y el giro.
//
// Cómo cae en la celda: igual que una foto en modo "Enteras" (contain: entra
// entera, centrada) o "Rellenar" (cover: llena la celda y se recorta). Si la
// celda es de la orientación opuesta a la página (celda parada, tarjeta
// acostada), la página se gira 90° en sentido horario, como hace la app con las
// fotos en las plantillas de medidas mezcladas: así llena la celda.
//
// Todo este archivo son cuentas PURAS (sin pdf-lib ni pantalla) → se testea en node.
//
// PDF importado A MANO (importar archivos / arrastrar un PDF a la plantilla): la
// página se guarda en la imagen como `pdfPage` con la `huella` de su vista
// previa. Sale en vectores SOLO mientras la imagen sigue siendo esa página tal
// cual: si se editó (recorte, giro, sangrado del editor…), su vista previa
// cambia, la huella ya no coincide y sale de los píxeles, como siempre. Lo
// mismo si en "Rellenar" la foto está corrida (punto focal o caras: el vector
// se recorta al centro) o si la celda lleva sangrado de color (necesita los
// píxeles). La cola de tarjetas no pone huella: siempre en vectores.

import { huella } from './pdfRegion.js';

/** ¿La celda dibuja la página PDF en vectores? */
export function usarPaginaPdf(image, { fitMode = 'contain', conSangradoColor = false } = {}) {
  const pp = image?.pdfPage;
  if (!pp || !(pp.bytes || pp.base64)) return false;
  if (!pp.huella) return true; // cola de tarjetas
  if (pp.huella !== huella(image.dataUrl)) return false; // se editó
  if (conSangradoColor) return false;
  if (fitMode === 'cover') {
    const fp = image.focalPoint;
    if (fp && Number.isFinite(fp.x) && Number.isFinite(fp.y) && (Math.abs(fp.x - 0.5) > 1e-3 || Math.abs(fp.y - 0.5) > 1e-3)) return false;
    if (Array.isArray(image.faces) && image.faces.length > 0) return false;
  }
  return true;
}

/** ¿Es una página importada a mano (con huella)? Gira con la regla de las fotos. */
export function esPaginaImportada(image) {
  return !!image?.pdfPage?.huella;
}

/** ¿La página va girada 90° en esta celda? (orientaciones opuestas). */
export function pdfCellNeedsRotation(cellW, cellH, pageW, pageH) {
  const co = cellW > cellH + 0.1 ? 'l' : (cellH > cellW + 0.1 ? 'p' : 's');
  const po = pageW > pageH ? 'l' : (pageH > pageW ? 'p' : 's');
  return co !== 's' && po !== 's' && co !== po;
}

/**
 * Dónde y cómo dibujar una página PDF dentro de un recuadro (coordenadas PDF,
 * en puntos, con la Y hacia arriba).
 *   box        { x, y, w, h }   recuadro destino (esquina inferior izquierda)
 *   pageW/H    tamaño de la página a incrustar, en puntos
 *   fit        'contain' (entera, centrada) | 'cover' (llena y se recorta)
 *   quarter    true = girar 90° horario (orientaciones opuestas)
 *   half       true = además girar 180° (dorso doble faz con el contenido al revés)
 * → { x, y, width, height, rotate (grados para pdf-lib), clip (recuadro a
 *     recortar o null), drawn { x, y, w, h } (lo que ocupa, sin girar) }
 *
 * `width`/`height` son los de la página SIN girar (lo que espera drawPage);
 * (x, y) es el ancla ya corrida para que, girada, caiga justo en `drawn`.
 */
export function placePdfPage({ box, pageW, pageH, fit = 'contain', quarter = false, half = false }) {
  // Lo que ocupa girada: ancho y alto se intercambian.
  const ew = quarter ? pageH : pageW;
  const eh = quarter ? pageW : pageH;
  const s = fit === 'cover'
    ? Math.max(box.w / ew, box.h / eh)
    : Math.min(box.w / ew, box.h / eh);
  const dw = ew * s;
  const dh = eh * s;
  const drawn = { x: box.x + (box.w - dw) / 2, y: box.y + (box.h - dh) / 2, w: dw, h: dh };
  const width = pageW * s;
  const height = pageH * s;
  // pdf-lib gira alrededor del ancla en sentido ANTIhorario con grados
  // positivos: 90° horario = -90.
  let deg = (quarter ? -90 : 0) + (half ? 180 : 0);
  deg = ((deg % 360) + 360) % 360; // 0, 90, 180, 270
  const rad = (deg * Math.PI) / 180;
  const cos = Math.round(Math.cos(rad));
  const sin = Math.round(Math.sin(rad));
  // Esquinas de la página girada (sin correr) → la de abajo a la izquierda.
  const pts = [[0, 0], [width, 0], [0, height], [width, height]].map(([u, v]) => [u * cos - v * sin, u * sin + v * cos]);
  const minX = Math.min(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1]));
  return {
    x: drawn.x - minX,
    y: drawn.y - minY,
    width,
    height,
    rotate: deg,
    clip: fit === 'cover' && (dw > box.w + 1e-6 || dh > box.h + 1e-6) ? { ...box } : null,
    drawn,
  };
}
