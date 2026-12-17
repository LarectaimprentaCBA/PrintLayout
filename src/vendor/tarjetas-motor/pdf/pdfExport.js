// Generador de PDF de una tarjeta personal a partir del schema de plantilla.
// Browser-safe: no usa node:fs ni node:path. Los bytes de fuentes y logo se
// reciben pre-cargados (Uint8Array) — el caller resuelve como leerlos.
//
// Diseno:
// - PDF de una pagina: width+2*bleed x height+2*bleed (en mm, convertidos a pt).
// - Origen de coordenadas: pdf-lib usa esquina inferior-izquierda. Convertimos
//   coordenadas de plantilla (esquina superior-izquierda, en mm) a coords pdf-lib.
// - Las coords de plantilla son "dentro del area util" (sin bleed). Sumamos
//   bleed.x y bleed.y al dibujar para que queden centradas dentro del PDF total.

import {
  PDFDocument, StandardFonts, rgb, degrees, setCharacterSpacing,
  pushGraphicsState, popGraphicsState, moveTo, lineTo, appendBezierCurve, closePath, clip, endPath,
} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { mmToPt, hexToRgb01 } from './mmToPt.js';
import { applyTextTransform } from './textOps.js';
import { fitTextToWidth } from './fitText.js';
import { getIcon, measureIconColumn, iconBoxMetrics } from '../render/icons.js';
import { qrFromField } from '../qr/qr.js';
import { gradientEndpoints, radialGeometry, resolveStop, lerpHex } from '../color/gradient.js';
import { ErrorMotor, CODIGOS } from './errores.js';
import {
  leerCmap, revisarCaracteres, describirCaracter, quitarIgnorables, quitarFaltantes,
  caracteresFaltantes, textosAImprimir, esIgnorable,
} from './glifos.js';

// Ancho de texto incluyendo character spacing. pdf-lib aplica el spacing entre
// caracteres pero no despues del ultimo, asi que es (n - 1) * letterSpacing.
function textWidthWithSpacing(font, text, sizePt, letterSpacingPt) {
  const base = font.widthOfTextAtSize(text, sizePt);
  if (!letterSpacingPt || text.length <= 1) return base;
  return base + (text.length - 1) * letterSpacingPt;
}

// Transliteracion de respaldo para caracteres que una fuente NO puede codificar.
// Las StandardFonts de pdf-lib usan WinAnsi (Windows-1252): los acentos y la ñ
// entran, pero emojis, simbolos y comillas/guiones tipograficos NO -> drawText
// tira excepcion y aborta TODO el PDF. Ante un glifo asi, transliteramos a su
// equivalente ASCII si existe; si no, lo omitimos. Mejor perder un caracter que
// la tarjeta entera.
const ASCII_FALLBACK = {
  '“': '"', '”': '"', '„': '"', '‘': "'", '’': "'", '‚': "'",
  '–': '-', '—': '-', '−': '-', '…': '...', '•': '-', '·': '-',
  ' ': ' ', ' ': ' ', ' ': ' ',
};

function canEncode(font, ch) {
  try { font.widthOfTextAtSize(ch, 12); return true; }
  catch { return false; }
}

// Devuelve el texto con solo caracteres que `font` puede codificar. Los demas
// se transliteran a ASCII (si hay equivalente codificable) o se omiten.
function sanitizeForFont(font, text) {
  if (!text) return text;
  let out = '';
  let changed = false;
  for (const ch of text) {
    if (canEncode(font, ch)) { out += ch; continue; }
    changed = true;
    const fb = ASCII_FALLBACK[ch];
    if (fb && [...fb].every((c) => canEncode(font, c))) out += fb;
    // sin equivalente codificable: se omite el caracter
  }
  return changed ? out : text;
}

// drawText que nunca aborta el PDF: si un glifo rompe el encode pese al saneo
// previo, reintenta con el texto saneado y, en ultimo caso, omite el texto.
function safeDrawText(page, text, opts) {
  try {
    page.drawText(text, opts);
  } catch {
    try {
      const safe = sanitizeForFont(opts.font, text);
      if (safe) page.drawText(safe, opts);
    } catch { /* texto irrecuperable: se omite sin romper el PDF */ }
  }
}

const STANDARD_FONT_MAP = {
  Helvetica: StandardFonts.Helvetica,
  HelveticaBold: StandardFonts.HelveticaBold,
  TimesRoman: StandardFonts.TimesRoman,
  TimesRomanBold: StandardFonts.TimesRomanBold,
  Courier: StandardFonts.Courier,
};

function rgbFromHex(hex) {
  const { r, g, b } = hexToRgb01(hex);
  return rgb(r, g, b);
}

// Path SVG (en pt, origen arriba-izq, y hacia abajo) de un rect con esquinas
// redondeadas. Para drawSvgPath, que ancla el path en (x,y) y dibuja y-down.
function roundedRectSvgPath(wPt, hPt, rPt) {
  const r = Math.max(0, Math.min(rPt, Math.min(wPt, hPt) / 2));
  return `M ${r},0 H ${wPt - r} A ${r},${r} 0 0 1 ${wPt},${r} V ${hPt - r} A ${r},${r} 0 0 1 ${wPt - r},${hPt} H ${r} A ${r},${r} 0 0 1 0,${hPt - r} V ${r} A ${r},${r} 0 0 1 ${r},0 Z`;
}

