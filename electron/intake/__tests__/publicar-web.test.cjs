// Publicar archivos para la web: CON CACHÉ y SIN ROMPER LA WEB (órdenes del
// 28/12/2026).
//
// Corre el código real (intake/publicar-web.cjs + el cliente intake/supabase.cjs)
// contra un Supabase DE MENTIRA (supabase-falso.cjs, un servidor en esta PC, con
// reloj propio). Nada toca la web de verdad.
//
// Los cuatro casos de la orden "Publicar sin romper la web":
//   CASO 1  el archivo viejo NO se borra en la misma publicación; se borra en
//           una publicación de más de un día después; la misma pasada limpia los
//           sueltos de antes. Arte, tipografías y mazos.   → A, C, F2, G, I, J
//   CASO 2  falta un archivo en esta PC: lo publicado de ese tamaño no se toca
//           (ni tabla ni archivo) y se informa con nombre.  → F3, F4, F5
//   CASO 3  dos PC a la vez: antes de escribir una fila se pide cada archivo que
//           nombra, también el que "no cambió".             → A, B, K
//   CASO 4  (el error de "Arreglar ahora" queda en pantalla) es de la ventana:
//           src/lib/__tests__/mazosWebAvisos.test.mjs.
//
// Y lo de la orden anterior (caché), que sigue valiendo:
//   A) lo ya publicado a la vieja pasa solo a caché de un año;
//   B) publicar de nuevo sin cambios no sube nada;
//   C) cambia un arte y una tipografía → solo esos suben, con nombre nuevo;
//   D) fallas a mitad → la tabla nunca nombra un archivo que no existe;
//   E) Supabase no respeta el caché → se avisa (y se reintenta la próxima);
//   F) lo que no es nuestro no se borra; tamaño quitado; archivos que faltan;
//   G) imagen de los mazos de /busca2;
//   H) piezas sueltas (huella, direcciones, max-age, listado, anotador);
//   I) lo que está en la web pero no en el catálogo de esta PC;
//   J) la limpieza, caso por caso;
//   K) dos PC publicando a la vez.
//
// Y la orden del 29/12/2026 ("que publicar no pueda romper nada"):
//   PUNTO 1a  qué archivo nombra una dirección se saca de su FORMA, no del
//             dominio escrito en la configuración.            → N1, H
//   PUNTO 1b  una dirección de la tabla que no se entiende: esa pasada no
//             borra nada y lo dice.                            → N2, G9
//   PUNTO 1c  la limpieza solo borra lo que ESTA APP subió (su registro).
//                                                → A2, F1, G3, G6, G7, J1, K2
//   PUNTO 1d  la tabla se vuelve a leer justo antes de borrar, y entera aunque
//             pase de 1.000 filas.                             → C, D8, J7, O
//   PUNTO 2b  un modelo activo en la web que esta PC no tiene se apaga al
//             publicar, confirmado; la fila no se borra.       → I, L
//   PUNTO 2c  pedidos sin armar que usan un modelo.            → M
//   (2a, la casilla sin tildar, y los textos: src/lib/__tests__/rotulosAvisosModelos.test.mjs)
//
// Correr:  node electron/intake/__tests__/publicar-web.test.cjs

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const Module = require('module');
const { crearSupabaseFalso } = require('./supabase-falso.cjs');

// `electron` de mentira: net.fetch = el fetch de node, contra el servidor local.
const origLoad = Module._load;
Module._load = function (request) {
  if (request === 'electron') return { net: { fetch: (...a) => fetch(...a) } };
  return origLoad.apply(this, arguments);
};
const supabase = require('../supabase.cjs');
const pw = require('../publicar-web.cjs');

