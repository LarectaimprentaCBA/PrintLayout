// Lógica de líneas por tamaño + recuadro dinámico del nombre. Compartida entre
// el preview (measure de canvas) y el PDF (measure de pdf-lib) para que "lo que
// ves = lo que imprimís".

import { fitTextIntoBox, MM_TO_PT } from './vendor/fitText.js';
import { clampCenterRotated } from './boxEditing.js';

const norm = (s) => String(s ?? '').replace(/\r/g, '');
const OVERLAY_MIN_PT = 3;
const CUT_MARGIN_MM = 0.5; // margen mínimo entre la letra y el borde del sticker

// ---------------------------------------------------------------------------
// MOTOR DEL REPARTO EN RENGLONES (contrato web §16.2)
//   motor 1 → las reglas de siempre: 1 o 2 renglones. Es lo que vale cuando no
//             se pasa `motor`: los pedidos viejos y el texto de las fotos con
//             marco dan EXACTAMENTE lo mismo que antes.
//   motor 2 → hasta 4 renglones. Lo usa un pedido cuya receta trae
//             `overrides.motorTexto = 2` (el cliente ya vio esos renglones).
// La web copia este archivo tal cual; los casos de docs/rotulos-renglones/ dicen
// qué tiene que dar.
export const MOTOR_TEXTO = 2;
export const MAX_RENGLONES = 4;
export const MODOS_DE_RENGLONES = ['auto', '1', '2', '3', '4'];
// En automático, los renglones que escribió el cliente se respetan mientras la
// letra quede de este cuerpo o más: por debajo ya no se lee bien.
export const LETRA_LEGIBLE_PT = 6;
// Diferencia con el borde de la etiqueta que no cuenta como pasarse (redondeos).
const TOLERANCIA_CORTE_MM = 0.05;
const HUECOS_MAXIMOS = 59; // tope de lugares donde se prueba cortar (textos larguísimos)

// Qué motor pide una receta: 2 solo si lo dice; cualquier otra cosa, el de siempre.
export function motorDe(overrides) {
  return Number(overrides?.motorTexto) === MOTOR_TEXTO ? MOTOR_TEXTO : 1;
}

// Motor para UN tamaño: "3" y "4" solo existen en el motor nuevo, así que quien
// los elige a mano los obtiene aunque el trabajo sea de los de antes.
export function motorPara(mode, motor = 1) {
  return (mode === '3' || mode === '4') ? MOTOR_TEXTO : (motor === MOTOR_TEXTO ? MOTOR_TEXTO : 1);
}

// Los renglones que el cliente escribió: uno por Enter, sin los vacíos y con los
// espacios de más sacados. "Escribió dos Enter" = acá hay 3.
export function renglonesEscritos(text) {
  return norm(text).split('\n')
    .map((s) => s.split(/\s+/).filter(Boolean).join(' '))
    .filter((s) => s.length > 0);
}

