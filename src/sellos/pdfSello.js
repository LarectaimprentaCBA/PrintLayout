// EL PDF DE UN SELLO, PARA EL FABRICANTE.
//
// Recibe lo que resolvieron las reglas (armadoSello.js) y escribe un PDF con:
//   - la página del tamaño exacto del diseño,
//   - todo en negro puro (negro 100 %: `0 0 0 1 k`),
//   - el texto convertido a curvas (los contornos de cada letra, sin ninguna
//     tipografía adentro: el fabricante lo abre sin tenerla),
//   - el dibujo como trazos (los del SVG, sin pasarlo a imagen).
// Sale derecho. `espejado: true` lo da vuelta de izquierda a derecha, por si el
// fabricante lo pide.
//
// Las letras se ponen donde dicen las reglas: una detrás de otra según el avance de
// cada una, sin ajuste entre pares (kerning) ni ligaduras. Es lo mismo que miden las
// reglas, así que la tinta cae exactamente donde se calculó.

import { PDFDocument, PDFName } from 'pdf-lib';
import { leerMetricas } from './armadoSello.js';

export const MM_A_PT = 72 / 25.4;
const PROPORCION_IGUAL = 0.0003;

function fallo(codigo, mensaje) {
  const e = new Error(mensaje);
  e.codigo = codigo;
  return e;
}

/**
 * Abre un .ttf para dibujar sus letras. Devuelve `{ font, metricas }`: `metricas` es
 * lo que usan las reglas (leerMetricas) y `font` trae los contornos.
 */
export async function abrirTipografia(bytes) {
  const metricas = leerMetricas(bytes); // primero: da el motivo claro si no sirve
  let font;
  try {
    const m = await import('@pdf-lib/fontkit');
    font = (m.default || m).create(bytes);
  } catch (err) {
    throw fallo('TIPOGRAFIA_ILEGIBLE', `la tipografía no se puede abrir (${err.message})`);
  }
  return { font, metricas };
}

// Un punto de una curva o de una recta, para recorrer un contorno.
function puntosDe(contorno) {
  const out = []; let x = 0; let y = 0;
  for (const p of contorno) {
    if (p[0] === 'C') for (let i = 1; i <= 8; i++) {
      const t = i / 8; const s = 1 - t;
      out.push([s * s * s * x + 3 * s * s * t * p[1] + 3 * s * t * t * p[3] + t * t * t * p[5], s * s * s * y + 3 * s * s * t * p[2] + 3 * s * t * t * p[4] + t * t * t * p[6]]);
    } else if (p[0] !== 'Z') out.push([p[1], p[2]]);
    if (p[0] !== 'Z') { x = p[p.length - 2]; y = p[p.length - 1]; }
  }
  return out;
}
const areaDe = (l) => l.reduce((s, [x, y], i) => { const [a, b] = l[(i + 1) % l.length]; return s + (x * b - a * y) / 2; }, 0);
const cajaDe = (l) => [Math.min(...l.map((p) => p[0])), Math.min(...l.map((p) => p[1])), Math.max(...l.map((p) => p[0])), Math.max(...l.map((p) => p[1]))];
const adentro = ([x, y], l) => l.reduce((si, [ax, ay], i) => {
  const [bx, by] = l[(i + 1) % l.length];
  return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !si : si;
}, false);

// Hay letras hechas de partes que se pisan entre sí (la C y la cedilla de la Ç). Con la
// regla par-impar quedaría un agujerito ahí: cada parte, con sus huecos, va como trazo propio.
export function partesQueSePisan(pasos) {
  const contornos = [];
  for (const p of pasos) { if (p[0] === 'M') contornos.push([]); contornos[contornos.length - 1].push(p); }
  if (contornos.length < 2) return [pasos];
  const c = contornos.map((k) => { const l = puntosDe(k); return { k, l, area: areaDe(l), caja: cajaDe(l) }; });
  const mayor = c.reduce((a, b) => (Math.abs(b.area) > Math.abs(a.area) ? b : a));
  const llenos = c.filter((x) => x.area * mayor.area > 0);
  const huecos = c.filter((x) => x.area * mayor.area <= 0);
  const sePisan = llenos.some((a, i) => llenos.slice(i + 1).some((b) => a.caja[0] < b.caja[2] && b.caja[0] < a.caja[2] && a.caja[1] < b.caja[3] && b.caja[1] < a.caja[3]));
  if (!sePisan) return [pasos];
  const partes = new Map(llenos.map((x) => [x, [...x.k]]));
  for (const h of huecos) {
    const suyo = llenos.filter((x) => adentro(h.l[0], x.l)).sort((a, b) => Math.abs(a.area) - Math.abs(b.area))[0];
    if (!suyo) return [pasos]; // no se entiende cómo está hecha: queda como vino
    partes.get(suyo).push(...h.k);
  }
  return [...partes.values()];
}

