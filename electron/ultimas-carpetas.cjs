// Ultima carpeta de cada TIPO de ventana de elegir archivo (pedido de Mariano,
// 2026-12-23): antes ninguna ventana pasaba carpeta inicial, asi que todas
// compartian la "ultima carpeta" que recuerda Windows para la app. Mariano
// carga fotos desde Descargas y guarda trabajos en otra carpeta, casi al mismo
// tiempo, y tenia que ir buscando la ruta cada vez.
//
// Ahora cada tipo ("cargar", "abrir-trabajo", "guardar-trabajo",
// "exportar-pdf", "color-escaneo", ...) recuerda la suya, aparte:
//  - Se recuerda SOLO cuando el operador elige algo (cancelar no cambia nada).
//  - "Guardar como" de un trabajo que ya esta guardado abre en la carpeta de
//    ese archivo (archivoActual), con su nombre.
//  - Si la carpeta recordada ya no existe (pendrive sacado, red caida) la
//    ventana se abre sin carpeta inicial, como antes. La verificacion tiene un
//    tope corto de tiempo: una ruta de red caida no traba la ventana.
//  - Se guarda por PC en userData/ultimas-carpetas.json (json-safe: escritura
//    atomica + .bak). No se comparte entre PCs.
//
// No depende de electron: el archivo, el dialogo y la verificacion de carpeta
// se reciben de afuera (asi se prueba con node solo).

const path = require('node:path');
const fs = require('node:fs');
const { leerJson, escribirJson } = require('./json-safe.cjs');

const TOPE_VERIFICAR_MS = 800;
const KIND_OK = /^[a-z0-9-]{1,40}$/;

function kindValido(kind, porDefecto = 'cargar') {
  return typeof kind === 'string' && KIND_OK.test(kind) ? kind : porDefecto;
}

// true si `dir` es una carpeta que existe. Nunca tarda mas que `topeMs`: una
// unidad de red caida puede tardar decenas de segundos en contestar, y en ese
// caso se toma como "no existe" (la ventana abre sin carpeta inicial).
function existeCarpetaPronto(dir, topeMs = TOPE_VERIFICAR_MS) {
  if (!dir || typeof dir !== 'string') return Promise.resolve(false);
  return new Promise((resolve) => {
    let listo = false;
    const fin = (v) => { if (!listo) { listo = true; clearTimeout(t); resolve(v); } };
    const t = setTimeout(() => fin(false), topeMs);
    fs.promises.stat(dir).then((st) => fin(st.isDirectory()), () => fin(false));
  });
}

/**
 * @param {object} op
 * @param {() => string} op.archivo  ruta del JSON (funcion: userData se resuelve tarde)
 * @param {(dir:string) => Promise<boolean>} [op.existeCarpeta]
 */
function crearUltimasCarpetas({ archivo, existeCarpeta = existeCarpetaPronto } = {}) {
  let carpetas = null;

  function cargar() {
    if (carpetas) return carpetas;
    carpetas = {};
    try {
      const r = leerJson(archivo(), { etiqueta: 'ultimas-carpetas' });
      const datos = r && r.datos && r.datos.carpetas;
      if (datos && typeof datos === 'object') {
        for (const [k, v] of Object.entries(datos)) {
          if (KIND_OK.test(k) && typeof v === 'string' && v) carpetas[k] = v;
        }
      }
    } catch (err) {
      console.warn('[ultimas-carpetas] no se pudo leer:', err?.message || err);
    }
    return carpetas;
  }

  function ultima(kind) {
    return cargar()[kindValido(kind)] || null;
  }

  // Anota la carpeta de lo que se eligio. `ruta` es un archivo (se guarda su
  // carpeta) o, con esCarpeta, la carpeta misma (ventanas de elegir carpeta).
  function recordar(kind, ruta, { esCarpeta = false } = {}) {
    if (!ruta || typeof ruta !== 'string') return;
    const dir = esCarpeta ? ruta : path.dirname(ruta);
    const k = kindValido(kind);
    const c = cargar();
    if (c[k] === dir) return;
    c[k] = dir;
    try {
      escribirJson(archivo(), { carpetas: c }, { espacios: 2, etiqueta: 'ultimas-carpetas' });
    } catch (err) {
      // No poder anotarla no tiene que romper el guardado/la carga.
      console.warn('[ultimas-carpetas] no se pudo guardar:', err?.message || err);
    }
  }

  // Carpeta con la que abrir la ventana, o null (= sin carpeta inicial, como
  // antes). Primero la del archivo que ya esta guardado; si no, la ultima de
  // este tipo de ventana.
  async function carpetaInicial(kind, { archivoActual } = {}) {
    if (archivoActual && typeof archivoActual === 'string') {
      const dir = path.dirname(archivoActual);
      if (await existeCarpeta(dir)) return dir;
    }
    const dir = ultima(kind);
    if (dir && await existeCarpeta(dir)) return dir;
    return null;
  }

  // Valor de defaultPath para la ventana. Para guardar va carpeta + nombre; si
  // no hay carpeta, solo el nombre (como antes). Para abrir, solo la carpeta.
  async function defaultPath(kind, { nombre, archivoActual } = {}) {
    const dir = await carpetaInicial(kind, { archivoActual });
    if (nombre) return dir ? path.join(dir, nombre) : nombre;
    return dir || undefined;
  }

  // Ventana de ABRIR (archivos o carpeta) con la memoria de `kind`.
  async function abrir(dialog, win, kind, opciones = {}, { archivoActual } = {}) {
    const opts = { ...opciones };
    if (!opts.defaultPath) {
      const dp = await defaultPath(kind, { archivoActual });
      if (dp) opts.defaultPath = dp;
    }
    const r = await dialog.showOpenDialog(win, opts);
    if (r && !r.canceled && Array.isArray(r.filePaths) && r.filePaths[0]) {
      const esCarpeta = Array.isArray(opts.properties) && opts.properties.includes('openDirectory');
      recordar(kind, r.filePaths[0], { esCarpeta });
    }
    return r;
  }

  // Ventana de GUARDAR con la memoria de `kind`. `nombre` = nombre sugerido.
  async function guardar(dialog, win, kind, opciones = {}, { nombre, archivoActual } = {}) {
    const opts = { ...opciones };
    const dp = await defaultPath(kind, { nombre, archivoActual });
    if (dp) opts.defaultPath = dp;
    const r = await dialog.showSaveDialog(win, opts);
    if (r && !r.canceled && r.filePath) recordar(kind, r.filePath);
    return r;
  }

  return { ultima, recordar, carpetaInicial, defaultPath, abrir, guardar };
}

module.exports = { crearUltimasCarpetas, existeCarpetaPronto, kindValido, TOPE_VERIFICAR_MS };