// Reparto del motor 2 para 3 y 4 renglones.
//   · Si el cliente escribió `count` renglones o más, se corta SOLO en sus Enter:
//     los que sobran se juntan (más de 4 renglones se agrupan en 4).
//   · Si escribió menos, sus Enter se respetan y los cortes que faltan van entre
//     palabras.
//   · Entre los repartos posibles gana el que deja el renglón más ancho lo más
//     corto posible; a igual renglón más ancho, el segundo más ancho, y así. Si
//     siguen iguales, el que corta antes.
function repartirEnRenglones(text, count, measurePt) {
  const escritos = renglonesEscritos(text).map((r) => r.split(' '));
  const palabras = escritos.flat();
  const n = Math.min(Math.max(1, Math.floor(Number(count) || 1)), MAX_RENGLONES, palabras.length);
  if (n <= 1) return [palabras.join(' ')];

  // Un "hueco" i es el lugar entre la palabra i-1 y la i (1 … palabras-1).
  const enters = [];
  let pos = 0;
  for (const r of escritos.slice(0, -1)) { pos += r.length; enters.push(pos); }
  let fijos; let libres; let faltan;
  if (escritos.length >= n) {
    fijos = []; libres = enters; faltan = n - 1;
  } else {
    const esEnter = new Set(enters);
    fijos = enters; faltan = n - escritos.length;
    libres = [];
    for (let i = 1; i < palabras.length; i++) if (!esEnter.has(i)) libres.push(i);
  }
  if (libres.length > HUECOS_MAXIMOS) {
    const paso = Math.ceil(libres.length / HUECOS_MAXIMOS);
    libres = libres.filter((_, i) => i % paso === 0);
  }

  // Ancho de las palabras [desde, hasta) en un renglón, en milésimas de punto a
  // cuerpo 10: entero, para que dos repartos iguales empaten de verdad.
  const medir = (s) => (measurePt ? measurePt(s, 10) : s.length);
  const anchos = new Map();
  const ancho = (desde, hasta) => {
    const clave = desde * 4096 + hasta;
    let a = anchos.get(clave);
    if (a === undefined) { a = Math.round(medir(palabras.slice(desde, hasta).join(' ')) * 1000); anchos.set(clave, a); }
    return a;
  };

  let mejor = null; let mejorAnchos = null;
  const probar = (elegidos) => {
    const cortes = fijos.length ? [...fijos, ...elegidos].sort((a, b) => a - b) : elegidos;
    const medidas = [];
    let desde = 0;
    for (const c of cortes) { medidas.push(ancho(desde, c)); desde = c; }
    medidas.push(ancho(desde, palabras.length));
    medidas.sort((a, b) => b - a);
    if (mejorAnchos) {
      let i = 0;
      while (i < medidas.length && medidas[i] === mejorAnchos[i]) i += 1;
      if (i === medidas.length || medidas[i] > mejorAnchos[i]) return; // igual o peor: queda el anterior
    }
    mejor = cortes.slice(); mejorAnchos = medidas;
  };
  const elegir = (desdeIndice, elegidos) => {
    if (elegidos.length === faltan) { probar(elegidos); return; }
    const quedan = faltan - elegidos.length;
    for (let i = desdeIndice; i <= libres.length - quedan; i++) elegir(i + 1, [...elegidos, libres[i]]);
  };
  elegir(0, []);

  const out = [];
  let desde = 0;
  for (const c of mejor) { out.push(palabras.slice(desde, c).join(' ')); desde = c; }
  out.push(palabras.slice(desde).join(' '));
  return out;
}

// Divide el texto en `count` líneas.
//   count 1 → todo junto (los Enter pasan a ser espacios).
//   count 2 → si hay Enter(s), corta en el límite de segmento que mejor balancea
//             (respeta el Enter); si no, balancea por palabras (minimiza el ancho
//             de la línea más larga).
//   count 3 y 4 → solo con `motor` 2 (ver repartirEnRenglones). Con el motor de
//             siempre, todo lo que no es 1 se reparte en 2, como hasta ahora.
export function computeLines(text, count, measurePt, motor = 1) {
  if (motor === MOTOR_TEXTO && count > 2) return repartirEnRenglones(text, count, measurePt);
  const segments = norm(text).split('\n').map((s) => s.trim()).filter((s) => s.length > 0);
  const allWords = segments.join(' ').split(/\s+/).filter(Boolean);
  if (count <= 1 || allWords.length <= 1) {
    return [allWords.join(' ')];
  }
  // count === 2
  const measure = (s) => (measurePt ? measurePt(s, 10) : s.length);
  let best = null;
  let bestScore = Infinity;
  const consider = (l1, l2) => {
    const score = Math.max(measure(l1), measure(l2));
    if (score < bestScore) { bestScore = score; best = [l1, l2]; }
  };
  if (segments.length >= 2) {
    // Cortar sólo en límites de segmento (respeta el Enter del usuario).
    for (let k = 1; k < segments.length; k++) {
      consider(segments.slice(0, k).join(' '), segments.slice(k).join(' '));
    }
  } else {
    // Un solo segmento: cortar entre palabras.
    for (let j = 1; j < allWords.length; j++) {
      consider(allWords.slice(0, j).join(' '), allWords.slice(j).join(' '));
    }
  }
  return best || [allWords.join(' ')];
}

