// SELLOS ESCOLARES, entrega 1, punto 2: el PDF para el fabricante (src/sellos/pdfSello.js)
// y el lector de dibujos (src/sellos/svgDibujo.js).
//   A) el lector de SVG
//   B) el PDF por dentro: página exacta, sin imágenes ni tipografías, todo negro puro
//   C) lo que se ve: cada trazo donde dicen las reglas; espejado apagado por defecto
//   D) lo mismo leído por otro programa (pdf.js y, si está, Ghostscript)
//   E) los dibujos del fabricante, si la carpeta está en esta PC (sólo se leen)
// Correr: node src/lib/__tests__/sellosPdf.test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import * as R from '../../sellos/armadoSello.js';
import * as D from '../../sellos/svgDibujo.js';
import * as P from '../../sellos/pdfSello.js';

const require = createRequire(import.meta.url);
let oks = 0; let fallas = 0;
const ok = (c, m) => { if (c) oks += 1; else { fallas += 1; console.log('  FALLA ' + m); } };
const cerca = (a, b, t = 0.01) => Math.abs(a - b) <= t;
const lanza = (f) => { try { f(); return null; } catch (e) { return e; } };
const ruta = (rel) => fileURLToPath(new URL(rel, import.meta.url));

const svg = (cuerpo, extra = 'width="20mm" height="10mm" viewBox="0 0 200 100"') => `<?xml version="1.0"?>\n<!-- prueba -->\n<svg xmlns="http://www.w3.org/2000/svg" ${extra}>${cuerpo}</svg>`;
const caja = (s) => D.cajaDelDibujo(D.leerDibujoSvg(s));
const esCaja = (c, x0, y0, x1, y1, t = 0.02) => cerca(c.x0, x0, t) && cerca(c.y0, y0, t) && cerca(c.x1, x1, t) && cerca(c.y1, y1, t);

