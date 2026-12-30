// SELLOS, entrega 2, punto 3: preparar los dibujos y el catálogo ("Cargar carpeta").
// Correr: node electron/sellos/__tests__/catalogo.test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { leerDibujoSvg, cajaDelDibujo } from '../../../src/sellos/svgDibujo.js';
import { APARATOS, ORIENTACIONES, armarSello, enMayusculas, leerMetricas } from '../../../src/sellos/armadoSello.js';
import { prepararDibujo, parteFina, svgLimpio } from '../../../src/sellos/prepararDibujo.js';

const { crearCatalogo, codigoDe, DATOS_POR_APARATO } = createRequire(import.meta.url)('../catalogo.cjs');
const motor = await createRequire(import.meta.url)('../motor.cjs').cargarMotor();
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

  {
    const gordo = (cod) => ({ codigo: cod, origen: 'gordo' + cod, texto: 'x'.repeat(2100000), archivo: cod + '.svg' });
    const g = cat.comparar([gordo('Q01'), gordo('Q77'), { codigo: 'Q02', origen: 'q', texto: 'x' }], 2 * 1024 * 1024);
    ok(g.grandes.map((q) => q.codigo).join() === 'Q01,Q77' && !g.ausentes.some((q) => q.codigo === 'Q01') && g.cambiados.length === 1 && !g.nuevos.length, 'más de 2 MB: sale como "no entra" y NO como "no viene en la carpeta"');
  }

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

  console.log('Código editable');
  {
    const k = crearCatalogo(path.join(dir, 'codigos')); const A = (cod, t) => ({ codigo: cod, origen: t, texto: svg(rect(0, 0, 9, 9)) });
    k.aplicar({ entradas: [A('Q01', 'uno'), A('Q02', 'dos')].map(entrada) });
    k.editar('dib_q01', { codigo: ' hu-01 ' });
    ok(k.listar()[0].codigo === 'HU-01' && k.listar()[0].nombre === 'HU-01', 'se cambia el código (y el nombre, si era el código)');
    ok(lanza(() => k.editar('dib_q01', { codigo: 'q02' })) && lanza(() => k.editar('dib_q01', { codigo: 'a/b' })), 'código repetido o con caracteres raros: no');
    let x = k.comparar([A('Q01', 'uno'), A('Q02', 'dos')]);
    ok(x.iguales.length === 2 && !x.nuevos.length && !x.ausentes.length, 'con otro código, su archivo se reconoce por el contenido');
    x = k.comparar([A('Q01', 'otro'), A('Q02', 'dos')]);
    ok(x.nuevos.length === 1 && x.ausentes[0]?.codigo === 'HU-01', 'un Q01 distinto es nuevo');
    k.aplicar({ entradas: x.nuevos.map(entrada) });
    ok(new Set(k.listar().map((d) => d.id)).size === 3, 'y no pisa el id del primero');
    ok(k.comparar([A('HU-01', 'uno'), A('Q90', 'uno'), A('Q01', 'otro'), A('Q02', 'dos')]).nuevos.map((d) => d.codigo).join() === 'Q90', 'copia de otro que también viene: es nuevo');
  }

  console.log('Tipografías y sugeridos');
  {
    const base = path.join(dir, 'juego'); const k = crearCatalogo(base); k.iniciar();
    const T = k.tipografias(); const S = k.sugeridos();
    ok(T.map((t) => t.familia).join() === 'Arimo,Arimo negrita,Tinos cursiva,Comic Neue negrita,Chewy' && T.every((t) => t.activo && fs.existsSync(k.rutaDeTipografia(t))), 'arranca con las cinco');
    ok(S.length === 7 && S.map((s) => `${s.aparato} ${s.tipografia_id} ${s.mayusculas ? 'MAY' : 'min'} ${s.datos.map((d) => d.texto + (d.relleno === 'puntos' ? '…' : '')).join('/')}`).join('|')
      === '910 comic-neue-negrita MAY |910 comic-neue-negrita min |910 arimo min Hoja N°…|910 tinos-cursiva min Grado|901 chewy min Hoja N°…|901 chewy MAY Grado/Mat./Hoja|901 comic-neue-negrita MAY Grado/Mat./Hoja', 'y con los siete de la orden');
    ok(S.every((s) => { const r = armarSello({ ...s, nombre: s.mayusculas ? enMayusculas('Mariano') : 'Mariano', tipografia: leerMetricas(fs.readFileSync(k.rutaDeTipografia(T.find((t) => t.id === s.tipografia_id)))) }); return r.entra; }), 'los siete entran con un nombre común');
    ok(Object.keys(APARATOS).every((a) => APARATOS[a].datos === DATOS_POR_APARATO[a]) && ORIENTACIONES.length === 2, 'los topes de datos son los de las reglas');
    const buf = fs.readFileSync(k.rutaDeTipografia(T[0]));
    ok(/ya está/.test(lanza(() => k.agregarTipografia({ familia: 'Otra', bytes: buf }))?.message) && lanza(() => k.agregarTipografia({ familia: 'X', bytes: Buffer.alloc(500) })), 'repetida o que no es .ttf: no entra');
    const n1 = k.agregarTipografia({ familia: ' Ñandú  Fina ', bytes: Buffer.concat([buf, Buffer.from([0])]) });
    ok(n1.id === 'tip_nandu-fina' && n1.familia === 'Ñandú Fina' && n1.orden === 6 && fs.readFileSync(k.rutaDeTipografia(n1)).length === buf.length + 1, 'se suma otra, al final');
    k.editarTipografia('arimo', { activo: false }); k.iniciar();
    ok(k.tipografias().length === 6 && k.tipografias()[0].activo === false, 'abrir de nuevo no pisa lo cambiado');
    for (const t of k.tipografias().slice(1, -1)) k.editarTipografia(t.id, { activo: false });
    ok(/única/.test(lanza(() => k.editarTipografia(n1.id, { activo: false }))?.message), 'la última prendida no se puede apagar');
    const malos = [{ nombre: '' }, { aparato: '900' }, { orientacion: 'x' }, { tipografia_id: 'no' }, { dibujo_id: 'no' }, { datos: [{ texto: 'a', relleno: 'puntos' }, { texto: 'b', relleno: 'puntos' }] }, { datos: [{ texto: ' ', relleno: 'puntos' }] }, { datos: [{ texto: 'a', relleno: 'z' }] }, { id: 'no' }];
    const bien = { nombre: 'Uno', aparato: '910', orientacion: 'vertical', tipografia_id: 'arimo', datos: [{ texto: ' Hoja  N° ', relleno: 'puntos' }] };
    ok(malos.every((m) => lanza(() => k.guardarSugerido({ ...bien, ...m }, motor))) && k.sugeridos().length === 7, 'un sugerido mal armado no se guarda');
    const s = k.guardarSugerido(bien, motor);
    ok(s.orden === 8 && s.activo && s.dibujo_id === null && s.datos[0].texto === 'Hoja N°', 'se crea');
    k.guardarSugerido({ id: s.id, nombre: 'Dos', activo: false }, motor);
    ok(k.sugeridos().length === 8 && k.sugeridos()[7].nombre === 'Dos' && k.sugeridos()[7].aparato === '910', 'se cambia sin perder lo demás');
    const largo = [{ texto: 'Escuela Normal Superior Carbó de Córdoba', relleno: 'ninguno' }];
    ok(/no se puede armar, no entra/.test(lanza(() => k.guardarSugerido({ ...bien, datos: largo }, motor))?.message) && /no tiene 漢/.test(lanza(() => k.guardarSugerido({ ...bien, datos: [{ texto: '漢', relleno: 'ninguno' }] }, motor))?.message) && k.sugeridos().length === 8, 'no entra, o lleva una letra que la tipografía no tiene: no se guarda, con el motivo');
    k.guardarSugerido({ id: s.id, activo: true }, motor);
    { const lista = path.join(base, 'sugeridos-index.json'); const l = JSON.parse(fs.readFileSync(lista, 'utf8')); l.find((q) => q.id === s.id).datos = largo; fs.writeFileSync(lista, JSON.stringify(l)); }
    k.guardarSugerido({ id: s.id, activo: false }, motor); k.guardarSugerido({ id: s.id, orden: 9 }, motor);
    ok(/no se puede armar/.test(lanza(() => k.guardarSugerido({ id: s.id, activo: true }, motor))?.message) && k.sugeridos()[7].activo === false, 'uno que dejó de entrar se puede apagar y mover, pero no prender');
    const deAntes = { ...k.sugeridos()[0] }; k.guardarSugerido({ ...deAntes, nombre: 'A' }, motor);
    ok(k.sugeridos()[0].nombre === 'A' && (() => { const v = { ...k.sugeridos()[0], actualizado: 'ayer' }; return /otra PC/.test(lanza(() => k.guardarSugerido(v, motor))?.message); })(), 'si otra PC lo cambió mientras se editaba, no se pisa');
    k.borrarSugerido(s.id); ok(k.sugeridos().length === 7 && k.todosLosSugeridos().length === 8 && lanza(() => k.guardarSugerido({ id: s.id }, motor)), 'borrado: no se ve más, pero queda marcado para apagarlo en la web');
    const otra = crearCatalogo(path.join(dir, 'juego2')); otra.iniciar(); ok(otra.sugeridos().map((q) => q.id).join() === S.map((q) => q.id).join(), 'en dos PC, los de siempre tienen el mismo id');
    for (const f of ['tipografias-index.json', 'sugeridos-index.json']) { fs.rmSync(path.join(base, f + '.bak'), { force: true }); fs.writeFileSync(path.join(base, f), '{roto'); }
    ok(lanza(() => k.iniciar()) && lanza(() => k.sugeridos()) && fs.readFileSync(path.join(base, 'tipografias-index.json'), 'utf8') === '{roto', 'una lista dañada no se reemplaza por la de fábrica');
  }

  console.log('D. Los del fabricante');
  {
    const reglas = await createRequire(import.meta.url)('../../nombres-csv.cjs').cargarReglas();
    const c2 = crearCatalogo(path.join(dir, 'nombres')); c2.aplicar({ entradas: ['Q01', 'Q02'].map((codigo) => ({ codigo, origen: codigo, ...prepararDibujo(svg(rect(0, 0, 50, 50))) })) });
    let n = c2.nombrar([{ id: 'dib_q01', antes: { nombre: '', categoria: '', palabras: '' }, despues: { nombre: ' Huellas  de perro', categoria: 'Animales', palabras: 'Perro; huella,perro' } }, { id: 'dib_q02', antes: { nombre: 'Otro' }, despues: { nombre: 'X' } }, { id: 'no', despues: { nombre: 'X' } }], reglas);
    const [d1b, d2b] = c2.listar();
    ok(n.tocados === 1 && n.vencidos.join() === 'Q02' && d1b.nombre === 'Huellas de perro' && d1b.palabras === 'perro, huella' && d2b.nombre === 'Q02', 'nombres de una lista: limpios, y el que cambió otra PC no se toca');
    n = c2.nombrar([{ id: 'dib_q01', despues: { nombre: '' } }], reglas);
    ok(n.tocados === 1 && c2.listar()[0].nombre === 'Q01' && c2.listar()[0].categoria === 'Animales', 'borrar el nombre a mano vuelve al código');
  }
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
