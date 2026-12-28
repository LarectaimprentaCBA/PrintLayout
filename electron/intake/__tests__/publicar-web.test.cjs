// Publicar archivos para la web CON CACHÉ (orden del 28/12/2026).
//
// Corre el código real (intake/publicar-web.cjs + el cliente intake/supabase.cjs)
// contra un Supabase DE MENTIRA (supabase-falso.cjs, un servidor en esta PC).
// Nada toca la web de verdad. Cubre:
//   A) lo ya publicado a la vieja (sin caché, nombre sin huella) pasa solo a
//      caché de un año en la próxima publicación; orden: subir → tabla → borrar;
//   B) publicar de nuevo sin cambios no sube nada;
//   C) cambia un arte y una tipografía → solo esos suben, con nombre nuevo;
//   D) falla al subir / al escribir la tabla / al borrar / el archivo no
//      responde → la tabla nunca nombra un archivo que no existe;
//   E) Supabase no respeta el caché → se avisa (y se reintenta la próxima);
//   F) lo que no es nuestro no se borra; tamaño quitado; modelo sin arte;
//   G) imagen de los mazos de /busca2: publicar, republicar, borrar y pasar a
//      caché las ya publicadas;
//   H) piezas sueltas (huella, direcciones, max-age);
//   I) lo que está en la web pero no en el catálogo de esta PC también pasa a
//      caché largo (se baja y se sube igual), sin tocar nada más de su fila.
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
const TMP = path.join(os.tmpdir(), `pl-publicar-web-${process.pid}`);
fs.rmSync(TMP, { recursive: true, force: true });

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };
const igual = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}${JSON.stringify(a) === JSON.stringify(b) ? '' : `  → ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`}`);

// ---- Catálogo local de prueba (lo que rotulos-store le da al publicador) ----
const arte = (texto) => Buffer.from(`PNG de prueba: ${texto} `.repeat(40));
function armarCatalogo() {
  const base = path.join(TMP, 'rotulos');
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
  return { base, modelos, fuentes, store };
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
// Pide un archivo como lo pide la web y devuelve su cache-control.
async function cacheDe(url) {
  const res = await fetch(url);
  await res.arrayBuffer();
  return { status: res.status, cache: res.headers.get('cache-control') };
}
// Todas las direcciones que nombran las tablas, con lo que contesta cada una.
async function direccionesDeLasTablas(falso) {
  const urls = [];
  for (const f of falso.tablas.modelos_rotulos.values()) for (const s of Object.values(f.sizes || {})) urls.push(s.arte_url);
  for (const f of falso.tablas.tipografias_rotulos.values()) urls.push(f.archivo_url);
  const out = [];
  for (const u of urls) out.push({ url: u, ...(await cacheDe(u)) });
  return out;
}

async function main() {
  const falso = crearSupabaseFalso();
  const url = await falso.abrir();
  const cfg = { supabaseUrl: url, serviceKey: falso.clave };
  const publicar = (cat) => pw.publicarRotulos({ supabase, cfg, store: cat.store });

  // ---------------------------------------------------------------- A
  console.log('\nA) Lo ya publicado a la vieja pasa solo a caché de un año');
  const cat = armarCatalogo();
  publicarALaVieja(falso, cat);
  const antes = await direccionesDeLasTablas(falso);
  igual(antes.map((x) => x.cache), Array(7).fill('no-cache'), 'punto de partida: 5 artes y 2 tipografías, todos "no-cache" (como hoy en la web)');
  const filaAntes = JSON.parse(JSON.stringify(falso.tablas.modelos_rotulos.get('rot_a')));

  falso.limpiarRegistro(); // lo de arriba fueron pedidos del propio test
  let r = await publicar(cat);
  const regA = falso.registro.slice(); // lo que pidió la publicación (y nada más)
  igual([r.total, r.publicados, r.fuentesTotal, r.fuentesPublicadas], [2, 2, 2, 2], 'se publican los 2 modelos y las 2 tipografías');
  igual([r.errores, r.fuentesErrores, r.saltados, r.avisos, r.sinCacheLargo], [[], [], [], [], []], 'sin errores, sin avisos');
  igual([r.archivosSubidos, r.archivosSinCambios, r.archivosBorrados], [7, 0, 7], '7 archivos subidos, 0 sin cambios, 7 viejos borrados');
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
  igual(falso.archivosDe('rotulos-modelos').filter((n) => !/-[0-9a-f]{12}\./.test(n)), [], 'no queda ningún arte con el nombre viejo');
  igual(falso.archivosDe('rotulos-fuentes').filter((n) => !/-[0-9a-f]{12}\./.test(n)), [], 'ni ninguna tipografía con el nombre viejo');
  igual([falso.archivosDe('rotulos-modelos').length, falso.archivosDe('rotulos-fuentes').length], [5, 2], 'en los buckets queda exactamente lo que nombran las tablas');
  igual(falso.roturas, [], 'en ningún momento una tabla nombró un archivo que no existe');

  // Orden, modelo por modelo: subir (todos sus tamaños) → tabla → borrar viejos.
  for (const id of ['rot_a', 'rot_b']) {
    const ultSubida = Math.max(...falso.registro.map((x, i) => (x.op === 'subir' && x.ruta.startsWith(`${id}/`) ? i : -1)));
    const tabla = pos(falso, (x) => x.op === 'tabla' && x.tabla === 'modelos_rotulos' && x.id === id);
    const borrar = pos(falso, (x) => x.op === 'borrar' && x.rutas.some((p) => p.startsWith(`${id}/`)));
    ok(ultSubida >= 0 && ultSubida < tabla && tabla < borrar, `${id}: primero sube, después cambia la tabla y recién al final borra`);
    const pedidos = regA.filter((x, i) => x.op === 'pedir' && x.ruta.startsWith(`${id}/`) && i < tabla);
    ok(pedidos.length === Object.keys(cat.modelos.find((m) => m.id === id).sizes).length && pedidos.every((p) => p.status === 200 && p.metodo === 'GET'),
      `${id}: antes de tocar la tabla pidió cada archivo nuevo y respondió`);
  }
  for (const id of ['font_x', 'font_y']) {
    const sub = pos(falso, (x) => x.op === 'subir' && x.ruta.startsWith(`${id}-`));
    const tabla = pos(falso, (x) => x.op === 'tabla' && x.tabla === 'tipografias_rotulos' && x.id === id);
    const borrar = pos(falso, (x) => x.op === 'borrar' && x.rutas.some((p) => p.startsWith(`${id}.`)));
    ok(sub >= 0 && sub < tabla && tabla < borrar, `${id}: mismo orden`);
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
  ok(fy.archivo_url === falso.publica('rotulos-fuentes', `font_y-${pw.huella(fs.readFileSync(path.join(cat.base, 'fonts', 'font_y.otf')))}.otf`), 'la dirección lleva la huella del contenido');

  // ---------------------------------------------------------------- B
  console.log('\nB) Publicar de nuevo sin cambios no sube nada');
  falso.limpiarRegistro();
  r = await publicar(cat);
  igual([r.archivosSubidos, r.archivosSinCambios, r.archivosBorrados], [0, 7, 0], '0 subidos, 7 sin cambios, 0 borrados');
  igual([subidas(falso).length, borrados(falso).length], [0, 0], 'no hubo ninguna subida ni ningún borrado');
  igual(falso.registro.filter((x) => x.op === 'pedir' && x.status === 200).length, 7, 'pidió los 7 para confirmar que siguen ahí con caché largo');
  ok(r.cacheControl === UN_ANIO && r.sinCacheLargo.length === 0, 'el resumen sigue informando el caché de un año');
  igual([r.publicados, r.fuentesPublicadas, r.errores.length], [2, 2, 0], 'las filas se publican igual');
  igual(falso.roturas, [], 'sin roturas');

  // ---------------------------------------------------------------- C
  console.log('\nC) Cambia un arte y una tipografía: solo esos suben, con nombre nuevo');
  const urlViejaArte = falso.tablas.modelos_rotulos.get('rot_a').sizes.intermedio.arte_url;
  const urlViejaFuente = falso.tablas.tipografias_rotulos.get('font_x').archivo_url;
  const intactas = (await direccionesDeLasTablas(falso)).map((x) => x.url).filter((u) => u !== urlViejaArte && u !== urlViejaFuente);
  fs.writeFileSync(path.join(cat.base, 'models', 'rot_a', 'intermedio.png'), arte('rot_a intermedio CAMBIADO'));
  fs.writeFileSync(path.join(cat.base, 'fonts', 'font_x.ttf'), arte('fuente font_x CAMBIADA'));
  falso.limpiarRegistro();
  r = await publicar(cat);
  igual([r.archivosSubidos, r.archivosSinCambios, r.archivosBorrados], [2, 5, 2], '2 subidos, 5 sin cambios, 2 viejos borrados');
  igual(subidas(falso).map((s) => s.ruta.replace(/-[0-9a-f]{12}/, '-H')).sort(), ['font_x-H.ttf', 'rot_a/intermedio-H.png'], 'subieron solo los dos que cambiaron');
  const urlNuevaArte = falso.tablas.modelos_rotulos.get('rot_a').sizes.intermedio.arte_url;
  const urlNuevaFuente = falso.tablas.tipografias_rotulos.get('font_x').archivo_url;
  ok(urlNuevaArte !== urlViejaArte && urlNuevaFuente !== urlViejaFuente, 'el archivo que cambió tiene dirección nueva');
  igual([(await cacheDe(urlNuevaArte)).cache, (await cacheDe(urlNuevaFuente)).cache], [UN_ANIO, UN_ANIO], 'los nuevos responden con caché de un año');
  igual([(await cacheDe(urlViejaArte)).status, (await cacheDe(urlViejaFuente)).status], [400, 400], 'los viejos ya no están');
  igual((await direccionesDeLasTablas(falso)).map((x) => x.url).filter((u) => u !== urlNuevaArte && u !== urlNuevaFuente).sort(), [...intactas].sort(), 'las otras 5 direcciones no cambiaron');
  {
    const sub = pos(falso, (x) => x.op === 'subir' && x.ruta.startsWith('rot_a/intermedio-'));
    const tabla = pos(falso, (x) => x.op === 'tabla' && x.id === 'rot_a');
    const borrar = pos(falso, (x) => x.op === 'borrar' && x.bucket === 'rotulos-modelos');
    ok(sub < tabla && tabla < borrar, 'orden: subir → tabla → borrar');
  }
  igual(falso.roturas, [], 'sin roturas');
  igual([falso.archivosDe('rotulos-modelos').length, falso.archivosDe('rotulos-fuentes').length], [5, 2], 'no quedó ningún archivo de más');

  // ---------------------------------------------------------------- D
  console.log('\nD) Fallas a mitad: la tabla nunca nombra un archivo que no existe');
  // D1: falla la SUBIDA del arte nuevo de rot_b.
  fs.writeFileSync(path.join(cat.base, 'models', 'rot_b', 'chico.png'), arte('rot_b chico v2'));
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
  fs.writeFileSync(path.join(cat.base, 'models', 'rot_a', 'grande.png'), arte('rot_a grande v2'));
  const filaAAntes = JSON.stringify(falso.tablas.modelos_rotulos.get('rot_a'));
  falso.limpiarRegistro();
  falso.fallar({ metodo: 'GET', ruta: /\/object\/public\/rotulos-modelos\/rot_a\/grande-/, status: 400 });
  r = await publicar(cat);
  ok(r.errores.length === 1 && /no responde/.test(r.errores[0].error), `el archivo nuevo no responde → error claro: "${r.errores[0]?.error}"`);
  ok(JSON.stringify(falso.tablas.modelos_rotulos.get('rot_a')) === filaAAntes, 'la fila no se tocó');
  igual(borrados(falso), [], 'y no se borró el viejo');
  igual(falso.roturas, [], 'sin roturas');

  // D4: falla el BORRADO del viejo → publicado igual, con aviso.
  falso.limpiarRegistro();
  falso.fallar({ metodo: 'DELETE', ruta: /\/storage\/v1\/object\/rotulos-modelos$/ });
  r = await publicar(cat);
  igual([r.publicados, r.errores.length, r.avisos.length], [2, 0, 1], 'falla el borrado del viejo: se publica igual y queda un aviso');
  ok(/sin borrar/.test(r.avisos[0] || ''), `aviso: "${r.avisos[0]}"`);
  ok((await direccionesDeLasTablas(falso)).every((x) => x.status === 200 && x.cache === UN_ANIO), 'todo responde con caché de un año');
  igual(falso.roturas, [], 'sin roturas');
  igual(falso.archivosDe('rotulos-modelos').length, 6, 'queda un archivo viejo de más (nadie lo pide)');

  // D5: no se puede leer lo publicado → no se toca nada.
  falso.limpiarRegistro();
  falso.fallar({ metodo: 'GET', ruta: /\/rest\/v1\/modelos_rotulos$/ });
  let tiro = null;
  try { await publicar(cat); } catch (e) { tiro = e; }
  ok(!!tiro, 'si no se puede leer lo publicado, la publicación entera falla');
  ok(!falso.registro.some((x) => ['subir', 'tabla', 'borrar'].includes(x.op)), 'y no subió, no escribió ni borró nada');

  // ---------------------------------------------------------------- E
  console.log('\nE) Supabase no respeta el caché: se avisa y se reintenta la próxima vez');
  fs.writeFileSync(path.join(cat.base, 'fonts', 'font_y.otf'), arte('fuente font_y v2'));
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

  // ---------------------------------------------------------------- F
  console.log('\nF) Lo ajeno no se borra; tamaño quitado; modelo sin arte');
  // F1: la fila nombraba cosas que no son de este modelo.
  const ajeno = falso.ponerArchivo('rotulos-modelos', 'rot_b/extra.png', arte('de otro modelo'), 'image/png');
  const filaRara = JSON.parse(JSON.stringify(falso.tablas.modelos_rotulos.get('rot_a')));
  filaRara.sizes.grande.arte_url = 'https://otra-web.example/arte.png';
  filaRara.sizes.chico.arte_url = ajeno;
  falso.ponerFila('modelos_rotulos', filaRara);
  falso.limpiarRegistro();
  r = await publicar(cat);
  igual(r.errores, [], 'publica sin error');
  ok(falso.objetos.has('rotulos-modelos/rot_b/extra.png'), 'no borra un archivo de la carpeta de otro modelo');
  ok(!borrados(falso).some((p) => /otra-web|extra/.test(p)), 'ni intenta borrar una dirección de otra web');
  falso.objetos.delete('rotulos-modelos/rot_b/extra.png');

  // F2: al modelo se le quita un tamaño.
  const cat2 = armarCatalogo();
  for (const [f, t] of [['rot_a/intermedio.png', 'rot_a intermedio CAMBIADO'], ['rot_b/chico.png', 'rot_b chico v2'], ['rot_a/grande.png', 'rot_a grande v2']]) {
    fs.writeFileSync(path.join(cat2.base, 'models', f), arte(t));
  }
  fs.writeFileSync(path.join(cat2.base, 'fonts', 'font_x.ttf'), arte('fuente font_x CAMBIADA'));
  fs.writeFileSync(path.join(cat2.base, 'fonts', 'font_y.otf'), arte('fuente font_y v2'));
  await publicar(cat2);
  const chicoUrl = falso.tablas.modelos_rotulos.get('rot_a').sizes.chico.arte_url;
  delete cat2.modelos[0].sizes.chico;
  falso.limpiarRegistro();
  r = await publicar(cat2);
  igual(Object.keys(falso.tablas.modelos_rotulos.get('rot_a').sizes).sort(), ['grande', 'intermedio'], 'tamaño quitado: la fila deja de nombrarlo');
  ok((await cacheDe(chicoUrl)).status === 400, 'y su archivo se borra');
  ok(pos(falso, (x) => x.op === 'tabla' && x.id === 'rot_a') < pos(falso, (x) => x.op === 'borrar'), 'después de cambiar la tabla');
  igual(falso.roturas, [], 'sin roturas');

  // F3: la carpeta del catálogo no está (sin arte en disco).
  fs.rmSync(path.join(cat2.base, 'models', 'rot_b'), { recursive: true, force: true });
  const filaB3 = JSON.stringify(falso.tablas.modelos_rotulos.get('rot_b'));
  falso.limpiarRegistro();
  r = await publicar(cat2);
  igual(r.saltados, [{ nombre: '51', motivo: 'sin arte' }], 'modelo sin arte en disco: se saltea');
  ok(JSON.stringify(falso.tablas.modelos_rotulos.get('rot_b')) === filaB3 && borrados(falso).length === 0, 'no se toca su fila ni sus archivos');
  // F4: falta el archivo de una tipografía.
  fs.rmSync(path.join(cat2.base, 'fonts', 'font_x.ttf'));
  const urlFx = falso.tablas.tipografias_rotulos.get('font_x').archivo_url;
  r = await publicar(cat2);
  igual(r.fuentesErrores, [{ familia: 'Cookie', error: 'archivo no encontrado' }], 'tipografía sin archivo: error, como antes');
  ok((await cacheDe(urlFx)).status === 200, 'y lo publicado no se toca');

  // ---------------------------------------------------------------- G
  console.log('\nG) Imagen de los mazos de /busca2');
  const fila = (id, extra = {}) => ({ id, nombre: `Mazo ${id}`, descripcion: '', precio_id: null, activo: true, orden: 0, ...extra });
  const img1 = arte('vista previa 1');
  const img2 = arte('vista previa 2');
  // G1: mazo nuevo.
  falso.limpiarRegistro();
  let pm = await pw.publicarMazo({ supabase, cfg, fila: fila('toy'), buf: img1 });
  ok(/\/mazos-busca2\/toy-[0-9a-f]{12}\.png$/.test(pm.previewUrl) && pm.subido && pm.cacheLargo, 'mazo nuevo: sube con huella en el nombre');
  igual(subidas(falso).map((s) => [s.cacheControl, s.contentType, s.pisar]), [[UN_ANIO, 'image/png', true]], 'con caché de un año');
  igual((await cacheDe(pm.previewUrl)).cache, UN_ANIO, 'la web la devuelve con "max-age=31536000"');
  igual(falso.tablas.mazos_busca2.get('toy').preview_path, pm.previewUrl, 'la ficha guarda la dirección nueva');
  ok(pos(falso, (x) => x.op === 'subir') < pos(falso, (x) => x.op === 'tabla'), 'orden: subir → ficha');
  // G2: republicar igual no sube; con otra imagen, nombre nuevo y borra la vieja.
  falso.limpiarRegistro();
  const pmIgual = await pw.publicarMazo({ supabase, cfg, fila: fila('toy', { nombre: 'Toy Story' }), buf: img1 });
  igual([pmIgual.subido, pmIgual.previewUrl === pm.previewUrl, subidas(falso).length, falso.tablas.mazos_busca2.get('toy').nombre], [false, true, 0, 'Toy Story'], 'republicar con la misma imagen: no sube, la ficha se actualiza');
  falso.limpiarRegistro();
  const pm2 = await pw.publicarMazo({ supabase, cfg, fila: fila('toy'), buf: img2 });
  ok(pm2.previewUrl !== pm.previewUrl && pm2.subido, 'imagen distinta: dirección nueva');
  igual([(await cacheDe(pm2.previewUrl)).cache, (await cacheDe(pm.previewUrl)).status], [UN_ANIO, 400], 'la nueva responde con caché; la vieja se borró');
  {
    const a = pos(falso, (x) => x.op === 'subir');
    const b = pos(falso, (x) => x.op === 'tabla');
    const c = pos(falso, (x) => x.op === 'borrar');
    ok(a < b && b < c, 'orden: subir → ficha → borrar');
  }
  // G3: mazo publicado a la vieja + ficha con imagen de otro lado.
  const viejaUrl = falso.ponerArchivo('mazos-busca2', 'edicion-vieja.png', img1, 'image/png');
  falso.ponerFila('mazos_busca2', fila('edicion-vieja', { preview_path: viejaUrl, orden: 2 }));
  falso.ponerFila('mazos_busca2', fila('mundialista', { preview_path: '/dobble-mazos/mundialista.preview.png', orden: 1 }));
  const filas = await supabase.listMazosBusca2(cfg);
  igual(filas.map((f) => f.id), ['toy', 'mundialista', 'edicion-vieja'], 'la lista trae los 3 mazos');
  igual(pw.mazosSinCache(cfg, filas), 1, 'solo 1 quedó a la vieja (la de otro lado y la nueva no cuentan)');
  falso.limpiarRegistro();
  const rn = await pw.renovarMazos({ supabase, cfg });
  igual([rn.total, rn.renovadas, rn.yaEstaban, rn.ajenas, rn.errores, rn.sinCacheLargo], [3, 1, 1, 1, [], []], 'arreglar: 1 renovada, 1 ya estaba, 1 ajena');
  const nuevaUrl = falso.tablas.mazos_busca2.get('edicion-vieja').preview_path;
  ok(/\/edicion-vieja-[0-9a-f]{12}\.png$/.test(nuevaUrl), 'la ficha pasa a la dirección nueva');
  igual([(await cacheDe(nuevaUrl)).cache, (await cacheDe(viejaUrl)).status], [UN_ANIO, 400], 'responde con caché de un año; la vieja se borró');
  ok(Buffer.compare(falso.objetos.get(`mazos-busca2/${nuevaUrl.split('/').pop()}`).buf, img1) === 0, 'es la misma imagen, byte por byte');
  igual(falso.tablas.mazos_busca2.get('mundialista').preview_path, '/dobble-mazos/mundialista.preview.png', 'la ficha con imagen de otro lado no se toca');
  {
    const a = pos(falso, (x) => x.op === 'subir');
    const b = pos(falso, (x) => x.op === 'tabla' && x.id === 'edicion-vieja');
    const c = pos(falso, (x) => x.op === 'borrar');
    ok(a < b && b < c, 'orden: subir → ficha → borrar');
  }
  igual(pw.mazosSinCache(cfg, await supabase.listMazosBusca2(cfg)), 0, 'ya no queda ninguna a la vieja');
  igual((await pw.renovarMazos({ supabase, cfg })).renovadas, 0, 'arreglar de nuevo no hace nada');
  // G4: publicar encima de una ficha con imagen ajena no intenta borrar lo ajeno.
  falso.limpiarRegistro();
  await pw.publicarMazo({ supabase, cfg, fila: fila('mundialista'), buf: img2 });
  igual(borrados(falso), [], 'publicar sobre una ficha con imagen de otro lado: no borra nada ajeno');
  // G5: borrar un mazo: primero la ficha, después la imagen.
  falso.limpiarRegistro();
  const urlToy = falso.tablas.mazos_busca2.get('toy').preview_path;
  await pw.borrarMazo({ supabase, cfg, id: 'toy' });
  ok(!falso.tablas.mazos_busca2.has('toy') && (await cacheDe(urlToy)).status === 400, 'borrar mazo: se va la ficha y su imagen');
  ok(pos(falso, (x) => x.op === 'tabla-borrar') < pos(falso, (x) => x.op === 'borrar'), 'orden: ficha → imagen');
  igual(falso.roturas, [], 'en todo el recorrido de mazos, ninguna ficha nombró una imagen que no existe');

  // ---------------------------------------------------------------- H
  console.log('\nH) Piezas sueltas');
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
  igual(supabase.CACHE_UN_ANIO, 31536000, 'un año = 31.536.000 segundos');
  // Subir sin pedir caché no manda la cabecera (queda "no-cache", como antes).
  falso.limpiarRegistro();
  await supabase.uploadPublicObject(cfg, 'mazos-busca2', 'suelta.png', img1, 'image/png');
  igual(subidas(falso).map((s) => s.cacheControl), [null], 'uploadPublicObject sin cacheSegundos no manda cache-control');
  const info = await supabase.publicObjectInfo(cfg, 'mazos-busca2', 'suelta.png');
  igual([info.existe, info.status, info.cacheControl, info.maxAge], [true, 206, 'no-cache', 0], 'publicObjectInfo: existe, sin caché');
  const info2 = await supabase.publicObjectInfo(cfg, 'mazos-busca2', 'no-existe.png');
  igual([info2.existe, info2.status], [false, 400], 'publicObjectInfo: lo que no existe contesta 400');
  // Sin la clave, el Supabase de mentira rechaza escribir (como el de verdad).
  let sinClave = null;
  try { await supabase.uploadPublicObject({ ...cfg, serviceKey: 'otra' }, 'mazos-busca2', 'x.png', img1, 'image/png', { cacheSegundos: 60 }); } catch (e) { sinClave = e; }
  ok(!!sinClave && /401/.test(sinClave.message), 'subir con otra clave se rechaza (401)');
  ok(!falso.registro.some((x) => x.op === 'desconocido'), 'no se pidió nada que el Supabase de mentira no conozca');

  // ---------------------------------------------------------------- I
  console.log('\nI) Publicado en la web pero no en el catálogo de esta PC');
  const cat3 = armarCatalogo();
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
  igual(r.soloEnLaWeb, [{ tipo: 'modelo', nombre: '86' }, { tipo: 'tipografía', nombre: 'Pacifico' }], 'avisa qué está en la web y no en esta PC');
  igual([r.errores, r.fuentesErrores, r.sinCacheLargo], [[], [], []], 'sin errores');
  igual([r.archivosSubidos, r.archivosSinCambios, r.archivosBorrados], [3, 7, 3], '3 renovados (2 artes + 1 tipografía), 7 de esta PC sin cambios, 3 viejos borrados');
  igual([r.total, r.publicados, r.fuentesPublicadas], [2, 2, 2], 'los contadores de modelos y tipografías son los de esta PC');
  const hz = falso.tablas.modelos_rotulos.get('rot_z');
  ok(/\/rot_z\/grande-[0-9a-f]{12}\.png$/.test(hz.sizes.grande.arte_url) && /\/rot_z\/chico-[0-9a-f]{12}\.jpg$/.test(hz.sizes.chico.arte_url), 'sus direcciones pasan a tener huella (misma extensión)');
  igual(hz.sizes.intermedio.arte_url, 'https://otra-web.example/intermedio.png', 'una dirección de otra web no se toca');
  igual(sinUrl(hz), sinUrl(filaHuerfana), 'de la fila solo cambian las direcciones');
  igual([(await cacheDe(hz.sizes.grande.arte_url)).cache, (await cacheDe(hz.sizes.chico.arte_url)).cache], [UN_ANIO, UN_ANIO], 'responden con caché de un año');
  ok(Buffer.compare(falso.objetos.get(`rotulos-modelos/rot_z/${hz.sizes.grande.arte_url.split('/').pop()}`).buf, bytesHuerfano.grande) === 0, 'es el mismo archivo, byte por byte');
  igual(subidas(falso).filter((s) => s.ruta.startsWith('rot_z/')).map((s) => [s.contentType, s.cacheControl]).sort(), [['image/jpeg', UN_ANIO], ['image/png', UN_ANIO]], 'suben con su tipo y con caché');
  ok(!falso.objetos.has('rotulos-modelos/rot_z/grande.png') && !falso.objetos.has('rotulos-modelos/rot_z/chico.jpg'), 'los viejos se borran');
  {
    const a = Math.max(...falso.registro.map((x, i) => (x.op === 'subir' && x.ruta.startsWith('rot_z/') ? i : -1)));
    const b = pos(falso, (x) => x.op === 'tabla' && x.id === 'rot_z');
    const c = pos(falso, (x) => x.op === 'borrar' && x.rutas.some((p) => p.startsWith('rot_z/')));
    ok(a >= 0 && a < b && b < c, 'orden: subir → tabla → borrar');
    igual(Object.keys(falso.registro[b].fila), ['sizes'], 'a la tabla solo se le manda `sizes`');
  }
  const fz = falso.tablas.tipografias_rotulos.get('font_z');
  ok(/\/font_z-[0-9a-f]{12}\.ttf$/.test(fz.archivo_url) && (await cacheDe(fz.archivo_url)).cache === UN_ANIO, 'la tipografía también: dirección nueva y caché de un año');
  igual([fz.familia, fz.ext, fz.orden, fz.activo], ['Pacifico', 'ttf', 3, true], 'y el resto de su fila igual');
  ok(!falso.objetos.has('rotulos-fuentes/font_z.ttf'), 'su archivo viejo se borra');
  igual(falso.roturas, [], 'sin roturas');
  // De nuevo: ya están al día.
  falso.limpiarRegistro();
  r = await publicar(cat3);
  igual([r.archivosSubidos, r.archivosSinCambios, r.archivosBorrados, subidas(falso).length], [0, 10, 0, 0], 'publicar otra vez: no sube nada (10 sin cambios)');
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
  ok(falso.objetos.has('rotulos-modelos/rot_w/grande.png') && borrados(falso).length === 0, 'y su archivo viejo no se borra');
  igual(falso.roturas, [], 'sin roturas');
  r = await publicar(cat3);
  ok(r.errores.length === 0 && /rot_w\/grande-[0-9a-f]{12}\.png$/.test(falso.tablas.modelos_rotulos.get('rot_w').sizes.grande.arte_url), 'la próxima publicación lo deja bien');
  igual(falso.archivosDe('rotulos-modelos').filter((n) => !/-[0-9a-f]{12}\./.test(n)), [], 'no queda ningún arte con nombre viejo');
  ok(!falso.registro.some((x) => x.op === 'desconocido'), 'no se pidió nada que el Supabase de mentira no conozca');

  await falso.cerrar();
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${pass} OK, ${fail} fallas`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
