// Ventana de elegir archivos para CARGAR trabajo (fotos, PDF, HEIC, etc.),
// abierta desde el main para poder darle carpeta inicial (ver
// ultimas-carpetas.cjs). Las <input type="file"> de la pantalla no aceptan
// carpeta inicial: la pantalla intercepta su clic, pide la ventana aca
// (files:pick) y arma objetos File iguales a los de siempre, leyendo los bytes
// de a UN archivo por pedido (files:read) para no mandar 50 fotos de 10 MB en
// un solo mensaje.
//
// Solo se pueden leer archivos que el operador acaba de elegir en esta ventana.
//
// No depende de electron: dialog y carpetas se reciben de afuera.

const path = require('node:path');
const fs = require('node:fs');

// Tipo MIME por extension, el mismo que pone Chromium en Windows a los File de
// una <input type="file"> (sus tablas fijas). Lo que no esta va vacio, igual
// que Chromium cuando Windows no conoce la extension.
const MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', jfif: 'image/jpeg', pjpeg: 'image/jpeg', pjp: 'image/jpeg',
  png: 'image/png', apng: 'image/apng', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', ico: 'image/x-icon',
  svg: 'image/svg+xml', svgz: 'image/svg+xml',
  heic: 'image/heic', heif: 'image/heif',
  pdf: 'application/pdf',
  txt: 'text/plain', text: 'text/plain', json: 'application/json',
  ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2',
};

function mimeDeNombre(nombre) {
  const ext = path.extname(String(nombre || '')).slice(1).toLowerCase();
  return MIME[ext] || '';
}

// Filtros que manda la pantalla → filtros de la ventana de Windows. Se limpian
// (solo nombre + extensiones alfanumericas o '*') y siempre queda "Todos los
// archivos" al final, como en la ventana de Chromium.
function limpiarFiltros(filtros) {
  const out = [];
  for (const f of Array.isArray(filtros) ? filtros : []) {
    const exts = (Array.isArray(f?.extensions) ? f.extensions : [])
      .map((e) => String(e).trim().toLowerCase().replace(/^\./, ''))
      .filter((e) => e === '*' || /^[a-z0-9]{1,10}$/.test(e));
    if (!exts.length || exts.includes('*')) continue;
    out.push({ name: String(f?.name || 'Archivos').slice(0, 80), extensions: [...new Set(exts)] });
  }
  out.push({ name: 'Todos los archivos', extensions: ['*'] });
  return out;
}

/**
 * @param {object} op
 * @param {object} op.carpetas  crearUltimasCarpetas(...)
 * @param {object} op.dialog    dialog de electron (o uno falso en las pruebas)
 */
function crearElegirArchivos({ carpetas, dialog }) {
  // Rutas que el operador eligio y todavia no se leyeron.
  const permitidas = new Set();

  async function elegir(win, { kind = 'cargar', filtros, multiple = false, titulo } = {}) {
    const properties = ['openFile'];
    if (multiple) properties.push('multiSelections');
    const opciones = { properties, filters: limpiarFiltros(filtros) };
    if (titulo) opciones.title = String(titulo).slice(0, 200);
    const r = await carpetas.abrir(dialog, win, kind, opciones);
    if (!r || r.canceled || !Array.isArray(r.filePaths) || !r.filePaths.length) return { canceled: true };
    const archivos = [];
    for (const ruta of r.filePaths) {
      let st = null;
      try { st = await fs.promises.stat(ruta); } catch (_) { /* se informa al leerlo */ }
      permitidas.add(ruta);
      archivos.push({
        path: ruta,
        name: path.basename(ruta),
        type: mimeDeNombre(ruta),
        size: st ? st.size : 0,
        lastModified: st ? Math.floor(st.mtimeMs) : Date.now(),
      });
    }
    return { ok: true, archivos };
  }

  async function leer(ruta) {
    if (!permitidas.has(ruta)) throw new Error('Ese archivo no se eligió en la ventana.');
    permitidas.delete(ruta);
    return fs.promises.readFile(ruta);
  }

  return { elegir, leer };
}

module.exports = { crearElegirArchivos, mimeDeNombre, limpiarFiltros };