// Operadores PDF (coords pagina, y-arriba) de un rect redondeado, para usar como
// clip de una imagen. r aprox con bezier (kappa ~0.5523).
function roundedRectClipOps(x, y, w, h, rIn) {
  const r = Math.max(0, Math.min(rIn, Math.min(w, h) / 2));
  const k = r * 0.5523;
  return [
    moveTo(x + r, y),
    lineTo(x + w - r, y),
    appendBezierCurve(x + w - r + k, y, x + w, y + r - k, x + w, y + r),
    lineTo(x + w, y + h - r),
    appendBezierCurve(x + w, y + h - r + k, x + w - r + k, y + h, x + w - r, y + h),
    lineTo(x + r, y + h),
    appendBezierCurve(x + r - k, y + h, x, y + h - r + k, x, y + h - r),
    lineTo(x, y + r),
    appendBezierCurve(x, y + r - k, x + r - k, y, x + r, y),
    closePath(),
  ];
}

function resolveColor(colorRef, palette) {
  return palette[colorRef] || '#000000';
}

// Decodifica un data URL "data:image/...;base64,..." a Uint8Array.
// Cross-platform: usa Buffer en Node y atob en browser. Devuelve null si no es base64.
function dataUrlToBytes(dataUrl) {
  const m = /^data:[^;]+;base64,(.+)$/.exec(dataUrl);
  if (!m) return null;
  const b64 = m[1];
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// Resuelve color de field con tres capas:
// 1) colorOverrides[field.id] (cliente, fuera del template)
// 2) field.color hex literal (color libre fijado por el diseñador)
// 3) palette[field.colorRef] (referencia a paleta)
function resolveFieldColor(field, palette, colorOverrides) {
  const ov = colorOverrides && colorOverrides[field.id];
  if (ov && typeof ov === 'string') return ov;
  if (typeof field.color === 'string' && /^#/.test(field.color)) return field.color;
  return resolveColor(field.colorRef, palette);
}

// Resuelve color de decoracion: hex literal o paleta.
function resolveDecoColor(d, palette) {
  if (typeof d.color === 'string' && /^#/.test(d.color)) return d.color;
  return resolveColor(d.colorRef, palette);
}

// Color del icono, independiente del texto. iconColor (hex) gana sobre
// iconColorRef (paleta); si no hay ninguno, hereda el color del texto.
function resolveIconColorHex(field, palette, textColorHex) {
  if (typeof field.iconColor === 'string' && /^#/.test(field.iconColor)) return field.iconColor;
  if (field.iconColorRef) return resolveColor(field.iconColorRef, palette);
  return textColorHex;
}

// Convierte y_template (top-down, en mm, sin bleed) a y_pdf (bottom-up, en pt, con bleed).
function tplToPdfY(yMm, hMm, totalHeightMm, bleedMm) {
  // El origen "0" en plantilla es el top del area util.
  // En PDF el origen es bottom-left de la pagina TOTAL (con bleed).
  // y_pdf = totalHeight - bleed - yMm - hMm + bleed = totalHeight - yMm - hMm
  // Pero "totalHeight" aca es la pagina pdf, que es heightUtil + 2*bleed.
  // En realidad queremos: y_pdf = pageHeightMm - bleedMm - (yMm + hMm) + ... espera
  // Lo escribo con un ejemplo:
  //   tarjeta 90x55, bleed 3 -> pagina 96x61.
  //   Un text con y=0, h=8 (sangra desde el top) deberia quedar en pdf y = 61 - 3 - 0 - 8 = 50.
  //   Generalizando: y_pdf = (heightUtil + 2*bleed) - bleed - yMm - hMm
  //                       = heightUtil + bleed - yMm - hMm
  // Pero pase pageHeightMm como heightUtil+2*bleed para no recomputar:
  //   y_pdf = pageHeightMm - bleed - yMm - hMm  (esto es lo correcto)
  return totalHeightMm - bleedMm - yMm - hMm;
}

// Devuelve { fonts, cmaps }: cmaps[id] = tabla de caracteres de cada fuente embebida
// desde sus bytes (las Standard de respaldo no tienen: se usa canEncode).
async function loadFontsForTemplate(pdfDoc, template, fontOverrides, fontBytesMap, fontCatalog, estricto = false) {
  // Recolecta todas las fontIds necesarias (defaultFont o override por campo)
  // de ambos lados: frente (template.fields) + dorso (template.back?.fields).
  const needed = new Set();
  const allFields = [
    ...(Array.isArray(template.fields) ? template.fields : []),
    ...(Array.isArray(template.back?.fields) ? template.back.fields : []),
  ];
  for (const f of allFields) {
    if (f.type === 'text' || f.type === 'textBlock') {
      const id = (fontOverrides && fontOverrides[f.id]) || f.defaultFont;
      if (id) needed.add(id);
      else if (estricto) throw new ErrorMotor(CODIGOS.FUENTE, `El campo "${f.id}" no tiene fuente (defaultFont).`, { campo: f.id });
    }
  }

  const loaded = {};
  const cmaps = {};
  for (const fontId of needed) {
    if (estricto) {
      // Modo estricto (impresión): la fuente TIENE que venir en bytes y poder
      // embeberse. Nunca se cae a Helvetica sin avisar.
      const bytes = fontBytesMap && fontBytesMap[fontId];
      if (!bytes || !(bytes.length > 0)) throw new ErrorMotor(CODIGOS.FUENTE, `Falta la fuente "${fontId}".`, { faltan: [fontId] });
      try {
        loaded[fontId] = await pdfDoc.embedFont(bytes, { subset: false });
      } catch (err) {
        throw new ErrorMotor(CODIGOS.FUENTE, `La fuente "${fontId}" no se pudo embeber: ${err?.message || err}`, { fuente: fontId });
      }
      try { cmaps[fontId] = leerCmap(bytes); } catch (err) {
        throw new ErrorMotor(CODIGOS.FUENTE, `La fuente "${fontId}" no se pudo leer: ${err?.message || err}`, { fuente: fontId });
      }
      continue;
    }
    const meta = fontCatalog.fonts.find(x => x.id === fontId);
    if (!meta) {
      loaded[fontId] = await pdfDoc.embedFont(StandardFonts.Helvetica);
      continue;
    }
    let embedded = null;
    const bytes = fontBytesMap && fontBytesMap[fontId];
    if (bytes && bytes.length > 0) {
      try {
        // subset:false embebe la TTF entera. subset:true produce un Subset que
        // Adobe Acrobat falla en extraer ("No se puede extraer la fuente
        // incrustada 'Inter-Regular-XXXX'") y termina mostrando solo algunos
        // glifos. El costo es PDF mas grande (~300KB por fuente) pero compatible
        // con todos los lectores serios — clave para una imprenta.
        embedded = await pdfDoc.embedFont(bytes, { subset: false });
        try { cmaps[fontId] = leerCmap(bytes); } catch { /* sin tabla: canEncode */ }
      } catch {
        embedded = null;
      }
    }
    if (!embedded) {
      const stdName = STANDARD_FONT_MAP[meta.fallbackStandard] || StandardFonts.Helvetica;
      embedded = await pdfDoc.embedFont(stdName);
    }
    loaded[fontId] = embedded;
  }
  return { fonts: loaded, cmaps };
}

// Texto listo para dibujar con esa fuente: sin invisibles y sin lo que la fuente no
// tiene. Con cmap (fuente propia) se quita lo que falta (si no, pdf-lib dibuja el
// glifo vacío .notdef); sin cmap (Standard de respaldo) se translitera/quita.
// En estricto ya se verificó antes que no falte nada, así que no cambia el texto.
function textoParaFuente(texto, font, cmap) {
  if (!texto) return texto;
  return cmap ? quitarFaltantes(texto, cmap) : sanitizeForFont(font, quitarIgnorables(texto));
}

// "…" del recorte: sólo si la fuente lo tiene; si no, "..." (nunca un cuadradito).
export function elipsisPara(font, cmap) {
  const tiene = cmap ? cmap.tiene(0x2026) : canEncode(font, '…');
  return tiene ? '…' : '...';
}

function describirProblemas(problemas) {
  return problemas.map((p) => {
    const donde = p.linea ? `campo "${p.campo}", línea "${p.linea}"` : `campo "${p.campo}"`;
    return `${donde}${p.lado === 'dorso' ? ' (dorso)' : ''} con "${p.fuente}": ${p.caracteres.map(describirCaracter).join(', ')}`;
  }).join('; ');
}

// No estricto (exportación del desktop): qué caracteres NO van a salir (quitados, o
// transliterados si la fuente es una Standard de respaldo). Mismo formato que CARACTER.
function caracteresQuitados(template, values, fontOverrides, fonts, cmaps) {
  const out = [];
  for (const t of textosAImprimir(template, values, fontOverrides)) {
    const cmap = cmaps[t.fuente];
    const font = fonts[t.fuente];
    let caracteres;
    if (cmap) caracteres = caracteresFaltantes(t.texto, cmap);
    else {
      caracteres = [];
      for (const ch of t.texto) {
        const cp = ch.codePointAt(0);
        if (cp === 0x0a || esIgnorable(cp) || canEncode(font, ch)) continue;
        if (!caracteres.includes(ch)) caracteres.push(ch);
      }
    }
    if (caracteres.length) {
      out.push({ lado: t.lado, campo: t.campo, linea: t.linea, etiqueta: t.etiqueta, fuente: t.fuente, caracteres });
    }
  }
  return out;
}

async function drawBackground(pdfDoc, page, template, effectiveBackground, palette, backgroundImageBytes, estricto = false) {
  const { width, height, bleed } = template.size;
  const totalW = width + 2 * bleed;
  const totalH = height + 2 * bleed;
  const bg = effectiveBackground;
  if (!bg || bg.type === 'fill') {
    const Wpt = mmToPt(totalW);
    const Hpt = mmToPt(totalH);
    // Degradado: gana sobre el color liso. pdf-lib no tiene degradados nativos,
    // se aproxima con N bandas finas perpendiculares al eje del degradado. Las
    // bandas se sobredimensionan y el MediaBox de la pagina recorta el sobrante,
    // asi no quedan huecos en las esquinas con angulos diagonales.
    if (bg.gradient) {
      const from = resolveStop(bg.gradient.from, palette);
      const to = resolveStop(bg.gradient.to, palette);
      // Radial: base = color de borde (`to`) + N circulos concentricos
      // decrecientes interpolando hacia el centro (`from`). El radio llega a las
      // esquinas; la base cubre lo que quede afuera.
      if (bg.gradient.type === 'radial') {
        const { cx, cy, r } = radialGeometry(Wpt, Hpt);
        page.drawRectangle({ x: 0, y: 0, width: Wpt, height: Hpt, color: rgbFromHex(to) });
        const N = 72;
        for (let i = N; i >= 1; i--) {
          const t = i / N; // t=1 borde (to), t→0 centro (from)
          page.drawCircle({ x: cx, y: cy, size: r * t, color: rgbFromHex(lerpHex(from, to, t)) });
        }
        return;
      }
      // Endpoints en coords de pantalla (y-abajo) → flip a coords PDF (y-arriba).
      const e = gradientEndpoints(Wpt, Hpt, bg.gradient.angle ?? 90);
      const p0 = { x: e.x0, y: Hpt - e.y0 };
      const p1 = { x: e.x1, y: Hpt - e.y1 };
      const vx = p1.x - p0.x;
      const vy = p1.y - p0.y;
      const L = Math.hypot(vx, vy);
      if (L < 0.01) {
        page.drawRectangle({ x: 0, y: 0, width: Wpt, height: Hpt, color: rgbFromHex(from) });
        return;
      }
      const ux = vx / L;
      const uy = vy / L;
      const angleDeg = (Math.atan2(uy, ux) * 180) / Math.PI;
      const perpLen = Math.hypot(Wpt, Hpt) * 1.2; // cubre el ancho perpendicular
      const N = 72;
      const bandW = (L / N) * 1.04; // leve solape para que no se vean costuras
      for (let i = 0; i < N; i++) {
        const t = (i + 0.5) / N;
        const s0 = (i / N) * L;
        // ancla = punto sobre el eje + medio paso perpendicular hacia un lado.
        const ax = p0.x + ux * s0 + -uy * (-perpLen / 2);
        const ay = p0.y + uy * s0 + ux * (-perpLen / 2);
        page.drawRectangle({
          x: ax,
          y: ay,
          width: bandW,
          height: perpLen,
          rotate: degrees(angleDeg),
          color: rgbFromHex(lerpHex(from, to, t)),
        });
      }
      return;
    }
    // color literal (hex) gana sobre colorRef (paleta) — fondo liso libre.
    const color = (typeof bg?.color === 'string' && /^#/.test(bg.color))
      ? bg.color
      : resolveColor(bg?.colorRef || 'background', palette);
    page.drawRectangle({
      x: 0,
      y: 0,
      width: Wpt,
      height: Hpt,
      color: rgbFromHex(color),
    });
    return;
  }
  if (estricto && bg.type === 'image') {
    if (!backgroundImageBytes || !(backgroundImageBytes.length > 0)) {
      throw new ErrorMotor(CODIGOS.FONDO, `Falta el fondo "${bg.src || '(sin src)'}".`, { fondo: bg.src || null });
    }
    if (!detectImageFormat(backgroundImageBytes)) {
      throw new ErrorMotor(CODIGOS.FONDO, `El fondo "${bg.src || '(sin src)'}" no es PNG ni JPG.`, { fondo: bg.src || null });
    }
  }
  if (bg.type === 'image' && backgroundImageBytes && backgroundImageBytes.length > 0) {
    const fmt = detectImageFormat(backgroundImageBytes);
    let img;
    if (fmt === 'png') img = await pdfDoc.embedPng(backgroundImageBytes);
    else if (fmt === 'jpg') img = await pdfDoc.embedJpg(backgroundImageBytes);
    else return; // formato no reconocido — el bg fill default queda
    page.drawImage(img, {
      x: 0,
      y: 0,
      width: mmToPt(totalW),
      height: mmToPt(totalH),
    });
  }
}

function drawDecorations(page, decorations, template, palette) {
  if (!Array.isArray(decorations)) return;
  const { height, bleed } = template.size;
  const totalH = height + 2 * bleed;
  for (const d of decorations) {
    const color = rgbFromHex(resolveDecoColor(d, palette));
    const opacity = d.opacity == null ? 1 : d.opacity;
    // Relleno vs solo-contorno: paint define color (relleno) o borderColor+
    // borderWidth (contorno). La line no aplica (ya es un trazo).
    const filled = d.filled !== false;
    const paint = filled
      ? { color, opacity }
      : { borderColor: color, borderWidth: mmToPt(d.strokeWidth || 0.5), borderOpacity: opacity };
    if (d.type === 'rect') {
      const rPt = mmToPt(d.cornerRadius || 0);
      if (rPt > 0) {
        // Esquinas redondeadas: path SVG anclado en el top-left (PDF) del rect.
        page.drawSvgPath(roundedRectSvgPath(mmToPt(d.w), mmToPt(d.h), rPt), {
          x: mmToPt(d.x + bleed),
          y: mmToPt(totalH - bleed - d.y),
          ...paint,
        });
      } else {
        page.drawRectangle({
          x: mmToPt(d.x + bleed),
          y: mmToPt(tplToPdfY(d.y, d.h, totalH, bleed)),
          width: mmToPt(d.w),
          height: mmToPt(d.h),
          ...paint,
        });
      }
    } else if (d.type === 'line') {
      // Linea entre (x,y) y (x2,y2) en coords plantilla
      page.drawLine({
        start: { x: mmToPt(d.x + bleed), y: mmToPt(totalH - bleed - d.y) },
        end:   { x: mmToPt(d.x2 + bleed), y: mmToPt(totalH - bleed - d.y2) },
        thickness: mmToPt(d.thickness || 0.2),
        color,
        opacity,
      });
    } else if (d.type === 'circle') {
      page.drawCircle({
        x: mmToPt(d.x + bleed),
        y: mmToPt(totalH - bleed - d.y),
        size: mmToPt(d.r),
        ...paint,
      });
    } else if (d.type === 'icon') {
      const ic = getIcon(d.icon);
      if (ic) {
        const sizePt = mmToPt(d.size || 6);
        page.drawSvgPath(ic.path, {
          x: mmToPt(d.x + bleed),
          y: mmToPt(totalH - bleed - d.y), // top del icono (drawSvgPath dibuja y-down)
          scale: sizePt / ic.vb,
          ...paint,
        });
      }
    }
  }
}

function drawTextField(page, field, value, font, fontSizePt, palette, template, colorOverrides, cmap = null) {
  // Origen del texto: field.value literal gana sobre el value del DataPanel.
  const sourceValue = typeof field.value === 'string' ? field.value : value;
  if (!sourceValue) return;
  const { bleed, height } = template.size;
  const totalH = height + 2 * bleed;
  const color = rgbFromHex(resolveFieldColor(field, palette, colorOverrides));
  const op = field.opacity == null ? 1 : field.opacity;
  const align = field.align || 'left';
  const letterSpacingPt = field.letterSpacing || 0;
  const boxLeftPt = mmToPt(field.x + bleed);
  const boxWidthPt = mmToPt(field.w);
  // Icono opcional: layout en 2 columnas (icono | texto). Solo en la primera linea.
  // El icono es vectorial (page.drawSvgPath con el mismo path que el canvas).
  const icon = field.icon ? getIcon(field.icon) : null;
  let iconOffsetPt = 0;
  if (icon) iconOffsetPt = iconBoxMetrics(fontSizePt).columnWidth;
  const textBoxWidthPt = Math.max(0, boxWidthPt - iconOffsetPt);
  // Multi-linea: dividimos por \n y dibujamos cada linea con cursorY decreciente
  // (PDF origen bottom-up). Auto-shrink linea por linea.
  const lines = String(sourceValue).split('\n').map((ln) => textoParaFuente(applyTextTransform(ln, field.transform), font, cmap));
  const elipsis = elipsisPara(font, cmap);
  const lineHeightPt = fontSizePt * 1.2;
  // Alineacion vertical dentro de la caja (top/middle/bottom). Mismo calculo que
  // CanvasPreview: alto del bloque = (n-1) interlineas + 1 fontSize. En PDF
  // (y-arriba) bajar = restar, asi que el offset se resta al topY.
  const contentHPt = (lines.length - 1) * lineHeightPt + fontSizePt;
  const boxHPt = mmToPt(field.h);
  const vAlign = field.vAlign || 'top';
  const vOffsetPt = vAlign === 'middle' ? (boxHPt - contentHPt) / 2
    : vAlign === 'bottom' ? (boxHPt - contentHPt)
    : 0;
  const topY = mmToPt(totalH - bleed - field.y) - fontSizePt * 0.8 - vOffsetPt;
  if (letterSpacingPt) page.pushOperators(setCharacterSpacing(letterSpacingPt));
  for (let i = 0; i < lines.length; i++) {
    const { text, fontSize: effFontSize } = fitTextToWidth({
      text: lines[i],
      maxWidth: textBoxWidthPt,
      fontSize: fontSizePt,
      minFontSize: field.minFontSize,
      measure: (t, sz) => textWidthWithSpacing(font, t, sz, letterSpacingPt),
      elipsis,
    });
    const textWidthPt = textWidthWithSpacing(font, text, effFontSize, letterSpacingPt);
    let x = boxLeftPt + iconOffsetPt;
    if (align === 'center') x = boxLeftPt + iconOffsetPt + (textBoxWidthPt - textWidthPt) / 2;
    else if (align === 'right') x = boxLeftPt + iconOffsetPt + (textBoxWidthPt - textWidthPt);
    const y = topY - i * lineHeightPt;
    if (i === 0 && icon) {
      // Icono vectorial centrado vertical contra la 1ra linea. y es la baseline;
      // el tope de la caja de texto (pdf, up) = y + 0.8*fontSize. drawSvgPath
      // ancla el SVG por su tope (la y del path crece hacia abajo), asi que le
      // pasamos el tope del icono ya centrado en el alto del fontSize.
      const m = iconBoxMetrics(fontSizePt);
      const iconTopPdf = (y + fontSizePt * 0.8) - (fontSizePt - m.size) / 2;
      const iconColor = rgbFromHex(resolveIconColorHex(field, palette, resolveFieldColor(field, palette, colorOverrides)));
      page.drawSvgPath(icon.path, { x: boxLeftPt, y: iconTopPdf, scale: m.size / icon.vb, color: iconColor, opacity: op });
    }
    safeDrawText(page, text, { x, y, size: effFontSize, font, color, opacity: op });
  }
  if (letterSpacingPt) page.pushOperators(setCharacterSpacing(0));
}

function drawTextBlockField(page, field, values, font, fontSizePt, palette, template, colorOverrides, cmap = null) {
  if (!field.lines || !values) return;
  const { bleed, height } = template.size;
  const totalH = height + 2 * bleed;
  const textColorHex = resolveFieldColor(field, palette, colorOverrides);
  const color = rgbFromHex(textColorHex);
  const op = field.opacity == null ? 1 : field.opacity;
  const iconColor = rgbFromHex(resolveIconColorHex(field, palette, textColorHex));
  const lineSpacingPt = mmToPt(field.lineSpacing || 3);
  const letterSpacingPt = field.letterSpacing || 0;
  const baseX = mmToPt(field.x + bleed);
  const boxWidthPt = mmToPt(field.w);
  let topPt = mmToPt(totalH - bleed - field.y);
  let cursorY = topPt - fontSizePt * 0.8;

  // Si alguna line tiene icono, layout en dos columnas: icono | texto.
  // Asi todos los textos arrancan en el mismo X aunque los glifos midan
  // distinto. Sin iconos en ninguna line, se cae al layout single column.
  const iconCol = measureIconColumn({
    lines: field.lines,
    fontSize: fontSizePt,
  });
  const textBaseX = baseX + iconCol.widthPt;
  const textBoxWidthPt = Math.max(0, boxWidthPt - iconCol.widthPt);

  if (letterSpacingPt) page.pushOperators(setCharacterSpacing(letterSpacingPt));
  for (const line of field.lines) {
    const val = values[line.id];
    if (val) {
      const raw = textoParaFuente(applyTextTransform(String(val), field.transform), font, cmap);
      const ic = getIcon(line?.icon);
      // Shrink por linea sobre el ANCHO disponible para texto (después de
      // descontar la columna del icono). Cada line se mide independiente.
      const { text, fontSize: effFontSize } = fitTextToWidth({
        text: raw,
        maxWidth: textBoxWidthPt,
        fontSize: fontSizePt,
        minFontSize: field.minFontSize,
        measure: (t, sz) => textWidthWithSpacing(font, t, sz, letterSpacingPt),
        elipsis: elipsisPara(font, cmap),
      });
      if (ic) {
        // Icono vectorial en columna 1, al fontSize del field (no shrink). Asi
        // todos los iconos quedan al mismo tamano aunque alguna line shrinkee.
        // cursorY es la baseline; mismo centrado vertical que en drawTextField.
        const m = iconBoxMetrics(fontSizePt);
        const iconTopPdf = (cursorY + fontSizePt * 0.8) - (fontSizePt - m.size) / 2;
        page.drawSvgPath(ic.path, { x: baseX, y: iconTopPdf, scale: m.size / ic.vb, color: iconColor, opacity: op });
      }
      safeDrawText(page, text, { x: textBaseX, y: cursorY, size: effFontSize, font, color, opacity: op });
    }
    cursorY -= lineSpacingPt;
  }
  if (letterSpacingPt) page.pushOperators(setCharacterSpacing(0));
}

function detectImageFormat(bytes) {
  if (bytes.length < 4) return null;
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  return null;
}

async function drawLogoEmbedded(pdfDoc, page, field, logoBytes, template, logoOverrides, estricto = false) {
  const fmt = detectImageFormat(logoBytes);
  if (!fmt && estricto) throw new ErrorMotor(CODIGOS.IMAGEN, `La imagen del campo "${field.id}" no es PNG ni JPG.`, { campo: field.id });
  // Bytes no reconocidos (no estricto): no se dibuja nada. Nunca un recuadro.
  if (!fmt) return;
  const img = fmt === 'png'
    ? await pdfDoc.embedPng(logoBytes)
    : await pdfDoc.embedJpg(logoBytes);

  const { bleed, height } = template.size;
  const totalH = height + 2 * bleed;
  const boxW = mmToPt(field.w);
  const boxH = mmToPt(field.h);
  const boxX = mmToPt(field.x + bleed);
  const boxY = mmToPt(tplToPdfY(field.y, field.h, totalH, bleed));

  // Calcular escalado segun fit: contain (default) o cover. Override del cliente
  // gana sobre el field.fit definido en la plantilla.
  const fit = (logoOverrides && logoOverrides.fit) || field.fit || 'contain';
  // Rotacion en grados, multiplos de 90. Para fit y aspect, intercambiamos
  // ancho/alto de la imagen cuando esta a 90/270 grados (el "alto util" pasa
  // a ser el ancho original y viceversa).
  const rotation = ((logoOverrides && logoOverrides.rotation) || 0) % 360;
  const rotated = rotation === 90 || rotation === 270;
  const effW = rotated ? img.height : img.width;
  const effH = rotated ? img.width : img.height;
  // Imagen degenerada (dimension 0): no dibujamos para no propagar Infinity/NaN.
  if (!(effW > 0) || !(effH > 0)) return;
  const imgAspect = effW / effH;
  const boxAspect = boxW / boxH;
  let drawW, drawH;
  if (fit === 'cover') {
    if (imgAspect > boxAspect) { drawH = boxH; drawW = boxH * imgAspect; }
    else { drawW = boxW; drawH = boxW / imgAspect; }
  } else { // contain
    if (imgAspect > boxAspect) { drawW = boxW; drawH = boxW / imgAspect; }
    else { drawH = boxH; drawW = boxH * imgAspect; }
  }
  // Centrar dentro del box
  const drawX = boxX + (boxW - drawW) / 2;
  const drawY = boxY + (boxH - drawH) / 2;

  const logoOp = field.opacity == null ? 1 : field.opacity;
  // Esquinas redondeadas: clipeamos el box con un rect redondeado antes de dibujar.
  const rPt = mmToPt(field.cornerRadius || 0);
  const clipped = rPt > 0;
  if (clipped) {
    page.pushOperators(pushGraphicsState(), ...roundedRectClipOps(boxX, boxY, boxW, boxH, rPt), clip(), endPath());
  }
  if (rotation === 0) {
    page.drawImage(img, { x: drawX, y: drawY, width: drawW, height: drawH, opacity: logoOp });
    if (clipped) page.pushOperators(popGraphicsState());
    return;
  }
  // pdf-lib aplica rotacion al sistema de coordenadas y dibuja con (x,y) como
  // origen. Para que la imagen rotada quede dentro del rect (drawX, drawY, drawW, drawH),
  // hay que ajustar el origen segun el angulo.
  const centerX = drawX + drawW / 2;
  const centerY = drawY + drawH / 2;
  // Tamano dibujado ANTES de rotar (en el sistema rotado, las dimensiones
  // visibles efectivas son drawW x drawH; las naturales son drawH x drawW
  // a 90/270).
  const natW = rotated ? drawH : drawW;
  const natH = rotated ? drawW : drawH;
  let originX = drawX;
  let originY = drawY;
  if (rotation === 90) {
    originX = centerX + natH / 2;
    originY = centerY - natW / 2;
  } else if (rotation === 180) {
    originX = centerX + natW / 2;
    originY = centerY + natH / 2;
  } else if (rotation === 270) {
    originX = centerX - natH / 2;
    originY = centerY + natW / 2;
  }
  page.drawImage(img, {
    x: originX,
    y: originY,
    width: natW,
    height: natH,
    rotate: degrees(rotation),
    opacity: logoOp,
  });
  if (clipped) page.pushOperators(popGraphicsState());
}

// Renderiza una "section" (frente o dorso) en una page existente del pdfDoc.
// La section trae { background, fields?, decorations? }. El template trae size
// + palettes (compartidas entre lados).
async function renderSide({
  pdfDoc, page, section, template, palette,
  values, fontOverrides, colorOverrides, logoOverrides,
  fonts, cmaps = {}, backgroundImageBytes, estricto = false,
}) {
  await drawBackground(pdfDoc, page, template, section.background, palette, backgroundImageBytes, estricto);
  drawDecorations(page, section.decorations, template, palette);

  const fields = Array.isArray(section.fields) ? section.fields : [];
  for (const field of fields) {
    if (field.type === 'text') {
      const fontId = fontOverrides[field.id] || field.defaultFont;
      drawTextField(page, field, values[field.id], fonts[fontId], field.fontSize, palette, template, colorOverrides, cmaps[fontId]);
    } else if (field.type === 'textBlock') {
      const fontId = fontOverrides[field.id] || field.defaultFont;
      drawTextBlockField(page, field, values[field.id], fonts[fontId], field.fontSize, palette, template, colorOverrides, cmaps[fontId]);
    } else if (field.type === 'logo') {
      // field.src embedded (data URL) gana sobre values[field.id] global.
      let logoBytes = null;
      if (typeof field.src === 'string' && field.src.startsWith('data:')) {
        logoBytes = dataUrlToBytes(field.src);
        if (!logoBytes && estricto) throw new ErrorMotor(CODIGOS.IMAGEN, `La imagen del campo "${field.id}" no es un data URL base64 válido.`, { campo: field.id });
      } else if (values[field.id] && values[field.id].length > 0) {
        logoBytes = values[field.id];
      }
      // Campo logo SIN imagen: no se imprime nada (antes salía un recuadro del
      // color de acento en cada tarjeta). La pista "Poné tu logo aquí" es sólo del
      // editor, mientras se edita.
      if (logoBytes && logoBytes.length > 0) {
        await drawLogoEmbedded(pdfDoc, page, field, logoBytes, template, logoOverrides, estricto);
      }
    } else if (field.type === 'qr') {
      drawQrField(page, field, template, palette, colorOverrides);
    }
  }
}

// QR vectorial: cada modulo como un rect. Fondo blanco + quiet zone para que
// escanee bien sobre cualquier color. Mismo modelo que el canvas (CanvasPreview).
function drawQrField(page, field, template, palette, colorOverrides) {
  const matrix = qrFromField(field.qrType, field.data, field.ecLevel);
  if (!matrix) return; // sin datos suficientes: no dibujamos
  const { bleed, height } = template.size;
  const totalH = height + 2 * bleed;
  const boxX = mmToPt(field.x + bleed);
  const boxY = mmToPt(tplToPdfY(field.y, field.h, totalH, bleed));
  const boxW = mmToPt(field.w);
  const boxH = mmToPt(field.h);
  const side = Math.min(boxW, boxH);
  const sqX = boxX + (boxW - side) / 2;
  const sqY = boxY + (boxH - side) / 2;
  const quiet = 2;
  const total = matrix.count + quiet * 2;
  const mod = side / total;
  const fg = rgbFromHex(resolveFieldColor(field, palette, colorOverrides));
  const op = field.opacity == null ? 1 : field.opacity;
  // Fondo del QR: blanco por default; 'transparent' (no se dibuja, deja ver la
  // tarjeta); o color de paleta/hex para armonizar.
  if (field.qrBg !== 'transparent') {
    const bgHex = (field.qrBg && ['background', 'text', 'subtext', 'accent'].includes(field.qrBg))
      ? resolveColor(field.qrBg, palette)
      : (typeof field.qrBg === 'string' && /^#/.test(field.qrBg)) ? field.qrBg
      : '#ffffff';
    page.drawRectangle({ x: sqX, y: sqY, width: side, height: side, color: rgbFromHex(bgHex), opacity: op });
  }
  const eps = 0.3; // solapa minima entre modulos para evitar hairlines en el render
  for (let r = 0; r < matrix.count; r++) {
    for (let c = 0; c < matrix.count; c++) {
      if (matrix.isDark(r, c)) {
        page.drawRectangle({
          x: sqX + (quiet + c) * mod,
          y: sqY + side - (quiet + r + 1) * mod,
          width: mod + eps,
          height: mod + eps,
          color: fg,
          opacity: op,
        });
      }
    }
  }
}

// Estricto: todos los caracteres de todos los textos (frente y dorso) tienen que estar
// en su fuente. Si no, error CARACTER con la lista completa. Nunca se borran en
// silencio: lo impreso tiene que ser lo que el cliente aprobó.
function revisarCaracteresEstricto(template, values, fontOverrides, cmaps) {
  const problemas = revisarCaracteres(template, values, cmaps, fontOverrides);
  if (problemas.length === 0) return;
  throw new ErrorMotor(
    CODIGOS.CARACTER,
    `Hay caracteres que la fuente no tiene y no se pueden imprimir — ${describirProblemas(problemas)}.`,
    { problemas },
  );
}

export async function generatePdf({
  template,
  values = {},
  activePaletteId,
  fontOverrides = {},
  colorOverrides = {},
  logoOverrides = {},
  fontBytesMap = {},
  fontCatalog,
  // Bytes del fondo del FRENTE (cuando template.background.type === 'image'
  // o cuando backgroundOverride apunta a una imagen).
  backgroundImageBytes = null,
  // Bytes del fondo del DORSO (cuando template.back.background.type === 'image').
  backBackgroundImageBytes = null,
  // Override del fondo del frente. null/undefined = template.background.
  // { type: 'fill' } = forzar relleno (ignora la image del default).
  // { type: 'image', src: 'backgrounds/...' } = usar esa imagen — el caller
  // debe pasarle los bytes correspondientes en backgroundImageBytes.
  backgroundOverride = null,
  // Modo IMPRESIÓN (el motor que copia PrintLayout): si falta una fuente o un
  // fondo, o una imagen no es PNG/JPG, o un texto tiene un carácter que su
  // fuente no tiene, o el palette_id no existe, tira un ErrorMotor con código
  // (errores.js) en vez de caer a Helvetica / borrar el carácter / usar otra
  // paleta en silencio. Default false: la web y el desktop siguen igual.
  estricto = false,
  // No estricto: si algún carácter no va a salir (la fuente no lo tiene), se avisa
  // con onAviso({ tipo: 'caracteres-quitados', quitados, mensaje }) — nunca en
  // silencio. quitados = [{ lado, campo, linea, etiqueta, fuente, caracteres }].
  onAviso = null,
}) {
  if (!fontCatalog && !estricto) throw new Error('generatePdf: fontCatalog requerido');
  // Paleta: sin palette_id se usa la primera (lo mismo que arranca el editor). En
  // estricto, un palette_id que la plantilla no tiene es un error: nunca otra paleta
  // en silencio.
  let palette = template.palettes.find(p => p.id === activePaletteId);
  if (!palette) {
    if (estricto && activePaletteId != null && activePaletteId !== '') {
      const hay = template.palettes.map((p) => p.id);
      throw new ErrorMotor(
        CODIGOS.PALETA,
        `La paleta "${activePaletteId}" no existe en la plantilla (tiene: ${hay.join(', ')}).`,
        { paleta: activePaletteId, disponibles: hay },
      );
    }
    palette = template.palettes[0];
  }

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const { width, height, bleed } = template.size;
  const pageWPt = mmToPt(width + 2 * bleed);
  const pageHPt = mmToPt(height + 2 * bleed);

  const { fonts, cmaps } = await loadFontsForTemplate(pdfDoc, template, fontOverrides, fontBytesMap, fontCatalog, estricto);
  if (estricto) revisarCaracteresEstricto(template, values, fontOverrides, cmaps);
  else if (typeof onAviso === 'function') {
    const quitados = caracteresQuitados(template, values, fontOverrides, fonts, cmaps);
    if (quitados.length) {
      onAviso({
        tipo: 'caracteres-quitados',
        quitados,
        mensaje: `Estos caracteres no están en la fuente y NO salen en el PDF — ${describirProblemas(quitados)}.`,
      });
    }
  }

  // Página 1: frente. La section "frente" vive al nivel root del template
  // (background, fields, decorations) por backward-compat.
  const frontPage = pdfDoc.addPage([pageWPt, pageHPt]);
  const frontBackground = backgroundOverride
    ? { ...template.background, ...backgroundOverride }
    : template.background;
  await renderSide({
    pdfDoc, page: frontPage,
    section: { ...template, background: frontBackground },
    template, palette,
    values, fontOverrides, colorOverrides, logoOverrides,
    fonts, cmaps, backgroundImageBytes, estricto,
  });

  // Página 2: dorso (si la plantilla lo declara).
  if (template.back && typeof template.back === 'object') {
    const backPage = pdfDoc.addPage([pageWPt, pageHPt]);
    await renderSide({
      pdfDoc, page: backPage,
      section: template.back,
      template, palette,
      values, fontOverrides, colorOverrides, logoOverrides,
      fonts, cmaps, backgroundImageBytes: backBackgroundImageBytes, estricto,
    });
  }

  return await pdfDoc.save();
}