// Los contornos de un texto, con la primera letra arrancando en (x, base) mm: una lista
// de pasos por letra (o por parte, si la letra tiene partes que se pisan). Cada letra va como trazo propio porque hay vecinas que se pisan
// ("TI" en Chewy): juntas en un trazo, el programa que lo relea con la regla par-impar
// dejaría un agujerito blanco donde se pisan.
function contornosDeTexto(tipografia, texto, x, base, esc) {
  const letras = [];
  let pluma = x;
  for (const letra of texto) {
    const pasos = [];
    const cp = letra.codePointAt(0);
    const medida = tipografia.metricas.glifo(cp);
    if (!medida) throw fallo('LETRA_QUE_FALTA', `la tipografía no tiene «${letra}»`);
    const g = tipografia.font.glyphForCodePoint(cp);
    if (g.advanceWidth !== medida[0]) throw fallo('TIPOGRAFIA_ILEGIBLE', `la tipografía da dos anchos distintos para «${letra}»`);
    let px = 0; let py = 0; // punto actual, para pasar las curvas de un punto de control a dos
    for (const { command, args } of g.path.commands) {
      const X = (v) => pluma + v * esc;
      const Y = (v) => base - v * esc;
      if (command === 'moveTo') { pasos.push(['M', X(args[0]), Y(args[1])]); [px, py] = args; }
      else if (command === 'lineTo') { pasos.push(['L', X(args[0]), Y(args[1])]); [px, py] = args; }
      else if (command === 'bezierCurveTo') {
        pasos.push(['C', X(args[0]), Y(args[1]), X(args[2]), Y(args[3]), X(args[4]), Y(args[5])]);
        px = args[4]; py = args[5];
      } else if (command === 'quadraticCurveTo') {
        const [qx, qy, ex, ey] = args;
        pasos.push(['C',
          X(px + (2 / 3) * (qx - px)), Y(py + (2 / 3) * (qy - py)),
          X(ex + (2 / 3) * (qx - ex)), Y(ey + (2 / 3) * (qy - ey)),
          X(ex), Y(ey)]);
        px = ex; py = ey;
      } else if (command === 'closePath') pasos.push(['Z']);
    }
    if (pasos.length) letras.push(...partesQueSePisan(pasos));
    pluma += medida[0] * esc;
  }
  return letras;
}

/**
 * Todo lo que se imprime de un sello, en trazos: `[{ pasos, pinta, regla?, grosor_mm?... }]`,
 * uno por letra (con `renglon`: el número de renglón) y los del dibujo,
 * en mm del diseño (origen arriba a la izquierda, Y hacia abajo). Es lo que va al PDF;
 * también sirve para mostrarlo en pantalla tal cual sale.
 *
 * @param {object} p
 * @param {object} p.armado       Resultado de armarSello (con `entra: true`).
 * @param {object} p.tipografia   Lo que devuelve abrirTipografia.
 * @param {object} [p.dibujo]     Lo que devuelve leerDibujoSvg (obligatorio si el armado lleva dibujo).
 */
