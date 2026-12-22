const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

// Persistencia del "trabajo en curso" por plantilla. Un archivo JSON por
// templateId, asi guardar uno no toca a los otros. NO se guarda el historial
// de undo/redo (es transient — se pierde al cerrar la app), solo el estado
// final: imagenes cargadas + asignaciones de celdas + minPages.
//
// Resguardos (auditoria G4.3): "no hay archivo" y "no se pudo leer" son cosas
// DISTINTAS. load() devuelve null solo si no hay nada guardado; si el archivo
// esta roto (o el disco falla) TIRA ERROR, asi la pantalla no toma la pestaña
// por vacia y no pisa el trabajo. Ademas cada guardado deja el anterior como
// <id>.json.bak, y un archivo roto se aparta como <id>.json.roto-<fecha> antes
// de escribir encima (nunca se tira sin dejar copia).

const { leerJson, escribirJson, borrarJson } = require('./json-safe.cjs');

const SUBDIR = 'work-states';

function getDir() {
  return path.join(app.getPath('userData'), SUBDIR);
}

function getFilePath(templateId) {
  // Sanitize: solo permitir caracteres safe (los ids son tpl_xxx, dyn_xxx).
  const safe = String(templateId).replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(getDir(), `${safe}.json`);
}

// Un trabajo valido es un objeto (no lista).
const esTrabajo = (p) => !!p && typeof p === 'object' && !Array.isArray(p);

function load(templateId) {
  const r = leerJson(getFilePath(templateId), { validar: esTrabajo, etiqueta: 'work-states' });
  if (r.estado === 'ok' || r.estado === 'bak') return r.datos;
  if (r.estado === 'nada') return null;
  throw new Error(`No se pudo leer el trabajo guardado (${templateId}): ${r.error?.message || r.error}`);
}

// Escritura atomica (tmp + rename) con el guardado anterior como .bak; si el
// principal se leyo roto, se aparta en vez de tirarlo al .bak (json-safe.cjs).
function save(templateId, state) {
  const payload = {
    ...state,
    savedAt: new Date().toISOString(),
  };
  escribirJson(getFilePath(templateId), payload, { etiqueta: 'work-states' });
  return { ok: true };
}

function remove(templateId) {
  borrarJson(getFilePath(templateId));
  return { ok: true };
}

function list() {
  const dir = getDir();
  if (!fs.existsSync(dir)) return [];
  try {
    // Un id cuenta si tiene principal o .bak (corte entre los dos renombres).
    // Los .tmp y los .roto-<fecha> no son pestañas.
    const ids = new Set();
    for (const name of fs.readdirSync(dir)) {
      if (name.endsWith('.json')) ids.add(name.slice(0, -5)); // quitar .json
      else if (name.endsWith('.json.bak')) ids.add(name.slice(0, -9));
    }
    return [...ids];
  } catch (err) {
    console.error('[work-states] failed to list:', err);
    return [];
  }
}

module.exports = { load, save, remove, list };
