// Tipografías instaladas en Windows, para el "Texto en la etiqueta".
//
// Lista los .ttf / .otf de las dos carpetas donde Windows las guarda (las de
// todos los usuarios y las del usuario) y les lee el nombre con fontkit. Leer
// cientos de archivos tarda un par de segundos, así que el resultado se guarda
// (en memoria y en un archivo): mientras no cambie la carpeta, la próxima vez
// es instantáneo.
//
// Las colecciones (.ttc) no se listan: el PDF no puede incrustar una colección.
//
// Sin dependencias de Electron: recibe fontkit y dónde guardar la lista, así
// se puede probar con node.

const fs = require('node:fs');
const path = require('node:path');

const EXTS = new Set(['.ttf', '.otf']);

function fontDirs(env = process.env) {
  const dirs = [];
  dirs.push(path.join(env.WINDIR || env.SystemRoot || 'C:\\Windows', 'Fonts'));
  if (env.LOCALAPPDATA) dirs.push(path.join(env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts'));
  return dirs;
}

// Archivos de fuente de una carpeta, con tamaño y fecha (la "firma" para saber
// si la lista guardada sigue sirviendo).
function scanDir(dir) {
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  const out = [];
  for (const name of names) {
    if (!EXTS.has(path.extname(name).toLowerCase())) continue;
    try {
      const st = fs.statSync(path.join(dir, name));
      if (st.isFile()) out.push({ file: name, dir, size: st.size, mtime: Math.round(st.mtimeMs) });
    } catch { /* archivo que desapareció: se saltea */ }
  }
  return out;
}

// Regular primero, después negritas/cursivas; dentro de la familia, por nombre.
function pesoEstilo(estilo) {
  const e = String(estilo || '').toLowerCase();
  if (!e || e === 'regular' || e === 'normal' || e === 'book' || e === 'roman') return 0;
  let p = 5;
  if (/bold|negrita/.test(e)) p += 2;
  if (/italic|oblique|cursiva/.test(e)) p += 1;
  return p;
}

function nombreDe(font, file) {
  const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : '');
  const familia = str(font.familyName) || path.basename(file, path.extname(file));
  const estilo = str(font.subfamilyName) || 'Regular';
  const completo = str(font.fullName) || (pesoEstilo(estilo) === 0 ? familia : `${familia} ${estilo}`);
  return { familia, estilo, nombre: completo };
}

/**
 * Lista las tipografías instaladas.
 * @param {object} opts
 * @param {object} opts.fontkit - módulo fontkit (create(buffer))
 * @param {string} [opts.cacheFile] - dónde guardar la lista entre sesiones
 * @param {string[]} [opts.dirs] - carpetas a mirar (por defecto, las de Windows)
 * @returns {Promise<Array<{id:string, familia:string, estilo:string, nombre:string}>>}
 *   id = nombre del archivo (lo que después se pide a readSystemFont).
 */
async function listSystemFonts({ fontkit, cacheFile = null, dirs = fontDirs() } = {}) {
  // Si el mismo archivo está en las dos carpetas, gana la primera (la de Windows).
  const porId = new Map();
  for (const dir of dirs) {
    for (const f of scanDir(dir)) {
      const id = f.file.toLowerCase();
      if (!porId.has(id)) porId.set(id, f);
    }
  }
  const archivos = [...porId.values()];
  const firma = archivos.map((f) => `${f.file.toLowerCase()}|${f.size}|${f.mtime}`).sort().join('\n');

  if (cacheFile) {
    try {
      const c = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (c && c.firma === firma && Array.isArray(c.fuentes)) return c.fuentes;
    } catch { /* sin lista guardada o rota: se arma de nuevo */ }
  }

  const fuentes = [];
  for (const f of archivos) {
    try {
      const buf = await fs.promises.readFile(path.join(f.dir, f.file));
      const font = fontkit.create(buf);
      if (!font || font.fonts) continue; // colección disfrazada: no sirve
      fuentes.push({ id: f.file, ...nombreDe(font, f.file) });
    } catch { /* archivo que fontkit no entiende: no se ofrece */ }
  }
  fuentes.sort((a, b) => a.familia.localeCompare(b.familia, 'es', { sensitivity: 'base' })
    || pesoEstilo(a.estilo) - pesoEstilo(b.estilo)
    || a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));

  if (cacheFile) {
    try { fs.writeFileSync(cacheFile, JSON.stringify({ firma, fuentes })); } catch { /* best-effort */ }
  }
  return fuentes;
}

/**
 * Lee una tipografía instalada. `id` tiene que ser SOLO un nombre de archivo
 * .ttf/.otf que esté en una de las carpetas de fuentes (nada de rutas).
 * @returns {{ok:true, bytes:Buffer, ext:string} | {ok:false, error:string}}
 */
function readSystemFont(id, { dirs = fontDirs() } = {}) {
  const name = String(id || '');
  if (!name || name !== path.basename(name) || name.includes('..') || /[\\/:]/.test(name)) {
    return { ok: false, error: 'Nombre de tipografía inválido.' };
  }
  const ext = path.extname(name).toLowerCase();
  if (!EXTS.has(ext)) return { ok: false, error: 'No es una tipografía .ttf / .otf.' };
  for (const dir of dirs) {
    const full = path.join(dir, name);
    try {
      if (fs.statSync(full).isFile()) return { ok: true, bytes: fs.readFileSync(full), ext: ext.slice(1) };
    } catch { /* no está en esta carpeta */ }
  }
  return { ok: false, error: 'Esa tipografía no está instalada en esta PC.' };
}

module.exports = { listSystemFonts, readSystemFont, fontDirs };