export function trazosDelSello({ armado, tipografia, dibujo }) {
  if (!armado || !armado.entra) throw fallo('NO_ENTRA', 'este sello no entra: no hay nada para dibujar');
  const trazos = [];
  if (armado.dibujo) {
    if (!dibujo) throw fallo('DIBUJO_FALTA', 'el sello lleva dibujo y no llegó el dibujo');
    const ex = armado.dibujo.ancho / dibujo.ancho_mm;
    const ey = armado.dibujo.alto / dibujo.alto_mm;
    // Las medidas del armado vienen redondeadas: más que eso es otro dibujo, no se estira.
    if (!(Math.abs(ex / ey - 1) <= PROPORCION_IGUAL)) throw fallo('DIBUJO_DISTINTO', 'el dibujo no tiene la proporción del que se usó para armar el sello: no es el mismo');
    for (const t of dibujo.trazos) {
      const pasos = t.pasos.map((p) => {
        const q = [p[0]];
        for (let i = 1; i < p.length; i += 2) q.push(armado.dibujo.x + p[i] * ex, armado.dibujo.y + p[i + 1] * ey);
        return q;
      });
      trazos.push(t.pinta === 'linea'
        ? { ...t, pasos, grosor_mm: t.grosor_mm * Math.sqrt(ex * ey) }
        : { ...t, pasos });
    }
  }
  const upm = tipografia.metricas.unidadesPorEm;
  for (const [i, r] of armado.renglones.entries()) {
    const esc = (r.cuerpo_pt / MM_A_PT) / upm;
    const letras = contornosDeTexto(tipografia, r.texto, r.x, r.base_y, esc);
    if (r.puntos > 0) letras.push(...contornosDeTexto(tipografia, '.'.repeat(r.puntos), r.puntos_x, r.base_y, esc));
    for (const pasos of letras) trazos.push({ pasos, pinta: 'relleno', regla: 'nonzero', renglon: i });
  }
  return trazos;
}

// Un número para el PDF: hasta 4 decimales (una décima de micrón) y nunca con exponente.
function num(v) {
  if (!Number.isFinite(v)) throw fallo('PDF_MAL', 'apareció una medida que no es un número');
  const t = v.toFixed(4).replace(/\.?0+$/, '');
  return t === '-0' || t === '' ? '0' : t;
}

function camino(pasos) {
  let s = '';
  for (const p of pasos) {
    if (p[0] === 'M') s += `${num(p[1])} ${num(p[2])} m\n`;
    else if (p[0] === 'L') s += `${num(p[1])} ${num(p[2])} l\n`;
    else if (p[0] === 'C') s += `${num(p[1])} ${num(p[2])} ${num(p[3])} ${num(p[4])} ${num(p[5])} ${num(p[6])} c\n`;
    else if (p[0] === 'Z') s += 'h\n';
  }
  return s;
}

/**
 * El PDF del sello.
 * @param {object} p  Lo mismo que trazosDelSello, más:
 * @param {boolean} [p.espejado=false]  Dado vuelta de izquierda a derecha.
 * @param {string} [p.titulo]           Título del documento (el nombre del archivo).
 * @param {Date} [p.fecha]              Fecha que queda anotada adentro.
 * @returns {Promise<Uint8Array>}
 */
export async function pdfDelSello({ armado, tipografia, dibujo, espejado = false, titulo = 'Sello', fecha = new Date() }) {
  const trazos = trazosDelSello({ armado, tipografia, dibujo });
  const anchoPt = armado.ancho_mm * MM_A_PT;
  const altoPt = armado.alto_mm * MM_A_PT;

  // De acá en más se escribe en milímetros, con la Y hacia abajo.
  let s = 'q\n';
  s += espejado
    ? `${num(-MM_A_PT)} 0 0 ${num(-MM_A_PT)} ${num(anchoPt)} ${num(altoPt)} cm\n`
    : `${num(MM_A_PT)} 0 0 ${num(-MM_A_PT)} 0 ${num(altoPt)} cm\n`;
  s += '0 0 0 1 k\n0 0 0 1 K\n';
  for (const t of trazos) {
    if (t.pinta === 'linea') {
      s += `${num(t.grosor_mm)} w ${t.punta | 0} J ${t.union | 0} j ${num(t.inglete || 4)} M\n${camino(t.pasos)}S\n`;
    } else {
      s += `${camino(t.pasos)}${t.regla === 'evenodd' ? 'f*' : 'f'}\n`;
    }
  }
  s += 'Q\n';

  const doc = await PDFDocument.create();
  doc.setTitle(String(titulo));
  doc.setProducer('PrintLayout');
  doc.setCreator('PrintLayout');
  doc.setCreationDate(fecha);
  doc.setModificationDate(fecha);
  const pagina = doc.addPage([anchoPt, altoPt]);
  pagina.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(s)));
  pagina.node.set(PDFName.of('Resources'), doc.context.obj({})); // nada: ni tipografías ni imágenes
  // Sin "object streams": el formato clásico, que abre cualquier programa.
  return doc.save({ useObjectStreams: false });
}