const UN_ANIO = 'max-age=31536000';
const HORA = 60 * 60 * 1000;
const TMP = path.join(os.tmpdir(), `pl-publicar-web-${process.pid}`);
fs.rmSync(TMP, { recursive: true, force: true });

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };
const igual = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}${JSON.stringify(a) === JSON.stringify(b) ? '' : `  → ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`}`);

// ---- Catálogo local de prueba (lo que rotulos-store le da al publicador) ----
const arte = (texto) => Buffer.from(`PNG de prueba: ${texto} `.repeat(40));
function armarCatalogo(nombre) {
  const base = path.join(TMP, nombre);
  fs.rmSync(base, { recursive: true, force: true });
  const modelos = [
    { id: 'rot_a', nombre: '50', orden: 0, arteIncluyeRecuadro: true, sizes: {
      grande: { arteFile: 'grande.png', ext: 'png', textBox: { x: 1, y: 2, w: 3, h: 4 }, cutMm: { w: 60, h: 40, radius: 3 } },
      intermedio: { arteFile: 'intermedio.png', ext: 'png', textBox: { x: 5, y: 6, w: 7, h: 8 }, cutMm: { w: 40, h: 20 } },
      chico: { arteFile: 'chico.png', ext: 'png', textBox: null, cutMm: { w: 40, h: 7 } },
    } },
    { id: 'rot_b', nombre: '51', numero: '51-B', sizes: {
      grande: { arteFile: 'grande.jpg', ext: 'jpg', textBox: { x: 1, y: 1, w: 1, h: 1 }, cutMm: { w: 60, h: 40 } },
      chico: { arteFile: 'chico.png', ext: 'png', textBox: { x: 2, y: 2, w: 2, h: 2 }, cutMm: { w: 40, h: 7 } },
    } },
  ];
  const fuentes = [
    { id: 'font_x', familia: 'Cookie', ext: 'ttf' },
    { id: 'font_y', familia: 'Lobster', ext: 'otf', orden: 7 },
  ];
  for (const m of modelos) {
    fs.mkdirSync(path.join(base, 'models', m.id), { recursive: true });
    for (const [k, s] of Object.entries(m.sizes)) fs.writeFileSync(path.join(base, 'models', m.id, s.arteFile), arte(`${m.id} ${k}`));
  }
  fs.mkdirSync(path.join(base, 'fonts'), { recursive: true });
  for (const f of fuentes) fs.writeFileSync(path.join(base, 'fonts', `${f.id}.${f.ext}`), arte(`fuente ${f.id}`));
  const store = {
    listModels: () => JSON.parse(JSON.stringify(modelos)),
    listFonts: () => JSON.parse(JSON.stringify(fuentes)),
    modelDir: (id) => path.join(base, 'models', id),
    fontsDir: () => path.join(base, 'fonts'),
  };
  const archivo = (...p) => path.join(base, ...p);
  return { base, modelos, fuentes, store, archivo };
}

// Deja en el Supabase de mentira lo publicado "a la vieja" (como está hoy la
// web): nombres sin huella, sin caché, y las tablas apuntando ahí.
function publicarALaVieja(falso, cat) {
  for (const m of cat.modelos) {
    const sizes = {};
    for (const [k, s] of Object.entries(m.sizes)) {
      const buf = fs.readFileSync(path.join(cat.base, 'models', m.id, s.arteFile));
      sizes[k] = { arte_url: falso.ponerArchivo('rotulos-modelos', `${m.id}/${k}.${s.ext}`, buf, 'image/png'), textBox: s.textBox, cutMm: s.cutMm };
    }
    falso.ponerFila('modelos_rotulos', { id: m.id, numero: m.numero || m.nombre, nombre: m.nombre, sizes, arte_incluye_recuadro: !!m.arteIncluyeRecuadro, activo: true, orden: 0 });
  }
  for (const f of cat.fuentes) {
    const buf = fs.readFileSync(path.join(cat.base, 'fonts', `${f.id}.${f.ext}`));
    falso.ponerFila('tipografias_rotulos', { id: f.id, familia: f.familia, archivo_url: falso.ponerArchivo('rotulos-fuentes', `${f.id}.${f.ext}`, buf, 'font/ttf'), ext: f.ext, activo: true, orden: 0 });
  }
}

const subidas = (falso) => falso.registro.filter((r) => r.op === 'subir');
const borrados = (falso) => falso.registro.filter((r) => r.op === 'borrar').flatMap((r) => r.rutas);
const pos = (falso, pred) => falso.registro.findIndex(pred);
const todos = (falso, pred) => falso.registro.map((x, i) => (pred(x) ? i : -1)).filter((i) => i >= 0);
// Lo mismo sobre una FOTO del registro (lo que pidió la publicación y nada más:
// los pedidos que hace después el propio test no cuentan).
const foto = (falso) => ({ registro: falso.registro.slice() });
const copia = (x) => JSON.parse(JSON.stringify(x));
// Pide un archivo como lo pide la web y devuelve su cache-control.
async function cacheDe(url) {
  const res = await fetch(url);
  await res.arrayBuffer();
  return { status: res.status, cache: res.headers.get('cache-control') };
}
const estados = async (urls) => { const out = []; for (const u of urls) out.push((await cacheDe(u)).status); return out; };
// Todas las direcciones que nombran las tablas, con lo que contesta cada una.
function urlsDeLasTablas(falso) {
  const urls = [];
  for (const f of falso.tablas.modelos_rotulos.values()) for (const s of Object.values(f.sizes || {})) urls.push(s.arte_url);
  for (const f of falso.tablas.tipografias_rotulos.values()) urls.push(f.archivo_url);
  for (const f of falso.tablas.mazos_busca2.values()) urls.push(f.preview_path);
  return urls.filter((u) => typeof u === 'string' && /\/storage\/v1\/object\/public\//i.test(u));
}
async function direccionesDeLasTablas(falso) {
  const out = [];
  for (const u of urlsDeLasTablas(falso)) out.push({ url: u, ...(await cacheDe(u)) });
  return out;
}
// Los archivos de un bucket que ninguna tabla nombra.
function sueltos(falso, bucket) {
  const nombrados = new Set(urlsDeLasTablas(falso).map((u) => pw.rutaEnBucket(bucket, u)).filter(Boolean));
  return falso.archivosDe(bucket).filter((n) => !nombrados.has(n));
}
const rutaDe = (falso, bucket, url) => pw.rutaEnBucket(bucket, url);
// Lo que el registro de una PC tiene esperando su día, en un bucket.
const esperando = (anot, cfg, bucket) => Object.entries(anot.leer(cfg, bucket)).filter(([, e]) => Number.isFinite(e.visto)).map(([k]) => k).sort();

// Un "mundo": un Supabase de mentira nuevo, con su reloj, y el anotador de la PC.
const mundos = [];
async function mundo(nombre) {
  const falso = crearSupabaseFalso();
  const url = await falso.abrir();
  // A propósito, OTRO AÑO que el de esta PC: el día de espera se cuenta con la
  // hora del servidor, no con el reloj de la PC.
  falso.estado.ahora = Date.UTC(2031, 4, 10, 12, 0, 0);
  const cfg = { supabaseUrl: url, serviceKey: falso.clave };
  const archivoDe = (pc) => path.join(TMP, nombre, `${pc}-web-archivos-viejos.json`);
  const anotadorDe = (pc) => pw.crearAnotador(archivoDe(pc));
  const anot = anotadorDe('pc-a');
  const m = {
    falso, url, cfg, anot, anotadorDe, archivoDe,
    publicar: (cat, a = anot, extra = {}) => pw.publicarRotulos({ supabase, cfg, store: cat.store, anotador: a, ...extra }),
  };
  mundos.push(m);
  return m;
}

async function main() {
  let r;

  // ================================================================ A … F
  const m1 = await mundo('m1');
  {
    const { falso, cfg, url, publicar, anot } = m1;

    // -------------------------------------------------------------- A
    console.log('\nA) Lo ya publicado a la vieja pasa a caché de un año, y lo viejo NO se borra ese día');
    const cat = armarCatalogo('cat1');
    publicarALaVieja(falso, cat);
    const antes = await direccionesDeLasTablas(falso);
    igual(antes.map((x) => x.cache), Array(7).fill('no-cache'), 'punto de partida: 5 artes y 2 tipografías, todos "no-cache" (como hoy en la web)');
    const filaAntes = copia(falso.tablas.modelos_rotulos.get('rot_a'));
    const nombresViejos = ['font_x.ttf', 'font_y.otf', 'rot_a/chico.png', 'rot_a/grande.png', 'rot_a/intermedio.png', 'rot_b/chico.png', 'rot_b/grande.jpg'];

    falso.limpiarRegistro(); // lo de arriba fueron pedidos del propio test
    r = await publicar(cat);
    const regA = falso.registro.slice(); // lo que pidió la publicación (y nada más)
    igual([r.total, r.publicados, r.fuentesTotal, r.fuentesPublicadas], [2, 2, 2, 2], 'se publican los 2 modelos y las 2 tipografías');
    igual([r.errores, r.fuentesErrores, r.saltados, r.avisos, r.sinCacheLargo, r.faltanArchivos], [[], [], [], [], [], []], 'sin errores, sin avisos');
    igual([r.archivosSubidos, r.archivosSinCambios, r.archivosBorrados, r.archivosEnEspera], [7, 0, 0, 0], '7 subidos, 0 sin cambios, 0 borrados; los 7 de antes no esperan nada (no los subió esta app)');
    igual([Object.keys(anot.leer(cfg, 'rotulos-modelos')).length, Object.keys(anot.leer(cfg, 'rotulos-fuentes')).length, esperando(anot, cfg, 'rotulos-modelos')], [5, 2, []], 'PUNTO 1c: al registro de esta PC entran los 7 archivos que subió (y solo esos)');
    ok(r.cacheControl === UN_ANIO, `el resumen trae la cabecera que devolvió la web: "${r.cacheControl}"`);

    const subs = subidas(falso);
    ok(subs.length === 7 && subs.every((s) => s.cacheControl === UN_ANIO), 'cada subida pide "cache-control: max-age=31536000"');
    ok(subs.every((s) => s.pisar === true), 'cada subida va con x-upsert');
    ok(subs.every((s) => /-[0-9a-f]{12}\.(png|jpg|ttf|otf)$/.test(s.ruta)), 'cada archivo sube con la huella en el nombre');
    igual(subs.filter((s) => s.bucket === 'rotulos-modelos').map((s) => s.contentType).sort(), ['image/jpeg', 'image/png', 'image/png', 'image/png', 'image/png'], 'el arte sube con su tipo (png / jpg)');
    igual(subs.filter((s) => s.bucket === 'rotulos-fuentes').map((s) => s.contentType).sort(), ['font/otf', 'font/ttf'], 'las tipografías suben con su tipo');

    const despues = await direccionesDeLasTablas(falso);
    ok(despues.length === 7 && despues.every((x) => x.status === 200), 'las 7 direcciones de las tablas responden');
    ok(despues.every((x) => x.cache === UN_ANIO), 'y todas devuelven "max-age=31536000" (antes "no-cache")');
    ok(despues.every((x) => /-[0-9a-f]{12}\./.test(x.url)), 'las tablas guardan las direcciones nuevas');
    igual(borrados(falso), [], 'CASO 1: en esta publicación no se borró NINGÚN archivo');
    igual(await estados(antes.map((x) => x.url)), Array(7).fill(200), 'CASO 1: las 7 direcciones de antes siguen respondiendo (pestaña abierta, catálogo guardado 5 minutos)');
    igual([falso.archivosDe('rotulos-modelos').length, falso.archivosDe('rotulos-fuentes').length], [10, 4], 'arriba quedan los nuevos y los viejos');
    igual(falso.roturas, [], 'en ningún momento una tabla nombró un archivo que no existe');

    // Orden, fila por fila: leer la fila → subir → PEDIR cada archivo → escribir.
    const fA = { registro: regA };
    for (const id of ['rot_a', 'rot_b']) {
      const leer = pos(fA, (x) => x.op === 'leer' && x.tabla === 'modelos_rotulos' && x.id === id);
      const subir = todos(fA, (x) => x.op === 'subir' && x.ruta.startsWith(`${id}/`));
      const pedir = todos(fA, (x) => x.op === 'pedir' && x.ruta.startsWith(`${id}/`));
      const tabla = pos(fA, (x) => x.op === 'tabla' && x.tabla === 'modelos_rotulos' && x.id === id);
      const n = Object.keys(cat.modelos.find((m) => m.id === id).sizes).length;
      ok(leer >= 0 && leer < Math.min(...subir), `CASO 3: ${id}: la fila se vuelve a leer justo antes de trabajarla`);
      ok(subir.length === n && Math.max(...subir) < Math.min(...pedir) && Math.max(...pedir) < tabla, `${id}: primero sube, después pide cada archivo y recién entonces escribe la fila`);
      ok(pedir.length === n && pedir.every((i) => regA[i].status === 200 && regA[i].metodo === 'GET'), `CASO 3: ${id}: antes de escribir la fila pidió cada archivo que nombra, y respondió`);
    }
    for (const id of ['font_x', 'font_y']) {
      const leer = pos(fA, (x) => x.op === 'leer' && x.tabla === 'tipografias_rotulos' && x.id === id);
      const sub = pos(fA, (x) => x.op === 'subir' && x.ruta.startsWith(`${id}-`));
      const ped = pos(fA, (x) => x.op === 'pedir' && x.ruta.startsWith(`${id}-`));
      const tabla = pos(fA, (x) => x.op === 'tabla' && x.tabla === 'tipografias_rotulos' && x.id === id);
      ok(leer >= 0 && leer < sub && sub < ped && ped < tabla, `${id}: mismo orden (leer → subir → pedir → escribir)`);
    }
    ok(!regA.some((x) => x.op === 'pedir' && x.metodo === 'HEAD'), 'la cabecera se mira con GET (al HEAD Supabase le contesta otra cosa)');
    ok(regA.filter((x) => x.op === 'pedir').length === 7 && regA.filter((x) => x.op === 'pedir').every((x) => x.rango === 'bytes=0-0'), 'y baja un solo byte de cada uno');

    // La fila es la de siempre, salvo las direcciones.
    const filaA = falso.tablas.modelos_rotulos.get('rot_a');
    // (y la marca y la demasía por tamaño, que son nuevas: contrato §16.1; se prueban en P y S)
    const sinUrl = (f) => JSON.parse(JSON.stringify(f, (k, v) => (k === 'arte_url' ? undefined : v)));
    const sinMarcaPorTamano = (f) => ({ ...f, sizes: Object.fromEntries(Object.entries(f.sizes).map(([k, s]) => { const { arte_incluye_recuadro: _, demasia_mm: __, ...resto } = s; return [k, resto]; })) });
    igual(sinMarcaPorTamano(sinUrl(filaA)), sinUrl(filaAntes), 'la fila del modelo no cambia en nada más (textBox, cutMm, nombre, orden…)');
    const filaB = falso.tablas.modelos_rotulos.get('rot_b');
    igual([filaB.numero, filaB.nombre, filaB.orden, filaB.activo, filaB.arte_incluye_recuadro, Object.keys(filaB.sizes).sort()], ['51-B', '51', 1, true, false, ['chico', 'grande']], 'modelo de 2 tamaños: fila correcta');
    const fy = falso.tablas.tipografias_rotulos.get('font_y');
    igual([fy.familia, fy.ext, fy.orden, fy.activo], ['Lobster', 'otf', 7, true], 'fila de la tipografía correcta');
    ok(fy.archivo_url === falso.publica('rotulos-fuentes', `font_y-${pw.huella(fs.readFileSync(cat.archivo('fonts', 'font_y.otf')))}.otf`), 'la dirección lleva la huella del contenido');

    console.log('\nA2) PUNTO 1c: lo publicado a la vieja no está en el registro de esta PC: no se borra solo');
    for (let i = 0; i < 2; i++) {
      falso.avanzar(25 * HORA);
      falso.limpiarRegistro();
      r = await publicar(cat);
      igual([r.archivosSubidos, r.archivosSinCambios, r.archivosBorrados, r.archivosEnEspera, borrados(falso)], [0, 7, 0, 0, []], `${i + 1} día(s) después: no sube nada y no borra nada`);
    }
    igual(await estados(antes.map((x) => x.url)), Array(7).fill(200), 'las 7 direcciones de antes siguen ahí: nadie puede probar que las subió esta app');
    igual([falso.archivosDe('rotulos-modelos').length, falso.archivosDe('rotulos-fuentes').length], [10, 4], 'arriba siguen los nuevos y los viejos');
    igual([r.avisos, falso.roturas], [[], []], 'sin avisos, sin roturas');
    // (El caso real de la PC que ya corrió la 0.1.250, que sí los tiene anotados, está en J1.)
    for (const n of nombresViejos) falso.objetos.delete(`${n.startsWith('font_') ? 'rotulos-fuentes' : 'rotulos-modelos'}/${n}`);
    igual([falso.archivosDe('rotulos-modelos').length, falso.archivosDe('rotulos-fuentes').length], [5, 2], '(los saca el test a mano para seguir: queda lo que nombran las tablas)');

    // -------------------------------------------------------------- B
    console.log('\nB) Publicar de nuevo sin cambios no sube nada (pero comprueba cada archivo)');
    falso.limpiarRegistro();
    r = await publicar(cat);
    igual([r.archivosSubidos, r.archivosSinCambios, r.archivosBorrados, r.archivosEnEspera], [0, 7, 0, 0], '0 subidos, 7 sin cambios, 0 borrados, nada esperando');
    igual([subidas(falso).length, borrados(falso).length], [0, 0], 'no hubo ninguna subida ni ningún borrado');
    igual(falso.registro.filter((x) => x.op === 'pedir' && x.status === 200).length, 7, 'CASO 3: pidió los 7 aunque "no cambiaron"');
    for (const id of ['rot_a', 'rot_b']) {
      const leer = pos(falso, (x) => x.op === 'leer' && x.tabla === 'modelos_rotulos' && x.id === id);
      const pedir = todos(falso, (x) => x.op === 'pedir' && x.ruta.startsWith(`${id}/`));
      const tabla = pos(falso, (x) => x.op === 'tabla' && x.id === id);
      ok(leer < Math.min(...pedir) && Math.max(...pedir) < tabla, `CASO 3: ${id}: los pide entre leer la fila y escribirla`);
    }
    ok(r.cacheControl === UN_ANIO && r.sinCacheLargo.length === 0, 'el resumen sigue informando el caché de un año');
    igual([r.publicados, r.fuentesPublicadas, r.errores.length], [2, 2, 0], 'las filas se publican igual');
    igual(falso.roturas, [], 'sin roturas');

    // -------------------------------------------------------------- C
    console.log('\nC) Cambia un arte y una tipografía: solo esos suben; los de antes quedan un día');
    const urlViejaArte = falso.tablas.modelos_rotulos.get('rot_a').sizes.intermedio.arte_url;
    const urlViejaFuente = falso.tablas.tipografias_rotulos.get('font_x').archivo_url;
    const intactas = urlsDeLasTablas(falso).filter((u) => u !== urlViejaArte && u !== urlViejaFuente);
    fs.writeFileSync(cat.archivo('models', 'rot_a', 'intermedio.png'), arte('rot_a intermedio CAMBIADO'));
    fs.writeFileSync(cat.archivo('fonts', 'font_x.ttf'), arte('fuente font_x CAMBIADA'));
    falso.limpiarRegistro();
    r = await publicar(cat);
    igual([r.archivosSubidos, r.archivosSinCambios, r.archivosBorrados, r.archivosEnEspera], [2, 5, 0, 2], '2 subidos, 5 sin cambios, 0 borrados, 2 viejos esperando');
    igual(subidas(falso).map((s) => s.ruta.replace(/-[0-9a-f]{12}/, '-H')).sort(), ['font_x-H.ttf', 'rot_a/intermedio-H.png'], 'subieron solo los dos que cambiaron');
    const urlNuevaArte = falso.tablas.modelos_rotulos.get('rot_a').sizes.intermedio.arte_url;
    const urlNuevaFuente = falso.tablas.tipografias_rotulos.get('font_x').archivo_url;
    ok(urlNuevaArte !== urlViejaArte && urlNuevaFuente !== urlViejaFuente, 'el archivo que cambió tiene dirección nueva');
    igual([(await cacheDe(urlNuevaArte)).cache, (await cacheDe(urlNuevaFuente)).cache], [UN_ANIO, UN_ANIO], 'los nuevos responden con caché de un año');
    igual([await estados([urlViejaArte, urlViejaFuente]), borrados(falso)], [[200, 200], []], 'CASO 1: el arte y la tipografía de antes siguen respondiendo; no se borró nada');
    igual(urlsDeLasTablas(falso).filter((u) => u !== urlNuevaArte && u !== urlNuevaFuente).sort(), [...intactas].sort(), 'las otras 5 direcciones no cambiaron');
    falso.avanzar(25 * HORA);
    falso.limpiarRegistro();
    r = await publicar(cat);
    igual([r.archivosSubidos, r.archivosBorrados, r.archivosEnEspera], [0, 2, 0], 'pasado el día: la publicación siguiente borra esos 2');
    igual(await estados([urlViejaArte, urlViejaFuente]), [400, 400], 'los viejos ya no están');
    {
      const iB = pos(falso, (x) => x.op === 'borrar' && x.bucket === 'rotulos-modelos');
      const ultTabla = Math.max(...todos(falso, (x) => x.op === 'tabla'));
      const previas = falso.registro.slice(iB - 3, iB);
      ok(ultTabla < iB, 'la limpieza va al final, después de escribir todas las filas');
      igual(previas.map((x) => [x.op, x.tabla, x.id]), [['leer', 'modelos_rotulos', null], ['leer', 'tipografias_rotulos', null], ['leer', 'fuentes_fotos', null]], 'PUNTO 1d: lo último antes de borrar es volver a leer las tablas (modelos, tipografías y letras de fotos)');
      const lecturas = todos(falso, (x) => x.op === 'leer' && x.tabla === 'modelos_rotulos' && x.id === null);
      ok(lecturas.filter((i) => i > ultTabla && i < iB).length === 2, 'PUNTO 1d: la tabla se lee al clasificar y OTRA VEZ justo antes del borrado');
    }
    igual([falso.archivosDe('rotulos-modelos').length, falso.archivosDe('rotulos-fuentes').length, falso.roturas], [5, 2, []], 'no quedó ningún archivo de más; sin roturas');

    // -------------------------------------------------------------- D
    console.log('\nD) Fallas a mitad: la tabla nunca nombra un archivo que no existe');
    // D1: falla la SUBIDA del arte nuevo de rot_b.
    fs.writeFileSync(cat.archivo('models', 'rot_b', 'chico.png'), arte('rot_b chico v2'));
    const filaBAntes = JSON.stringify(falso.tablas.modelos_rotulos.get('rot_b'));
    falso.limpiarRegistro();
    falso.fallar({ metodo: 'POST', ruta: /\/storage\/v1\/object\/rotulos-modelos\/rot_b\/chico-/ });
    r = await publicar(cat);
    igual([r.publicados, r.errores.length, r.errores[0]?.nombre], [1, 1, '51'], 'falla la subida: ese modelo queda con error, el otro se publica');
    ok(JSON.stringify(falso.tablas.modelos_rotulos.get('rot_b')) === filaBAntes, 'su fila queda como estaba');
    ok((await cacheDe(falso.tablas.modelos_rotulos.get('rot_b').sizes.chico.arte_url)).status === 200, 'y su archivo de antes sigue respondiendo');
    igual(borrados(falso), [], 'no se borró nada');
    igual(r.fuentesPublicadas, 2, 'las tipografías se publican igual');

    // D2: falla la escritura de la TABLA.
    falso.limpiarRegistro();
    falso.fallar({ metodo: 'POST', ruta: /\/rest\/v1\/modelos_rotulos$/ });
    r = await publicar(cat); // rot_a es el primero: le toca la falla
    igual([r.publicados, r.errores.map((e) => e.nombre)], [1, ['50']], 'falla la tabla de un modelo: error en ese, el otro se publica');
    igual(falso.roturas, [], 'sin roturas');
    ok((await direccionesDeLasTablas(falso)).every((x) => x.status === 200), 'todas las direcciones de las tablas responden');
    ok(JSON.parse(filaBAntes).sizes.chico.arte_url !== falso.tablas.modelos_rotulos.get('rot_b').sizes.chico.arte_url, 'el modelo que había fallado antes ahora quedó publicado');

    // D3: el archivo subido NO responde en su dirección → no se toca la tabla.
    fs.writeFileSync(cat.archivo('models', 'rot_a', 'grande.png'), arte('rot_a grande v2'));
    const filaAAntes = JSON.stringify(falso.tablas.modelos_rotulos.get('rot_a'));
    falso.limpiarRegistro();
    falso.fallar({ metodo: 'GET', ruta: /\/object\/public\/rotulos-modelos\/rot_a\/grande-/, status: 400 });
    r = await publicar(cat);
    ok(r.errores.length === 1 && /no responde/.test(r.errores[0].error), `CASO 3: el archivo nuevo no responde → error claro: "${r.errores[0]?.error}"`);
    ok(JSON.stringify(falso.tablas.modelos_rotulos.get('rot_a')) === filaAAntes, 'la fila no se tocó');
    igual([borrados(falso), falso.roturas], [[], []], 'no se borró nada; sin roturas');

    // D4: falla el BORRADO de los viejos (en la limpieza) → se publica igual, con aviso.
    r = await publicar(cat); // ahora sí queda publicado el grande nuevo de rot_a
    igual(r.errores, [], 'la publicación siguiente deja bien lo que había fallado');
    const pendientes = sueltos(falso, 'rotulos-modelos');
    igual(pendientes.length, 2, 'quedan 2 artes viejos esperando su día');
    falso.avanzar(25 * HORA);
    falso.limpiarRegistro();
    falso.fallar({ metodo: 'DELETE', ruta: /\/storage\/v1\/object\/rotulos-modelos$/ });
    r = await publicar(cat);
    igual([r.publicados, r.errores.length, r.avisos.length, r.archivosBorrados, r.archivosEnEspera], [2, 0, 1, 0, 2], 'falla el borrado de los viejos: se publica igual, queda un aviso y siguen anotados');
    ok(/sin borrar/.test(r.avisos[0] || ''), `aviso: "${r.avisos[0]}"`);
    ok((await direccionesDeLasTablas(falso)).every((x) => x.status === 200 && x.cache === UN_ANIO), 'todo lo que nombran las tablas responde con caché de un año');
    igual(falso.roturas, [], 'sin roturas');
    r = await publicar(cat);
    igual([r.archivosBorrados, r.archivosEnEspera, r.avisos, falso.archivosDe('rotulos-modelos').length], [2, 0, [], 5], 'la publicación siguiente los borra (no quedan para siempre)');

    // D5: no se puede leer lo publicado → no se toca nada.
    falso.limpiarRegistro();
    falso.fallar({ metodo: 'GET', ruta: /\/rest\/v1\/modelos_rotulos$/ });
    let tiro = null;
    try { await publicar(cat); } catch (e) { tiro = e; }
    ok(!!tiro, 'si no se puede leer lo publicado, la publicación entera falla');
    ok(!falso.registro.some((x) => ['subir', 'tabla', 'borrar'].includes(x.op)), 'y no subió, no escribió ni borró nada');

    // D6 / D7: la limpieza no puede mirar el bucket, o no puede volver a leer la tabla → no borra.
    fs.writeFileSync(cat.archivo('models', 'rot_a', 'chico.png'), arte('rot_a chico v2'));
    r = await publicar(cat);
    igual([r.archivosEnEspera, r.errores], [1, []], 'cambia un arte: queda 1 viejo esperando');
    falso.avanzar(25 * HORA);
    falso.limpiarRegistro();
    falso.fallar({ metodo: 'POST', ruta: /\/storage\/v1\/object\/list\/rotulos-modelos$/ });
    r = await publicar(cat);
    ok(r.publicados === 2 && r.avisos.length === 1 && /No se pudieron revisar/.test(r.avisos[0]), `no se puede listar el bucket: publica igual y avisa: "${r.avisos[0]}"`);
    igual(borrados(falso), [], 'y no borra nada');
    falso.limpiarRegistro();
    falso.fallar({ metodo: 'GET', ruta: /\/rest\/v1\/modelos_rotulos$/, si: (u) => !u.searchParams.has('id'), saltear: 1 });
    r = await publicar(cat);
    ok(r.publicados === 2 && r.avisos.length === 1 && /No se pudieron revisar/.test(r.avisos[0]), 'no se puede leer la tabla para saber qué está en uso: avisa');
    igual(borrados(falso), [], 'y no borra nada (sin saber qué está en uso, no se borra)');
    // D8: ya tiene elegido qué borrar y falla la relectura de JUSTO ANTES de borrar.
    falso.limpiarRegistro();
    falso.fallar({ metodo: 'GET', ruta: /\/rest\/v1\/modelos_rotulos$/, si: (u) => !u.searchParams.has('id'), saltear: 2 });
    r = await publicar(cat);
    ok(r.publicados === 2 && r.avisos.length === 1 && /No se pudieron revisar/.test(r.avisos[0]), 'PUNTO 1d: no se puede volver a leer la tabla justo antes de borrar: avisa');
    igual(borrados(falso), [], 'PUNTO 1d: y no borra nada');
    r = await publicar(cat);
    igual([r.archivosBorrados, r.archivosEnEspera, r.avisos], [1, 0, []], 'la publicación siguiente lo borra');

    // -------------------------------------------------------------- E
    console.log('\nE) Supabase no respeta el caché: se avisa y se reintenta la próxima vez');
    fs.writeFileSync(cat.archivo('fonts', 'font_y.otf'), arte('fuente font_y v2'));
    falso.estado.ignorarCache = true;
    falso.limpiarRegistro();
    r = await publicar(cat);
    igual(r.sinCacheLargo.map((x) => [x.archivo, x.cacheControl]), [['tipografía Lobster', 'no-cache']], 'avisa qué archivo quedó sin caché largo y qué devolvió la web');
    igual(r.fuentesPublicadas, 2, 'la tipografía queda publicada igual (con nombre nuevo, que es lo que hace seguro el guardado de la web)');
    igual(falso.roturas, [], 'sin roturas');
    falso.estado.ignorarCache = false;
    falso.limpiarRegistro();
    r = await publicar(cat);
    igual([subidas(falso).map((s) => s.ruta.replace(/-[0-9a-f]{12}/, '-H')), r.sinCacheLargo], [['font_y-H.otf'], []], 'la próxima publicación vuelve a subir solo ese y queda bien');
    ok((await cacheDe(falso.tablas.tipografias_rotulos.get('font_y').archivo_url)).cache === UN_ANIO, 'ahora responde con caché de un año');

    // -------------------------------------------------------------- F
    console.log('\nF) Lo ajeno no se borra nunca; tamaño quitado; archivos que faltan en esta PC');
    // F1: archivos que no subió PrintLayout, y una fila que nombraba cosas ajenas.
    const ajenos = [
      ['rotulos-modelos', 'rot_b/extra.png'], // en la carpeta de un modelo, pero no es un tamaño
      ['rotulos-modelos', 'logo.png'], // suelto en la raíz
      ['rotulos-modelos', 'de-otro/grande.png'], // con forma de los nuestros, de un modelo que nadie conoce
      ['rotulos-modelos', 'rot_a/viejos/grande.png'], // más adentro
      ['rotulos-fuentes', 'Pacifico.ttf'], // una tipografía que no es de ninguna fila
      ['rotulos-modelos', 'rot_a/grande-0123456789ab.png'], // con huella y de un modelo conocido, pero NO lo subió esta app
      ['rotulos-fuentes', 'font_x-0123456789ab.ttf'], // ídem, tipografía
    ];
    const urlAjeno = ajenos.map(([b, n]) => falso.ponerArchivo(b, n, arte(`ajeno ${n}`), 'image/png'))[0];
    const filaRara = copia(falso.tablas.modelos_rotulos.get('rot_a'));
    filaRara.sizes.grande.arte_url = 'https://otra-web.example/arte.png';
    filaRara.sizes.chico.arte_url = urlAjeno;
    falso.ponerFila('modelos_rotulos', filaRara);
    falso.limpiarRegistro();
    r = await publicar(cat);
    igual(r.errores, [], 'publica sin error');
    for (let i = 0; i < 2; i++) { falso.avanzar(25 * HORA); r = await publicar(cat); }
    ok(ajenos.every(([b, n]) => falso.objetos.has(`${b}/${n}`)), 'pasados dos días y dos publicaciones, lo ajeno sigue ahí');
    ok(!borrados(falso).some((p) => /otra-web|extra|logo|de-otro|viejos|Pacifico|0123456789ab/.test(p)), 'y nunca se intentó borrar');
    ok(falso.objetos.has('rotulos-modelos/rot_a/grande-0123456789ab.png'), 'PUNTO 1c: ni el que tiene nombre con huella: no está en el registro de lo que subió esta app');
    for (const [b, n] of ajenos) falso.objetos.delete(`${b}/${n}`);
    igual([sueltos(falso, 'rotulos-modelos'), sueltos(falso, 'rotulos-fuentes')], [[], []], 'de lo nuestro no quedó nada suelto');

    // F2: al modelo se le quita un tamaño (a propósito, en el catálogo).
    const chicoUrl = falso.tablas.modelos_rotulos.get('rot_a').sizes.chico.arte_url;
    delete cat.modelos[0].sizes.chico;
    falso.limpiarRegistro();
    r = await publicar(cat);
    igual(Object.keys(falso.tablas.modelos_rotulos.get('rot_a').sizes).sort(), ['grande', 'intermedio'], 'tamaño quitado del catálogo: la fila deja de nombrarlo');
    igual([(await cacheDe(chicoUrl)).status, borrados(falso), r.faltanArchivos], [200, [], []], 'CASO 1: su archivo sigue arriba ese día (y no cuenta como "falta")');
    falso.avanzar(25 * HORA);
    r = await publicar(cat);
    igual([(await cacheDe(chicoUrl)).status, falso.roturas], [400, []], 'pasado el día, se borra; sin roturas');

    // F3: FALTA en esta PC el archivo de UN tamaño.
    const filaF3 = copia(falso.tablas.modelos_rotulos.get('rot_a'));
    fs.rmSync(cat.archivo('models', 'rot_a', 'intermedio.png'));
    fs.writeFileSync(cat.archivo('models', 'rot_a', 'grande.png'), arte('rot_a grande v3'));
    falso.limpiarRegistro();
    r = await publicar(cat);
    igual(r.faltanArchivos, [{ tipo: 'modelo', nombre: '50', tamanos: ['mediano'] }], 'CASO 2: dice con nombre a qué modelo le falta qué tamaño');
    igual([r.publicados, r.errores, r.saltados], [2, [], []], 'el modelo se publica con lo que sí está; no es un error ni un salteado');
    let filaF3b = falso.tablas.modelos_rotulos.get('rot_a');
    igual(filaF3b.sizes.intermedio, filaF3.sizes.intermedio, 'CASO 2: lo publicado de ese tamaño no se toca en la tabla (dirección, recuadro y corte iguales)');
    ok(filaF3b.sizes.grande.arte_url !== filaF3.sizes.grande.arte_url, 'el tamaño que sí está se actualiza');
    for (let i = 0; i < 2; i++) { falso.avanzar(25 * HORA); r = await publicar(cat); }
    filaF3b = falso.tablas.modelos_rotulos.get('rot_a');
    igual([filaF3b.sizes.intermedio, (await cacheDe(filaF3.sizes.intermedio.arte_url)).status], [filaF3.sizes.intermedio, 200], 'CASO 2: ni el archivo: pasados dos días sigue publicado igual');
    igual(r.faltanArchivos, [{ tipo: 'modelo', nombre: '50', tamanos: ['mediano'] }], 'y cada publicación lo vuelve a avisar');
    ok((await cacheDe(filaF3.sizes.grande.arte_url)).status === 400, 'mientras que el grande que sí cambió, pasado el día, se borró');
    // Un archivo vacío cuenta como que falta (publicarlo rompería la web).
    const chicoB = fs.readFileSync(cat.archivo('models', 'rot_b', 'chico.png'));
    const filaBVacio = copia(falso.tablas.modelos_rotulos.get('rot_b'));
    fs.writeFileSync(cat.archivo('models', 'rot_b', 'chico.png'), Buffer.alloc(0));
    r = await publicar(cat);
    ok(r.faltanArchivos.some((f) => f.nombre === '51' && f.tamanos.join() === 'chico'), 'un archivo vacío cuenta como que falta');
    igual(falso.tablas.modelos_rotulos.get('rot_b').sizes.chico, filaBVacio.sizes.chico, 'y lo publicado de ese tamaño queda como estaba');
    fs.writeFileSync(cat.archivo('models', 'rot_b', 'chico.png'), chicoB);

    // F4: no está NINGÚN archivo del modelo (la carpeta no está en esta PC).
    fs.rmSync(cat.archivo('models', 'rot_b'), { recursive: true, force: true });
    const filaF4 = JSON.stringify(falso.tablas.modelos_rotulos.get('rot_b'));
    const urlsF4 = Object.values(JSON.parse(filaF4).sizes).map((s) => s.arte_url);
    falso.limpiarRegistro();
    r = await publicar(cat);
    ok(r.faltanArchivos.some((f) => f.tipo === 'modelo' && f.nombre === '51' && f.tamanos.join() === 'grande,chico'), 'CASO 2: modelo sin ningún archivo en esta PC: se nombra, con sus tamaños');
    igual([r.saltados, r.errores, r.publicados], [[], [], 1], 'no figura como "sin arte" ni como error; el otro modelo se publica');
    ok(JSON.stringify(falso.tablas.modelos_rotulos.get('rot_b')) === filaF4 && !falso.registro.some((x) => x.op === 'tabla' && x.id === 'rot_b'), 'CASO 2: su fila no se toca');
    for (let i = 0; i < 2; i++) { falso.avanzar(25 * HORA); r = await publicar(cat); }
    igual([await estados(urlsF4), JSON.stringify(falso.tablas.modelos_rotulos.get('rot_b')) === filaF4], [[200, 200], true], 'CASO 2: ni sus archivos: pasados dos días siguen publicados');

    // F5: falta el archivo de una tipografía.
    fs.rmSync(cat.archivo('fonts', 'font_x.ttf'));
    const filaFx = JSON.stringify(falso.tablas.tipografias_rotulos.get('font_x'));
    r = await publicar(cat);
    ok(r.faltanArchivos.some((f) => f.tipo === 'tipografía' && f.nombre === 'Cookie'), 'CASO 2: tipografía sin archivo en esta PC: se nombra');
    igual([r.fuentesErrores, r.fuentesPublicadas], [[], 1], 'no es un error; la otra tipografía se publica');
    falso.avanzar(25 * HORA);
    r = await publicar(cat);
    igual([(await cacheDe(JSON.parse(filaFx).archivo_url)).status, JSON.stringify(falso.tablas.tipografias_rotulos.get('font_x')) === filaFx], [200, true], 'y lo publicado no se toca (ni la fila ni el archivo)');

    // F6: un modelo que en el catálogo no tiene arte cargado.
    cat.modelos.push({ id: 'rot_c', nombre: '52', sizes: {} });
    r = await publicar(cat);
    igual([r.saltados, r.faltanArchivos.some((f) => f.nombre === '52')], [[{ nombre: '52', motivo: 'sin arte' }], false], 'modelo sin arte cargado: se saltea (no es un archivo que falte)');
    cat.modelos.pop();
    igual(falso.roturas, [], 'en todo el recorrido, ninguna fila nombró un archivo que no existe');

    // -------------------------------------------------------------- H (piezas)
    console.log('\nH) Piezas sueltas');
    const img1 = arte('vista previa 1');
    const img2 = arte('vista previa 2');
    ok(/^[0-9a-f]{12}$/.test(pw.huella(img1)) && pw.huella(img1) === pw.huella(Buffer.from(img1)) && pw.huella(img1) !== pw.huella(img2), 'huella: 12 letras, igual para lo igual, distinta para lo distinto');
    igual([pw.tieneHuella('a/grande-0123456789ab.png'), pw.tieneHuella('a/grande.png'), pw.tieneHuella('edicion-toy-story.png')], [true, false, false], 'reconoce el nombre con huella');
    const B = 'rotulos-modelos';
    const P1 = '/storage/v1/object/public';
    igual([
      pw.rutaEnBucket(B, `${url}${P1}/${B}/rot_a/grande.png`),
      pw.rutaEnBucket(B, `${url}${P1}/${B}/rot_a/gr%20ande.png?v=3`),
      pw.rutaEnBucket(B, `${url}${P1}/otro-bucket/rot_a/grande.png`),
      pw.rutaEnBucket(B, `https://otro-dominio.example${P1}/${B}/rot_a/grande.png`),
      pw.rutaEnBucket(B, `HTTP://PROYECTO.Supabase.CO/${P1}/${B}/rot_a/grande.png`),
      pw.rutaEnBucket(B, `${P1}/${B}/rot_a/grande.png`),
      pw.rutaEnBucket(B, `${url}${P1}/${B}/rot_a/../rot_b/x.png`),
      pw.rutaEnBucket(B, '/dobble-mazos/mundialista.preview.png'),
      pw.rutaEnBucket(B, null),
    ], ['rot_a/grande.png', 'rot_a/gr ande.png', null, 'rot_a/grande.png', 'rot_a/grande.png', 'rot_a/grande.png', null, null, null], 'PUNTO 1a: el archivo se reconoce por la FORMA de la dirección (bucket y ruta), esté escrito el dominio como esté');
    const tipo = (v) => { const d = pw.leerDireccion(v); return d.tipo === 'archivo' ? `${d.bucket}|${d.ruta}` : (d.tipo === 'ajena' ? `ajena:${d.nombre}` : d.tipo); };
    igual([null, undefined, '', '   '].map(tipo), ['nada', 'nada', 'nada', 'nada'], 'leerDireccion: vacía = no nombra nada');
    igual([
      `https://x.example${P1}/${B}/a/b.png`,
      `  https://x.example${P1}/${B}/a/b%20c.png?v=3#x  `,
      `https://x.example/storage/v1/object/sign/${B}/a/b.png?token=abc`,
      `https://x.example/storage/v1/object/authenticated/${B}/a/b.png`,
      `https://x.example/storage/v1/render/image/public/${B}/a/b.png?width=200`,
      `https://X.EXAMPLE/STORAGE/V1/OBJECT/PUBLIC/${B}/a/b.png`,
    ].map(tipo), [`${B}|a/b.png`, `${B}|a/b c.png`, `${B}|a/b.png`, `${B}|a/b.png`, `${B}|a/b.png`, `${B}|a/b.png`], 'leerDireccion: las formas de Storage que nombran un archivo');
    igual(['/dobble-mazos/mundialista.preview.png', 'https://otra-web.example/img/arte%20final.png?v=2', 'arte.png'].map(tipo), ['ajena:mundialista.preview.png', 'ajena:arte final.png', 'ajena:arte.png'], 'leerDireccion: lo que no es de Storage es de otro sitio (con su nombre de archivo)');
    igual([
      `https://x.example${P1}/${B}`,
      `https://x.example${P1}/${B}/`,
      `https://x.example${P1}/${B}/a/../b.png`,
      `https://x.example${P1}/${B}/a//b.png`,
      `https://x.example${P1}/${B}/a/./b.png`,
      `https://x.example${P1}/${B}/%E0%A4%A.png`,
      `https://x.example/storage/v1/object/list/${B}`,
      `https://x.example/storage/v1/otra-cosa`,
      `https://web.example/_next/image?url=https%3A%2F%2Fx.example%2Fstorage%2Fv1%2Fobject%2Fpublic%2F${B}%2Fa%2Fb.png&w=640`,
      42, {}, ['a'], true,
    ].map(tipo), Array(13).fill('rara'), 'PUNTO 1b: leerDireccion: lo que parece de Storage y no se entiende (o no es un texto) es "rara"');
    {
      const uso = pw.usoDe(B, [
        { quien: 'a', direccion: `${url}${P1}/${B}/rot_a/grande.png` },
        { quien: 'b', direccion: `https://otro-dominio.example${P1}/${B}/rot_b/chico.png` },
        { quien: 'c', direccion: `${url}${P1}/rotulos-fuentes/font_x.ttf` },
        { quien: 'd', direccion: '/dobble-mazos/mundialista.preview.png' },
        { quien: 'e', direccion: null },
        { quien: 'f', direccion: `${url}${P1}/${B}` },
        { quien: 'g', direccion: 7 },
      ]);
      igual([[...uso.rutas], [...uso.nombres], uso.raras], [['rot_a/grande.png', 'rot_b/chico.png'], ['mundialista.preview.png'], [{ quien: 'f', direccion: `${url}${P1}/${B}` }, { quien: 'g', direccion: '(no es un texto)' }]], 'usoDe: las rutas de este bucket, los nombres de lo que sirve otro sitio y las que no se entienden (con de quién son)');
    }
    igual([
      pw.claveProyecto({ supabaseUrl: 'https://Proyecto.supabase.co/' }), pw.claveProyecto({ supabaseUrl: 'http://proyecto.supabase.co' }),
      pw.claveProyecto({ supabaseUrl: ' https://PROYECTO.SUPABASE.CO/// ' }), pw.claveProyecto({ supabaseUrl: 'http://127.0.0.1:5000' }),
    ], ['proyecto.supabase.co', 'proyecto.supabase.co', 'proyecto.supabase.co', '127.0.0.1:5000'], 'el proyecto es su dominio, esté escrita la dirección como esté');
    igual([
      pw.esDeEste('font_x', 'font_x.ttf'), pw.esDeEste('font_x', 'font_x-0123456789ab.ttf'),
      pw.esDeEste('font_x', 'font_xy.ttf'), pw.esDeEste('font_x', 'font_x/otro.ttf'), pw.esDeEste('font_x', 'font_x-largo.ttf'),
    ], [true, true, false, false, false], 'un archivo es "de este id" solo con su nombre exacto (viejo o con huella)');
    igual([supabase.maxAgeDe(UN_ANIO), supabase.maxAgeDe('public, max-age=60'), supabase.maxAgeDe('no-cache'), supabase.maxAgeDe('private, no-cache'), supabase.maxAgeDe('s-maxage=99'), supabase.maxAgeDe(null)], [31536000, 60, 0, 0, 0, 0], 'max-age leído de la cabecera');
    igual([supabase.CACHE_UN_ANIO, pw.UN_DIA_MS], [31536000, 86400000], 'un año = 31.536.000 segundos; un día = 86.400.000 milisegundos');
    // Subir sin pedir caché no manda la cabecera (queda "no-cache", como antes).
    falso.limpiarRegistro();
    await supabase.uploadPublicObject(cfg, 'mazos-busca2', 'suelta.png', img1, 'image/png');
    igual(subidas(falso).map((s) => s.cacheControl), [null], 'uploadPublicObject sin cacheSegundos no manda cache-control');
    const info = await supabase.publicObjectInfo(cfg, 'mazos-busca2', 'suelta.png');
    igual([info.existe, info.status, info.cacheControl, info.maxAge], [true, 206, 'no-cache', 0], 'publicObjectInfo: existe, sin caché');
    const info2 = await supabase.publicObjectInfo(cfg, 'mazos-busca2', 'no-existe.png');
    igual([info2.existe, info2.status], [false, 400], 'publicObjectInfo: lo que no existe contesta 400');
    // Listado de un bucket.
    falso.ponerArchivo(B, 'rot_a/mas/adentro.png', img1);
    falso.ponerArchivo(B, 'en-la-raiz.png', img1);
    let lst = await supabase.listarBucket(cfg, B, { niveles: 1 });
    igual(lst.archivos.map((a) => a.ruta).sort(), falso.archivosDe(B).filter((n) => n !== 'rot_a/mas/adentro.png'), 'listarBucket: los archivos de la raíz y de un nivel de carpetas');
    ok(lst.archivos.every((a) => typeof a.sello === 'string' && a.sello.length > 3) && lst.ahora === falso.estado.ahora, 'cada uno con su sello, y la hora del SERVIDOR (no la de esta PC)');
    igual((await supabase.listarBucket(cfg, B)).archivos.map((a) => a.ruta), ['en-la-raiz.png'], 'sin niveles: solo los sueltos de la raíz');
    const selloAntes = lst.archivos.find((a) => a.ruta === 'en-la-raiz.png').sello;
    falso.ponerArchivo(B, 'en-la-raiz.png', img1);
    lst = await supabase.listarBucket(cfg, B);
    ok(lst.archivos[0].sello !== selloAntes, 'el sello cambia cuando el archivo se vuelve a subir, aunque sea igual');
    for (let i = 0; i < 1005; i++) falso.ponerArchivo('muchos', `p-${String(i).padStart(4, '0')}.png`, 'x');
    falso.limpiarRegistro();
    lst = await supabase.listarBucket(cfg, 'muchos');
    igual([lst.archivos.length, falso.registro.filter((x) => x.op === 'listar').map((x) => x.desde)], [1005, [0, 1000]], 'más de mil archivos: los trae todos, de a páginas');
    for (const k of [...falso.objetos.keys()]) if (k.startsWith('muchos/')) falso.objetos.delete(k);
    falso.objetos.delete(`${B}/rot_a/mas/adentro.png`);
    falso.objetos.delete(`${B}/en-la-raiz.png`);
    // El registro de esta PC (lo que subió esta app).
    const an = pw.crearAnotador(path.join(TMP, 'anotador', 'a.json'));
    igual(an.leer(cfg, B), {}, 'registro nuevo: vacío');
    const regB = { 'rot_a/grande.png': { desde: 1, visto: 5, sello: 's1' }, 'rot_a/chico.png': { desde: 2 } };
    an.guardar(cfg, B, regB);
    an.guardar(cfg, 'rotulos-fuentes', { 'font_x.ttf': { desde: 3, visto: 7, sello: 's2' } });
    an.guardar({ ...cfg, supabaseUrl: 'https://otro-proyecto.example' }, B, { 'x/chico.png': { desde: 4, visto: 9, sello: 's3' } });
    igual([an.leer(cfg, B), an.leer(cfg, 'rotulos-fuentes')], [regB, { 'font_x.ttf': { desde: 3, visto: 7, sello: 's2' } }], 'registra por bucket (y por proyecto), y queda en disco');
    igual(pw.crearAnotador(path.join(TMP, 'anotador', 'a.json')).leer(cfg, B), regB, 'otra sesión lo lee igual');
    igual(an.leer({ ...cfg, supabaseUrl: `${url.replace('http://', 'HTTP://')}/` }, B), regB, 'PUNTO 1a: y es el mismo aunque la configuración tenga la dirección escrita distinto');
    igual(an.registrar(cfg, B, ['rot_a/grande.png', 'rot_b/grande-0123456789ab.jpg', 'rot_b/grande-0123456789ab.jpg', '']), 1, 'registrar suma solo lo que no estaba');
    {
      const reg = an.leer(cfg, B);
      ok(JSON.stringify(reg['rot_a/grande.png']) === JSON.stringify(regB['rot_a/grande.png']) && Number.isFinite(reg['rot_b/grande-0123456789ab.jpg'].desde) && reg['rot_b/grande-0123456789ab.jpg'].visto === undefined, 'el que ya estaba queda como estaba (sigue esperando); el nuevo entra "en uso"');
    }
    an.guardar(cfg, B, {});
    igual([an.leer(cfg, B), an.leer(cfg, 'rotulos-fuentes')], [{}, { 'font_x.ttf': { desde: 3, visto: 7, sello: 's2' } }], 'guardar reemplaza lo de ese bucket y no toca lo demás');
    const mem = pw.crearAnotador(null);
    mem.guardar(cfg, B, { 'a/chico.png': { desde: 6, visto: 1, sello: 's' } });
    igual(mem.leer(cfg, B), { 'a/chico.png': { desde: 6, visto: 1, sello: 's' } }, 'sin archivo registra en memoria');
    // El registro que dejó la 0.1.250 (v 1: lo que había visto sin nombrar).
    {
      const archV1 = path.join(TMP, 'anotador', 'v1.json');
      fs.writeFileSync(archV1, JSON.stringify({ v: 1, proyectos: { [cfg.supabaseUrl]: {
        [`${B}/rot_a/grande.png`]: { visto: 100, sello: 'a' },
        [`${B}/rot_a/chico-0123456789ab.png`]: { visto: 200, sello: 'b' },
        'rotulos-fuentes/font_x.ttf': { visto: 300, sello: 'c' },
        'mazos-busca2/banner.png': { visto: 400, sello: 'd' },
        'mazos-busca2/toy-0123456789ab.png': { visto: 500, sello: 'e' },
        [`${B}/sin-fecha.png`]: { sello: 'f' },
      } } }));
      const anV1 = pw.crearAnotador(archV1);
      igual(anV1.leer(cfg, B), { 'rot_a/grande.png': { desde: 100, visto: 100, sello: 'a' }, 'rot_a/chico-0123456789ab.png': { desde: 200, visto: 200, sello: 'b' } }, 'PUNTO 1c: del registro viejo (v 1) se conserva lo de rótulos, con su fecha');
      igual([anV1.leer(cfg, 'rotulos-fuentes'), anV1.leer(cfg, 'mazos-busca2')], [{ 'font_x.ttf': { desde: 300, visto: 300, sello: 'c' } }, {}], 'PUNTO 1c: y lo del bucket de mazos se descarta (ahí también sube la web)');
      anV1.registrar(cfg, 'mazos-busca2', ['toy-ba9876543210.png']);
      const enDisco = JSON.parse(fs.readFileSync(archV1, 'utf8'));
      igual([enDisco.v, Object.keys(enDisco.proyectos), Object.keys(enDisco.proyectos[pw.claveProyecto(cfg)]).length], [2, [pw.claveProyecto(cfg)], 4], 'al escribir queda en el formato nuevo, con el proyecto por su dominio');
    }
    // Sin la clave, el Supabase de mentira rechaza escribir (como el de verdad).
    let sinClave = null;
    try { await supabase.uploadPublicObject({ ...cfg, serviceKey: 'otra' }, 'mazos-busca2', 'x.png', img1, 'image/png', { cacheSegundos: 60 }); } catch (e) { sinClave = e; }
    ok(!!sinClave && /401/.test(sinClave.message), 'subir con otra clave se rechaza (401)');
    ok(!falso.registro.some((x) => x.op === 'desconocido'), 'no se pidió nada que el Supabase de mentira no conozca');
  }

  // ================================================================ G
  console.log('\nG) Imagen de los mazos de /busca2');
  {
    const { falso, cfg, url, anot } = await mundo('m2');
    const con = (extra) => ({ supabase, cfg, anotador: anot, ...extra });
    const fila = (id, extra = {}) => ({ id, nombre: `Mazo ${id}`, descripcion: '', precio_id: null, activo: true, orden: 0, ...extra });
    const img1 = arte('vista previa 1');
    const img2 = arte('vista previa 2');
    // G1: mazo nuevo.
    falso.limpiarRegistro();
    const pm = await pw.publicarMazo(con({ fila: fila('toy'), buf: img1 }));
    ok(/\/mazos-busca2\/toy-[0-9a-f]{12}\.png$/.test(pm.previewUrl) && pm.subido && pm.cacheLargo, 'mazo nuevo: sube con huella en el nombre');
    igual(subidas(falso).map((s) => [s.cacheControl, s.contentType, s.pisar]), [[UN_ANIO, 'image/png', true]], 'con caché de un año');
    igual((await cacheDe(pm.previewUrl)).cache, UN_ANIO, 'la web la devuelve con "max-age=31536000"');
    igual(falso.tablas.mazos_busca2.get('toy').preview_path, pm.previewUrl, 'la ficha guarda la dirección nueva');
    ok(pos(falso, (x) => x.op === 'subir') < pos(falso, (x) => x.op === 'pedir') && pos(falso, (x) => x.op === 'pedir') < pos(falso, (x) => x.op === 'tabla'), 'CASO 3: orden: subir → pedir la imagen → ficha');
    igual(Object.keys(anot.leer(cfg, 'mazos-busca2')), [rutaDe(falso, 'mazos-busca2', pm.previewUrl)], 'PUNTO 1c: la imagen que subió esta app entra a su registro');
    // G2: republicar igual no sube; con otra imagen, nombre nuevo y la vieja queda un día.
    falso.limpiarRegistro();
    const pmIgual = await pw.publicarMazo(con({ fila: fila('toy', { nombre: 'Toy Story' }), buf: img1 }));
    igual([pmIgual.subido, pmIgual.previewUrl === pm.previewUrl, subidas(falso).length, falso.tablas.mazos_busca2.get('toy').nombre], [false, true, 0, 'Toy Story'], 'republicar con la misma imagen: no sube, la ficha se actualiza');
    ok(pos(falso, (x) => x.op === 'pedir' && x.status === 200) >= 0 && pos(falso, (x) => x.op === 'pedir') < pos(falso, (x) => x.op === 'tabla'), 'CASO 3: aunque "no cambió", pide la imagen antes de escribir la ficha');
    falso.limpiarRegistro();
    const pm2 = await pw.publicarMazo(con({ fila: fila('toy'), buf: img2 }));
    ok(pm2.previewUrl !== pm.previewUrl && pm2.subido, 'imagen distinta: dirección nueva');
    igual([(await cacheDe(pm2.previewUrl)).cache, (await cacheDe(pm.previewUrl)).status, borrados(falso)], [UN_ANIO, 200, []], 'CASO 1 (mazos): la nueva responde con caché; la de antes SIGUE respondiendo; no se borró nada');
    igual(pm2.limpieza, { borrados: 0, enEspera: 1, aviso: '' }, 'queda 1 imagen vieja (subida por esta app) esperando su día');
    falso.avanzar(23 * HORA);
    igual((await pw.publicarMazo(con({ fila: fila('toy'), buf: img2 }))).limpieza, { borrados: 0, enEspera: 1, aviso: '' }, 'a las 23 horas: sigue esperando');
    falso.avanzar(2 * HORA);
    falso.limpiarRegistro();
    igual([(await pw.publicarMazo(con({ fila: fila('toy'), buf: img2 }))).limpieza, (await cacheDe(pm.previewUrl)).status], [{ borrados: 1, enEspera: 0, aviso: '' }, 400], 'a las 25 horas: la publicación siguiente la borra');
    {
      const iB = pos(falso, (x) => x.op === 'borrar');
      const lecturas = todos(falso, (x) => x.op === 'leer' && x.tabla === 'mazos_busca2' && x.id === null);
      ok(iB > 0 && falso.registro[iB - 1].op === 'leer' && falso.registro[iB - 1].tabla === 'mazos_busca2' && lecturas.filter((i) => i < iB).length === 2, 'PUNTO 1d (mazos): lee la tabla al clasificar y OTRA VEZ justo antes de borrar');
    }
    // G3: mazo publicado a la vieja + ficha con imagen de otro lado + un archivo ajeno en el bucket.
    const viejaUrl = falso.ponerArchivo('mazos-busca2', 'edicion-vieja.png', img1, 'image/png');
    falso.ponerFila('mazos_busca2', fila('edicion-vieja', { preview_path: viejaUrl, orden: 2 }));
    falso.ponerFila('mazos_busca2', fila('mundialista', { preview_path: '/dobble-mazos/mundialista.preview.png', orden: 1 }));
    falso.ponerArchivo('mazos-busca2', 'banner.png', img2, 'image/png'); // no es de ninguna ficha: ajeno
    const filas = await supabase.listMazosBusca2(cfg);
    igual(filas.map((f) => f.id), ['toy', 'mundialista', 'edicion-vieja'], 'la lista trae los 3 mazos');
    igual(pw.mazosSinCache(filas), 1, 'solo 1 quedó a la vieja (la de otro lado y la nueva no cuentan)');
    falso.limpiarRegistro();
    const rn = await pw.renovarMazos(con({}));
    const fRn = foto(falso);
    igual([rn.total, rn.renovadas, rn.yaEstaban, rn.ajenas, rn.errores, rn.sinCacheLargo], [3, 1, 1, 1, [], []], 'arreglar: 1 renovada, 1 ya estaba, 1 ajena');
    igual([rn.archivosBorrados, rn.archivosEnEspera, rn.aviso], [0, 0, ''], 'PUNTO 1c: la imagen de antes no queda "esperando": no se sabe quién la subió');
    igual(rn.aviso, '', 'PUNTO 1a: una ficha con imagen de otro sitio (/dobble-mazos/…) no es una dirección rara: no frena la limpieza');
    const nuevaUrl = falso.tablas.mazos_busca2.get('edicion-vieja').preview_path;
    ok(/\/edicion-vieja-[0-9a-f]{12}\.png$/.test(nuevaUrl), 'la ficha pasa a la dirección nueva');
    igual([(await cacheDe(nuevaUrl)).cache, (await cacheDe(viejaUrl)).status, borrados(falso)], [UN_ANIO, 200, []], 'CASO 1 (mazos): responde con caché de un año; la vieja sigue arriba');
    ok(Buffer.compare(falso.objetos.get(`mazos-busca2/${nuevaUrl.split('/').pop()}`).buf, img1) === 0, 'es la misma imagen, byte por byte');
    igual(falso.tablas.mazos_busca2.get('mundialista').preview_path, '/dobble-mazos/mundialista.preview.png', 'la ficha con imagen de otro lado no se toca');
    {
      const a = pos(fRn, (x) => x.op === 'subir');
      const b = pos(fRn, (x) => x.op === 'tabla' && x.id === 'edicion-vieja');
      const pedidos = todos(fRn, (x) => x.op === 'pedir' && /^edicion-vieja-/.test(x.ruta));
      ok(a < b && pedidos.length > 0 && Math.max(...pedidos) < b, 'orden: subir → pedir → ficha');
    }
    igual(pw.mazosSinCache(await supabase.listMazosBusca2(cfg)), 0, 'ya no queda ninguna a la vieja');
    for (let i = 0; i < 2; i++) { falso.avanzar(25 * HORA); await pw.renovarMazos(con({})); }
    const rn2 = await pw.renovarMazos(con({}));
    igual([rn2.renovadas, rn2.archivosBorrados, rn2.archivosEnEspera, (await cacheDe(viejaUrl)).status], [0, 0, 0, 200], 'PUNTO 1c: pasados dos días, arreglar de nuevo no renueva nada y la imagen de antes SIGUE arriba (no la subió esta app)');
    // G4: publicar encima de una ficha con imagen ajena no borra lo ajeno.
    falso.limpiarRegistro();
    await pw.publicarMazo(con({ fila: fila('mundialista'), buf: img2 }));
    igual(borrados(falso), [], 'publicar sobre una ficha con imagen de otro lado: no borra nada ajeno');
    // G5: borrar un mazo: se va la ficha; la imagen (la subió esta app), pasado un día.
    falso.limpiarRegistro();
    const urlToy = falso.tablas.mazos_busca2.get('toy').preview_path;
    const bm = await pw.borrarMazo(con({ id: 'toy' }));
    ok(!falso.tablas.mazos_busca2.has('toy'), 'borrar mazo: se va la ficha');
    igual([(await cacheDe(urlToy)).status, borrados(falso), bm.limpieza.enEspera], [200, [], 1], 'CASO 1 (mazos): su imagen sigue arriba (la web guarda la lista unos minutos) y queda esperando');
    falso.avanzar(25 * HORA);
    igual([(await pw.renovarMazos(con({}))).archivosBorrados, (await cacheDe(urlToy)).status], [1, 400], 'pasado el día, se borra');
    // G6: mazo publicado a la vieja (imagen sin huella), borrado: esa imagen no la subió esta versión → queda.
    const viejito = falso.ponerArchivo('mazos-busca2', 'viejito.png', img2, 'image/png');
    falso.ponerFila('mazos_busca2', fila('viejito', { preview_path: viejito }));
    await pw.borrarMazo(con({ id: 'viejito' }));
    for (let i = 0; i < 2; i++) { falso.avanzar(25 * HORA); await pw.publicarMazo(con({ fila: fila('otro'), buf: img1 })); }
    igual((await cacheDe(viejito)).status, 200, 'PUNTO 1c: mazo publicado a la vieja, borrado: su imagen no se borra sola (no está en el registro)');
    // G7: lo que sube el PANEL DE LA WEB a este mismo bucket, aunque el nombre parezca de los nuestros.
    const panel1 = falso.ponerArchivo('mazos-busca2', 'panel-0123456789ab.png', img1, 'image/png', UN_ANIO);
    falso.ponerFila('mazos_busca2', fila('panel', { preview_path: panel1, orden: 5 }));
    const rnP = await pw.renovarMazos(con({})); // esta app la ve en uso, ya con caché: no la toca
    igual([rnP.renovadas, rnP.errores], [0, []], 'una imagen subida desde el panel, ya con caché: arreglar no la toca');
    const panel2 = falso.ponerArchivo('mazos-busca2', 'panel-ba9876543210.png', img2, 'image/png', UN_ANIO);
    falso.ponerFila('mazos_busca2', fila('panel', { preview_path: panel2, orden: 5 })); // desde el panel le cambian la imagen
    falso.limpiarRegistro();
    for (let i = 0; i < 3; i++) {
      falso.avanzar(25 * HORA);
      await pw.renovarMazos(con({}));
      await pw.publicarMazo(con({ fila: fila('otro'), buf: img1 }));
    }
    igual([(await cacheDe(panel1)).status, borrados(falso)], [200, []], 'PUNTO 1c: la imagen que subió el panel y quedó sin usar NO se borra: pasaron tres días y varias limpiezas');
    ok(!Object.keys(anot.leer(cfg, 'mazos-busca2')).some((k) => /^panel-|viejito|banner|edicion-vieja\.png/.test(k)), 'PUNTO 1c: nada de eso está en el registro de lo que subió esta app');
    // G9: PUNTO 1b — una ficha con una dirección que no se entiende: no se borra nada y se dice.
    const u1 = (await pw.publicarMazo(con({ fila: fila('uno'), buf: img1 }))).previewUrl;
    await pw.publicarMazo(con({ fila: fila('uno'), buf: img2 })); // la primera queda esperando
    falso.avanzar(25 * HORA);
    falso.ponerFila('mazos_busca2', fila('rota', { nombre: 'Rota', preview_path: `${url}/storage/v1/object/public/mazos-busca2`, orden: 9 }));
    falso.limpiarRegistro();
    const rr = await pw.renovarMazos(con({}));
    igual([rr.archivosBorrados, rr.archivosEnEspera, borrados(falso), (await cacheDe(u1)).status, rr.errores], [0, 1, [], 200, []], 'PUNTO 1b (mazos): con una dirección que no se entiende, esa pasada no borra nada');
    ok(/no se entiende/.test(rr.aviso) && /el mazo «Rota»/.test(rr.aviso), `PUNTO 1b (mazos): y dice cuál: "${rr.aviso}"`);
    const pr = await pw.publicarMazo(con({ fila: fila('otro'), buf: img1 }));
    ok(pr.limpieza.borrados === 0 && /no se entiende/.test(pr.limpieza.aviso) && borrados(falso).length === 0, 'publicar un mazo tampoco borra mientras esa dirección siga así');
    falso.tablas.mazos_busca2.delete('rota');
    igual([(await pw.renovarMazos(con({}))).archivosBorrados, (await cacheDe(u1)).status], [1, 400], 'corregida la ficha, la limpieza siguiente lo borra');
    ok(falso.objetos.has('mazos-busca2/banner.png'), 'el archivo ajeno del bucket sigue ahí después de todas las limpiezas');
    igual(falso.roturas, [], 'en todo el recorrido de mazos, ninguna ficha nombró una imagen que no existe');
    ok(!falso.registro.some((x) => x.op === 'desconocido'), 'no se pidió nada que el Supabase de mentira no conozca');
  }

  // ================================================================ I
  console.log('\nI) Publicado en la web pero no en el catálogo de esta PC');
  {
    const { falso, publicar } = await mundo('m3');
    const sinUrl = (f) => JSON.parse(JSON.stringify(f, (k, v) => (k === 'arte_url' ? undefined : v)));
    const cat3 = armarCatalogo('cat3');
    await publicar(cat3); // todo lo de esta PC, al día
    const bytesHuerfano = { grande: arte('modelo borrado acá, grande'), chico: arte('modelo borrado acá, chico') };
    const filaHuerfana = {
      id: 'rot_z', numero: '86', nombre: '86', activo: true, orden: 7, arte_incluye_recuadro: true,
      sizes: {
        grande: { arte_url: falso.ponerArchivo('rotulos-modelos', 'rot_z/grande.png', bytesHuerfano.grande, 'image/png'), textBox: { x: 9, y: 9, w: 9, h: 9 }, cutMm: { w: 60, h: 40 } },
        chico: { arte_url: falso.ponerArchivo('rotulos-modelos', 'rot_z/chico.jpg', bytesHuerfano.chico, 'image/jpeg'), textBox: null, cutMm: { w: 40, h: 7 } },
        intermedio: { arte_url: 'https://otra-web.example/intermedio.png', textBox: null, cutMm: null },
      },
    };
    falso.ponerFila('modelos_rotulos', filaHuerfana);
    const bytesFuente = arte('tipografía borrada acá');
    falso.ponerFila('tipografias_rotulos', { id: 'font_z', familia: 'Pacifico', ext: 'ttf', activo: true, orden: 3, archivo_url: falso.ponerArchivo('rotulos-fuentes', 'font_z.ttf', bytesFuente, 'font/ttf') });
    falso.limpiarRegistro();
    r = await publicar(cat3); // sin confirmar que se apague nada
    const fI = foto(falso);
    igual(r.soloEnLaWeb, [{ tipo: 'tipografía', nombre: 'Pacifico', id: 'font_z' }], 'avisa qué tipografía está en la web y no en esta PC');
    igual([r.activosSinApagar, r.apagados], [[{ id: 'rot_z', nombre: '86' }], []], 'PUNTO 2b: y qué modelo sigue ACTIVO en la web sin estar en esta PC (no estaba confirmado: no se apagó)');
    igual([r.errores, r.fuentesErrores, r.sinCacheLargo], [[], [], []], 'sin errores');
    igual([r.archivosSubidos, r.archivosSinCambios, r.archivosBorrados, r.archivosEnEspera], [3, 7, 0, 0], '3 renovados (2 artes + 1 tipografía), 7 de esta PC sin cambios, 0 borrados, nada esperando');
    igual([r.total, r.publicados, r.fuentesPublicadas], [2, 2, 2], 'los contadores de modelos y tipografías son los de esta PC');
    const hz = falso.tablas.modelos_rotulos.get('rot_z');
    ok(/\/rot_z\/grande-[0-9a-f]{12}\.png$/.test(hz.sizes.grande.arte_url) && /\/rot_z\/chico-[0-9a-f]{12}\.jpg$/.test(hz.sizes.chico.arte_url), 'sus direcciones pasan a tener huella (misma extensión)');
    igual(hz.sizes.intermedio.arte_url, 'https://otra-web.example/intermedio.png', 'una dirección de otra web no se toca');
    igual(sinUrl(hz), sinUrl(filaHuerfana), 'de la fila solo cambian las direcciones (sigue activa)');
    igual([(await cacheDe(hz.sizes.grande.arte_url)).cache, (await cacheDe(hz.sizes.chico.arte_url)).cache], [UN_ANIO, UN_ANIO], 'responden con caché de un año');
    ok(Buffer.compare(falso.objetos.get(`rotulos-modelos/rot_z/${hz.sizes.grande.arte_url.split('/').pop()}`).buf, bytesHuerfano.grande) === 0, 'es el mismo archivo, byte por byte');
    igual(subidas(falso).filter((s) => s.ruta.startsWith('rot_z/')).map((s) => [s.contentType, s.cacheControl]).sort(), [['image/jpeg', UN_ANIO], ['image/png', UN_ANIO]], 'suben con su tipo y con caché');
    igual([falso.objetos.has('rotulos-modelos/rot_z/grande.png'), falso.objetos.has('rotulos-modelos/rot_z/chico.jpg'), falso.objetos.has('rotulos-fuentes/font_z.ttf'), borrados(falso)], [true, true, true, []], 'CASO 1: los archivos de antes siguen arriba ese día');
    {
      const a = Math.max(...todos(fI, (x) => x.op === 'subir' && x.ruta.startsWith('rot_z/')));
      const b = pos(fI, (x) => x.op === 'tabla' && x.id === 'rot_z');
      const pedidos = todos(fI, (x) => x.op === 'pedir' && x.ruta.startsWith('rot_z/'));
      ok(a >= 0 && a < b && pedidos.length >= 2 && Math.max(...pedidos) < b, 'orden: subir → pedir → tabla');
      igual(Object.keys(fI.registro[b].fila), ['sizes'], 'a la tabla solo se le manda `sizes`');
    }
    const fz = falso.tablas.tipografias_rotulos.get('font_z');
    ok(/\/font_z-[0-9a-f]{12}\.ttf$/.test(fz.archivo_url) && (await cacheDe(fz.archivo_url)).cache === UN_ANIO, 'la tipografía también: dirección nueva y caché de un año');
    igual([fz.familia, fz.ext, fz.orden, fz.activo], ['Pacifico', 'ttf', 3, true], 'y el resto de su fila igual');
    igual(falso.roturas, [], 'sin roturas');
    // De nuevo, pasado el día: ya están al día. Los de antes no los subió esta app: quedan.
    falso.avanzar(25 * HORA);
    falso.limpiarRegistro();
    r = await publicar(cat3);
    igual([r.archivosSubidos, r.archivosSinCambios, r.archivosBorrados, r.archivosEnEspera, subidas(falso).length], [0, 10, 0, 0, 0], 'publicar otra vez, pasado el día: no sube nada (10 sin cambios) y no borra nada');
    igual([falso.objetos.has('rotulos-modelos/rot_z/grande.png'), falso.objetos.has('rotulos-modelos/rot_z/chico.jpg'), falso.objetos.has('rotulos-fuentes/font_z.ttf')], [true, true, true], 'PUNTO 1c: los de antes (no los subió esta app) siguen arriba');
    igual([r.soloEnLaWeb.length, r.activosSinApagar.length], [1, 1], 'y sigue avisando: la tipografía que está en la web y no acá, y el modelo activo sin apagar');
    ok(!falso.registro.some((x) => x.op === 'tabla' && (x.id === 'rot_z' || x.id === 'font_z')), 'sin volver a escribir sus filas');
    // Falla el cambio de la tabla → queda como estaba.
    const otro = { id: 'rot_w', numero: '9', nombre: '9', activo: true, orden: 8, sizes: { grande: { arte_url: falso.ponerArchivo('rotulos-modelos', 'rot_w/grande.png', arte('otro borrado'), 'image/png'), textBox: null, cutMm: null } } };
    falso.ponerFila('modelos_rotulos', otro);
    falso.limpiarRegistro();
    falso.fallar({ metodo: 'PATCH', ruta: /\/rest\/v1\/modelos_rotulos$/ });
    r = await publicar(cat3);
    ok(r.errores.length === 1 && /está en la web, no en esta PC/.test(r.errores[0].nombre), 'falla el cambio de la tabla: error en ese modelo');
    igual(falso.tablas.modelos_rotulos.get('rot_w').sizes.grande.arte_url, otro.sizes.grande.arte_url, 'su fila queda como estaba');
    ok(falso.objetos.has('rotulos-modelos/rot_w/grande.png') && borrados(falso).length === 0, 'y su archivo no se borra');
    igual(falso.roturas, [], 'sin roturas');
    r = await publicar(cat3);
    ok(r.errores.length === 0 && /rot_w\/grande-[0-9a-f]{12}\.png$/.test(falso.tablas.modelos_rotulos.get('rot_w').sizes.grande.arte_url), 'la próxima publicación lo deja bien');
    falso.avanzar(25 * HORA);
    r = await publicar(cat3);
    igual(urlsDeLasTablas(falso).filter((u) => !/-[0-9a-f]{12}\./.test(u)), [], 'las tablas ya no nombran ningún archivo con nombre viejo');
    igual(sueltos(falso, 'rotulos-modelos'), ['rot_w/grande.png', 'rot_z/chico.jpg', 'rot_z/grande.png'], 'PUNTO 1c: los tres de antes quedan arriba, sueltos (los subió otro: no se borran solos)');
    ok(!falso.registro.some((x) => x.op === 'desconocido'), 'no se pidió nada que el Supabase de mentira no conozca');
  }

  // ================================================================ J
  console.log('\nJ) La limpieza, caso por caso');
  {
    const { falso, cfg, anot, publicar, archivoDe, anotadorDe } = await mundo('m4');
    const BM = 'rotulos-modelos';
    const cat4 = armarCatalogo('cat4');
    r = await publicar(cat4);
    igual([r.archivosSubidos, r.archivosEnEspera, sueltos(falso, BM)], [7, 0, []], 'punto de partida: todo publicado, nada suelto');

    // J1: PUNTO 1c — los sueltos que esta PC no subió ni tiene anotados no se borran nunca.
    const restos = [
      [BM, 'rot_a/grande-000000000001.png'], // arte que cambió dos veces / corte entre la tabla y el borrado
      [BM, 'rot_a/chico.png'], // nombre viejo de un modelo conocido (borrado que falló)
      [BM, 'rot_ido/grande-000000000002.png'], // de un modelo que ya no está en ningún lado
      ['rotulos-fuentes', 'font_x-000000000003.ttf'],
      ['rotulos-fuentes', 'font_y.otf'],
    ];
    for (const [b, n] of restos) falso.ponerArchivo(b, n, arte(`resto ${n}`), 'image/png');
    falso.ponerArchivo(BM, 'logo.png', arte('logo'), 'image/png'); // sin forma de archivo de PrintLayout
    for (let i = 0; i < 2; i++) { falso.avanzar(25 * HORA); falso.limpiarRegistro(); r = await publicar(cat4); }
    igual([r.archivosBorrados, r.archivosEnEspera, borrados(falso), restos.every(([b, n]) => falso.objetos.has(`${b}/${n}`))], [0, 0, [], true], 'PUNTO 1c: sueltos que esta PC no subió: pasados dos días y dos publicaciones siguen ahí');

    // J1b: la PC que ya publicó con la 0.1.250 SÍ los tiene anotados (registro viejo, v 1):
    // esos se borran cuando cumplen su día. Es el caso de la PC del taller.
    const sellos = {};
    for (const [b, niveles] of [[BM, 1], ['rotulos-fuentes', 0]]) {
      for (const a of (await supabase.listarBucket(cfg, b, { niveles })).archivos) sellos[`${b}/${a.ruta}`] = a.sello;
    }
    const hace23 = falso.estado.ahora - 23 * HORA;
    const v1 = { v: 1, proyectos: { [cfg.supabaseUrl]: Object.fromEntries([
      ...restos.map(([b, n]) => [`${b}/${n}`, { visto: hace23, sello: sellos[`${b}/${n}`] }]),
      [`${BM}/logo.png`, { visto: hace23, sello: sellos[`${BM}/logo.png`] }], // anotado, pero sin nombre de archivo de la app
      ['mazos-busca2/banner.png', { visto: hace23, sello: 'x' }], // de mazos: ahí también sube la web
      [`${BM}/sin-fecha.png`, { sello: 'y' }], // anotación rota
    ]) } };
    fs.mkdirSync(path.dirname(archivoDe('pc-v1')), { recursive: true });
    fs.writeFileSync(archivoDe('pc-v1'), JSON.stringify(v1));
    const anotV1 = anotadorDe('pc-v1');
    igual([Object.keys(anotV1.leer(cfg, BM)).length, Object.keys(anotV1.leer(cfg, 'rotulos-fuentes')).length, anotV1.leer(cfg, 'mazos-busca2')], [4, 2, {}], 'del registro de la 0.1.250 se conserva lo de los dos buckets de rótulos; lo de mazos se descarta');
    igual(anotV1.leer(cfg, BM)['rot_a/chico.png'], { desde: hace23, visto: hace23, sello: sellos[`${BM}/rot_a/chico.png`] }, 'cada anotación conserva desde cuándo estaba sin nombrar');
    falso.limpiarRegistro();
    r = await publicar(cat4, anotV1);
    igual([r.archivosBorrados, r.archivosEnEspera, borrados(falso)], [0, 5, []], 'a las 23 horas de anotados: los 5 siguen esperando (logo.png no cuenta: no tiene nombre de archivo de la app)');
    igual(JSON.parse(fs.readFileSync(archivoDe('pc-v1'), 'utf8')).v, 2, 'el registro queda guardado en el formato nuevo');
    falso.avanzar(2 * HORA);
    falso.limpiarRegistro();
    r = await publicar(cat4, anotV1);
    igual([r.archivosBorrados, r.archivosEnEspera, borrados(falso).slice().sort()], [5, 0, restos.map(([, n]) => n).sort()], 'CASO 1: a las 25 horas la limpieza se lleva los 5 que esa PC tenía anotados');
    ok(falso.objetos.has(`${BM}/logo.png`), 'PUNTO 1c: lo que no tiene nombre de archivo de PrintLayout no se borra aunque esté anotado');
    ok((await direccionesDeLasTablas(falso)).every((x) => x.status === 200), 'y todo lo que nombran las tablas sigue respondiendo');
    falso.objetos.delete(`${BM}/logo.png`);

    // J2: un archivo que vuelve a estar en uso sale de la lista.
    const grandeV1 = fs.readFileSync(cat4.archivo('models', 'rot_a', 'grande.png'));
    const url1 = falso.tablas.modelos_rotulos.get('rot_a').sizes.grande.arte_url;
    fs.writeFileSync(cat4.archivo('models', 'rot_a', 'grande.png'), arte('rot_a grande OTRO'));
    r = await publicar(cat4);
    const url2 = falso.tablas.modelos_rotulos.get('rot_a').sizes.grande.arte_url;
    igual([r.archivosEnEspera, url1 !== url2], [1, true], 'cambia el arte: el de antes queda esperando');
    falso.avanzar(20 * HORA);
    fs.writeFileSync(cat4.archivo('models', 'rot_a', 'grande.png'), grandeV1); // se vuelve al arte de antes
    r = await publicar(cat4);
    igual([falso.tablas.modelos_rotulos.get('rot_a').sizes.grande.arte_url, r.archivosEnEspera], [url1, 1], 'se vuelve al arte de antes: la fila lo nombra de nuevo; ahora espera el otro');
    falso.avanzar(10 * HORA); // 30 h desde que el primero quedó sin nombrar; 10 h el segundo
    falso.limpiarRegistro();
    r = await publicar(cat4);
    igual([r.archivosBorrados, await estados([url1, url2])], [0, [200, 200]], 'el que volvió a estar en uso NO se borra aunque hayan pasado 30 horas de su primera anotación');
    falso.avanzar(20 * HORA);
    r = await publicar(cat4);
    igual([r.archivosBorrados, await estados([url1, url2])], [1, [200, 400]], 'y el otro se borra cuando cumple SU día');

    // J3: si alguien lo volvió a subir, la cuenta empieza de nuevo.
    const enUso = (extra = []) => pw.usoDe(BM, [...urlsDeLasTablas(falso).map((u) => ({ quien: 'una fila', direccion: u })), ...extra]);
    const limpiar = (mas = {}) => pw.limpiarBucket({ supabase, cfg, anotador: anot, bucket: BM, recien: new Set(), nombradas: async () => enUso(), ...mas });
    const X = 'rot_a/intermedio-00000000000a.png';
    falso.ponerArchivo(BM, X, arte('X'), 'image/png');
    igual(await limpiar({ subidos: [X] }), { borrados: 0, enEspera: 1, aviso: '' }, 'un archivo que subió esta app y nadie nombra: anotado');
    falso.avanzar(20 * HORA);
    falso.ponerArchivo(BM, X, arte('X'), 'image/png'); // otra PC lo volvió a subir (lo usó y lo dejó)
    falso.avanzar(10 * HORA);
    igual([await limpiar(), falso.objetos.has(`${BM}/${X}`)], [{ borrados: 0, enEspera: 1, aviso: '' }, true], 'a las 30 horas NO se borra: lo volvieron a subir a las 20 y la cuenta empezó de nuevo');
    falso.avanzar(23 * HORA);
    igual((await limpiar()).borrados, 0, '23 horas después de eso: todavía no');
    falso.avanzar(2 * HORA);
    igual([(await limpiar()).borrados, falso.objetos.has(`${BM}/${X}`)], [1, false], '25 horas después: sí');
    // … y el mismo archivo SIN pasar por el registro no se borra nunca.
    const Y = 'rot_a/intermedio-00000000000b.png';
    falso.ponerArchivo(BM, Y, arte('Y'), 'image/png');
    igual(await limpiar(), { borrados: 0, enEspera: 0, aviso: '' }, 'PUNTO 1c: el mismo caso con un archivo que esta app no subió: ni se anota');
    falso.avanzar(49 * HORA);
    igual([await limpiar(), falso.objetos.has(`${BM}/${Y}`)], [{ borrados: 0, enEspera: 0, aviso: '' }, true], 'PUNTO 1c: y dos días después sigue ahí');
    falso.objetos.delete(`${BM}/${Y}`);

    // J4: nunca en la misma publicación, aunque estuviera anotado de antes.
    const rutaChicoB = rutaDe(falso, BM, falso.tablas.modelos_rotulos.get('rot_b').sizes.chico.arte_url);
    const urlChicoB = falso.tablas.modelos_rotulos.get('rot_b').sizes.chico.arte_url;
    const selloChicoB = (await supabase.listarBucket(cfg, BM, { niveles: 1 })).archivos.find((a) => a.ruta === rutaChicoB).sello;
    anot.guardar(cfg, BM, { ...anot.leer(cfg, BM), [rutaChicoB]: { desde: 1, visto: falso.estado.ahora - 10 * 24 * HORA, sello: selloChicoB } }); // anotación vieja y equivocada: hace 10 días
    fs.writeFileSync(cat4.archivo('models', 'rot_b', 'chico.png'), arte('rot_b chico NUEVO'));
    falso.limpiarRegistro();
    r = await publicar(cat4);
    igual([(await cacheDe(urlChicoB)).status, borrados(falso), r.archivosEnEspera], [200, [], 1], 'CASO 1: lo que la tabla dejó de nombrar en ESTA publicación no se borra, aunque el registro dijera "hace 10 días"');
    igual(anot.leer(cfg, BM)[rutaChicoB].visto, falso.estado.ahora, 'su cuenta empieza hoy');

    // J5: el registro de esta PC roto → se arma de nuevo con lo que está en uso; lo que esperaba ya no se borra.
    falso.avanzar(25 * HORA);
    fs.writeFileSync(archivoDe('pc-a'), '{{{ roto');
    try { fs.rmSync(`${archivoDe('pc-a')}.bak`); } catch (_) { /* no había */ }
    falso.limpiarRegistro();
    r = await publicar(cat4);
    igual([r.archivosBorrados, borrados(falso), r.archivosEnEspera, r.errores], [0, [], 0, []], 'registro ilegible: la publicación sale igual y no borra nada');
    igual(Object.keys(anot.leer(cfg, BM)).sort(), falso.archivosDe(BM).filter((n) => n !== rutaChicoB), 'vuelven a entrar los archivos que esta PC tiene publicados');
    falso.avanzar(25 * HORA);
    r = await publicar(cat4);
    igual([r.archivosBorrados, (await cacheDe(urlChicoB)).status], [0, 200], 'PUNTO 1c: el que esperaba quedó fuera del registro: ya no se borra solo (lado seguro)');
    falso.objetos.delete(`${BM}/${rutaChicoB}`);

    // J6: si la hora del servidor va para atrás, no se borra.
    fs.writeFileSync(cat4.archivo('models', 'rot_b', 'chico.png'), arte('rot_b chico OTRO MÁS'));
    r = await publicar(cat4);
    falso.avanzar(-72 * HORA);
    falso.limpiarRegistro();
    r = await publicar(cat4);
    igual([r.archivosBorrados, borrados(falso), r.archivosEnEspera], [0, [], 1], 'la hora va para atrás: no borra y vuelve a contar desde ahí');
    falso.avanzar(23 * HORA);
    igual((await publicar(cat4)).archivosBorrados, 0, '23 horas después: no');
    falso.avanzar(2 * HORA);
    igual((await publicar(cat4)).archivosBorrados, 1, '25 horas después: sí');

    // J7: PUNTO 1d — entre elegir qué borrar y borrarlo, otra PC lo volvió a nombrar.
    const Z = 'rot_a/chico-00000000000c.png';
    falso.ponerArchivo(BM, Z, arte('Z'), 'image/png');
    await limpiar({ subidos: [Z] });
    falso.avanzar(25 * HORA);
    let llamadas = 0;
    falso.limpiarRegistro();
    let res = await limpiar({ nombradas: async () => { llamadas += 1; const u = enUso(); if (llamadas >= 2) u.rutas.add(Z); return u; } });
    igual([res, llamadas, falso.objetos.has(`${BM}/${Z}`), borrados(falso)], [{ borrados: 0, enEspera: 0, aviso: '' }, 2, true, []], 'PUNTO 1d: la tabla lo vuelve a nombrar justo antes del borrado: NO se borra');
    igual(anot.leer(cfg, BM)[Z].visto, undefined, 'y deja de esperar (está en uso)');
    // … y si justo antes de borrar aparece una dirección que no se entiende, tampoco.
    igual(await limpiar(), { borrados: 0, enEspera: 1, aviso: '' }, 'vuelve a quedar sin nombrar: la cuenta empieza de nuevo');
    falso.avanzar(25 * HORA);
    llamadas = 0;
    res = await limpiar({ nombradas: async () => { llamadas += 1; const u = enUso(); if (llamadas >= 2) u.raras.push({ quien: 'modelo «9» (grande)', direccion: 'cualquier cosa' }); return u; } });
    ok(res.borrados === 0 && res.enEspera === 1 && /no se entiende/.test(res.aviso) && /modelo «9» \(grande\)/.test(res.aviso) && falso.objetos.has(`${BM}/${Z}`), `PUNTO 1b: una dirección que no se entiende justo antes de borrar: no borra y lo dice: "${res.aviso}"`);
    res = await limpiar({ nombradas: async () => { const u = enUso(); u.raras.push({ quien: 'modelo «9» (grande)', direccion: 'cualquier cosa' }); return u; } });
    ok(res.borrados === 0 && res.enEspera === 1 && /no se entiende/.test(res.aviso), 'PUNTO 1b: lo mismo si aparece al clasificar');
    // J8: una fila lo nombra desde OTRO sitio (dirección que no es de Storage) con ese mismo nombre de archivo.
    res = await limpiar({ nombradas: async () => enUso([{ quien: 'modelo «9»', direccion: 'https://imagenes.otra-web.example/rotulos/chico-00000000000c.png?v=2' }]) });
    igual([res, falso.objetos.has(`${BM}/${Z}`)], [{ borrados: 0, enEspera: 0, aviso: '' }, true], 'un archivo con el mismo nombre que una dirección de otro sitio tampoco se borra (por las dudas)');
    await limpiar();
    falso.avanzar(25 * HORA);
    igual([await limpiar(), falso.objetos.has(`${BM}/${Z}`)], [{ borrados: 1, enEspera: 0, aviso: '' }, false], 'sin nada de eso, pasado el día, se borra');
    // J9: si no se puede anotar lo que se subió, se avisa (y no se borra).
    const soloLee = { leer: (...a) => anot.leer(...a), guardar: (...a) => anot.guardar(...a), registrar: () => { throw new Error('disco lleno'); } };
    res = await pw.limpiarBucket({ supabase, cfg, anotador: soloLee, bucket: BM, recien: new Set(), nombradas: async () => enUso(), subidos: ['rot_a/chico-00000000000d.png'] });
    ok(res.borrados === 0 && /No se pudo anotar/.test(res.aviso), 'si no se puede anotar lo subido, la limpieza lo avisa');
    // J10: más de 100 para borrar y la relectura falla en la segunda tanda.
    const muchos = Array.from({ length: 150 }, (_, i) => `rot_k/grande-${i.toString(16).padStart(12, '0')}.png`);
    for (const n of muchos) falso.ponerArchivo(BM, n, 'x', 'image/png');
    igual(await limpiar({ subidos: muchos }), { borrados: 0, enEspera: 150, aviso: '' }, '150 archivos de esta app sin nombrar: anotados');
    falso.avanzar(25 * HORA);
    llamadas = 0;
    falso.limpiarRegistro();
    res = await limpiar({ nombradas: async () => { llamadas += 1; if (llamadas === 3) throw new Error('se cortó la red'); return enUso(); } });
    igual([res.borrados, res.enEspera, falso.registro.filter((x) => x.op === 'borrar').map((x) => x.rutas.length)], [100, 50, [100]], 'PUNTO 1d: se relee antes de CADA tanda de 100; si la relectura de la segunda falla, esa tanda no se borra');
    ok(/No se pudieron revisar/.test(res.aviso) && /se cortó la red/.test(res.aviso) && /no se borró ninguno más/.test(res.aviso), `y el aviso no dice que no se borró nada: "${res.aviso}"`);
    igual([await limpiar(), falso.archivosDe(BM).filter((n) => n.startsWith('rot_k/')).length], [{ borrados: 50, enEspera: 0, aviso: '' }, 0], 'la pasada siguiente borra los 50 que faltaban');
    igual([falso.roturas, sueltos(falso, BM)], [[], []], 'sin roturas; no quedó nada suelto');
  }

  // ================================================================ K
  console.log('\nK) Dos PC publicando a la vez');
  {
    const { falso, cfg, anot, anotadorDe, publicar } = await mundo('m5');
    const cat5 = armarCatalogo('cat5');
    await publicar(cat5);
    // K1: otra PC borra un archivo que para esta "no cambió", después de que esta leyó la tabla.
    const urlG = falso.tablas.modelos_rotulos.get('rot_a').sizes.grande.arte_url;
    const rutaG = rutaDe(falso, 'rotulos-modelos', urlG);
    falso.limpiarRegistro();
    falso.cuando({ metodo: 'GET', ruta: /\/rest\/v1\/modelos_rotulos$/, si: (u) => u.searchParams.get('id') === 'eq.rot_a' }, () => { falso.objetos.delete(`rotulos-modelos/${rutaG}`); });
    r = await publicar(cat5);
    igual([r.errores, r.publicados, r.archivosSubidos, r.archivosSinCambios], [[], 2, 1, 6], 'CASO 3: el archivo que "no cambió" ya no estaba: se vuelve a subir solo ese');
    {
      const pedidos = todos(falso, (x) => x.op === 'pedir' && x.ruta === rutaG);
      const sub = pos(falso, (x) => x.op === 'subir' && x.ruta === rutaG);
      const tabla = pos(falso, (x) => x.op === 'tabla' && x.id === 'rot_a');
      igual(pedidos.map((i) => falso.registro[i].status), [400, 200], 'CASO 3: lo pidió, no respondió, lo subió y lo volvió a pedir');
      ok(pedidos[0] < sub && sub < pedidos[1] && pedidos[1] < tabla, 'CASO 3: todo eso ANTES de escribir la fila');
    }
    igual([await estados(urlsDeLasTablas(falso)), falso.roturas], [Array(7).fill(200), []], 'todas las direcciones de las tablas responden; la fila nunca nombró un archivo que no estaba');
    // … y si ni subiéndolo responde, la fila no se escribe.
    const filaAntesK = JSON.stringify(falso.tablas.modelos_rotulos.get('rot_b'));
    const rutaChico = rutaDe(falso, 'rotulos-modelos', falso.tablas.modelos_rotulos.get('rot_b').sizes.chico.arte_url);
    falso.limpiarRegistro();
    falso.fallar({ metodo: 'GET', ruta: /\/object\/public\/rotulos-modelos\/rot_b\/chico-/, status: 400, veces: 2 });
    r = await publicar(cat5);
    ok(r.errores.length === 1 && r.errores[0].nombre === '51' && /no responde/.test(r.errores[0].error), 'CASO 3: un archivo que "no cambió" y no responde ni volviéndolo a subir → error en ese modelo');
    ok(JSON.stringify(falso.tablas.modelos_rotulos.get('rot_b')) === filaAntesK && !falso.registro.some((x) => x.op === 'tabla' && x.id === 'rot_b'), 'y su fila NO se escribe');
    ok(subidas(falso).some((s) => s.ruta === rutaChico), '(lo intentó subir)');

    // K2: otra PC vuelve a publicar un modelo después de que esta leyó la lista del principio.
    const DE_LA_OTRA = 'rot_b/grande-aaaaaaaaaaaa.jpg';
    let deLaOtra = '';
    falso.limpiarRegistro();
    falso.cuando({ metodo: 'GET', ruta: /\/rest\/v1\/modelos_rotulos$/, si: (u) => u.searchParams.get('id') === 'eq.rot_a' }, () => {
      deLaOtra = falso.ponerArchivo('rotulos-modelos', DE_LA_OTRA, arte('rot_b, el de la otra PC'), 'image/jpeg', UN_ANIO);
      const f = copia(falso.tablas.modelos_rotulos.get('rot_b'));
      f.sizes.grande.arte_url = deLaOtra;
      falso.ponerFila('modelos_rotulos', f);
    });
    r = await publicar(cat5);
    igual([r.errores, r.publicados], [[], 2], 'la otra PC cambió una fila en el medio: esta publica sin error');
    ok(falso.tablas.modelos_rotulos.get('rot_b').sizes.grande.arte_url !== deLaOtra, 'gana la última en escribir (esta), con un archivo que responde');
    igual([(await cacheDe(deLaOtra)).status, borrados(falso), falso.roturas], [200, [], []], 'el archivo de la otra PC NO se borra en esta publicación; sin roturas');
    igual(await estados(urlsDeLasTablas(falso)), Array(7).fill(200), 'todo lo que nombran las tablas responde');
    falso.avanzar(25 * HORA);
    r = await publicar(cat5);
    igual([(await cacheDe(deLaOtra)).status, r.archivosBorrados, sueltos(falso, 'rotulos-modelos')], [200, 0, [DE_LA_OTRA]], 'PUNTO 1c: pasado el día esta PC tampoco lo borra: no lo subió ella');
    // La PC que SÍ lo subió lo tiene en su registro: esa lo limpia.
    const anotB = anotadorDe('pc-b');
    anotB.registrar(cfg, 'rotulos-modelos', [DE_LA_OTRA]);
    r = await publicar(cat5, anotB);
    igual([r.archivosBorrados, r.archivosEnEspera], [0, 1], 'la PC que lo subió lo ve sin nombrar: lo anota');
    falso.avanzar(25 * HORA);
    r = await publicar(cat5, anotB);
    igual([r.archivosBorrados, (await cacheDe(deLaOtra)).status, sueltos(falso, 'rotulos-modelos')], [1, 400, []], 'y pasado SU día lo borra ella');

    // K3: cada PC lleva su cuenta; ninguna borra antes del día.
    const urlX = falso.tablas.modelos_rotulos.get('rot_a').sizes.chico.arte_url;
    fs.writeFileSync(cat5.archivo('models', 'rot_a', 'chico.png'), arte('rot_a chico de las dos PC'));
    r = await publicar(cat5, anot); // la PC A deja sin nombrar el chico de antes
    igual(r.archivosEnEspera, 1, 'la PC A cambia un arte: el de antes queda esperando en su registro');
    falso.avanzar(20 * HORA);
    r = await publicar(cat5, anotB); // la PC B (que también lo tenía publicado) lo ve suelto por primera vez
    igual([r.archivosBorrados, r.archivosEnEspera], [0, 1], 'la PC B lo ve suelto por primera vez a las 20 horas: lo anota');
    falso.avanzar(10 * HORA);
    falso.limpiarRegistro();
    r = await publicar(cat5, anotB);
    igual([r.archivosBorrados, (await cacheDe(urlX)).status], [0, 200], 'a las 30 horas, la PC B no lo borra (para ella pasaron 10)');
    r = await publicar(cat5, anot);
    igual([r.archivosBorrados, (await cacheDe(urlX)).status], [1, 400], 'la PC A sí (para ella pasaron 30)');
    r = await publicar(cat5, anotB);
    igual([r.archivosBorrados, r.archivosEnEspera, r.avisos], [0, 0, []], 'y la PC B lo saca de su lista sin error: ya no está');
    igual(falso.roturas, [], 'sin roturas');
  }

  // ================================================================ L
  console.log('\nL) PUNTO 2b: un modelo activo en la web que esta PC no tiene se APAGA al publicar (la fila no se borra)');
  {
    const { falso, cfg, anot, publicar } = await mundo('m6');
    const cat6 = armarCatalogo('cat6');
    await publicar(cat6);
    const filaWeb = (id, nombre, extra = {}) => ({
      id, numero: nombre, nombre, activo: true, orden: 7, arte_incluye_recuadro: false,
      sizes: { grande: { arte_url: falso.ponerArchivo('rotulos-modelos', `${id}/grande.png`, arte(`${id} grande`), 'image/png'), textBox: { x: 1, y: 1, w: 1, h: 1 }, cutMm: { w: 60, h: 40 } } },
      ...extra,
    });
    falso.ponerFila('modelos_rotulos', filaWeb('rot_z', '86'));
    falso.ponerFila('modelos_rotulos', filaWeb('rot_y', '9'));
    falso.ponerFila('modelos_rotulos', filaWeb('rot_x', '100', { activo: false })); // ya estaba apagado
    const activo = (id) => falso.tablas.modelos_rotulos.get(id)?.activo;
    const comparar = (store = cat6.store) => pw.compararConLaWeb({ supabase, cfg, store });

    // L1: antes de publicar, la comparación dice cuáles se apagan (con nombre) y no escribe nada.
    falso.limpiarRegistro();
    let c = await comparar();
    igual(c, { listasDeCopia: [], enCatalogo: 2, activosEnLaWeb: 4, seApagan: [{ id: 'rot_y', nombre: '9' }, { id: 'rot_z', nombre: '86' }], muchos: true, catalogoVacio: false, fuentesActivas: 2, fuentesSeApagan: [], fuentesMuchas: false }, 'comparar: los activos de la web que esta PC no tiene, con nombre y en orden (el apagado no figura)');
    ok(falso.registro.length > 0 && falso.registro.every((x) => x.op === 'leer'), 'comparar solo lee');

    // L2: publicar SIN confirmar no apaga nada; lo informa.
    r = await publicar(cat6);
    igual([r.apagados, r.activosSinApagar, r.catalogoVacio], [[], [{ id: 'rot_y', nombre: '9' }, { id: 'rot_z', nombre: '86' }], false], 'sin confirmación no se apaga ninguno; quedan informados como activos sin apagar');
    igual([activo('rot_y'), activo('rot_z')], [true, true], 'y siguen activos');

    // L3: confirmado uno → ese queda con activo = false. La fila no se borra, sus archivos tampoco.
    const zAntes = copia(falso.tablas.modelos_rotulos.get('rot_z'));
    falso.limpiarRegistro();
    r = await publicar(cat6, anot, { confirmaMuchos: true, apagar: ['rot_z'] });
    igual([r.apagados, r.activosSinApagar, r.errores], [[{ id: 'rot_z', nombre: '86' }], [{ id: 'rot_y', nombre: '9' }], []], 'confirmado «86»: se apaga ese y solo ese');
    igual([activo('rot_z'), falso.tablas.modelos_rotulos.has('rot_z'), falso.tablas.modelos_rotulos.size], [false, true, 5], 'queda con activo = false; la fila NO se borra');
    igual(falso.tablas.modelos_rotulos.get('rot_z'), { ...zAntes, activo: false }, 'y de la fila no cambia nada más');
    igual(falso.registro.filter((x) => x.op === 'tabla' && x.id === 'rot_z').map((x) => x.fila), [{ activo: false }], 'a la tabla solo se le mandó activo = false');
    ok(!falso.registro.some((x) => x.op === 'tabla-borrar') && borrados(falso).length === 0, 'no se borró ninguna fila ni ningún archivo');
    igual([activo('rot_a'), activo('rot_b'), activo('rot_y'), activo('rot_x')], [true, true, true, false], 'los demás quedan como estaban');
    falso.avanzar(25 * HORA);
    falso.limpiarRegistro();
    r = await publicar(cat6, anot, { confirmaMuchos: true, apagar: ['rot_z'] });
    igual([r.apagados, r.activosSinApagar, falso.registro.some((x) => x.op === 'tabla' && x.id === 'rot_z')], [[], [{ id: 'rot_y', nombre: '9' }], false], 'publicar de nuevo: el que ya está apagado no se vuelve a tocar');
    igual([(await cacheDe(falso.tablas.modelos_rotulos.get('rot_z').sizes.grande.arte_url)).status, borrados(falso)], [200, []], 'pasado el día sus archivos siguen arriba (la fila los sigue nombrando)');
    igual((await comparar()).seApagan, [{ id: 'rot_y', nombre: '9' }], 'la comparación ya no lo muestra');

    // L4: nunca apaga un modelo que está en el catálogo de esta PC, aunque venga en la lista.
    r = await publicar(cat6, anot, { confirmaMuchos: true, apagar: ['rot_a', 'rot_b', 'rot_y', 'rot_nadie'] });
    igual([r.apagados, r.activosSinApagar, activo('rot_a'), activo('rot_b'), activo('rot_y')], [[{ id: 'rot_y', nombre: '9' }], [], true, true, false], 'un modelo que esta PC tiene no se apaga aunque venga en la lista');

    // L5: si el modelo vuelve al catálogo, publicar lo prende de nuevo.
    cat6.modelos.push({ id: 'rot_z', nombre: '86', sizes: { grande: { arteFile: 'grande.png', ext: 'png', textBox: { x: 1, y: 1, w: 1, h: 1 }, cutMm: { w: 60, h: 40 } } } });
    fs.mkdirSync(cat6.archivo('models', 'rot_z'), { recursive: true });
    fs.writeFileSync(cat6.archivo('models', 'rot_z', 'grande.png'), arte('rot_z vuelve'));
    r = await publicar(cat6);
    igual([activo('rot_z'), r.apagados, r.activosSinApagar, r.publicados], [true, [], [], 3], 'el modelo vuelve al catálogo: al publicar queda activo otra vez');
    cat6.modelos.pop();

    // L6: con el catálogo VACÍO no se apaga nada (un catálogo que no cargó no deja la web sin modelos).
    const vacio = { ...cat6.store, listModels: () => [], listFonts: () => [] };
    c = await comparar(vacio);
    igual([c.catalogoVacio, c.seApagan, c.activosEnLaWeb], [true, [], 3], 'comparar con el catálogo vacío: no propone apagar nada');
    r = await pw.publicarRotulos({ supabase, cfg, store: vacio, anotador: anot, confirmaMuchos: true, apagar: ['rot_a', 'rot_b', 'rot_z'] });
    igual([r.apagados, r.catalogoVacio, r.activosSinApagar.map((x) => x.id), activo('rot_a'), activo('rot_b'), activo('rot_z')], [[], true, ['rot_a', 'rot_b', 'rot_z'], true, true, true], 'publicar con el catálogo vacío: no apaga nada aunque estuviera confirmado');

    // L7: falla el apagado → error con nombre; sigue activo y se reintenta la próxima vez.
    falso.limpiarRegistro();
    falso.fallar({ metodo: 'PATCH', ruta: /\/rest\/v1\/modelos_rotulos$/ });
    r = await publicar(cat6, anot, { confirmaMuchos: true, apagar: ['rot_z'] });
    ok(r.errores.length === 1 && /86 \(no se pudo apagar en la web\)/.test(r.errores[0].nombre) && activo('rot_z') === true, 'falla el apagado: error con nombre y el modelo sigue activo');
    igual([r.apagados, r.activosSinApagar], [[], [{ id: 'rot_z', nombre: '86' }]], 'y queda informado como activo sin apagar');
    r = await publicar(cat6, anot, { confirmaMuchos: true, apagar: ['rot_z'] });
    igual([r.apagados, r.errores, activo('rot_z')], [[{ id: 'rot_z', nombre: '86' }], [], false], 'la publicación siguiente lo apaga');

    // L8: si lo de ESTA PC no quedó publicado entero, no se apaga nada (la web no puede quedar sin modelos).
    falso.ponerFila('modelos_rotulos', filaWeb('rot_v', '77'));
    await publicar(cat6); // (deja al día sus archivos; sin confirmar no lo apaga)
    const chicoB = fs.readFileSync(cat6.archivo('models', 'rot_b', 'chico.png'));
    fs.writeFileSync(cat6.archivo('models', 'rot_b', 'chico.png'), arte('rot_b chico que no sube'));
    falso.limpiarRegistro();
    falso.fallar({ metodo: 'POST', ruta: /\/storage\/v1\/object\/rotulos-modelos\/rot_b\/chico-/ });
    r = await publicar(cat6, anot, { confirmaMuchos: true, apagar: ['rot_v'] });
    igual([r.errores.length, r.apagados, r.activosSinApagar, activo('rot_v')], [1, [], [{ id: 'rot_v', nombre: '77' }], true], 'un modelo de esta PC no se pudo publicar: NO se apaga el confirmado');
    ok(r.sinApagarPorque === 'errores' && !falso.registro.some((x) => x.op === 'tabla' && x.id === 'rot_v'), `y dice por qué: "${r.sinApagarPorque}" (no escribió nada en esa fila)`);
    fs.writeFileSync(cat6.archivo('models', 'rot_b', 'chico.png'), chicoB);
    const medianoA = fs.readFileSync(cat6.archivo('models', 'rot_a', 'intermedio.png'));
    fs.rmSync(cat6.archivo('models', 'rot_a', 'intermedio.png'));
    r = await publicar(cat6, anot, { confirmaMuchos: true, apagar: ['rot_v'] });
    igual([r.errores, r.faltanArchivos.length, r.apagados, activo('rot_v')], [[], 1, [], true], 'a un modelo de esta PC le falta un archivo: tampoco se apaga');
    igual(r.sinApagarPorque, 'faltan', 'y dice por qué');
    fs.writeFileSync(cat6.archivo('models', 'rot_a', 'intermedio.png'), medianoA);
    // Ningún modelo de esta PC llega a publicarse (todas las subidas fallan): la web queda como estaba.
    const sinArchivos = { ...cat6.store, modelDir: (id) => path.join(TMP, 'no-existe', id) };
    r = await pw.publicarRotulos({ supabase, cfg, store: sinArchivos, anotador: anot, confirmaMuchos: true, apagar: ['rot_v'] });
    igual([r.publicados, r.apagados, activo('rot_v'), activo('rot_a'), activo('rot_b')], [0, [], true, true, true], 'la carpeta del catálogo no se puede leer: no se publica ni se apaga nada');
    // Un modelo que entró al catálogo MIENTRAS se publicaba ya no es "uno que esta PC no tiene".
    let lecturas = 0;
    const entraDespues = { ...cat6.store, listModels: () => { lecturas += 1; const base = cat6.store.listModels(); return lecturas === 1 ? base : [...base, { id: 'rot_v', nombre: '77', sizes: {} }]; } };
    r = await pw.publicarRotulos({ supabase, cfg, store: entraDespues, anotador: anot, confirmaMuchos: true, apagar: ['rot_v'] });
    igual([r.apagados, r.activosSinApagar, activo('rot_v'), r.errores], [[], [], true, []], 'el modelo que entró al catálogo durante la publicación no se apaga');
    // Ningún modelo de esta PC tiene arte (no hay nada que publicar): tampoco se apaga.
    const sinArte = { ...cat6.store, listModels: () => cat6.store.listModels().map((m) => ({ ...m, sizes: {} })) };
    r = await pw.publicarRotulos({ supabase, cfg, store: sinArte, anotador: anot, confirmaMuchos: true, apagar: ['rot_v'] });
    igual([r.publicados, r.errores, r.faltanArchivos.filter((f) => f.tipo === 'modelo'), r.apagados, activo('rot_v')], [0, [], [], [], true], 'ningún modelo de esta PC llegó a publicarse (sin errores ni archivos que falten): no se apaga nada');
    igual(r.sinApagarPorque, 'nada', 'y dice por qué');
    // Con todo publicado, sí.
    r = await publicar(cat6, anot, { confirmaMuchos: true, apagar: ['rot_v'] });
    igual([r.errores, r.faltanArchivos, r.apagados, activo('rot_v'), r.avisos, r.sinApagarPorque], [[], [], [{ id: 'rot_v', nombre: '77' }], false, [], null], 'con todo lo de esta PC publicado, la publicación siguiente lo apaga');
    igual([falso.roturas, falso.tablas.modelos_rotulos.size], [[], 6], 'sin roturas; las 6 filas siguen en la tabla');
    ok(!falso.registro.some((x) => x.op === 'desconocido' || x.op === 'tabla-borrar'), 'no se pidió nada raro ni se borró ninguna fila');
  }

  // ================================================================ M
  console.log('\nM) PUNTO 2c: pedidos de rótulos SIN ARMAR que usan un modelo');
  {
    const { falso, cfg } = await mundo('m7');
    const pedido = (id, modelo, extra = {}) => ({ id, numero_presupuesto: 1000 + id, nombre: `Cliente ${id}`, modelo_id: modelo, procesado_printlayout: false, ...extra });
    falso.ponerFila('pedido_rotulo', pedido(1, 'rot_a'));
    falso.ponerFila('pedido_rotulo', pedido(2, 'rot_b'));
    falso.ponerFila('pedido_rotulo', pedido(3, 'rot_a', { procesado_printlayout: true })); // ya armado
    falso.ponerFila('pedido_rotulo', pedido(4, 'rot_a', { numero_presupuesto: null, nombre: '  Ana \n María ' })); // sin pagar todavía
    falso.ponerFila('pedido_rotulo', pedido(5, 'rot_c'));
    falso.limpiarRegistro();
    const p = await pw.pedidosSinArmar({ supabase, cfg, ids: ['rot_a', 'rot_c', 'rot_nadie'] });
    igual(p, [
      { id: 1, modeloId: 'rot_a', etiqueta: 'PR-1001', nombre: 'Cliente 1' },
      { id: 4, modeloId: 'rot_a', etiqueta: 'sin número todavía', nombre: 'Ana María' },
      { id: 5, modeloId: 'rot_c', etiqueta: 'PR-1005', nombre: 'Cliente 5' },
    ], 'trae los pedidos sin armar de esos modelos (no los ya armados ni los de otros modelos)');
    ok(falso.registro.length > 0 && falso.registro.every((x) => x.op === 'leer' && x.tabla === 'pedido_rotulo'), 'solo lee la tabla de pedidos');
    falso.limpiarRegistro();
    igual([await pw.pedidosSinArmar({ supabase, cfg, ids: [] }), falso.registro.length], [[], 0], 'sin modelos que mirar no pregunta nada');
    falso.fallar({ metodo: 'GET', ruta: /\/rest\/v1\/pedido_rotulo$/ });
    let tiro = null;
    try { await pw.pedidosSinArmar({ supabase, cfg, ids: ['rot_a'] }); } catch (e) { tiro = e; }
    ok(!!tiro, 'si la web no contesta tira error (la pantalla dice que no se pudo comprobar y pide confirmar)');
    // Más de 1.000 pedidos sin armar: los mira todos.
    for (let i = 10; i < 1110; i++) falso.ponerFila('pedido_rotulo', pedido(i, i === 999 ? 'rot_q' : 'rot_b'));
    igual((await pw.pedidosSinArmar({ supabase, cfg, ids: ['rot_q'] })).map((x) => x.id), [999], 'PUNTO 1d: con más de 1.000 pedidos sin armar encuentra el que está más allá del 1.000');
    ok(!falso.registro.some((x) => x.op === 'desconocido'), 'no se pidió nada que el Supabase de mentira no conozca');
  }

  // ================================================================ N
  console.log('\nN) PUNTO 1a / 1b: la dirección se entiende por su forma; si no se entiende, no se borra');
  {
    const { falso, cfg, url, anot, publicar } = await mundo('m8');
    const BM = 'rotulos-modelos';
    const cat8 = armarCatalogo('cat8');
    await publicar(cat8);
    // N1: las filas tienen el dominio escrito de OTRA forma que la configuración de esta PC.
    const otroDominio = 'https://Proyecto-De-Prueba.Supabase.CO';
    for (const f of falso.tablas.modelos_rotulos.values()) for (const s of Object.values(f.sizes)) s.arte_url = s.arte_url.replace(url, otroDominio);
    for (const f of falso.tablas.tipografias_rotulos.values()) f.archivo_url = f.archivo_url.replace(url, otroDominio);
    // Un modelo que esta PC no tiene (apagado), con su archivo al día y la dirección con ese otro dominio.
    falso.ponerArchivo(BM, 'rot_q/grande-0123456789ab.png', arte('rot_q'), 'image/png', UN_ANIO);
    falso.ponerFila('modelos_rotulos', { id: 'rot_q', numero: '7', nombre: '7', activo: false, orden: 9, sizes: { grande: { arte_url: `${otroDominio}/storage/v1/object/public/${BM}/rot_q/grande-0123456789ab.png`, textBox: null, cutMm: null } } });
    ok(urlsDeLasTablas(falso).length === 8 && urlsDeLasTablas(falso).every((u) => u.startsWith(otroDominio)), 'punto de partida: las 8 direcciones de las tablas con un dominio distinto al de la configuración');
    // Lo peor que pudo dejar anotado una versión que comparaba el dominio: TODO "sin nombrar" hace dos días.
    const marcarTodo = async (bucket, niveles) => {
      const reg = {};
      for (const a of (await supabase.listarBucket(cfg, bucket, { niveles })).archivos) reg[a.ruta] = { desde: 1, visto: falso.estado.ahora - 48 * HORA, sello: a.sello };
      anot.guardar(cfg, bucket, reg);
      return Object.keys(reg).length;
    };
    igual([await marcarTodo(BM, 1), await marcarTodo('rotulos-fuentes', 0)], [6, 2], 'y los 8 archivos en uso anotados como "sin nombrar" hace dos días');
    falso.limpiarRegistro();
    r = await publicar(cat8);
    igual([r.archivosSubidos, r.archivosSinCambios, subidas(falso).length, r.errores], [0, 8, 0, []], 'PUNTO 1a: el mismo archivo con el dominio escrito distinto NO se vuelve a subir');
    igual([r.archivosBorrados, borrados(falso), r.archivosEnEspera, r.avisos], [0, [], 0, []], 'PUNTO 1a: y no se borra NINGUNO: están en uso aunque la dirección tenga otro dominio');
    igual([falso.archivosDe(BM).length, falso.archivosDe('rotulos-fuentes').length, falso.roturas], [6, 2, []], 'los 8 siguen arriba; sin roturas');
    ok(falso.tablas.modelos_rotulos.get('rot_q').sizes.grande.arte_url.startsWith(otroDominio), 'la fila que esta PC no tiene quedó con su dirección como estaba (otro dominio) y su archivo en uso');
    igual([esperando(anot, cfg, BM), esperando(anot, cfg, 'rotulos-fuentes')], [[], []], 'y dejan de figurar como "sin nombrar"');
    // La configuración de esta PC escrita distinto (mayúsculas): mismo registro, nada que subir ni borrar.
    const cfgMayus = { ...cfg, supabaseUrl: url.replace('http://', 'HTTP://') };
    igual([pw.claveProyecto(cfgMayus) === pw.claveProyecto(cfg), anot.leer(cfgMayus, BM)], [true, anot.leer(cfg, BM)], 'PUNTO 1a: el registro de esta PC es el mismo aunque la configuración tenga la dirección escrita distinto');
    falso.limpiarRegistro();
    r = await pw.publicarRotulos({ supabase, cfg: cfgMayus, store: cat8.store, anotador: anot });
    igual([r.errores, r.archivosSubidos, r.archivosBorrados, borrados(falso), falso.roturas], [[], 0, 0, [], []], 'PUNTO 1a: publicar con la configuración escrita distinto: no sube ni borra nada');

    // N2: PUNTO 1b — una dirección de la tabla que no se entiende: esa publicación no borra nada y lo dice.
    fs.writeFileSync(cat8.archivo('models', 'rot_a', 'chico.png'), arte('rot_a chico v2'));
    fs.writeFileSync(cat8.archivo('fonts', 'font_x.ttf'), arte('fuente font_x v2'));
    r = await publicar(cat8);
    igual(r.archivosEnEspera, 2, 'cambian un arte y una tipografía: los 2 de antes quedan esperando');
    falso.avanzar(25 * HORA);
    falso.ponerFila('tipografias_rotulos', { id: 'font_r', familia: 'Rara', ext: 'ttf', activo: false, orden: 9, archivo_url: `${url}/storage/v1/object/public/rotulos-fuentes/%E0%A4%A.ttf` });
    falso.limpiarRegistro();
    r = await publicar(cat8);
    igual([r.archivosBorrados, r.archivosEnEspera, borrados(falso), r.errores, r.fuentesErrores, r.publicados], [0, 2, [], [], [], 2], 'PUNTO 1b: con una dirección que no se entiende (en una tipografía), no se borra nada en NINGUNO de los dos buckets; se publica igual');
    ok(r.avisos.length === 1 && /no se entiende/.test(r.avisos[0]) && /la tipografía «Rara»/.test(r.avisos[0]), `PUNTO 1b: y lo dice una vez, con el nombre de la fila: "${r.avisos[0]}"`);
    falso.tablas.tipografias_rotulos.delete('font_r');
    for (const sizes of ['esto no es una lista de tamaños', ['a'], { grande: 'ni esto' }, { grande: { arte_url: 123 } }, { grande: { arte_url: `${url}/storage/v1/object/public/${BM}/rot_r/../rot_a/x.png` } }, { grande: { arte_url: `${url}/storage/v1/object/list/${BM}` } }]) {
      falso.ponerFila('modelos_rotulos', { id: 'rot_r', numero: '8', nombre: 'Raro', activo: false, orden: 9, sizes });
      falso.limpiarRegistro();
      const antes = falso.roturas.length;
      r = await publicar(cat8);
      falso.roturas.length = antes; // (la fila rara del test "nombra" algo que no existe: no es una rotura de la publicación)
      ok(r.archivosBorrados === 0 && borrados(falso).length === 0 && r.errores.length === 0 && r.avisos.length === 1 && /no se entiende/.test(r.avisos[0]) && /el modelo «8 Raro»/.test(r.avisos[0]), `PUNTO 1b: fila de modelo con sizes = ${JSON.stringify(sizes).slice(0, 60)}: no borra y avisa`);
    }
    falso.tablas.modelos_rotulos.delete('rot_r');
    falso.limpiarRegistro();
    r = await publicar(cat8);
    igual([r.archivosBorrados, r.archivosEnEspera, r.avisos, borrados(falso).length], [2, 0, [], 2], 'corregida la fila, la publicación siguiente borra los 2 que esperaban');
    falso.ponerFila('modelos_rotulos', { id: 'rot_r', numero: '8', nombre: 'Raro', activo: false, orden: 9, sizes: { grande: { arte_url: 123 } } });
    r = await publicar(cat8);
    ok(r.archivosEnEspera === 0 && r.archivosBorrados === 0 && r.avisos.length === 1 && /no se entiende/.test(r.avisos[0]), 'PUNTO 1b: lo dice aunque ese día no hubiera nada para borrar');
    falso.tablas.modelos_rotulos.delete('rot_r');

    // N3: OTRA tabla de la web (las letras de fotos) que nombra un archivo de estos buckets.
    const fyVieja = falso.tablas.tipografias_rotulos.get('font_y').archivo_url;
    const rutaFyVieja = rutaDe(falso, 'rotulos-fuentes', fyVieja);
    fs.writeFileSync(cat8.archivo('fonts', 'font_y.otf'), arte('fuente font_y v2'));
    r = await publicar(cat8);
    igual(r.archivosEnEspera, 1, 'cambia una tipografía: la de antes queda esperando');
    falso.avanzar(25 * HORA);
    falso.limpiarRegistro();
    falso.fallar({ metodo: 'GET', ruta: /\/rest\/v1\/fuentes_fotos$/, veces: 99 });
    r = await publicar(cat8);
    ok(r.archivosBorrados === 0 && borrados(falso).length === 0 && r.avisos.length === 2 && r.avisos.every((a) => /No se pudieron revisar/.test(a)), 'no se puede leer la tabla de letras de fotos: no se borra nada (y se avisa)');
    falso.sinFallas();
    falso.ponerFila('fuentes_fotos', { id: 'ff1', familia: 'Lobster', ext: 'otf', archivo_url: fyVieja.replace(url, otroDominio) });
    falso.limpiarRegistro();
    r = await publicar(cat8);
    igual([r.archivosBorrados, r.archivosEnEspera, r.avisos, falso.objetos.has(`rotulos-fuentes/${rutaFyVieja}`)], [0, 0, [], true], 'la tabla de letras de fotos nombra ese archivo: está en uso, no se borra');
    falso.tablas.fuentes_fotos.delete('ff1');
    falso.estado.sinTabla = ['fuentes_fotos']; // una web que todavía no tiene esa tabla
    falso.limpiarRegistro();
    r = await publicar(cat8);
    igual([r.archivosBorrados, r.archivosEnEspera, r.avisos, r.errores, falso.registro.some((x) => x.op === 'sin-tabla')], [0, 1, [], [], true], 'si esa tabla no existe en la web, la limpieza sigue igual (sin aviso): el archivo vuelve a esperar');
    falso.avanzar(25 * HORA);
    r = await publicar(cat8);
    igual([r.archivosBorrados, r.archivosEnEspera, r.avisos, falso.objetos.has(`rotulos-fuentes/${rutaFyVieja}`)], [1, 0, [], false], 'y pasado su día se borra');
    falso.estado.sinTabla = [];
    igual([falso.roturas, sueltos(falso, BM), sueltos(falso, 'rotulos-fuentes')], [[], [], []], 'sin roturas; nada suelto');
    ok(!falso.registro.some((x) => x.op === 'desconocido'), 'no se pidió nada que el Supabase de mentira no conozca');
  }

  // ================================================================ O
  console.log('\nO) PUNTO 1d: la tabla se lee ENTERA aunque pase de 1.000 filas');
  {
    const { falso, cfg, anot, publicar } = await mundo('m9');
    const BM = 'rotulos-modelos';
    const cat9 = armarCatalogo('cat9');
    await publicar(cat9);
    // 1.200 filas de modelos viejos (apagados) que quedan ANTES que las de esta PC en la lista.
    for (let i = 0; i < 1200; i++) falso.ponerFila('modelos_rotulos', { id: `m${String(i).padStart(4, '0')}`, numero: String(i), nombre: `viejo ${i}`, activo: false, orden: i, sizes: {} });
    const paginas = () => falso.registro.filter((x) => x.op === 'leer' && x.tabla === 'modelos_rotulos' && x.id === null).map((x) => [x.desde, x.filas]);
    falso.limpiarRegistro();
    let filas = await supabase.listModelosRotulos(cfg);
    igual([filas.length, filas[0].id, filas[1201].id, new Set(filas.map((f) => f.id)).size], [1202, 'm0000', 'rot_b', 1202], 'trae las 1.202 filas, sin repetir');
    igual(paginas(), [[0, 1000], [1000, 202]], 'de a páginas de 1.000');
    falso.estado.maxFilas = 500; // el servidor entrega menos de lo pedido
    falso.limpiarRegistro();
    filas = await supabase.listModelosRotulos(cfg);
    igual([filas.length, paginas()], [1202, [[0, 500], [500, 500], [1000, 202]]], 'si el servidor corta en 500, sigue pidiendo hasta tenerlas todas');
    falso.estado.maxFilas = 1000;
    falso.estado.sinTotal = true; // el servidor no dice cuántas hay
    falso.limpiarRegistro();
    filas = await supabase.listModelosRotulos(cfg);
    igual([filas.length, paginas()], [1202, [[0, 1000], [1000, 202], [1202, 0]]], 'si no dice el total, pide hasta que una página viene vacía');
    falso.estado.sinTotal = false;
    falso.fallar({ metodo: 'GET', ruta: /\/rest\/v1\/modelos_rotulos$/, si: (u) => u.searchParams.get('offset') === '1000' });
    let tiro = null;
    try { await supabase.listModelosRotulos(cfg); } catch (e) { tiro = e; }
    ok(!!tiro, 'si falla una página no devuelve la lista a medias: tira error');
    // Las filas de esta PC quedaron después de la 1.000. Con los archivos en uso anotados
    // como "sin nombrar" hace dos días, la limpieza tiene que verlas igual.
    const reg = {};
    for (const a of (await supabase.listarBucket(cfg, BM, { niveles: 1 })).archivos) reg[a.ruta] = { desde: 1, visto: falso.estado.ahora - 48 * HORA, sello: a.sello };
    anot.guardar(cfg, BM, reg);
    falso.limpiarRegistro();
    const res = await pw.limpiarBucket({ supabase, cfg, anotador: anot, bucket: BM, recien: new Set(), nombradas: () => pw.usoDeRotulos(supabase, cfg, BM) });
    igual([res, falso.archivosDe(BM).length, borrados(falso)], [{ borrados: 0, enEspera: 0, aviso: '' }, 5, []], 'PUNTO 1d: los archivos que nombran las filas de después de la 1.000 están en uso: no se borra ninguno');
    igual((await pw.compararConLaWeb({ supabase, cfg, store: cat9.store })).activosEnLaWeb, 2, 'y la comparación ve los 2 activos, que están después de la fila 1.000');
    // Lo mismo, con una fila ACTIVA que esta PC no tiene más allá de la 1.000.
    falso.ponerFila('modelos_rotulos', { id: 'rot_zz', numero: '99', nombre: '99', activo: true, orden: 5, sizes: {} });
    igual((await pw.compararConLaWeb({ supabase, cfg, store: cat9.store })).seApagan, [{ id: 'rot_zz', nombre: '99' }], 'PUNTO 2b: un modelo activo más allá de la fila 1.000 también se ve');
    igual([falso.roturas, falso.registro.some((x) => x.op === 'desconocido')], [[], false], 'sin roturas ni pedidos desconocidos');
  }

  // ================================================================ P
  console.log('\nP) ORDEN 29/12 PUNTO 4: la marca "el arte ya trae el recuadro" se publica POR TAMAÑO (contrato §16.1)');
  {
    const { falso, publicar } = await mundo('m10');
    const cat = armarCatalogo('cat10');
    // rot_a: el modelo dice "sí"; el mediano dice "no" (en ese tamaño no se encontró placa)
    // y el chico no tiene marca propia (modelo guardado antes de esta versión).
    cat.modelos[0].sizes.grande.arteIncluyeRecuadro = true;
    cat.modelos[0].sizes.intermedio.arteIncluyeRecuadro = false;
    // rot_b: el modelo dice "no"; el chico dice "sí".
    cat.modelos[1].sizes.chico.arteIncluyeRecuadro = true;
    r = await publicar(cat);
    igual([r.publicados, r.errores], [2, []], 'se publican los 2 modelos');
    const a = falso.tablas.modelos_rotulos.get('rot_a');
    const b = falso.tablas.modelos_rotulos.get('rot_b');
    igual([a.sizes.grande.arte_incluye_recuadro, a.sizes.intermedio.arte_incluye_recuadro, a.sizes.chico.arte_incluye_recuadro], [true, false, true], 'cada tamaño lleva su marca en sizes[k].arte_incluye_recuadro: el mediano "no" aunque el modelo diga "sí"; el que no tiene la suya, la del modelo');
    igual([b.sizes.grande.arte_incluye_recuadro, b.sizes.chico.arte_incluye_recuadro], [false, true], 'y al revés: un tamaño "sí" en un modelo que dice "no"');
    igual([a.arte_incluye_recuadro, b.arte_incluye_recuadro], [true, false], 'la columna del modelo se sigue publicando igual, para la web vieja');
    igual([Object.keys(a.sizes.intermedio).sort(), a.sizes.intermedio.textBox, a.sizes.intermedio.cutMm], [['arte_incluye_recuadro', 'arte_url', 'cutMm', 'demasia_mm', 'textBox'], { x: 5, y: 6, w: 7, h: 8 }, { w: 40, h: 20 }], 'y lo demás del tamaño no cambia');
    // El tamaño cuyo archivo falta en esta PC queda como está publicado (no se le inventa una marca).
    const publicadoAntes = copia(a.sizes.chico);
    fs.rmSync(cat.archivo('models', 'rot_a', 'chico.png'));
    cat.modelos[0].sizes.chico.arteIncluyeRecuadro = false;
    r = await publicar(cat);
    igual(falso.tablas.modelos_rotulos.get('rot_a').sizes.chico, publicadoAntes, 'el tamaño cuyo archivo falta en esta PC queda tal cual estaba publicado');
    igual(falso.roturas, [], 'sin roturas');
  }

  // ================================================================ S
  console.log('\nS) ENTREGA 3, punto 8: la demasía de cada arte (sizes[k].demasia_mm, contrato §16.1)');
  {
    const { falso, publicar } = await mundo('m13');
    const cat = armarCatalogo('cat13');
    let r = await publicar(cat);
    igual([r.publicados, r.errores], [2, []], 'se publican los 2 modelos');
    const filas = [...falso.tablas.modelos_rotulos.values()];
    const tamanos = filas.flatMap((f) => Object.values(f.sizes));
    ok(tamanos.length === 5 && tamanos.every((s) => s.demasia_mm === 1), `cada tamaño publicado lleva demasia_mm = 1 (${tamanos.length} tamaños)`);
    ok(tamanos.every((s) => typeof s.demasia_mm === 'number' && s.arte_url && 'textBox' in s && s.cutMm && typeof s.arte_incluye_recuadro === 'boolean'), 'es un número, y va junto a lo de siempre');
    ok(filas.every((f) => !('demasia_mm' in f)), 'va por tamaño, no en la fila del modelo');
    igual(pw.DEMASIA_MM, 1, 'el dato sale de una sola constante');
    // Es la misma demasía con la que PrintLayout imprime: si un día cambia allá, tiene que cambiar acá.
    const fuenteDe = (rel) => fs.readFileSync(path.join(__dirname, '..', '..', '..', rel), 'utf8');
    const numero = (rel, re) => Number((re.exec(fuenteDe(rel)) || [])[1]);
    igual([numero('src/rotulos/arteEnElCorte.js', /^export const BLEED_MM = ([\d.]+);/m), numero('src/rotulos/medidasRotulo.js', /^export const SANGRADO_MM = ([\d.]+);/m)], [pw.DEMASIA_MM, pw.DEMASIA_MM], 'y es la demasía con la que se imprime el arte (exportRotulos) y con la que se guarda (medidasRotulo)');
    ok(/centerCoverRect\(s\.wPx, s\.hPx, cutW \+ 2 \* BLEED_MM, cutH \+ 2 \* BLEED_MM\)/.test(fuenteDe('src/rotulos/exportRotulos.js')), 'el PDF pone TODO arte cubriendo el corte + esa demasía por lado (por eso vale para todos)');
    // Volver a publicar sin cambios no reescribe las filas.
    falso.limpiarRegistro();
    r = await publicar(cat);
    igual(falso.tablas.modelos_rotulos.get('rot_a').sizes.grande.demasia_mm, 1, 'al publicar de nuevo sigue ahí');
    // Un tamaño cuyo archivo falta en esta PC queda como estaba publicado, sin inventarle el dato.
    const viejo = falso.tablas.modelos_rotulos.get('rot_a');
    const sinDato = { ...viejo.sizes.chico }; delete sinDato.demasia_mm;
    falso.ponerFila('modelos_rotulos', { ...viejo, sizes: { ...viejo.sizes, chico: sinDato } });
    fs.rmSync(cat.archivo('models', 'rot_a', 'chico.png'));
    r = await publicar(cat);
    const despues = falso.tablas.modelos_rotulos.get('rot_a');
    ok(!('demasia_mm' in despues.sizes.chico) && despues.sizes.grande.demasia_mm === 1, 'el tamaño cuyo archivo falta en esta PC queda tal cual estaba publicado (la web toma 0 si falta, como dice el contrato)');
    igual(falso.roturas, [], 'sin roturas');
  }

  // ================================================================ Q
  console.log('\nQ) AGREGADO A: una tabla que llega VACÍA no habilita a borrar');
  {
    // Q1: quién avisa que su tabla llegó sin filas.
    const { falso, cfg, anot, publicar } = await mundo('m11');
    igual([(await pw.usoDeRotulos(supabase, cfg, 'rotulos-modelos')).vacias, (await pw.usoDeMazos(supabase, cfg)).vacias], [['modelos de rótulos', 'tipografías de rótulos'], ['mazos']], 'con las tablas sin filas: las tres quedan anotadas como vacías');
    igual(pw.usoDe('rotulos-modelos', []).vacias, [], 'usoDe solo arma la forma: las vacías las anotan los que leen las tablas');
    const cat = armarCatalogo('cat11');
    cat.modelos.push({ id: 'rot_z', nombre: '86', sizes: { grande: { arteFile: 'grande.png', ext: 'png', textBox: { x: 1, y: 1, w: 1, h: 1 }, cutMm: { w: 60, h: 40 } } } });
    fs.mkdirSync(cat.archivo('models', 'rot_z'), { recursive: true });
    fs.writeFileSync(cat.archivo('models', 'rot_z', 'grande.png'), arte('rot_z grande'));
    r = await publicar(cat);
    igual([r.publicados, r.errores, (await pw.usoDeRotulos(supabase, cfg, 'rotulos-modelos')).vacias], [3, [], []], 'con todo publicado ninguna está vacía');

    // Q2: rótulos, de punta a punta. El «86» deja de estar en esta PC y se apaga: su fila
    // sigue nombrando su arte (que subió esta app). Después la tabla de modelos empieza a
    // llegar vacía —contesta bien, sin filas— en DOS publicaciones separadas por más de un día.
    cat.modelos.pop();
    r = await publicar(cat, anot, { apagar: ['rot_z'], confirmaMuchos: true });
    igual(r.apagados.map((x) => x.nombre), ['86'], 'el «86» queda apagado (su fila sigue nombrando su arte)');
    const arteDelApagado = falso.tablas.modelos_rotulos.get('rot_z').sizes.grande.arte_url;
    const enUsoAntes = urlsDeLasTablas(falso);
    const registroAntes = fs.readFileSync(m11Archivo(), 'utf8');
    function m11Archivo() { return path.join(TMP, 'm11', 'pc-a-web-archivos-viejos.json'); }
    falso.estado.vacia = ['modelos_rotulos'];
    const avisos = [];
    for (let i = 0; i < 2; i++) { falso.avanzar(25 * HORA); falso.limpiarRegistro(); r = await publicar(cat); avisos.push(r.avisos.filter((x) => /vacía/.test(x))); }
    igual([borrados(falso), r.archivosBorrados, await estados(enUsoAntes)], [[], 0, Array(enUsoAntes.length).fill(200)], 'dos publicaciones con la tabla de modelos vacía, separadas por más de un día: no se borra NADA (ni el arte del modelo apagado)');
    igual((await cacheDe(arteDelApagado)).status, 200, 'el arte del modelo apagado sigue en la web');
    ok(avisos.every((a) => a.length === 1 && /la web devolvió vacía la lista de modelos de rótulos/.test(a[0]) && /no se borra nada/.test(a[0])), `y lo avisa, una sola vez por publicación: "${avisos[0][0]}"`);
    falso.estado.vacia = ['tipografias_rotulos'];
    falso.avanzar(25 * HORA); falso.limpiarRegistro();
    r = await publicar(cat);
    igual([borrados(falso), r.avisos.filter((x) => /vacía/.test(x)).map((x) => /tipografías de rótulos/.test(x))], [[], [true]], 'lo mismo si la que llega vacía es la de tipografías: no se borra nada en ninguno de los dos depósitos');
    falso.estado.vacia = ['modelos_rotulos', 'tipografias_rotulos'];
    falso.avanzar(25 * HORA); falso.limpiarRegistro();
    r = await publicar(cat);
    ok(borrados(falso).length === 0 && r.avisos.filter((x) => /vacía/.test(x)).length === 1 && /modelos de rótulos y la de tipografías de rótulos/.test(r.avisos.find((x) => /vacía/.test(x))), 'las dos vacías: nombra las dos, en un solo aviso');
    // Cuando la tabla vuelve a llegar bien, todo sigue en uso: no hay nada para borrar y no hay aviso.
    falso.estado.vacia = [];
    for (let i = 0; i < 2; i++) { falso.avanzar(25 * HORA); falso.limpiarRegistro(); r = await publicar(cat); }
    igual([borrados(falso), r.avisos.filter((x) => /vacía/.test(x)), (await cacheDe(arteDelApagado)).status, falso.roturas], [[], [], 200, []], 'la tabla vuelve a llegar bien: sin aviso, nada borrado, sin roturas');
    ok(typeof registroAntes === 'string' && registroAntes.length > 2, '(el registro de esta PC tenía anotado lo que subió)');

    // Q3: la limpieza sola, con el registro a la vista: una pasada con una tabla vacía no borra
    // NI ANOTA (la cuenta del día no puede empezar por una lectura que no trajo filas).
    const BM = 'rotulos-modelos';
    const Z = 'rot_q/grande-0000000000aa.png';
    falso.ponerArchivo(BM, Z, arte('suelto de esta app'), 'image/png');
    const enUso = () => pw.usoDeRotulos(supabase, cfg, BM); // lo que nombran las tablas de verdad
    const limpiar = (extra) => pw.limpiarBucket({ supabase, cfg, anotador: anot, bucket: BM, recien: new Set(), nombradas: enUso, ...extra });
    await limpiar({ subidos: [Z] }); // entra al registro y empieza a esperar
    const esperandoAntes = esperando(anot, cfg, BM);
    ok(esperandoAntes.includes(Z), 'un archivo que subió esta app y nadie nombra: empieza a esperar su día');
    falso.avanzar(25 * HORA);
    const antesDeLaVacia = JSON.stringify(anot.leer(cfg, BM));
    falso.limpiarRegistro();
    let res = await limpiar({ nombradas: async () => ({ ...(await enUso()), vacias: ['modelos de rótulos'] }) });
    igual([res.borrados, borrados(falso), falso.objetos.has(`${BM}/${Z}`), JSON.stringify(anot.leer(cfg, BM)) === antesDeLaVacia], [0, [], true, true], 'pasado el día, con una tabla vacía: no borra y el registro queda exactamente como estaba');
    ok(/vacía la lista de modelos de rótulos/.test(res.aviso), `y devuelve el aviso: "${res.aviso}"`);
    // … y si la tabla llega vacía justo antes de borrar (la segunda lectura), tampoco.
    let llamadas = 0;
    res = await limpiar({ nombradas: async () => { llamadas += 1; const u = await enUso(); return llamadas >= 2 ? { ...u, vacias: ['modelos de rótulos'] } : u; } });
    ok(res.borrados === 0 && /vacía/.test(res.aviso) && falso.objetos.has(`${BM}/${Z}`) && llamadas === 2, 'la tabla llega vacía justo antes de borrar: no borra');
    res = await limpiar({});
    igual([res.borrados, res.aviso, falso.objetos.has(`${BM}/${Z}`), falso.roturas], [1, '', false, []], 'con las tablas llegando bien (y el archivo de verdad sin uso), se borra como siempre: ese y solo ese');

    // Q4: mazos. Tres mazos publicados; después la tabla de mazos llega vacía en dos
    // publicaciones separadas por más de un día (lo que hizo perder 2 de 3 imágenes).
    const con = (extra) => ({ supabase, cfg, anotador: anot, ...extra });
    const fila = (id, extra = {}) => ({ id, nombre: `Mazo ${id}`, descripcion: '', precio_id: null, activo: true, orden: 0, ...extra });
    const imagenes = [];
    for (const id of ['uno', 'dos', 'tres']) imagenes.push((await pw.publicarMazo(con({ fila: fila(id), buf: arte(`mazo ${id}`) }))).previewUrl);
    igual(await estados(imagenes), [200, 200, 200], 'tres mazos publicados, con su imagen');
    falso.estado.vacia = ['mazos_busca2'];
    const limpiezas = [];
    for (let i = 0; i < 2; i++) {
      falso.avanzar(25 * HORA); falso.limpiarRegistro();
      limpiezas.push((await pw.publicarMazo(con({ fila: fila('uno'), buf: arte('mazo uno') }))).limpieza);
    }
    igual([await estados(imagenes), borrados(falso), limpiezas.map((l) => l.borrados)], [[200, 200, 200], [], [0, 0]], 'dos publicaciones con la tabla de mazos vacía, separadas por más de un día: las tres imágenes siguen');
    ok(limpiezas.every((l) => /la web devolvió vacía la lista de mazos/.test(l.aviso)), `y lo avisa: "${limpiezas[0].aviso}"`);
    falso.estado.vacia = [];
    falso.avanzar(25 * HORA);
    const despues = (await pw.publicarMazo(con({ fila: fila('uno'), buf: arte('mazo uno') }))).limpieza;
    igual([despues.borrados, despues.aviso, await estados(imagenes)], [0, '', [200, 200, 200]], 'la tabla vuelve a llegar bien: sin aviso y nada borrado');
  }

  // ================================================================ R
  console.log('\nR) AGREGADO B: apagar MUCHOS modelos de una no puede ser un clic');
  {
    igual([
      pw.sonMuchos(0, 10), pw.sonMuchos(5, 100), pw.sonMuchos(6, 100), pw.sonMuchos(91, 91),
      pw.sonMuchos(1, 4), pw.sonMuchos(2, 8), pw.sonMuchos(3, 8), pw.sonMuchos(1, 3), pw.sonMuchos(5, 20), pw.sonMuchos(5, 19), pw.sonMuchos(1, 0),
    ], [false, false, true, true, false, false, true, true, false, true, true], 'muchos = más de 5, o más de la cuarta parte de los activos (justo la cuarta parte, o 5, todavía no)');

    const { falso, cfg, anot, publicar } = await mundo('m12');
    const cat = armarCatalogo('cat12'); // esta PC: «50» y «51»
    await publicar(cat);
    const filaWeb = (id, nombre) => ({
      id, numero: nombre, nombre, activo: true, orden: 9, arte_incluye_recuadro: false,
      sizes: { grande: { arte_url: falso.ponerArchivo('rotulos-modelos', `${id}/grande.png`, arte(`${id} grande`), 'image/png'), textBox: { x: 1, y: 1, w: 1, h: 1 }, cutMm: { w: 60, h: 40 } } },
    });
    // La web tiene además 18 modelos de OTRA PC (un catálogo distinto, no vacío).
    const otros = Array.from({ length: 18 }, (_, i) => `rot_o${String(i + 1).padStart(2, '0')}`);
    otros.forEach((id, i) => falso.ponerFila('modelos_rotulos', filaWeb(id, String(100 + i))));
    const activos = () => [...falso.tablas.modelos_rotulos.values()].filter((f) => f.activo !== false).length;
    const comparar = () => pw.compararConLaWeb({ supabase, cfg, store: cat.store });

    // R1: la comparación dice que son muchos.
    let c = await comparar();
    igual([c.seApagan.length, c.activosEnLaWeb, c.muchos], [18, 20, true], 'comparar: se apagarían 18 de 20 → son muchos');

    // R2: publicar con la lista entera pero SIN la confirmación aparte no apaga ninguno.
    falso.limpiarRegistro();
    r = await publicar(cat, anot, { apagar: otros });
    igual([r.apagados, r.activosSinApagar.length, r.sinApagarPorque, activos(), r.errores], [[], 18, 'muchos', 20, []], 'sin la confirmación aparte: no se apaga NINGUNO y dice por qué');
    ok(!falso.registro.some((x) => x.op === 'tabla' && x.fila && x.fila.activo === false), 'a la web no se le mandó ningún "apagar"');
    r = await publicar(cat, anot, { apagar: otros, confirmaMuchos: 'sí' });
    igual([r.apagados.length, r.sinApagarPorque, activos()], [0, 'muchos', 20], 'la confirmación tiene que ser un sí de verdad (true), no cualquier valor');

    // R3: "Publicar sin apagar" (la lista vacía) siempre se puede: publica lo de esta PC y deja los demás.
    r = await publicar(cat, anot, { apagar: [] });
    igual([r.publicados, r.apagados, r.activosSinApagar.length, r.sinApagarPorque, activos(), r.errores], [2, [], 18, null, 20, []], '"Publicar sin apagar": publica lo de esta PC, no apaga nada y no es un freno (sinApagarPorque vacío)');

    // R4: pocos (5 de 20: ni más de 5, ni más de la cuarta parte) no piden la confirmación aparte.
    r = await publicar(cat, anot, { apagar: otros.slice(0, 5) });
    igual([r.apagados.length, r.sinApagarPorque, activos()], [5, null, 15], '5 de 20 activos: se apagan con la confirmación común');
    // … pero 4 de los 15 que quedan ya son más de la cuarta parte.
    r = await publicar(cat, anot, { apagar: otros.slice(5, 9) });
    igual([r.apagados.length, r.sinApagarPorque, activos(), (await comparar()).muchos], [0, 'muchos', 15, true], '4 de 15 activos: más de la cuarta parte → sin la confirmación aparte no se apagan');
    r = await publicar(cat, anot, { apagar: otros.slice(5, 8) });
    igual([r.apagados.length, r.sinApagarPorque, activos()], [3, null, 12], '3 de 15 (la quinta parte): se apagan');

    // R5: con la confirmación aparte, sí: todos los que quedan.
    c = await comparar();
    igual([c.seApagan.length, c.activosEnLaWeb, c.muchos], [10, 12, true], 'quedan 10 de 12: muchos');
    r = await publicar(cat, anot, { apagar: c.seApagan.map((x) => x.id), confirmaMuchos: true });
    igual([r.apagados.length, r.activosSinApagar, r.sinApagarPorque, activos(), r.errores], [10, [], null, 2, []], 'con la confirmación aparte se apagan los 10; quedan activos los 2 de esta PC');
    igual([falso.tablas.modelos_rotulos.size, falso.roturas, borrados(falso)], [20, [], []], 'no se borró ninguna fila ni ningún archivo; sin roturas');
    // Si lo de esta PC no queda publicado entero, manda ese motivo (no "muchos").
    for (const id of otros) falso.ponerFila('modelos_rotulos', { ...falso.tablas.modelos_rotulos.get(id), activo: true });
    falso.fallar({ metodo: 'POST', ruta: /\/rest\/v1\/modelos_rotulos$/, veces: 99 });
    r = await publicar(cat, anot, { apagar: otros });
    falso.sinFallas();
    igual([r.apagados, r.sinApagarPorque, activos()], [[], 'errores', 20], 'si además lo de esta PC no se publicó, el motivo que se dice es ese');
  }

  // ================================================================ S
  console.log('\nS) Tipografía borrada en esta PC y activa en la web');
  {
    const { falso, cfg, anot, publicar } = await mundo('m13');
    const cat = armarCatalogo('cat13'); // esta PC: font_x y font_y
    await publicar(cat);
    const T = falso.tablas.tipografias_rotulos;
    const poner = (id, familia, activo = true) => falso.ponerFila('tipografias_rotulos', { id, familia, ext: 'ttf', activo, orden: 5, archivo_url: falso.ponerArchivo('rotulos-fuentes', `${id}.ttf`, arte(id), 'font/ttf') });
    for (let i = 0; i < 6; i++) poner(`font_o${i}`, `Otra ${i}`);
    poner('font_z', 'Birds of Paradise');
    poner('font_apagada', 'Ya apagada', false);
    const activas = () => [...T.values()].filter((f) => f.activo !== false).map((f) => f.id);
    const comparar = () => pw.compararConLaWeb({ supabase, cfg, store: cat.store });

    falso.limpiarRegistro();
    let c = await comparar();
    igual([c.fuentesSeApagan.map((x) => x.nombre), c.fuentesActivas, c.fuentesMuchas], [['Birds of Paradise', ...[0, 1, 2, 3, 4, 5].map((i) => `Otra ${i}`)], 9, true], 'comparar: las activas que esta PC no tiene, con nombre (la ya apagada no figura)');
    ok(!falso.registro.some((x) => ['tabla', 'subir', 'borrar'].includes(x.op)), 'comparar solo lee');

    r = await publicar(cat);
    igual([r.fuentesApagadas, r.soloEnLaWeb.length, activas().length], [[], 7, 9], 'sin confirmar no se apaga ninguna y se informan las 7');

    // Falla algo de esta PC → no se apaga.
    falso.fallar({ metodo: 'POST', ruta: /\/rest\/v1\/tipografias_rotulos$/, veces: 99 });
    r = await publicar(cat, anot, { apagarFuentes: ['font_z'] });
    falso.sinFallas();
    igual([r.fuentesApagadas, r.fuentesSinApagarPorque, activas().length], [[], 'errores', 9], 'si las de esta PC no quedaron publicadas, no se apaga ninguna');

    const antes = { ...T.get('font_z') };
    falso.limpiarRegistro();
    r = await publicar(cat, anot, { apagarFuentes: ['font_z', 'font_x'] });
    igual([r.fuentesApagadas, r.fuentesSinApagarPorque, r.fuentesErrores], [[{ id: 'font_z', nombre: 'Birds of Paradise' }], null, []], 'confirmada: se apaga esa y sólo esa (una de esta PC nunca)');
    igual([T.get('font_z').activo, T.get('font_x').activo, T.get('font_z').familia, r.soloEnLaWeb.some((x) => x.id === 'font_z')], [false, true, antes.familia, false], 'queda con activo = false y la fila NO se borra');
    igual(falso.registro.filter((x) => x.op === 'tabla' && x.fila?.activo === false).map((x) => [x.tabla, x.id, Object.keys(x.fila)]), [['tipografias_rotulos', 'font_z', ['activo']]], 'a la web sólo se le mandó activo = false');
    igual([borrados(falso), falso.objetos.has('rotulos-fuentes/font_z.ttf')], [[], true], 'y no se borró ningún archivo');

    const otras = [0, 1, 2, 3, 4, 5].map((i) => `font_o${i}`);
    r = await publicar(cat, anot, { apagarFuentes: otras });
    igual([r.fuentesApagadas, r.fuentesSinApagarPorque, activas().length], [[], 'muchos', 8], 'muchas de una vez sin la confirmación aparte: ninguna');
    r = await publicar(cat, anot, { apagarFuentes: otras, confirmaMuchos: true });
    igual([r.fuentesApagadas.length, activas().sort(), r.soloEnLaWeb], [6, ['font_x', 'font_y'], []], 'con la confirmación aparte, las 6; quedan las de esta PC');

    // La lista de esta PC se leyó de la copia anterior (.bak): no se sabe qué falta de verdad.
    falso.ponerFila('tipografias_rotulos', { ...T.get('font_x'), id: 'font_nueva', familia: 'La última que cargué' });
    const deCopia = { ...cat, store: { ...cat.store, estadoFonts: () => 'bak', estadoModels: () => 'ok' } };
    c = await pw.compararConLaWeb({ supabase, cfg, store: deCopia.store });
    igual([c.fuentesSeApagan, c.listasDeCopia], [[], ['tipografías']], 'índice leído del .bak: no propone apagar ninguna y lo dice');
    falso.limpiarRegistro();
    let freno = ''; try { await publicar(deCopia, anot, { apagarFuentes: ['font_nueva'], confirmaMuchos: true }); } catch (e) { freno = e.message; }
    igual([/lista de tipografías está dañada.*no se publicó nada/.test(freno), falso.registro.length], [true, 0], 'y no se publica nada hasta que alguien la revise: a la web ni se le pregunta');
    freno = ''; try { await publicar({ ...cat, store: { ...cat.store, listas: () => ({ problemas: ['No se pudo leer la lista de modelos'] }) } }, anot); } catch (e) { freno = e.message; }
    igual([/No se pudo leer/.test(freno), falso.registro.length], [true, 0], 'con la carpeta sin responder, tampoco');
    c = await pw.compararConLaWeb({ supabase, cfg, store: { ...cat.store, listModels: () => cat.store.listModels().slice(1), estadoModels: () => 'bak' } });
    igual([c.seApagan, c.listasDeCopia], [[], ['modelos']], 'con la lista de modelos, lo mismo');
    c = await pw.compararConLaWeb({ supabase, cfg, store: { ...cat.store, estadoFonts: () => 'ok', estadoModels: () => 'ok' } });
    igual([c.fuentesSeApagan.map((x) => x.id), c.listasDeCopia], [['font_nueva'], []], 'con la lista sana sí la propone');
    T.delete('font_nueva');

    // Una PC sin ninguna tipografía no puede dejar la web sin letras.
    const vacio = { ...cat, store: { ...cat.store, listFonts: () => [] } };
    c = await pw.compararConLaWeb({ supabase, cfg, store: vacio.store });
    igual([c.fuentesSeApagan, c.fuentesActivas], [[], 2], 'PC sin tipografías: no propone apagar ninguna');
    r = await publicar(vacio, anot, { apagarFuentes: ['font_x', 'font_y'], confirmaMuchos: true });
    igual([r.fuentesApagadas, r.fuentesSinApagarPorque, activas().length], [[], 'nada', 2], 'y aunque se lo pidan, no la deja sin ninguna');

    // Al borrar UNA de esta PC.
    falso.ponerFila('pedido_rotulo', { id: 1, numero_presupuesto: 77, nombre: 'Ana', modelo_id: 'rot_a', tipografia_id: 'font_x', procesado_printlayout: false });
    falso.ponerFila('pedido_rotulo', { id: 2, numero_presupuesto: 78, nombre: 'Beto', modelo_id: 'rot_a', tipografia_id: 'font_y', procesado_printlayout: false });
    const w = await pw.fuenteEnLaWeb({ supabase, cfg, id: 'font_x' });
    igual([w.publicada, w.otras, w.pedidos.map((p) => p.etiqueta)], [true, 1, ['PR-77']], 'al borrarla: dice si está publicada, cuántas quedan y qué pedidos sin armar la usan');
    igual([(await pw.fuenteEnLaWeb({ supabase, cfg, id: 'font_z' })).publicada, await pw.apagarFuente({ supabase, cfg, id: 'font_z' })], [false, { apagada: false }], 'una apagada no cuenta como publicada');
    igual([await pw.apagarFuente({ supabase, cfg, id: 'font_x' }), activas()], [{ apagada: true }, ['font_y']], 'se puede apagar en el momento');
    let error = ''; try { await pw.apagarFuente({ supabase, cfg, id: 'font_y' }); } catch (e) { error = e.message; }
    ok(/única tipografía/.test(error) && activas().length === 1, 'la última activa no se puede apagar');
    igual(falso.roturas, [], 'sin roturas');
  }

  // ================================================================ T
  console.log('\nT) Fondo obligatorio (contrato §16.5)');
  {
    const { falso, publicar } = await mundo('m14');
    const cat = armarCatalogo('cat14');
    await publicar(cat);
    const antes = JSON.stringify([...falso.tablas.modelos_rotulos.values()]);
    ok(!/recuadro_obligatorio/.test(antes), 'sin marcar no se manda nada nuevo');
    const [a, b] = cat.modelos;
    a.sizes.grande.recuadroObligatorio = true; // el modelo dice "ya lo trae": no va
    b.sizes.chico.recuadroObligatorio = true;
    r = await publicar(cat);
    const fila = (id) => falso.tablas.modelos_rotulos.get(id).sizes;
    igual([fila('rot_a').grande.recuadro_obligatorio, fila('rot_b').grande.recuadro_obligatorio, fila('rot_b').chico.recuadro_obligatorio, r.archivosSubidos], [undefined, undefined, true, 0], 'va true sólo en el marcado, nunca junto con arte_incluye_recuadro, y no vuelve a subir archivos');
    delete b.sizes.chico.recuadroObligatorio; await publicar(cat);
    ok(JSON.stringify([...falso.tablas.modelos_rotulos.values()]) === antes, 'destildado: la fila queda como antes');

    // Fondo que tapa la franja pintada (§16.6): va con las dos marcas, traiga o no el recuadro.
    const c = { x: 4, y: 29, w: 50, h: 7, rotation: 0, r: 0.6 };
    a.sizes.grande.recuadroCubre = { ...c, sobra: 1 }; a.sizes.grande.recuadroObligatorio = true;
    b.sizes.chico.recuadroCubre = { x: 3, y: 1, w: 20, h: 4, rotation: 0 }; b.sizes.chico.recuadroObligatorio = true;
    b.sizes.grande.recuadroCubre = { x: 'roto' };
    r = await publicar(cat);
    const ve = (id, k) => { const s = fila(id)[k]; return [s.recuadro_cubre, s.recuadro_obligatorio]; };
    igual([ve('rot_a', 'grande'), ve('rot_b', 'chico'), ve('rot_b', 'grande'), r.archivosSubidos], [[c, true], [b.sizes.chico.recuadroCubre, true], [undefined, undefined], 0], 'recuadro_cubre va limpio y siempre con recuadro_obligatorio; uno roto no se manda; no vuelve a subir archivos');
    for (const s of [a.sizes.grande, b.sizes.chico, b.sizes.grande]) { delete s.recuadroCubre; delete s.recuadroObligatorio; }
    await publicar(cat);
    ok(JSON.stringify([...falso.tablas.modelos_rotulos.values()]) === antes, 'sacado: la fila queda como antes');
  }

  // ================================================================ U
  console.log('\nU) Nombre, categoría y palabras (contrato §16.8)');
  {
    const { falso, publicar, supabase: _s } = await mundo('m15'); void _s;
    const cat = armarCatalogo('cat15');
    const T = falso.tablas.modelos_rotulos; const fila = (id) => T.get(id);
    r = await publicar(cat);
    igual([r.avisos, 'categoria' in fila('rot_a'), fila('rot_a').nombre], [[], false, cat.modelos[0].nombre], 'sin nada cargado: todo igual que antes, sin avisos');
    const antes = JSON.stringify([...T.values()]);
    Object.assign(cat.modelos[0], { titulo: 'Messi', categoria: 'Fútbol', palabras: 'messi, argentina' });
    r = await publicar(cat);
    igual([fila('rot_a').nombre, fila('rot_a').numero, 'categoria' in fila('rot_a'), 'palabras' in fila('rot_a'), r.publicados, r.errores], ['Messi', cat.modelos[0].nombre, false, false, cat.modelos.length, []], 'sin las columnas en la web: va el nombre, el número no cambia y no falla');
    ok(r.avisos.length === 1 && /las categorías ni para las palabras/.test(r.avisos[0]), 'y lo dice en el resumen');
    falso.estado.sinColumna = { modelos_rotulos: ['palabras'] };
    r = await publicar(cat);
    igual([fila('rot_a').categoria, 'palabras' in fila('rot_a'), /para las palabras/.test(r.avisos[0]) && !/categorías/.test(r.avisos[0])], ['Fútbol', false, true], 'con una sola de las dos, va ésa');
    falso.estado.sinColumna = {};
    r = await publicar(cat);
    igual([fila('rot_a').categoria, fila('rot_a').palabras, fila('rot_b').categoria, fila('rot_b').palabras, fila('rot_b').nombre, r.avisos, r.archivosSubidos], ['Fútbol', 'messi, argentina', '', '', cat.modelos[1].nombre, [], 0], 'con las dos, van; el que no tiene nada va vacío y con su número de nombre');
    for (const k of ['titulo', 'categoria', 'palabras']) delete cat.modelos[0][k];
    await publicar(cat);
    igual([fila('rot_a').nombre, fila('rot_a').categoria], [cat.modelos[0].nombre, ''], 'lo que se borra en la PC se borra en la web');
    void antes;
    falso.ponerFila('modelos_rotulos', { ...fila('rot_a'), id: 'rot_x', numero: '7', nombre: 'Boca' });
    igual((await pw.compararConLaWeb({ supabase, cfg: { supabaseUrl: falso.url, serviceKey: falso.clave }, store: cat.store })).seApagan, [{ id: 'rot_x', nombre: '7 Boca' }], 'el cartel de "se apagan" lo nombra con su número');
    igual(falso.roturas, [], 'sin roturas');
  }

  for (const m of mundos) await m.falso.cerrar();
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${pass} OK, ${fail} fallas`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
