// "Importar nombres y categorías" (contrato web §16.8), del lado de los archivos: abrir el
// CSV y las reglas compartidas con la pantalla (src/lib/nombresCsv.js, que va en el
// instalador por "build.files" de package.json). No depende de electron.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const TOPE = 5 * 1024 * 1024;
let reglas = null;
/** → el módulo src/lib/nombresCsv.js */
function cargarReglas() {
  reglas ||= import(pathToFileURL(path.join(__dirname, '..', 'src', 'lib', 'nombresCsv.js')).href)
    .catch((e) => { reglas = null; throw new Error(`no se pudieron cargar las reglas de la lista de nombres (${e.message})`); });
  return reglas;
}

/** El texto de un CSV: UTF-8, o el que guarda Excel en Windows si no lo es. */
function textoDe(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (_) { return new TextDecoder('windows-1252').decode(buf); }
}
function leerArchivo(ruta) {
  if (fs.statSync(ruta).size > TOPE) throw new Error('Ese archivo es demasiado grande para ser una lista de nombres.');
  return { archivo: path.basename(ruta), texto: textoDe(fs.readFileSync(ruta)) };
}

/** La ventana de elegir el CSV. → { canceled } | { archivo, texto } */
async function elegirArchivo({ ultimasCarpetas, dialog, ventana, clave }) {
  const r = await ultimasCarpetas.abrir(dialog, ventana, clave, {
    title: 'Lista de nombres y categorías (.csv)', properties: ['openFile'], filters: [{ name: 'Lista .csv', extensions: ['csv'] }],
  });
  if (r.canceled || !r.filePaths?.[0]) return { canceled: true };
  return leerArchivo(r.filePaths[0]);
}

module.exports = { cargarReglas, textoDe, leerArchivo, elegirArchivo };
