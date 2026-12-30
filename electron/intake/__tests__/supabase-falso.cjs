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
//   - Listar (POST /storage/v1/object/list/<bucket> con { prefix, limit, offset }):
//     UN nivel; las carpetas vienen con `id: null` y sin fechas; cada archivo
//     trae `updated_at` y `version`, que cambian al volver a subirlo (y
//     `created_at` no). `prefix` es obligatorio.
//   - Toda respuesta trae la cabecera `Date` (la hora del servidor).
//   - Tablas (GET / POST con merge-duplicates / PATCH / DELETE por id). El GET
//     corta en `estado.maxFilas` filas por respuesta (1.000, como Supabase),
//     atiende `limit` / `offset` y, si se lo piden (`Prefer: count=exact`),
//     informa el total en `Content-Range`. `estado.sinTotal` lo calla.
//
// El RELOJ es de mentira si se le pone hora (`estado.ahora`, `avanzar`): así se
// prueba "pasó más de un día" sin esperar. Y `cuando(...)` deja meter lo que
// haría OTRA PC justo en el medio de una publicación.
//
// Además VIGILA la regla de la orden: después de cada cambio revisa que ninguna
// fila de las tablas nombre un archivo que no existe (`roturas`), y anota todo
// lo que le piden, en orden (`registro`).

const http = require('node:http');

