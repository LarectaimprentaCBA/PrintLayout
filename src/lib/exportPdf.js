import {
  PDFDocument, rgb, cmyk, degrees, StandardFonts,
  pushGraphicsState, popGraphicsState, rectangle, clip, endPath,
} from 'pdf-lib';
import qrcode from 'qrcode-generator';
import {
  cellPositions,
  cellsForPage,
  pageStartOffset,
  fixedPageCount,
  backRotate180,
  cutIdForPage,
  cutsForPage,
  hasMixedOrientations,
  cellNeedsRotation,
} from './templates.js';
import { coverCropRect, coverObjectPosition } from './faceDetection.js';
import { cropImageDataUrl } from './imageCrop.js';
import { rotateImageDataUrl90CW, rotatedCellFraming } from './imageRotate.js';
import { renderPdfBytesToImages } from './pdfPreview.js';
import { pdfCellNeedsRotation, placePdfPage, usarPaginaPdf, esPaginaImportada } from './pdfCell.js';
import {
  colorBleedFor, bleedAllowances, bleedPlacement, getColorBleedImage, maxHaloMm, colorBleedActive,
} from './contour/colorBleed.js';
import { tagBackPlacements } from './tagSheets.js';
import {
  linearBleedMm, perimeterSides, sidesToExtend, bleedStripRects, containRect, getEdgeStrips,
} from './linearBleed.js';
import { stickerPdfKey, stickerPdfBytes } from './stickerPdfStore.js';
import {
  hasLabelText, sheetOf, layoutLabel, placeLines, hexToRgb01, layoutBox, normRot, rotatePoint,
} from './labelText.js';
import { loadLabelFont, makeMeasure } from './labelTextFonts.js';
import { trazosDeHoja, COLOR_TEXTO_FOTO } from './fotoTexto.js';

const MM_TO_PT = 72 / 25.4;

