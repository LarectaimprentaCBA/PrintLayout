// Rótulos: nombre, categoría y palabras de cada modelo (contrato web §16.8), y la lista de
// modelos dañada o que no se puede leer. Todo en una carpeta temporal.
// Correr: node electron/__tests__/rotulosNombres.test.cjs
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-nombres-'));
const orig = Module._load;
Module._load = function (r, ...x) { return r === 'electron' ? { app: { getPath: () => TMP } } : orig.call(this, r, ...x); };
const store = require('../rotulos-store.cjs');
const R = require('../rotulos-carpeta.cjs');
const { cargarReglas } = require('../nombres-csv.cjs');

let oks = 0; let fallas = 0;
const igual = (a, b, m) => { if (JSON.stringify(a) === JSON.stringify(b)) oks += 1; else { fallas += 1; console.log(`  FALLA ${m}\n    ${JSON.stringify(a)}\n    ${JSON.stringify(b)}`); } };
const lanza = (f) => { try { f(); return ''; } catch (e) { return e.message; } };
console.error = () => {}; console.warn = () => {};

(async () => {
  const reglas = await cargarReglas();
  const CAT = path.join(TMP, 'Rotulos'); fs.mkdirSync(CAT);
  const compartida = (d) => fs.writeFileSync(path.join(TMP, 'rotulos-config.json'), JSON.stringify({ rotulosSharedDir: d }));
  compartida(CAT);
  const idx = path.join(CAT, 'models-index.json');
  const de = (id) => store.listModels().find((m) => m.id === id);
  const nombres = (id) => { const m = de(id); return [m.nombre, m.titulo, m.categoria, m.palabras]; };

  console.log('A. Nombres');
  igual(store.listas(), { modelos: [], tipografias: [], deCopia: [], problemas: [] }, 'un catálogo nuevo no es un problema');
  const dir = (id) => path.join(CAT, 'models', id);
  for (const id of ['a', 'b']) { fs.mkdirSync(dir(id), { recursive: true }); fs.writeFileSync(path.join(dir(id), 'g.png'), id); store.saveModel({ id, nombre: id === 'a' ? '1' : '2', sizes: { grande: { arteFile: 'g.png', textBox: { x: 1, y: 1, w: 5, h: 5, rotation: 0 } } } }); }
  const fecha = de('a').updatedAt;
  const copia = R.respaldarIndice(CAT, new Date(2026, 11, 30, 10, 0, 0), 'nombres');
  const viejo = R.respaldarModelos(CAT, new Date(2026, 11, 30, 9, 0, 0)).carpeta;
  let r = store.nombrarModelos([{ id: 'a', antes: { nombre: '', categoria: '', palabras: '' }, despues: { nombre: 'Messi', categoria: 'Fútbol', palabras: 'Messi, ARGENTINA' } }, { id: 'b', antes: { nombre: 'otro' }, despues: { nombre: 'X' } }], reglas);
  igual([r.tocados, r.vencidos, nombres('a'), nombres('b')], [1, ['2'], ['1', 'Messi', 'Fútbol', 'messi, argentina'], ['2', null, null, null]], 'el nombre va aparte: el número no cambia; el que cambió otra PC no se toca');
  igual(de('a').updatedAt, fecha, 'no cuenta como cambio del modelo (no cambia cómo se imprime)');
  store.saveModel({ id: 'a', nombre: '1', thumb: null, sizes: de('a').sizes });
  store.anotarModelos([{ id: 'a', sizes: { grande: { textBox: { x: 2, y: 2, w: 5, h: 5 } } } }]); store.reorderModels(['b', 'a']);
  igual(nombres('a'), ['1', 'Messi', 'Fútbol', 'messi, argentina'], 'volver a guardarlo, cargar la carpeta, anotar u ordenar los conserva');

  console.log('B. Copias');
  igual(R.listarRespaldos(CAT).map((x) => [path.basename(copia) === x.nombre, !!x.soloNombres, !!x.soloLista]), [[true, true, true], [false, false, false]], 'la copia de antes de importar se ve como tal');
  igual(R.restaurarNombres(CAT, path.basename(copia), { simular: true }).modelos, 1, 'dice cuántos cambiarían');
  const caja = JSON.stringify(de('a').sizes);
  r = R.restaurarNombres(CAT, path.basename(copia), { escribirIndice: store.reemplazarModelos, ahora: new Date(2026, 11, 30, 11, 0, 0) });
  igual([r.modelos, nombres('a'), JSON.stringify(de('a').sizes) === caja, /nombres-20261230-110000/.test(r.copiaDeHoy)], [1, ['1', null, null, null], true, true], 'vuelve sólo los nombres, con copia de los de hoy');
  R.restaurarNombres(CAT, path.basename(r.copiaDeHoy), { escribirIndice: store.reemplazarModelos, ahora: new Date(2026, 11, 30, 12, 0, 0) });
  igual(nombres('a')[1], 'Messi', 'y se puede deshacer');
  igual(/no es una copia/.test(lanza(() => R.restaurarNombres(CAT, '../models-index.json'))), true, 'no acepta otra cosa');
  R.restaurarRespaldo(CAT, path.basename(viejo), { escribirIndice: store.reemplazarModelos, ahora: new Date(2026, 11, 30, 13, 0, 0) });
  igual(nombres('a')[1], 'Messi', 'volver a un respaldo de antes de los nombres no los pierde');

  console.log('C. Lista dañada, o que no se puede leer');
  const cambiar = {
    guardar: () => store.saveModel({ id: 'z', nombre: '9' }), anotar: () => store.anotarModelos([{ id: 'a', sizes: { grande: { arteIncluyeRecuadro: true } } }]),
    ordenar: () => store.reorderModels(['a']), nombrar: () => store.nombrarModelos([{ id: 'a', despues: { nombre: 'Y' } }], reglas), borrar: () => store.removeModel('a'), comprobar: () => store.comprobarLista('modelos'),
  };
  const sana = fs.readFileSync(idx, 'utf8');
  fs.writeFileSync(idx, '{cortada');
  const bak = fs.readFileSync(`${idx}.bak`, 'utf8');
  igual([store.listas().deCopia, store.listas().modelos.length], [['modelos'], 2], 'dañada: se ve la copia anterior y se avisa');
  for (const [n, f] of Object.entries(cambiar)) igual([/lista de modelos está dañada.*no se cambió nada/.test(lanza(f)), fs.readFileSync(idx, 'utf8'), fs.readFileSync(`${idx}.bak`, 'utf8') === bak], [true, '{cortada', true], `${n}: frena y no toca nada`);
  igual(lanza(() => store.addFont({ id: 'f', familia: 'F' })), '', 'la otra lista, que está sana, se puede cambiar');
  igual([store.darPorBuenas(), store.listas().deCopia, store.listModels().length, fs.readdirSync(CAT).some((f) => /models-index\.json\.roto-/.test(f)), lanza(cambiar.nombrar)], [['modelos'], [], 2, true, ''], 'revisada: pasa a ser la lista, la dañada queda aparte y ya se puede cambiar');
  igual(store.darPorBuenas(), [], 'sin nada dañado no hace nada');

  // Mientras otra PC guarda, por un instante sólo está la copia: eso no es un daño.
  fs.writeFileSync(idx, sana); fs.writeFileSync(`${idx}.bak`, sana); fs.renameSync(idx, `${idx}.x`);
  const { Worker } = require('node:worker_threads');
  const w = new Worker('const fs=require("fs");const{workerData:d}=require("worker_threads");setTimeout(()=>fs.renameSync(d+".x",d),120)', { eval: true, workerData: idx });
  await new Promise((s) => w.once('online', s));
  igual(store.listas().deCopia, [], 'otra PC guardando en ese momento: se espera, no se avisa');
  await new Promise((s) => w.once('exit', s));

  fs.renameSync(CAT, `${CAT}-x`);
  const l = store.listas();
  igual([l.modelos, l.problemas.length, /No se pudo leer la lista de modelos .*revisá que la carpeta/.test(l.problemas[0])], [[], 2, true], 'sin red: lo dice (no es "no hay modelos")');
  for (const [n, f] of Object.entries(cambiar)) igual([/No se pudo leer la lista de modelos.*No se cambió nada/.test(lanza(f)), fs.existsSync(CAT)], [true, false], `${n} sin red: frena y no crea nada`);
  fs.renameSync(`${CAT}-x`, CAT);
  igual([store.listas().problemas, nombres('a')[1]], [[], 'Messi'], 'al volver la red está todo');
  fs.writeFileSync(idx, '{'); fs.writeFileSync(`${idx}.bak`, '{');
  igual([store.listas().problemas.length, /No se pudo leer/.test(lanza(cambiar.guardar)), fs.readFileSync(idx, 'utf8')], [1, true, '{'], 'dañada y sin copia buena: tampoco se pisa');

  console.log('D. El proceso principal');
  const main = fs.readFileSync(path.join(__dirname, '../main.cjs'), 'utf8');
  const tramo = (canal) => { const i = main.indexOf(`ipcMain.handle('${canal}'`); return main.slice(i, main.indexOf('\n});', i)); };
  igual(['rotulos:model-save', 'rotulos:models-anotar', 'rotulos:models-respaldar', 'rotulos:nombres-guardar'].map((c) => { const t = tramo(c); const i = t.indexOf("comprobarLista('modelos')"); return i > 0 && i < Math.min(...['ensureDirs', 'respaldarIndice(', 'respaldarModelos('].map((x) => (t.indexOf(x) < 0 ? 1e9 : t.indexOf(x)))); }), [true, true, true, true], 'comprueba la lista antes de copiar o pisar nada');
  const t = tramo('rotulos:font-add'); igual(t.indexOf("comprobarLista('tipografías')") > 0 && t.indexOf("comprobarLista('tipografías')") < t.indexOf('copyFileSync'), true, 'y con las tipografías, igual');

  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${oks} OK, ${fallas} fallas`); process.exit(fallas ? 1 : 0);
})().catch((e) => { process.stdout.write(`${e.stack}\n`); process.exit(1); });
