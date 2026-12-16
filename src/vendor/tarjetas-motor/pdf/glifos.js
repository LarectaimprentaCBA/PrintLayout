// QUÉ CARACTERES PUEDE IMPRIMIR UNA FUENTE.
//
// Misma regla que usa pdf-lib/fontkit al dibujar: la tabla `cmap` de la fuente, eligiendo
// la subtabla Unicode en el mismo orden de preferencia que fontkit (CmapProcessor). Un
// carácter "se imprime" si esa tabla le asigna un glifo distinto de 0 (.notdef).
//
// Puro JS, sin dependencias ni DOM: lo usa el MOTOR (modo estricto, error CARACTER) y el
// EDITOR (aviso al cliente mientras escribe + vista previa igual a lo impreso). Así los
// dos dicen exactamente lo mismo. Un test compara este lector contra fontkit con todas
// las fuentes del catálogo.

import { applyTextTransform } from './textOps.js';

// --- lector de cmap -------------------------------------------------------------------

// Orden de fontkit (CmapProcessor): primero las de 32 bits, después las de 16.
const PREFERENCIA = [[3, 10], [0, 6], [0, 4], [3, 1], [0, 3], [0, 2], [0, 1], [0, 0]];

function aU8(bytes) {
  if (bytes instanceof Uint8Array) return bytes;
  if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
  if (ArrayBuffer.isView(bytes)) return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  throw new Error('leerCmap: se esperaban bytes (Uint8Array/ArrayBuffer).');
}

function tag(dv, off) {
  return String.fromCharCode(dv.getUint8(off), dv.getUint8(off + 1), dv.getUint8(off + 2), dv.getUint8(off + 3));
}

// Devuelve (cp) => glyphId, igual que CmapProcessor.lookup de fontkit para el formato dado.
function crearLookup(dv, off) {
  const formato = dv.getUint16(off);
  const u16 = (o) => (o >= 0 && o + 2 <= dv.byteLength ? dv.getUint16(o) : 0);
  if (formato === 0) {
    return (cp) => (cp >= 0 && cp < 256 ? dv.getUint8(off + 6 + cp) : 0);
  }
  if (formato === 4) {
    const segCount = dv.getUint16(off + 6) / 2;
    const ends = off + 14;
    const starts = ends + segCount * 2 + 2;
    const deltas = starts + segCount * 2;
    const rangos = deltas + segCount * 2;
    return (cp) => {
      let min = 0;
      let max = segCount - 1;
      while (min <= max) {
        const mid = (min + max) >> 1;
        const start = dv.getUint16(starts + mid * 2);
        if (cp < start) { max = mid - 1; continue; }
        if (cp > dv.getUint16(ends + mid * 2)) { min = mid + 1; continue; }
        const delta = dv.getUint16(deltas + mid * 2);
        const rangeOffset = dv.getUint16(rangos + mid * 2);
        if (rangeOffset === 0) return (cp + delta) & 0xffff;
        const g = u16(rangos + mid * 2 + rangeOffset + (cp - start) * 2);
        return g === 0 ? 0 : (g + delta) & 0xffff;
      }
      return 0;
    };
  }
  if (formato === 6) {
    const first = dv.getUint16(off + 6);
    const n = dv.getUint16(off + 8);
    return (cp) => {
      const i = cp - first;
      return i >= 0 && i < n ? dv.getUint16(off + 10 + i * 2) : 0;
    };
  }
  if (formato === 10) {
    const first = dv.getUint32(off + 12);
    const n = dv.getUint32(off + 16);
    return (cp) => {
      const i = cp - first;
      return i >= 0 && i < n ? dv.getUint16(off + 20 + i * 2) : 0;
    };
  }
  if (formato === 12 || formato === 13) {
    const nGroups = dv.getUint32(off + 12);
    const grupos = off + 16;
    return (cp) => {
      let min = 0;
      let max = nGroups - 1;
      while (min <= max) {
        const mid = (min + max) >> 1;
        const g = grupos + mid * 12;
        const ini = dv.getUint32(g);
        if (cp < ini) { max = mid - 1; continue; }
        if (cp > dv.getUint32(g + 4)) { min = mid + 1; continue; }
        const glifo = dv.getUint32(g + 8);
        return formato === 12 ? glifo + (cp - ini) : glifo;
      }
      return 0;
    };
  }
  throw new Error(`La fuente usa un cmap de formato ${formato}, que no se puede leer.`);
}

/**
 * Lee la tabla cmap de una fuente TTF/OTF.
 * @param {Uint8Array|ArrayBuffer} bytes  el archivo de la fuente.
 * @returns {{ tiene: (codePoint: number) => boolean }}
 */
