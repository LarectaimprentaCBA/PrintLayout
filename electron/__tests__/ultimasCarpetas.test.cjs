// Ultima carpeta de cada tipo de ventana (ultimas-carpetas.cjs) + ventana de
// cargar archivos del main (elegir-archivos.cjs). Pedido de Mariano 2026-12-23:
// cargar desde Descargas y guardar en otra carpeta sin buscar la ruta cada vez.
// Cubre:
//   1) cada tipo recuerda su carpeta aparte (cargar ≠ guardar trabajo ≠ exportar);
//   2) "Guardar como" de un trabajo ya guardado abre en la carpeta de ese archivo;
//   3) carpeta recordada que ya no existe → sin carpeta inicial (como antes);
//   4) cancelar no recuerda nada;
//   5) se guarda en disco (otra "sesion" la lee) y un archivo roto no rompe;
//   6) una carpeta de red que no contesta no traba la ventana (tope de tiempo);
//   7) ventana de cargar: lista con nombre/tipo/fecha/tamaño, lee solo lo elegido,
//      filtros con "Todos los archivos", varios archivos.
// Todo en una carpeta temporal y con un dialogo falso (no abre ventanas).
// Correr:  node electron/__tests__/ultimasCarpetas.test.cjs

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { crearUltimasCarpetas, existeCarpetaPronto } = require('../ultimas-carpetas.cjs');
const { crearElegirArchivos, mimeDeNombre, limpiarFiltros } = require('../elegir-archivos.cjs');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-ultimas-carpetas-'));
const JSON_FILE = path.join(TMP, 'userData', 'ultimas-carpetas.json');
const DESCARGAS = path.join(TMP, 'Descargas');
const TRABAJOS = path.join(TMP, 'Trabajos');
const CLIENTE = path.join(TMP, 'Clientes', 'Juan');
const PDFS = path.join(TMP, 'PDFs');
for (const d of [DESCARGAS, TRABAJOS, CLIENTE, PDFS]) fs.mkdirSync(d, { recursive: true });

// Dialogo falso: anota con que opciones se abrio y contesta lo que se le diga.
function dialogoFalso() {
  const d = {
    llamadas: [],
    respuesta: null,
    showOpenDialog: async (_win, opts) => { d.llamadas.push({ tipo: 'abrir', opts }); return d.respuesta; },
    showSaveDialog: async (_win, opts) => { d.llamadas.push({ tipo: 'guardar', opts }); return d.respuesta; },
    ultima: () => d.llamadas[d.llamadas.length - 1],
  };
  return d;
}

