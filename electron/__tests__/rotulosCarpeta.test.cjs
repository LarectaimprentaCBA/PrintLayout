// "Cargar carpeta" de Rótulos escolares, la parte de disco (rotulos-carpeta.cjs).
// Pedido de Mariano 2026-12-28: 91 modelos × 3 tamaños para cargar de una vez.
// Cubre:
//   1) el nombre del archivo dice número y tamaño ("12-mediano.png");
//   2) listar la carpeta: agrupa por modelo, ordena por número, entra a las
//      subcarpetas directas, avisa lo que no entendió y lo repetido;
//   3) leer una imagen: solo las que salieron del listado (nada de afuera);
//   4) copia de resguardo del catálogo antes de reemplazarlo;
//   5) orden de los modelos.
// Todo en una carpeta temporal, con archivos de mentira.
// Correr:  node electron/__tests__/rotulosCarpeta.test.cjs

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { leerNombre, listarCarpeta, rutasListadas, leerImagen, respaldarModelos, ordenarPorIds } = require('../rotulos-carpeta.cjs');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };
const tira = (fn) => { try { fn(); return null; } catch (e) { return e.message || 'error'; } };
const m2Chico = (l) => l.modelos.find((m) => m.numero === '2').archivos.chico.rel;

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-rotulos-carpeta-'));
const escribir = (rel, contenido = 'x') => {
  const f = path.join(TMP, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, contenido);
  return f;
};

