// "Importar nombres y categorías" (contrato web §16.8): leer la lista y ver qué cambia.
// Correr: node src/lib/__tests__/nombresCsv.test.mjs
import { createRequire } from 'node:module';
import { aplicarNombres, avisosDelPlan, claveDeCodigo, coincide, leerNombresCsv, limpiarPalabras, planDeNombres } from '../nombresCsv.js';

const { textoDe } = createRequire(import.meta.url)('../../../electron/nombres-csv.cjs');
let oks = 0; let fallas = 0;
const igual = (a, b, m) => { if (JSON.stringify(a) === JSON.stringify(b)) oks += 1; else { fallas += 1; console.log(`  FALLA ${m}\n    ${JSON.stringify(a)}\n    ${JSON.stringify(b)}`); } };
const lanza = (f) => { try { f(); return ''; } catch (e) { return e.message; } };
const CAB = 'codigo;nombre;categoria;palabras';

console.log('A. Leer el archivo');
const base = `${CAB}\r\nQ01;Huellas de perro;Animales;Huella, huellitas,PERRO\r\nQ08;Bulldog francés;Animales;perro\r\n`;
const esperado = [{ codigo: 'Q01', nombre: 'Huellas de perro', categoria: 'Animales', palabras: 'huella, huellitas, perro', renglon: 2 }, { codigo: 'Q08', nombre: 'Bulldog francés', categoria: 'Animales', palabras: 'perro', renglon: 3 }];
igual(leerNombresCsv(base).filas, esperado, 'el formato de la orden');
igual(leerNombresCsv(`\uFEFF${base}`).filas, esperado, 'con BOM');
igual(leerNombresCsv(textoDe(Buffer.from(`\uFEFF${base}`))).filas, esperado, 'en bytes, UTF-8 con BOM');
igual(leerNombresCsv(textoDe(Buffer.from(base, 'latin1'))).filas, esperado, 'guardado por Excel (no UTF-8): las tildes salen bien igual');
igual(leerNombresCsv(base.replace(/\r/g, '')).filas, esperado, 'con otro fin de renglón');
igual(leerNombresCsv(`${CAB}\n12;"Boca; el ""xeneize""\nde siempre";Fútbol;"boca, azul"\n13;River;Fútbol;`).filas.map((f) => [f.codigo, f.nombre, f.palabras, f.renglon]), [['12', 'Boca; el "xeneize" de siempre', 'boca, azul', 2], ['13', 'River', '', 4]], 'comillas de Excel');
igual(leerNombresCsv(`Código ; NOMBRE;Categoría;palabras\n1;Uno\n\n;;;\n2;Dos;C;p`).filas.map((f) => [f.codigo, f.nombre, f.categoria]), [['1', 'Uno', ''], ['2', 'Dos', 'C']], 'encabezado con tildes o mayúsculas, columnas que faltan al final y renglones vacíos');
const conAvisos = leerNombresCsv(`${CAB}\n;Sin código;x;y\n3;a;b;c;de más\n4;a;b;c;;\n`);
igual([conAvisos.filas.map((f) => f.codigo), conAvisos.avisos.length, /renglón 2/.test(conAvisos.avisos[0]) && /renglón 3 \(3\)/.test(conAvisos.avisos[1])], [['4'], 2, true], 'un renglón sin código o con columnas de más no se usa, y se dice cuál');
igual([lanza(() => leerNombresCsv('codigo,nombre,categoria,palabras\n1,a,b,c')), lanza(() => leerNombresCsv(''))].map((m) => /codigo;nombre;categoria;palabras/.test(m)), [true, true], 'separado por comas o vacío: dice qué se espera');
igual([/ningún código/.test(lanza(() => leerNombresCsv(CAB))), /comillas/.test(lanza(() => leerNombresCsv(`${CAB}\n1;"a;b;c`)))], [true, true], 'sin datos, o con comillas sin cerrar');

