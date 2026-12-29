const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const rotulosConfig = require('./rotulos-config-store.cjs');
const { leerJson, escribirJson } = require('./json-safe.cjs');
const { ordenarPorIds } = require('./rotulos-carpeta.cjs');
const { anotarEnLista } = require('./rotulos-modelo.cjs');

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
function readArray(file) {
  const r = leerJson(file, { validar: Array.isArray, etiqueta: 'rotulos-store' });
  return r.estado === 'ok' || r.estado === 'bak' ? r.datos : [];
}

// Cómo está la lista: 'ok' | 'bak' (dañada: se lee la copia anterior, que puede estar
// atrasada) | 'nada' | 'roto'.
const estadoDe = (file) => leerJson(file, { validar: Array.isArray, etiqueta: 'rotulos-store' }).estado;
const estadoFonts = () => estadoDe(fontsIndexPath());
const estadoModels = () => estadoDe(modelsIndexPath());

// Para SACAR algo hay que haber leído la lista: con la red caída se lee vacía, y
// escribirla encima borraría todo.
function leerParaSacar(file) {
  const r = leerJson(file, { validar: Array.isArray, etiqueta: 'rotulos-store' });
  if (r.estado !== 'ok' && r.estado !== 'bak') throw new Error(`no se pudo leer la lista (${path.dirname(file)}): revisá que la carpeta esté a mano`);
  return r.datos;
}
function sacar(file, id) {
  writeArray(file, leerParaSacar(file).filter((x) => x.id !== id));
  if (leerParaSacar(file).some((x) => x.id === id)) throw new Error('sigue en la lista después de borrarla');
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
  const all = readArray(fontsIndexPath());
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
  const all = readArray(modelsIndexPath());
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
  const all = readArray(modelsIndexPath());
  const ordenados = ordenarPorIds(all, ids);
  writeArray(modelsIndexPath(), ordenados);
  return { ok: true, total: ordenados.length };
}

// Anota datos en tamaños de modelos sin tocar sus archivos (la marca por tamaño,
// lo que se sabe de la detección, un recuadro traído de un respaldo). Una sola
// escritura del índice. → { ok, tocados }
function anotarModelos(cambios) {
  const { lista, tocados } = anotarEnLista(readArray(modelsIndexPath()), cambios);
  if (tocados > 0) writeArray(modelsIndexPath(), lista);
  return { ok: true, tocados };
}

// Reemplaza la lista entera de modelos (al restaurar un respaldo).
function reemplazarModelos(lista) {
  writeArray(modelsIndexPath(), lista);
}

module.exports = {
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
