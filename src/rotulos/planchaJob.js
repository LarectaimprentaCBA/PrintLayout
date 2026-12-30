// Integración de Rótulos con el flujo NORMAL de trabajos/pestañas.
//
// La "receta" (spec) describe una plancha armada: qué plancha, qué modelo, la
// tipografía, colores, texto, líneas y ajustes de recuadro. A partir de la
// receta:
//   · buildRotulosTemplate → un template compatible con el editor (celdas +
//     cortes redondeados + QR fijo), con la receta embebida en template.rotulos.
//   · buildRotulosSheet → los 3 PNG compuestos (arte + nombre quemado) por
//     tamaño presente + el mapeo celda→PNG, para PINTAR la pestaña (WYSIWYG).
//   · buildRotulosPdfBytes → el PDF IMPRESO con el MOTOR PROBADO
//     (buildRotulosPlanchaPdf: raster 600dpi, marcas L, QR, corte fijo).
//
// Así la pantalla muestra los PNG y el impreso lo genera el motor de siempre.

import { planchaCeldas, MARK_MARGIN_MM } from './planchas.js';
import { cellsToRoundedRectCuts } from '../lib/grid.js';
import { resolveSizeLayout, resolveScaledOverlay, effectivePad, padForSize, motorDe, motorPara } from './textLayout.js';
import { makeCanvasMeasure, drawRotuloOverlay, pintarCubre } from './drawOverlay.js';
import { cropImageDataUrl } from '../lib/imageCrop.js';
import { buildRotulosPlanchaPdf } from './exportRotulos.js';
import { arteDentroDelCorte } from './arteEnElCorte.js';
import { textoDe } from './textoPorTamano.js';
import { loadRotulosInputs, planchaUsedSizes, fallo } from './rotulosInputs.js';

// Siguen exportándose desde acá (los usaban otros archivos).
export { loadRotulosInputs, planchaUsedSizes };

const LINE_HEIGHT = 1.15;
const MIN_PT = 3;
const MAX_PT = 120;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

// Template compatible con el editor. celdas llevan `size` extra (buildPdf lo
// ignora); el corte redondeado y el QR salen de la MISMA fuente que el .plt.
export function buildRotulosTemplate(planchaId, spec) {
  const p = planchaCeldas(planchaId);
  const celdas = p.celdas.map((c, i) => ({ id: `r${i}`, x: c.x, y: c.y, w: c.w, h: c.h, size: c.size }));
  const cortes = cellsToRoundedRectCuts(p.celdas);
  return {
    name: spec.name,
    pageWidthMm: p.pageWidthMm,
    pageHeightMm: p.pageHeightMm,
    pageCount: 1,
    singlePage: true, // sin fondo PDF: las celdas son guías, el impreso lo hace el motor
    celdas,
    cortes,
    markMarginMm: MARK_MARGIN_MM,
    cutId: p.qrId, // = texto del QR = nombre del .plt fijo
    conQr: true,
    cellWhiteBorderMm: 0, // que el render normal no dibuje marco extra
    cellBorderLineMm: 0,
    rotulos: { ...spec, planchaId }, // la receta completa para re-editar/imprimir
  };
}

// Resuelve líneas + tamaño de fuente para un tamaño (igual que el preview 2C).
// Devuelve el layout Y el aire usado (para abrazar el recuadro al nombre).
function layoutFor(spec, size, textBox, drawBox, measurePt) {
  const outlineMm = (spec.outline?.enabled && spec.outline.widthMm > 0) ? spec.outline.widthMm : 0;
  const pad = effectivePad(drawBox ? padForSize(spec.boxPadMm, size) : 0, outlineMm, textBox);
  const mode = spec.lineModes?.[size] || 'auto';
  const layout = resolveSizeLayout({
    text: textoDe(spec.text, spec.nombrePorTamano, size),
    mode,
    boxWmm: Math.max(1, textBox.w - 2 * pad),
    boxHmm: Math.max(1, textBox.h - 2 * pad),
    minPt: MIN_PT, maxPt: MAX_PT, lineHeightFactor: LINE_HEIGHT, measurePt,
    motor: motorPara(mode, motorDe(spec)), // sin spec.motorTexto = 2, las reglas de siempre
  });
  return { layout, pad };
}

