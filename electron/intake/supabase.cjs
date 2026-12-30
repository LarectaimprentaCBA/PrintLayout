// Cliente mínimo de Supabase para el servicio de intake (proceso main).
//
// Usa el fetch de Electron (net.fetch) con un User-Agent de SERVIDOR: Supabase
// rechaza la service key si el request parece venir de un navegador.
//
// Solo lo que necesitamos: listar pedidos pendientes, bajar/borrar objetos del
// Storage privado y marcar un pedido como procesado.

const { net } = require('electron');

const SERVER_UA = 'PrintLayout-Desktop/1.0 (+server)';

// TIEMPO MÁXIMO de cada llamada a la web. Sin esto, un PATCH o una lista que se
// cuelga deja el pedido "marcándose" o la cola "ocupada" para siempre (sin
// reintento y sin guardarse en disco). Vencido el tiempo, la llamada falla con
// code 'TIMEOUT' y el servicio la trata como cualquier otro fallo (la marca va
// a "sin marcar" y se reintenta). Listas y marcas: 30 s. Archivos: 5 min.
let TIEMPO_MS = 30 * 1000;
let TIEMPO_ARCHIVOS_MS = 5 * 60 * 1000;

function errorTiempo(ms) {
  return Object.assign(new Error(`la web no respondió en ${Math.round(ms / 1000)} s (timeout)`), { code: 'TIMEOUT' });
}

// "fetch failed" o "net::ERR_…" no le dicen nada a quien está en el mostrador.
function errorSinConexion(err) {
  const codigo = err?.cause?.code || err?.code || /ERR_[A-Z_]+/.exec(err?.message || '')?.[0] || '';
  return Object.assign(new Error('no hay conexión con la web: revisá internet y probá de nuevo'), { code: 'SIN_CONEXION', detalle: codigo, cause: err });
}

function fetchConTiempo(url, opts = {}, ms) {
  if (!(ms > 0)) ms = TIEMPO_MS;
  const signal = opts.signal
    || (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ms) : undefined);
  let timer = null;
  // Respaldo por si el fetch no respeta la señal: corta igual, un segundo después.
  const limite = new Promise((_, reject) => { timer = setTimeout(() => reject(errorTiempo(ms)), ms + 1000); });
  const pedido = net.fetch(url, signal ? { ...opts, signal } : opts).catch((err) => {
    if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) throw errorTiempo(ms);
    throw errorSinConexion(err);
  });
  return Promise.race([pedido, limite]).finally(() => clearTimeout(timer));
}

function assertCfg(cfg) {
  if (!cfg || !cfg.supabaseUrl) throw new Error('Falta la URL de Supabase.');
  if (!cfg.serviceKey) throw new Error('Falta la service key de Supabase.');
}

function authHeaders(cfg) {
  return {
    apikey: cfg.serviceKey,
    Authorization: `Bearer ${cfg.serviceKey}`,
    'User-Agent': SERVER_UA,
  };
}

// Codifica cada segmento del path del objeto (orderId/uuid.jpg) sin romper las
// barras.
function encodeObjectPath(p) {
  return String(p)
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
}

async function readErr(res, prefix) {
  let detail = '';
  try {
    detail = (await res.text()).slice(0, 300);
  } catch (_) {
    /* ignore */
  }
  return new Error(`${prefix} ${res.status}${detail ? `: ${detail}` : ''}`);
}

