// Bajada de las fotos de un pedido de la web a su carpeta temporal.
//
// 1) Nombre local ÚNICO por foto: antes era path.basename(objectPath), y dos
//    fotos del mismo pedido con el mismo nombre en carpetas distintas del bucket
//    (p. ej. a/IMG_0001.jpg y b/IMG_0001.jpg) se pisaban: salía una foto dos
//    veces y se perdía la otra. Ahora: "NNN-<nombre>" (NNN = orden de la foto en
//    el pedido), que conserva la extensión, ordena igual que el pedido y es el
//    mismo en cada reintento.
// 2) Reintentos sin volver a bajar todo: cada foto que termina de bajar se anota
//    en <carpeta>/.descargas.json (objectPath → archivo, bytes, sha256). En el
//    reintento, si el archivo está y coincide (tamaño + sha256, y el tamaño/hash
//    que traiga el pedido si lo trae), se reusa. Se escribe primero a ".part" y
//    se renombra al final: un corte a mitad nunca deja un archivo "completo".

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MANIFIESTO = '.descargas.json';

// Caracteres que Windows no acepta en un nombre de archivo.
function limpiarNombre(nombre) {
  const s = String(nombre || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '');
  return s || 'foto';
}

// Nombre local de la foto número `indice` (0, 1, 2…) del pedido.
function nombreLocal(objectPath, indice) {
  const n = String(indice + 1).padStart(3, '0');
  return `${n}-${limpiarNombre(path.posix.basename(String(objectPath).replace(/\\/g, '/')))}`;
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function leerManifiesto(dir) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, MANIFIESTO), 'utf8'));
    return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
  } catch (_) {
    return {};
  }
}

function guardarManifiesto(dir, m) {
  const destino = path.join(dir, MANIFIESTO);
  const tmp = `${destino}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(m));
  fs.renameSync(tmp, destino);
}

// Tamaño y hash que trae el pedido para la foto (si la web los manda). Solo se
// usan para decidir si lo ya bajado sirve; nunca hacen fallar una bajada.
function metaDelPedido(foto) {
  const tam = [foto?.size, foto?.bytes, foto?.tamano_bytes]
    .map(Number).find((v) => Number.isFinite(v) && v > 0);
  const hash = [foto?.sha256, foto?.hash]
    .find((v) => typeof v === 'string' && /^[0-9a-f]{64}$/i.test(v));
  return { bytes: tam ?? null, sha256: hash ? hash.toLowerCase() : null };
}

// ¿Lo ya bajado para esta foto está completo y es el mismo objeto?
function sirveLoBajado(dir, anotado, archivo, meta) {
  if (!anotado || anotado.file !== archivo) return false;
  const full = path.join(dir, archivo);
  let st;
  try { st = fs.statSync(full); } catch (_) { return false; }
  if (!st.isFile() || st.size !== anotado.bytes) return false;
  if (meta.bytes != null && meta.bytes !== anotado.bytes) return false;
  let h;
  try { h = sha256(fs.readFileSync(full)); } catch (_) { return false; }
  if (h !== anotado.sha256) return false;
  if (meta.sha256 && meta.sha256 !== h) return false;
  return true;
}

// Baja (o reusa) las fotos del pedido. `bajar(objectPath)` → Buffer.
// Devuelve { outItems, paths, bajadas, reusadas }; cada foto de outItems trae su
// `localPath`. Una foto repetida (mismo objectPath) se baja una sola vez.
async function bajarFotosPedido({ dir, items, bajar }) {
  fs.mkdirSync(dir, { recursive: true });
  // La carpeta se "toca": la limpieza de temporales viejos mira su fecha, y un
  // reintento que reusa todo no escribe nada nuevo en ella.
  try { const ahora = new Date(); fs.utimesSync(dir, ahora, ahora); } catch (_) { /* da igual */ }
  const manifiesto = leerManifiesto(dir);
  const locales = new Map(); // objectPath → localPath
  const paths = [];
  const outItems = [];
  let bajadas = 0;
  let reusadas = 0;
  for (const item of Array.isArray(items) ? items : []) {
    const fotos = Array.isArray(item?.fotos) ? item.fotos : [];
    const outFotos = [];
    for (const foto of fotos) {
      const objectPath = foto?.path;
      if (!objectPath) continue;
      let localPath = locales.get(objectPath);
      if (!localPath) {
        const archivo = nombreLocal(objectPath, locales.size);
        localPath = path.join(dir, archivo);
        const meta = metaDelPedido(foto);
        if (sirveLoBajado(dir, manifiesto[objectPath], archivo, meta)) {
          reusadas += 1;
        } else {
          const buf = await bajar(objectPath);
          const parcial = `${localPath}.part`;
          fs.writeFileSync(parcial, buf);
          fs.renameSync(parcial, localPath);
          manifiesto[objectPath] = { file: archivo, bytes: buf.length, sha256: sha256(buf) };
          guardarManifiesto(dir, manifiesto);
          bajadas += 1;
        }
        locales.set(objectPath, localPath);
        paths.push(objectPath);
      }
      outFotos.push({
        path: objectPath,
        localPath,
        nombre: foto?.nombre || path.basename(String(objectPath)),
        copias: Math.max(1, Math.floor(Number(foto?.copias) || 1)),
        // Encuadre elegido por el cliente en el editor web (fit/focalPoint/
        // rotación). null si el pedido no lo trae; buildOrderJob lo aplica.
        encuadre: foto?.encuadre ?? null,
        // Texto debajo de la foto (Polaroid): { contenido, fuente }, o nada.
        texto: foto?.texto ?? null,
      });
    }
    outItems.push({ tamano: item?.tamano || null, fotos: outFotos });
  }
  return { outItems, paths, bajadas, reusadas };
}

module.exports = { bajarFotosPedido, nombreLocal, MANIFIESTO };
