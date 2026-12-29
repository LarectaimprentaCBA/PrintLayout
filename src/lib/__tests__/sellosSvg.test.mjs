// SELLOS, entrega 2: SVG que antes se leían mal SIN AVISAR (orden del 29/12/2026, B3).
// Cada uno se lee bien o se rechaza diciendo por qué; los del fabricante, idénticos.
// Correr: node src/lib/__tests__/sellosSvg.test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { leerDibujoSvg, cajaDelDibujo } from '../../sellos/svgDibujo.js';

let oks = 0; let fallas = 0;
const ok = (c, m) => { if (c) oks += 1; else { fallas += 1; console.log('  FALLA ' + m); } };
const svg = (cuerpo, raiz = '') => `<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="20mm" viewBox="0 0 20 20" ${raiz}>${cuerpo}</svg>`;
const rechaza = (t, dice, m) => { let e = null; try { leerDibujoSvg(t); } catch (x) { e = x; } ok(e && /^DIBUJO_/.test(e.codigo) && dice.test(e.message), `${m}${e ? ` (dijo: ${e.message})` : ' (no lo rechazó)'}`); };
const cerca = (a, b) => Math.abs(a - b) < 0.001;
const caja = (t) => { const c = cajaDelDibujo(leerDibujoSvg(t)); return [c.x0, c.y0, c.x1, c.y1]; };
const esCaja = (t, c, m) => { const r = caja(t); ok(r.every((v, i) => cerca(v, c[i])), `${m} (dio ${r.map((v) => v.toFixed(3))})`); };
const U = 25.4 / 96; // un píxel, en mm

console.log('Medidas con unidad');
// Acá una unidad del dibujo son 1 mm: "1mm" son 96/25,4 unidades, o sea 3,78 mm de papel.
const px = (cuerpo) => `<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="20mm">${cuerpo}</svg>`; // unidad = píxel
esCaja(px('<rect x="1mm" y="2mm" width="1cm" height="5mm"/>'), [1, 2, 11, 7], 'rect en mm y cm');
esCaja(px('<circle cx="10mm" cy="10mm" r="3mm"/>'), [7, 7, 13, 13], 'círculo en mm');
esCaja(px('<rect x="4" y="4px" width="10" height="10"/>'), [4 * U, 4 * U, 14 * U, 14 * U], 'sin unidad y en px es lo mismo');
esCaja(svg('<rect x="1" y="1" width="1mm" height="2"/>'), [1, 1, 1 + 1 / U, 3], 'con viewBox, "1mm" se mide en unidades del dibujo');
ok(cerca(leerDibujoSvg(px('<path fill="none" stroke="#000" stroke-width="1mm" d="M10 10H50"/>')).trazos[0].grosor_mm, 1), 'grosor de línea en mm');
ok(cerca(leerDibujoSvg(px('<path fill="none" stroke="#000" style="stroke-width:.5mm" d="M10 10H50"/>')).trazos[0].grosor_mm, 0.5), 'grosor en mm desde el estilo');
rechaza(svg('<rect x="1" y="1" width="50%" height="2"/>'), /medida.*50%/, 'medida en %');
rechaza(svg('<circle cx="5" cy="5" r="2em"/>'), /medida.*2em/, 'medida en em');
rechaza(svg('<path fill="none" stroke="#000" stroke-width="2em" d="M1 1H5"/>'), /medida.*2em/, 'grosor en em');
rechaza('<svg xmlns="http://www.w3.org/2000/svg" width="20em" height="20mm" viewBox="0 0 20 20"><rect width="9" height="9"/></svg>', /medida del dibujo/, 'la raíz en em');
esCaja(svg('<rect x="1" y="1" width="4" height="4" rx="auto"/>'), [1, 1, 5, 5], 'rx="auto"');

