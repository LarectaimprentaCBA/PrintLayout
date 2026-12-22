const { app } = require('electron');
const path = require('node:path');
const { leerJson, escribirJson } = require('./json-safe.cjs');

const STORE_FILENAME = 'templates.json';

function getStorePath() {
  return path.join(app.getPath('userData'), STORE_FILENAME);
}

// Auditoria M4.7: antes un templates.json roto (corte de luz a mitad de una
// escritura) se leia como lista VACIA y la proxima guardada lo pisaba: se
// perdian todas las plantillas. Ahora se escribe atomico con copia .bak; si el
// principal esta roto se usa el .bak, y si tampoco hay copia buena la lista
// arranca vacia pero el archivo roto se APARTA (.roto-<fecha>) antes de
// escribir encima, asi se puede recuperar.
function readAll() {
  const r = leerJson(getStorePath(), { validar: Array.isArray, etiqueta: 'templates-store' });
  return r.estado === 'ok' || r.estado === 'bak' ? r.datos : [];
}

function writeAll(templates) {
  escribirJson(getStorePath(), templates, { espacios: 2, etiqueta: 'templates-store' });
}

function generateId() {
  return `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function list() {
  return readAll();
}

function save(template) {
  const all = readAll();
  const now = new Date().toISOString();

  if (template.id) {
    const idx = all.findIndex((t) => t.id === template.id);
    if (idx >= 0) {
      all[idx] = { ...all[idx], ...template, updatedAt: now };
      writeAll(all);
      return all[idx];
    }
    // Si vino con id pero no existe local, lo respetamos (caso de plantillas
    // pulleadas del repo de sync, cuyo id viene del manifest y debe persistir
    // para que futuros syncs encuentren la plantilla por id).
    const createdWithId = {
      ...template,
      createdAt: template.createdAt || now,
      updatedAt: now,
    };
    all.push(createdWithId);
    writeAll(all);
    return createdWithId;
  }

  const created = {
    ...template,
    id: generateId(),
    createdAt: now,
    updatedAt: now,
  };
  all.push(created);
  writeAll(all);
  return created;
}

// Reemplaza ENTERA la plantilla con ese id (o la agrega). A diferencia de save
// (que mezcla con lo que habia), un campo que la version nueva ya no trae no
// queda colgado de la vieja. Lo usa el sync al bajar la version compartida.
function replace(template) {
  const all = readAll();
  const now = new Date().toISOString();
  const idx = all.findIndex((t) => t.id === template.id);
  const next = {
    ...template,
    createdAt: (idx >= 0 ? all[idx].createdAt : null) || template.createdAt || now,
    updatedAt: now,
  };
  if (idx >= 0) all[idx] = next;
  else all.push(next);
  writeAll(all);
  return next;
}

function remove(id) {
  const all = readAll();
  const next = all.filter((t) => t.id !== id);
  writeAll(next);
  return { ok: true };
}

module.exports = { list, save, replace, remove };