console.log('A. El lector de dibujos');
{
  let d = D.leerDibujoSvg(svg('<path fill="#000" fill-rule="evenodd" d="M10 10L190 10L190 90L10 90Z"/>'));
  ok(d.ancho_mm === 20 && d.alto_mm === 10 && d.trazos.length === 1 && d.trazos[0].regla === 'evenodd', 'medida en mm y regla de relleno');
  ok(esCaja(D.cajaDelDibujo(d), 1, 1, 19, 9), 'las coordenadas quedan en mm');
  ok(esCaja(caja(svg('<path d="m10,10 180 0v80h-180z"/>')), 1, 1, 19, 9), 'órdenes relativas, pegadas y líneas implícitas');
  ok(esCaja(caja(svg('<path d="M100 10A40 40 0 1 1 99.99 10Z"/>')), 6, 1, 14, 9), 'arcos');
  ok(esCaja(caja(svg('<path d="M60 50a40 40 0 0180 0 40 40 0 01-80 0"/>')), 6, 1, 14, 9), 'arcos con las banderas pegadas');
  ok(esCaja(D.cajaDelDibujo({ trazos: [{ pasos: D.leerTrazo('M10-5.5.5.5-1e1 2'), pinta: 'relleno' }] }), -10, -5.5, 10, 2), 'números pegados y con exponente');
  ok(esCaja(caja(svg('<circle cx="100" cy="50" r="40"/>')), 6, 1, 14, 9), 'círculo');
  ok(esCaja(caja(svg('<rect x="10" y="10" width="180" height="80" rx="10"/><ellipse cx="100" cy="50" rx="20" ry="10"/><polygon points="20,20 30,20 30,30"/>')), 1, 1, 19, 9), 'rectángulo, elipse y polígono');
  ok(esCaja(caja(svg('<g transform="translate(100 50) rotate(90) scale(0.5)"><rect x="-80" y="-20" width="160" height="40"/></g>')), 9, 1, 11, 9), 'transformaciones encadenadas');
  ok(esCaja(caja(svg('<rect width="100" height="100"/>', 'width="20mm" height="20mm" viewBox="0 0 200 100"')), 0, 5, 10, 15), 'si la caja no tiene la misma proporción, entra entero y centrado');
  ok(cerca(D.leerDibujoSvg(svg('<rect width="9" height="9"/>', 'width="96" height="48"')).ancho_mm, 25.4), 'medida en píxeles');
  const curva = D.leerTrazo('M0 0Q10 20 20 0T40 0');
  ok(curva.length === 3 && cerca(curva[1][1], 20 / 3) && cerca(curva[1][2], 40 / 3) && cerca(curva[2][2], -40 / 3), 'curvas Q y T pasadas a C sin perder forma');
  d = D.leerDibujoSvg(svg('<style>.a{fill:none;stroke:#000;stroke-width:4}</style><path class="a" d="M10 50H190"/>'));
  ok(d.trazos[0].pinta === 'linea' && cerca(d.trazos[0].grosor_mm, 0.4), 'líneas con grosor, por estilo');
  d = D.leerDibujoSvg(svg('<path fill="#c00" d="M0 0H50V50Z"/><path fill="none" d="M0 0H200V100Z"/><g display="none"><rect width="9" height="9"/></g>'));
  ok(d.trazos.length === 1 && d.avisos.length === 1, 'un color pasa a negro con aviso; lo invisible no se dibuja');
  ok(D.leerDibujoSvg(svg('<defs><linearGradient id="g"/><clipPath id="c"><rect/></clipPath></defs><rect width="9" height="9"/>')).trazos.length === 1, 'definiciones que nadie usa no molestan');
  const no = { imagen: '<image href="data:,"/>', texto: '<text>Hola</text>', degradado: '<rect width="9" height="9" fill="url(#g)"/>', recorte: '<g clip-path="url(#c)"><rect width="9" height="9"/></g>', blanco: '<rect width="9" height="9"/><rect width="5" height="5" fill="white"/>', vacio: '<g/>', copia: '<use href="#a"/>' };
  for (const [k, v] of Object.entries(no)) { const e = lanza(() => D.leerDibujoSvg(svg(k === 'vacio' ? v : v + '<rect width="9" height="9"/>'))); ok(e?.codigo === 'DIBUJO_NO_SIRVE' && e.message.length > 15, `se rechaza con motivo: ${k}`); }
  // Estilos: etiqueta, #id, clase, juntas, y quién manda.
  const trazo = (css, a = '') => D.leerDibujoSvg(svg(`<style>${css}</style><path id="p" ${a} d="M10 10H190V90H10Z"/><rect width="1" height="1"/>`)).trazos.filter((t) => t.pasos[0][1] === 1);
  const linea = (t) => t.length === 1 && t[0].pinta === 'linea';
  ok(linea(trazo('path{fill:none;stroke:#000}')) && linea(trazo('#p{fill:none;stroke:#000}')) && linea(trazo('path.a, g{fill:none;stroke:#000}', 'class="a"')), 'estilos por etiqueta, por #id y juntas');
  ok(linea(trazo('.a{fill:none;stroke:#000}', 'class="a" fill="#000" stroke="none"')), 'la clase le gana al atributo');
  ok(linea(trazo('#p{fill:none;stroke:#000}.a{fill:#000}path{stroke:none}', 'class="a"')), 'el #id le gana a la clase y la clase a la etiqueta, en cualquier orden');
  ok(linea(trazo('.a{fill:#000}', 'class="a" style="fill:none;stroke:#000"')) && trazo('.a{fill:#000!important}', 'class="a" style="fill:none"')[0].pinta === 'relleno', 'style="" le gana a todo, menos a !important');
  ok(D.leerDibujoSvg(svg('<path class="z" d="M0 0H9V9Z"/><rect width="9" height="9"/><style>/* x */.z{display:none}</style>')).trazos.length === 1, 'un estilo escrito al final también vale');
  ok(D.leerDibujoSvg(svg('<style>@font-face{font-family:x}g text > a{font-size:3px}</style><rect width="9" height="9"/>')).trazos.length === 1, 'lo que no toca el dibujo no molesta');
  // Lo invisible no se imprime.
  const quedan = (c) => D.leerDibujoSvg(svg(`${c}<rect width="9" height="9"/>`)).trazos.length - 1;
  const R9 = 'width="5" height="5"';
  for (const [k, c] of Object.entries({ opacity: `<rect ${R9} opacity="0"/>`, grupo: `<g opacity="0"><g opacity="1"><rect ${R9}/></g></g>`, estilo: `<rect ${R9} style="fill-opacity:0%"/>`, 'color sin alfa': `<rect ${R9} fill="rgba(0,0,0,0)"/>`, '#00000000': `<rect ${R9} fill="#00000000"/>`, oculto: `<g display="none"><rect display="inline" ${R9}/></g>`, 'blanco invisible': `<rect ${R9} fill="#fff" opacity="0"/>`, afuera: `<rect x="300" ${R9}/>`, 'línea de grosor 0': `<path fill="none" stroke="#000" stroke-width="0" d="M0 0H9"/>` })) ok(quedan(c) === 0, `no se imprime: ${k}`);
  ok(quedan(`<g visibility="hidden"><rect visibility="visible" ${R9}/></g>`) === 1 && quedan(`<rect ${R9} fill="none" stroke="#000" stroke-opacity="1"/>`) === 1, 'y lo que se ve, sí');
  const gris = D.leerDibujoSvg(svg(`<rect ${R9} opacity=".5"/>`)); ok(gris.trazos.length === 1 && gris.avisos.length === 1, 'medio transparente: pasa a negro con aviso, como un color');
  for (const c of ['rgba(255,255,255,1)', 'rgb(100% 100% 100% / 1)', '#ffffffff', '#FFFF', 'ivory', 'WhiteSmoke', 'hsl(0, 0%, 100%)', 'hsla(40,100%,97%,1)']) { const e = lanza(() => quedan(`<rect ${R9} fill="${c}"/>`)); ok(e?.codigo === 'DIBUJO_NO_SIRVE' && /blanco/.test(e.message), `es blanco: ${c}`); }
  for (const c of ['rgba(0,0,0,1)', '#000f', '#000000ff', 'black', 'currentColor', 'hsl(120 50% 0%)', '#000000 icc-color(x, 0, 0)']) { const r = D.leerDibujoSvg(svg(`<rect ${R9} fill="${c}"/>`)); ok(r.trazos.length === 1 && !r.avisos.length, `es negro: ${c}`); }
  for (const c of ['red', 'hsl(0 100% 50%)', 'rgba(10%,0%,90%,.9)', 'rebeccapurple']) ok(D.leerDibujoSvg(svg(`<rect ${R9} fill="${c}"/>`)).avisos.length === 1, `es un color: ${c}`);
  const noMas = { 'recorte por clase': `<style>.c{clip-path:url(#c)}</style><g class="c"><rect ${R9}/></g>`, 'máscara por #id': `<style>#m{mask:url(#c)}</style><rect id="m" ${R9}/>`, 'filtro en style': `<rect style="filter:url(#f)" ${R9}/>`, 'blanco por etiqueta': '<style>circle{fill:#fff}</style><circle cx="5" cy="5" r="4"/>', 'trazo que asoma': '<rect x="190" width="50" height="50"/>', 'trazo que asoma a la izquierda': '<rect x="-20" width="50" height="50"/>', 'trazo que asoma abajo': '<rect y="80" width="50" height="50"/>', 'línea que asoma por el grosor': '<path fill="none" stroke="#000" stroke-width="20" d="M0 0H100"/>', 'casi transparente': `<rect ${R9} opacity=".05"/>`, 'color raro': `<rect ${R9} fill="var(--x)"/>`, 'selector raro': `<style>g > rect{fill:none}</style><rect ${R9}/>`, 'regla @media': `<style>@media print{rect{fill:none}}</style><rect ${R9}/>`, guiones: '<path stroke="#000" stroke-dasharray="4 2" fill="none" d="M9 9H90"/>', 'forma por estilo': `<style>rect{transform:scale(2)}</style><rect ${R9}/>` };
  for (const [k, c] of Object.entries(noMas)) { const e = lanza(() => quedan(c)); ok(e?.codigo === 'DIBUJO_NO_SIRVE' && e.message.length > 25, `se rechaza con motivo: ${k} (${e?.message})`); }
  const mal = { nada: 'hola', cortado: svg('<path d="M0 0H5V5Z"/>').slice(0, -10), trazo: svg('<path d="M0 0 W5"/>'), sinM: svg('<path d="L5 5"/>'), cero: svg('<rect width="1" height="1"/>', 'width="0" height="0"') };
  for (const [k, v] of Object.entries(mal)) ok(lanza(() => D.leerDibujoSvg(v))?.codigo === 'DIBUJO_ILEGIBLE', `ilegible: ${k}`);
}

