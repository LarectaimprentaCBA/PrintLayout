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
  leerNombre,
  listarCarpeta,
  rutasListadas,
  leerImagen,
  respaldarModelos,
  ordenarPorIds,
};
