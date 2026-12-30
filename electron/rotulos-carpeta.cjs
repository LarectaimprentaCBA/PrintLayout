// "Cargar carpeta" de Rótulos escolares: leer una carpeta con las imágenes de
// muchos modelos y armar el catálogo de una vez (12/2026: Mariano tenía 91
// modelos × 3 tamaños para cargar a mano).
//
// Los archivos se llaman  <número> <tamaño>  — "1 grande.png", "12-mediano.png",
// "07_chico.jpg". El número es el del modelo; el tamaño es grande, mediano
// (o medio / intermedio) o chico.
//
// Acá va solo lo de disco, sin electron (se prueba con node): listar la carpeta,
// leer una imagen de las listadas, la copia de resguardo del catálogo antes de
// reemplazarlo y el orden de los modelos. Buscar el recuadro del nombre es cosa
// de la pantalla (src/rotulos/detectarRecuadro.js).

const fs = require('node:fs');
const path = require('node:path');
const { leerJson } = require('./json-safe.cjs');
const { nombresDe, ponerNombre } = require('./rotulos-modelo.cjs');

const TAMANOS = {
  grande: 'grande',
  gde: 'grande',
  medio: 'intermedio',
  mediano: 'intermedio',
  mediana: 'intermedio',
  intermedio: 'intermedio',
  chico: 'chico',
  chica: 'chico',
};
const EXTENSIONES = new Set(['.png', '.jpg', '.jpeg']);
const TOPE_ARCHIVOS = 6000; // una carpeta equivocada (todo el disco) no cuelga la app

// "12-mediano.png" → { numero: '12', tamano: 'intermedio', ext: 'png' }, o null
// si el nombre no es de un rótulo.
function leerNombre(nombreArchivo) {
  const p = path.parse(String(nombreArchivo || ''));
  const ext = p.ext.toLowerCase();
  if (!EXTENSIONES.has(ext)) return null;
  const m = /^\s*(\d{1,6})\s*[-_. ]*\s*([a-z]+)\s*$/i.exec(p.name);
  if (!m) return null;
  const tamano = TAMANOS[m[2].toLowerCase()];
  if (!tamano) return null;
  return { numero: String(parseInt(m[1], 10)), tamano, ext: ext === '.png' ? 'png' : 'jpg' };
}

// Lista las imágenes de la carpeta y de sus subcarpetas directas, agrupadas por
// modelo y ordenadas por número.
//   → { carpeta, modelos: [{ numero, archivos: { grande: { rel, nombre, bytes, ext }, ... } }],
//       ignorados: [{ nombre, motivo }] }
// `rel` es la ruta relativa a la carpeta, con "/" (la que después se pide leer).
function listarCarpeta(dir) {
  const carpeta = path.resolve(String(dir || ''));
  const st = fs.statSync(carpeta);
  if (!st.isDirectory()) throw new Error('No es una carpeta.');
  const archivos = [];
  const juntar = (sub) => {
    for (const e of fs.readdirSync(path.join(carpeta, sub), { withFileTypes: true })) {
      if (archivos.length >= TOPE_ARCHIVOS) return;
      if (e.isFile()) archivos.push(sub ? `${sub}/${e.name}` : e.name);
    }
  };
  juntar('');
  for (const e of fs.readdirSync(carpeta, { withFileTypes: true })) {
    if (e.isDirectory() && !e.name.startsWith('.')) {
      try { juntar(e.name); } catch (_) { /* subcarpeta que no se puede leer: se saltea */ }
    }
  }
  archivos.sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));

  const porNumero = new Map();
  const ignorados = [];
  for (const rel of archivos) {
    const nombre = path.posix.basename(rel);
    const esImagen = EXTENSIONES.has(path.extname(nombre).toLowerCase());
    const leido = leerNombre(nombre);
    if (!leido) {
      // Lo que no es imagen (un .pdf, un .txt) no se nombra: no es ruido útil.
      if (esImagen) ignorados.push({ nombre: rel, motivo: 'el nombre no dice número y tamaño (ej: "12 grande")' });
      continue;
    }
    if (!porNumero.has(leido.numero)) porNumero.set(leido.numero, { numero: leido.numero, archivos: {} });
    const modelo = porNumero.get(leido.numero);
    if (modelo.archivos[leido.tamano]) {
      ignorados.push({ nombre: rel, motivo: `repetido: ya está "${modelo.archivos[leido.tamano].nombre}" para ese modelo y tamaño` });
      continue;
    }
    let bytes = 0;
    try { bytes = fs.statSync(path.join(carpeta, rel)).size; } catch (_) { /* se verá al leerlo */ }
    modelo.archivos[leido.tamano] = { rel, nombre, bytes, ext: leido.ext };
  }
  const modelos = [...porNumero.values()].sort((a, b) => Number(a.numero) - Number(b.numero));
  return { carpeta, modelos, ignorados };
}