function dataUrlToBytes(dataUrl) {
  const comma = dataUrl.indexOf(',');
  const base64 = dataUrl.slice(comma + 1);
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function detectMime(dataUrl, fallback = 'image/jpeg') {
  const m = /^data:([^;]+);/.exec(dataUrl);
  return m ? m[1].toLowerCase() : fallback;
}

// '#rrggbb' (el formato del <input type="color">) → rgb() de pdf-lib. Negro si
// no parsea.
function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return rgb(0, 0, 0);
  const n = parseInt(m[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function fitContain(cellW, cellH, imgW, imgH) {
  const cellAr = cellW / cellH;
  const imgAr = imgW / imgH;
  let drawW;
  let drawH;
  if (imgAr > cellAr) {
    drawW = cellW;
    drawH = cellW / imgAr;
  } else {
    drawH = cellH;
    drawW = cellH * imgAr;
  }
  const dx = (cellW - drawW) / 2;
  const dy = (cellH - drawH) / 2;
  return { drawW, drawH, dx, dy };
}

// 4 marcas de registro en las esquinas de la HOJA FÍSICA. Las usa el plotter
// A3 Max 4 Pro para alinear el corte ópticamente. Se dibujan solo cuando la
// plantilla no tiene fondo propio (grilla rápida, auto-pack) y `markMarginMm>0`.
//
// IMPORTANTE — van contra la HOJA física (pageWpt/pageHpt), NO contra la
// plantilla: el .plt (send_to_plotter) calcula la ventana como hoja − 2×margen,
// así que si las marcas se ubicaran contra la plantilla (centrada en una hoja
// más grande) el corte saldría corrido. Misma verdad que el QR (qrPlacementMm).
//
// markType:
//   'circle' (default) = círculo relleno Ø5mm (radio 2,5mm), negro K puro,
//                        con disco blanco de 9mm detrás (resguardo, como el QR),
//                        que coincide con CMD:103,5 del plugin de Corel.
//   'L'                = marcas L de antes (brazo 10mm, trazo 0.3mm) = CMD:103,0.
//                        Se deja seleccionable para poder volver atrás.
export function drawRegistrationMarks(page, {
  pageWpt, pageHpt, markMarginMm, markType = 'circle',
}) {
  if (!markMarginMm || markMarginMm <= 0) return;
  const m = markMarginMm * MM_TO_PT;

  // Centros de las marcas: a `markMarginMm` de cada borde de la hoja física.
  // En coords PDF (Y arriba). top = Y alta, bottom = Y baja.
  const left = m;
  const right = pageWpt - m;
  const top = pageHpt - m;
  const bottom = m;
  if (right <= left || top <= bottom) return;

  const corners = [
    [left, top], [right, top], [left, bottom], [right, bottom],
  ];
  // Negro de UNA sola tinta (K puro), no cuatro tintas → registro limpio.
  const black = cmyk(0, 0, 0, 1);

  if (markType === 'L') {
    const arm = 10 * MM_TO_PT;
    const thickness = 0.3 * MM_TO_PT;
    const line = (x1, y1, x2, y2) => page.drawLine({
      start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness, color: black,
    });
    // Cada brazo apunta hacia adentro del área.
    line(left, top, left + arm, top);
    line(left, top, left, top - arm);
    line(right, top, right - arm, top);
    line(right, top, right, top - arm);
    line(left, bottom, left + arm, bottom);
    line(left, bottom, left, bottom + arm);
    line(right, bottom, right - arm, bottom);
    line(right, bottom, right, bottom + arm);
    return;
  }

  // Círculos (default): en pdf-lib `size` es el RADIO.
  const radiusPt = 2.5 * MM_TO_PT;       // Ø 5 mm
  const guardPt = 4.5 * MM_TO_PT;        // disco blanco Ø 9 mm (2 mm de resguardo)
  // Primero todos los discos blancos, después los círculos negros (así ninguno
  // tapa a otro si el margen fuera muy chico y llegaran a solaparse).
  for (const [x, y] of corners) {
    page.drawCircle({ x, y, size: guardPt, color: rgb(1, 1, 1) });
  }
  for (const [x, y] of corners) {
    page.drawCircle({ x, y, size: radiusPt, color: black });
  }
}

// Marcas L clásicas ubicadas contra el ÁREA dada (offset + tamaño). La usa el
// export de Rótulos, que arma su propio layout y las quiere contra su caja. El
// print-and-cut de grilla/auto-pack usa drawRegistrationMarks (círculos, contra
// la hoja física). Brazo 10 mm, trazo 0.3 mm, negro.
export function drawCornerMarks(page, {
  offsetXpt, offsetYpt, templateWpt, templateHpt, markMarginMm,
}) {
  if (!markMarginMm || markMarginMm <= 0) return;
  const m = markMarginMm * MM_TO_PT;
  const arm = 10 * MM_TO_PT;
  const thickness = 0.3 * MM_TO_PT;
  const color = rgb(0, 0, 0);

  const left = offsetXpt + m;
  const right = offsetXpt + templateWpt - m;
  const top = offsetYpt + templateHpt - m;
  const bottom = offsetYpt + m;
  if (right <= left || top <= bottom) return;

  const line = (x1, y1, x2, y2) => page.drawLine({
    start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness, color,
  });
  line(left, top, left + arm, top);
  line(left, top, left, top - arm);
  line(right, top, right - arm, top);
  line(right, top, right, top - arm);
  line(left, bottom, left + arm, bottom);
  line(left, bottom, left, bottom + arm);
  line(right, bottom, right - arm, bottom);
  line(right, bottom, right, bottom + arm);
}

// Cruz de registro para DOBLE FAZ: dibuja cruces (+) en coordenadas ABSOLUTAS
// de la hoja física (pageWpt/pageHpt), SIN el ajuste de dorso (offsetXpt/Ypt).
// Se dibuja IGUAL en frente y dorso → al imprimir ambas caras y mirarlas a
// contraluz, el desplazamiento entre las cruces del frente y las del dorso ES el
// desfase del volteo manual. Con eso Mariano sabe cuánto poner en "Ajuste de
// dorso (mm)". Solo las 4 cruces de las ESQUINAS: alcanzan para medir el
// corrimiento y ver si hay giro, y quedan fuera del diseño (la del centro lo
// arruinaba porque Mariano imprime hojas llenas de diseño).
export function drawRegistrationCross(page, {
  pageWpt, pageHpt, marginMm = 7,
}) {
  const thickness = 0.25 * MM_TO_PT;
  const black = cmyk(0, 0, 0, 1); // K puro = registro limpio
  const cross = (cx, cy, armMm) => {
    const a = armMm * MM_TO_PT;
    page.drawLine({ start: { x: cx - a, y: cy }, end: { x: cx + a, y: cy }, thickness, color: black });
    page.drawLine({ start: { x: cx, y: cy - a }, end: { x: cx, y: cy + a }, thickness, color: black });
  };
  const m = marginMm * MM_TO_PT;
  // Solo las esquinas (sin la del centro, que caía sobre el diseño).
  cross(m, m, 3);
  cross(pageWpt - m, m, 3);
  cross(m, pageHpt - m, 3);
  cross(pageWpt - m, pageHpt - m, 3);
}

// Posición del QR en la HOJA física, en mm. ÚNICA fuente de la fórmula: la usan
// tanto el PDF (drawQr) como la vista previa del canvas, así coinciden.
// Devuelve el borde IZQUIERDO (xLeftMm) y el borde INFERIOR del QR medido desde
// el borde inferior de la hoja (yBottomMm). Centro vertical del QR = `bottomMm`.
export function qrPlacementMm({ pageWmm, sizeMm = 8, bottomMm = 9.5, centered = true }) {
  const xLeftMm = centered ? (pageWmm - sizeMm) / 2 : 10;
  const yBottomMm = bottomMm - sizeMm / 2;
  return { xLeftMm, yBottomMm, sizeMm };
}

// Matriz del QR para `text` (qrcode-generator, corrección 'M'). Compartida por
// el PDF y el canvas para que dibujen exactamente el mismo QR.
export function qrMatrix(text) {
  const qr = qrcode(0, 'M'); // typeNumber 0 = auto
  qr.addData(String(text));
  qr.make();
  const n = qr.getModuleCount();
  const cells = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) cells.push([r, c]);
  return { n, cells };
}

// Dibuja un QR VECTORIAL (nítido a cualquier DPI) en la HOJA física. El QR
// contiene SOLO el texto `text` (= nombre del corte), igual que en busca2: la
// cámara del cabezal lo lee y el server QR sirve <text>.plt. La posición es
// relativa a la hoja física (pageWmm/pageHmm), NO al área de la plantilla.
// Sin `text` → no dibuja nada (los callers actuales no pasan qr → todo igual).
export function drawQr(page, {
  text, pageWmm, sizeMm = 8, bottomMm = 9.5, centered = true, showText = false, font = null,
}) {
  if (!text) return;
  const { n, cells } = qrMatrix(text);
  const { xLeftMm, yBottomMm } = qrPlacementMm({ pageWmm, sizeMm, bottomMm, centered });
  const sizePt = sizeMm * MM_TO_PT;
  const moduleSz = sizePt / n;
  const xLeftPt = xLeftMm * MM_TO_PT;
  const yBottomPt = yBottomMm * MM_TO_PT;

  // Quiet zone: recuadro blanco ~1mm alrededor ANTES de los módulos (contraste
  // para el escáner, por si abajo hubiera arte o color).
  const quietPt = 1 * MM_TO_PT;
  page.drawRectangle({
    x: xLeftPt - quietPt,
    y: yBottomPt - quietPt,
    width: sizePt + 2 * quietPt,
    height: sizePt + 2 * quietPt,
    color: rgb(1, 1, 1),
  });

  // Módulos oscuros. La matriz tiene la fila 0 ARRIBA; en PDF la Y crece hacia
  // arriba, así que invertimos la fila al mapear.
  for (const [r, c] of cells) {
    page.drawRectangle({
      x: xLeftPt + c * moduleSz,
      y: yBottomPt + (n - 1 - r) * moduleSz,
      width: moduleSz,
      height: moduleSz,
      color: rgb(0, 0, 0),
    });
  }

  // Texto opcional a la DERECHA del QR, centrado vertical (como el print de Corel).
  if (showText && font) {
    const fontSize = 7.5;
    const tx = xLeftPt + sizePt + quietPt + 2 * MM_TO_PT;
    const ty = yBottomPt + sizePt / 2 - fontSize * 0.35;
    page.drawText(String(text), { x: tx, y: ty, size: fontSize, font, color: rgb(0, 0, 0) });
  }
}

function base64ToBytes(base64) {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// Un PDF con el DISEÑO de la hoja (fondo de la plantilla, arte de la plancha de
// tags, PDF de stickers, tarjeta en vectores) que no se puede abrir: protegido
// (contraseña o restricciones, típico de algunos PDF bajados de internet) o
// dañado. ANTES se seguía de largo y la hoja salía con marcas y QR pero SIN el
// diseño, y se imprimía en blanco sin ningún aviso. Ahora el armado FALLA con
// este mensaje (lo muestra el aviso de "Exportar PDF" / "Imprimir"; en las colas
// de pedidos el pedido queda sin procesar). `queEs` = qué PDF, para el mensaje.
function errorPdfIlegible(queEs, err) {
  const detalle = String(err?.message || err || '');
  const protegido = /encrypt/i.test(detalle);
  const motivo = protegido
    ? 'está protegido (tiene contraseña o restricciones)'
    : 'está dañado o no se puede abrir';
  const e = new Error(
    `No se pudo leer ${queEs}: ${motivo}. No se armó la hoja para que no salga sin el diseño. `
    + 'Pasalo por Herramientas → Reparar PDF (o volvé a guardarlo desde Corel/Canva) y cargalo de nuevo.',
  );
  e.code = 'PDF_ILEGIBLE';
  e.cause = err;
  return e;
}

// Path SVG de un rectangulo con puntas redondeadas (0,0)-(w,h), y hacia ABAJO.
function roundedRectPath(w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rr <= 0) return `M 0 0 H ${w} V ${h} H 0 Z`;
  return [
    `M ${rr} 0`, `H ${w - rr}`, `A ${rr} ${rr} 0 0 1 ${w} ${rr}`,
    `V ${h - rr}`, `A ${rr} ${rr} 0 0 1 ${w - rr} ${h}`,
    `H ${rr}`, `A ${rr} ${rr} 0 0 1 0 ${h - rr}`,
    `V ${rr}`, `A ${rr} ${rr} 0 0 1 ${rr} 0`, 'Z',
  ].join(' ');
}

// Dibuja el borde blanco / la linea de marco CON LA FORMA DE LA PIEZA.
// Antes era siempre drawRectangle: en una plantilla CIRCULAR el marco salia
// como un recuadro CUADRADO sobre una pieza redonda (y al cortar quedaban 4
// tiras de linea sueltas). 'contour' y cualquier otra forma caen a rectangulo.
// insetPt achica la caja por los 4 lados (lo usamos para meter la linea DENTRO
// del corte: medio grosor + el margen de corte).
function drawPieceShape(page, shape, {
  x, y, w, h, insetPt = 0, radiusPt = 0, fill = null, borderColor = null, borderWidth = 0,
}) {
  const opts = {};
  if (fill) opts.color = fill;
  if (borderColor) { opts.borderColor = borderColor; opts.borderWidth = borderWidth; }
  if (shape === 'circle') {
    const r = Math.min(w, h) / 2 - insetPt;
    if (r <= 0) return;
    page.drawEllipse({ x: x + w / 2, y: y + h / 2, xScale: r, yScale: r, ...opts });
    return;
  }
  const bx = x + insetPt;
  const by = y + insetPt;
  const bw = w - 2 * insetPt;
  const bh = h - 2 * insetPt;
  if (bw <= 0 || bh <= 0) return;
  if (shape === 'rounded' && radiusPt > 0) {
    // drawSvgPath usa el eje Y invertido y ancla el (0,0) del path en (x,y).
    page.drawSvgPath(roundedRectPath(bw, bh, Math.max(0, radiusPt - insetPt)), {
      x: bx, y: by + bh, ...opts,
    });
    return;
  }
  page.drawRectangle({ x: bx, y: by, width: bw, height: bh, ...opts });
}

// Renderiza una "cara" (frente o dorso) como pagina(s) sobre un doc existente.
// El embedCache se comparte entre llamadas para que las mismas imagenes usadas
// en frente y dorso se embeban una sola vez.
async function appendFaceToDoc(doc, ctx, template, assignments, options) {
  const { layoutFitMode, embedBackground, face, paperWmm, paperHmm, qr } = options;
  // drawMarks: si es false, NO se dibujan las marcas L de corte aunque la
  // plantilla las tenga generadas. Default true (comportamiento histórico).
  // Solo aplica a marcas generadas (grilla rápida); las marcas embebidas en
  // el PDF de fondo no se pueden quitar desde acá.
  const drawMarks = options.drawMarks !== false;
  // rotateContent180: gira cada imagen 180° dentro de su celda. Lo usamos en el
  // dorso de la grilla doble faz con volteo arriba-abajo (backFlip: 'tb'): la
  // hoja se gira sobre el eje horizontal, asi que el contenido del dorso, que
  // se imprime derecho, saldria cabeza abajo. Lo pre-rotamos para compensar.
  const rotate180 = options.rotateContent180 === true;
  const { imageMap, embedCache } = ctx;

  // Plantillas de orientaciones MEZCLADAS: la misma imagen se rota 90° en los
  // casilleros de la orientación opuesta (ver cellNeedsRotation). Rotamos el
  // BITMAP una vez por imagen (cacheado) y lo recortamos/dibujamos normal — así
  // el print sale exacto sin transformaciones de rotación en el PDF.
  const mixedOrientations = hasMixedOrientations(template);
  if (!ctx.rotCache) ctx.rotCache = new Map();

  // Texto en la etiqueta. La tipografía se incrusta UNA vez por documento. Si
  // no se puede cargar (p. ej. se eligió en otra PC y acá no está instalada) el
  // armado FALLA con un mensaje claro: peor sería imprimir las etiquetas sin texto.
  async function labelFontForDoc() {
    if (ctx.labelFont) return ctx.labelFont;
    const lt = template.labelText;
    const nombre = lt.font?.name || lt.font?.id || '(ninguna)';
    let f;
    try {
      f = await loadLabelFont(lt.font);
    } catch (err) {
      throw new Error(`No se pudo cargar la tipografía "${nombre}" del texto de las etiquetas (${err.message}). Elegí otra en el panel "Texto en la etiqueta".`);
    }
    let emb;
    try {
      const { default: fontkit } = await import('@pdf-lib/fontkit');
      doc.registerFontkit(fontkit);
      try {
        emb = await doc.embedFont(f.bytes, { subset: true });
      } catch (_) {
        emb = await doc.embedFont(f.bytes); // completa, por si esta fuente no se deja recortar
      }
    } catch (err) {
      throw new Error(`La tipografía "${nombre}" no se puede usar en el PDF (${err.message}). Elegí otra en el panel "Texto en la etiqueta".`);
    }
    ctx.labelFont = { emb, f, measure: makeMeasure(f.family) };
    return ctx.labelFont;
  }
  async function labelTextForPage(pageIdx) {
    const lt = template.labelText;
    const hoja = sheetOf(lt, pageIdx);
    if (!hoja.text.trim()) return null; // hoja sin texto: no se dibuja nada
    const { emb, f, measure } = await labelFontForDoc();
    // Texto girado: se acomoda en el recuadro "acostado" y se gira alrededor
    // del centro del recuadro (igual que la vista en pantalla).
    const rot = normRot(lt.rot);
    const vb = layoutBox(lt.box, rot);
    const lay = layoutLabel({
      text: hoja.text, sizePt: hoja.sizePt, lineSizes: hoja.lineSizes, boxWmm: vb.w, boxHmm: vb.h, measurePt: measure,
    });
    if (!lay.lines.length) return null;
    const [r, g, b] = hexToRgb01(lt.color);
    return {
      font: emb,
      sizePt: lay.fontSizePt,
      color: rgb(r, g, b),
      rot,
      cx: lt.box.x + lt.box.w / 2,
      cy: lt.box.y + lt.box.h / 2,
      lines: placeLines({
        lines: lay.lines, fontSizePt: lay.fontSizePt, sizes: lay.sizes, box: vb, align: lt.align,
        ascent: f.ascent, descent: f.descent,
      }),
    };
  }
  async function rotatedVariant(image) {
    if (ctx.rotCache.has(image.id)) return ctx.rotCache.get(image.id);
    let variant = image;
    try {
      const r = await rotateImageDataUrl90CW(image.dataUrl);
      // Las caras giran con la imagen: "Rellenar" recorta igual que la
      // pantalla (CellSlot rotate90), no según caras sin girar.
      variant = {
        ...image, id: `${image.id}:r90`, dataUrl: r.dataUrl,
        width: r.width, height: r.height, mime: 'image/png',
        ...rotatedCellFraming(image, r.width, r.height),
      };
    } catch (_) { variant = image; }
    ctx.rotCache.set(image.id, variant);
    return variant;
  }

  const templateWpt = template.pageWidthMm * MM_TO_PT;
  const templateHpt = template.pageHeightMm * MM_TO_PT;
  const pageW = paperWmm * MM_TO_PT;
  const pageH = paperHmm * MM_TO_PT;
  let offsetXpt = (pageW - templateWpt) / 2;
  let offsetYpt = (pageH - templateHpt) / 2;
  // Ajuste de dorso (mm): corrimiento fino aplicado SOLO a la cara DORSO, para
  // compensar el desfase que mete la impresora al dar vuelta la hoja a mano en
  // doble faz. Mueve TODO el contenido del dorso junto (fondo + celdas + marcas),
  // así el corte (óptico por marcas) sigue calzando con el diseño del dorso y
  // frente/dorso quedan alineados. En pantalla: +X = derecha, +Y = abajo.
  if (face === 'back') {
    const bx = Number(options.backOffsetXmm) || 0;
    const by = Number(options.backOffsetYmm) || 0;
    offsetXpt += bx * MM_TO_PT;
    offsetYpt -= by * MM_TO_PT; // en PDF el eje Y crece hacia arriba
  }

  // Fondo POR HOJA: cada hoja embebe el fondo de SU plantilla. En multi-page,
  // `template.pages[p].pdfBase64` puede traer un fondo propio (ej. combo Dobble:
  // hojas de cartas con un fondo, hoja de caja con otro). Se cachea por clave
  // (`bgKey` o el propio base64) para no re-embeber el mismo fondo. Sin fondo
  // per-page, cae al `template.pdfBase64` de siempre (misma hoja en todas).
  async function backgroundForPage(p) {
    if (!embedBackground) return null;
    const perPage = isMulti ? (template.pages?.[p] || null) : null;
    const b64 = (perPage && perPage.pdfBase64) || template.pdfBase64;
    if (!b64) return null;
    const key = (perPage && perPage.pdfBase64)
      ? (perPage.bgKey || perPage.pdfBase64)
      : '__tpl__';
    if (ctx.bgCache.has(key)) return ctx.bgCache.get(key);
    let embedded = null;
    try {
      [embedded] = await doc.embedPdf(base64ToBytes(b64), [0]);
    } catch (err) {
      // Sin fondo la hoja saldría sin el diseño (y con marcas propias encima):
      // no se arma. Ver errorPdfIlegible.
      console.error('No se pudo embeber el fondo de la hoja:', err);
      const nombre = template.name ? ` "${template.name}"` : '';
      const hoja = isMulti && perPage?.pdfBase64 ? ` (hoja ${p + 1})` : '';
      throw errorPdfIlegible(`el PDF de fondo de la plantilla${nombre}${hoja}`, err);
    }
    ctx.bgCache.set(key, embedded);
    return embedded;
  }

  async function embedFull(image) {
    const key = `full:${image.id}`;
    if (embedCache.has(key)) return embedCache.get(key);
    const bytes = dataUrlToBytes(image.dataUrl);
    const mime = detectMime(image.dataUrl, image.mime);
    const embedded = mime.includes('png')
      ? await doc.embedPng(bytes)
      : await doc.embedJpg(bytes);
    embedCache.set(key, embedded);
    return embedded;
  }

  // Celda con PÁGINA PDF (vectorial, ver pdfCell.js): se incrusta UNA vez por
  // documento (la misma tarjeta repetida 25 veces por hoja = un solo objeto).
  // Si la página no se puede incrustar, el error también queda guardado: así no
  // se vuelve a intentar abrir el mismo PDF en cada casillero.
  async function embedPdfCell(image) {
    const pp = image.pdfPage;
    const key = `pdfcell:${pp.key || image.id}:${pp.pageIndex || 0}`;
    if (embedCache.has(key)) {
      const v = embedCache.get(key);
      if (v instanceof Error) throw v;
      return v;
    }
    try {
      const bytes = pp.bytes instanceof Uint8Array ? pp.bytes : base64ToBytes(String(pp.base64 || ''));
      const [embedded] = await doc.embedPdf(bytes, [pp.pageIndex || 0]);
      embedCache.set(key, embedded);
      return embedded;
    } catch (err) {
      embedCache.set(key, err);
      throw err;
    }
  }

  async function embedCoverCrop(image, cellW, cellH) {
    const aspectKey = `${cellW.toFixed(3)}x${cellH.toFixed(3)}`;
    const key = `cover:${image.id}:${aspectKey}`;
    if (embedCache.has(key)) return embedCache.get(key);
    const rect = coverCropRect(image, cellW, cellH);
    if (!rect) return embedFull(image);
    const cropped = await cropImageDataUrl(
      image.dataUrl,
      rect,
      image.width,
      image.height,
    );
    const bytes = dataUrlToBytes(cropped);
    const mime = detectMime(cropped, 'image/png');
    const embedded = mime.includes('png')
      ? await doc.embedPng(bytes)
      : await doc.embedJpg(bytes);
    embedCache.set(key, embedded);
    return embedded;
  }

  // Plancha de TAGS: el arte (frente / dorso) sale del PDF de la plancha y va
  // SIEMPRE debajo de todo, en las dos caras. No es un "fondo con marcas"
  // (`pdfBase64`): las marcas y el QR los dibuja la app, igual que en una grilla.
  // En el frente no hay nada para posar (el logo va solo en el dorso).
  const tagArtB64 = template.tags?.pdfBase64 || null;
  const esDorsoTags = template.doubleSided && face === 'back';
  async function tagArtForFace() {
    if (!tagArtB64) return null;
    const idx = esDorsoTags ? 1 : 0;
    const key = `__tags__:${idx}`;
    if (ctx.bgCache.has(key)) return ctx.bgCache.get(key);
    let embedded = null;
    try {
      if (!ctx.tagArtSrc) ctx.tagArtSrc = await PDFDocument.load(base64ToBytes(tagArtB64));
      [embedded] = await doc.embedPdf(ctx.tagArtSrc, [idx]);
    } catch (err) {
      // Sin arte la plancha saldría con marcas y QR pero en blanco: no se arma.
      console.error('No se pudo embeber el arte de la plancha de tags:', err);
      throw errorPdfIlegible('el PDF de la plancha de tags', err);
    }
    ctx.bgCache.set(key, embedded);
    return embedded;
  }

  // PDF de STICKERS del cliente: cada hoja del trabajo es una página de ese PDF,
  // dibujada a tamaño exacto y corrida adentro del papel. Igual que en los tags,
  // no es un "fondo con marcas": las marcas y el QR los dibuja la app.
  const stickerB64 = stickerPdfKey(template);
  async function stickerArtForPage(p) {
    if (!stickerB64) return null;
    // TODAS las hojas se traen en UNA sola llamada: así lo que comparten entre
    // ellas (imágenes, tipografías; en los PDF de Corel, casi todo) se copia una
    // vez. De a una hoja, cada una arrastraba una copia entera del archivo (un PDF
    // de 50 MB y 8 hojas salía de 370 MB).
    if (!ctx.stickerPages) {
      // Si el PDF no aparece o no se puede abrir, el armado FALLA (antes las
      // hojas salían con marcas y QR pero sin los stickers). Si falta el archivo,
      // el mensaje de stickerPdfBytes ya dice qué pasó y se pasa tal cual.
      ctx.stickerPages = (async () => {
        const bytes = await stickerPdfBytes(template);
        if (!bytes) throw new Error('No se encuentra el PDF de stickers de este trabajo.');
        try {
          const src = await PDFDocument.load(bytes);
          const n = src.getPageCount();
          return await doc.embedPdf(src, Array.from({ length: n }, (_, i) => i));
        } catch (err) {
          console.error('No se pudo embeber el PDF de stickers:', err);
          throw errorPdfIlegible('el PDF de stickers', err);
        }
      })();
    }
    return (await ctx.stickerPages)[p] || null;
  }

  const isMulti = fixedPageCount(template) !== null;
  // Para multi-page: cada hoja tiene sus propias celdas; pageCount fijo.
  // Para legacy: las mismas celdas se repiten; pageCount sale del array.
  let pageCount;
  if (isMulti) {
    pageCount = fixedPageCount(template);
  } else {
    const cellsLen = cellPositions(template, face).length;
    const total = assignments?.length ?? 0;
    pageCount = Math.max(1, Math.ceil(total / Math.max(1, cellsLen)));
  }

  // Fuente para el texto del QR (si se pide). Se embebe una sola vez por doc.
  let qrFont = null;
  if (qr && qr.text && qr.showText) {
    qrFont = await doc.embedFont(StandardFonts.Helvetica);
  }

  for (let p = 0; p < pageCount; p++) {
    const cells = isMulti
      ? cellsForPage(template, p, face)
      : cellPositions(template, face);
    const offset = isMulti
      ? pageStartOffset(template, p, face)
      : p * cells.length;

    const page = doc.addPage([pageW, pageH]);

    // Sangrado de color (stickers por contorno): cuánto puede salirse la franja
    // de cada celda sin pisar a la vecina. Solo se calcula si la hoja lo usa.
    const haloMaxMm = maxHaloMm(template);
    const bleedAllow = colorBleedActive(template) ? bleedAllowances(cells, haloMaxMm) : null;
    // Corte lineal + "Extender color en el borde": qué lados de cada celda dan
    // al borde de afuera del bloque (solo ahí se pinta la franja).
    const linExt = linearBleedMm(template);
    const linSides = linExt > 0 ? perimeterSides(cells) : null;

    // Texto en la etiqueta: el de ESTA hoja, ya partido en renglones y con su
    // tamaño (mismas cuentas que la vista en pantalla). Solo en el frente.
    const labelDraw = hasLabelText(template) && !(template.doubleSided && face === 'back')
      ? await labelTextForPage(p)
      : null;

    const bgPage = await backgroundForPage(p);
    if (bgPage) {
      page.drawPage(bgPage, {
        x: offsetXpt,
        y: offsetYpt,
        width: templateWpt,
        height: templateHpt,
      });
    }

    const tagArt = await tagArtForFace();
    if (tagArt) {
      // Borde de abajo del arte con la MISMA cuenta que usan las celdas (así el
      // "Ajuste de dorso" mueve el arte y los logos juntos, nunca uno contra otro).
      const artY = pageH - offsetYpt - templateHpt;
      // Dorso dibujado en el mismo lugar que el frente: se pinta por tag, cada
      // uno corrido al lugar que ocupa al dar vuelta la hoja (sin espejar su
      // contenido). Un dibujo por columna (todos los de una columna comparten
      // corrimiento), recortado a las cajas de esos tags.
      const giros = (esDorsoTags && template.tags.backLayout === 'same')
        ? tagBackPlacements(template.tags.cortesBase, template.pageWidthMm)
        : [];
      if (giros.length > 0) {
        for (const g of giros) {
          const ops = [pushGraphicsState()];
          for (const r of g.rects) {
            ops.push(rectangle(
              r.x * MM_TO_PT + offsetXpt,
              pageH - offsetYpt - (r.y + r.h) * MM_TO_PT,
              r.w * MM_TO_PT,
              r.h * MM_TO_PT,
            ));
          }
          ops.push(clip(), endPath());
          page.pushOperators(...ops);
          page.drawPage(tagArt, {
            x: offsetXpt + g.dxMm * MM_TO_PT,
            y: artY,
            width: templateWpt,
            height: templateHpt,
          });
          page.pushOperators(popGraphicsState());
        }
      } else {
        page.drawPage(tagArt, {
          x: offsetXpt,
          y: artY,
          width: templateWpt,
          height: templateHpt,
        });
      }
    }

    const stickerArt = await stickerArtForPage(p);
    if (stickerArt) {
      const st = template.stickers;
      page.drawPage(stickerArt, {
        x: offsetXpt + st.offsetXmm * MM_TO_PT,
        y: pageH - offsetYpt - (st.offsetYmm + st.artHmm) * MM_TO_PT,
        width: st.artWmm * MM_TO_PT,
        height: st.artHmm * MM_TO_PT,
      });
    }
    // Stickers: una hoja que no se corta sale limpia, sin marcas ni QR.
    const hojaSinCorte = !!stickerB64 && cutsForPage(template, p).length === 0;

    // ¿Dibujar marcas de registro propias? Solo para plantillas SIN fondo propio
    // (grilla rápida / auto-pack con cortes generados) que van a cortarse en
    // plotter. Con fondo de PDF las marcas ya vienen embebidas. La negación del
    // dorso doble-faz evita dibujarlas dos veces. Se DIBUJAN AL FINAL (después de
    // las imágenes) para que ninguna celda de esquina las tape — ver abajo.
    const shouldDrawMarks = !bgPage
      && !hojaSinCorte
      && drawMarks
      && typeof template.markMarginMm === 'number'
      && template.markMarginMm > 0
      && Array.isArray(template.cortes)
      && template.cortes.length > 0
      && !(template.doubleSided && face === 'back');

    // El marco (borde blanco + línea de filete) se resuelve POR-IMAGEN adentro
    // del loop: image.frame pisa el valor de plantilla campo por campo; si no hay
    // override, hereda el de la plantilla (comportamiento de siempre).
    for (let i = 0; i < cells.length; i++) {
      // Tags: en el frente no se posa nada (las celdas son solo el lugar que cae
      // detrás del logo), aunque hubiera quedado algo asignado por error.
      if (tagArtB64 && !esDorsoTags) break;
      const cell = cells[i];
      const imgId = assignments?.[offset + i];
      if (!imgId) continue;
      const image = imageMap.get(imgId);
      if (!image) continue;

      // Borde blanco ("passe-partout"): encoge la foto a un rect interior y pinta
      // el resto de blanco. 0 (o ausente) = sin borde.
      const borderMm = Math.max(0, Number(image.frame?.whiteBorderMm ?? template.cellWhiteBorderMm) || 0);
      // Línea de filete: marco de color fino sobre el borde EXTERIOR de la celda.
      const lineMm = Math.max(0, Number(image.frame?.lineMm ?? template.cellBorderLineMm) || 0);
      const lineRgb = hexToRgb(image.frame?.color ?? template.cellBorderColor);
      // Forma de la PIEZA (la que define el corte). El borde blanco y la linea
      // de marco la SIGUEN, para que en plantillas circulares no salga un
      // recuadro cuadrado sobre una pieza redonda.
      const pieceShape = cell.shape ?? template.cutShape ?? 'rect';
      const cutMarginPt = Math.max(0, Number(template.cutMarginMm) || 0) * MM_TO_PT;
      const cornerRadiusPt = Math.max(0, Number(template.cornerRadiusMm) || 0) * MM_TO_PT;

      const cellWpt = cell.w * MM_TO_PT;
      const cellHpt = cell.h * MM_TO_PT;
      // Clamp del borde para que el interior nunca quede en cero o negativo.
      const bMm = borderMm > 0
        ? Math.min(borderMm, Math.max(0, Math.min(cell.w, cell.h) / 2 - 0.2))
        : 0;
      const innerWmm = cell.w - 2 * bMm;
      const innerHmm = cell.h - 2 * bMm;
      const innerWpt = innerWmm * MM_TO_PT;
      const innerHpt = innerHmm * MM_TO_PT;
      const bPt = bMm * MM_TO_PT;
      const cellXpt = cell.x * MM_TO_PT + offsetXpt;
      const cellBottomYpt = pageH - offsetYpt - cell.y * MM_TO_PT - cellHpt;
      // Esquina inferior-izquierda del rect INTERIOR (coords pdf, Y hacia arriba).
      const baseX = cellXpt + bPt;
      const baseYBottom = cellBottomYpt + bPt;
      const cellFitMode = image.fitOverride ?? layoutFitMode;
      // OJO: un llamador puede pasar face 'back' en una hoja de UNA cara, así
      // que el dorso de verdad es doble faz + 'back'.
      const esDorso = template.doubleSided && face === 'back';
      // ¿Página PDF en vectores? (cola de tarjetas, o PDF importado a mano que
      // sigue tal cual: ver usarPaginaPdf). Un PDF importado con sangrado de
      // color en la celda sale de los píxeles (el sangrado los necesita).
      const conSangradoColor = !!(bleedAllow && !esDorso && !rotate180 && esPaginaImportada(image)
        && colorBleedFor(template, imgId, {
          fitMode: cellFitMode, borderMm: bMm, rotated: cellNeedsRotation(cell, image, mixedOrientations), cell, image,
        }));
      let enVectores = usarPaginaPdf(image, { fitMode: cellFitMode, conSangradoColor });
      // La página se incrusta ACÁ (antes de decidir píxeles o vectores): si el
      // PDF no se deja abrir y la imagen tiene su vista previa (PDF importado a
      // mano), la celda sale de los píxeles, como cualquier foto. Sin vista
      // previa (cola de tarjetas) no hay nada que dibujar: el armado falla con
      // un mensaje claro en vez de dejar el casillero vacío.
      let pdfCellEmb = null;
      if (enVectores) {
        try {
          pdfCellEmb = await embedPdfCell(image);
        } catch (err) {
          if (!image.dataUrl) {
            const nombre = image.name ? ` "${image.name}"` : '';
            throw errorPdfIlegible(`el PDF de la tarjeta${nombre}`, err);
          }
          console.warn('Página PDF: no se pudo incrustar en vectores, sale de la vista previa:', image.name || imgId, err);
          enVectores = false;
        }
      }
      // Casillero de orientación opuesta a la imagen (medidas mezcladas): usamos
      // la imagen ya rotada 90° para que llene bien; el recorte/dibujo sigue igual.
      const drawImageObj = !enVectores && cellNeedsRotation(cell, image, mixedOrientations)
        ? await rotatedVariant(image)
        : image;

      // Fondo blanco del marco: cubre la celda entera (incluido un eventual
      // fondo de PDF) para que el borde quede blanco de verdad.
      if (bMm > 0) {
        page.drawRectangle({
          x: cellXpt,
          y: cellBottomYpt,
          width: cellWpt,
          height: cellHpt,
          color: rgb(1, 1, 1),
        });
      }

      // Sangrado de color: el sticker con su franja (PNG con transparencia) va
      // EN LUGAR del original. El blanco de alrededor era papel, así que no se
      // pierde nada; con fondo de PDF sí se dibuja también el original, para que
      // siga tapando el fondo como siempre. Si algo falla, sale como siempre.
      let bleedDraw = null;
      if (bleedAllow && !esDorso && !rotate180 && !enVectores) {
        const bp = colorBleedFor(template, imgId, {
          fitMode: cellFitMode, borderMm: bMm, rotated: drawImageObj !== image, cell, image,
        });
        if (bp) {
          try {
            const bl = await getColorBleedImage(image, bp, cell.w, cell.h);
            const key = `bleed:${bl.url}`;
            let emb = embedCache.get(key);
            if (!emb) { emb = await doc.embedPng(await bl.getBytes()); embedCache.set(key, emb); }
            bleedDraw = { emb, bl, bp };
          } catch (err) {
            console.warn('Sangrado de color: no se pudo armar para', image.name || imgId, err);
          }
        }
      }

      // Página PDF en vectores girada 90° dentro de la celda (ver abajo).
      const vecQuarter = enVectores && (esPaginaImportada(image)
        ? cellNeedsRotation(cell, image, mixedOrientations)
        : pdfCellNeedsRotation(innerWmm, innerHmm, pdfCellEmb.width, pdfCellEmb.height));

      if (enVectores) {
        // Página PDF en vectores: entera (o llenando, en "Rellenar") dentro del
        // recuadro interior. Cola de tarjetas: girada 90° si la celda es de la
        // otra orientación. Importada a mano: gira con la MISMA regla que las
        // fotos (solo en medidas mezcladas), así sale igual que en pantalla.
        const emb = pdfCellEmb;
        const pl = placePdfPage({
          box: { x: baseX, y: baseYBottom, w: innerWpt, h: innerHpt },
          pageW: emb.width,
          pageH: emb.height,
          fit: cellFitMode === 'cover' ? 'cover' : 'contain',
          quarter: vecQuarter,
          half: rotate180,
        });
        if (pl.clip) {
          page.pushOperators(pushGraphicsState(), rectangle(pl.clip.x, pl.clip.y, pl.clip.w, pl.clip.h), clip(), endPath());
        }
        page.drawPage(emb, {
          x: pl.x, y: pl.y, width: pl.width, height: pl.height, rotate: pl.rotate ? degrees(pl.rotate) : undefined,
        });
        if (pl.clip) page.pushOperators(popGraphicsState());
      } else if (bleedDraw && !bgPage) {
        // nada: lo dibuja el bloque de abajo
      } else if (cellFitMode === 'cover') {
        const embedded = await embedCoverCrop(drawImageObj, innerWmm, innerHmm);
        // Al rotar 180° el ancla (x,y) de pdf-lib queda en la esquina opuesta,
        // por eso desplazamos al vertice superior-derecho del rectangulo.
        page.drawImage(embedded, {
          x: rotate180 ? baseX + innerWpt : baseX,
          y: rotate180 ? baseYBottom + innerHpt : baseYBottom,
          width: innerWpt,
          height: innerHpt,
          rotate: rotate180 ? degrees(180) : undefined,
        });
      } else {
        const embedded = await embedFull(drawImageObj);
        const { drawW, drawH, dx, dy } = fitContain(
          innerWpt,
          innerHpt,
          embedded.width,
          embedded.height,
        );
        const drawX = baseX + dx;
        const drawY = baseYBottom + dy;
        page.drawImage(embedded, {
          x: rotate180 ? drawX + drawW : drawX,
          y: rotate180 ? drawY + drawH : drawY,
          width: drawW,
          height: drawH,
          rotate: rotate180 ? degrees(180) : undefined,
        });
      }

      if (bleedDraw) {
        const { emb, bl, bp } = bleedDraw;
        const pl = bleedPlacement(cell, bl.imgW, bl.imgH, bl.padFrac);
        const a = bleedAllow[i];
        const lim = (v) => Math.min(v, bp.maxMm);
        // Recorte: la celda agrandada solo lo que la vecina deja.
        const cx0 = cell.x - lim(a.l), cy0 = cell.y - lim(a.t);
        const cx1 = cell.x + cell.w + lim(a.r), cy1 = cell.y + cell.h + lim(a.b);
        page.pushOperators(
          pushGraphicsState(),
          rectangle(
            cx0 * MM_TO_PT + offsetXpt,
            pageH - offsetYpt - cy1 * MM_TO_PT,
            (cx1 - cx0) * MM_TO_PT,
            (cy1 - cy0) * MM_TO_PT,
          ),
          clip(),
          endPath(),
        );
        page.drawImage(emb, {
          x: pl.x * MM_TO_PT + offsetXpt,
          y: pageH - offsetYpt - (pl.y + pl.h) * MM_TO_PT,
          width: pl.w * MM_TO_PT,
          height: pl.h * MM_TO_PT,
        });
        page.pushOperators(popGraphicsState());
      }

      // Corte lineal: franja de color hacia AFUERA del bloque (solo en los lados
      // del perímetro), así un corrimiento de la impresión no deja filo blanco
      // donde cae la cuchilla. El corte y la pieza no cambian. Con borde blanco
      // no hace falta (el borde ya es blanco); con línea de marco, la franja es
      // del color de la línea. Si algo falla, la hoja sale como siempre.
      // Página PDF en vectores: igual que en pantalla (LayoutCanvas), la franja
      // sale de la vista previa de la página; girada 90° no lleva (la pantalla
      // tampoco la muestra), y sin vista previa (cola de tarjetas) solo la del
      // color de la línea de marco.
      const franjaEnVectores = enVectores && !vecQuarter && (lineMm > 0 || !!image.dataUrl);
      if (linSides && bMm === 0 && !bleedDraw && (!enVectores || franjaEnVectores)) {
        try {
          const drawn = cellFitMode === 'cover'
            ? { x: cell.x, y: cell.y, w: cell.w, h: cell.h }
            : enVectores
              ? containRect(cell, pdfCellEmb.width, pdfCellEmb.height)
              : containRect(cell, drawImageObj.width, drawImageObj.height);
          const on = sidesToExtend(cell, drawn, linSides[i]);
          const franjas = bleedStripRects(cell, drawn, on, linExt, 0.1);
          if (franjas.length) {
            const aPt = (r) => ({
              x: r.x * MM_TO_PT + offsetXpt,
              y: pageH - offsetYpt - (r.y + r.h) * MM_TO_PT,
              width: r.w * MM_TO_PT,
              height: r.h * MM_TO_PT,
            });
            if (lineMm > 0) {
              for (const f of franjas) page.drawRectangle({ ...aPt(f.rect), color: lineRgb });
            } else {
              const recorte = cellFitMode === 'cover' ? coverCropRect(drawImageObj, innerWmm, innerHmm) : null;
              const orillas = await getEdgeStrips(drawImageObj, recorte, { rotate180 });
              for (const f of franjas) {
                if (f.kind.length === 1) {
                  const o = orillas[f.kind];
                  const key = `linbleed:${o.dataUrl}`;
                  let emb = embedCache.get(key);
                  if (!emb) { emb = await doc.embedPng(dataUrlToBytes(o.dataUrl)); embedCache.set(key, emb); }
                  page.drawImage(emb, aPt(f.rect));
                } else {
                  const [r, g, b, a] = orillas.corners[f.kind];
                  if (a >= 8) page.drawRectangle({ ...aPt(f.rect), color: rgb(r / 255, g / 255, b / 255) });
                }
              }
            }
          }
        } catch (err) {
          console.warn('Extender color en el borde: no se pudo armar para', image.name || imgId, err);
        }
      }

      // Línea de marco sobre el borde exterior de la celda. Se dibuja DESPUÉS de
      // la foto (queda encima) y se mete media línea hacia adentro para que el
      // trazo entre completo dentro de la tarjeta. Es simétrica, no necesita
      // rotación para el dorso.
      if (lineMm > 0) {
        const lwPt = lineMm * MM_TO_PT;
        const half = lwPt / 2;
        // En rectangulo se mantiene EXACTO lo de siempre (caja de la celda,
        // media linea hacia adentro). En circulo/redondeado se mete ademas el
        // margen de corte, para que la linea quede DENTRO de la pieza y no la
        // corte la cuchilla.
        const inset = pieceShape === 'circle' || pieceShape === 'rounded'
          ? half + cutMarginPt
          : half;
        drawPieceShape(page, pieceShape, {
          x: cellXpt,
          y: cellBottomYpt,
          w: cellWpt,
          h: cellHpt,
          insetPt: inset,
          radiusPt: cornerRadiusPt,
          borderColor: lineRgb,
          borderWidth: lwPt,
        });
      }

      // Texto de la etiqueta: letra de verdad (no imagen), encima del diseño.
      if (labelDraw) {
        const cxPt = cellXpt + cellWpt / 2;
        const cyPt = cellBottomYpt + cellHpt / 2;
        for (const ln of labelDraw.lines) {
          // Cada renglón trae su tamaño (pueden ser distintos: título + detalle).
          const wPt = labelDraw.font.widthOfTextAtSize(ln.text, ln.sizePt);
          const corrMm = (ln.anchor === 'middle' ? wPt / 2 : ln.anchor === 'end' ? wPt : 0) / MM_TO_PT;
          // Arranque del renglón (mm del casillero) ya girado alrededor del
          // centro del recuadro. En el PDF la Y va hacia arriba, así que el
          // giro horario de la pantalla es un ángulo negativo.
          const pt0 = rotatePoint(ln.x - corrMm, ln.y, labelDraw.cx, labelDraw.cy, labelDraw.rot);
          let tx = (cell.x + pt0.x) * MM_TO_PT + offsetXpt;
          let ty = pageH - offsetYpt - (cell.y + pt0.y) * MM_TO_PT;
          // Contenido girado 180° (dorso con volteo arriba-abajo): el punto de
          // arranque se gira alrededor del centro del casillero, igual que la imagen.
          if (rotate180) { tx = 2 * cxPt - tx; ty = 2 * cyPt - ty; }
          page.drawText(ln.text, {
            x: tx,
            y: ty,
            size: ln.sizePt,
            font: labelDraw.font,
            color: labelDraw.color,
            rotate: degrees((rotate180 ? 180 : 0) - labelDraw.rot),
          });
        }
      }
    }

    // Texto debajo de cada foto (Polaroid de un pedido web), en trazos. Si alguno
    // no se puede dibujar, esto LANZA: el PDF no sale sin el texto.
    if (!(template.doubleSided && face === 'back')) {
      const trazos = await trazosDeHoja({
        template, cells, cortes: cutsForPage(template, p), assignments, offset, imageMap,
      });
      for (const t of trazos) {
        page.drawSvgPath(t.d, { x: offsetXpt, y: pageH - offsetYpt, scale: MM_TO_PT, color: hexToRgb(COLOR_TEXTO_FOTO) });
      }
    }

    // QR de corte (SOLO frente): una vez por hoja, en la franja inferior de la
    // hoja física. La cámara del cabezal lo lee y pide <text>.plt. Si la plantilla
    // tiene cortes DISTINTOS por hoja (cortesPorPagina), cada hoja lleva su
    // PROPIO QR (base, base-h2, base-h3…) → escaneás cada hoja y corta la suya.
    // Si el corte es el mismo en todas (grillas, por-tamaño), va el mismo QR.
    // Ausente (callers actuales) → no dibuja nada.
    const qrTextForThisPage = qr && qr.text && !hojaSinCorte
      ? (cutIdForPage(template, p) || qr.text)
      : null;
    if (qrTextForThisPage && !(template.doubleSided && face === 'back')) {
      drawQr(page, {
        text: qrTextForThisPage,
        pageWmm: paperWmm,
        pageHmm: paperHmm,
        sizeMm: qr.sizeMm,
        bottomMm: qr.bottomMm,
        centered: qr.centered,
        showText: qr.showText,
        font: qrFont,
      });
    }

    // Marcas de registro AL FINAL, sobre todo lo demás (imágenes incluidas), para
    // que una celda de esquina no las tape. Van contra la HOJA física y con su
    // disco blanco de resguardo detrás (ver drawRegistrationMarks). No colisionan
    // con el QR (esquinas vs. centro-inferior).
    if (shouldDrawMarks) {
      drawRegistrationMarks(page, {
        pageWpt: pageW,
        pageHpt: pageH,
        markMarginMm: template.markMarginMm,
        markType: template.markType === 'L' ? 'L' : 'circle',
      });
    }

    // Cruz de registro (doble faz): va en AMBAS caras, en la misma posición
    // física, para medir el desfase del volteo manual. NO usa la exclusión del
    // dorso (a diferencia de shouldDrawMarks): justamente tiene que salir en las
    // dos caras.
    if (options.registrationCross) {
      drawRegistrationCross(page, { pageWpt: pageW, pageHpt: pageH });
    }
  }
}

// Cuenta las páginas de un PDF ya generado (bytes). Sirve para verificar, antes
// de dar un pedido por procesado, que el PDF salió con la cantidad de páginas
// esperada (no vacío ni truncado). Devuelve 0 si los bytes no son un PDF válido.
export async function countPdfPages(bytes) {
  const doc = await PDFDocument.load(bytes);
  return doc.getPageCount();
}

export async function buildPdf(template, assignments, imageMap, options = {}) {
  const layoutFitMode = options.layoutFitMode ?? 'contain';
  // embedBackground: si true, pone la pag 1 del PDF (marcas) detras de las
  // imagenes. Default true (frente). Para imprimir el dorso pasamos false:
  // las imagenes salen sin marcas pero en las mismas coordenadas, asi al
  // dar vuelta la hoja caen sobre las celdas correctas.
  const embedBackground = options.embedBackground !== false;
  // Si el papel fisico es mayor (o menor) que la plantilla, la hoja queda
  // al tamano del papel y el contenido (incluido el fondo de marcas) se
  // centra. Asi, en doble faz, frente y dorso comparten el mismo centro
  // fisico y al voltear quedan alineados aunque el papel sea distinto.
  const paperWmm = options.paperWidthMm ?? template.pageWidthMm;
  const paperHmm = options.paperHeightMm ?? template.pageHeightMm;
  // Sin cara explícita: sin fondo = dorso SOLO en doble faz. Una hoja de una
  // cara exportada sin fondo (grilla, "Exportar PDF") es su frente: como dorso
  // tomaba las celdas del dorso (celdasDorso) y el "Ajuste de dorso".
  const face = options.face ?? ((embedBackground || !template.doubleSided) ? 'front' : 'back');

  const doc = await PDFDocument.create();
  doc.setTitle(template.name || 'PrintLayout');
  doc.setProducer('PrintLayout');
  doc.setCreator('PrintLayout');

  const ctx = { imageMap, embedCache: new Map(), bgCache: new Map() };
  await appendFaceToDoc(doc, ctx, template, assignments, {
    layoutFitMode,
    embedBackground,
    face,
    paperWmm,
    paperHmm,
    drawMarks: options.drawMarks,
    qr: options.qr,
    registrationCross: options.registrationCross,
    // Ajuste de dorso (mm) para compensar el desfase del volteo manual (doble faz).
    backOffsetXmm: options.backOffsetXmm,
    backOffsetYmm: options.backOffsetYmm,
    // Rotacion del dorso: independiente del espejo de posicion. La controla el
    // flag backRotate180 de la plantilla (toggle "Rotar dorso" en la UI).
    rotateContent180: face === 'back' && template.doubleSided && backRotate180(template),
  });

  return doc.save();
}

// Para plantillas doble faz: genera un unico PDF con frente (pag 1, con marcas)
// + dorso (pag 2, sin marcas). Las imagenes que aparezcan en ambas caras se
// embeben una sola vez gracias al embedCache compartido.
export async function buildDoubleSidedPdf(
  template,
  assignmentsFront,
  assignmentsBack,
  imageMap,
  options = {},
) {
  const layoutFitMode = options.layoutFitMode ?? 'contain';
  const paperWmm = options.paperWidthMm ?? template.pageWidthMm;
  const paperHmm = options.paperHeightMm ?? template.pageHeightMm;

  const doc = await PDFDocument.create();
  doc.setTitle(template.name || 'PrintLayout');
  doc.setProducer('PrintLayout');
  doc.setCreator('PrintLayout');

  const ctx = { imageMap, embedCache: new Map(), bgCache: new Map() };
  await appendFaceToDoc(doc, ctx, template, assignmentsFront, {
    layoutFitMode,
    embedBackground: true,
    face: 'front',
    paperWmm,
    paperHmm,
    drawMarks: options.drawMarks,
    qr: options.qr, // el QR va SOLO en el frente
    registrationCross: options.registrationCross,
  });
  await appendFaceToDoc(doc, ctx, template, assignmentsBack, {
    layoutFitMode,
    embedBackground: false,
    face: 'back',
    paperWmm,
    paperHmm,
    registrationCross: options.registrationCross,
    // Rotacion del dorso: independiente del espejo de posicion (flag
    // backRotate180, toggle "Rotar dorso" en la UI).
    rotateContent180: backRotate180(template),
  });

  return doc.save();
}

function safePdfName(template, options = {}) {
  const safe =
    (template.name || 'PrintLayout').replace(/[\\/:*?"<>|]+/g, '_').trim() ||
    'PrintLayout';
  const suffix = options.faceLabel ? ` - ${options.faceLabel}` : '';
  return `${safe}${suffix}.pdf`;
}

export async function exportLayoutToPdf(template, assignments, imageMap, options) {
  const bytes = await buildPdf(template, assignments, imageMap, options);
  const result = await window.printlayout.pdf.save(safePdfName(template, options), bytes);
  return result;
}

export async function exportDoubleSidedLayoutToPdf(
  template,
  assignmentsFront,
  assignmentsBack,
  imageMap,
  options,
) {
  const bytes = await buildDoubleSidedPdf(
    template,
    assignmentsFront,
    assignmentsBack,
    imageMap,
    options,
  );
  const result = await window.printlayout.pdf.save(
    safePdfName(template, options),
    bytes,
  );
  return result;
}

export async function printLayoutPdf(template, assignments, imageMap, options) {
  const bytes = await buildPdf(template, assignments, imageMap, options);
  // Rasterizamos con pdfjs para mandarle PNG por hoja al PrintHelper nativo.
  // Por default mandamos showDialog:false para impresion silent (el caller
  // ya eligio impresora+copias en nuestro PrintModal). El helper aplica el
  // DEVMODE guardado por PrintLayout para esta impresora sin tocar el del
  // sistema.
  const dpi = options?.printDpi ?? 240;
  // Si el caller pidio solo un subconjunto de paginas (indices 0-based, ej.
  // "Actual"), se rasterizan SOLO esas (antes se rasterizaban todas y se
  // tiraba el resto). Indices fuera de rango se ignoran.
  const subset = Array.isArray(options?.pages) && options.pages.length > 0;
  const images = await renderPdfBytesToImages(bytes, dpi, { pageIndices: subset ? options.pages : null });
  if (subset && images.length === 0) {
    return { ok: false, error: 'No hay páginas válidas para imprimir.' };
  }
  // Calibración de tamaño de impresión: escalamos los mm que le pasamos al
  // helper (que dibuja a esos mm y centra). Así el tamaño físico calza con el
  // corte del plotter (que va a mm exactos) aunque la impresora saque un poco
  // más chico. 1 = sin ajuste. Escala uniforme → preserva el aspecto y el centro.
  const printScale = Number(options?.printScale) > 0 ? Number(options.printScale) : 1;
  const paperWidthMm = options?.paperWidthMm ?? template.pageWidthMm;
  const paperHeightMm = options?.paperHeightMm ?? template.pageHeightMm;
  const result = await window.printlayout.pdf.print({
    defaultName: safePdfName(template, options),
    // Nombre del trabajo en la cola de la impresora (ej. "PC 1 - Grilla rápida").
    docName: options?.docName,
    images,
    // Tamaño del DIBUJO (con el ajuste %) y, aparte, la hoja REAL: con esa el
    // helper elige el papel del driver (A4, SRA3...) si la impresora no tiene
    // preferencias guardadas, en vez de pedir uno a medida agrandado (m3.8).
    pageWidthMm: paperWidthMm * printScale,
    pageHeightMm: paperHeightMm * printScale,
    paperWidthMm,
    paperHeightMm,
    deviceName: options?.deviceName,
    copies: options?.copies,
    // false = hoja por hoja (las N copias de cada hoja juntas). Sin dato = juegos.
    collate: options?.collate,
    showDialog: options?.showDialog,
  });
  return result;
}

// Por completitud, no se usa todavia: podriamos exponer "el ojo" del cover.
export { coverObjectPosition };
