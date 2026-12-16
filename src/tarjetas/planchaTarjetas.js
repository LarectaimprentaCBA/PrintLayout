// PLANCHA OFICIAL DE TARJETAS (pedidos web, contrato WEB-CRM §12).
//
// Las MISMAS posiciones que la plantilla "Tarjetas doble faz" del taller
// (tpl_mouer7dv_ohjpf3: 25 tarjetas, 5 × 5, celdas paradas de 54 × 89 mm), pero
// sobre el papel REAL de esa plantilla, 322 × 472 mm (su "Tamaño de hoja"): ella
// mide 325 × 475 y se imprimía centrada en 322 × 472, o sea todo 1,5 mm más
// arriba y a la izquierda. Decisión de Mariano (16/12/2026): una COPIA con las
// marcas que pone la app (círculos, como las demás planchas), no las L viejas
// dibujadas en el PDF de fondo; su "Tarjetas doble faz" queda como está.
//
// Cada celda = la tarjeta con su sangrado (85 × 50 + 2 mm por lado = 89 × 54,
// girada). El corte es un rectángulo por tarjeta, 2 mm adentro de la celda
// (85 × 50). El QR del plotter va abajo al centro, pero con SU PROPIA altura
// (qrDeLaPlancha): con la config general de la PC (8 mm, centro a 9,5 mm) los
// módulos llegaban a 13,5 mm y el recuadro blanco a 14,5, o sea tapaba 1 mm del
// sangrado de la tarjeta central de la fila de abajo (que empieza a 13,5 mm del
// borde). Ahora el recuadro queda 0,25 mm por debajo de esa fila y los módulos a
// no menos de 4,5 mm del borde del papel; para eso el QR baja ~1 mm y, si hace
// falta, se achica un poco (con 8 mm queda de 7,75 mm, centro a 8,375 mm).
//
// Definida en el CÓDIGO (no en templates.json): así es idéntica en todas las PC
// y no depende de que alguien la cree o la sincronice.

import { qrBajoLasCeldas } from '../lib/qrGeometry.js';

export const TARJETAS_CATALOGO_ID = 'tarjetas-web';
export const TARJETAS_POR_HOJA = 25;
export const TARJETA_MM = Object.freeze({ ancho: 85, alto: 50, sangrado: 2 });

const PAPEL = { w: 322, h: 472 };
const CELDA = { w: TARJETA_MM.alto + 2 * TARJETA_MM.sangrado, h: TARJETA_MM.ancho + 2 * TARJETA_MM.sangrado }; // 54 × 89 (parada)
const COLUMNAS = 5;
const FILAS = 5;
// Bloque centrado en el papel: 26 mm a los costados, 13,5 mm arriba y abajo.
const X0 = (PAPEL.w - COLUMNAS * CELDA.w) / 2;
const Y0 = (PAPEL.h - FILAS * CELDA.h) / 2;

function armarCeldas() {
  const celdas = [];
  for (let f = 0; f < FILAS; f++) {
    for (let c = 0; c < COLUMNAS; c++) {
      celdas.push({ id: f * COLUMNAS + c, x: X0 + c * CELDA.w, y: Y0 + f * CELDA.h, w: CELDA.w, h: CELDA.h });
    }
  }
  return celdas;
}

function corteDe(celda) {
  const s = TARJETA_MM.sangrado;
  const x0 = celda.x + s; const y0 = celda.y + s;
  const x1 = celda.x + celda.w - s; const y1 = celda.y + celda.h - s;
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
}

/** La plantilla de la plancha (lo que consumen buildPdf y el corte base). */
export function tarjetasWebTemplate() {
  const celdas = armarCeldas();
  return {
    id: 'oficial_tarjetas_web',
    name: 'Tarjetas web (85 × 50)',
    oficial: true,
    catalogoId: TARJETAS_CATALOGO_ID,
    cutId: TARJETAS_CATALOGO_ID,
    pdfBase64: null,
    singlePage: true,
    pageWidthMm: PAPEL.w,
    pageHeightMm: PAPEL.h,
    celdas,
    celdasDorso: [],
    cortes: celdas.map(corteDe),
    markMarginMm: 10,
    conQr: true,
    cutShape: 'rect',
    cutMarginMm: 0,
    safetyMm: 2,
  };
}

/**
 * Altura y tamaño del QR en ESTA plancha para el tamaño de QR de la PC
 * (`sizeMm`), de modo que ni el QR ni su recuadro blanco ni el texto toquen una
 * celda. → { bottomMm, sizeMm, achicado } | null si no entra.
 */
export function qrDeLaPlancha(sizeMm = 8) {
  const t = tarjetasWebTemplate();
  return qrBajoLasCeldas(t.celdas, { pageWmm: t.pageWidthMm, pageHmm: t.pageHeightMm, sizeMm: Number(sizeMm) || 8, centered: true });
}

// Cuántas hojas lleva un pedido lo decide el MAIN (electron/intake/tarjetas.cjs,
// ceil(cantidad / 25)) y llega en el evento: una sola regla.

/** La misma tarjeta (`imageId`) en todas las celdas de `hojas` hojas. */
export function asignacionesTarjetas(imageId, hojas) {
  return Array.from({ length: hojas * TARJETAS_POR_HOJA }, () => imageId);
}