(async () => {
  const carpetas = crearUltimasCarpetas({ archivo: () => JSON_FILE });
  const dlg = dialogoFalso();

  console.log('\n1) Cada tipo de ventana recuerda su carpeta aparte');
  {
    dlg.respuesta = { canceled: true, filePaths: [] };
    await carpetas.abrir(dlg, null, 'cargar', { properties: ['openFile'] });
    ok(dlg.ultima().opts.defaultPath === undefined, 'primera vez: sin carpeta inicial (como antes)');

    dlg.respuesta = { canceled: false, filePaths: [path.join(DESCARGAS, 'foto1.jpg'), path.join(DESCARGAS, 'foto2.jpg')] };
    await carpetas.abrir(dlg, null, 'cargar', { properties: ['openFile', 'multiSelections'] });
    ok(carpetas.ultima('cargar') === DESCARGAS, 'cargar fotos de Descargas → recuerda Descargas');

    dlg.respuesta = { canceled: false, filePath: path.join(TRABAJOS, 'pedido 1.pljob') };
    await carpetas.guardar(dlg, null, 'guardar-trabajo', { title: 'Guardar' }, { nombre: 'Sin titulo.pljob' });
    ok(dlg.ultima().opts.defaultPath === 'Sin titulo.pljob', 'primer guardado: solo el nombre (como antes)');
    ok(carpetas.ultima('guardar-trabajo') === TRABAJOS, 'guardar trabajo en Trabajos → recuerda Trabajos');
    ok(carpetas.ultima('cargar') === DESCARGAS, 'guardar un trabajo NO mueve la carpeta de cargar');

    dlg.respuesta = { canceled: true, filePaths: [] };
    await carpetas.abrir(dlg, null, 'cargar', { properties: ['openFile'] });
    ok(dlg.ultima().opts.defaultPath === DESCARGAS, 'la próxima carga abre en Descargas');

    dlg.respuesta = { canceled: true };
    await carpetas.guardar(dlg, null, 'guardar-trabajo', {}, { nombre: 'otro.pljob' });
    ok(dlg.ultima().opts.defaultPath === path.join(TRABAJOS, 'otro.pljob'), 'el próximo guardado abre en Trabajos con el nombre');

    await carpetas.guardar(dlg, null, 'exportar-pdf', {}, { nombre: 'hoja.pdf' });
    ok(dlg.ultima().opts.defaultPath === 'hoja.pdf', 'exportar PDF tiene su propia memoria (no usa la de trabajos)');
    dlg.respuesta = { canceled: false, filePath: path.join(PDFS, 'hoja.pdf') };
    await carpetas.guardar(dlg, null, 'exportar-pdf', {}, { nombre: 'hoja.pdf' });
    ok(carpetas.ultima('exportar-pdf') === PDFS && carpetas.ultima('guardar-trabajo') === TRABAJOS, 'exportar PDF a PDFs no toca la de trabajos');

    await carpetas.abrir(dlg, null, 'abrir-trabajo', { properties: ['openFile'] });
    ok(dlg.ultima().opts.defaultPath === undefined, 'abrir trabajo también va aparte (todavía sin memoria)');
  }

  console.log('\n2) Trabajo ya guardado → su carpeta, con su nombre');
  {
    dlg.respuesta = { canceled: true };
    await carpetas.guardar(dlg, null, 'guardar-trabajo', {}, { nombre: 'Juan.pljob', archivoActual: path.join(CLIENTE, 'Juan.pljob') });
    ok(dlg.ultima().opts.defaultPath === path.join(CLIENTE, 'Juan.pljob'), 'Guardar como de un trabajo guardado en Clientes\\Juan abre ahí');
    ok(carpetas.ultima('guardar-trabajo') === TRABAJOS, 'cancelado: la memoria sigue en Trabajos');

    const noExiste = path.join(TMP, 'pendrive', 'Juan.pljob');
    await carpetas.guardar(dlg, null, 'guardar-trabajo', {}, { nombre: 'Juan.pljob', archivoActual: noExiste });
    ok(dlg.ultima().opts.defaultPath === path.join(TRABAJOS, 'Juan.pljob'), 'si la carpeta del trabajo ya no está → la última de guardar trabajo');

    dlg.respuesta = { canceled: false, filePath: path.join(CLIENTE, 'Juan v2.pljob') };
    await carpetas.guardar(dlg, null, 'guardar-trabajo', {}, { nombre: 'Juan.pljob', archivoActual: path.join(CLIENTE, 'Juan.pljob') });
    ok(carpetas.ultima('guardar-trabajo') === CLIENTE, 'guardado ahí → pasa a ser la última de guardar trabajo');
  }

  console.log('\n3) Carpeta recordada que ya no existe → sin carpeta inicial');
  {
    const pendrive = path.join(TMP, 'PENDRIVE');
    fs.mkdirSync(pendrive);
    dlg.respuesta = { canceled: false, filePaths: [path.join(pendrive, 'a.pdf')] };
    await carpetas.abrir(dlg, null, 'reparar-pdf', { properties: ['openFile'] });
    ok(carpetas.ultima('reparar-pdf') === pendrive, 'recordó el pendrive');
    fs.rmdirSync(pendrive);
    dlg.respuesta = { canceled: true };
    await carpetas.abrir(dlg, null, 'reparar-pdf', { properties: ['openFile'] });
    ok(dlg.ultima().opts.defaultPath === undefined, 'pendrive sacado: abre sin carpeta inicial, sin error');
    await carpetas.guardar(dlg, null, 'reparar-pdf', {}, { nombre: 'x.pdf' });
    ok(dlg.ultima().opts.defaultPath === 'x.pdf', 'para guardar: solo el nombre');
  }

  console.log('\n4) Cancelar no recuerda');
  {
    const antes = carpetas.ultima('cargar');
    dlg.respuesta = { canceled: true, filePaths: [] };
    await carpetas.abrir(dlg, null, 'cargar', { properties: ['openFile'] });
    dlg.respuesta = { canceled: false, filePaths: [] };
    await carpetas.abrir(dlg, null, 'cargar', { properties: ['openFile'] });
    ok(carpetas.ultima('cargar') === antes, 'cancelar (o no elegir nada) deja la carpeta como estaba');
    dlg.respuesta = { canceled: true, filePath: '' };
    await carpetas.guardar(dlg, null, 'perfil-icc', {}, { nombre: 'p.icc' });
    ok(carpetas.ultima('perfil-icc') === null, 'cancelar un guardado no anota nada');
  }

  console.log('\n5) Ventanas de elegir CARPETA recuerdan la carpeta misma');
  {
    dlg.respuesta = { canceled: false, filePaths: [PDFS] };
    await carpetas.abrir(dlg, null, 'pdf-a-imagen', { properties: ['openDirectory', 'createDirectory'] });
    ok(carpetas.ultima('pdf-a-imagen') === PDFS, 'eligió PDFs → recuerda PDFs (no su carpeta de arriba)');
    dlg.respuesta = { canceled: true };
    await carpetas.abrir(dlg, null, 'pdf-a-imagen', { properties: ['openDirectory'] });
    ok(dlg.ultima().opts.defaultPath === PDFS, 'la próxima vez abre en PDFs');
  }

  console.log('\n6) Se guarda en disco por PC; archivo roto no rompe');
  {
    ok(fs.existsSync(JSON_FILE), 'existe userData/ultimas-carpetas.json');
    const otra = crearUltimasCarpetas({ archivo: () => JSON_FILE });
    ok(otra.ultima('cargar') === DESCARGAS && otra.ultima('guardar-trabajo') === CLIENTE, 'al reabrir la app se acuerda');
    ok(otra.ultima('kind raro!') === otra.ultima('cargar'), 'un tipo inválido cae en "cargar" (no inventa claves)');

    const rotoFile = path.join(TMP, 'roto', 'ultimas-carpetas.json');
    fs.mkdirSync(path.dirname(rotoFile), { recursive: true });
    fs.writeFileSync(rotoFile, '{ esto no es json', 'utf-8');
    const rota = crearUltimasCarpetas({ archivo: () => rotoFile });
    let error = null;
    try {
      dlg.respuesta = { canceled: false, filePaths: [path.join(DESCARGAS, 'x.jpg')] };
      await rota.abrir(dlg, null, 'cargar', { properties: ['openFile'] });
    } catch (err) { error = err; }
    ok(!error && dlg.ultima().opts.defaultPath === undefined, 'archivo roto: la ventana abre igual, sin carpeta');
    ok(rota.ultima('cargar') === DESCARGAS, 'y recuerda lo nuevo');
    ok(fs.readdirSync(path.dirname(rotoFile)).some((n) => n.includes('.roto-')), 'el roto quedó apartado (json-safe)');
  }

  console.log('\n7) Carpeta de red que no contesta: no traba la ventana');
  {
    const stat = fs.promises.stat;
    fs.promises.stat = () => new Promise(() => {}); // como un \\servidor caído
    const t0 = Date.now();
    const r = await existeCarpetaPronto('\\\\SERVIDOR\\compartida', 150);
    const dt = Date.now() - t0;
    fs.promises.stat = stat;
    ok(r === false && dt < 1000, `sin respuesta → "no existe" en ${dt} ms (tope 150)`);
    ok(await existeCarpetaPronto(TRABAJOS) === true, 'carpeta local que existe → sí');
    ok(await existeCarpetaPronto(path.join(TRABAJOS, 'pedido 1.pljob')) === false, 'un archivo no es carpeta');
    ok(await existeCarpetaPronto('') === false && await existeCarpetaPronto(null) === false, 'vacío → no');
  }

  console.log('\n8) Ventana de CARGAR del main (files:pick / files:read)');
  {
    const foto = path.join(DESCARGAS, 'Foto Cliente.JPG');
    const pdf = path.join(DESCARGAS, 'tarjetas.pdf');
    const heic = path.join(DESCARGAS, 'iphone.heic');
    const secreto = path.join(TMP, 'secreto.txt');
    fs.writeFileSync(foto, Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]));
    fs.writeFileSync(pdf, '%PDF-1.4 hola');
    fs.writeFileSync(heic, Buffer.alloc(100, 7));
    fs.writeFileSync(secreto, 'no');
    const ultimas = crearUltimasCarpetas({ archivo: () => path.join(TMP, 'u2', 'ultimas-carpetas.json') });
    const d = dialogoFalso();
    const elegir = crearElegirArchivos({ carpetas: ultimas, dialog: d });

    d.respuesta = { canceled: true, filePaths: [] };
    const c = await elegir.elegir(null, { kind: 'cargar', filtros: [{ name: 'Imágenes y PDF', extensions: ['jpg', 'pdf'] }], multiple: true });
    ok(c.canceled === true && ultimas.ultima('cargar') === null, 'cancelado → { canceled } y no recuerda');
    const o = d.ultima().opts;
    ok(o.properties.includes('openFile') && o.properties.includes('multiSelections'), 'multiple → multiSelections');
    ok(o.filters.length === 2 && o.filters[1].extensions[0] === '*', 'filtros + "Todos los archivos" al final');

    d.respuesta = { canceled: false, filePaths: [foto, pdf, heic] };
    const r = await elegir.elegir(null, { kind: 'cargar', filtros: [], multiple: true });
    ok(r.ok && r.archivos.length === 3, 'devuelve los 3 elegidos, en orden');
    const [a, b, h] = r.archivos;
    const st = fs.statSync(foto);
    ok(a.name === 'Foto Cliente.JPG' && a.type === 'image/jpeg' && a.size === 6 && a.lastModified === Math.floor(st.mtimeMs), 'foto: nombre, tipo, tamaño y fecha como la <input>');
    ok(b.type === 'application/pdf' && h.type === 'image/heic', 'tipos de PDF y HEIC');
    ok(ultimas.ultima('cargar') === DESCARGAS, 'recordó Descargas');
    const bytes = await elegir.leer(foto);
    ok(Buffer.compare(bytes, fs.readFileSync(foto)) === 0, 'files:read devuelve los bytes exactos');
    let e1 = null; try { await elegir.leer(secreto); } catch (err) { e1 = err; }
    ok(!!e1, 'no deja leer un archivo que no se eligió');
    let e2 = null; try { await elegir.leer(foto); } catch (err) { e2 = err; }
    ok(!!e2, 'cada elegido se lee una sola vez');

    d.respuesta = { canceled: false, filePaths: [pdf] };
    await elegir.elegir(null, { kind: 'color-escaneo', filtros: [] });
    ok(!d.ultima().opts.properties.includes('multiSelections'), 'sin multiple → un solo archivo');
    ok(ultimas.ultima('color-escaneo') === DESCARGAS && ultimas.ultima('color-archivos') === null, 'lo de color va aparte');

    ok(mimeDeNombre('a.PNG') === 'image/png' && mimeDeNombre('a.cube') === '' && mimeDeNombre('a.txt') === 'text/plain', 'tipos por extensión');
    const lf = limpiarFiltros([{ name: 'X', extensions: ['.JPG', 'png', '../mal', '*'] }, { name: 'Y', extensions: ['Pdf'] }]);
    ok(lf.length === 2 && lf[0].name === 'Y' && lf[0].extensions[0] === 'pdf' && lf[1].name === 'Todos los archivos', 'filtros raros se limpian');
  }

  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${pass} ok, ${fail} fallas`);
  process.exit(fail ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