// Lo que ocupan los renglones a un cuerpo dado, en mm (alto = renglones × interlínea).
function medidaDelTexto(lines, fontSizePt, measurePt, lineHeightFactor) {
  let anchoPt = 0;
  for (const ln of lines) anchoPt = Math.max(anchoPt, measurePt(ln || '', fontSizePt));
  return { w: anchoPt / MM_TO_PT, h: (lines.length * fontSizePt * lineHeightFactor) / MM_TO_PT };
}

// Cuántos mm se pasa del borde de la etiqueta un bloque de w × h centrado en la
// zona y girado con ella. 0 = queda adentro.
function pasaDelCorteMm(zone, w, h, cutW, cutH) {
  const rad = ((zone.rotation || 0) * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad)); const s = Math.abs(Math.sin(rad));
  const hx = (w * c + h * s) / 2; const hy = (w * s + h * c) / 2;
  const cx = zone.x + zone.w / 2; const cy = zone.y + zone.h / 2;
  const mm = Math.max(hx - cx, cx + hx - cutW, hy - cy, cy + hy - cutH);
  return mm > TOLERANCIA_CORTE_MM ? mm : 0;
}

// Resuelve las líneas + tamaño para UN tamaño de rótulo según el modo.
//   mode 'auto' → prueba 1 y 2 líneas, se queda con el que da MAYOR fontSize.
//   mode '1' | '2' → esa cantidad fija.
// Con `motor` 2 (contrato web §16.2):
//   mode 'auto', sin Enter → 1 o 2 renglones, gana la letra más grande.
//   mode 'auto', con Enter → primero todos los renglones escritos (hasta 4); si
//                 la letra queda en LETRA_LEGIBLE_PT o más y entra en la zona,
//                 va así. Si no, un renglón menos (juntando en un Enter), y así
//                 hasta 2. Si ninguno llega, gana la letra más grande, contando
//                 también 1 renglón.
//   A igual letra: primero el que entra en la zona, después el que menos se
//                 pasa, después menos renglones.
//   mode '1' … '4' → esa cantidad fija.
// Devuelve { count, lines, fontSizePt, entra, seSaleMm }:
//   · entra    → el texto entra en boxWmm × boxHmm (cuando no entra ni a minPt,
//                sale a minPt y se pasa).
//   · seSaleMm → cuánto se pasa, en mm: lo que sobra de ancho o de alto, lo que
//                sea más. 0 si entra.
// Si además se le pasa `zone` (la zona del nombre, {x,y,w,h,rotation}) con
// `cutW` y `cutH` (la etiqueta), devuelve también si el texto se corta:
//   · pasaCorte / pasaCorteMm → se pasa del borde de la etiqueta, y cuánto.
//     `outlineMm` es el grosor del contorno de la letra, que también ocupa.
export function resolveSizeLayout({
  text, mode = 'auto', boxWmm, boxHmm,
  minPt = 3, maxPt = 120, lineHeightFactor = 1.15, measurePt, motor = 1,
  zone = null, cutW, cutH, outlineMm = 0,
}) {
  // Le agrega al reparto si entra y si se corta. Entra = entra al cuerpo mínimo
  // (si no, el ajuste lo deja en el mínimo y desborda).
  const revisar = (r) => {
    const minimo = medidaDelTexto(r.lines, minPt, measurePt, lineHeightFactor);
    const entra = minimo.w * MM_TO_PT <= boxWmm * MM_TO_PT + 1e-6 && minimo.h * MM_TO_PT <= boxHmm * MM_TO_PT + 1e-6;
    const t = medidaDelTexto(r.lines, r.fontSizePt, measurePt, lineHeightFactor);
    const out = { ...r, entra, seSaleMm: entra ? 0 : Math.max(0, t.w - boxWmm, t.h - boxHmm) };
    if (zone && Number.isFinite(cutW) && Number.isFinite(cutH)) {
      const borde = 2 * Math.max(0, outlineMm || 0);
      const vacio = r.lines.every((ln) => !ln);
      out.pasaCorteMm = vacio ? 0 : pasaDelCorteMm(zone, t.w + borde, t.h + borde, cutW, cutH);
      out.pasaCorte = out.pasaCorteMm > 0;
    }
    return out;
  };
  const fitFor = (lines) => fitTextIntoBox({
    lines, boxWmm, boxHmm, minPt, maxPt, lineHeightFactor, measurePt,
  });

  if (motor === MOTOR_TEXTO) {
    const probar = (count) => {
      const lines = computeLines(text, count, measurePt, MOTOR_TEXTO);
      return revisar({ count, lines, fontSizePt: fitFor(lines).fontSizePt });
    };
    const fijo = ['1', '2', '3', '4'].indexOf(mode) + 1;
    if (fijo) return probar(fijo);
    const escritos = Math.min(MAX_RENGLONES, renglonesEscritos(text).length);
    const probados = [];
    for (let n = Math.max(2, escritos); n >= 2; n--) {
      const r = probar(n);
      if (escritos >= 2 && r.entra && r.fontSizePt >= LETRA_LEGIBLE_PT) return r;
      probados.push(r);
    }
    probados.push(probar(1));
    probados.sort((a, b) => (b.fontSizePt - a.fontSizePt)
      || (Number(b.entra) - Number(a.entra))
      || (Math.round(a.seSaleMm * 1000) - Math.round(b.seSaleMm * 1000))
      || (a.count - b.count));
    return probados[0];
  }

  if (mode === '1' || mode === '2') {
    const count = mode === '1' ? 1 : 2;
    const lines = computeLines(text, count, measurePt);
    return revisar({ count, lines, fontSizePt: fitFor(lines).fontSizePt });
  }

  // auto: candidatos 1 y 2 líneas.
  const cand = [1, 2].map((count) => {
    const lines = computeLines(text, count, measurePt);
    return { count, lines, fontSizePt: fitFor(lines).fontSizePt };
  });
  // Mayor fontSize primero; empate → menos líneas.
  cand.sort((a, b) => (b.fontSizePt - a.fontSizePt) || (a.count - b.count));
  return revisar(cand[0]);
}