// Las rutas relativas que se pueden pedir leer después de listar (solo esas).
function rutasListadas(listado) {
  const s = new Set();
  for (const m of listado?.modelos || []) for (const a of Object.values(m.archivos || {})) s.add(a.rel);
  return s;
}

// Lee UNA imagen de las listadas, como dataURL. Lo que no salió del listado no
// se lee (la pantalla no puede pedir un archivo cualquiera del disco).
function leerImagen(carpeta, permitidas, rel) {
  if (!carpeta || !permitidas || !permitidas.has(rel)) throw new Error('Esa imagen no es de la carpeta elegida.');
  const base = path.resolve(carpeta);
  const ruta = path.resolve(base, rel);
  if (!ruta.startsWith(base + path.sep)) throw new Error('Esa imagen no es de la carpeta elegida.');
  const buf = fs.readFileSync(ruta);
  const ext = path.extname(ruta).toLowerCase() === '.png' ? 'png' : 'jpg';
  return { dataUrl: `data:image/${ext === 'png' ? 'png' : 'jpeg'};base64,${buf.toString('base64')}`, ext, bytes: buf.length };
}

function sello(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// Copia de resguardo de los MODELOS del catálogo (índice + carpeta de artes)
// antes de reemplazarlos: <catálogo>/respaldos/modelos-<fecha>-<hora>/.
// → { carpeta, modelos } o null si no había nada que resguardar.
// Si la copia falla tira error: quien llama NO sigue (no se pisa nada sin copia).
function respaldarModelos(rotulosDir, ahora = new Date()) {
  const indice = path.join(rotulosDir, 'models-index.json');
  if (!fs.existsSync(indice)) return null;
  let cuantos = 0;
  try {
    const lista = JSON.parse(fs.readFileSync(indice, 'utf8'));
    cuantos = Array.isArray(lista) ? lista.length : 0;
  } catch (_) { /* un índice roto se resguarda igual, tal cual */ }
  const artes = path.join(rotulosDir, 'models');
  if (cuantos === 0 && !fs.existsSync(artes)) return null;
  let destino = path.join(rotulosDir, 'respaldos', `modelos-${sello(ahora)}`);
  for (let i = 2; fs.existsSync(destino); i++) destino = path.join(rotulosDir, 'respaldos', `modelos-${sello(ahora)}-${i}`);
  fs.mkdirSync(destino, { recursive: true });
  fs.copyFileSync(indice, path.join(destino, 'models-index.json'));
  if (fs.existsSync(artes)) fs.cpSync(artes, path.join(destino, 'models'), { recursive: true });
  // Comprobar que la copia quedó: el índice igual, byte por byte.
  if (!fs.readFileSync(indice).equals(fs.readFileSync(path.join(destino, 'models-index.json')))) {
    throw new Error('la copia de resguardo no quedó igual al original');
  }
  return { carpeta: destino, modelos: cuantos };
}

// Copia SOLO del índice de modelos (sin los artes), para antes de anotarle algo
// que cambia cómo se imprime (un recuadro traído de un respaldo, la marca por
// tamaño): <catálogo>/respaldos/indice-<fecha>-<hora>.json. → ruta, o null si
// no había índice.
// `tipo` = 'nombres' cuando es antes de importar nombres y categorías.
function respaldarIndice(rotulosDir, ahora = new Date(), tipo = 'indice') {
  const indice = path.join(rotulosDir, 'models-index.json');
  if (!fs.existsSync(indice)) return null;
  const dir = path.join(rotulosDir, 'respaldos');
  fs.mkdirSync(dir, { recursive: true });
  let destino = path.join(dir, `${tipo}-${sello(ahora)}.json`);
  for (let i = 2; fs.existsSync(destino); i++) destino = path.join(dir, `${tipo}-${sello(ahora)}-${i}.json`);
  fs.copyFileSync(indice, destino);
  if (!fs.readFileSync(indice).equals(fs.readFileSync(destino))) throw new Error('la copia del índice no quedó igual al original');
  return destino;
}

// ---- Los respaldos, para volver a ponerlos ----
const FORMA_RESPALDO = /^modelos-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-\d+)?$/;

