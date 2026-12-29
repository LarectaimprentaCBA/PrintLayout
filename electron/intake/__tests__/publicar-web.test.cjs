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
//   K) dos PC publicando a la vez;
//   L) quitar de la web un modelo que ya no está en el catálogo.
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
  return urls.filter((u) => typeof u === 'string' && u.startsWith(falso.url));
}
async function direccionesDeLasTablas(falso) {
  const out = [];
  for (const u of urlsDeLasTablas(falso)) out.push({ url: u, ...(await cacheDe(u)) });
  return out;
}
// Los archivos de un bucket que ninguna tabla nombra.
function sueltos(falso, bucket) {
  const base = `${falso.url}/storage/v1/object/public/${bucket}/`;
  const nombrados = new Set(urlsDeLasTablas(falso).filter((u) => u.startsWith(base)).map((u) => decodeURIComponent(u.slice(base.length))));
  return falso.archivosDe(bucket).filter((n) => !nombrados.has(n));
}
const rutaDe = (falso, bucket, url) => decodeURIComponent(String(url).slice(`${falso.url}/storage/v1/object/public/${bucket}/`.length));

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
    publicar: (cat, a = anot) => pw.publicarRotulos({ supabase, cfg, store: cat.store, anotador: a }),
  };
  mundos.push(m);
  return m;
}