// El recuadro del nombre ocupa TODA la zona dibujada. Devuelve {x,y,w,h,radius}.
export function zoneAsBox(zone) {
  const w = zone.w;
  const h = zone.h;
  return { x: zone.x, y: zone.y, w, h, radius: Math.min(w, h) * 0.2 };
}

// Recuadro que "abraza" el texto ya resuelto, centrado dentro de la zona. La zona
// dibujada por el usuario es el MÁXIMO; el recuadro se achica al ancho/alto real
// del nombre + el aire, sin pasarse de la zona. Devuelve {x,y,w,h,radius,rotation}.
// (El overlay dibuja el recuadro centrado en la zona, así que x/y son informativos;
// lo que importa para el dibujo es w/h/radius.)
export function hugBoxToText(zone, layout, padMm, measurePt, lineHeightFactor = 1.15, opts = {}) {
  if (!zone) return null;
  if (!layout || !measurePt || !Array.isArray(layout.lines) || layout.lines.length === 0) {
    return zoneAsBox(zone);
  }
  const p = Math.max(0, padMm || 0);
  // Por defecto el recuadro no se pasa de la zona; si se pide (letra agrandada)
  // el tope es el corte (opts.maxW/maxH).
  const capW = Number.isFinite(opts.maxW) ? opts.maxW : zone.w;
  const capH = Number.isFinite(opts.maxH) ? opts.maxH : zone.h;
  const { w: textWmm, h: textHmm } = medidaDelTexto(layout.lines, layout.fontSizePt, measurePt, lineHeightFactor);
  const w = Math.max(1, Math.min(capW, textWmm + 2 * p));
  const h = Math.max(1, Math.min(capH, textHmm + 2 * p));
  const cx = zone.x + zone.w / 2;
  const cy = zone.y + zone.h / 2;
  return { x: cx - w / 2, y: cy - h / 2, w, h, radius: Math.min(w, h) * 0.2, rotation: zone.rotation || 0 };
}

