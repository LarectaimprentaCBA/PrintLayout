// Aviso "el papel de la impresora es más chico que la hoja" (ventana de imprimir).
// Correr: node src/lib/__tests__/papelDriver.test.mjs
import fs from 'node:fs';
import { papelMasChico, textoDelCorte, medida } from '../papelDriver.js';

let oks = 0; let fallas = 0;
const ok = (c, m) => { if (c) oks += 1; else { fallas += 1; console.log('  FALLA ' + m); } };
const P = (w, h) => ({ w, h });
let r = papelMasChico(P(322, 472), P(210, 297));
ok(r && !r.girada && r.cortaAncho === 56 && r.cortaAlto === 87.5, '322 × 472 en A4: avisa, con lo que se pierde de cada lado');
ok(textoDelCorte(r) === '56 mm de cada costado y 87,5 mm de arriba y de abajo', 'en palabras');
ok(papelMasChico(P(322, 472), P(322, 472)) === null && papelMasChico(P(210, 297), P(322, 472)) === null, 'igual o más grande: no avisa');
ok(papelMasChico(P(322, 472), P(321.99, 471.98)) === null && papelMasChico(P(210, 297), P(209.9, 296.93)) === null, 'el redondeo del driver no avisa');
r = papelMasChico(P(325, 475), P(322, 472));
ok(r && textoDelCorte(r) === '1,5 mm de cada costado y 1,5 mm de arriba y de abajo', '3 mm de diferencia sí avisa');
r = papelMasChico(P(472, 322), P(322, 472));
ok(r.girada && textoDelCorte(r) === '75 mm de cada costado', 'papel que alcanza pero está girado: lo dice');
r = papelMasChico(P(322, 472), P(322, 450));
ok(!r.girada && textoDelCorte(r) === '11 mm de arriba y de abajo', 'corto de un solo lado');
ok([[null, P(1, 1)], [P(1, 1), null], [P(NaN, 2), P(1, 1)], [P(9, 9), P(0, 0)]].every(([a, b]) => papelMasChico(a, b) === null), 'si no se sabe, no se inventa un aviso');
ok(medida(322, 472.25) === '322 × 472,3 mm', 'medidas en mm');

const leer = (x) => fs.readFileSync(new URL(x, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const app = leer('../../App.jsx'); const modal = leer('../../components/PrintModal.jsx');
ok(/sheetMm=\{hojaAImprimir\}/.test(app) && /customPaper && !selected\?\.freeSheet && !selected\?\.rotulos/.test(app), 'compara con la hoja que se imprime, incluido "Tamaño de hoja"');
ok(/if \(!prefs\?\.exists\) return null;/.test(modal), 'sin preferencias guardadas no avisa: el papel lo pide la app');
ok(/\[open, deviceName, cfgTick, conHoja\]/.test(modal), 'se vuelve a mirar al cambiar de impresora o configurarla');
ok(/esperandoPapel \? 'Consultando la impresora…'/.test(modal), 'mientras espera a la impresora, el botón lo dice');
ok(/Imprimir igual \(puede salir cortado\)/.test(modal) && !/\(sale cortado\)/.test(modal) && !/Se van a\s+cortar/.test(modal), 'dice "puede salir cortado": quizá sólo se pierde margen blanco');
console.log(`\n${oks} OK, ${fallas} fallas`);
process.exit(fallas ? 1 : 0);
