// LETRAS del texto debajo de la foto (Polaroid web, contrato §14.3).
//
// La web las publica en la tabla `fuentes_fotos` (id, familia, archivo_url, ext).
// El archivo se baja UNA vez de `archivo_url` y queda en userData/fuentes-fotos/
// para siempre: la web garantiza que el archivo de una letra no cambia (otro
// archivo = otra letra, otro id). Por eso se busca primero la copia local, y se
// guardan TODAS las letras que se vean alguna vez (`sincronizar`): si Mariano
// apaga una con pedidos ya hechos, esos pedidos se arman igual.
//
// Puro salvo `fetch` y `listar` (inyectados) → se testea en node.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ID_OK = /^[A-Za-z0-9_-]{1,100}$/;
const MAX_BYTES = 5 * 1024 * 1024;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// ¿Son los bytes de un .ttf / .otf? (una página de error también llega con 200)
function esLetra(b) {
  if (!b || b.length < 100) return false;
  const firma = b.subarray(0, 4).toString('hex');
  return firma === '00010000' || firma === '74727565' || firma === '4f54544f';
}

/**
 * crearFuentesFotos({ dir, listar, fetch, userAgent, log })
 *   listar()  → filas de `fuentes_fotos` (lanza si no se pudo leer)
 *   get(id)   → { ok, bytes, familia } | { ok: false, code, error }
 *   sincronizar() → baja las que falten; { nuevas, fallidas }
 */
function crearFuentesFotos({ dir, listar, fetch, userAgent = 'PrintLayout', log = () => {} }) {
  const indice = path.join(dir, 'indice.json');
  const leerIndice = () => {
    try {
      const j = JSON.parse(fs.readFileSync(indice, 'utf8'));
      return j && typeof j === 'object' && !Array.isArray(j) ? j : {};
    } catch (_) { return {}; }
  };
  const escribir = (file, datos) => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${file}.tmp`, datos);
    fs.renameSync(`${file}.tmp`, file);
  };

  // La copia local, solo si está entera (misma huella que cuando se bajó).
  function local(id) {
    const e = leerIndice()[id];
    if (!e) return null;
    try {
      const bytes = fs.readFileSync(path.join(dir, e.archivo));
      return sha(bytes) === e.sha256 ? { ok: true, bytes, familia: e.familia } : null;
    } catch (_) { return null; }
  }

  async function bajar(fila) {
    const id = String(fila.id);
    const familia = String(fila.familia || id);
    const error = (que) => ({ ok: false, code: 'FUENTE_DESCARGA', error: `no se pudo bajar la letra "${familia}" (${que})` });
    if (!/^https?:\/\//.test(String(fila.archivo_url || ''))) return error('sin dirección del archivo');
    let bytes;
    try {
      // Es un archivo público: sin la clave de Supabase.
      const res = await fetch(fila.archivo_url, { method: 'GET', headers: { 'User-Agent': userAgent } });
      if (!res.ok) return error(`la web contestó ${res.status}`);
      bytes = Buffer.from(await res.arrayBuffer());
      // Con compresión el largo anunciado es el comprimido: ahí no se puede comparar.
      const cl = res.headers.get('content-encoding') ? 0 : Number(res.headers.get('content-length'));
      if (cl > 0 && bytes.length !== cl) return error(`descarga incompleta: ${bytes.length} de ${cl} bytes`);
    } catch (err) { return error(err.message); }
    if (bytes.length > MAX_BYTES || !esLetra(bytes)) return error('el archivo no es una letra .ttf / .otf');
    try {
      const archivo = `${id}.${fila.ext === 'otf' ? 'otf' : 'ttf'}`;
      escribir(path.join(dir, archivo), bytes);
      escribir(indice, JSON.stringify({ ...leerIndice(), [id]: { familia, archivo, sha256: sha(bytes) } }, null, 2));
    } catch (err) {
      log(`No se pudo guardar la copia de la letra "${familia}" (${err.message}).`, 'warn');
    }
    return { ok: true, bytes, familia };
  }

  async function get(id) {
    id = String(id ?? '');
    const falta = { ok: false, code: 'FUENTE_FALTA', error: `la letra "${id}" del pedido no está en la web ni guardada en esta PC` };
    if (!ID_OK.test(id)) return falta;
    const copia = local(id);
    if (copia) return copia;
    let filas;
    try { filas = await listar(); } catch (err) {
      return { ok: false, code: 'FUENTE_DESCARGA', error: `no se pudo leer la lista de letras de la web para buscar "${id}" (${err.message})` };
    }
    const fila = filas.find((f) => f && String(f.id) === id);
    return fila ? bajar(fila) : falta;
  }

  async function sincronizar() {
    const filas = await listar();
    const r = { nuevas: [], fallidas: [] };
    for (const f of filas) {
      const id = String(f?.id ?? '');
      if (!ID_OK.test(id) || local(id)) continue;
      const b = await bajar(f);
      if (b.ok) r.nuevas.push(b.familia); else r.fallidas.push(b.error);
    }
    return r;
  }

  return { get, sincronizar };
}

module.exports = { crearFuentesFotos, esLetra };
