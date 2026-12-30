const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const rotulosConfig = require('./rotulos-config-store.cjs');
const { leerJson, escribirJson } = require('./json-safe.cjs');
const { ordenarPorIds } = require('./rotulos-carpeta.cjs');
const { anotarEnLista, nombresDe, ponerNombre } = require('./rotulos-modelo.cjs');

// Almacen local de "Rotulos escolares": dos catalogos (tipografias y modelos)
// bajo userData/rotulos/. Solo maneja el JSON; el copiado/borrado de archivos
// (fuentes y artes) lo hacen los handlers del main usando estas rutas.
//
//   userData/rotulos/
//     fonts-index.json          -> [{ id, familia, archivo, ext, addedAt }]
//     fonts/<id>.<ext>          -> archivo de fuente
//     models-index.json         -> [{ id, nombre, thumb, sizes:{...}, ... }]
//     models/<id>/<size>.<ext>  -> imagenes de arte por tamanio

// Base del catálogo. Si hay carpeta compartida configurada (UNC de red), se usa
// esa; si está vacía, la local userData/rotulos (back-compat). Se recalcula por
// llamada → cambiar la carpeta surte efecto sin reiniciar (la próxima IPC ya usa
// la base nueva). Todas las rutas (fonts/models/índices) derivan de acá.
function rotulosDir() {
  const shared = rotulosConfig.load().rotulosSharedDir;
  return shared ? shared : path.join(app.getPath('userData'), 'rotulos');
}
function fontsDir() {
  return path.join(rotulosDir(), 'fonts');
}
function modelsDir() {
  return path.join(rotulosDir(), 'models');
}
function modelDir(id) {
  return path.join(modelsDir(), id);
}
function fontsIndexPath() {
  return path.join(rotulosDir(), 'fonts-index.json');
}
function modelsIndexPath() {
  return path.join(rotulosDir(), 'models-index.json');
}

function ensureDirs() {
  fs.mkdirSync(fontsDir(), { recursive: true });
  fs.mkdirSync(modelsDir(), { recursive: true });
}

// Los indices (a veces en una carpeta de RED que comparten varias PC) se leen y
// escriben con el resguardo de json-safe.cjs: escritura atomica (.tmp + renombre)
// con copia .bak. Antes se escribian encima directo: un corte (de luz, de red, o
// otra PC leyendo a mitad) dejaba el indice a medias, se leia como lista VACIA y
// el proximo guardado borraba todas las tipografias / modelos de la lista. Ahora
// un indice roto se lee del .bak, y si no hay copia buena el roto se aparta
// (.roto-<fecha>) antes de escribir encima.
const pausa = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function leer(file) {
  const una = () => leerJson(file, { validar: Array.isArray, etiqueta: 'rotulos-store' });
  let r = una();
  // Mientras otra PC guarda, por un instante sólo está la copia: eso no es un daño.
  for (let i = 0; i < 5 && r.estado === 'bak'; i += 1) { pausa(80); r = una(); }
  return r;
}
function readArray(file) {
  const r = leer(file);
  return r.estado === 'ok' || r.estado === 'bak' ? r.datos : [];
}

// Cómo está la lista: 'ok' | 'bak' (dañada: se lee la copia anterior, que puede estar
// atrasada) | 'nada' | 'roto'.
const estadoDe = (file) => leer(file).estado;
const estadoFonts = () => estadoDe(fontsIndexPath());
const estadoModels = () => estadoDe(modelsIndexPath());

// Para CAMBIAR algo hay que haber leído la lista de verdad:
//   · con la red caída se lee vacía, y escribirla encima borraría todo;
//   · leída de la copia anterior puede faltarle lo último: no se escribe hasta que alguien
//     la revise y la dé por buena (darPorBuenas) o vuelva a un respaldo.
// Una carpeta que está y todavía no tiene lista es un catálogo nuevo → []
// (`tieneQueEstar`: para sacar o anotar algo, tampoco eso vale).
const NOMBRE_LISTA = { 'fonts-index.json': 'tipografías', 'models-index.json': 'modelos' };
function leerParaCambiar(file, { tieneQueEstar = false } = {}) {
  const r = leer(file);
  const que = NOMBRE_LISTA[path.basename(file)] || '';
  if (r.estado === 'ok') return r.datos;
  if (r.estado === 'bak') throw new Error(`La lista de ${que} está dañada y se está viendo la copia anterior: no se cambió nada. Primero revisala y confirmala (cartel rojo de «Rótulos escolares»), o volvé a un respaldo.`);
  const esNueva = r.estado === 'nada' && (!rotulosConfig.load().rotulosSharedDir || fs.existsSync(path.dirname(file)));
  if (esNueva && !tieneQueEstar) return [];
  throw new Error(`No se pudo leer la lista de ${que} (${path.dirname(file)}): revisá que la carpeta esté a mano. No se cambió nada.`);
}
const LISTAS = { modelos: modelsIndexPath, tipografías: fontsIndexPath };
// Tira el motivo si esa lista no se puede cambiar ahora (antes de tocar archivos).
const comprobarLista = (que) => { leerParaCambiar(LISTAS[que]()); };
// Las dos listas y cómo están, para la pantalla.
// → { modelos, tipografias, deCopia: ['modelos', ...], problemas: [texto] }
function listas() {
  const out = { modelos: [], tipografias: [], deCopia: [], problemas: [] };
  for (const [que, ruta] of Object.entries(LISTAS)) {
    const file = ruta(); const r = leer(file);
    if (r.datos) out[que === 'modelos' ? 'modelos' : 'tipografias'] = r.datos;
    if (r.estado === 'bak') out.deCopia.push(que);
    else if (r.estado !== 'ok') { try { leerParaCambiar(file); } catch (e) { out.problemas.push(e.message); } }
  }
  return out;
}
// Alguien las revisó: la copia pasa a ser la lista. La dañada queda aparte (.roto-<fecha>).
function darPorBuenas() {
  const hechas = [];
  for (const [que, ruta] of Object.entries(LISTAS)) {
    const r = leer(ruta());
    if (r.estado === 'bak') { writeArray(ruta(), r.datos); hechas.push(que); }
  }
  return hechas;
}
function sacar(file, id) {
  writeArray(file, leerParaCambiar(file, { tieneQueEstar: true }).filter((x) => x.id !== id));
  if (leerParaCambiar(file, { tieneQueEstar: true }).some((x) => x.id === id)) throw new Error('sigue en la lista después de borrarla');
  return { ok: true };
}

