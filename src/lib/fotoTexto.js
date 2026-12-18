// TEXTO DEBAJO DE LA FOTO (Polaroid) — solo pedidos web (contrato §14.2 y §14.3).
//
// Cada foto del pedido puede traer `texto: { contenido, fuente }`. Se dibuja en la
// franja ancha de abajo del marco: una línea, centrada, gris oscuro, achicada hasta
// entrar. MISMOS números y mismo motor de ajuste que la vista previa de la web
// (la-recta-web-v2/src/features/fotos/ajusteTexto.ts), y el mismo archivo de letra.
//
// La letra sale como TRAZO (contornos), no como texto: no depende de que la letra
// esté instalada en ningún lado (Corel, impresora) y no puede salir con otra.
//
// Dónde viven los datos (viajan con el trabajo, también al guardarlo y reabrirlo):
//   image.textoFoto    = { contenido, fuente }
//   template.fotoTexto = { letras: { [fuente]: { familia, base64 } } }
// En el armado a mano no existe ninguno de los dos: no cambia nada.
//
// Regla dura: si algo no se puede dibujar se lanza un error con `code` y la plancha
// NO sale. Nunca con otra letra ni sin el texto.

import { frameForCell, templateHasFixedUp } from './photoFrame.js';
import { resolveSizeLayout } from '../rotulos/textLayout.js';
import { MM_TO_PT } from '../rotulos/vendor/fitText.js';
import { leerCmap, caracteresFaltantes, describirCaracter, quitarIgnorables } from '../vendor/tarjetas-motor/pdf/glifos.js';

export const COLOR_TEXTO_FOTO = '#3A3A3A';
export const AJUSTE_TEXTO_FOTO = { mode: '1', minPt: 3, maxPt: 120, lineHeightFactor: 1.15 };
export const MAX_TEXTO_FOTO = 30;

// Aire entre el texto y la foto (arriba) y la línea de corte (abajo).
const AIRE_MM = 3;
const ALTO_MINIMO_MM = 4;

const round1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
export const falloTexto = (code, message) => Object.assign(new Error(message), { code });

/**
 * Zona del texto en mm, desde la esquina de arriba a la izquierda del marco, o null.
 * Solo en plantillas con franja ancha abajo: el ancho de la foto y la franja menos
 * el aire. Es lo que se publica en planchas_catalogo.texto_*.
 */
export function zonaTextoPlancha(template) {
  if (!templateHasFixedUp(template)) return null;
  const f = frameForCell(template.celdas, template.cortes, 0);
  const wFoto = round1(template.celdas[0].w);
  const abajoFoto = f.top + round1(template.celdas[0].h);
  const h = round1(f.hmm - abajoFoto - 2 * AIRE_MM);
  if (h < ALTO_MINIMO_MM || !(wFoto > 0)) return null;
  return { x: f.left, y: round1(abajoFoto + AIRE_MM), w: wFoto, h };
}

/** Texto del pedido, limpio igual que en la web. null = la foto no lleva texto. */
export function limpiarTextoFoto(texto) {
  if (texto == null) return null;
  const { contenido: crudo, fuente } = typeof texto === 'object' ? texto : {};
  if (crudo == null) throw falloTexto('TEXTO_INVALIDO', 'el texto de una foto llegó sin contenido');
  if (typeof crudo !== 'string') throw falloTexto('TEXTO_INVALIDO', 'el texto de una foto no es válido');
  const contenido = quitarIgnorables(crudo.trim().normalize('NFC'));
  if (/[\n\r\u2028\u2029]/.test(crudo.trim())) throw falloTexto('TEXTO_INVALIDO', `el texto «${contenido}» trae más de una línea`);
  const limpio = contenido.replace(/\s+/g, ' ').trim();
  if (!limpio) return null;
  if ([...limpio].length > MAX_TEXTO_FOTO) throw falloTexto('TEXTO_INVALIDO', `el texto «${limpio}» pasa los ${MAX_TEXTO_FOTO} caracteres`);
  if (typeof fuente !== 'string' || !fuente) throw falloTexto('FUENTE_FALTA', `el texto «${limpio}» llegó sin letra elegida`);
  return { contenido: limpio, fuente };
}

// ---- La letra ----

// Centro vertical de la letra, como lo calcula el navegador para textBaseline
// "middle" (así lo dibuja la web): ascendente y descendente de la letra llevados a
// que sumen 1. Devuelve cuánto baja la línea de base desde el centro (× tamaño).
function bajadaDeLaBase(font) {
  const os2 = font['OS/2'];
  let a = Number(os2?.typoAscender); let d = -Number(os2?.typoDescender);
  if (!(a > 0 && a + d > 0)) { a = font.ascent; d = -font.descent; }
  return a > 0 && a + d > 0 ? (a - d) / (a + d) / 2 : 0.3;
}