async function main() {
  let r;

  // ================================================================ A … F
  const m1 = await mundo('m1');
  {
    const { falso, cfg, url, publicar } = m1;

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
    igual([r.archivosSubidos, r.archivosSinCambios, r.archivosBorrados, r.archivosEnEspera], [7, 0, 0, 7], '7 subidos, 0 sin cambios, 0 borrados, 7 viejos esperando su día');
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
    const sinUrl = (f) => JSON.parse(JSON.stringify(f, (k, v) => (k === 'arte_url' ? undefined : v)));
    igual(sinUrl(filaA), sinUrl(filaAntes), 'la fila del modelo no cambia en nada más (textBox, cutMm, nombre, orden…)');
    const filaB = falso.tablas.modelos_rotulos.get('rot_b');
    igual([filaB.numero, filaB.nombre, filaB.orden, filaB.activo, filaB.arte_incluye_recuadro, Object.keys(filaB.sizes).sort()], ['51-B', '51', 1, true, false, ['chico', 'grande']], 'modelo de 2 tamaños: fila correcta');
    const fy = falso.tablas.tipografias_rotulos.get('font_y');
    igual([fy.familia, fy.ext, fy.orden, fy.activo], ['Lobster', 'otf', 7, true], 'fila de la tipografía correcta');
    ok(fy.archivo_url === falso.publica('rotulos-fuentes', `font_y-${pw.huella(fs.readFileSync(cat.archivo('fonts', 'font_y.otf')))}.otf`), 'la dirección lleva la huella del contenido');

    console.log('\nA2) CASO 1: lo viejo se borra en una publicación de MÁS DE UN DÍA después');
    falso.avanzar(23 * HORA);
    falso.limpiarRegistro();
    r = await publicar(cat);
    igual([r.archivosSubidos, r.archivosSinCambios, r.archivosBorrados, r.archivosEnEspera], [0, 7, 0, 7], 'a las 23 horas: no se borra nada, siguen esperando los 7');
    igual([borrados(falso), await estados(antes.map((x) => x.url))], [[], Array(7).fill(200)], 'y las direcciones de antes siguen respondiendo');
    falso.avanzar(2 * HORA);
    falso.limpiarRegistro();
    r = await publicar(cat);
    igual([r.archivosSubidos, r.archivosSinCambios, r.archivosBorrados, r.archivosEnEspera], [0, 7, 7, 0], 'a las 25 horas: se borran los 7 viejos');
    igual(borrados(falso).slice().sort(), nombresViejos, 'exactamente los 7 que las tablas habían dejado de nombrar');
    igual(await estados(antes.map((x) => x.url)), Array(7).fill(400), 'las direcciones de antes ya no están');
    igual([falso.archivosDe('rotulos-modelos').length, falso.archivosDe('rotulos-fuentes').length], [5, 2], 'en los buckets queda exactamente lo que nombran las tablas');
    {
      const iB = pos(falso, (x) => x.op === 'borrar' && x.bucket === 'rotulos-modelos');
      const ultTabla = Math.max(...todos(falso, (x) => x.op === 'tabla'));
      const previa = falso.registro[iB - 1];
      ok(ultTabla < iB, 'la limpieza va al final, después de escribir todas las filas');
      ok(previa.op === 'leer' && previa.tabla === 'modelos_rotulos' && previa.id === null, 'y lo último antes de borrar es volver a leer la tabla');
    }
    igual([r.avisos, falso.roturas], [[], []], 'sin avisos, sin roturas');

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
    ok(r.publicados === 2 && r.avisos.length === 1 && /No se pudieron revisar/.test(r.avisos[0]), 'no se puede volver a leer la tabla antes de borrar: avisa');
    igual(borrados(falso), [], 'y no borra nada (sin saber qué está en uso, no se borra)');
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
    ok(!borrados(falso).some((p) => /otra-web|extra|logo|de-otro|viejos|Pacifico/.test(p)), 'y nunca se intentó borrar');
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
    igual([
      pw.rutaEnBucket(cfg, B, `${url}/storage/v1/object/public/${B}/rot_a/grande.png`),
      pw.rutaEnBucket(cfg, B, `${url}/storage/v1/object/public/${B}/rot_a/gr%20ande.png?v=3`),
      pw.rutaEnBucket(cfg, B, `${url}/storage/v1/object/public/otro-bucket/rot_a/grande.png`),
      pw.rutaEnBucket(cfg, B, `https://otra-web.example/storage/v1/object/public/${B}/rot_a/grande.png`),
      pw.rutaEnBucket(cfg, B, `${url}/storage/v1/object/public/${B}/rot_a/../rot_b/x.png`),
      pw.rutaEnBucket(cfg, B, '/dobble-mazos/mundialista.preview.png'),
      pw.rutaEnBucket(cfg, B, null),
    ], ['rot_a/grande.png', 'rot_a/gr ande.png', null, null, null, null, null], 'solo reconoce direcciones de este proyecto y este bucket');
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
    // El anotador.
    const an = pw.crearAnotador(path.join(TMP, 'anotador', 'a.json'));
    igual(an.leer(cfg, B), {}, 'anotador nuevo: vacío');
    an.guardar(cfg, B, { 'rot_a/grande.png': { visto: 5, sello: 's1' } });
    an.guardar(cfg, 'rotulos-fuentes', { 'font_x.ttf': { visto: 7, sello: 's2' } });
    an.guardar({ ...cfg, supabaseUrl: 'https://otro-proyecto.example' }, B, { 'x/chico.png': { visto: 9, sello: 's3' } });
    igual([an.leer(cfg, B), an.leer(cfg, 'rotulos-fuentes')], [{ 'rot_a/grande.png': { visto: 5, sello: 's1' } }, { 'font_x.ttf': { visto: 7, sello: 's2' } }], 'anota por bucket (y por proyecto), y queda en disco');
    igual(pw.crearAnotador(path.join(TMP, 'anotador', 'a.json')).leer(cfg, B), { 'rot_a/grande.png': { visto: 5, sello: 's1' } }, 'otra sesión lo lee igual');
    an.guardar(cfg, B, {});
    igual([an.leer(cfg, B), an.leer(cfg, 'rotulos-fuentes')], [{}, { 'font_x.ttf': { visto: 7, sello: 's2' } }], 'guardar reemplaza lo de ese bucket y no toca lo demás');
    const mem = pw.crearAnotador(null);
    mem.guardar(cfg, B, { 'a/chico.png': { visto: 1, sello: 's' } });
    igual(mem.leer(cfg, B), { 'a/chico.png': { visto: 1, sello: 's' } }, 'sin archivo anota en memoria');
    // Sin la clave, el Supabase de mentira rechaza escribir (como el de verdad).
    let sinClave = null;
    try { await supabase.uploadPublicObject({ ...cfg, serviceKey: 'otra' }, 'mazos-busca2', 'x.png', img1, 'image/png', { cacheSegundos: 60 }); } catch (e) { sinClave = e; }
    ok(!!sinClave && /401/.test(sinClave.message), 'subir con otra clave se rechaza (401)');
    ok(!falso.registro.some((x) => x.op === 'desconocido'), 'no se pidió nada que el Supabase de mentira no conozca');
  }

  // ================================================================ G
  console.log('\nG) Imagen de los mazos de /busca2');
  {
    const { falso, cfg, anot } = await mundo('m2');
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
    // G2: republicar igual no sube; con otra imagen, nombre nuevo y la vieja queda un día.
    falso.limpiarRegistro();
    const pmIgual = await pw.publicarMazo(con({ fila: fila('toy', { nombre: 'Toy Story' }), buf: img1 }));
    igual([pmIgual.subido, pmIgual.previewUrl === pm.previewUrl, subidas(falso).length, falso.tablas.mazos_busca2.get('toy').nombre], [false, true, 0, 'Toy Story'], 'republicar con la misma imagen: no sube, la ficha se actualiza');
    ok(pos(falso, (x) => x.op === 'pedir' && x.status === 200) >= 0 && pos(falso, (x) => x.op === 'pedir') < pos(falso, (x) => x.op === 'tabla'), 'CASO 3: aunque "no cambió", pide la imagen antes de escribir la ficha');
    falso.limpiarRegistro();
    const pm2 = await pw.publicarMazo(con({ fila: fila('toy'), buf: img2 }));
    ok(pm2.previewUrl !== pm.previewUrl && pm2.subido, 'imagen distinta: dirección nueva');
    igual([(await cacheDe(pm2.previewUrl)).cache, (await cacheDe(pm.previewUrl)).status, borrados(falso)], [UN_ANIO, 200, []], 'CASO 1 (mazos): la nueva responde con caché; la de antes SIGUE respondiendo; no se borró nada');
    igual(pm2.limpieza, { borrados: 0, enEspera: 1, aviso: '' }, 'queda 1 imagen vieja esperando su día');
    falso.avanzar(23 * HORA);
    igual((await pw.publicarMazo(con({ fila: fila('toy'), buf: img2 }))).limpieza, { borrados: 0, enEspera: 1, aviso: '' }, 'a las 23 horas: sigue esperando');
    falso.avanzar(2 * HORA);
    igual([(await pw.publicarMazo(con({ fila: fila('toy'), buf: img2 }))).limpieza, (await cacheDe(pm.previewUrl)).status], [{ borrados: 1, enEspera: 0, aviso: '' }, 400], 'a las 25 horas: la publicación siguiente la borra');
    // G3: mazo publicado a la vieja + ficha con imagen de otro lado + un archivo ajeno en el bucket.
    const viejaUrl = falso.ponerArchivo('mazos-busca2', 'edicion-vieja.png', img1, 'image/png');
    falso.ponerFila('mazos_busca2', fila('edicion-vieja', { preview_path: viejaUrl, orden: 2 }));
    falso.ponerFila('mazos_busca2', fila('mundialista', { preview_path: '/dobble-mazos/mundialista.preview.png', orden: 1 }));
    falso.ponerArchivo('mazos-busca2', 'banner.png', img2, 'image/png'); // no es de ninguna ficha: ajeno
    const filas = await supabase.listMazosBusca2(cfg);
    igual(filas.map((f) => f.id), ['toy', 'mundialista', 'edicion-vieja'], 'la lista trae los 3 mazos');
    igual(pw.mazosSinCache(cfg, filas), 1, 'solo 1 quedó a la vieja (la de otro lado y la nueva no cuentan)');
    falso.limpiarRegistro();
    const rn = await pw.renovarMazos(con({}));
    const fRn = foto(falso);
    igual([rn.total, rn.renovadas, rn.yaEstaban, rn.ajenas, rn.errores, rn.sinCacheLargo], [3, 1, 1, 1, [], []], 'arreglar: 1 renovada, 1 ya estaba, 1 ajena');
    igual([rn.archivosBorrados, rn.archivosEnEspera, rn.aviso], [0, 1, ''], 'la imagen vieja no se borra ahora: queda esperando');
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
    igual(pw.mazosSinCache(cfg, await supabase.listMazosBusca2(cfg)), 0, 'ya no queda ninguna a la vieja');
    falso.avanzar(25 * HORA);
    const rn2 = await pw.renovarMazos(con({}));
    igual([rn2.renovadas, rn2.archivosBorrados, rn2.archivosEnEspera, (await cacheDe(viejaUrl)).status], [0, 1, 0, 400], 'pasado el día: arreglar de nuevo no renueva nada y borra la vieja');
    // G4: publicar encima de una ficha con imagen ajena no borra lo ajeno.
    falso.limpiarRegistro();
    await pw.publicarMazo(con({ fila: fila('mundialista'), buf: img2 }));
    igual(borrados(falso), [], 'publicar sobre una ficha con imagen de otro lado: no borra nada ajeno');
    // G5: borrar un mazo: se va la ficha; la imagen, pasado un día.
    falso.limpiarRegistro();
    const urlToy = falso.tablas.mazos_busca2.get('toy').preview_path;
    const bm = await pw.borrarMazo(con({ id: 'toy' }));
    ok(!falso.tablas.mazos_busca2.has('toy'), 'borrar mazo: se va la ficha');
    igual([(await cacheDe(urlToy)).status, borrados(falso), bm.limpieza.enEspera], [200, [], 1], 'CASO 1 (mazos): su imagen sigue arriba (la web guarda la lista unos minutos) y queda anotada');
    falso.avanzar(25 * HORA);
    igual([(await pw.renovarMazos(con({}))).archivosBorrados, (await cacheDe(urlToy)).status], [1, 400], 'pasado el día, se borra');
    // G6: mazo viejo (imagen sin huella) borrado: su imagen se reconoce aunque la ficha ya no exista.
    const viejito = falso.ponerArchivo('mazos-busca2', 'viejito.png', img2, 'image/png');
    falso.ponerFila('mazos_busca2', fila('viejito', { preview_path: viejito }));
    await pw.borrarMazo(con({ id: 'viejito' }));
    ok((await cacheDe(viejito)).status === 200, 'mazo publicado a la vieja, borrado: la imagen queda ese día');
    falso.avanzar(25 * HORA);
    const pm3 = await pw.publicarMazo(con({ fila: fila('otro'), buf: img1 }));
    igual([pm3.limpieza.borrados, (await cacheDe(viejito)).status], [1, 400], 'y se borra pasado el día, aunque su ficha ya no esté (quedó anotada)');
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
    r = await publicar(cat3);
    const fI = foto(falso);
    igual(r.soloEnLaWeb, [{ tipo: 'modelo', nombre: '86', id: 'rot_z' }, { tipo: 'tipografía', nombre: 'Pacifico', id: 'font_z' }], 'avisa qué está en la web y no en esta PC (con su id, para poder quitarlo)');
    igual([r.errores, r.fuentesErrores, r.sinCacheLargo], [[], [], []], 'sin errores');
    igual([r.archivosSubidos, r.archivosSinCambios, r.archivosBorrados, r.archivosEnEspera], [3, 7, 0, 3], '3 renovados (2 artes + 1 tipografía), 7 de esta PC sin cambios, 0 borrados, 3 viejos esperando');
    igual([r.total, r.publicados, r.fuentesPublicadas], [2, 2, 2], 'los contadores de modelos y tipografías son los de esta PC');
    const hz = falso.tablas.modelos_rotulos.get('rot_z');
    ok(/\/rot_z\/grande-[0-9a-f]{12}\.png$/.test(hz.sizes.grande.arte_url) && /\/rot_z\/chico-[0-9a-f]{12}\.jpg$/.test(hz.sizes.chico.arte_url), 'sus direcciones pasan a tener huella (misma extensión)');
    igual(hz.sizes.intermedio.arte_url, 'https://otra-web.example/intermedio.png', 'una dirección de otra web no se toca');
    igual(sinUrl(hz), sinUrl(filaHuerfana), 'de la fila solo cambian las direcciones');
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
    // De nuevo, pasado el día: ya están al día y se van los viejos.
    falso.avanzar(25 * HORA);
    falso.limpiarRegistro();
    r = await publicar(cat3);
    igual([r.archivosSubidos, r.archivosSinCambios, r.archivosBorrados, r.archivosEnEspera, subidas(falso).length], [0, 10, 3, 0, 0], 'publicar otra vez, pasado el día: no sube nada (10 sin cambios) y borra los 3 viejos');
    igual([falso.objetos.has('rotulos-modelos/rot_z/grande.png'), falso.objetos.has('rotulos-modelos/rot_z/chico.jpg'), falso.objetos.has('rotulos-fuentes/font_z.ttf')], [false, false, false], 'los de antes ya no están');
    igual(r.soloEnLaWeb.length, 2, 'y sigue avisando que están en la web y no acá');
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
    igual([falso.archivosDe('rotulos-modelos').filter((n) => !/-[0-9a-f]{12}\./.test(n)), sueltos(falso, 'rotulos-modelos')], [[], []], 'pasado el día no queda ningún arte con nombre viejo ni suelto');
    ok(!falso.registro.some((x) => x.op === 'desconocido'), 'no se pidió nada que el Supabase de mentira no conozca');
  }

  // ================================================================ J
  console.log('\nJ) La limpieza, caso por caso');
  {
    const { falso, cfg, anot, publicar, archivoDe } = await mundo('m4');
    const cat4 = armarCatalogo('cat4');
    r = await publicar(cat4);
    igual([r.archivosSubidos, r.archivosEnEspera, sueltos(falso, 'rotulos-modelos')], [7, 0, []], 'punto de partida: todo publicado, nada suelto');

    // J1: los sueltos que antes quedaban para siempre.
    const restos = [
      ['rotulos-modelos', 'rot_a/grande-000000000001.png'], // arte que cambió dos veces / corte entre la tabla y el borrado
      ['rotulos-modelos', 'rot_a/chico.png'], // nombre viejo de un modelo conocido (borrado que falló)
      ['rotulos-modelos', 'rot_ido/grande-000000000002.png'], // de un modelo que ya no está en ningún lado
      ['rotulos-fuentes', 'font_x-000000000003.ttf'],
      ['rotulos-fuentes', 'font_y.otf'],
    ];
    for (const [b, n] of restos) falso.ponerArchivo(b, n, arte(`resto ${n}`), 'image/png');
    falso.limpiarRegistro();
    r = await publicar(cat4);
    igual([r.archivosBorrados, r.archivosEnEspera, borrados(falso)], [0, 5, []], 'CASO 1: los sueltos de antes se anotan la primera vez que se los ve; no se borran ese día');
    ok(Object.values(anot.leer(cfg, 'rotulos-modelos')).every((e) => e.visto === falso.estado.ahora), 'se anotan con la hora del servidor (la PC está en otro año)');
    falso.avanzar(23 * HORA);
    r = await publicar(cat4);
    igual([r.archivosBorrados, r.archivosEnEspera], [0, 5], 'a las 23 horas siguen');
    falso.avanzar(2 * HORA);
    falso.limpiarRegistro();
    r = await publicar(cat4);
    igual([r.archivosBorrados, r.archivosEnEspera, borrados(falso).slice().sort()], [5, 0, restos.map(([, n]) => n).sort()], 'CASO 1: a las 25 horas la limpieza se lleva los 5 (ya no quedan para siempre)');
    ok((await direccionesDeLasTablas(falso)).every((x) => x.status === 200), 'y todo lo que nombran las tablas sigue respondiendo');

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
    const X = 'rot_a/intermedio-00000000000a.png';
    falso.ponerArchivo('rotulos-modelos', X, arte('X'), 'image/png');
    const enUso = () => new Set(urlsDeLasTablas(falso).filter((u) => u.includes('/rotulos-modelos/')).map((u) => rutaDe(falso, 'rotulos-modelos', u)));
    const limpiar = (a = anot) => pw.limpiarBucket({ supabase, cfg, anotador: a, bucket: 'rotulos-modelos', recien: new Set(), ids: new Set(), nombradas: async () => ({ rutas: enUso(), ids: [] }) });
    igual(await limpiar(), { borrados: 0, enEspera: 1, aviso: '' }, 'un archivo suelto: anotado');
    falso.avanzar(20 * HORA);
    falso.ponerArchivo('rotulos-modelos', X, arte('X'), 'image/png'); // otra PC lo volvió a subir (lo usó y lo dejó)
    falso.avanzar(10 * HORA);
    igual([await limpiar(), falso.objetos.has(`rotulos-modelos/${X}`)], [{ borrados: 0, enEspera: 1, aviso: '' }, true], 'a las 30 horas NO se borra: lo volvieron a subir a las 20 y la cuenta empezó de nuevo');
    falso.avanzar(23 * HORA);
    igual((await limpiar()).borrados, 0, '23 horas después de eso: todavía no');
    falso.avanzar(2 * HORA);
    igual([(await limpiar()).borrados, falso.objetos.has(`rotulos-modelos/${X}`)], [1, false], '25 horas después: sí');

    // J4: nunca en la misma publicación, aunque estuviera anotado de antes.
    const rutaChicoB = rutaDe(falso, 'rotulos-modelos', falso.tablas.modelos_rotulos.get('rot_b').sizes.chico.arte_url);
    const urlChicoB = falso.tablas.modelos_rotulos.get('rot_b').sizes.chico.arte_url;
    const selloChicoB = (await supabase.listarBucket(cfg, 'rotulos-modelos', { niveles: 1 })).archivos.find((a) => a.ruta === rutaChicoB).sello;
    anot.guardar(cfg, 'rotulos-modelos', { [rutaChicoB]: { visto: falso.estado.ahora - 10 * 24 * HORA, sello: selloChicoB } }); // anotación vieja y equivocada: hace 10 días
    fs.writeFileSync(cat4.archivo('models', 'rot_b', 'chico.png'), arte('rot_b chico NUEVO'));
    falso.limpiarRegistro();
    r = await publicar(cat4);
    igual([(await cacheDe(urlChicoB)).status, borrados(falso), r.archivosEnEspera], [200, [], 1], 'CASO 1: lo que la tabla dejó de nombrar en ESTA publicación no se borra, aunque el anotador dijera "hace 10 días"');
    igual(anot.leer(cfg, 'rotulos-modelos')[rutaChicoB].visto, falso.estado.ahora, 'su cuenta empieza hoy');

    // J5: el anotador roto → empieza de nuevo, no borra.
    falso.avanzar(25 * HORA);
    fs.writeFileSync(archivoDe('pc-a'), '{{{ roto');
    try { fs.rmSync(`${archivoDe('pc-a')}.bak`); } catch (_) { /* no había */ }
    falso.limpiarRegistro();
    r = await publicar(cat4);
    igual([r.archivosBorrados, borrados(falso), r.archivosEnEspera, r.errores], [0, [], 1, []], 'anotador ilegible: la publicación sale igual, no borra nada y vuelve a anotar');
    falso.avanzar(25 * HORA);
    r = await publicar(cat4);
    igual([r.archivosBorrados, (await cacheDe(urlChicoB)).status], [1, 400], 'y un día después lo borra');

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
    igual([falso.roturas, sueltos(falso, 'rotulos-modelos')], [[], []], 'sin roturas; no quedó nada suelto');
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
    let deLaOtra = '';
    falso.limpiarRegistro();
    falso.cuando({ metodo: 'GET', ruta: /\/rest\/v1\/modelos_rotulos$/, si: (u) => u.searchParams.get('id') === 'eq.rot_a' }, () => {
      deLaOtra = falso.ponerArchivo('rotulos-modelos', 'rot_b/grande-aaaaaaaaaaaa.jpg', arte('rot_b, el de la otra PC'), 'image/jpeg', UN_ANIO);
      const f = copia(falso.tablas.modelos_rotulos.get('rot_b'));
      f.sizes.grande.arte_url = deLaOtra;
      falso.ponerFila('modelos_rotulos', f);
    });
    r = await publicar(cat5);
    igual([r.errores, r.publicados], [[], 2], 'la otra PC cambió una fila en el medio: esta publica sin error');
    ok(falso.tablas.modelos_rotulos.get('rot_b').sizes.grande.arte_url !== deLaOtra, 'gana la última en escribir (esta), con un archivo que responde');
    igual([(await cacheDe(deLaOtra)).status, borrados(falso), falso.roturas], [200, [], []], 'el archivo de la otra PC NO se borra en esta publicación (lo vio al releer la fila); sin roturas');
    igual(await estados(urlsDeLasTablas(falso)), Array(7).fill(200), 'todo lo que nombran las tablas responde');
    falso.avanzar(25 * HORA);
    r = await publicar(cat5);
    igual([(await cacheDe(deLaOtra)).status, sueltos(falso, 'rotulos-modelos')], [400, []], 'pasado el día, se limpia');

    // K3: cada PC lleva su cuenta; ninguna borra antes del día.
    const anotB = anotadorDe('pc-b');
    const urlX = falso.tablas.modelos_rotulos.get('rot_a').sizes.chico.arte_url;
    fs.writeFileSync(cat5.archivo('models', 'rot_a', 'chico.png'), arte('rot_a chico de las dos PC'));
    r = await publicar(cat5, anot); // la PC A deja sin nombrar el chico de antes
    falso.avanzar(20 * HORA);
    r = await publicar(cat5, anotB); // la PC B lo ve suelto por primera vez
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
  console.log('\nL) Quitar de la web un modelo que ya no está en el catálogo');
  {
    const { falso, cfg, anot, publicar } = await mundo('m6');
    const cat6 = armarCatalogo('cat6');
    await publicar(cat6);
    const sobra = {
      id: 'rot_z', numero: '86', nombre: '86', activo: true, orden: 7,
      sizes: {
        grande: { arte_url: falso.ponerArchivo('rotulos-modelos', 'rot_z/grande.png', arte('sobra grande'), 'image/png'), textBox: null, cutMm: null },
        chico: { arte_url: falso.ponerArchivo('rotulos-modelos', 'rot_z/chico.png', arte('sobra chico'), 'image/png'), textBox: null, cutMm: null },
        intermedio: { arte_url: 'https://otra-web.example/intermedio.png', textBox: null, cutMm: null },
      },
    };
    falso.ponerFila('modelos_rotulos', sobra);
    const quitar = (id) => pw.quitarModeloDeLaWeb({ supabase, cfg, store: cat6.store, anotador: anot, id });
    let err = null;
    try { await quitar('rot_a'); } catch (e) { err = e; }
    ok(!!err && /catálogo de esta PC/.test(err.message) && falso.tablas.modelos_rotulos.has('rot_a'), 'no deja quitar un modelo que está en el catálogo de esta PC');
    err = null;
    try { await quitar(''); } catch (e) { err = e; }
    ok(!!err, 'ni sin decir cuál');
    falso.limpiarRegistro();
    const q = await quitar('rot_z');
    igual([q.nombre, q.yaNoEstaba, q.archivosEnEspera, q.aviso], ['86', false, 2, ''], 'quita el modelo que sobra y dice cuántos archivos quedan esperando');
    ok(!falso.tablas.modelos_rotulos.has('rot_z') && falso.tablas.modelos_rotulos.size === 2, 'se va su fila, y solo la suya');
    igual([falso.objetos.has('rotulos-modelos/rot_z/grande.png'), falso.objetos.has('rotulos-modelos/rot_z/chico.png'), borrados(falso)], [true, true, []], 'CASO 1: sus archivos NO se borran en el momento');
    igual(falso.registro.filter((x) => x.op === 'tabla-borrar').map((x) => [x.tabla, x.id]), [['modelos_rotulos', 'rot_z']], 'un solo borrado de fila');
    igual((await quitar('rot_z')).yaNoEstaba, true, 'quitarlo de nuevo no hace nada');
    r = await publicar(cat6);
    igual([r.soloEnLaWeb, r.archivosBorrados, r.archivosEnEspera], [[], 0, 2], 'la publicación siguiente ya no lo nombra; sus archivos siguen esperando');
    falso.avanzar(25 * HORA);
    r = await publicar(cat6);
    igual([r.archivosBorrados, falso.objetos.has('rotulos-modelos/rot_z/grande.png'), falso.objetos.has('rotulos-modelos/rot_z/chico.png')], [2, false, false], 'pasado el día se borran (se reconocen porque quedaron anotados)');
    igual([falso.roturas, sueltos(falso, 'rotulos-modelos')], [[], []], 'sin roturas; nada suelto');
    ok(!falso.registro.some((x) => x.op === 'desconocido'), 'no se pidió nada que el Supabase de mentira no conozca');
  }

  for (const m of mundos) await m.falso.cerrar();
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${pass} OK, ${fail} fallas`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
