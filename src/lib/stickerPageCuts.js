// PDF de stickers: arma los cortes de UNA hoja según el modo elegido.
//   'cliente'    → la línea que dibujó el cliente (tal cual, con menos puntos)
//   'contorno'   → la silueta de cada sticker, con un borde de aire
//   'rectangulo' → un rectángulo alrededor de cada sticker
//   'ninguno'    → nada
// Los cortes salen en mm del ARTE (origen arriba-izquierda de la página del PDF).
// Usa pantalla (canvas) y el trazador: no corre en node.

import { rasterizePdfPagesAt } from './pdfPreview.js';
import { computeStickerContour, contoursToCellCortes } from './stickerContour.js';
import { rectCutsFrom, simplifyCuts, sortCuts, bboxOf } from './stickerSheets.js';

const TRAZO_MAX_PX = 2800;      // lado largo de la hoja al trazar (A3 → 0,15 mm por punto)
const PIEZA_MIN_MM = 6;         // algo más chico que esto no es un sticker (texto suelto, motas)
const trazos = new Map();       // clave → Promise<{ contours, w, h }>

function trazarHoja(bytes, pdfKey, pageIndex, artW, artH, tolerancia) {
  const key = `${pdfKey}:${pageIndex}:${tolerancia}`;
  if (trazos.has(key)) return trazos.get(key);
  const p = (async () => {
    const dpi = Math.min(220, TRAZO_MAX_PX / (Math.max(artW, artH) / 25.4));
    const [pg] = await rasterizePdfPagesAt(bytes, {
      dpi, format: 'image/png', pageIndices: [pageIndex + 1], as: 'arraybuffer',
    });
    if (!pg?.buffer) throw new Error('No se pudo dibujar la hoja.');
    const blob = new Blob([pg.buffer], { type: 'image/png' });
    // Borde externo: la forma queda llena (no se engancha del dibujo de adentro).
    const r = await computeStickerContour(blob, {
      tolerance: tolerancia, detectHoles: false, maxDim: TRAZO_MAX_PX,
    });
    return { contours: r.contours, w: r.maskedW, h: r.maskedH };
  })();
  trazos.set(key, p);
  p.catch(() => trazos.delete(key));
  if (trazos.size > 80) trazos.delete(trazos.keys().next().value);
  return p;
}

/**
 * @returns {Promise<{ cortes: Array, aviso: string|null }>}
 */
export async function cutsForStickerPage({
  bytes, pdfKey, pageIndex, artW, artH, modo, bordeMm = 0, tolerancia = 32, lineasCliente = [],
}) {
  if (modo === 'ninguno') return { cortes: [], aviso: null };
  if (modo === 'cliente') {
    if (!lineasCliente?.length) return { cortes: [], aviso: 'Esta hoja no trae línea de corte del cliente.' };
    return { cortes: sortCuts(simplifyCuts(lineasCliente)), aviso: null };
  }
  const { contours, w, h } = await trazarHoja(bytes, pdfKey, pageIndex, artW, artH, tolerancia);
  const hoja = { x: 0, y: 0, w: artW, h: artH };
  // Fuera lo que no es un sticker: motas y, si el fondo no es liso, "la hoja entera".
  const limpiar = (lista) => lista.filter((p) => {
    const b = bboxOf(p);
    if (!b) return false;
    if (b.w < PIEZA_MIN_MM || b.h < PIEZA_MIN_MM) return false;
    if (b.w > artW * 0.92 && b.h > artH * 0.92) return false;
    return true;
  });
  // Las siluetas exactas (sin borde): cuántos stickers hay de verdad.
  const crudas = contoursToCellCortes(contours, hoja, w, h, { bleedMm: 0, includeHoles: false, smoothMm: 0.2 });
  const sueltas = limpiar(crudas);
  if (!sueltas.length) {
    return {
      cortes: [],
      aviso: crudas.length > 0
        ? 'No pude separar los stickers del fondo (el fondo de la hoja no es liso, o están pegados entre sí). Dejala sin corte o pedile al cliente la línea de corte.'
        : 'No encontré stickers en esta hoja.',
    };
  }
  let polys;
  let aviso = null;
  if (modo === 'rectangulo') {
    // El rectángulo sale de la silueta exacta y el aire se suma después.
    polys = rectCutsFrom(sueltas, bordeMm);
  } else {
    // Borde negativo: la silueta se achica y el corte entra en el dibujo.
    polys = bordeMm !== 0
      ? limpiar(contoursToCellCortes(contours, hoja, w, h, { bleedMm: bordeMm, includeHoles: false, smoothMm: 0.2 }))
      : sueltas;
    if (bordeMm < 0 && polys.length < sueltas.length) {
      const perdidos = sueltas.length - polys.length;
      aviso = `Con ${String(bordeMm).replace('.', ',').replace('-', '−')} mm hacia adentro, ${perdidos === 1 ? 'un sticker queda' : `${perdidos} stickers quedan`} sin corte (son muy finos). Achicá lo que entra.`;
    } else if (polys.length < sueltas.length) {
      // Con mucho borde, los stickers vecinos se tocan y quedarían unidos en un solo corte.
      const pegados = sueltas.length - polys.length;
      aviso = `Con ${String(bordeMm).replace('.', ',')} mm de borde, ${pegados === 1 ? 'un sticker queda unido' : `${pegados} stickers quedan unidos`} al de al lado (están muy cerca). Achicá el borde.`;
    }
  }
  // Dentro de la página del PDF (un borde grande puede asomarse afuera del arte; eso está bien
  // mientras entre en el papel, lo revisa la ventana).
  return { cortes: sortCuts(polys.map((p) => p.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]))), aviso };
}