/** Abre un archivo .ttf/.otf. Lanza FUENTE_ILEGIBLE si no se puede leer. */
export async function abrirLetra(bytes, nombre = '') {
  try {
    const m = await import('@pdf-lib/fontkit');
    const font = (m.default || m).create(bytes);
    const cmap = leerCmap(bytes);
    const memo = new Map();
    const armar = (texto) => {
      let r = memo.get(texto);
      if (!r) {
        const run = font.layout(texto);
        r = { run, ancho: run.positions.reduce((s, p) => s + p.xAdvance, 0) / font.unitsPerEm };
        memo.set(texto, r);
      }
      return r;
    };
    armar('a');
    return { font, cmap, armar, base: bajadaDeLaBase(font), medirPt: (t, pt) => armar(t).ancho * pt };
  } catch (err) {
    throw falloTexto('FUENTE_ILEGIBLE', `la letra "${nombre}" no se puede leer (${err.message})`);
  }
}

const abiertas = new Map(); // base64 → Promise<letra>
export function base64ABytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
/** La letra `id` guardada en la plantilla del trabajo (se abre una sola vez). */
export function letraDePlantilla(template, id) {
  const g = template?.fotoTexto?.letras?.[id];
  if (!g?.base64) return Promise.reject(falloTexto('FUENTE_FALTA', `este trabajo no trae la letra "${id}"`));
  if (!abiertas.has(g.base64)) {
    const pr = abrirLetra(base64ABytes(g.base64), g.familia || id);
    pr.catch(() => abiertas.delete(g.base64));
    abiertas.set(g.base64, pr);
  }
  return abiertas.get(g.base64);
}

// ---- Dónde cae y cómo se dibuja ----

// Marco de una celda como márgenes alrededor de la foto: [arriba, derecha, abajo, izquierda].
const margenes = (f, c) => [f.top, f.wmm - f.left - c.w, f.hmm - f.top - c.h, f.left];

/**
 * Lugar del texto de UNA celda, en mm de la hoja: centro de la zona, giro (0, 90,
 * 180 o 270, horario) y el marco. El giro sale de para qué lado quedó la franja
 * ancha en esa celda respecto de la primera. Lanza SIN_ZONA_TEXTO si no hay lugar.
 */
export function lugarDelTexto(template, cell, celdas, cortes) {
  const zona = zonaTextoPlancha(template);
  const sinZona = () => falloTexto('SIN_ZONA_TEXTO', `la plantilla "${template?.name || ''}" no tiene lugar para el texto debajo de la foto`);
  if (!zona) throw sinZona();
  const f0 = frameForCell(template.celdas, template.cortes, 0);
  const f = frameForCell(celdas, cortes, celdas.indexOf(cell));
  if (f.wmm === null) throw sinZona();
  const m0 = margenes(f0, template.celdas[0]);
  const m = margenes(f, cell);
  // k cuartos de giro horario: lo que estaba arriba pasa a la derecha, etc.
  const k = [0, 1, 2, 3].find((q) => {
    const [w, h] = q % 2 ? [f.hmm, f.wmm] : [f.wmm, f.hmm];
    return Math.abs(w - f0.wmm) <= 1 && Math.abs(h - f0.hmm) <= 1
      && m0.every((v, i) => Math.abs(m[(i + q) % 4] - v) <= 1);
  });
  if (k === undefined) throw sinZona();
  // Centro de la zona medido desde el centro del marco, girado con la celda.
  let dx = zona.x + zona.w / 2 - f0.wmm / 2;
  let dy = zona.y + zona.h / 2 - f0.hmm / 2;
  for (let i = 0; i < k; i++) [dx, dy] = [-dy, dx];
  return {
    zona,
    giro: k * 90,
    cx: f.minX + f.wmm / 2 + dx,
    cy: f.minY + f.hmm / 2 + dy,
    marco: { x: f.minX, y: f.minY, w: f.wmm, h: f.hmm },
  };
}

/**
 * Dibuja el texto. Devuelve { d, fontSizePt, caja }: `d` es un path SVG en mm de la
 * hoja (Y hacia abajo) y `caja` lo que ocupa la tinta. Lanza CARACTER_FALTA si la
 * letra no tiene algún carácter y TEXTO_FUERA si la tinta llega a la línea de corte.
 */