export function leerCmap(bytes) {
  const u8 = aU8(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.byteLength < 12) throw new Error('Los bytes no son una fuente.');
  let base = 0;
  if (tag(dv, 0) === 'ttcf') base = dv.getUint32(12); // colección: la primera fuente
  const numTables = dv.getUint16(base + 4);
  let cmapOff = -1;
  for (let i = 0; i < numTables; i++) {
    const rec = base + 12 + i * 16;
    if (rec + 16 > dv.byteLength) break;
    if (tag(dv, rec) === 'cmap') { cmapOff = dv.getUint32(rec + 8); break; }
  }
  if (cmapOff < 0) throw new Error('La fuente no tiene tabla cmap.');
  const n = dv.getUint16(cmapOff + 2);
  const subtablas = [];
  for (let i = 0; i < n; i++) {
    const r = cmapOff + 4 + i * 8;
    subtablas.push({ p: dv.getUint16(r), e: dv.getUint16(r + 2), off: cmapOff + dv.getUint32(r + 4) });
  }
  let elegida = null;
  for (const [p, e] of PREFERENCIA) {
    elegida = subtablas.find((s) => s.p === p && s.e === e);
    if (elegida) break;
  }
  if (!elegida) throw new Error('La fuente no tiene un cmap Unicode.');
  const lookup = crearLookup(dv, elegida.off);
  const memo = new Map();
  return {
    tiene(cp) {
      let r = memo.get(cp);
      if (r === undefined) { r = lookup(cp) !== 0; memo.set(cp, r); }
      return r;
    },
  };
}

// --- caracteres invisibles ------------------------------------------------------------

// Caracteres invisibles (Default_Ignorable_Code_Point de Unicode + \r): el navegador no
// los dibuja, así que el motor tampoco. No cuentan como "faltantes" y se sacan siempre
// antes de dibujar (si no, una fuente sin glifo los imprimiría como un cuadradito y una
// que sí lo tiene, como el guion blando, como un guion visible).
const IGNORABLES = [
  [0x0d, 0x0d], [0xad, 0xad], [0x34f, 0x34f], [0x61c, 0x61c], [0x115f, 0x1160],
  [0x17b4, 0x17b5], [0x180b, 0x180f], [0x200b, 0x200f], [0x202a, 0x202e],
  [0x2060, 0x206f], [0x3164, 0x3164], [0xfe00, 0xfe0f], [0xfeff, 0xfeff],
  [0xffa0, 0xffa0], [0xfff0, 0xfff8], [0x1bca0, 0x1bca3], [0x1d173, 0x1d17a],
  [0xe0000, 0xe0fff],
];

export function esIgnorable(cp) {
  for (const [a, b] of IGNORABLES) if (cp >= a && cp <= b) return true;
  return false;
}

export function quitarIgnorables(texto) {
  if (!texto) return texto;
  let out = '';
  for (const ch of texto) if (!esIgnorable(ch.codePointAt(0))) out += ch;
  return out;
}

// --- revisar textos ----------------------------------------------------------------

/**
 * Caracteres de `texto` que la fuente no puede imprimir (sin repetir, en orden de
 * aparición). No cuenta los saltos de línea ni los invisibles.
 */
export function caracteresFaltantes(texto, cmap) {
  const out = [];
  if (!texto || !cmap) return out;
  for (const ch of String(texto)) {
    const cp = ch.codePointAt(0);
    if (cp === 0x0a || esIgnorable(cp) || cmap.tiene(cp)) continue;
    if (!out.includes(ch)) out.push(ch);
  }
  return out;
}

// "😀 (U+1F600)": el símbolo y su código, para mensajes que se puedan leer aunque la
// consola no muestre el símbolo.
export function describirCaracter(ch) {
  const cp = ch.codePointAt(0);
  return `${ch} (U+${cp.toString(16).toUpperCase().padStart(4, '0')})`;
}

const TEXTO = new Set(['text', 'textBlock']);

function camposDe(seccion) {
  return seccion && Array.isArray(seccion.fields) ? seccion.fields : [];
}

/**
 * Todos los textos que se van a imprimir, ya transformados (mayúsculas, etc.), con la
 * fuente con la que se dibujan. Frente + dorso. Mismo criterio que pdfExport:
 * el `value` literal del campo gana sobre values[id]; los vacíos no se imprimen.
 * @returns {Array<{ lado: 'frente'|'dorso', campo: string, linea: string|null,
 *                    etiqueta: string, fuente: string, texto: string, transform?: string }>}
 */
export function textosAImprimir(plantilla, values = {}, fontOverrides = {}) {
  const out = [];
  const lados = [['frente', camposDe(plantilla)], ['dorso', camposDe(plantilla && plantilla.back)]];
  for (const [lado, campos] of lados) {
    for (const f of campos) {
      if (!TEXTO.has(f.type)) continue;
      const fuente = (fontOverrides && fontOverrides[f.id]) || f.defaultFont;
      const etiquetaCampo = f.label || f.id;
      if (f.type === 'text') {
        const fuenteTexto = typeof f.value === 'string' ? f.value : values && values[f.id];
        if (!fuenteTexto) continue;
        const texto = String(fuenteTexto).split('\n').map((ln) => applyTextTransform(ln, f.transform)).join('\n');
        out.push({ lado, campo: f.id, linea: null, etiqueta: etiquetaCampo, fuente, texto, transform: f.transform });
      } else {
        const vals = (values && values[f.id]) || {};
        for (const ln of Array.isArray(f.lines) ? f.lines : []) {
          const v = vals[ln.id];
          if (!v) continue;
          out.push({
            lado, campo: f.id, linea: ln.id,
            etiqueta: `${etiquetaCampo} · ${ln.label || ln.placeholder || ln.id}`,
            fuente, texto: applyTextTransform(String(v), f.transform), transform: f.transform,
          });
        }
      }
    }
  }
  return out;
}