// Combina "abrazar el nombre" + escala de letra manual. `scale` 1 = Auto (la
// letra llena la zona dibujada). scale > 1 agranda la letra MÁS ALLÁ de la zona,
// topada para que no se pase del corte; scale < 1 la achica. Devuelve:
//   · drawLayout: el layout con la fuente escalada/topada,
//   · box: el recuadro que abraza la letra (tope = corte cuando se agranda),
//   · drawZone: la zona con el centro reubicado para que todo quede en el corte.
//   · pasaCorte / pasaCorteMm: si, ya con esa letra y en ese lugar, el texto se
//     pasa del borde de la etiqueta (se corta), y cuánto. Con esto se avisa.
export function resolveScaledOverlay({
  zone, layout, scale = 1, padMm = 0, cutW, cutH, measurePt, lineHeightFactor = 1.15, maxPt = 120, outlineMm = 0,
}) {
  if (!zone || !layout) {
    return { drawLayout: layout, box: zone ? zoneAsBox(zone) : null, drawZone: zone, pasaCorte: false, pasaCorteMm: 0 };
  }
  const s = scale > 0 ? scale : 1;
  let font = layout.fontSizePt * s;
  // Tope físico: la letra (con su aire) no puede pasar el borde del sticker.
  if (measurePt && Array.isArray(layout.lines) && layout.lines.length && Number.isFinite(cutW) && Number.isFinite(cutH)) {
    const maxW = Math.max(1, cutW - 2 * padMm - 2 * CUT_MARGIN_MM);
    const maxH = Math.max(1, cutH - 2 * padMm - 2 * CUT_MARGIN_MM);
    const cap = fitTextIntoBox({ lines: layout.lines, boxWmm: maxW, boxHmm: maxH, minPt: OVERLAY_MIN_PT, maxPt, lineHeightFactor, measurePt });
    font = Math.min(font, cap.fontSizePt);
  }
  font = Math.max(OVERLAY_MIN_PT, font);
  const drawLayout = { ...layout, fontSizePt: font };
  // Escala REALMENTE aplicada (tras el tope del sticker): el control −/+ se apoya
  // en esto para no acumular en el vacío una vez que la letra llegó al borde.
  const appliedScale = layout.fontSizePt > 0 ? font / layout.fontSizePt : 1;
  const useCut = s > 1 && Number.isFinite(cutW) && Number.isFinite(cutH);
  const box = hugBoxToText(zone, drawLayout, padMm, measurePt, lineHeightFactor, useCut ? { maxW: cutW, maxH: cutH } : {});
  let drawZone = zone;
  if (box && useCut) {
    // El recuadro puede ser más grande que la zona: recentramos para no salirnos.
    const cx = zone.x + zone.w / 2;
    const cy = zone.y + zone.h / 2;
    const { cx: ncx, cy: ncy } = clampCenterRotated(cx, cy, box.w, box.h, zone.rotation, cutW, cutH);
    drawZone = { ...zone, x: ncx - zone.w / 2, y: ncy - zone.h / 2 };
  }
  let pasaCorteMm = 0;
  if (measurePt && Array.isArray(layout.lines) && layout.lines.some(Boolean) && Number.isFinite(cutW) && Number.isFinite(cutH)) {
    const t = medidaDelTexto(layout.lines, font, measurePt, lineHeightFactor);
    const borde = 2 * Math.max(0, outlineMm || 0);
    pasaCorteMm = pasaDelCorteMm(drawZone, t.w + borde, t.h + borde, cutW, cutH);
  }
  return { drawLayout, box, drawZone, appliedScale, pasaCorte: pasaCorteMm > 0, pasaCorteMm };
}

// Aire efectivo dentro del recuadro = el aire pedido + el grosor del contorno,
// pero ACOTADO a una fracción del lado más chico de la zona. Así en el rótulo
// chico (zona muy baja) el margen no se come casi todo el alto y la letra crece.
export function effectivePad(basePadMm, outlineMm, zone) {
  const want = Math.max(0, basePadMm || 0) + Math.max(0, outlineMm || 0);
  const cap = 0.18 * Math.min(zone.w, zone.h);
  return Math.min(want, cap);
}

// Aire base del recuadro por tamaño. `boxPadMm` puede ser un objeto
// {grande,intermedio,chico} (nuevo) o un número (specs viejas / global). Default 0.8.
export const DEFAULT_BOX_PAD_MM = 0.8;
export function padForSize(boxPadMm, size) {
  if (boxPadMm && typeof boxPadMm === 'object') {
    return Number.isFinite(boxPadMm[size]) ? boxPadMm[size] : DEFAULT_BOX_PAD_MM;
  }
  return Number.isFinite(boxPadMm) ? boxPadMm : DEFAULT_BOX_PAD_MM;
}
