// SELLOS, entrega 2, punto 3: preparar los dibujos y el catálogo ("Cargar carpeta").
// Correr: node electron/sellos/__tests__/catalogo.test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { leerDibujoSvg, cajaDelDibujo } from '../../../src/sellos/svgDibujo.js';
import { prepararDibujo, parteFina, svgLimpio } from '../../../src/sellos/prepararDibujo.js';

const { crearCatalogo, codigoDe } = createRequire(import.meta.url)('../catalogo.cjs');
let oks = 0; let fallas = 0;
const ok = (c, m) => { if (c) oks += 1; else { fallas += 1; console.log('  FALLA ' + m); } };
const lanza = (f) => { try { f(); return null; } catch (e) { return e; } };
const svg = (cuerpo, w = 10, h = 10) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w * 10} ${h * 10}">${cuerpo}</svg>`;
const rect = (x, y, w, h, mas = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${mas}/>`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sellos-cat-'));
try {
  console.log('A. Negro puro y trazos finos');
  const rojo = prepararDibujo(svg(rect(10, 10, 80, 80, 'fill="#c00"') + '<path fill="none" stroke="navy" stroke-width="5" d="M10 95H90"/>'));
  ok([...rojo.svg.matchAll(/(?:fill|stroke)="([^"]*)"/g)].every((m) => ['#000', 'none'].includes(m[1])) && rojo.avisos.some((a) => /negro/.test(a)), 'todo queda en #000, con aviso');
  const a = cajaDelDibujo(leerDibujoSvg(svg(rect(10, 20, 80, 60)))); const b = cajaDelDibujo(leerDibujoSvg(prepararDibujo(svg(rect(10, 20, 80, 60))).svg));
  ok(['x0', 'y0', 'x1', 'y1'].every((k) => Math.abs(a[k] - b[k]) < 0.002), 'mismo dibujo, en el mismo lugar');
  ok(lanza(() => prepararDibujo(svg('<image href="data:,"/>' + rect(0, 0, 9, 9))))?.codigo === 'DIBUJO_NO_SIRVE', 'una imagen adentro se rechaza');
  // Barras: a 7 mm de lado, un dibujo de 10 mm se achica a 0,7.
  const barras = (mm) => svg(Array.from({ length: 8 }, (_, i) => rect(0, 5 + i * 12, 100, mm * 10)).join(''));
  ok(parteFina(leerDibujoSvg(barras(0.12))) > 0.9 && prepararDibujo(barras(0.12)).avisos.length === 1, 'trazo de 0,084 mm en el sello: avisa');
  ok(parteFina(leerDibujoSvg(barras(0.18))) < 0.05 && prepararDibujo(barras(0.18)).avisos.length === 0, 'trazo de 0,126 mm: no avisa');
  ok(parteFina(leerDibujoSvg(svg('<path fill="none" stroke="#000" stroke-width="1" d="M0 0H90"/>'))) === 1, 'una línea con grosor fino: avisa');
  ok(parteFina(leerDibujoSvg(svg(rect(10, 10, 80, 80) + '<path d="M0 0L90 1L0 2Z"/>'))) < 0.05, 'una punta fina suelta en un dibujo macizo no avisa');
  const marco = '<path fill-rule="evenodd" d="M0 0H100V100H0ZM1 1H99V99H1Z"/>';
  ok(parteFina(leerDibujoSvg(svg(marco))) > 0.9, 'un hueco cuenta como hueco: el marco fino avisa');

  console.log('B. Cargar carpeta');
  const carpeta = path.join(dir, 'fabricante'); fs.mkdirSync(carpeta);
  const poner = (n, t) => fs.writeFileSync(path.join(carpeta, n), t);
  poner('Q01.svg', svg(rect(0, 0, 50, 50))); poner('q02.SVG', svg(rect(0, 0, 60, 50))); poner('Q10.svg', svg(rect(0, 0, 70, 50))); poner('notas.txt', 'x');
  const cat = crearCatalogo(path.join(dir, 'catalogo'));
  const entrada = (x) => ({ codigo: x.codigo, origen: x.origen, ...prepararDibujo(x.texto) });
  let c = cat.comparar(cat.leerCarpeta(carpeta));
  ok(c.nuevos.map((x) => x.codigo).join() === 'Q01,Q02,Q10' && !fs.existsSync(path.join(dir, 'catalogo')), 'la primera vez son todos nuevos; comparar no escribe nada');
  let r = cat.aplicar({ entradas: c.nuevos.map(entrada) });
  ok(r.nuevos === 3 && cat.listar().every((d) => d.activo && d.nombre === d.codigo && fs.existsSync(cat.rutaDe(d))), 'quedan guardados con su archivo');
  const q1 = cat.listar()[0]; const svgViejo = cat.leerSvg(q1);
  cat.editar(q1.id, { nombre: ' Huellas ', categoria: 'Animales', orden: 7 });
  poner('Q01.svg', svg(rect(0, 0, 50, 90))); poner('Q02.svg', svg(rect(0, 0, 60, 50)).replace('><', '>\r\n<')); poner('Q11.svg', svg(rect(0, 0, 20, 20))); fs.rmSync(path.join(carpeta, 'Q10.svg'));
  const antesDeComparar = JSON.stringify(cat.listar());
  c = cat.comparar(cat.leerCarpeta(carpeta));
  ok(c.nuevos.map((x) => x.codigo).join() === 'Q11' && c.cambiados[0].antes.codigo === 'Q01' && c.ausentes.map((x) => x.codigo).join() === 'Q10', 'después: nuevos, cambiados (con el de antes) y los que ya no vienen');
  ok(JSON.stringify(cat.listar()) === antesDeComparar, 'mirar las listas no cambia nada');
  r = cat.aplicar({ entradas: [...c.nuevos, ...c.cambiados.map((x) => x.ahora)].map(entrada) });
  const d1 = cat.listar().find((d) => d.codigo === 'Q01');
  ok(d1.nombre === 'Huellas' && d1.categoria === 'Animales' && d1.orden === 7 && d1.id === q1.id, 'nombre, categoría y orden puestos a mano se conservan');
  ok(d1.archivo !== q1.archivo && cat.leerSvg(d1) !== svgViejo && cat.leerSvg(q1) === svgViejo, 'el cambiado estrena archivo y el de antes no se borra');
  ok(cat.listar().find((d) => d.codigo === 'Q10').activo === true, 'el que ya no viene NO se apaga solo');
  r = cat.aplicar({ apagar: ['Q10'] });
  const q10 = cat.listar().find((d) => d.codigo === 'Q10');
  ok(r.apagados === 1 && q10.activo === false && fs.existsSync(cat.rutaDe(q10)), 'si se confirma se apaga; ni la ficha ni el archivo se borran');
  ok(cat.comparar(cat.leerCarpeta(carpeta)).ausentes.length === 0, 'y no se vuelve a preguntar por uno apagado');

  console.log('C. Iguales y resguardos');
  poner('Q02.svg', svg(rect(0, 0, 60, 50)).replace('><', '>\n<')); c = cat.comparar(cat.leerCarpeta(carpeta));
  const q2 = cat.listar().find((d) => d.codigo === 'Q02');
  const indice = path.join(dir, 'catalogo', 'dibujos-index.json');
  const m0 = fs.statSync(indice).mtimeMs; r = cat.aplicar({ entradas: c.iguales.map((x) => entrada(x.ahora)) });
  ok(c.iguales.length >= 2 && r.nuevos + r.cambiados === 0 && fs.statSync(indice).mtimeMs === m0, 'los iguales no se tocan');
  const conCRLF = cat.comparar([{ codigo: 'Q02', texto: '', origen: createRequire(import.meta.url)('../catalogo.cjs').huellaDeOrigen('\uFEFF' + svg(rect(0, 0, 60, 50)).replace('><', '>\r\n<') + '\r\n') }]);
  ok(conCRLF.iguales.length === 1 && !!q2, 'otro fin de línea no es otro dibujo');
  c = cat.comparar([{ codigo: 'Q50', origen: 'a' }, { codigo: 'Q50', origen: 'b' }, { codigo: '../X', origen: 'c' }]);
  ok(c.nuevos.length === 1 && c.repetidos.length === 1 && c.malos.length === 1, 'código repetido o con caracteres raros: aparte');
  const n = cat.listar().length;
  ok(lanza(() => cat.aplicar({ entradas: [entrada({ codigo: 'Q60', origen: 'z', texto: svg(rect(0, 0, 9, 9)) }), { codigo: 'Q61', origen: 'y' }] })) && cat.listar().length === n, 'si uno llega mal, no se guarda ninguno');
  ok(codigoDe('C:/x/q07.svg') === 'Q07' && lanza(() => cat.editar('no', {})), 'código desde el nombre del archivo');
  for (const f of fs.readdirSync(path.dirname(indice))) if (/index/.test(f)) fs.writeFileSync(path.join(path.dirname(indice), f), '{roto');
  ok(lanza(() => cat.listar()) && lanza(() => cat.aplicar({ apagar: ['Q01'] })) && fs.readFileSync(indice, 'utf8') === '{roto', 'una lista dañada no se toma como vacía ni se pisa');

  console.log('D. Los del fabricante');
  const real = path.join(os.homedir(), 'Desktop', 'Sellos-SVG', 'Sellos SVG');
  if (fs.existsSync(real)) {
    const otro = crearCatalogo(path.join(dir, 'real')); const t0 = Date.now(); const L = otro.leerCarpeta(real); const E = L.map(entrada);
    r = otro.aplicar({ entradas: E });
    ok(r.nuevos === L.length && L.length >= 80, `${L.length} dibujos cargados`);
    ok(otro.comparar(otro.leerCarpeta(real)).iguales.length === L.length, 'cargar la misma carpeta de nuevo: todos iguales');
    const finos = E.filter((e) => e.avisos.length);
    console.log(`  ${((Date.now() - t0) / 1000).toFixed(1)} s · con aviso de trazos finos: ${finos.length} · ${finos.map((e) => e.codigo + ' ' + /(\d+) %/.exec(e.avisos[0])?.[1] + '%').join(', ')}`);
  }
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${oks} OK, ${fallas} fallas`);
process.exit(fallas ? 1 : 0);
