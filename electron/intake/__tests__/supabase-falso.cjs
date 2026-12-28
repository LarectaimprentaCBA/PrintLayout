// Supabase DE MENTIRA para los tests: un servidor HTTP en esta misma PC
// (127.0.0.1) que imita lo que PrintLayout usa al PUBLICAR archivos para la web.
// Nada de esto toca la web de verdad.
//
// Imita lo que se midió en el Supabase real (28/12/2026):
//   - Subir (POST /storage/v1/object/<bucket>/<ruta>): guarda el `cache-control`
//     del pedido TAL CUAL; si el pedido no lo trae, guarda "no-cache".
//   - Pedir el archivo público con GET: devuelve ese `cache-control`. Con Range
//     contesta 206 y un solo byte.
//   - Pedirlo con HEAD: devuelve "private, no-cache" (¡otra cabecera que el GET!).
//   - Un archivo que no existe: 400 (no 404).
//   - Borrar (DELETE /storage/v1/object/<bucket> con { prefixes }).
//   - Tablas (GET / POST con merge-duplicates / PATCH / DELETE por id).
//
// Además VIGILA la regla de la orden: después de cada cambio revisa que ninguna
// fila de las tablas nombre un archivo que no existe (`roturas`), y anota todo
// lo que le piden, en orden (`registro`).

const http = require('node:http');

const TABLAS = ['modelos_rotulos', 'tipografias_rotulos', 'mazos_busca2'];