/**
 * Qué textos tienen caracteres que su fuente no puede imprimir.
 * @param {object} plantilla
 * @param {object} values
 * @param {Object<string, {tiene: Function}>} cmaps  { [fontId]: leerCmap(bytes) }. Una
 *        fuente que no está en el mapa no se revisa (no se sabe).
 * @returns {Array<{ lado, campo, linea, etiqueta, fuente, caracteres: string[] }>}
 */
export function revisarCaracteres(plantilla, values, cmaps, fontOverrides = {}) {
  const out = [];
  for (const t of textosAImprimir(plantilla, values, fontOverrides)) {
    const cmap = cmaps && cmaps[t.fuente];
    if (!cmap) continue;
    const caracteres = caracteresFaltantes(t.texto, cmap);
    if (caracteres.length) {
      out.push({ lado: t.lado, campo: t.campo, linea: t.linea, etiqueta: t.etiqueta, fuente: t.fuente, caracteres });
    }
  }
  return out;
}

/**
 * El texto sin los caracteres que no se imprimen con esa fuente (ni los invisibles).
 * Respeta los saltos de línea. `transform` es el del campo: se revisa cómo queda cada
 * carácter ya transformado (ej. una minúscula cuya mayúscula la fuente no tiene).
 */
export function quitarFaltantes(texto, cmap, transform) {
  if (!texto || !cmap) return texto;
  let out = '';
  for (const ch of String(texto)) {
    const cp = ch.codePointAt(0);
    if (cp === 0x0a) { out += ch; continue; }
    if (esIgnorable(cp)) continue;
    // Cómo puede salir impreso este carácter: tal cual, o transformado. Con
    // `capitalize` puede quedar igual o en mayúscula según dónde esté.
    const formas = transform === 'capitalize'
      ? [ch, applyTextTransform(ch, 'uppercase')]
      : [transform ? applyTextTransform(ch, transform) : ch];
    if (formas.every((f) => caracteresFaltantes(f, cmap).length === 0)) out += ch;
  }
  return out;
}

/**
 * Saca de la plantilla y de los values los caracteres que no se imprimen. No muta nada.
 * @returns {{ plantilla: object, values: object, cambio: boolean }}
 *   `plantilla` es el mismo objeto si no hubo que tocar textos literales.
 */
export function limpiarNoImprimibles(plantilla, values, cmaps, fontOverrides = {}) {
  const problemas = revisarCaracteres(plantilla, values, cmaps, fontOverrides);
  if (problemas.length === 0) return { plantilla, values, cambio: false };
  let nuevaPlantilla = plantilla;
  const nuevosValues = { ...(values || {}) };
  const tocar = new Set(problemas.map((p) => `${p.lado}|${p.campo}|${p.linea ?? ''}`));

  const limpiarCampos = (campos, lado) => campos.map((f) => {
    if (!TEXTO.has(f.type)) return f;
    const cmap = cmaps[(fontOverrides && fontOverrides[f.id]) || f.defaultFont];
    if (!cmap) return f;
    if (f.type === 'text') {
      if (!tocar.has(`${lado}|${f.id}|`)) return f;
      if (typeof f.value === 'string') return { ...f, value: quitarFaltantes(f.value, cmap, f.transform) };
      nuevosValues[f.id] = quitarFaltantes(String(nuevosValues[f.id] ?? ''), cmap, f.transform);
      return f;
    }
    for (const ln of Array.isArray(f.lines) ? f.lines : []) {
      if (!tocar.has(`${lado}|${f.id}|${ln.id}`)) continue;
      const bloque = { ...(nuevosValues[f.id] || {}) };
      bloque[ln.id] = quitarFaltantes(String(bloque[ln.id] ?? ''), cmap, f.transform);
      nuevosValues[f.id] = bloque;
    }
    return f;
  });

  const frente = limpiarCampos(camposDe(plantilla), 'frente');
  const dorso = plantilla.back ? limpiarCampos(camposDe(plantilla.back), 'dorso') : null;
  const cambioFrente = frente.some((f, i) => f !== camposDe(plantilla)[i]);
  const cambioDorso = dorso && dorso.some((f, i) => f !== camposDe(plantilla.back)[i]);
  if (cambioFrente || cambioDorso) {
    nuevaPlantilla = { ...plantilla };
    if (cambioFrente) nuevaPlantilla.fields = frente;
    if (cambioDorso) nuevaPlantilla.back = { ...plantilla.back, fields: dorso };
  }
  return { plantilla: nuevaPlantilla, values: nuevosValues, cambio: true };
}
