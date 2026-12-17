// Recursos de las TARJETAS (fuentes, fondos, plantillas) para dibujar un pedido
// web IGUAL a lo que vio el cliente.
//
// De dónde salen: de la WEB, del mismo lugar del que los cargó el editor del
// cliente: https://larectaimprenta.com.ar/shared-assets/<ruta> (fonts/catalog.json
// + .ttf, backgrounds/*.jpg, templates/public/<id>.json). Por qué de ahí y no de
// una copia local (TarjetasApp/shared-assets): esa copia está en UNA sola PC y
// se puede quedar vieja; la web es lo que el cliente vio de verdad.
//
// Caché en disco (userData/tarjetas-assets/): cada archivo con su ETag. En cada
// pedido se PREGUNTA a la web si cambió (If-None-Match): 304 = se usa la copia,
// 200 = se reemplaza. Si la web no contesta (sin internet), contesta con error
// (5xx) o corta la descarga a la mitad, se usa la copia guardada y queda
// anotado. Si la web dice que el archivo NO existe (404): con copia guardada se
// usa la copia (avisando en el log: es lo que el cliente vio al hacer el
// pedido); sin copia, error NO_EXISTE y el pedido no se arma.
//
// Puro salvo `fetch` (inyectado) → se testea en node.

const fs = require('node:fs');
const path = require('node:path');

const BASE_URL = 'https://larectaimprenta.com.ar/shared-assets/';
// Solo estas carpetas y nombres simples (nada de "..", ni rutas absolutas).
const RUTA_OK = /^(fonts|backgrounds|templates)\/[A-Za-z0-9._\-/]+$/;

function rutaValida(rel) {
  const r = String(rel || '');
  return RUTA_OK.test(r) && !r.split('/').some((p) => p === '..' || p === '.' || p === '');
}

/**
 * crearAssets({ cacheDir, fetch, baseUrl, userAgent, log })
 *   → { get(rel) → Promise<{ ok, bytes?, origen: 'web'|'cache', error?, code? }> }
 */
function crearAssets({ cacheDir, fetch, baseUrl = BASE_URL, userAgent = 'PrintLayout', log = () => {} }) {
  const meta = (rel) => path.join(cacheDir, `${rel}.etag`);
  const archivo = (rel) => path.join(cacheDir, rel);
  const leerCache = (rel) => {
    try { return fs.readFileSync(archivo(rel)); } catch (_) { return null; }
  };

  async function get(rel) {
    if (!rutaValida(rel)) return { ok: false, code: 'RUTA', error: `ruta de recurso inválida: ${rel}` };
    const cache = leerCache(rel);
    let etag = null;
    if (cache) { try { etag = fs.readFileSync(meta(rel), 'utf8').trim() || null; } catch (_) { etag = null; } }
    const url = baseUrl + rel.split('/').map(encodeURIComponent).join('/');
    let res;
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: { 'User-Agent': userAgent, ...(etag ? { 'If-None-Match': etag } : {}) },
      });
    } catch (err) {
      if (cache) {
        log(`Tarjetas: la web no contestó (${err.message}); uso la copia guardada de ${rel}.`, 'warn');
        return { ok: true, bytes: cache, origen: 'cache' };
      }
      return { ok: false, code: 'RED', error: `no se pudo bajar ${rel} de la web (${err.message})` };
    }
    if (res.status === 304 && cache) return { ok: true, bytes: cache, origen: 'cache' };
    if (res.status === 404) {
      // La web ya no lo tiene (lo borraron o renombraron DESPUÉS). Si hay copia
      // guardada, es la que existía cuando se usaba: se usa, avisando. Sin copia,
      // falta de verdad (el pedido no se arma).
      if (cache) {
        log(`Tarjetas: la web ya no tiene ${rel} (404); uso la copia guardada de antes.`, 'warn');
        return { ok: true, bytes: cache, origen: 'cache' };
      }
      return { ok: false, code: 'NO_EXISTE', error: `la web no tiene ${rel}` };
    }
    if (!res.ok) {
      if (cache) {
        log(`Tarjetas: la web contestó ${res.status} para ${rel}; uso la copia guardada.`, 'warn');
        return { ok: true, bytes: cache, origen: 'cache' };
      }
      return { ok: false, code: 'RED', error: `la web contestó ${res.status} para ${rel}` };
    }
    let bytes;
    try {
      bytes = Buffer.from(await res.arrayBuffer());
    } catch (err) {
      // Se cortó a mitad de la descarga (o venció el tiempo).
      if (cache) {
        log(`Tarjetas: se cortó la descarga de ${rel} (${err.message}); uso la copia guardada.`, 'warn');
        return { ok: true, bytes: cache, origen: 'cache' };
      }
      return { ok: false, code: 'RED', error: `se cortó la descarga de ${rel} (${err.message})` };
    }
    const cl = Number(res.headers.get('content-length'));
    if (Number.isFinite(cl) && cl > 0 && bytes.length !== cl) {
      if (cache) {
        log(`Tarjetas: descarga incompleta de ${rel}; uso la copia guardada.`, 'warn');
        return { ok: true, bytes: cache, origen: 'cache' };
      }
      return { ok: false, code: 'RED', error: `descarga incompleta de ${rel} (${bytes.length} de ${cl} bytes)` };
    }
    try {
      fs.mkdirSync(path.dirname(archivo(rel)), { recursive: true });
      fs.writeFileSync(archivo(rel), bytes);
      const nuevo = res.headers.get('etag');
      if (nuevo) fs.writeFileSync(meta(rel), nuevo);
      else fs.rmSync(meta(rel), { force: true });
    } catch (err) {
      log(`Tarjetas: no se pudo guardar la copia de ${rel} (${err.message}).`, 'warn');
    }
    return { ok: true, bytes, origen: 'web' };
  }

  return { get };
}

module.exports = { crearAssets, rutaValida, BASE_URL };