function crearSupabaseFalso({ clave = 'clave-de-prueba' } = {}) {
  const objetos = new Map(); // '<bucket>/<ruta>' → { buf, contentType, cacheControl }
  const tablas = Object.fromEntries(TABLAS.map((t) => [t, new Map()]));
  const registro = []; // todo lo pedido, en orden
  const roturas = []; // veces que una fila nombró un archivo inexistente
  let fallas = []; // fallas a pedido: { metodo, ruta: RegExp, status, veces }
  const estado = { url: '', ignorarCache: false };

  const publica = (bucket, ruta) => `${estado.url}/storage/v1/object/public/${bucket}/${ruta}`;

  // Direcciones de archivos que nombra una fila.
  function urlsDe(tabla, fila) {
    if (tabla === 'modelos_rotulos') return Object.values(fila.sizes || {}).map((s) => s && s.arte_url);
    if (tabla === 'tipografias_rotulos') return [fila.archivo_url];
    return [fila.preview_path];
  }

  // La regla: la tabla nunca nombra un archivo que no existe.
  function revisar(despuesDe) {
    const base = `${estado.url}/storage/v1/object/public/`;
    for (const t of TABLAS) {
      for (const fila of tablas[t].values()) {
        for (const u of urlsDe(t, fila)) {
          if (typeof u !== 'string' || !u.startsWith(base)) continue; // de otro lado: no es nuestro
          const clave2 = decodeURIComponent(u.slice(base.length));
          if (!objetos.has(clave2)) roturas.push(`${t}/${fila.id} nombra ${clave2}, que no existe (después de: ${despuesDe})`);
        }
      }
    }
  }

  function responder(res, status, cuerpo, headers = {}) {
    const esBuf = Buffer.isBuffer(cuerpo);
    const buf = esBuf ? cuerpo : Buffer.from(cuerpo == null ? '' : JSON.stringify(cuerpo));
    res.writeHead(status, {
      'content-type': esBuf ? 'application/octet-stream' : 'application/json',
      'content-length': buf.length,
      ...headers,
    });
    res.end(buf);
  }

  function leerCuerpo(req) {
    return new Promise((resolve) => {
      const partes = [];
      req.on('data', (d) => partes.push(d));
      req.on('end', () => resolve(Buffer.concat(partes)));
    });
  }

  async function atender(req, res) {
    const u = new URL(req.url, 'http://x');
    const camino = decodeURIComponent(u.pathname);
    const cuerpo = await leerCuerpo(req);

    // ¿Falla pedida para este pedido?
    const f = fallas.find((x) => x.veces > 0 && (!x.metodo || x.metodo === req.method) && x.ruta.test(camino));
    if (f) {
      f.veces -= 1;
      registro.push({ op: 'falla', metodo: req.method, camino, status: f.status });
      return responder(res, f.status, { message: 'falla de prueba' });
    }

    const conClave = req.headers.apikey === clave && req.headers.authorization === `Bearer ${clave}`;

    // ---- Archivo público (sin clave): GET / HEAD ----
    let m = /^\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/.exec(camino);
    if (m && (req.method === 'GET' || req.method === 'HEAD')) {
      const [, bucket, ruta] = m;
      const o = objetos.get(`${bucket}/${ruta}`);
      registro.push({ op: 'pedir', metodo: req.method, bucket, ruta, status: o ? 200 : 400, rango: req.headers.range || null });
      if (!o) return responder(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
      if (req.method === 'HEAD') {
        res.writeHead(200, { 'content-type': o.contentType, 'content-length': o.buf.length, 'cache-control': 'private, no-cache' });
        return res.end();
      }
      const h = { 'content-type': o.contentType, 'cache-control': o.cacheControl, 'accept-ranges': 'bytes' };
      const r = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
      if (r) {
        const a = Number(r[1]);
        const b = Math.min(Number(r[2]), o.buf.length - 1);
        return responder(res, 206, o.buf.subarray(a, b + 1), { ...h, 'content-range': `bytes ${a}-${b}/${o.buf.length}` });
      }
      return responder(res, 200, o.buf, h);
    }

    if (!conClave) {
      registro.push({ op: 'sin-clave', metodo: req.method, camino });
      return responder(res, 401, { message: 'Invalid API key' });
    }

    // ---- Borrar archivos: DELETE /storage/v1/object/<bucket> { prefixes } ----
    m = /^\/storage\/v1\/object\/([^/]+)$/.exec(camino);
    if (m && req.method === 'DELETE') {
      const bucket = m[1];
      const rutas = (JSON.parse(cuerpo.toString('utf8') || '{}').prefixes || []).map(String);
      const borradas = rutas.filter((r) => objetos.delete(`${bucket}/${r}`));
      registro.push({ op: 'borrar', bucket, rutas, borradas });
      revisar(`borrar ${bucket}: ${rutas.join(', ')}`);
      return responder(res, 200, borradas.map((name) => ({ name, bucket_id: bucket })));
    }

    // ---- Subir / bajar un archivo (con clave) ----
    m = /^\/storage\/v1\/object\/([^/]+)\/(.+)$/.exec(camino);
    if (m && req.method === 'POST') {
      const [, bucket, ruta] = m;
      const k = `${bucket}/${ruta}`;
      const pisar = req.headers['x-upsert'] === 'true';
      if (objetos.has(k) && !pisar) return responder(res, 400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
      const pedido = req.headers['cache-control'];
      objetos.set(k, {
        buf: cuerpo,
        contentType: req.headers['content-type'] || 'application/octet-stream',
        // Como el Supabase real: el valor del pedido tal cual, o "no-cache".
        cacheControl: (!estado.ignorarCache && pedido) ? pedido : 'no-cache',
      });
      registro.push({ op: 'subir', bucket, ruta, cacheControl: pedido == null ? null : pedido, pisar, bytes: cuerpo.length, contentType: req.headers['content-type'] });
      revisar(`subir ${k}`);
      return responder(res, 200, { Key: k });
    }
    if (m && req.method === 'GET') {
      const [, bucket, ruta] = m;
      const o = objetos.get(`${bucket}/${ruta}`);
      registro.push({ op: 'bajar', bucket, ruta, status: o ? 200 : 400 });
      if (!o) return responder(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
      return responder(res, 200, o.buf, { 'content-type': o.contentType });
    }

    // ---- Tablas ----
    m = /^\/rest\/v1\/([a-z0-9_]+)$/.exec(camino);
    if (m && tablas[m[1]]) {
      const nombre = m[1];
      const t = tablas[nombre];
      const eq = /^eq\.(.*)$/.exec(u.searchParams.get('id') || '');
      const id = eq ? eq[1] : null;
      if (req.method === 'GET') {
        let filas = [...t.values()];
        if (id != null) filas = filas.filter((x) => String(x.id) === id);
        if ((u.searchParams.get('order') || '').startsWith('orden')) filas.sort((a, b) => (a.orden || 0) - (b.orden || 0));
        registro.push({ op: 'leer', tabla: nombre, id });
        return responder(res, 200, JSON.parse(JSON.stringify(filas)));
      }
      if (req.method === 'POST') {
        if (!/resolution=merge-duplicates/.test(req.headers.prefer || '')) return responder(res, 409, { message: 'duplicate key' });
        const filas = JSON.parse(cuerpo.toString('utf8'));
        for (const fila of filas) {
          t.set(String(fila.id), { ...(t.get(String(fila.id)) || {}), ...fila });
          registro.push({ op: 'tabla', tabla: nombre, id: String(fila.id), fila: JSON.parse(JSON.stringify(fila)) });
        }
        revisar(`escribir ${nombre}`);
        return responder(res, 201, null);
      }
      if (req.method === 'PATCH' && id != null) {
        const cambios = JSON.parse(cuerpo.toString('utf8'));
        if (t.has(id)) t.set(id, { ...t.get(id), ...cambios });
        registro.push({ op: 'tabla', tabla: nombre, id, fila: cambios });
        revisar(`cambiar ${nombre}/${id}`);
        return responder(res, 204, null);
      }
      if (req.method === 'DELETE' && id != null) {
        t.delete(id);
        registro.push({ op: 'tabla-borrar', tabla: nombre, id });
        revisar(`borrar fila ${nombre}/${id}`);
        return responder(res, 204, null);
      }
    }

    registro.push({ op: 'desconocido', metodo: req.method, camino });
    return responder(res, 404, { message: `el Supabase de mentira no conoce ${req.method} ${camino}` });
  }

  const server = http.createServer((req, res) => {
    atender(req, res).catch((e) => responder(res, 500, { message: e.message }));
  });

  return {
    clave,
    objetos,
    tablas,
    registro,
    roturas,
    estado,
    publica,
    get url() { return estado.url; },
    // Arranca en un puerto libre de esta PC. Devuelve la dirección.
    abrir: (puerto = 0) => new Promise((resolve) => {
      server.listen(puerto, '127.0.0.1', () => {
        estado.url = `http://127.0.0.1:${server.address().port}`;
        resolve(estado.url);
      });
    }),
    cerrar: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); }),
    // Deja un archivo "como estaba antes": sin caché, salvo que se indique.
    ponerArchivo: (bucket, ruta, buf, contentType = 'application/octet-stream', cacheControl = 'no-cache') => {
      objetos.set(`${bucket}/${ruta}`, { buf: Buffer.from(buf), contentType, cacheControl });
      return publica(bucket, ruta);
    },
    ponerFila: (tabla, fila) => { tablas[tabla].set(String(fila.id), JSON.parse(JSON.stringify(fila))); },
    // La próxima vez (o `veces`) que llegue ese pedido, contesta con error.
    fallar: ({ metodo = null, ruta, status = 500, veces = 1 }) => { fallas.push({ metodo, ruta, status, veces }); },
    sinFallas: () => { fallas = []; },
    limpiarRegistro: () => { registro.length = 0; },
    archivosDe: (bucket) => [...objetos.keys()].filter((k) => k.startsWith(`${bucket}/`)).map((k) => k.slice(bucket.length + 1)).sort(),
  };
}

module.exports = { crearSupabaseFalso };