function writeArray(file, arr) {
  escribirJson(file, arr, { espacios: 2, etiqueta: 'rotulos-store' });
}

// Copia un indice (migrar el catalogo local a la carpeta compartida) con el
// mismo resguardo: si el destino ya tenia indice queda como .bak. Un indice de
// origen roto no se copia (tira error) para no llevar basura a la red.
// → cantidad de entradas copiadas, o null si el origen no existe.
function copiarIndice(src, dest) {
  const r = leerJson(src, { validar: Array.isArray, etiqueta: 'rotulos-store' });
  if (r.estado === 'nada') return null;
  if (r.estado === 'roto') throw new Error(`el índice ${path.basename(src)} de esta PC está dañado`);
  writeArray(dest, r.datos);
  return r.datos.length;
}

function generateId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// --- Tipografias ---

function listFonts() {
  return readArray(fontsIndexPath());
}

function addFont(entry) {
  const all = leerParaCambiar(fontsIndexPath());
  const created = {
    ...entry,
    id: entry.id || generateId('font'),
    addedAt: entry.addedAt || new Date().toISOString(),
  };
  all.push(created);
  writeArray(fontsIndexPath(), all);
  return created;
}

function removeFont(id) {
  return sacar(fontsIndexPath(), id);
}

// --- Modelos ---

function listModels() {
  return readArray(modelsIndexPath());
}

function saveModel(model) {
  const all = leerParaCambiar(modelsIndexPath());
  const now = new Date().toISOString();
  if (model.id) {
    const idx = all.findIndex((m) => m.id === model.id);
    if (idx >= 0) {
      all[idx] = { ...all[idx], ...model, updatedAt: now };
      writeArray(modelsIndexPath(), all);
      return all[idx];
    }
  }
  const created = {
    ...model,
    id: model.id || generateId('rot'),
    createdAt: now,
    updatedAt: now,
  };
  all.push(created);
  writeArray(modelsIndexPath(), all);
  return created;
}

function removeModel(id) {
  return sacar(modelsIndexPath(), id);
}

// Reordena el catálogo: primero los de `ids`, en ese orden ("Cargar carpeta"
// los deja por número); el resto queda después, como estaba. El orden del
// catálogo es el orden en que la web muestra los modelos.
function reorderModels(ids) {
  const all = leerParaCambiar(modelsIndexPath(), { tieneQueEstar: true });
  const ordenados = ordenarPorIds(all, ids);
  writeArray(modelsIndexPath(), ordenados);
  return { ok: true, total: ordenados.length };
}

// Anota datos en tamaños de modelos sin tocar sus archivos (la marca por tamaño,
// lo que se sabe de la detección, un recuadro traído de un respaldo). Una sola
// escritura del índice. → { ok, tocados }
function anotarModelos(cambios) {
  const { lista, tocados } = anotarEnLista(leerParaCambiar(modelsIndexPath(), { tieneQueEstar: true }), cambios);
  if (tocados > 0) writeArray(modelsIndexPath(), lista);
  return { ok: true, tocados };
}

// Nombre, categoría y palabras de búsqueda (contrato §16.8). `reglas` = src/lib/nombresCsv.js
// → { ok, tocados, vencidos: [número] }  (vencidos = los cambió otra PC: no se tocaron)
function nombrarModelos(cambios, reglas) {
  const lista = leerParaCambiar(modelsIndexPath(), { tieneQueEstar: true });
  const r = reglas.aplicarNombres(lista, cambios, { leer: nombresDe, poner: ponerNombre });
  if (r.tocados > 0) writeArray(modelsIndexPath(), lista);
  return { ok: true, tocados: r.tocados, vencidos: r.vencidos.map((m) => String(m.nombre || m.id)) };
}

// Reemplaza la lista entera de modelos (al restaurar un respaldo).
function reemplazarModelos(lista) {
  writeArray(modelsIndexPath(), lista);
}

module.exports = {
  listas,
  comprobarLista,
  darPorBuenas,
  nombrarModelos,
  estadoFonts,
  estadoModels,
  ensureDirs,
  rotulosDir,
  fontsDir,
  modelsDir,
  modelDir,
  generateId,
  copiarIndice,
  listFonts,
  addFont,
  removeFont,
  listModels,
  saveModel,
  removeModel,
  reorderModels,
  anotarModelos,
  reemplazarModelos,
};