// Las copias SOLO de la lista (respaldarIndice): se guardan antes de que el
// programa anote algo que cambia cómo se imprime.
// Las que empiezan con "nombres" son de antes de importar nombres y categorías: de
// ésas vuelven sólo los nombres, las categorías y las palabras (restaurarNombres).
const FORMA_COPIA_LISTA = /^(?:indice|nombres)-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-\d+)?\.json$/;
const esCopiaDeLista = (nombre) => FORMA_COPIA_LISTA.test(String(nombre || ''));
const esCopiaDeNombres = (nombre) => esCopiaDeLista(nombre) && /^nombres-/.test(String(nombre));

// La carpeta de un respaldo, comprobando que el nombre sea de un respaldo y que
// esté adentro de <catálogo>/respaldos (la pantalla no puede pedir otra carpeta).
function carpetaDeRespaldo(rotulosDir, nombre) {
  const n = String(nombre || '');
  if (!FORMA_RESPALDO.test(n)) throw new Error('Ese no es un respaldo de modelos.');
  const base = path.resolve(rotulosDir, 'respaldos');
  const dir = path.resolve(base, n);
  if (path.dirname(dir) !== base) throw new Error('Ese no es un respaldo de modelos.');
  return dir;
}

// El índice de un respaldo. Tira error si no está o está dañado.
function leerIndiceDeRespaldo(dir) {
  let lista;
  try { lista = JSON.parse(fs.readFileSync(path.join(dir, 'models-index.json'), 'utf8')); } catch (_) { lista = null; }
  if (!Array.isArray(lista)) throw new Error('Ese respaldo está dañado: no se puede leer su lista de modelos.');
  return lista;
}

// Los modelos de una copia de la lista.
function leerCopiaDeLista(ruta) {
  let lista;
  try { lista = JSON.parse(fs.readFileSync(ruta, 'utf8')); } catch (_) { lista = null; }
  if (!Array.isArray(lista)) throw new Error('Esa copia está dañada: no se puede leer su lista de modelos.');
  return lista;
}

// Los respaldos que hay, del más nuevo al más viejo.
// → [{ nombre, fecha: 'AAAA-MM-DDTHH:MM:SS' (hora de esta PC), modelos, soloLista? }]
// soloLista = copia de la lista, sin los dibujos.
// (modelos = null si su lista no se puede leer: se muestra, pero no se puede restaurar)
function listarRespaldos(rotulosDir) {
  const base = path.join(rotulosDir, 'respaldos');
  let nombres = [];
  let copias = [];
  try {
    const hay = fs.readdirSync(base, { withFileTypes: true });
    nombres = hay.filter((e) => e.isDirectory()).map((e) => e.name);
    copias = hay.filter((e) => e.isFile() && esCopiaDeLista(e.name)).map((e) => e.name);
  } catch (_) { return []; }
  const out = [];
  for (const nombre of copias) {
    const m = FORMA_COPIA_LISTA.exec(nombre);
    let modelos = null;
    try { modelos = leerCopiaDeLista(path.join(base, nombre)).length; } catch (_) { modelos = null; }
    out.push({ nombre, fecha: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`, modelos, soloLista: true, ...(esCopiaDeNombres(nombre) ? { soloNombres: true } : {}) });
  }
  for (const nombre of nombres) {
    const m = FORMA_RESPALDO.exec(nombre);
    if (!m) continue;
    let modelos = null;
    try { modelos = leerIndiceDeRespaldo(path.join(base, nombre)).length; } catch (_) { modelos = null; }
    out.push({ nombre, fecha: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`, modelos });
  }
  // Las del mismo segundo llevan un número detrás (-2, -3 … -10): cuenta como número.
  const vuelta = (n) => Number(/-\d{6}-(\d+)(?:\.json)?$/.exec(n)?.[1] || 1);
  return out.sort((a, b) => (b.fecha.localeCompare(a.fecha)) || (vuelta(b.nombre) - vuelta(a.nombre)) || b.nombre.localeCompare(a.nombre));
}