const tip = {};
for (const t of JSON.parse(fs.readFileSync(ruta('../../../electron/sellos/tipografias/iniciales.json'), 'utf8')).tipografias) {
  tip[t.id] = await P.abrirTipografia(fs.readFileSync(ruta('../../../electron/sellos/tipografias/' + t.archivo)));
}
// Dibujo inventado: un marco con agujero, un círculo y una línea.
const DIBUJO = D.leerDibujoSvg(svg('<path fill-rule="evenodd" d="M0 0H100V100H0ZM20 20H80V80H20Z"/><circle cx="50" cy="50" r="15"/><path fill="none" stroke="#000" stroke-width="4" d="M30 30L70 70"/>', 'width="10mm" height="10mm" viewBox="0 0 100 100"'));
const TRES = [{ texto: 'Grado', relleno: 'puntos' }, { texto: 'Mat.', relleno: 'puntos' }, { texto: 'Hoja', relleno: 'puntos' }];
const CASOS = [
  { aparato: '910', orientacion: 'horizontal', nombre: 'Ángel Ñandú', t: 'comic-neue-negrita', d: null },
  { aparato: '910', orientacion: 'vertical', nombre: 'Sofía\nRuiz', t: 'chewy', d: DIBUJO },
  { aparato: '901', orientacion: 'horizontal', nombre: 'MARÍA GÓMEZ', t: 'arimo', d: null, datos: TRES },
  { aparato: '901', orientacion: 'horizontal', nombre: 'Juan Cruz', t: 'tinos-cursiva', d: DIBUJO, datos: [{ texto: 'Hoja N°', relleno: 'puntos' }] },
  { aparato: '901', orientacion: 'vertical', nombre: 'Joaquín', t: 'arimo-negrita', d: DIBUJO, datos: [{ texto: 'Grado', relleno: 'blanco' }] },
];
const hacer = async (c, mas = {}) => {
  const armado = R.armarSello({ aparato: c.aparato, orientacion: c.orientacion, nombre: c.nombre, datos: c.datos, tipografia: tip[c.t].metricas, dibujo: c.d ? { ancho: c.d.ancho_mm, alto: c.d.alto_mm } : null });
  return { armado, bytes: await P.pdfDelSello({ armado, tipografia: tip[c.t], dibujo: c.d, titulo: 'Automatik', fecha: new Date('2026-12-29T12:00:00Z'), ...mas }) };
};