console.log('Grosor que no cambia y escalas');
rechaza(svg('<path vector-effect="non-scaling-stroke" fill="none" stroke="#000" d="M1 1H9"/>'), /non-scaling-stroke/, 'non-scaling-stroke');
rechaza(svg('<style>.a{vector-effect:non-scaling-stroke}</style><path class="a" fill="none" stroke="#000" d="M1 1H9"/>'), /non-scaling-stroke/, 'non-scaling-stroke desde un <style>');
esCaja(svg('<path vector-effect="non-scaling-stroke" d="M1 1H9V9Z"/>'), [1, 1, 9, 9], 'sin línea, esa opción no cambia nada');
rechaza(svg('<g transform="scale(2 1)"><path fill="none" stroke="#000" d="M1 1H5"/></g>'), /estiradas/, 'línea con escala despareja');
rechaza(svg('<path transform="skewX(30)" fill="none" stroke="#000" d="M1 1H5"/>'), /estiradas/, 'línea inclinada');
esCaja(svg('<rect transform="scale(2 1)" x="1" y="1" width="4" height="4"/>'), [2, 1, 10, 5], 'un relleno con escala despareja sí se lee');
ok(cerca(leerDibujoSvg(svg('<path transform="rotate(30) scale(-2 2) translate(-6 1)" fill="none" stroke="#000" stroke-width=".5" d="M0 0L2 3"/>')).trazos[0]?.grosor_mm, 1), 'girada, espejada y agrandada pareja: se lee');

console.log('<switch>, etiquetas y raíz');
const R1 = '<rect x="1" y="1" width="4" height="4"/>'; const R2 = '<rect x="10" y="10" width="4" height="4"/>';
esCaja(svg(`<switch>${R1}${R2}</switch>`), [1, 1, 5, 5], '<switch>: sólo el primero');
esCaja(svg(`<switch><foreignObject requiredExtensions="http://ns.adobe.com/AdobeIllustrator/10.0/" x="0" y="0" width="1" height="1"><i:x xmlns:i="q"/></foreignObject><g>${R1}${R2}</g></switch>`), [1, 1, 14, 14], '<switch> de Illustrator');
esCaja(svg(`<switch><title>t</title><g>${R2}</g>${R1}</switch>`), [10, 10, 14, 14], '<switch>: el título no cuenta');
esCaja(svg(`<g requiredExtensions="x">${R1}</g>${R2}`), [10, 10, 14, 14], 'lo que pide una extensión no se ve');
rechaza(svg(`<switch><g systemLanguage="en">${R1}</g>${R2}</switch>`), /idioma/, 'según el idioma');
esCaja(svg(`<style>PATH{display:none}RECT{fill:none}</style><path d="M1 1H9V9Z"/>`), [1, 1, 9, 9], '"PATH" en un estilo no toca a "path"');
esCaja(svg(`<style>rect{display:none}</style>${R1}<path d="M1 1H9V9Z"/>`), [1, 1, 9, 9], 'en minúsculas sí se aplica');
rechaza(svg(`<RECT x="1" y="1" width="4" height="4"/>${R2}`), /mal escrita/, 'etiqueta en mayúsculas');
rechaza(svg(R1, 'transform="rotate(90)"'), /raíz/, 'transform en la raíz');
rechaza(svg(R1, 'style="transform:scale(2)"'), /estilo/, 'transform en la raíz desde el estilo');
rechaza(svg(R1, 'style="width:5cm"'), /estilo/, 'ancho en la raíz desde el estilo');
esCaja(svg(R1, 'transform="none" style="width:100%;height:auto;shape-rendering:geometricPrecision"'), [1, 1, 5, 5], 'estilos de la raíz que no cambian nada');
rechaza(svg('<g transform="translate(1mm)">' + R1 + '</g>'), /transformación/, 'transform con unidades');
rechaza(svg('<g transform="rotate(90)" transform-origin="5 5">' + R1 + '</g>'), /transform-origin/, 'transform-origin');
rechaza(svg('<style>rect{scale:2}</style>' + R1), /estilo/, 'scale desde un estilo');

console.log('Los del fabricante');
// Huella de los 80 leídos, sacada con el lector de la 0.1.254: tienen que seguir idénticos.
const HUELLA_80 = '53a6733d45de4de8';
const real = path.join(os.homedir(), 'Desktop', 'Sellos-SVG', 'Sellos SVG');
if (fs.existsSync(real)) {
  const h = crypto.createHash('sha256'); const L = Array.from({ length: 80 }, (_, i) => `Q${String(i + 1).padStart(2, '0')}.svg`);
  for (const f of L) h.update(JSON.stringify(leerDibujoSvg(fs.readFileSync(path.join(real, f), 'utf8'))));
  const dio = h.digest('hex').slice(0, 16);
  ok(dio === HUELLA_80, `los 80 se leen igual que en la 0.1.254 (${dio})`);
} else console.log('  (no están en esta PC: se saltea)');
console.log(`\n${oks} OK, ${fallas} fallas`);
process.exit(fallas ? 1 : 0);