// Pedidos pendientes: no procesados Y con número de presupuesto asignado (el
// CRM lo carga antes de que nosotros procesemos). Orden por antigüedad.
async function listPendingOrders(cfg, { limit } = {}) {
  assertCfg(cfg);
  const q = new URLSearchParams();
  q.set('procesado_printlayout', 'is.false');
  q.set('numero_presupuesto', 'not.is.null');
  q.set('order', 'created_at.asc');
  q.set('select', '*');
  if (limit) q.set('limit', String(limit));
  const url = `${cfg.supabaseUrl}/rest/v1/pedido_fotos?${q.toString()}`;
  const res = await fetchConTiempo(url, {
    method: 'GET',
    headers: { ...authHeaders(cfg), Accept: 'application/json' },
  });
  if (!res.ok) throw await readErr(res, 'REST list');
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

// Verifica que una descarga llegó completa comparando el Content-Length con los
// bytes recibidos. Una descarga truncada (200 con cuerpo cortado) escribiría un
// archivo corrupto a temp y lo alimentaría al pipeline; mejor fallar (el pedido
// se reintenta y las fotos siguen en el bucket). Si el server no manda
// Content-Length (chunked), no podemos comparar → no bloqueamos.
function assertComplete(res, buf, objectPath) {
  const cl = Number(res.headers.get('content-length'));
  if (Number.isFinite(cl) && cl > 0 && buf.length !== cl) {
    throw new Error(`Descarga incompleta de ${objectPath}: ${buf.length} de ${cl} bytes.`);
  }
}

// Baja un objeto del bucket privado `fotos`. Devuelve un Buffer.
async function downloadObject(cfg, objectPath) {
  assertCfg(cfg);
  const url = `${cfg.supabaseUrl}/storage/v1/object/fotos/${encodeObjectPath(objectPath)}`;
  const res = await fetchConTiempo(url, { method: 'GET', headers: authHeaders(cfg) }, TIEMPO_ARCHIVOS_MS);
  if (!res.ok) throw await readErr(res, `Storage GET (${objectPath})`);
  const buf = Buffer.from(await res.arrayBuffer());
  assertComplete(res, buf, objectPath);
  return buf;
}

// Marca el pedido como procesado. Idempotente (volver a marcarlo no falla).
async function markProcessed(cfg, id) {
  assertCfg(cfg);
  const url = `${cfg.supabaseUrl}/rest/v1/pedido_fotos?id=eq.${encodeURIComponent(id)}`;
  const res = await fetchConTiempo(url, {
    method: 'PATCH',
    headers: {
      ...authHeaders(cfg),
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify({ procesado_printlayout: true }),
  });
  if (!res.ok) throw await readErr(res, 'REST patch');
  return true;
}

// Borra objetos del bucket `fotos` (bulk). Mismo endpoint que usa el SDK:
// DELETE /storage/v1/object/<bucket> con { prefixes: [...] }.
async function removeObjects(cfg, paths) {
  assertCfg(cfg);
  const list = (paths || []).filter(Boolean);
  if (list.length === 0) return true;
  const url = `${cfg.supabaseUrl}/storage/v1/object/fotos`;
  const res = await fetchConTiempo(url, {
    method: 'DELETE',
    headers: { ...authHeaders(cfg), 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: list }),
  });
  if (!res.ok) throw await readErr(res, 'Storage DELETE');
  return true;
}

// ---- Dobble: tabla `pedido_dobble` + bucket privado `dobble` ----
// Mismas credenciales/criterios que fotos; sólo cambian la tabla y el bucket.
// La receta es un ARCHIVO en Storage (imágenes inline, varios MB), NO una
// columna jsonb: se baja como objeto igual que una foto.

// Pedidos Dobble pendientes: no procesados Y con número de presupuesto asignado
// (esperamos al CRM, igual que fotos). Orden por presupuesto (proxy cronológico).
async function listPendingDobble(cfg, { limit } = {}) {
  assertCfg(cfg);
  const q = new URLSearchParams();
  q.set('procesado_printlayout', 'is.false');
  q.set('numero_presupuesto', 'not.is.null');
  q.set('order', 'numero_presupuesto.asc');
  q.set('select', '*');
  if (limit) q.set('limit', String(limit));
  const url = `${cfg.supabaseUrl}/rest/v1/pedido_dobble?${q.toString()}`;
  const res = await fetchConTiempo(url, {
    method: 'GET',
    headers: { ...authHeaders(cfg), Accept: 'application/json' },
  });
  if (!res.ok) throw await readErr(res, 'REST list dobble');
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

// Baja un objeto del bucket privado `dobble` (<id>/receta.json o <id>/caja.jpg).
async function downloadDobbleObject(cfg, objectPath) {
  assertCfg(cfg);
  const url = `${cfg.supabaseUrl}/storage/v1/object/dobble/${encodeObjectPath(objectPath)}`;
  const res = await fetchConTiempo(url, { method: 'GET', headers: authHeaders(cfg) }, TIEMPO_ARCHIVOS_MS);
  if (!res.ok) throw await readErr(res, `Storage GET dobble (${objectPath})`);
  const buf = Buffer.from(await res.arrayBuffer());
  assertComplete(res, buf, objectPath);
  return buf;
}

// Marca el pedido Dobble como procesado. Idempotente.
async function markProcessedDobble(cfg, id) {
  assertCfg(cfg);
  const url = `${cfg.supabaseUrl}/rest/v1/pedido_dobble?id=eq.${encodeURIComponent(id)}`;
  const res = await fetchConTiempo(url, {
    method: 'PATCH',
    headers: {
      ...authHeaders(cfg),
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify({ procesado_printlayout: true }),
  });
  if (!res.ok) throw await readErr(res, 'REST patch dobble');
  return true;
}

// Borra objetos del bucket `dobble` (bulk).
async function removeDobbleObjects(cfg, paths) {
  assertCfg(cfg);
  const list = (paths || []).filter(Boolean);
  if (list.length === 0) return true;
  const url = `${cfg.supabaseUrl}/storage/v1/object/dobble`;
  const res = await fetchConTiempo(url, {
    method: 'DELETE',
    headers: { ...authHeaders(cfg), 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: list }),
  });
  if (!res.ok) throw await readErr(res, 'Storage DELETE dobble');
  return true;
}

// ---- Rótulos: tabla `pedido_rotulo` (receta INLINE, sin bucket) ----
// El cliente no sube archivos: la receta viene en la propia fila. El arte y la
// fuente ya están en el catálogo local/compartido de esta PC. Sólo listamos los
// pendientes y marcamos procesado — no hay descarga ni borrado de Storage.

// Pedidos de rótulos pendientes: no procesados Y con número de presupuesto
// asignado (esperamos al CRM, igual que fotos/dobble). Orden por presupuesto.
async function listPendingRotulos(cfg, { limit } = {}) {
  assertCfg(cfg);
  const q = new URLSearchParams();
  q.set('procesado_printlayout', 'is.false');
  q.set('numero_presupuesto', 'not.is.null');
  q.set('order', 'numero_presupuesto.asc');
  q.set('select', '*');
  if (limit) q.set('limit', String(limit));
  const url = `${cfg.supabaseUrl}/rest/v1/pedido_rotulo?${q.toString()}`;
  const res = await fetchConTiempo(url, {
    method: 'GET',
    headers: { ...authHeaders(cfg), Accept: 'application/json' },
  });
  if (!res.ok) throw await readErr(res, 'REST list rotulo');
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

// Marca el pedido de rótulos como procesado. Idempotente.
async function markProcessedRotulos(cfg, id) {
  assertCfg(cfg);
  const url = `${cfg.supabaseUrl}/rest/v1/pedido_rotulo?id=eq.${encodeURIComponent(id)}`;
  const res = await fetchConTiempo(url, {
    method: 'PATCH',
    headers: {
      ...authHeaders(cfg),
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify({ procesado_printlayout: true }),
  });
  if (!res.ok) throw await readErr(res, 'REST patch rotulo');
  return true;
}

// Upsert del catálogo de planchas (PrintLayout es la fuente de verdad). La tabla
// `planchas_catalogo` tiene `id` como PK; merge-duplicates = insertar o pisar.
// Cada row la arma `catalogRowForTemplate` (renderer) y va tal cual: además del
// tamaño de la foto (wmm/hmm) incluye la geometría del marco —`marco_wmm`,
// `marco_hmm`, `foto_left_mm`, `foto_top_mm` (null si la foto va a sangre)— para
// que la web dibuje la plancha real. Esas columnas deben existir en la tabla.
//
// Las 4 de la ZONA DEL TEXTO (`texto_*`, contrato §14.3) las crea un SQL aparte de
// la web (supabase/fuentes-fotos.sql). Si todavía no se corrió, la base rechaza la
// publicación entera: se publica todo lo demás sin ellas y se devuelve
// `sinZonaTexto: true` para avisarlo.
const COLUMNAS_TEXTO = ['texto_left_mm', 'texto_top_mm', 'texto_wmm', 'texto_hmm'];
async function upsertCatalog(cfg, rows) {
  assertCfg(cfg);
  const list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) return { ok: true };
  try {
    await enviarCatalogo(cfg, list);
    return { ok: true };
  } catch (err) {
    const falta = COLUMNAS_TEXTO.some((c) => err.message.includes(c)) && /PGRST204|42703/.test(err.message);
    if (!falta) throw err;
    await enviarCatalogo(cfg, list.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !COLUMNAS_TEXTO.includes(k)))));
    return { ok: true, sinZonaTexto: true };
  }
}