// Lee el contenido de la página con un intérprete propio: devuelve las órdenes usadas,
// los colores y la caja (en mm del papel, origen arriba a la izquierda) de cada trazo.
function interpretar(contenido, altoPt) {
  const pila = []; const ordenes = new Set(); const colores = new Set(); const trazos = [];
  let m = [1, 0, 0, 1, 0, 0]; let color = null; let n = []; let cajaT = null; const guardadas = [];
  const punto = (x, y) => {
    const X = (m[0] * x + m[2] * y + m[4]) / P.MM_A_PT; const Y = (altoPt - (m[1] * x + m[3] * y + m[5])) / P.MM_A_PT;
    cajaT = cajaT || [1e9, 1e9, -1e9, -1e9];
    cajaT = [Math.min(cajaT[0], X), Math.min(cajaT[1], Y), Math.max(cajaT[2], X), Math.max(cajaT[3], Y)];
  };
  for (const w of contenido.split(/\s+/).filter(Boolean)) {
    if (/^[-+.\d]/.test(w)) { if (/e/i.test(w) || !Number.isFinite(Number(w))) ordenes.add('NUMERO_MALO'); n.push(Number(w)); continue; }
    ordenes.add(w);
    if (w === 'q') guardadas.push(m); else if (w === 'Q') m = guardadas.pop();
    else if (w === 'cm') m = [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
    else if (w === 'k' || w === 'K') { color = n.join(' '); colores.add(w + ' ' + color); }
    else if ('mlc'.includes(w)) for (let i = 0; i < n.length; i += 2) punto(n[i], n[i + 1]);
    else if (['f', 'f*', 'S'].includes(w)) { trazos.push({ w, color, caja: cajaT }); cajaT = null; }
    n = [];
  }
  return { ordenes, colores, trazos, pila: guardadas.length };
}
function abrirPdf(doc) {
  const pg = doc.getPage(0); const c = pg.node.Contents();
  const partes = c.asArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
  return Buffer.concat(partes.map((s) => Buffer.from(decodePDFRawStream(s).decode()))).toString('latin1');
}

{
  // Una letra de dos partes que se pisan, una con hueco: cada parte con lo suyo.
  const cuadro = (x, y, l, hueco) => (hueco ? [['M', x, y], ['L', x, y + l], ['L', x + l, y + l], ['L', x + l, y], ['Z']] : [['M', x, y], ['L', x + l, y], ['L', x + l, y + l], ['L', x, y + l], ['Z']]);
  const aro = cuadro(0, 0, 10); const agujero = cuadro(2, 2, 6, true); const pata = cuadro(8, 8, 9);
  const r = P.partesQueSePisan([...aro, ...agujero, ...pata]);
  ok(r.length === 2 && JSON.stringify(r[0]) === JSON.stringify([...aro, ...agujero]) && JSON.stringify(r[1]) === JSON.stringify(pata), 'partes que se pisan: cada una con su hueco');
  ok(P.partesQueSePisan([...aro, ...agujero, ...cuadro(20, 0, 5)]).length === 1, 'si no se pisan (una tilde), la letra sigue siendo un solo trazo');
}

console.log('B. El PDF por dentro');
const PERMITIDAS = new Set(['q', 'Q', 'cm', 'k', 'K', 'm', 'l', 'c', 'h', 'f', 'f*', 'S', 'w', 'J', 'j', 'M']);
const hechos = [];
for (const c of CASOS) {
  const q = `${c.aparato} ${c.orientacion} ${c.t}`;
  const { armado, bytes } = await hacer(c); hechos.push({ c, armado, bytes, q });
  ok(armado.entra, `${q}: entra`);
  const doc = await PDFDocument.load(bytes); const pg = doc.getPage(0);
  const [w, h] = c.orientacion === 'horizontal' ? (c.aparato === '910' ? [25, 12] : [36, 15]) : (c.aparato === '910' ? [12, 25] : [15, 36]);
  ok(doc.getPageCount() === 1 && cerca(pg.getWidth() / P.MM_A_PT, w, 0.001) && cerca(pg.getHeight() / P.MM_A_PT, h, 0.001), `${q}: una página de ${w} × ${h} mm`);
  let imagenes = 0; let fuentes = 0;
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    const dic = o instanceof PDFRawStream ? o.dict : o;
    const tipo = String(dic?.get?.(PDFName.of('Type')) || ''); const sub = String(dic?.get?.(PDFName.of('Subtype')) || '');
    if (sub === '/Image' || sub === '/Form') imagenes += 1;
    if (tipo.startsWith('/Font')) fuentes += 1;
  }
  const crudo = Buffer.from(bytes).toString('latin1');
  ok(imagenes === 0 && fuentes === 0 && !/\/(XObject|Font|FontFile\d?|Image)\s*(<<|\d|\[)/.test(crudo.replace(/stream[\s\S]*?endstream/g, '')), `${q}: sin imágenes ni tipografías adentro`);
  const r = interpretar(abrirPdf(doc), pg.getHeight());
  ok([...r.ordenes].every((o) => PERMITIDAS.has(o)), `${q}: sólo trazos (${[...r.ordenes].filter((o) => !PERMITIDAS.has(o))})`);
  ok([...r.colores].sort().join('|') === 'K 0 0 0 1|k 0 0 0 1' && r.trazos.every((t) => t.color === '0 0 0 1') && r.pila === 0, `${q}: todo negro puro (${[...r.colores].join(' | ')})`);
  hechos[hechos.length - 1].r = r;
}

console.log('C. Cada cosa en su lugar');
for (const { c, armado, r, q } of hechos) {
  const nd = c.d ? c.d.trazos.length : 0;
  // Un trazo por letra (los espacios no llevan) y por punto; se juntan por renglón.
  const porRenglon = armado.renglones.map((l) => [...l.texto].filter((ch) => ch !== ' ').length + (l.puntos || 0));
  ok(r.trazos.length === nd + porRenglon.reduce((s, v) => s + v, 0), `${q}: el dibujo y una letra por trazo, nada más`);
  let va = nd; const juntos = porRenglon.map((n) => { const cs = r.trazos.slice(va, va += n).map((t) => t.caja); return cs.length ? [0, 1, 2, 3].map((k) => (k < 2 ? Math.min : Math.max)(...cs.map((b) => b[k]))) : null; });
  if (nd) {
    const d = armado.dibujo; const k = r.trazos[0].caja;
    ok(cerca(k[0], d.x) && cerca(k[1], d.y) && cerca(k[2], d.x + d.ancho) && cerca(k[3], d.y + d.alto) && r.trazos[0].w === 'f*', `${q}: el dibujo ocupa su caja`);
  }
  const M = R.MARGEN_MM;
  ok(r.trazos.every((t) => t.caja[0] > M - 0.02 && t.caja[1] > M - 0.02 && t.caja[2] < armado.ancho_mm - M + 0.02 && t.caja[3] < armado.alto_mm - M + 0.02), `${q}: toda la tinta dentro del margen`);
  const filas = armado.renglones.map((l, i) => [l, juntos[i]]).filter(([, b]) => b); const textos = filas.map(([, b]) => b);
  ok(textos.every((t, i) => !i || t[1] > textos[i - 1][3]), `${q}: renglones en orden, sin tocarse`);
  ok(filas.every(([l], i) => textos[i][3] > l.base_y - 0.05 && textos[i][1] < l.base_y && textos[i][0] < l.x + 1), `${q}: cada renglón sobre su línea de base`);
  const conPuntos = filas.filter(([l]) => l.puntos);
  ok(conPuntos.every(([, t]) => t[2] > armado.ancho_mm - M - 1.2) && conPuntos.length === (c.datos || []).filter((d) => d.relleno === 'puntos').length, `${q}: los puntos están dibujados hasta el final`);
}
{
  const c = CASOS[3]; const a = await hacer(c); const e = await hacer(c, { espejado: true });
  const ver = async (b) => { const doc = await PDFDocument.load(b); return interpretar(abrirPdf(doc), doc.getPage(0).getHeight()); };
  const ra = await ver(a.bytes); const re = await ver(e.bytes);
  ok(ra.trazos[0].caja[0] < 1, 'derecho por defecto: el dibujo queda a la izquierda');
  ok(re.trazos.every((t, i) => cerca(t.caja[0], 36 - ra.trazos[i].caja[2]) && cerca(t.caja[1], ra.trazos[i].caja[1])), 'espejado: lo mismo dado vuelta de izquierda a derecha');
  ok(Buffer.compare(Buffer.from(a.bytes), Buffer.from((await hacer(c, { espejado: false })).bytes)) === 0, 'la opción apagada es lo de siempre, y el mismo sello da siempre el mismo archivo');
  ok((await PDFDocument.load(a.bytes)).getTitle() === 'Automatik', 'título del documento');
  const err = async (p) => { try { await P.pdfDelSello(p); return null; } catch (x) { return x.codigo; } };
  ok(await err({ armado: R.armarSello({ aparato: '910', orientacion: 'vertical', nombre: 'MAXIMILIANA', tipografia: tip.arimo.metricas }), tipografia: tip.arimo }) === 'NO_ENTRA', 'un sello que no entra no genera PDF');
  ok(await err({ armado: a.armado, tipografia: tip['tinos-cursiva'] }) === 'DIBUJO_FALTA', 'si falta el dibujo, no genera PDF');
  const otro = (w, h) => D.leerDibujoSvg(svg('<rect width="100" height="50"/>', `width="${w}mm" height="${h}mm" viewBox="0 0 ${w * 10} ${h * 10}"`));
  ok(await err({ armado: a.armado, tipografia: tip['tinos-cursiva'], dibujo: otro(12, 10) }) === 'DIBUJO_DISTINTO' && await err({ armado: a.armado, tipografia: tip['tinos-cursiva'], dibujo: otro(10, 10.01) }) === 'DIBUJO_DISTINTO', 'un dibujo de otra proporción no se estira: error y no sale el PDF');
  ok(await err({ armado: a.armado, tipografia: tip['tinos-cursiva'], dibujo: otro(20, 20) }) === null, 'el mismo dibujo en otra medida sirve');
}

console.log('D. Leído por otros programas');
{
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href;
  for (const { bytes, armado, q } of hechos) {
    const tarea = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }); const doc = await tarea.promise; const pg = await doc.getPage(1);
    const v = pg.getViewport({ scale: 25.4 / 72 }); const ops = await pg.getOperatorList(); const nombres = Object.entries(pdfjs.OPS);
    const usadas = [...new Set(ops.fnArray)].map((f) => nombres.find(([, k]) => k === f)[0]);
    ok(cerca(v.width, armado.ancho_mm, 0.001) && cerca(v.height, armado.alto_mm, 0.001) && !usadas.some((u) => /image|text|font|shading|xobject/i.test(u)) && (await pg.getTextContent()).items.length === 0, `${q}: pdf.js ve la misma página, sin imágenes ni texto`);
    await tarea.destroy();
  }
  const gs = ruta('../../../ghostscript/bin/gswin64c.exe');
  if (fs.existsSync(gs)) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sellos-'));
    try {
      const { bytes, r, armado, q } = hechos[3]; const f = path.join(dir, 's.pdf'); fs.writeFileSync(f, bytes);
      const tintas = execFileSync(gs, ['-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=inkcov', '-o', '-', f], { encoding: 'utf8' }).trim().split(/\s+/);
      ok(tintas.slice(0, 3).every((t) => Number(t) === 0) && Number(tintas[3]) > 0.03, `${q}: Ghostscript ve sólo tinta negra (${tintas.slice(0, 4)})`);
      execFileSync(gs, ['-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=pgmraw', '-r1200', '-o', path.join(dir, 's.pgm'), f]);
      const pgm = fs.readFileSync(path.join(dir, 's.pgm')); const cab = /^P5\s+(?:#.*\s+)?(\d+)\s+(\d+)\s+255\s/.exec(pgm.subarray(0, 200).toString('latin1'));
      const W = Number(cab[1]); const H = Number(cab[2]); const px = pgm.subarray(cab[0].length); const mm = 25.4 / 1200;
      let x0 = W; let y0 = H; let x1 = 0; let y1 = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (px[y * W + x] < 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
      const t = r.trazos.map((z) => z.caja); const de = (i, g) => g(...t.map((z) => z[i]));
      ok(cerca(x0 * mm, de(0, Math.min), 0.1) && cerca(y0 * mm, de(1, Math.min), 0.1) && cerca(x1 * mm, de(2, Math.max), 0.1) && cerca(y1 * mm, de(3, Math.max), 0.1), `${q}: impreso, la tinta cae donde se calculó`);
      // Cada letra es un trazo: releído con la regla par-impar da exactamente lo mismo.
      const ver = async (armadoX, t, conRegla, junto = false) => {
        const doc = await PDFDocument.load(await P.pdfDelSello({ armado: armadoX, tipografia: t })); let c = abrirPdf(doc);
        if (junto) c = c.replace(/\nf\n(?=[-\d])/g, '\n');
        c = c.replace(/\nf\n/g, `\n${conRegla}\n`);
        doc.getPage(0).node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(c)));
        fs.writeFileSync(path.join(dir, 'x.pdf'), await doc.save({ useObjectStreams: false }));
        execFileSync(gs, ['-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=pgmraw', '-r600', '-o', path.join(dir, 'x.pgm'), path.join(dir, 'x.pdf')]);
        return fs.readFileSync(path.join(dir, 'x.pgm'));
      };
      const todas = (t) => { let s = ''; for (let cp = 33; cp < 0x250; cp++) { const g = t.metricas.glifo(cp); if (g && g[3] > g[1]) s += String.fromCodePoint(cp); } return s.match(/.{1,24}/gu); };
      const TODO = ['VALENTINA MARTINA', 'Çç FRANÇOISE Gonçalves', 'MATÍAS THIAGO', 'Carlotta Ottavia', 'ABCDEFGHIJKLMNÑOPQR', 'STUVWXYZÁÉÍÓÚÜ', 'abcdefghijklmnñopqr', 'stuvwxyzáéíóúü', '0123456789°.,-ªº'];
      let huecos = 0;
      for (const [id, t] of Object.entries(tip)) {
        const lamina = { entra: true, ancho_mm: 160, alto_mm: 290, dibujo: null, renglones: [...TODO, ...todas(t)].map((texto, i) => ({ texto, cuerpo_pt: 20, x: 2, base_y: 9 * (i + 1), puntos: 0 })) };
        const [uno, dos] = [await ver(lamina, t, 'f'), await ver(lamina, t, 'f*')];
        ok(uno.equals(dos) && uno.some((v, i) => i > 50 && v < 128), `${id}: las dos reglas de relleno dan lo mismo en todas sus letras`);
        // Contra el renglón entero en un trazo (como vienen las letras): puede cambiar algún píxel suelto del borde, nunca una zona.
        const entero = await ver(lamina, t, 'f', true); const ancho = Number(/^P5\s+(?:#.*\s+)?(\d+)/.exec(entero.subarray(0, 200).toString('latin1'))[1]);
        const distinto = (i) => uno[i] !== entero[i]; let sueltos = 0; let zonas = 0;
        for (let i = 200; i < uno.length - 2 * ancho - 2; i++) if (distinto(i)) { sueltos += 1; if (distinto(i + 1) && distinto(i + ancho) && distinto(i + ancho + 1)) zonas += 1; }
        ok(uno.length === entero.length && zonas === 0, `${id}: separar las letras no cambia lo que se ve, huecos incluidos (${sueltos} píxeles sueltos, ${zonas} zonas)`);
        if (!uno.equals(await ver(lamina, t, 'f*', true))) huecos += 1;
      }
      ok(huecos > 0, `(y con el renglón en un solo trazo no daba lo mismo en ${huecos} tipografías)`);
      const en = (x, y) => px[Math.round(y / mm) * W + Math.round(x / mm)] < 128; const d = armado.dibujo; const u = d.ancho / 100;
      ok(en(d.x + 10 * u, d.y + 10 * u) && !en(d.x + 25 * u, d.y + 50 * u) && en(d.x + 50 * u, d.y + 50 * u) && en(d.x + 32 * u, d.y + 32 * u), `${q}: los huecos del dibujo quedan huecos y la línea se ve`);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
}

console.log('E. Los dibujos del fabricante');
{
  const dir = path.join(os.homedir(), 'Desktop', 'Sellos-SVG', 'Sellos SVG');
  if (fs.existsSync(dir)) {
    const T = JSON.parse(fs.readFileSync(ruta('../../../docs/sellos-armado/casos.json'), 'utf8')).dibujos;
    let mal = 0; let n = 0; let fuera = 0; let med = 0; let otroResuelto = 0;
    for (const f of fs.readdirSync(dir).filter((x) => /\.svg$/i.test(x))) {
      n += 1;
      try {
        const d = D.leerDibujoSvg(fs.readFileSync(path.join(dir, f), 'utf8'));
        const b = D.cajaDelDibujo(d); if (d.avisos.length) mal += 1;
        if (b.x0 < -0.05 || b.y0 < -0.05 || b.x1 > d.ancho_mm + 0.05 || b.y1 > d.alto_mm + 0.05 || b.x0 > 0.15 || b.y0 > 0.15 || b.x1 < d.ancho_mm - 0.15 || b.y1 < d.alto_mm - 0.15) fuera += 1;
        // Publicado con 3 decimales, el armado es el mismo que con la medida del archivo.
        const pub = { ancho: Math.round(d.ancho_mm * 1000) / 1000, alto: Math.round(d.alto_mm * 1000) / 1000 };
        for (const [aparato, orientacion] of [['910', 'horizontal'], ['901', 'vertical']]) for (const nombre of ['Mariano', 'Juan Cruz']) {
          const con = (dib) => JSON.stringify(R.resueltoDe(R.armarSello({ aparato, orientacion, nombre, dibujo: dib, tipografia: tip.arimo.metricas })));
          if (con(pub) !== con({ ancho: d.ancho_mm, alto: d.alto_mm })) otroResuelto += 1;
        }
        const c = T[f.slice(0, 3)]; if (c && !(cerca(c.ancho, d.ancho_mm, 0.0006) && cerca(c.alto, d.alto_mm, 0.0006))) med += 1;
      } catch { mal += 1; }
    }
    ok(otroResuelto === 0, `con las medidas de 3 decimales sale el mismo sello (${otroResuelto} distintos)`);
    ok(n >= 80 && mal === 0, `${n} dibujos leídos, ${mal} con problemas`);
    ok(fuera === 0 && med === 0, `la tinta cae en su caja y las medidas de la tabla de casos son las del archivo (${fuera}, ${med})`);
  } else console.log('  (la carpeta de dibujos no está en esta PC: se saltea)');
}

console.log(`\n${oks} OK, ${fallas} fallas`);
process.exit(fallas ? 1 : 0);
