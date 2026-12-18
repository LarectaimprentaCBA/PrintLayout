// Catálogo de planchas: PrintLayout es la FUENTE DE VERDAD.
//
// Tabla `planchas_catalogo` (PK = id de catálogo/negocio):
//   id                   -> id ESTABLE de negocio (ej. "polaroid"). Lo tipea/confirma
//                           Mariano al marcar oficial. Es el enganche con la web
//                           (items.tamano.id) y el CRM (precios_planchas.plancha_id).
//   label                -> nombre visible.
//   wmm, hmm             -> tamaño de la foto (celda).
//   fotos_por_plancha    -> cantidad de celdas.
//   plantilla_printlayout-> id interno de la plantilla (cómo la cargo para armar).
//   activo               -> baja lógica (la web filtra activo=true).
//   marco_wmm, marco_hmm -> tamaño del MARCO (corte exterior) que envuelve la foto
//                           (ej. el borde blanco de una Polaroid). null si no hay marco.
//   foto_left_mm, foto_top_mm -> posición de la foto dentro del marco (offset desde
//                           el borde sup-izq del marco). null si no hay marco.
//   texto_left_mm, texto_top_mm, texto_wmm, texto_hmm -> zona del texto debajo de la
//                           foto, desde la esquina sup-izq del marco (contrato §14.3).
//                           null = la web no ofrece texto en esa plancha.
//   Con los 4 campos del marco la web puede dibujar la plancha real; si son null dibuja la
//   foto sola (sticker / foto a sangre).
//
// El criterioHoja del "A medida" NO va acá: va a `config_fotos`
// (clave 'criterio_hoja_custom'). Los PRECIOS los maneja el CRM (no van acá).

import { CUSTOM_SHEET } from './sheetCriteria.js';
import { frameForTemplate, publishedFrame } from '../lib/photoFrame.js';
import { zonaTextoPlancha } from '../lib/fotoTexto.js';

export const CRITERIO_CUSTOM_KEY = 'criterio_hoja_custom';

function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}

// Geometría del marco: vive en lib/photoFrame.js porque la MISMA regla decide si
// una foto puede entrar girada (la web y la app tienen que coincidir).
export { frameForTemplate };

// Sugerencia de id de catálogo a partir del nombre (Mariano la puede cambiar).
export function slugifyCatalogId(name) {
  return (
    String(name || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '') // saca tildes/diacríticos
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'plancha'
  );
}

// Fila de catálogo para una plantilla (con su catalogoId ya asignado).
export function catalogRowForTemplate(t, activo) {
  const celdas = Array.isArray(t.celdas) ? t.celdas : [];
  const c0 = celdas[0] || {};
  const marco = publishedFrame(t);
  const zona = zonaTextoPlancha(t);
  return {
    id: t.catalogoId,
    label: t.name || t.catalogoId,
    wmm: round1(c0.w),
    hmm: round1(c0.h),
    fotos_por_plancha: celdas.length,
    plantilla_printlayout: t.id,
    activo: !!activo,
    // Geometría del marco (null si la foto va a sangre / sin borde).
    marco_wmm: marco.wmm,
    marco_hmm: marco.hmm,
    foto_left_mm: marco.left,
    foto_top_mm: marco.top,
    // Zona del texto debajo de la foto (solo las de franja ancha abajo).
    texto_left_mm: zona?.x ?? null,
    texto_top_mm: zona?.y ?? null,
    texto_wmm: zona?.w ?? null,
    texto_hmm: zona?.h ?? null,
  };
}

// Todas las oficiales activas (para "Publicar catálogo" de una).
export function buildCatalogRows(templates) {
  return (templates || [])
    .filter((t) => t && t.oficial && t.catalogoId)
    .map((t) => catalogRowForTemplate(t, true));
}

// Valor jsonb del criterio del "A medida" para config_fotos.
// Las 6 claves base (paperW/H, marginX/Y, spacingX/Y) son el contrato fijo; el
// resto (corte y rango min/max) son aditivas para que la web valide qué tamaños
// acepta y sepa cómo se arma la hoja. El máximo = área útil (hoja − márgenes).
export function buildCriterioCustomValue() {
  const usableW = round1(CUSTOM_SHEET.paperWidthMm - 2 * CUSTOM_SHEET.marginXMm);
  const usableH = round1(CUSTOM_SHEET.paperHeightMm - 2 * CUSTOM_SHEET.marginYMm);
  return {
    paperW: CUSTOM_SHEET.paperWidthMm,
    paperH: CUSTOM_SHEET.paperHeightMm,
    marginX: CUSTOM_SHEET.marginXMm,
    marginY: CUSTOM_SHEET.marginYMm,
    spacingX: CUSTOM_SHEET.spacingXMm,
    spacingY: CUSTOM_SHEET.spacingYMm,
    // Cómo se arma/corta la hoja.
    markMargin: CUSTOM_SHEET.markMarginMm,
    cutMargin: CUSTOM_SHEET.cutMarginMm,
    cutShape: CUSTOM_SHEET.cutShape,
    // Rango de tamaños aceptados (mm).
    minW: CUSTOM_SHEET.minWmm,
    minH: CUSTOM_SHEET.minHmm,
    maxW: usableW,
    maxH: usableH,
  };
}