export function trazoDelTexto(texto, letra, lugar, nombre = texto.fuente) {
  const { contenido } = texto;
  const faltan = caracteresFaltantes(contenido, letra.cmap);
  if (faltan.length) {
    throw falloTexto('CARACTER_FALTA', `la letra "${nombre}" no tiene ${faltan.map(describirCaracter).join(', ')} (texto «${contenido}»)`);
  }
  const { zona, giro, cx, cy, marco } = lugar;
  const { fontSizePt } = resolveSizeLayout({
    ...AJUSTE_TEXTO_FOTO, text: contenido, boxWmm: zona.w, boxHmm: zona.h, measurePt: letra.medirPt,
  });
  const mm = fontSizePt / MM_TO_PT;
  const esc = mm / letra.font.unitsPerEm;
  const { run, ancho } = letra.armar(contenido);

  const [cos, sin] = [[1, 0], [0, 1], [-1, 0], [0, -1]][giro / 90];
  const caja = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const punto = (px, py) => { // px, py: mm desde el centro de la zona, sin girar
    const x = cx + px * cos - py * sin;
    const y = cy + px * sin + py * cos;
    caja.x0 = Math.min(caja.x0, x); caja.x1 = Math.max(caja.x1, x);
    caja.y0 = Math.min(caja.y0, y); caja.y1 = Math.max(caja.y1, y);
    return `${x.toFixed(4)} ${y.toFixed(4)}`;
  };
  const LETRA = { moveTo: 'M', lineTo: 'L', quadraticCurveTo: 'Q', bezierCurveTo: 'C', closePath: 'Z' };
  const base = letra.base * mm;
  let d = '';
  let pluma = 0; // avance, en unidades de la letra
  run.glyphs.forEach((g, i) => {
    const p = run.positions[i];
    for (const { command, args } of g.path.commands) {
      d += LETRA[command];
      const pts = [];
      for (let a = 0; a < args.length; a += 2) {
        pts.push(punto(
          -ancho * mm / 2 + (pluma + (p.xOffset || 0) + args[a]) * esc,
          base - ((p.yOffset || 0) + args[a + 1]) * esc,
        ));
      }
      d += pts.join(' ');
    }
    pluma += p.xAdvance;
  });
  if (d && (caja.x0 < marco.x || caja.y0 < marco.y || caja.x1 > marco.x + marco.w || caja.y1 > marco.y + marco.h)) {
    throw falloTexto('TEXTO_FUERA', `el texto «${contenido}» con la letra "${nombre}" llega a la línea de corte`);
  }
  return { d, fontSizePt, caja };
}

/** ¿Esta imagen trae un texto que esta plantilla puede dibujar? (pegar entre trabajos) */
export function puedeLlevarTexto(template, image) {
  return !!image?.textoFoto && !!template?.fotoTexto?.letras?.[image.textoFoto.fuente] && !!zonaTextoPlancha(template);
}

/**
 * Los trazos de UNA hoja: [{ i, d }] (i = celda). Mismo resultado en pantalla y PDF.
 */
export async function trazosDeHoja({ template, cells, cortes, assignments, offset = 0, imageMap }) {
  const out = [];
  for (let i = 0; i < cells.length; i++) {
    const texto = imageMap.get(assignments?.[offset + i])?.textoFoto;
    if (!texto) continue;
    const letra = await letraDePlantilla(template, texto.fuente);
    const nombre = template.fotoTexto.letras[texto.fuente].familia || texto.fuente;
    const { d } = trazoDelTexto(texto, letra, lugarDelTexto(template, cells[i], cells, cortes), nombre);
    if (d) out.push({ i, d });
  }
  return out;
}

/**
 * Pedido web: revisa los textos de las fotos de UNA plancha y deja las letras en la
 * plantilla del trabajo. Prueba a dibujar cada texto en cada celda: si algo no se
 * puede, lanza (con `code`) y la plancha no se arma.
 *   leerLetra(id) → { ok, bytes, familia } | { ok: false, code, error }
 * Devuelve los textos limpios, uno por foto (null = sin texto).
 */
export async function prepararTextos(template, fotos, leerLetra) {
  const textos = fotos.map((f) => limpiarTextoFoto(f.texto));
  const ids = [...new Set(textos.filter(Boolean).map((t) => t.fuente))];
  if (!ids.length) return textos;
  const lugares = template.celdas.map((c) => lugarDelTexto(template, c, template.celdas, template.cortes));
  const letras = {};
  for (const id of ids) {
    const r = await leerLetra(id);
    if (!r?.ok) throw falloTexto(r?.code || 'FUENTE_DESCARGA', r?.error || `no se pudo traer la letra "${id}"`);
    const bytes = new Uint8Array(r.bytes);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    letras[id] = { familia: r.familia || id, base64: btoa(bin) };
  }
  template.fotoTexto = { letras };
  for (const t of textos) {
    if (!t) continue;
    const letra = await letraDePlantilla(template, t.fuente);
    for (const l of lugares) trazoDelTexto(t, letra, l, letras[t.fuente].familia);
  }
  return textos;
}