async function enviarCatalogo(cfg, list) {
  const url = `${cfg.supabaseUrl}/rest/v1/planchas_catalogo`;
  const res = await fetchConTiempo(url, {
    method: 'POST',
    headers: {
      ...authHeaders(cfg),
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(list),
  });
  if (!res.ok) throw await readErr(res, 'Catálogo upsert');
}

// Letras del texto debajo de la foto (tabla `fuentes_fotos`, contrato §14.3).
async function listFuentesFotos(cfg) {
  assertCfg(cfg);
  const res = await fetchConTiempo(`${cfg.supabaseUrl}/rest/v1/fuentes_fotos?select=id,familia,archivo_url,ext`, {
    method: 'GET',
    headers: { ...authHeaders(cfg), Accept: 'application/json' },
  });
  if (!res.ok) throw await readErr(res, 'REST fuentes_fotos');
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

// Lo mismo para la limpieza de archivos viejos: si la tabla no existe (la web
// todavía no corrió su SQL) no hay filas que cuidar → lista vacía. Cualquier
// otra falla tira error (sin saber qué nombra, no se borra nada).
async function listFuentesFotosSiHay(cfg) {
  assertCfg(cfg);
  const res = await fetchConTiempo(`${cfg.supabaseUrl}/rest/v1/fuentes_fotos?select=id,familia,archivo_url&order=id.asc&limit=1000`, {
    method: 'GET',
    headers: { ...authHeaders(cfg), Accept: 'application/json' },
  });
  if (res.status === 404) {
    const detalle = await res.text().catch(() => '');
    if (/PGRST205/.test(detalle)) return [];
    throw new Error(`REST fuentes_fotos 404${detalle ? `: ${detalle.slice(0, 300)}` : ''}`);
  }
  if (!res.ok) throw await readErr(res, 'REST fuentes_fotos');
  const data = await res.json();
  if (!Array.isArray(data)) throw new Error('REST fuentes_fotos: respuesta inesperada');
  if (data.length >= 1000) throw new Error('REST fuentes_fotos: demasiadas filas para revisar');
  return data;
}

// ---- Rótulos: catálogo de modelos (tabla `modelos_rotulos` + bucket público
// `rotulos-modelos`). PrintLayout es la fuente de verdad; la web /rotulos lo lee.

// Caché de lo que se publica para la web: un año, en segundos.
const CACHE_UN_ANIO = 365 * 24 * 60 * 60; // 31536000

// Segundos de `max-age` de una cabecera cache-control (0 si no trae).
function maxAgeDe(cacheControl) {
  const m = /(?:^|[\s,])max-age=(\d+)/i.exec(String(cacheControl || ''));
  return m ? Number(m[1]) : 0;
}

// Sube (o pisa, x-upsert) un objeto a un bucket público.
//
// CACHÉ: se indica con la cabecera `cache-control: max-age=<segundos>` del
// pedido (lo mismo que manda la librería oficial de Supabase cuando el cuerpo
// son bytes). Supabase guarda ese valor y lo devuelve tal cual al pedir el
// archivo. SIN la cabecera guarda "no-cache": nadie puede guardarlo y cada
// visita lo baja entero (así se pasó la cuota de la web en 12/2026).
//
// OJO: con caché largo, un archivo que cambia y conserva el nombre se sigue
// viendo viejo. Por eso quien publica le pone la huella del contenido al nombre
// (ver publicar-web.cjs): archivo distinto = dirección distinta.
async function uploadPublicObject(cfg, bucket, objectPath, buffer, contentType, { cacheSegundos = 0 } = {}) {
  assertCfg(cfg);
  const url = `${cfg.supabaseUrl}/storage/v1/object/${bucket}/${encodeObjectPath(objectPath)}`;
  const headers = {
    ...authHeaders(cfg),
    'Content-Type': contentType || 'application/octet-stream',
    'x-upsert': 'true',
  };
  if (cacheSegundos > 0) headers['cache-control'] = `max-age=${Math.floor(cacheSegundos)}`;
  const res = await fetchConTiempo(url, { method: 'POST', headers, body: buffer }, TIEMPO_ARCHIVOS_MS);
  if (!res.ok) throw await readErr(res, `Storage upload (${objectPath})`);
  return true;
}

// Pide un objeto público como lo pide la web (un GET a su dirección) y dice qué
// contestó: si está y con qué `cache-control`. Baja 1 solo byte (Range).
//   - Se mira el GET y no un HEAD: al HEAD Supabase le contesta otra cabecera
//     que al GET (medido el 28/12/2026 sobre el mismo archivo: "private,
//     no-cache" al HEAD, "no-cache" al GET). La web usa GET.
//   - `cache: 'no-store'` + `cache-control: no-cache`: que conteste la web y no
//     la copia que la propia app pudo haber guardado de un pedido anterior.
// Devuelve { existe, status, cacheControl, maxAge }.
async function publicObjectInfo(cfg, bucket, objectPath) {
  assertCfg(cfg);
  const res = await fetchConTiempo(publicObjectUrl(cfg, bucket, objectPath), {
    method: 'GET',
    cache: 'no-store',
    headers: { 'User-Agent': SERVER_UA, Range: 'bytes=0-0', 'Cache-Control': 'no-cache' },
  });
  // El cuerpo no interesa (1 byte, o el archivo entero si ignoraron el Range).
  try { if (res.body && typeof res.body.cancel === 'function') await res.body.cancel(); } catch (_) { /* ignore */ }
  const cacheControl = res.headers.get('cache-control') || '';
  return { existe: res.ok, status: res.status, cacheControl, maxAge: maxAgeDe(cacheControl) };
}

// URL pública de un objeto de un bucket público.
function publicObjectUrl(cfg, bucket, objectPath) {
  const base = String(cfg.supabaseUrl || '').replace(/\/+$/, '');
  return `${base}/storage/v1/object/public/${bucket}/${encodeObjectPath(objectPath)}`;
}

// Lectura simple de una tabla (GET). Devuelve siempre una lista.
async function leerFilas(cfg, consulta, etiqueta) {
  assertCfg(cfg);
  const res = await fetchConTiempo(`${cfg.supabaseUrl}/rest/v1/${consulta}`, {
    method: 'GET',
    headers: { ...authHeaders(cfg), Accept: 'application/json' },
  });
  if (!res.ok) throw await readErr(res, etiqueta);
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

// Lee una tabla ENTERA, de a páginas. Supabase corta cada respuesta en un máximo
// de filas (1.000 si nadie lo cambió): con una sola lectura, una tabla más larga
// llegaría incompleta SIN avisar, y lo que falte parecería "sin uso". Por eso se
// pide el total (`Prefer: count=exact` → cabecera Content-Range "0-999/1234") y
// se sigue hasta tenerlas todas. `consulta` tiene que traer un `order` estable.
// Si el servidor no informa el total, se sigue hasta una página vacía.
const FILAS_PAGINA = 1000;
async function leerTodas(cfg, consulta, etiqueta) {
  assertCfg(cfg);
  const filas = [];
  for (let vuelta = 0; vuelta < 1000; vuelta += 1) {
    const sep = consulta.includes('?') ? '&' : '?';
    const res = await fetchConTiempo(`${cfg.supabaseUrl}/rest/v1/${consulta}${sep}limit=${FILAS_PAGINA}&offset=${filas.length}`, {
      method: 'GET',
      headers: { ...authHeaders(cfg), Accept: 'application/json', Prefer: 'count=exact' },
    });
    if (!res.ok) throw await readErr(res, etiqueta);
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error(`${etiqueta}: respuesta inesperada`);
    filas.push(...data);
    const total = Number((/\/(\d+)\s*$/.exec(res.headers.get('content-range') || '') || [])[1]);
    if (Number.isFinite(total)) {
      if (filas.length >= total) return filas;
      if (data.length === 0) throw new Error(`${etiqueta}: la tabla tiene ${total} filas y solo llegaron ${filas.length}`);
    } else if (data.length === 0) {
      return filas;
    }
  }
  throw new Error(`${etiqueta}: demasiadas páginas`);
}

// Lo que la web tiene publicado HOY (id + direcciones de los archivos). De acá
// sale qué archivo ya está arriba (no se vuelve a subir), cuál dejó de usarse y
// qué modelos están activos. Solo leen. Enteras, aunque pasen de 1.000 filas.
function listModelosRotulos(cfg) {
  return leerTodas(cfg, 'modelos_rotulos?select=id,numero,nombre,sizes,activo&order=id.asc', 'modelos_rotulos list');
}
function listTipografiasRotulos(cfg) {
  return leerTodas(cfg, 'tipografias_rotulos?select=id,familia,ext,archivo_url,activo&order=id.asc', 'tipografias_rotulos list');
}
// Cambia SOLO la dirección de los archivos de una fila ya publicada (PATCH por
// id): para pasar a caché largo algo que está en la web pero no en el catálogo
// de esta PC, sin tocar nada más de la fila.
async function cambiarDireccionRotulo(cfg, tabla, id, campos) {
  assertCfg(cfg);
  const permitido = { modelos_rotulos: 'sizes', tipografias_rotulos: 'archivo_url' }[tabla];
  const claves = Object.keys(campos || {});
  if (!permitido || claves.length !== 1 || claves[0] !== permitido) throw new Error(`cambio no permitido en ${tabla}`);
  const res = await fetchConTiempo(`${cfg.supabaseUrl}/rest/v1/${tabla}?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { ...authHeaders(cfg), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(campos),
  });
  if (!res.ok) throw await readErr(res, `${tabla} patch`);
  return true;
}
// La fila de UN modelo / UNA tipografía como está AHORA en la web (o null si no
// está). La publicación la vuelve a leer justo antes de trabajar cada una: la
// lista del principio pudo quedar vieja si otra PC publicó mientras tanto.
async function getModeloRotulo(cfg, id) {
  const filas = await leerFilas(
    cfg, `modelos_rotulos?id=eq.${encodeURIComponent(id)}&select=id,numero,nombre,sizes,activo`, 'modelos_rotulos get',
  );
  return filas[0] || null;
}
async function getTipografiaRotulo(cfg, id) {
  const filas = await leerFilas(
    cfg, `tipografias_rotulos?id=eq.${encodeURIComponent(id)}&select=id,familia,ext,archivo_url,activo`, 'tipografias_rotulos get',
  );
  return filas[0] || null;
}
// APAGA un modelo en la web (PATCH activo=false por id): el cliente deja de
// verlo. La fila y sus archivos quedan como están (contrato §16.4: no se borra).
const apagarModeloRotulo = (cfg, id) => apagarFila(cfg, 'modelos_rotulos', id);
// Lo mismo con una tipografía.
const apagarTipografiaRotulo = (cfg, id) => apagarFila(cfg, 'tipografias_rotulos', id);
async function apagarFila(cfg, tabla, id) {
  assertCfg(cfg);
  const mid = String(id || '');
  if (!mid) throw new Error('Falta el id de lo que hay que apagar.');
  const res = await fetchConTiempo(`${cfg.supabaseUrl}/rest/v1/${tabla}?id=eq.${encodeURIComponent(mid)}`, {
    method: 'PATCH',
    headers: { ...authHeaders(cfg), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ activo: false }),
  });
  if (!res.ok) throw await readErr(res, `${tabla} apagar`);
  return true;
}
// ---- Sellos escolares: las tres tablas que publica PrintLayout (contrato §17.2) ----
const COLUMNAS_SELLOS = {
  dibujos_sellos: 'id,codigo,nombre,categoria,svg_url,ancho,alto,activo,orden',
  tipografias_sellos: 'id,familia,archivo_url,activo,orden',
  sugeridos_sellos: 'id,nombre,aparato,orientacion,tipografia_id,mayusculas,datos,dibujo_id,activo,orden',
};
// La que se agrega después (contrato §16.8): hasta que esté, se lee y se escribe sin ella.
const COLUMNAS_NUEVAS_SELLOS = { dibujos_sellos: ['palabras'] };
// Entera, aunque pase de 1.000 filas. Solo lee. `mas` = columnas nuevas que ya están.
function listSellos(cfg, tabla, mas = []) {
  if (!COLUMNAS_SELLOS[tabla]) throw new Error(`tabla de sellos desconocida: ${tabla}`);
  return leerTodas(cfg, `${tabla}?select=${[COLUMNAS_SELLOS[tabla], ...mas].join()}&order=id.asc`, `${tabla} list`);
}
// Escribe filas ENTERAS en un solo pedido: o entran todas o ninguna.
async function upsertSellos(cfg, tabla, rows) {
  assertCfg(cfg);
  const columnas = (COLUMNAS_SELLOS[tabla] || '').split(',').sort().join();
  if (!columnas) throw new Error(`tabla de sellos desconocida: ${tabla}`);
  if (!rows.length) return true;
  const nuevas = (COLUMNAS_NUEVAS_SELLOS[tabla] || []).filter((c) => c in rows[0]);
  const esperadas = [...columnas.split(','), ...nuevas].sort().join();
  if (rows.some((r) => Object.keys(r).sort().join() !== esperadas)) throw new Error(`${tabla}: una fila llegó incompleta, no se escribió nada`);
  const res = await fetchConTiempo(`${cfg.supabaseUrl}/rest/v1/${tabla}`, {
    method: 'POST',
    headers: { ...authHeaders(cfg), 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(rows),
  });
  if (!res.ok) throw await readErr(res, `${tabla} upsert`);
  return true;
}
// Pedidos de rótulos que todavía NO se armaron (tengan o no número de
// presupuesto): para avisar antes de borrar o reemplazar el modelo que usan.
// Solo lee.
function listRotulosSinArmar(cfg) {
  return leerTodas(
    cfg,
    'pedido_rotulo?procesado_printlayout=is.false&select=id,numero_presupuesto,nombre,modelo_id,tipografia_id&order=id.asc',
    'pedido_rotulo sin armar',
  );
}
// La ficha de UN mazo (o null si todavía no está publicada).
async function getMazoBusca2(cfg, id) {
  const filas = await leerFilas(
    cfg, `mazos_busca2?id=eq.${encodeURIComponent(id)}&select=id,preview_path`, 'mazos_busca2 get',
  );
  return filas[0] || null;
}

// Upsert de filas del catálogo de modelos de rótulos (PK id, merge-duplicates).
async function upsertModelosRotulos(cfg, rows) {
  assertCfg(cfg);
  const list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) return true;
  const url = `${cfg.supabaseUrl}/rest/v1/modelos_rotulos`;
  const res = await fetchConTiempo(url, {
    method: 'POST',
    headers: {
      ...authHeaders(cfg),
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(list),
  });
  if (!res.ok) throw await readErr(res, 'modelos_rotulos upsert');
  return true;
}

// Upsert de filas del catálogo de tipografías de rótulos (PK id, merge-duplicates).
async function upsertTipografiasRotulos(cfg, rows) {
  assertCfg(cfg);
  const list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) return true;
  const url = `${cfg.supabaseUrl}/rest/v1/tipografias_rotulos`;
  const res = await fetchConTiempo(url, {
    method: 'POST',
    headers: {
      ...authHeaders(cfg),
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(list),
  });
  if (!res.ok) throw await readErr(res, 'tipografias_rotulos upsert');
  return true;
}

// Upsert de filas del catálogo de mazos "busca2" (PK id, merge-duplicates).
// PrintLayout es la fuente de verdad; la web /busca2 lo lee.
async function upsertMazosBusca2(cfg, rows) {
  assertCfg(cfg);
  const list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) return true;
  const url = `${cfg.supabaseUrl}/rest/v1/mazos_busca2`;
  const res = await fetchConTiempo(url, {
    method: 'POST',
    headers: {
      ...authHeaders(cfg),
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(list),
  });
  if (!res.ok) throw await readErr(res, 'mazos_busca2 upsert');
  return true;
}

// Lista todas las fichas del catálogo de mazos "busca2" (orden por `orden`).
function listMazosBusca2(cfg) {
  return leerTodas(cfg, 'mazos_busca2?select=*&order=orden.asc,id.asc', 'mazos_busca2 list');
}

// Edita campos de una ficha (PATCH por id). `fields` = solo lo que cambia.
async function patchMazoBusca2(cfg, id, fields) {
  assertCfg(cfg);
  const url = `${cfg.supabaseUrl}/rest/v1/mazos_busca2?id=eq.${encodeURIComponent(id)}`;
  const res = await fetchConTiempo(url, {
    method: 'PATCH',
    headers: {
      ...authHeaders(cfg),
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify(fields || {}),
  });
  if (!res.ok) throw await readErr(res, 'mazos_busca2 patch');
  return true;
}

// Borra una ficha del catálogo (DELETE por id). Idempotente.
async function deleteMazoBusca2(cfg, id) {
  assertCfg(cfg);
  const url = `${cfg.supabaseUrl}/rest/v1/mazos_busca2?id=eq.${encodeURIComponent(id)}`;
  const res = await fetchConTiempo(url, {
    method: 'DELETE',
    headers: { ...authHeaders(cfg), Prefer: 'return=minimal' },
  });
  if (!res.ok) throw await readErr(res, 'mazos_busca2 delete');
  return true;
}

// Borra objetos de un bucket público (DELETE /storage/v1/object/<bucket>).
async function removePublicObject(cfg, bucket, objectPaths) {
  assertCfg(cfg);
  const list = (Array.isArray(objectPaths) ? objectPaths : [objectPaths]).filter(Boolean);
  if (list.length === 0) return true;
  const url = `${cfg.supabaseUrl}/storage/v1/object/${bucket}`;
  const res = await fetchConTiempo(url, {
    method: 'DELETE',
    headers: { ...authHeaders(cfg), 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: list }),
  });
  if (!res.ok) throw await readErr(res, `Storage DELETE (${bucket})`);
  return true;
}

// ---- Listado de un bucket (solo lee) ----
// POST /storage/v1/object/list/<bucket> con { prefix, limit, offset, sortBy }.
// Medido contra el Supabase real el 28/12/2026:
//   - devuelve UN nivel: los archivos de `prefix` y sus carpetas (estas con
//     `id: null` y sin fechas);
//   - de cada archivo trae `updated_at` y `version`, que CAMBIAN cada vez que se
//     lo vuelve a subir con x-upsert (`created_at` queda como estaba);
//   - la respuesta trae la cabecera `Date` (la hora del servidor).
const LISTA_PAGINA = 1000;
const LISTA_A_LA_VEZ = 6;
async function listarNivel(cfg, bucket, prefijo) {
  const items = [];
  let fecha = null;
  for (let offset = 0; offset < 200 * LISTA_PAGINA; offset += LISTA_PAGINA) {
    const res = await fetchConTiempo(`${cfg.supabaseUrl}/storage/v1/object/list/${bucket}`, {
      method: 'POST',
      headers: { ...authHeaders(cfg), 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix: prefijo, limit: LISTA_PAGINA, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    if (!res.ok) throw await readErr(res, `Storage list (${bucket})`);
    const t = Date.parse(res.headers.get('date') || '');
    if (Number.isFinite(t)) fecha = t;
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error(`Storage list (${bucket}): respuesta inesperada`);
    items.push(...data);
    if (data.length < LISTA_PAGINA) break;
  }
  return { items, fecha };
}

// Todos los archivos de un bucket, mirando hasta `niveles` carpetas hacia
// adentro (0 = solo los sueltos de la raíz).
//   → { archivos: [{ ruta, sello }], ahora }
//   sello = cambia cuando el archivo se vuelve a subir (aunque sea igual).
//   ahora = la hora del SERVIDOR en milisegundos (la de esta PC si no vino): con
//           esa se cuenta el día de espera antes de borrar un archivo viejo, así
//           un reloj mal puesto en la PC no adelanta ningún borrado.
async function listarBucket(cfg, bucket, { niveles = 0 } = {}) {
  assertCfg(cfg);
  const archivos = [];
  let ahora = null;
  let carpetas = [''];
  for (let nivel = 0; nivel <= niveles && carpetas.length > 0; nivel++) {
    const siguientes = [];
    for (let i = 0; i < carpetas.length; i += LISTA_A_LA_VEZ) {
      const tanda = carpetas.slice(i, i + LISTA_A_LA_VEZ);
      const res = await Promise.all(tanda.map((c) => listarNivel(cfg, bucket, c)));
      res.forEach((r, n) => {
        if (r.fecha != null) ahora = r.fecha;
        for (const it of r.items) {
          if (!it || !it.name) continue;
          if (it.id == null) siguientes.push(`${tanda[n]}${it.name}/`);
          else archivos.push({ ruta: `${tanda[n]}${it.name}`, sello: `${it.updated_at || ''}|${it.version || ''}` });
        }
      });
    }
    carpetas = siguientes;
  }
  return { archivos, ahora: ahora != null ? ahora : Date.now() };
}

// Upsert de una clave de configuración (tabla key-value `config_fotos`, PK clave).
async function upsertConfig(cfg, clave, valor) {
  assertCfg(cfg);
  const url = `${cfg.supabaseUrl}/rest/v1/config_fotos`;
  const res = await fetchConTiempo(url, {
    method: 'POST',
    headers: {
      ...authHeaders(cfg),
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify([{ clave, valor }]),
  });
  if (!res.ok) throw await readErr(res, 'config_fotos upsert');
  return true;
}

// ---- Tarjetas: tabla `pedidos` (contrato WEB-CRM §12) ----
// Pendientes: no procesados por PrintLayout Y con número de presupuesto (el CRM
// lo carga antes). Más viejos primero. NO se mira ni se toca `impreso` (es de
// TarjetasApp).
async function listPendingTarjetas(cfg, { limit } = {}) {
  assertCfg(cfg);
  const q = new URLSearchParams();
  q.set('procesado_printlayout', 'is.false');
  q.set('numero_presupuesto', 'not.is.null');
  q.set('order', 'created_at.asc');
  q.set('select', '*');
  if (limit) q.set('limit', String(limit));
  const url = `${cfg.supabaseUrl}/rest/v1/pedidos?${q.toString()}`;
  const res = await fetchConTiempo(url, {
    method: 'GET',
    headers: { ...authHeaders(cfg), Accept: 'application/json' },
  });
  if (!res.ok) throw await readErr(res, 'REST list tarjetas');
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

// Marca el pedido de tarjetas como armado por PrintLayout. Idempotente. Solo
// toca `procesado_printlayout` (nunca `impreso`).
async function markProcessedTarjetas(cfg, id) {
  assertCfg(cfg);
  const url = `${cfg.supabaseUrl}/rest/v1/pedidos?id=eq.${encodeURIComponent(id)}`;
  const res = await fetchConTiempo(url, {
    method: 'PATCH',
    headers: {
      ...authHeaders(cfg),
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify({ procesado_printlayout: true }),
  });
  if (!res.ok) throw await readErr(res, 'REST patch tarjetas');
  return true;
}

// "Volver a armar" (panel): desmarca el pedido para que PrintLayout lo arme de
// nuevo. Solo toca `procesado_printlayout` (nunca `impreso`). Lo dispara el
// operador con un botón y una confirmación.
async function unmarkTarjetas(cfg, id) {
  assertCfg(cfg);
  const url = `${cfg.supabaseUrl}/rest/v1/pedidos?id=eq.${encodeURIComponent(id)}`;
  const res = await fetchConTiempo(url, {
    method: 'PATCH',
    headers: {
      ...authHeaders(cfg),
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify({ procesado_printlayout: false }),
  });
  if (!res.ok) throw await readErr(res, 'REST desmarcar tarjetas');
  return true;
}

// Pedidos de tarjetas YA armados por PrintLayout, los más nuevos primero (para
// elegir cuál volver a armar). Con `numero`, solo ese presupuesto. Solo lee.
async function listProcessedTarjetas(cfg, { numero = null, limit = 15 } = {}) {
  assertCfg(cfg);
  const q = new URLSearchParams();
  q.set('procesado_printlayout', 'is.true');
  const n = numero == null ? '' : String(numero).trim().replace(/^PR-?/i, '');
  if (n) {
    if (!/^[A-Za-z0-9_-]{1,30}$/.test(n)) throw new Error(`Número de presupuesto inválido: ${numero}`);
    q.set('numero_presupuesto', `eq.${n}`);
  } else {
    q.set('numero_presupuesto', 'not.is.null');
  }
  q.set('order', 'created_at.desc');
  q.set('select', 'id,numero_presupuesto,cantidad,created_at,impreso');
  q.set('limit', String(Math.max(1, Math.min(50, Number(limit) || 15))));
  const url = `${cfg.supabaseUrl}/rest/v1/pedidos?${q.toString()}`;
  const res = await fetchConTiempo(url, {
    method: 'GET',
    headers: { ...authHeaders(cfg), Accept: 'application/json' },
  });
  if (!res.ok) throw await readErr(res, 'REST armados tarjetas');
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

// Catálogo de papeles de tarjetas (`tarjetas_web`): de acá sale el nombre del
// papel y si es laminado (nunca del texto del pedido).
async function listCatalogoTarjetas(cfg) {
  assertCfg(cfg);
  const url = `${cfg.supabaseUrl}/rest/v1/tarjetas_web?select=*`;
  const res = await fetchConTiempo(url, {
    method: 'GET',
    headers: { ...authHeaders(cfg), Accept: 'application/json' },
  });
  if (!res.ok) throw await readErr(res, 'REST tarjetas_web');
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

// Baja un objeto de un bucket privado (`logos`, `disenos`). Devuelve un Buffer.
async function downloadBucketObject(cfg, bucket, objectPath) {
  assertCfg(cfg);
  if (!/^[a-z0-9_-]+$/i.test(String(bucket || ''))) throw new Error(`bucket inválido: ${bucket}`);
  const url = `${cfg.supabaseUrl}/storage/v1/object/${bucket}/${encodeObjectPath(objectPath)}`;
  const res = await fetchConTiempo(url, { method: 'GET', headers: authHeaders(cfg) }, TIEMPO_ARCHIVOS_MS);
  if (!res.ok) throw await readErr(res, `Storage GET (${bucket}/${objectPath})`);
  const buf = Buffer.from(await res.arrayBuffer());
  assertComplete(res, buf, `${bucket}/${objectPath}`);
  return buf;
}

// ---- "Tomar" un pedido (dos PCs con la misma cola prendida) ----
// Ver docs/propuesta-cola-dos-pcs.md. Solo se usa si la opción `tomarPedidos`
// está prendida Y la tabla tiene las columnas tomado_por / tomado_at.
const TABLAS_TOMABLES = new Set(['pedido_fotos', 'pedido_dobble', 'pedido_rotulo', 'pedidos']);

function assertTabla(tabla) {
  if (!TABLAS_TOMABLES.has(tabla)) throw new Error(`tabla no tomable: ${tabla}`);
}

// Valor entre comillas para un filtro `or=(...)` de PostgREST (el nombre de la
// PC o la fecha pueden traer puntos, dos puntos o comas).
function citado(v) {
  return `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

// ¿La tabla tiene las columnas para tomar pedidos? Solo LEE (limit=0: no trae
// filas). true / false (la columna no existe); otro error → excepción.
async function hayColumnaTomado(cfg, tabla) {
  assertCfg(cfg);
  assertTabla(tabla);
  const url = `${cfg.supabaseUrl}/rest/v1/${tabla}?select=id,tomado_por,tomado_at&limit=0`;
  const res = await fetchConTiempo(url, {
    method: 'GET',
    headers: { ...authHeaders(cfg), Accept: 'application/json' },
  });
  if (res.ok) return true;
  let body = '';
  try { body = await res.text(); } catch (_) { /* ignore */ }
  if (res.status === 400 && (/"42703"|PGRST204/.test(body) || /tomado_(por|at)/.test(body))) return false;
  throw new Error(`REST columnas (${tabla}) ${res.status}${body ? `: ${body.slice(0, 300)}` : ''}`);
}

// De esas columnas, cuáles tiene la tabla. Solo LEE (limit=0). Si no se puede saber, lanza.
async function columnasQueHay(cfg, tabla, columnas) {
  assertCfg(cfg);
  const hay = await Promise.all(columnas.map(async (c) => {
    if (!/^[a-z0-9_]+$/.test(c)) throw new Error(`columna rara: ${c}`);
    const res = await fetchConTiempo(`${cfg.supabaseUrl}/rest/v1/${tabla}?select=${c}&limit=0`, { method: 'GET', headers: { ...authHeaders(cfg), Accept: 'application/json' } });
    if (res.ok) return true;
    let body = '';
    try { body = await res.text(); } catch (_) { /* ignore */ }
    if (res.status === 400 && /"42703"|PGRST204/.test(body)) return false;
    throw new Error(`REST columnas (${tabla}) ${res.status}${body ? `: ${body.slice(0, 300)}` : ''}`);
  }));
  return columnas.filter((_, i) => hay[i]);
}

// Toma el pedido para esta PC: PATCH filtrado que solo cambia la fila si sigue
// sin procesar Y (nadie la tiene, la tiene esta misma PC, o la toma venció).
// Devuelve true si la fila quedó tomada por esta PC (la respuesta trae la fila),
// false si la tiene otra PC (la respuesta viene vacía).
async function tomarPedido(cfg, tabla, id, maquina, venceMin = 30) {
  assertCfg(cfg);
  assertTabla(tabla);
  const ahora = new Date(Date.now());
  const limite = new Date(ahora.getTime() - venceMin * 60 * 1000).toISOString();
  const q = new URLSearchParams();
  q.set('id', `eq.${id}`);
  q.set('procesado_printlayout', 'is.false');
  q.set('or', `(tomado_por.is.null,tomado_por.eq.${citado(maquina)},tomado_at.lt.${citado(limite)})`);
  q.set('select', 'id');
  const res = await fetchConTiempo(`${cfg.supabaseUrl}/rest/v1/${tabla}?${q.toString()}`, {
    method: 'PATCH',
    headers: {
      ...authHeaders(cfg),
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({ tomado_por: String(maquina), tomado_at: ahora.toISOString() }),
  });
  if (!res.ok) throw await readErr(res, `REST tomar (${tabla})`);
  const data = await res.json();
  return Array.isArray(data) && data.length > 0;
}

// Suelta el pedido (falló el armado): solo si lo tiene esta PC.
async function liberarPedido(cfg, tabla, id, maquina) {
  assertCfg(cfg);
  assertTabla(tabla);
  const q = new URLSearchParams();
  q.set('id', `eq.${id}`);
  q.set('tomado_por', `eq.${maquina}`);
  const res = await fetchConTiempo(`${cfg.supabaseUrl}/rest/v1/${tabla}?${q.toString()}`, {
    method: 'PATCH',
    headers: { ...authHeaders(cfg), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ tomado_por: null, tomado_at: null }),
  });
  if (!res.ok) throw await readErr(res, `REST liberar (${tabla})`);
  return true;
}

module.exports = {
  SERVER_UA,
  hayColumnaTomado,
  tomarPedido,
  liberarPedido,
  fetchConTiempo,
  // Solo para los tests: achicar los tiempos máximos.
  __setTiempos: (ms, msArchivos = ms) => { TIEMPO_MS = ms; TIEMPO_ARCHIVOS_MS = msArchivos; },
  listPendingOrders,
  downloadObject,
  markProcessed,
  removeObjects,
  upsertCatalog,
  listFuentesFotos,
  listFuentesFotosSiHay,
  upsertConfig,
  // Rótulos
  CACHE_UN_ANIO,
  maxAgeDe,
  uploadPublicObject,
  publicObjectInfo,
  publicObjectUrl,
  listModelosRotulos,
  listTipografiasRotulos,
  getModeloRotulo,
  getTipografiaRotulo,
  apagarModeloRotulo,
  apagarTipografiaRotulo,
  listRotulosSinArmar,
  listSellos,
  columnasQueHay,
  upsertSellos,
  listarBucket,
  cambiarDireccionRotulo,
  upsertModelosRotulos,
  upsertTipografiasRotulos,
  upsertMazosBusca2,
  listMazosBusca2,
  getMazoBusca2,
  patchMazoBusca2,
  deleteMazoBusca2,
  removePublicObject,
  // Dobble
  listPendingDobble,
  downloadDobbleObject,
  markProcessedDobble,
  removeDobbleObjects,
  // Rótulos (pedidos con receta inline)
  listPendingRotulos,
  markProcessedRotulos,
  // Tarjetas (tabla pedidos)
  listPendingTarjetas,
  markProcessedTarjetas,
  unmarkTarjetas,
  listProcessedTarjetas,
  listCatalogoTarjetas,
  downloadBucketObject,
};