// Los modelos de un respaldo (su índice), para comparar con el catálogo de hoy.
function leerRespaldo(rotulosDir, nombre) {
  if (esCopiaDeLista(nombre)) return leerCopiaDeLista(path.join(rotulosDir, 'respaldos', String(nombre)));
  return leerIndiceDeRespaldo(carpetaDeRespaldo(rotulosDir, nombre));
}

// La lista de hoy, para volver a una copia sobre ella. Si está dañada vale la anterior: de
// ahí se sale justamente volviendo a un respaldo.
function leerListaDeHoy(rotulosDir) {
  const r = leerJson(path.join(rotulosDir, 'models-index.json'), { validar: Array.isArray, etiqueta: 'rotulos-respaldos' });
  if (!r.datos) throw new Error(`No se pudo leer la lista de modelos de hoy (${rotulosDir}): no se cambió nada.`);
  return r.datos;
}

// Volver los nombres, las categorías y las palabras a como estaban antes de importarlos.
// No toca nada más, ni los modelos que no estaban en esa copia.
// → { modelos (los que cambiaron), copiaDeHoy, soloNombres: true }
function restaurarNombres(rotulosDir, nombre, { escribirIndice, ahora = new Date(), simular = false } = {}) {
  if (!esCopiaDeNombres(nombre)) throw new Error('Esa no es una copia de los nombres.');
  const deAntes = new Map(leerRespaldo(rotulosDir, nombre).filter((m) => m && m.id).map((m) => [m.id, m]));
  let modelos = 0;
  const nueva = leerListaDeHoy(rotulosDir).map((m) => {
    const v = deAntes.get(m?.id);
    if (!v || JSON.stringify(nombresDe(v)) === JSON.stringify(nombresDe(m))) return m;
    const n = { ...m };
    for (const [campo, valor] of Object.entries(nombresDe(v))) ponerNombre(n, campo, valor);
    modelos += 1;
    return n;
  });
  const res = { modelos, soloNombres: true };
  if (simular) return { ...res, copiaDeHoy: null };
  const copiaDeHoy = respaldarIndice(rotulosDir, ahora, 'nombres'); // tira error si no se pudo → no se sigue
  if (modelos > 0) escribirIndice(nueva);
  return { ...res, copiaDeHoy };
}