console.log('B. Limpiar y buscar');
igual(limpiarPalabras(' Perro, perro ;GATO\n  oso   panda,, '), 'perro, gato, oso panda', 'palabras en minúscula, sin repetir ni vacías');
igual([claveDeCodigo(' 012 '), claveDeCodigo('0'), claveDeCodigo('q01'), claveDeCodigo('Q001')], ['12', '0', 'Q01', 'Q001'], 'el código, sin ceros adelante si es un número');
igual([coincide('buho', 'Q07', 'Búho'), coincide('BÚHO', 'buho'), coincide('', null), coincide('messi', '12', undefined, 'boca')], [true, true, true, false], 'se busca sin tildes ni mayúsculas');

console.log('C. Qué va a cambiar');
const hoy = [
  { id: 'a', codigo: '1', nombre: 'Messi', categoria: 'Fútbol', palabras: 'messi' }, { id: 'b', codigo: '2' }, { id: 'c', codigo: '3', nombre: 'Tres' },
  { id: 'd', codigo: '86' }, { id: 'e', codigo: '86' }, { id: 'f', codigo: '9' }, { id: 'g', codigo: '10', nombre: 'A mano' },
];
const copia = JSON.stringify(hoy);
const p = planDeNombres(leerNombresCsv(`${CAB}\n1;Messi;Fútbol;messi\n02;Dos;Números;dos\n3;;Números;\n86;X;Y;z\n9;Uno;;\n9;Otro;;\n500;Nada;;\n10;Lista;;\n10;Lista;;`).filas, hoy);
igual(p.cambian.map((c) => [c.id, c.antes.nombre, c.despues]), [['b', '', { nombre: 'Dos', categoria: 'Números', palabras: 'dos' }], ['c', 'Tres', { nombre: 'Tres', categoria: 'Números', palabras: '' }], ['g', 'A mano', { nombre: 'Lista', categoria: '', palabras: '' }]], 'lo que cambia, en orden; una celda vacía no borra lo cargado');
igual([p.iguales, p.noEstan, p.repetidos, p.dobles, p.sinDatos], [1, ['500'], ['9'], ['86'], []], 'iguales, no encontrados, repetidos con datos distintos y códigos que hay dos veces en el catálogo');
igual(JSON.stringify(hoy) === copia, true, 'mirar no toca nada');
const pocos = planDeNombres(leerNombresCsv(`${CAB}\n2;Dos;;`).filas, hoy);
igual([pocos.cambian.map((c) => c.id), pocos.sinDatos], [['b'], ['1', '3', '9', '10', '86', '86']], 'los que no vienen quedan nombrados aparte');
const av = avisosDelPlan(p, { uno: 'modelo', varios: 'modelos' }, ['otro']);
igual([av.length, /500/.test(av[0]), /86/.test(av[2]), av[3]], [4, true, true, 'otro'], 'los avisos lo dicen');

console.log('D. Guardar');
const F = { leer: (x) => x.v, poner: (x, k, v) => { x.v[k] = v; } };
const lista = [{ id: 'a', v: { nombre: 'Messi', categoria: '', palabras: '' } }, { id: 'b', v: { nombre: 'Cambió', categoria: '', palabras: '' } }];
const r = aplicarNombres(lista, [
  { id: 'a', antes: { nombre: 'Messi' }, despues: { categoria: ' Fútbol ', palabras: 'A, a' } }, { id: 'b', antes: { nombre: 'Dos' }, despues: { nombre: 'X' } }, { id: 'zz', despues: { nombre: 'X' } }, { id: 'a' }, null,
], F);
igual([r.tocados, r.vencidos.map((x) => x.id), lista[0].v, lista[1].v.nombre], [1, ['b'], { nombre: 'Messi', categoria: 'Fútbol', palabras: 'a' }, 'Cambió'], 'pone lo elegido; lo que cambió otra PC mientras tanto no se pisa');
igual(aplicarNombres(lista, [{ id: 'a', despues: { categoria: 'Fútbol' } }, { id: 'a', despues: { categoria: 5 } }], F).tocados, 0, 'lo mismo no cuenta como cambio');

console.log(`\n${oks} OK, ${fallas} fallas`);
process.exit(fallas ? 1 : 0);