const TABLAS = ['modelos_rotulos', 'tipografias_rotulos', 'mazos_busca2', 'pedido_rotulo', 'fuentes_fotos', 'dibujos_sellos', 'tipografias_sellos', 'sugeridos_sellos'];
// Dirección pública de un archivo, escrita de cualquier manera (otro dominio,
// mayúsculas, http): lo que importa es la forma.
const FORMA_PUBLICA = /\/storage\/v1\/object\/public\/([^/?#]+)\/([^?#]+)/i;

function crearSupabaseFalso({ clave = 'clave-de-prueba' } = {}) {
  const objetos = new Map(); // '<bucket>/<ruta>' → { buf, contentType, cacheControl }
  const tablas = Object.fromEntries(TABLAS.map((t) => [t, new Map()]));
  const registro = []; // todo lo pedido, en orden
  const roturas = []; // veces que una fila nombró un archivo inexistente
  let fallas = []; // fallas a pedido: { metodo, ruta: RegExp, status, veces, saltear, si }
  let trampas = []; // cosas que pasan "en el medio": { metodo, ruta, si, veces, saltear, hacer }
  // sinTabla: nombres de tablas que "no existen" (contesta 404 PGRST205, como Supabase).
  // vacia: nombres de tablas que contestan BIEN pero sin ninguna fila (lo que
  //   devuelve Supabase cuando la clave no tiene permiso de lectura sobre la tabla).
  // sinColumna: columnas que una tabla todavía no tiene (400 al leerlas o escribirlas).
  const estado = { sinColumna: { modelos_rotulos: ['categoria', 'palabras'], dibujos_sellos: ['palabras'] }, url: '', ignorarCache: false, ahora: null, maxFilas: 1000, sinTotal: false, sinTabla: [], vacia: [] };
  let serie = 0;

  // La hora del servidor: la de mentira si se puso, si no la de verdad.
  const reloj = () => (estado.ahora != null ? estado.ahora : Date.now());
  // Guarda un archivo como lo guarda Supabase: `creado` queda, lo demás cambia.
  function guardarObjeto(k, datos) {
    const previo = objetos.get(k);
    const iso = new Date(reloj()).toISOString();
    serie += 1;
    objetos.set(k, { ...datos, id: previo ? previo.id : `obj-${serie}`, creado: previo ? previo.creado : iso, actualizado: iso, version: `v-${serie}` });
  }

  const publica = (bucket, ruta) => `${estado.url}/storage/v1/object/public/${bucket}/${ruta}`;

  // Direcciones de archivos que nombra una fila.
  function urlsDe(tabla, fila) {
    if (tabla === 'modelos_rotulos') return Object.values(fila.sizes || {}).map((s) => s && s.arte_url);
    if (tabla === 'tipografias_rotulos') return [fila.archivo_url];
    if (tabla === 'mazos_busca2') return [fila.preview_path];
    if (tabla === 'fuentes_fotos' || tabla === 'tipografias_sellos') return [fila.archivo_url];
    if (tabla === 'dibujos_sellos') return [fila.svg_url];
    return [];
  }

  // La regla: la tabla nunca nombra un archivo que no existe.
  function revisar(despuesDe) {
    for (const t of TABLAS) {
      for (const fila of tablas[t].values()) {
        for (const u of urlsDe(t, fila)) {
          const m = typeof u === 'string' ? FORMA_PUBLICA.exec(u) : null;
          if (!m) continue; // no es un archivo de un bucket
          let clave2;
          try { clave2 = `${m[1]}/${decodeURIComponent(m[2])}`; } catch (_) { continue; }
          if (!objetos.has(clave2)) roturas.push(`${t}/${fila.id} nombra ${clave2}, que no existe (después de: ${despuesDe})`);
        }
      }
    }
    // Sellos: nunca un sugerido activo que use algo apagado o que no está.
    for (const s of tablas.sugeridos_sellos.values()) {
      if (s.activo === false) continue;
      const t = tablas.tipografias_sellos.get(String(s.tipografia_id)); const d = s.dibujo_id ? tablas.dibujos_sellos.get(String(s.dibujo_id)) : { activo: true };
      if (!t || t.activo === false || !d || d.activo === false) roturas.push(`sugeridos_sellos/${s.id} usa algo apagado (después de: ${despuesDe})`);
    }
  }

  function responder(res, status, cuerpo, headers = {}) {
    const esBuf = Buffer.isBuffer(cuerpo);
    const buf = esBuf ? cuerpo : Buffer.from(cuerpo == null ? '' : JSON.stringify(cuerpo));
    res.writeHead(status, {
      'content-type': esBuf ? 'application/octet-stream' : 'application/json',
      'content-length': buf.length,
      date: new Date(reloj()).toUTCString(),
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

    // (mirar si existe una columna no cuenta para las fallas y las trampas: van a los pedidos de datos)
    const coincide = (x) => u.searchParams.get('limit') !== '0' && x.veces > 0 && (!x.metodo || x.metodo === req.method) && x.ruta.test(camino) && (!x.si || x.si(u));

    // ¿Pasa algo "en el medio" justo antes de atender este pedido? (otra PC)
    for (const t of trampas.filter(coincide)) {
      if (t.saltear > 0) { t.saltear -= 1; continue; }
      t.veces -= 1;
      registro.push({ op: 'otra-pc', metodo: req.method, camino });
      await t.hacer();
    }

    // ¿Falla pedida para este pedido?
    const f = fallas.find(coincide);
    if (f && f.saltear > 0) {
      f.saltear -= 1;
    } else if (f) {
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

    // ---- Listar un nivel de un bucket: POST /storage/v1/object/list/<bucket> ----
    m = /^\/storage\/v1\/object\/list\/([^/]+)$/.exec(camino);
    if (m && req.method === 'POST') {
      const bucket = m[1];
      const pedido = JSON.parse(cuerpo.toString('utf8') || '{}');
      if (typeof pedido.prefix !== 'string') return responder(res, 400, { message: 'body must have required property prefix' });
      const base = `${bucket}/${pedido.prefix}`;
      const carpetas = new Set();
      const sueltos = [];
      for (const [k, o] of objetos) {
        if (!k.startsWith(base)) continue;
        const resto = k.slice(base.length);
        const corte = resto.indexOf('/');
        if (corte >= 0) carpetas.add(resto.slice(0, corte));
        else if (resto) sueltos.push({ name: resto, id: o.id, updated_at: o.actualizado, created_at: o.creado, last_accessed_at: o.creado, metadata: { size: o.buf.length, mimetype: o.contentType, cacheControl: o.cacheControl }, version: o.version });
      }
      const items = [
        ...[...carpetas].map((name) => ({ name, id: null, updated_at: null, created_at: null, last_accessed_at: null, metadata: null, version: null })),
        ...sueltos,
      ].sort((a, b) => (a.name < b.name ? -1 : (a.name > b.name ? 1 : 0)));
      const desde = Number(pedido.offset) || 0;
      const tope = Number(pedido.limit) || 100;
      registro.push({ op: 'listar', bucket, prefijo: pedido.prefix, desde });
      return responder(res, 200, items.slice(desde, desde + tope));
    }

    // ---- Subir / bajar un archivo (con clave) ----
    m = /^\/storage\/v1\/object\/([^/]+)\/(.+)$/.exec(camino);
    if (m && req.method === 'POST') {
      const [, bucket, ruta] = m;
      const k = `${bucket}/${ruta}`;
      const pisar = req.headers['x-upsert'] === 'true';
      if (objetos.has(k) && !pisar) return responder(res, 400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
      const pedido = req.headers['cache-control'];
      guardarObjeto(k, {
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
    if (m && estado.sinTabla.includes(m[1])) {
      registro.push({ op: 'sin-tabla', tabla: m[1] });
      return responder(res, 404, { code: 'PGRST205', details: null, hint: null, message: `Could not find the table 'public.${m[1]}' in the schema cache` });
    }
    if (m && tablas[m[1]]) {
      const nombre = m[1];
      const t = tablas[nombre];
      const eq = /^eq\.(.*)$/.exec(u.searchParams.get('id') || '');
      const id = eq ? eq[1] : null;
      const faltaCol = (cs) => cs.find((c) => (estado.sinColumna[nombre] || []).includes(c));
      if (req.method === 'GET' && faltaCol((u.searchParams.get('select') || '').split(','))) {
        registro.push({ op: 'sin-columna', tabla: nombre });
        return responder(res, 400, { code: '42703', details: null, hint: null, message: `column ${nombre}.${faltaCol(u.searchParams.get('select').split(','))} does not exist` });
      }
      if (req.method === 'GET' && u.searchParams.get('limit') === '0') { registro.push({ op: 'mirar-columna', tabla: nombre }); return responder(res, 200, []); }
      if (req.method === 'GET') {
        let filas = estado.vacia.includes(nombre) ? [] : [...t.values()];
        if (id != null) filas = filas.filter((x) => String(x.id) === id);
        if (u.searchParams.get('procesado_printlayout') === 'is.false') filas = filas.filter((x) => x.procesado_printlayout === false);
        const orden = u.searchParams.get('order') || '';
        const porId = (a, b) => (String(a.id) < String(b.id) ? -1 : (String(a.id) > String(b.id) ? 1 : 0));
        if (orden.startsWith('orden')) filas.sort((a, b) => ((a.orden || 0) - (b.orden || 0)) || porId(a, b));
        else if (orden.startsWith('id')) filas.sort(porId);
        const total = filas.length;
        const desde = Number(u.searchParams.get('offset')) || 0;
        const pedidas = Number(u.searchParams.get('limit')) || Infinity;
        const pagina = filas.slice(desde, desde + Math.min(pedidas, estado.maxFilas));
        registro.push({ op: 'leer', tabla: nombre, id, desde, filas: pagina.length });
        const h = {};
        if (!estado.sinTotal && /count=exact/.test(req.headers.prefer || '')) {
          h['content-range'] = pagina.length ? `${desde}-${desde + pagina.length - 1}/${total}` : `*/${total}`;
        }
        return responder(res, 200, JSON.parse(JSON.stringify(pagina)), h);
      }
      if (req.method === 'POST') {
        if (!/resolution=merge-duplicates/.test(req.headers.prefer || '')) return responder(res, 409, { message: 'duplicate key' });
        const filas = JSON.parse(cuerpo.toString('utf8'));
        const f0 = filas.map((f) => faltaCol(Object.keys(f))).find(Boolean);
        if (f0) return responder(res, 400, { code: 'PGRST204', message: `Could not find the '${f0}' column of '${nombre}' in the schema cache` });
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
      guardarObjeto(`${bucket}/${ruta}`, { buf: Buffer.from(buf), contentType, cacheControl });
      return publica(bucket, ruta);
    },
    // El reloj de mentira: adelantarlo.
    avanzar: (ms) => { estado.ahora = reloj() + ms; },
    ponerFila: (tabla, fila) => { tablas[tabla].set(String(fila.id), JSON.parse(JSON.stringify(fila))); },
    // La próxima vez (o `veces`) que llegue ese pedido, contesta con error.
    //   saltear = deja pasar bien las primeras N veces;  si(u) = condición sobre la dirección entera.
    fallar: ({ metodo = null, ruta, status = 500, veces = 1, saltear = 0, si = null }) => { fallas.push({ metodo, ruta, status, veces, saltear, si }); },
    sinFallas: () => { fallas = []; trampas = []; },
    // Justo ANTES de atender ese pedido corre `hacer` (lo que haría otra PC en el medio).
    //   saltear = deja pasar sin hacer nada las primeras N veces que llegue.
    cuando: ({ metodo = null, ruta, si = null, veces = 1, saltear = 0 }, hacer) => { trampas.push({ metodo, ruta, si, veces, saltear, hacer }); },
    limpiarRegistro: () => { registro.length = 0; },
    archivosDe: (bucket) => [...objetos.keys()].filter((k) => k.startsWith(`${bucket}/`)).map((k) => k.slice(bucket.length + 1)).sort(),
  };
}

module.exports = { crearSupabaseFalso };