// PNG compuesto de UN tamaño: arte (lo que queda dentro del corte una vez puesta
// la demasía, igual que en el PDF) + nombre quemado. Se
// dibuja con el MISMO motor de canvas que el preview y el PDF (drawRotuloOverlay).
export async function composeSizePng(si, spec, family, vaRecuadro, measurePt, dpi = 300) {
  const { cutMm, arteDataUrl, wPx, hPx, textBox, cubre } = si;
  const drawBox = vaRecuadro && !cubre; // el fondo fijo (§16.6) no abraza al nombre
  const scale = dpi / 25.4;
  const W = Math.max(1, Math.round(cutMm.w * scale));
  const H = Math.max(1, Math.round(cutMm.h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');

  if (arteDataUrl && wPx && hPx) {
    const rect = arteDentroDelCorte(wPx, hPx, cutMm.w, cutMm.h);
    const cropped = await cropImageDataUrl(arteDataUrl, rect, wPx, hPx);
    try { const img = await loadImage(cropped); ctx.drawImage(img, 0, 0, W, H); } catch { /* noop */ }
  }

  if (cubre) pintarCubre(ctx, { cubre, color: si.boxColor, scale });

  const hasText = String(textoDe(spec.text, spec.nombrePorTamano, si.size) ?? '').trim().length > 0;
  if (hasText && family && textBox) {
    const { layout, pad } = layoutFor(spec, si.size, textBox, drawBox, measurePt);
    const { drawLayout, box, drawZone } = resolveScaledOverlay({
      zone: textBox, layout, scale: spec.textScales?.[si.size] || 1, padMm: pad,
      cutW: cutMm.w, cutH: cutMm.h, measurePt, lineHeightFactor: LINE_HEIGHT, maxPt: MAX_PT,
    });
    drawRotuloOverlay(ctx, {
      scale, family, textColor: spec.color, boxColor: si.boxColor,
      drawBox, box: drawBox ? box : null,
      zone: drawZone, layout: drawLayout, outline: spec.outline, lineHeightFactor: LINE_HEIGHT,
    });
  }
  return { dataUrl: canvas.toDataURL('image/png'), width: W, height: H };
}

// Arma la "hoja" para la pestaña: template + 3 PNG (uno por tamaño presente) +
// el mapeo celda→PNG (assignmentsFront, largo = total de celdas).
export async function buildRotulosSheet(spec) {
  const inputs = await loadRotulosInputs(spec);
  const template = buildRotulosTemplate(spec.planchaId, spec);
  const measurePt = inputs.family ? makeCanvasMeasure(inputs.family) : null;

  const images = [];
  const idBySize = {};
  for (const size of inputs.usedSizes) {
    const si = inputs.sizesInput[size];
    if (!si) continue;
    const png = await composeSizePng({ ...si, size }, spec, inputs.family, si.drawBox, measurePt);
    const id = `rot_${size}`;
    idBySize[size] = id;
    images.push({
      id, name: `Rótulo ${size}`, dataUrl: png.dataUrl, width: png.width, height: png.height,
      mime: 'image/png', faces: [],
      physicalSizeMm: { w: si.cutMm.w, h: si.cutMm.h }, physicalSizeMmTrusted: true,
      fitOverride: 'cover',
    });
  }
  const assignmentsFront = template.celdas.map((c) => idBySize[c.size] ?? null);
  return { template, images, assignmentsFront };
}

// PDF IMPRESO con el motor probado. `qr` es opcional: si no se pasa, lo arma con
// la config del server QR + el qrId de la plancha.
// `estricto` (pedidos de la web): sin tipografía o sin arte es un error con su
// código (ver rotulosInputs.js), y una falla del motor sale como MOTOR_PDF.
export async function buildRotulosPdfBytes(spec, { qr, drawMarks = true, estricto = false } = {}) {
  const inputs = await loadRotulosInputs(spec, { estricto });
  const sizes = {};
  for (const size of inputs.usedSizes) {
    const si = inputs.sizesInput[size];
    if (!si) continue;
    sizes[size] = { dataUrl: si.arteDataUrl, wPx: si.wPx, hPx: si.hPx, textBox: si.textBox, cutMm: si.cutMm, arteIncluyeRecuadro: si.arteIncluyeRecuadro };
  }

  // Sin marcas de corte no tiene sentido el QR (no hay corte que pedir) → se
  // anula también el QR, igual que en las grillas normales.
  let qrPayload = drawMarks ? qr : null;
  if (qrPayload === undefined) {
    const plancha = planchaCeldas(spec.planchaId);
    let cfg = null;
    try { cfg = await window.printlayout?.qrcut?.getConfig?.(); } catch { cfg = null; }
    qrPayload = (cfg && plancha.qrId)
      ? { text: plancha.qrId, sizeMm: cfg.qrSizeMm, bottomMm: cfg.qrBottomMm, centered: cfg.qrCentered }
      : null;
  }

  try {
    return await buildRotulosPlanchaPdf({
      model: { sizes, arteIncluyeRecuadro: inputs.arteIncluyeRecuadro },
      family: inputs.family,
      color: spec.color, boxColor: spec.boxColor, noBox: spec.noBox, recuadroObligatorio: spec.recuadroObligatorio, recuadroCubre: spec.recuadroCubre, boxPadMm: spec.boxPadMm,
      text: spec.text, nombrePorTamano: spec.nombrePorTamano, lineModes: spec.lineModes, motorTexto: motorDe(spec), outline: spec.outline, textScales: spec.textScales,
      planchaId: spec.planchaId, markMarginMm: MARK_MARGIN_MM, drawMarks, qr: qrPayload,
    });
  } catch (err) {
    if (err && typeof err.code === 'string' && /^[A-Z_]+$/.test(err.code)) throw err;
    throw fallo('MOTOR_PDF', `No se pudo generar el PDF de la plancha (${err?.message || err}).`);
  }
}