// Volver a poner una copia de la lista. No tiene los dibujos: vuelven el recuadro
// del nombre, la marca "el arte ya trae el recuadro" y lo anotado en "Para
// revisar" de los modelos que siguen estando. No agrega ni quita modelos, ni
// toca dibujos ni nombres. La marca queda escrita en cada tamaño: así la próxima
// medición no la vuelve a cambiar sola.
// Un tamaño cuyo dibujo cambió después de la copia NO se toca: el recuadro de antes
// caería sobre otro dibujo.
// `simular` = no escribe nada: sólo dice qué pasaría.
// → { modelos (los que cambiaron), quitados: 0, copiaDeHoy, soloLista: true,
//     vistos: [{ nombre, key }]  "Está bien así" posteriores que se pierden,
//     otroArte: [{ nombre, key }]  tamaños que no se tocan porque su dibujo cambió }
function restaurarCopiaDeLista(rotulosDir, nombre, { escribirIndice, ahora = new Date(), simular = false } = {}) {
  if (!esCopiaDeLista(nombre)) throw new Error('Esa no es una copia de la lista de modelos.');
  const deAntes = new Map(leerRespaldo(rotulosDir, nombre).filter((m) => m && m.id).map((m) => [m.id, m]));
  if (deAntes.size === 0) throw new Error('Esa copia no tiene ningún modelo: no hay nada para volver a poner.');
  const hoy = leerListaDeHoy(rotulosDir);
  const f = FORMA_COPIA_LISTA.exec(nombre);
  const finDeLaCopia = new Date(+f[1], f[2] - 1, +f[3], +f[4], +f[5], +f[6]).getTime() + 1000;
  // ¿El dibujo es el mismo que cuando se hizo la copia? Con huella se sabe. Las copias de
  // antes no la traen: ahí vale que el archivo no se haya escrito después de la copia.
  const mismoArte = (id, v, s) => {
    if (v.arteHuella || s.arteHuella) return v.arteHuella === s.arteHuella;
    if (v.arteFile !== s.arteFile || v.wPx !== s.wPx || v.hPx !== s.hPx) return false;
    try { return fs.statSync(path.join(rotulosDir, 'models', id, path.basename(s.arteFile))).mtimeMs <= finDeLaCopia; } catch (_) { return false; }
  };
  const vistos = [];
  const otroArte = [];
  const blancos = []; // "fondo obligatorio" de hoy que ese día no estaba
  let modelos = 0;
  const nueva = hoy.map((m) => {
    const viejo = deAntes.get(m?.id);
    if (!viejo) return m;
    const sizes = { ...(m.sizes || {}) };
    for (const [key, s] of Object.entries(sizes)) {
      const v = viejo.sizes?.[key];
      if (!s?.arteFile || !v?.textBox) continue;
      if (!mismoArte(m.id, v, s)) {
        // Queda exactamente como hoy, también si su marca salía de la del modelo.
        otroArte.push({ nombre: m.nombre, key });
        if (typeof s.arteIncluyeRecuadro !== 'boolean' && !!m.arteIncluyeRecuadro !== !!viejo.arteIncluyeRecuadro) sizes[key] = { ...s, arteIncluyeRecuadro: !!m.arteIncluyeRecuadro };
        continue;
      }
      if (s.deteccion?.visto && !v.deteccion?.visto) vistos.push({ nombre: m.nombre, key });
      const obligatorio = v.recuadroObligatorio === true;
      if (s.recuadroObligatorio === true && !obligatorio) blancos.push({ nombre: m.nombre, key });
      const { deteccion: _hoy, recuadroObligatorio: _blanco, recuadroCubre: _fondo, ...resto } = s;
      sizes[key] = {
        ...resto,
        textBox: v.textBox,
        arteIncluyeRecuadro: typeof v.arteIncluyeRecuadro === 'boolean' ? v.arteIncluyeRecuadro : !!viejo.arteIncluyeRecuadro,
        ...(obligatorio ? { recuadroObligatorio: true } : {}),
        ...(v.recuadroCubre ? { recuadroCubre: v.recuadroCubre } : {}),
        ...(v.deteccion ? { deteccion: v.deteccion } : {}),
      };
    }
    const queda = { ...m, sizes, arteIncluyeRecuadro: !!viejo.arteIncluyeRecuadro };
    if (JSON.stringify(queda) === JSON.stringify(m)) return m;
    modelos += 1;
    return { ...queda, updatedAt: ahora.toISOString() };
  });
  const res = { modelos, quitados: 0, soloLista: true, vistos, otroArte, blancos };
  if (simular) return { ...res, copiaDeHoy: null };
  const copiaDeHoy = respaldarIndice(rotulosDir, ahora); // tira error si no se pudo → no se sigue
  if (modelos > 0) escribirIndice(nueva);
  return { ...res, copiaDeHoy };
}