try {
  console.log('1. El nombre del archivo');
  {
    const igual = (n, numero, tamano, ext) => { const r = leerNombre(n); return !!r && r.numero === numero && r.tamano === tamano && r.ext === ext; };
    ok(igual('12-mediano.png', '12', 'intermedio', 'png'), '"12-mediano.png" → modelo 12, mediano');
    ok(igual('1 grande.png', '1', 'grande', 'png'), '"1 grande.png" → modelo 1, grande');
    ok(igual('07_chico.JPG', '7', 'chico', 'jpg'), '"07_chico.JPG" → modelo 7, chico (sin el cero, sin importar mayúsculas)');
    ok(igual('3medio.jpeg', '3', 'intermedio', 'jpg'), '"3medio.jpeg" → mediano');
    ok(igual('45 - Intermedio.png', '45', 'intermedio', 'png'), '"45 - Intermedio.png" → mediano');
    ok(igual('9.chica.png', '9', 'chico', 'png') && igual('9 gde.png', '9', 'grande', 'png'), '"chica" y "gde" también se entienden');
    ok(leerNombre('grande.png') === null, 'sin número → no es un rótulo');
    ok(leerNombre('12.png') === null, 'sin tamaño → no es un rótulo');
    ok(leerNombre('12-enorme.png') === null, 'tamaño desconocido → no');
    ok(leerNombre('12-grande.pdf') === null, 'un PDF → no');
    ok(leerNombre('12-grande copia.png') === null, 'con palabras de más → no (se avisa, no se adivina)');
    ok(leerNombre('') === null && leerNombre(null) === null, 'vacío → no');
  }

  console.log('2. Listar la carpeta');
  const CARPETA = path.join(TMP, 'modelos');
  {
    escribir('modelos/10-grande.png', 'gggg');
    escribir('modelos/10-mediano.png', 'mm');
    escribir('modelos/10-chico.png', 'c');
    escribir('modelos/2-grande.png');
    escribir('modelos/2-chico.jpg');
    escribir('modelos/2 CHICO.png'); // repetido del anterior (mismo modelo y tamaño)
    escribir('modelos/foto de la abuela.png');
    escribir('modelos/precios.pdf');
    escribir('modelos/medianos/33-mediano.png');
    escribir('modelos/medianos/33-grande.jpeg', 'jj');
    escribir('modelos/medianos/mas adentro/44-grande.png'); // dos niveles: no se mira
    escribir('modelos/.oculta/55-grande.png');
    const l = listarCarpeta(CARPETA);
    ok(l.carpeta === path.resolve(CARPETA), 'devuelve la carpeta');
    ok(l.modelos.map((m) => m.numero).join(',') === '2,10,33', `modelos por número, no por letra (${l.modelos.map((m) => m.numero).join(',')})`);
    const m10 = l.modelos.find((m) => m.numero === '10');
    ok(Object.keys(m10.archivos).sort().join(',') === 'chico,grande,intermedio', 'el 10 tiene los tres tamaños');
    ok(m10.archivos.grande.rel === '10-grande.png' && m10.archivos.grande.bytes === 4 && m10.archivos.grande.ext === 'png', 'cada archivo con su ruta, peso y tipo');
    const m2 = l.modelos.find((m) => m.numero === '2');
    ok(!m2.archivos.intermedio && !!m2.archivos.grande && !!m2.archivos.chico, 'al 2 le falta el mediano (y se lista igual)');
    ok(l.modelos.find((m) => m.numero === '33').archivos.grande.ext === 'jpg', 'un .jpeg entra como JPG');
    ok(l.modelos.find((m) => m.numero === '33').archivos.intermedio.rel === 'medianos/33-mediano.png', 'entra a la subcarpeta directa');
    ok(!l.modelos.some((m) => m.numero === '44'), 'no baja dos niveles');
    ok(!l.modelos.some((m) => m.numero === '55'), 'no mira carpetas ocultas');
    ok(l.ignorados.length === 2, `avisa lo que dejó afuera (${l.ignorados.length})`);
    ok(l.ignorados.some((i) => i.nombre === 'foto de la abuela.png' && /número y tamaño/.test(i.motivo)), 'una imagen con otro nombre: dice por qué');
    ok(l.ignorados.some((i) => /repetido/.test(i.motivo)), 'el repetido: dice con cuál choca');
    ok(!l.ignorados.some((i) => /pdf/.test(i.nombre)), 'lo que no es imagen no se nombra');
    ok(tira(() => listarCarpeta(path.join(CARPETA, '10-grande.png'))) !== null, 'un archivo en vez de una carpeta → error');
    ok(tira(() => listarCarpeta(path.join(TMP, 'no-existe'))) !== null, 'una carpeta que no existe → error');
    fs.mkdirSync(path.join(TMP, 'vacia'));
    ok(listarCarpeta(path.join(TMP, 'vacia')).modelos.length === 0, 'carpeta vacía → ningún modelo');
  }

  console.log('3. Leer una imagen (solo las listadas)');
  {
    const l = listarCarpeta(CARPETA);
    const permitidas = rutasListadas(l);
    ok(permitidas.size === 7, `las listadas: ${permitidas.size}`);
    const r = leerImagen(CARPETA, permitidas, '10-grande.png');
    ok(r.ext === 'png' && r.bytes === 4 && r.dataUrl === `data:image/png;base64,${Buffer.from('gggg').toString('base64')}`, 'devuelve la imagen entera');
    ok(leerImagen(CARPETA, permitidas, 'medianos/33-grande.jpeg').dataUrl.startsWith('data:image/jpeg;base64,'), 'el JPG sale como JPG');
    const repetido = l.ignorados.find((i) => /repetido/.test(i.motivo)).nombre;
    ok(tira(() => leerImagen(CARPETA, permitidas, repetido)) !== null && permitidas.has(m2Chico(l)), 'del repetido se lee el que quedó en la lista, no el otro');
    ok(leerImagen(CARPETA, permitidas, 'medianos/33-mediano.png').bytes === 1, 'también la de la subcarpeta');
    escribir('secreto.png', 'no');
    ok(tira(() => leerImagen(CARPETA, permitidas, '../secreto.png')) !== null, 'un archivo de afuera de la carpeta → no');
    ok(tira(() => leerImagen(CARPETA, new Set(['../secreto.png']), '../secreto.png')) !== null, 'ni aunque estuviera en la lista');
    ok(tira(() => leerImagen(CARPETA, permitidas, 'foto de la abuela.png')) !== null, 'uno de la carpeta que no se listó → no');
    ok(tira(() => leerImagen(CARPETA, permitidas, path.join(CARPETA, '10-grande.png'))) !== null, 'una ruta completa → no');
    ok(tira(() => leerImagen(null, permitidas, '10-grande.png')) !== null && tira(() => leerImagen(CARPETA, null, '10-grande.png')) !== null, 'sin carpeta elegida → no');
  }

  console.log('4. Copia de resguardo del catálogo');
  {
    const CAT = path.join(TMP, 'catalogo');
    ok(respaldarModelos(CAT) === null, 'catálogo que no existe → no hay nada que resguardar');
    const indice = JSON.stringify([{ id: 'rot_a', nombre: '50' }, { id: 'rot_b', nombre: '15' }], null, 2);
    escribir('catalogo/models-index.json', indice);
    escribir('catalogo/models/rot_a/grande.png', 'arte-a');
    escribir('catalogo/models/rot_b/chico.png', 'arte-b');
    escribir('catalogo/fonts/letra.ttf', 'ttf');
    const cuando = new Date(2026, 11, 28, 9, 5, 7);
    const r = respaldarModelos(CAT, cuando);
    ok(r && r.modelos === 2, 'dice cuántos modelos copió');
    ok(r.carpeta === path.join(CAT, 'respaldos', 'modelos-20261228-090507'), `carpeta con fecha y hora (${path.basename(r.carpeta)})`);
    ok(fs.readFileSync(path.join(r.carpeta, 'models-index.json'), 'utf8') === indice, 'el índice, igual');
    ok(fs.readFileSync(path.join(r.carpeta, 'models', 'rot_a', 'grande.png'), 'utf8') === 'arte-a' && fs.readFileSync(path.join(r.carpeta, 'models', 'rot_b', 'chico.png'), 'utf8') === 'arte-b', 'los artes, iguales');
    ok(!fs.existsSync(path.join(r.carpeta, 'fonts')), 'las tipografías no (no se tocan al cargar modelos)');
    ok(fs.readFileSync(path.join(CAT, 'models-index.json'), 'utf8') === indice && fs.existsSync(path.join(CAT, 'models', 'rot_a', 'grande.png')), 'el original queda como estaba');
    const r2 = respaldarModelos(CAT, cuando);
    ok(r2.carpeta !== r.carpeta && fs.existsSync(r.carpeta) && fs.existsSync(r2.carpeta), 'dos copias en el mismo segundo no se pisan');
    ok(!fs.existsSync(path.join(r2.carpeta, 'models', 'respaldos')), 'y una copia no se mete adentro de otra');

    const ROTO = path.join(TMP, 'roto');
    escribir('roto/models-index.json', '{ esto no es una lista');
    escribir('roto/models/rot_x/grande.png', 'arte-x');
    const rr = respaldarModelos(ROTO, cuando);
    ok(rr && rr.modelos === 0 && fs.readFileSync(path.join(rr.carpeta, 'models-index.json'), 'utf8') === '{ esto no es una lista', 'un índice roto se resguarda tal cual');
    ok(fs.existsSync(path.join(rr.carpeta, 'models', 'rot_x', 'grande.png')), 'con sus artes');

    const VACIO = path.join(TMP, 'sinmodelos');
    escribir('sinmodelos/models-index.json', '[]');
    ok(respaldarModelos(VACIO, cuando) === null && !fs.existsSync(path.join(VACIO, 'respaldos')), 'catálogo sin modelos → no crea carpetas vacías');
  }

  console.log('5. Orden de los modelos');
  {
    const lista = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    const ids = (l) => l.map((m) => m.id).join('');
    ok(ids(ordenarPorIds(lista, ['c', 'a'])) === 'cabd', 'primero los pedidos, en ese orden; después el resto como estaba');
    ok(ids(ordenarPorIds(lista, ['z', 'd', 'd', 'b'])) === 'dbac', 'un id que no existe o repetido se ignora');
    ok(ids(ordenarPorIds(lista, [])) === 'abcd' && ids(ordenarPorIds(lista, null)) === 'abcd', 'sin orden pedido → igual');
    ok(ordenarPorIds(null, ['a']).length === 0, 'lista vacía → vacía');
    ok(ordenarPorIds(lista, ['d', 'c', 'b', 'a']).length === 4 && ids(lista) === 'abcd', 'no pierde ninguno ni toca la lista original');
  }
} finally {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* temporal */ }
}

console.log(`\n${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
