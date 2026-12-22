const { app } = require('electron');
const path = require('node:path');
const { leerJson, escribirJson, borrarJson } = require('./json-safe.cjs');

// Persistencia de la lista de tabs abiertas. UN solo archivo
// userData/open-tabs.json con la lista completa + activeTabId. El state del
// editor (images / assignments / minPages) NO vive aca — ya esta cubierto por
// work-states-store.cjs, indexado por el template id sintetico (tabtpl_<tab>).
//
// Al reabrir la app, restoramos la lista de tabs, y useLayoutEditor se ocupa
// de hidratar el state del editor cuando el usuario switchea a cada tab.
//
// Formato:
//   {
//     version: 1,
//     activeTabId: 'tab_xxx',
//     tabs: [
//       { id, name, jobId, isDirty, viewingFace, currentPage, customPaper,
//         template: {...} }
//     ],
//     savedAt: ISO
//   }

const FILENAME = 'open-tabs.json';

function getFilePath() {
  return path.join(app.getPath('userData'), FILENAME);
}

// Escritura atomica + .bak (json-safe.cjs, auditoria M4.7). Si open-tabs.json
// se rompe, se reabren las pestañas de la copia .bak; si tampoco hay copia
// buena se arranca sin pestañas, pero el archivo roto se aparta antes de que
// el proximo guardado (la lista vacia) lo pise.
const esLista = (p) => !!p && typeof p === 'object' && !Array.isArray(p);

function load() {
  const r = leerJson(getFilePath(), { validar: esLista, etiqueta: 'open-tabs' });
  return r.estado === 'ok' || r.estado === 'bak' ? r.datos : null;
}

function save(payload) {
  const body = {
    version: 1,
    ...payload,
    savedAt: new Date().toISOString(),
  };
  escribirJson(getFilePath(), body, { etiqueta: 'open-tabs' });
  return { ok: true };
}

function clear() {
  borrarJson(getFilePath());
  return { ok: true };
}

module.exports = { load, save, clear };