// Vuelve a poner un respaldo: el catálogo de modelos queda como estaba ese día.
//   1. Se comprueba que al respaldo no le falte ningún archivo (si falta, no se
//      toca nada).
//   2. Se hace una copia del catálogo de HOY (si falla, no se toca nada).
//   3. Se copian los artes del respaldo y, recién al final, se escribe la lista.
//   4. Se quitan las carpetas de los modelos que ya no están en la lista.
// `escribirIndice(lista)`: la escritura segura del catálogo (rotulos-store).
// → { modelos, quitados, copiaDeHoy }
function restaurarRespaldo(rotulosDir, nombre, { escribirIndice, ahora = new Date() } = {}) {
  const origen = carpetaDeRespaldo(rotulosDir, nombre);
  const lista = leerIndiceDeRespaldo(origen);
  if (lista.length === 0) throw new Error('Ese respaldo no tiene ningún modelo: el catálogo quedaría vacío. No se cambió nada.');
  const modelsDir = path.join(rotulosDir, 'models');
  const idSano = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]+$/.test(id);
  for (const m of lista) {
    if (!m || !idSano(m.id)) throw new Error('Ese respaldo está dañado: tiene un modelo sin identificar.');
    for (const s of Object.values(m.sizes || {})) {
      if (!s?.arteFile) continue;
      if (path.basename(s.arteFile) !== s.arteFile || !fs.existsSync(path.join(origen, 'models', m.id, s.arteFile))) {
        throw new Error(`A ese respaldo le falta un archivo (modelo «${m.nombre || m.id}», ${s.arteFile}). No se cambió nada.`);
      }
    }
  }

  // Los nombres y las categorías cargados después de ese respaldo no se pierden.
  let hoy = [];
  try { hoy = leerListaDeHoy(rotulosDir); } catch (_) { /* no hay nada para conservar */ }
  const nombresDeHoy = new Map(hoy.map((m) => [m?.id, nombresDe(m)]));
  const conNombres = (m) => {
    if (Object.values(nombresDe(m)).some(Boolean)) return m;
    const n = { ...m };
    for (const [campo, valor] of Object.entries(nombresDeHoy.get(m.id) || {})) ponerNombre(n, campo, valor);
    return n;
  };
  const copia = respaldarModelos(rotulosDir, ahora); // tira error si no se pudo → no se sigue
  try {
    fs.mkdirSync(modelsDir, { recursive: true });
    const nueva = [];
    for (const m of lista) {
      const desde = path.join(origen, 'models', m.id);
      const hasta = path.join(modelsDir, m.id);
      fs.mkdirSync(hasta, { recursive: true });
      const suyos = new Set();
      const sizes = {};
      for (const [key, s] of Object.entries(m.sizes || {})) {
        if (!s?.arteFile) { sizes[key] = s; continue; }
        fs.copyFileSync(path.join(desde, s.arteFile), path.join(hasta, s.arteFile));
        suyos.add(s.arteFile);
        sizes[key] = { ...s, artePath: path.join(hasta, s.arteFile) };
      }
      for (const f of fs.readdirSync(hasta)) {
        if (!suyos.has(f)) { try { fs.rmSync(path.join(hasta, f), { recursive: true, force: true }); } catch (_) { /* queda un archivo de más: no molesta */ } }
      }
      nueva.push(conNombres({ ...m, sizes }));
    }
    escribirIndice(nueva);
    // Las carpetas de los modelos que ya no están.
    const quedan = new Set(nueva.map((m) => m.id));
    let quitados = 0;
    for (const e of fs.readdirSync(modelsDir, { withFileTypes: true })) {
      if (!e.isDirectory() || quedan.has(e.name)) continue;
      try { fs.rmSync(path.join(modelsDir, e.name), { recursive: true, force: true }); quitados += 1; } catch (_) { /* queda la carpeta suelta: no molesta */ }
    }
    return { modelos: nueva.length, quitados, copiaDeHoy: copia?.carpeta || null };
  } catch (err) {
    const donde = copia?.carpeta ? ` El catálogo de hoy quedó copiado en ${copia.carpeta}: restaurá ese respaldo para volver a como estaba.` : '';
    throw new Error(`No se pudo terminar de restaurar (${err.message}).${donde}`);
  }
}

// Reordena una lista de modelos: primero los de `ids`, en ese orden; después el
// resto, como estaban. Un id que no está en la lista se ignora.
function ordenarPorIds(lista, ids) {
  const porId = new Map((lista || []).map((m) => [String(m.id), m]));
  const out = [];
  const puestos = new Set();
  for (const id of ids || []) {
    const k = String(id);
    if (porId.has(k) && !puestos.has(k)) { out.push(porId.get(k)); puestos.add(k); }
  }
  for (const m of lista || []) if (!puestos.has(String(m.id))) out.push(m);
  return out;
}

module.exports = {
  esCopiaDeNombres,
  restaurarNombres,
  leerNombre,
  listarCarpeta,
  rutasListadas,
  leerImagen,
  respaldarModelos,
  respaldarIndice,
  listarRespaldos,
  leerRespaldo,
  restaurarRespaldo,
  esCopiaDeLista,
  restaurarCopiaDeLista,
  ordenarPorIds,
};
