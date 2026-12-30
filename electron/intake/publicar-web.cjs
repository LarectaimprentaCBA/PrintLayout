// Publicación de archivos para la web (buckets públicos de Supabase) CON CACHÉ.
//
// Qué resuelve (orden del 28/12/2026): los archivos se subían sin indicar caché
// y Supabase los entregaba con "no-cache": cada visita los bajaba enteros y la
// web se pasó de la cuota. Ahora:
//
//   1. Se suben con caché de UN AÑO (supabase.uploadPublicObject).
//   2. El nombre lleva la HUELLA del contenido (sha-256, 12 letras):
//        rotulos-modelos/<modelo>/<tamaño>-<huella>.<ext>
//        rotulos-fuentes/<tipografía>-<huella>.<ext>
//        mazos-busca2/<mazo>-<huella>.png
//      Archivo distinto = dirección distinta, así nadie se queda viendo uno
//      viejo guardado. Archivo igual = misma dirección = NO se vuelve a subir.
//   3. El orden, porque la web está en vivo: primero se sube el archivo nuevo,
//      JUSTO ANTES de escribir la fila se pide cada archivo que va a nombrar
//      (también el que "no cambió") y recién entonces se escribe la tabla. En
//      ningún momento la tabla apunta a un archivo que no existe; si algo falla
//      a mitad, queda todo como estaba.
//
// Y para no romper la web (segunda orden del 28/12/2026):
//
//   4. El archivo viejo NO se borra en la misma publicación: la web guarda el
//      catálogo unos minutos y las pestañas abiertas siguen pidiendo la
//      dirección de antes. Cada publicación termina con una LIMPIEZA
//      (limpiarBucket) que borra solo lo que las tablas dejaron de nombrar hace
//      MÁS DE UN DÍA. Esa misma pasada se lleva los archivos sueltos que antes
//      quedaban para siempre (corte entre la tabla y el borrado, borrado que
//      falló, arte que cambió dos veces).
//   5. Si en esta PC FALTA un archivo del catálogo, lo publicado de ese tamaño
//      no se toca (ni la tabla ni el archivo) y se informa con nombre.
//   6. Cada fila se vuelve a leer justo antes de trabajarla: la lista del
//      principio pudo quedar vieja si otra PC publicó mientras tanto.
//
// Y para que publicar no pueda romper nada (orden del 29/12/2026):
//
//   7. Qué archivo nombra una dirección se saca de su FORMA
//      (…/storage/v1/object/public/<bucket>/<ruta>), no de comparar el dominio
//      con el de la configuración: una PC con la dirección cargada distinto
//      (barra final, mayúsculas, http, otro dominio del proyecto) veía todo "sin
//      uso". Si una dirección de la tabla no se entiende, esa pasada NO borra.
//   8. La limpieza solo borra archivos que ESTA APP subió: los de su registro
//      (crearAnotador). Lo que subió otro —las imágenes del panel de la web al
//      bucket de mazos— no se borra nunca. Y la tabla se vuelve a leer justo
//      antes de cada borrado, entera aunque pase de 1.000 filas.
//   9. Un modelo ACTIVO en la web que el catálogo de esta PC no tiene se apaga
//      (activo = false) al publicar, con la lista confirmada por el operador
//      (compararConLaWeb → publicarRotulos({ apagar })). La fila no se borra.
//
// Lo ya publicado con el nombre viejo (sin huella) se renueva solo: su dirección
// no coincide con la nueva, así que la próxima publicación lo sube con caché y
// cambia la tabla. Y lo que está en la web pero NO en el catálogo de esta PC (un
// modelo que se borró acá después de publicarlo) también pasa a caché largo: se
// baja el archivo publicado y se vuelve a subir igual, con nombre nuevo
// (renovarArchivo); de la fila solo cambia la dirección.
//
// No toca cómo se arma ni cómo se imprime nada: solo cómo se publican archivos.
// `supabase` (el cliente) llega por parámetro para poder probarlo sin red real.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { leerJson, escribirJson } = require('../json-safe.cjs');
const { limpiarCubre } = require('../rotulos-modelo.cjs');

const BUCKET_MODELOS = 'rotulos-modelos';
const BUCKET_FUENTES = 'rotulos-fuentes';
const BUCKET_MAZOS = 'mazos-busca2';
const BUCKET_SELLOS_DIBUJOS = 'sellos-dibujos'; // estos dos: publicar-sellos.cjs
const BUCKET_SELLOS_FUENTES = 'sellos-fuentes';
const SIZE_KEYS = ['grande', 'intermedio', 'chico'];
const NOMBRE_TAMANO = { grande: 'grande', intermedio: 'mediano', chico: 'chico' };
// Lo que espera un archivo viejo antes de borrarse.
const UN_DIA_MS = 24 * 60 * 60 * 1000;

// Huella del contenido: 12 letras del sha-256 (48 bits; solo tiene que
// distinguir las versiones de UN mismo archivo).
function huella(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);
}

// ¿El nombre ya lleva huella? (lo subió esta versión, con caché largo)
function tieneHuella(ruta) {
  return /-[0-9a-f]{12}\.[a-z0-9]+$/i.test(String(ruta || ''));
}

// ---- Direcciones: se entienden por su FORMA ----
//
// Una dirección de Storage tiene siempre el mismo camino, esté escrito el
// dominio como esté:   …/storage/v1/object/public/<bucket>/<ruta>
// (y las variantes que nombran el mismo archivo: object/sign,
// object/authenticated y render/image/…). NO se compara con el dominio de la
// configuración: si en una PC está cargado distinto, las direcciones de la
// tabla dejarían de "ser nuestras" y todo parecería sin uso.
const FORMA_STORAGE = /\/storage\/v1\/(?:object|render\/image)\/(?:public|sign|authenticated)\/([^/?#]+)\/([^?#]+)/i;

// Qué nombra una dirección guardada en una tabla:
//   { tipo: 'nada' }                    vacía
//   { tipo: 'archivo', bucket, ruta }   un archivo de un bucket
//   { tipo: 'ajena', nombre }           no es de Storage (la sirve otro sitio);
//                                       `nombre` = el nombre del archivo
//   { tipo: 'rara' }                    parece de Storage pero no se entiende
function leerDireccion(valor) {
  if (valor == null) return { tipo: 'nada' };
  if (typeof valor !== 'string') return { tipo: 'rara' };
  const u = valor.trim();
  if (!u) return { tipo: 'nada' };
  const m = FORMA_STORAGE.exec(u);
  if (m) {
    try {
      const bucket = decodeURIComponent(m[1]);
      const partes = m[2].split('/').map(decodeURIComponent);
      if (partes.some((p) => !p || p === '.' || p === '..')) return { tipo: 'rara' };
      return { tipo: 'archivo', bucket, ruta: partes.join('/') };
    } catch (_) {
      return { tipo: 'rara' };
    }
  }
  // Nombra Storage pero no con su forma (cortada, o metida codificada dentro de
  // otra dirección, como …/image?url=https%3A%2F%2F…%2Fstorage%2Fv1%2F…): no se
  // puede saber qué archivo es.
  if (/\/storage\/v1\//i.test(u) || /storage%2Fv1%2F/i.test(u)) return { tipo: 'rara' };
  const sinCola = u.split(/[?#]/)[0];
  let nombre = sinCola.slice(sinCola.lastIndexOf('/') + 1);
  try { nombre = decodeURIComponent(nombre); } catch (_) { /* queda como está */ }
  return { tipo: 'ajena', nombre };
}

// Ruta dentro de `bucket` que nombra una dirección, o null si nombra otra cosa
// (otro bucket, otro sitio, o no se entiende): lo que no es de ese bucket no se
// toca.
function rutaEnBucket(bucket, url) {
  const d = leerDireccion(url);
  return (d.tipo === 'archivo' && d.bucket === bucket) ? d.ruta : null;
}

// ---- Un archivo: subir y comprobar ----

const esLargo = (supabase, info) => info.maxAge >= supabase.CACHE_UN_ANIO;
const subir = (supabase, cfg, a) => supabase.uploadPublicObject(
  cfg, a.bucket, a.ruta, a.buf, a.contentType, { cacheSegundos: supabase.CACHE_UN_ANIO },
);

// Paso 1: el archivo se sube SOLO si la fila no nombra ya esta misma dirección
// (mismo contenido = misma dirección). No toca la tabla.
async function subirSiCambio(supabase, cfg, { bucket, ruta, buf, contentType, urlActual }) {
  const a = {
    bucket, ruta, buf, contentType,
    url: supabase.publicObjectUrl(cfg, bucket, ruta),
    subido: false, cacheControl: '', cacheLargo: false,
  };
  // Mismo archivo = misma RUTA (aunque la fila tenga el dominio escrito distinto).
  if (rutaEnBucket(bucket, urlActual) !== ruta) {
    await subir(supabase, cfg, a);
    a.subido = true;
  }
  return a;
}

// Paso 2, JUSTO ANTES de escribir la fila: cada archivo que la fila va a nombrar
// tiene que responder en su dirección. También el que "no cambió": otra PC pudo
// publicar y borrarlo desde que se leyó la tabla. El que no responde —o quedó
// sin caché largo— se sube ahí mismo y se vuelve a pedir. Si aun así no
// responde tira error, y quien llama NO escribe la fila.
async function comprobarArchivos(supabase, cfg, archivos) {
  const res = await Promise.allSettled(archivos.map(async (a) => {
    let info = await supabase.publicObjectInfo(cfg, a.bucket, a.ruta);
    if (!a.subido && (!info.existe || !esLargo(supabase, info))) {
      await subir(supabase, cfg, a);
      a.subido = true;
      info = await supabase.publicObjectInfo(cfg, a.bucket, a.ruta);
    }
    if (!info.existe) {
      throw new Error(`el archivo se subió pero su dirección no responde (${info.status}); en la web quedó todo como estaba`);
    }
    a.cacheControl = info.cacheControl;
    a.cacheLargo = esLargo(supabase, info);
  }));
  const mal = res.find((r) => r.status === 'rejected');
  if (mal) throw mal.reason;
}

// Los dos pasos seguidos, para cuando la fila nombra un solo archivo.
async function asegurarArchivo(supabase, cfg, datos) {
  const a = await subirSiCambio(supabase, cfg, datos);
  await comprobarArchivos(supabase, cfg, [a]);
  return a;
}

function tipoPorExt(ext) {
  const e = String(ext || '').toLowerCase();
  return {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    ttf: 'font/ttf', otf: 'font/otf', ttc: 'font/collection',
  }[e] || 'application/octet-stream';
}

// Pasa a caché largo un archivo YA publicado del que no se tiene el original:
// lo baja del bucket y lo sube igual, byte por byte, con la huella en el nombre.
//   urlActual   = la dirección que nombra la tabla
//   esPropio    = (ruta) => ¿es un archivo de esta fila? (lo ajeno no se toca)
//   nombreNuevo = (huella, ext) => ruta nueva dentro del bucket
// Devuelve { estado: 'ajena' } o { estado: 'ya' | 'renovada', url, vieja, r }.
// No toca la tabla: eso lo hace quien llama. El viejo no se borra (limpieza).
async function renovarArchivo(supabase, cfg, { bucket, urlActual, esPropio, nombreNuevo }) {
  const vieja = rutaEnBucket(bucket, urlActual);
  if (!vieja || !esPropio(vieja)) return { estado: 'ajena' };
  if (tieneHuella(vieja)) {
    const info = await supabase.publicObjectInfo(cfg, bucket, vieja);
    if (info.existe && esLargo(supabase, info)) {
      return { estado: 'ya', url: urlActual, vieja, r: { subido: false, cacheControl: info.cacheControl, cacheLargo: true } };
    }
  }
  const buf = await supabase.downloadBucketObject(cfg, bucket, vieja);
  const ext = (/\.([a-z0-9]+)$/i.exec(vieja) || [])[1] || 'bin';
  const r = await asegurarArchivo(supabase, cfg, {
    bucket, ruta: nombreNuevo(huella(buf), ext.toLowerCase()), buf, contentType: tipoPorExt(ext), urlActual: null,
  });
  return { estado: 'renovada', url: r.url, vieja, r };
}

// Anota en el resumen cómo quedó un archivo.
function anotar(result, nombre, r) {
  if (r.subido) result.archivosSubidos += 1; else result.archivosSinCambios += 1;
  if (r.cacheLargo) result.cacheControl = r.cacheControl;
  else result.sinCacheLargo.push({ archivo: nombre, cacheControl: r.cacheControl || '(sin cabecera)' });
}

// ¿Está el archivo en esta PC? (uno vacío cuenta como que falta: publicarlo
// rompería la web)
function estaEnDisco(filePath) {
  try { return fs.statSync(filePath).size > 0; } catch (_) { return false; }
}

// ---- Los archivos viejos: el registro de esta PC y la limpieza ----

// El proyecto, sin depender de cómo esté escrita la dirección (barra final,
// mayúsculas, http/https): el dominio.
function claveProyecto(cfg) {
  const u = String(cfg?.supabaseUrl || '').trim();
  try { return new URL(u).host.toLowerCase(); } catch (_) { return u.toLowerCase().replace(/\/+$/, ''); }
}

// El REGISTRO de esta PC (userData/web-archivos-viejos.json): los archivos que
// ESTA APP subió a los buckets. Es lo único que la limpieza puede borrar; lo que
// no está acá (lo subió otro: el panel de la web, otra PC) no se toca nunca.
//   { v: 2, proyectos: { '<dominio>': { '<bucket>/<ruta>': { desde, visto?, sello? } } } }
//   desde         = cuándo entró al registro (hora de esta PC; solo informa)
//   visto + sello = desde cuándo las tablas NO lo nombran (hora del servidor) y
//                   cómo era el archivo entonces. Sin `visto` = está en uso.
// Un archivo entra al registro cuando esta app lo sube, o cuando lo publicado
// tiene exactamente el nombre que la app le pone a SU archivo (el nombre sale
// de la huella del contenido que hay en esta PC).
// El registro de la 0.1.250 (v 1) anotaba otra cosa: lo que había visto sin
// nombrar. De eso se conserva lo de los dos buckets de rótulos —ahí solo sube
// PrintLayout—; lo del bucket de mazos se descarta (ahí también sube la web).
// Sin `archivo` registra en memoria (nunca llega a borrar nada: lado seguro).
function crearAnotador(archivo) {
  const vacio = () => ({ v: 2, proyectos: {} });
  let memoria = vacio();
  const forma = (d) => !!d && typeof d === 'object' && !!d.proyectos && typeof d.proyectos === 'object';
  const aV2 = (d) => {
    if (d.v === 2) return d;
    const out = vacio();
    for (const [url, proy] of Object.entries(d.proyectos || {})) {
      const clave = claveProyecto({ supabaseUrl: url });
      const destino = out.proyectos[clave] || (out.proyectos[clave] = {});
      for (const [k, e] of Object.entries(proy || {})) {
        if (!e || !Number.isFinite(e.visto)) continue;
        if (!k.startsWith(`${BUCKET_MODELOS}/`) && !k.startsWith(`${BUCKET_FUENTES}/`)) continue;
        destino[k] = { desde: e.visto, visto: e.visto, sello: String(e.sello || '') };
      }
    }
    return out;
  };
  const leerTodo = () => {
    if (!archivo) return memoria;
    const r = leerJson(archivo, { validar: forma, etiqueta: 'web-archivos-viejos' });
    return (r.estado === 'ok' || r.estado === 'bak') ? aV2(r.datos) : vacio();
  };
  const escribirTodo = (todo) => {
    if (archivo) escribirJson(archivo, todo, { etiqueta: 'web-archivos-viejos' });
    else memoria = todo;
  };
  const limpio = (e) => {
    const out = { desde: Number.isFinite(e?.desde) ? e.desde : Date.now() };
    if (Number.isFinite(e?.visto)) { out.visto = e.visto; out.sello = String(e.sello || ''); }
    return out;
  };
  return {
    // → { '<ruta>': { desde, visto?, sello? } } de ese bucket
    leer(cfg, bucket) {
      const proy = leerTodo().proyectos[claveProyecto(cfg)] || {};
      const pref = `${bucket}/`;
      const out = {};
      for (const [k, e] of Object.entries(proy)) if (k.startsWith(pref) && e) out[k.slice(pref.length)] = limpio(e);
      return out;
    },
    // Reemplaza el registro de ese bucket.
    guardar(cfg, bucket, mapa) {
      const todo = leerTodo();
      const clave = claveProyecto(cfg);
      const proy = { ...(todo.proyectos[clave] || {}) };
      const pref = `${bucket}/`;
      for (const k of Object.keys(proy)) if (k.startsWith(pref)) delete proy[k];
      for (const [ruta, e] of Object.entries(mapa)) proy[pref + ruta] = limpio(e);
      escribirTodo({ v: 2, proyectos: { ...todo.proyectos, [clave]: proy } });
    },
    // Suma al registro archivos que esta app subió (los que ya estaban quedan
    // como estaban). Devuelve cuántos entraron.
    registrar(cfg, bucket, rutas) {
      const nuevas = [...new Set(rutas)].filter(Boolean);
      if (nuevas.length === 0) return 0;
      const todo = leerTodo();
      const clave = claveProyecto(cfg);
      const proy = { ...(todo.proyectos[clave] || {}) };
      let n = 0;
      for (const ruta of nuevas) {
        const k = `${bucket}/${ruta}`;
        if (proy[k]) continue;
        proy[k] = { desde: Date.now() };
        n += 1;
      }
      if (n > 0 || todo.v !== 2) escribirTodo({ v: 2, proyectos: { ...todo.proyectos, [clave]: proy } });
      return n;
    },
  };
}

// ¿El nombre tiene la forma de un archivo subido por PrintLayout? Devuelve
// { id, conHuella } o null. Segunda traba: aunque esté en el registro, lo que no
// tiene esa forma no se borra.
const FORMAS = {
  [BUCKET_MODELOS]: (ruta) => {
    const m = /^([^/]+)\/(grande|intermedio|chico)(-[0-9a-f]{12})?\.(png|jpe?g)$/i.exec(ruta);
    return m ? { id: m[1], conHuella: !!m[3] } : null;
  },
  [BUCKET_FUENTES]: (ruta) => {
    const m = /^([^/]+?)(-[0-9a-f]{12})?\.(ttf|otf|ttc)$/i.exec(ruta);
    return m ? { id: m[1], conHuella: !!m[2] } : null;
  },
  [BUCKET_MAZOS]: (ruta) => {
    const m = /^([^/]+?)(-[0-9a-f]{12})?\.png$/i.exec(ruta);
    return m ? { id: m[1], conHuella: !!m[2] } : null;
  },
  [BUCKET_SELLOS_DIBUJOS]: (ruta) => { const m = /^([^/]+)-[0-9a-f]{12}\.svg$/.exec(ruta); return m ? { id: m[1], conHuella: true } : null; },
  [BUCKET_SELLOS_FUENTES]: (ruta) => { const m = /^([^/]+)-[0-9a-f]{12}\.ttf$/.exec(ruta); return m ? { id: m[1], conHuella: true } : null; },
};
// Carpetas hacia adentro que se miran al listar (el arte va en <modelo>/).
const NIVELES = { [BUCKET_MODELOS]: 1, [BUCKET_FUENTES]: 0, [BUCKET_MAZOS]: 0, [BUCKET_SELLOS_DIBUJOS]: 0, [BUCKET_SELLOS_FUENTES]: 0 };

// Las direcciones que guardan las filas de cada tabla, con a quién pertenecen
// (para poder decirlo en pantalla).
function paresDeModelos(filas) {
  const out = [];
  for (const f of filas || []) {
    const quien = `el modelo «${modeloDeLaWeb(f)}»`;
    let sizes = f?.sizes;
    let roto = false;
    if (typeof sizes === 'string') { try { sizes = JSON.parse(sizes); } catch (_) { roto = true; } }
    if (!roto && sizes == null) continue;
    // `sizes` que no es una lista de tamaños: no se sabe qué archivos nombra.
    if (roto || typeof sizes !== 'object' || Array.isArray(sizes)) { out.push({ quien, direccion: { ilegible: true } }); continue; }
    for (const [k, t] of Object.entries(sizes)) {
      if (t == null) continue;
      out.push({ quien: `${quien} (${NOMBRE_TAMANO[k] || k})`, direccion: typeof t === 'object' ? t.arte_url : { ilegible: true } });
    }
  }
  return out;
}
const paresDeFuentes = (filas) => (filas || []).map((f) => ({ quien: `la tipografía «${f?.familia || f?.id}»`, direccion: f?.archivo_url }));
const paresDeFuentesFotos = (filas) => (filas || []).map((f) => ({ quien: `la letra de fotos «${f?.familia || f?.id}»`, direccion: f?.archivo_url }));
// Cómo se nombra un modelo publicado: su número y, si tiene otro, su nombre.
function modeloDeLaWeb(f) {
  const [numero, nombre] = [String(f?.numero || '').trim(), String(f?.nombre || '').trim()];
  return numero && nombre && numero !== nombre ? `${numero} ${nombre}` : nombre || numero || String(f?.id);
}
const paresDeMazos = (filas) => (filas || []).map((f) => ({ quien: `el mazo «${f?.nombre || f?.id}»`, direccion: f?.preview_path }));

// Lo que esas direcciones dejan EN USO en `bucket`:
//   rutas   = archivos del bucket que nombran
//   nombres = nombres de archivo de las direcciones que no son de Storage (no
//             deberían ser de este bucket; por las dudas, un archivo con ese
//             mismo nombre tampoco se borra)
//   raras   = [{ quien, direccion }] las que no se entienden
function usoDe(bucket, pares) {
  // vacias: las tablas que definen "en uso" y llegaron SIN NINGUNA FILA (lo
  // completan usoDeRotulos / usoDeMazos, que son las que leen las tablas).
  const uso = { rutas: new Set(), nombres: new Set(), raras: [], vacias: [] };
  for (const { quien, direccion } of pares) {
    const d = leerDireccion(direccion);
    if (d.tipo === 'archivo') { if (d.bucket === bucket) uso.rutas.add(d.ruta); }
    else if (d.tipo === 'ajena') { if (d.nombre) uso.nombres.add(d.nombre); }
    else if (d.tipo === 'rara') uso.raras.push({ quien, direccion: typeof direccion === 'string' ? direccion.slice(0, 120) : '(no es un texto)' });
  }
  return uso;
}
const rutasDeModelos = (filas) => usoDe(BUCKET_MODELOS, paresDeModelos(filas)).rutas;
const rutasDeFuentes = (filas) => usoDe(BUCKET_FUENTES, paresDeFuentes(filas)).rutas;
const rutasDeMazos = (filas) => usoDe(BUCKET_MAZOS, paresDeMazos(filas)).rutas;
const nombreDe = (ruta) => ruta.slice(ruta.lastIndexOf('/') + 1);
const estaEnUso = (uso, ruta) => uso.rutas.has(ruta) || uso.nombres.has(nombreDe(ruta));
// Lo que las tablas dejan en uso AHORA en un bucket de rótulos. Se leen las
// tablas de modelos y de tipografías para los dos buckets: si una dirección de
// cualquiera no se entiende, la publicación no borra nada. También la tabla de
// letras de fotos de la web (`fuentes_fotos`): hoy apunta a otro sitio, pero si
// algún día nombra un archivo de estos buckets, tampoco se borra.
// UNA TABLA QUE LLEGA VACÍA NO HABILITA A BORRAR (orden 29/12, agregado A).
// Una lista sin filas no dice "nada está en uso": también es lo que devuelve una
// lectura que no trajo nada (otra clave, un permiso que cambió) y contesta bien.
// Con dos publicaciones así, separadas por más de un día, se borraba lo que
// estaba en uso. Por eso las tablas que definen "en uso" —modelos de rótulos,
// tipografías y mazos— se anotan en `vacias` cuando llegan con 0 filas, y con
// alguna anotada la limpieza de ese depósito no borra ni anota nada (limpiarBucket).
async function usoDeRotulos(supabase, cfg, bucket) {
  const filasM = await supabase.listModelosRotulos(cfg);
  const filasF = await supabase.listTipografiasRotulos(cfg);
  const filasFotos = await supabase.listFuentesFotosSiHay(cfg);
  const uso = usoDe(bucket, [...paresDeModelos(filasM), ...paresDeFuentes(filasF), ...paresDeFuentesFotos(filasFotos)]);
  if (filasM.length === 0) uso.vacias.push('modelos de rótulos');
  if (filasF.length === 0) uso.vacias.push('tipografías de rótulos');
  return uso;
}
async function usoDeMazos(supabase, cfg) {
  const filas = await supabase.listMazosBusca2(cfg);
  const uso = usoDe(BUCKET_MAZOS, paresDeMazos(filas));
  if (filas.length === 0) uso.vacias.push('mazos');
  return uso;
}
// Lo mismo para los dos depósitos de sellos (cada uno lo nombra una sola tabla).
function usoDeSellos(bucket, filas) {
  const deDibujos = bucket === BUCKET_SELLOS_DIBUJOS;
  const uso = usoDe(bucket, filas.map((f) => ({ quien: deDibujos ? `el dibujo «${f?.codigo || f?.id}»` : `la tipografía «${f?.familia || f?.id}»`, direccion: deDibujos ? f?.svg_url : f?.archivo_url })));
  if (filas.length === 0) uso.vacias.push(deDibujos ? 'dibujos de sellos' : 'tipografías de sellos');
  return uso;
}
// (Sin el nombre del bucket, como avisoRaras: en rótulos sale una sola vez.)
const avisoVacias = (vacias) => `No se borró ningún archivo viejo: la web devolvió vacía la lista de ${vacias.join(' y la de ')}. Con una lista vacía no se puede saber qué archivos están en uso, así que no se borra nada. Se vuelve a mirar en la próxima publicación.`;
// (Sin el nombre del bucket: la misma dirección frena la limpieza de arte y la de
// tipografías, y el aviso tiene que salir una sola vez.)
const avisoRaras = (raras) => {
  const una = raras[0];
  const mas = raras.length > 1 ? ` (y ${raras.length - 1} más)` : '';
  return `No se borró ningún archivo viejo: en la web, ${una.quien} tiene una dirección que no se entiende («${una.direccion}»)${mas}. Hasta que se corrija no se borra nada.`;
};

// LIMPIEZA de un bucket. Va al final de cada publicación.
//
// Regla: se borra un archivo solo si (1) lo subió esta app —está en el registro
// de esta PC—, (2) las tablas no lo nombran, (3) esta PC ya lo había visto sin
// nombrar hace MÁS DE UN DÍA y (4) desde entonces nadie lo volvió a subir.
// Nunca uno que las tablas dejaron de nombrar en esta misma publicación.
//
//   subidos     → rutas que esta publicación subió (o comprobó que son el
//                 archivo de esta PC): entran al registro antes de mirar nada.
//   nombradas() → { rutas, nombres, raras, vacias }: lo que las tablas dejan
//                 en uso AHORA (usoDe). Se llama al clasificar y OTRA VEZ justo
//                 antes de cada borrado. Si alguna dirección no se entiende
//                 (raras) o alguna tabla llegó sin filas (vacias), esta pasada
//                 no borra nada y lo avisa.
//   recien      → rutas que las tablas nombraban cuando empezó esta
//                 publicación, o que esta publicación tocó: hoy no se borran.
//
// El día se cuenta con la hora del servidor (la trae el listado). Un archivo que
// vuelve a estar en uso deja de esperar; uno que se vuelve a subir (cambia su
// sello) empieza la cuenta de nuevo; uno que ya no está arriba sale del registro.
// → { borrados, enEspera, aviso }. No tira: si algo falla no se borra nada.
async function limpiarBucket({ supabase, cfg, anotador, bucket, nombradas, recien, subidos = [] }) {
  const out = { borrados: 0, enEspera: 0, aviso: '' };
  const esperando = (mapa) => Object.values(mapa).filter((e) => Number.isFinite(e.visto)).length;
  try {
    anotador.registrar(cfg, bucket, [...subidos]);
  } catch (err) {
    // Sin registrar, esos archivos no son "de la app" para la limpieza: no se
    // borran nunca (lado seguro).
    out.aviso = `No se pudo anotar en esta PC lo que se subió a ${bucket} (${err.message}): esos archivos no se van a borrar solos.`;
  }
  try {
    const registro = anotador.leer(cfg, bucket);
    out.enEspera = esperando(registro);
    const { archivos, ahora } = await supabase.listarBucket(cfg, bucket, { niveles: NIVELES[bucket] || 0 });
    let uso = await nombradas();
    // Una tabla vacía: ni se borra ni se anota nada (la cuenta del día no puede
    // empezar por una lectura que no trajo filas).
    if (uso.vacias?.length) { out.aviso = avisoVacias(uso.vacias); return out; }
    if (uso.raras.length) { out.aviso = avisoRaras(uso.raras); return out; }
    const arriba = new Map(archivos.map((a) => [a.ruta, a]));
    const despues = {};
    const candidatos = [];
    for (const [ruta, e] of Object.entries(registro)) {
      const a = arriba.get(ruta);
      if (!a) continue; // ya no está arriba: sale del registro
      if (estaEnUso(uso, ruta) || !FORMAS[bucket](ruta)) { despues[ruta] = { desde: e.desde }; continue; }
      if (!Number.isFinite(e.visto) || e.sello !== a.sello || recien.has(ruta) || !(ahora >= e.visto)) {
        despues[ruta] = { desde: e.desde, visto: ahora, sello: a.sello }; // la cuenta empieza hoy
      } else {
        despues[ruta] = e;
        if (ahora - e.visto > UN_DIA_MS) candidatos.push(ruta);
      }
    }
    let falla = '';
    for (let i = 0; i < candidatos.length && !falla; i += 100) {
      // Lo último antes de borrar: volver a leer las tablas. Si no se puede,
      // no se borra (lo de las tandas anteriores ya quedó anotado como borrado).
      try {
        uso = await nombradas();
      } catch (err) {
        falla = `No se pudieron revisar los archivos viejos de ${bucket} (${err.message}): ${out.borrados > 0 ? 'no se borró ninguno más' : 'no se borró ninguno'}.`;
        break;
      }
      if (uso.vacias?.length) { falla = avisoVacias(uso.vacias); break; }
      if (uso.raras.length) { falla = avisoRaras(uso.raras); break; }
      const tanda = [];
      for (const ruta of candidatos.slice(i, i + 100)) {
        if (estaEnUso(uso, ruta)) despues[ruta] = { desde: despues[ruta].desde }; // volvió a usarse
        else tanda.push(ruta);
      }
      if (tanda.length === 0) continue;
      try {
        await supabase.removePublicObject(cfg, bucket, tanda);
        out.borrados += tanda.length;
        for (const r of tanda) delete despues[r];
      } catch (err) {
        // Quedan anotados: se reintenta la próxima vez.
        falla = `Quedaron sin borrar archivos viejos de ${bucket} (${err.message}). Se vuelve a intentar en la próxima publicación.`;
      }
    }
    out.enEspera = esperando(despues);
    if (falla) out.aviso = falla;
    try {
      anotador.guardar(cfg, bucket, despues);
    } catch (err) {
      // Sin anotar no empieza la cuenta: esos archivos no se borran (lado seguro).
      out.aviso = `No se pudo anotar los archivos viejos de ${bucket} en esta PC (${err.message}): quedan arriba hasta que se pueda.`;
    }
  } catch (err) {
    out.aviso = `No se pudieron revisar los archivos viejos de ${bucket} (${err.message}): no se borró ninguno.`;
  }
  return out;
}

// APAGAR MUCHOS MODELOS DE UNA NO PUEDE SER UN CLIC (orden 29/12, agregado B).
// Una PC con otro catálogo (no vacío) vería "se apagan N" y los apagaría todos.
// "Muchos" = más de 5, o más de la cuarta parte de los que la web tiene activos.
// Siendo muchos, la publicación solo los apaga si llega `confirmaMuchos`, que la
// pantalla manda después de una confirmación aparte que nombra la cantidad.
const MUCHOS_MODELOS = 5;

// Demasía del arte publicado, en mm por lado (contrato §16.1, `demasia_mm`).
// PrintLayout imprime SIEMPRE el arte cubriendo el corte + 1 mm por lado
// (BLEED_MM de src/rotulos/exportRotulos.js): con este dato la web lo dibuja en
// el mismo lugar y del mismo tamaño que sale impreso.
const DEMASIA_MM = 1;
function sonMuchos(seApagan, activos) {
  const n = Number(seApagan) || 0;
  return n > MUCHOS_MODELOS || (n > 0 && n * 4 > (Number(activos) || 0));
}

// Publica el catálogo de rótulos: arte de cada modelo + tipografías.
// `store` = rotulos-store (listModels, modelDir, listFonts, fontsDir).
// `anotador` = crearAnotador(<archivo de esta PC>).
// `apagar` = ids de modelos que el operador confirmó apagar en la web (los que
//   compararConLaWeb mostró). Solo se apaga un modelo que al publicar sigue
//   activo en la web y sigue sin estar en el catálogo de esta PC.
// `apagarFuentes` = lo mismo con las tipografías (compararConLaWeb → fuentesSeApagan).
//   La web nunca queda sin ninguna tipografía.
// `confirmaMuchos` = el operador confirmó aparte que quiere apagar "muchos"
//   (sonMuchos). Sin eso, siendo muchos, no se apaga ninguno y se informa.
// No corta si un modelo o una tipografía falla: sigue con el resto y lo informa.
async function publicarRotulos({ supabase, cfg, store, anotador = crearAnotador(null), apagar = [], apagarFuentes = [], confirmaMuchos = false }) {
  const models = store.listModels();
  const fonts = store.listFonts();
  const aApagar = new Set((apagar || []).map(String));
  const result = {
    total: models.length,
    publicados: 0,
    saltados: [],
    errores: [],
    fuentesTotal: fonts.length,
    fuentesPublicadas: 0,
    fuentesErrores: [],
    // Archivos (arte + tipografías)
    archivosSubidos: 0, // subidos ahora, con nombre nuevo y caché largo
    archivosSinCambios: 0, // ya estaban arriba iguales: no se volvieron a subir
    archivosBorrados: 0, // viejos que las tablas dejaron de nombrar hace más de un día
    archivosEnEspera: 0, // viejos que todavía no cumplieron el día: siguen arriba
    cacheControl: '', // la cabecera que devolvió la web al pedir un archivo
    sinCacheLargo: [], // archivos que la web NO devuelve con caché largo
    avisos: [],
    // Archivos del catálogo que no están en esta PC: lo publicado de eso no se tocó.
    //   [{ tipo: 'modelo', nombre, tamanos: ['chico', ...] } | { tipo: 'tipografía', nombre }]
    faltanArchivos: [],
    // Modelos activos en la web que el catálogo de esta PC no tiene (§16.4):
    apagados: [], // [{ id, nombre }] quedaron con activo = false
    activosSinApagar: [], // [{ id, nombre }] siguen activos (no estaban confirmados, o no se pudo apagar)
    // Por qué no se apagó lo confirmado: 'errores' | 'faltan' | 'nada' (lo de
    // esta PC no quedó publicado entero) | 'muchos' (eran muchos y faltó la
    // confirmación aparte). null = no hubo nada que frenar.
    sinApagarPorque: null,
    catalogoVacio: models.length === 0, // sin modelos acá no se apaga nada
    fuentesApagadas: [], // [{ id, nombre }] tipografías que quedaron con activo = false
    fuentesSinApagarPorque: null, // como sinApagarPorque: 'errores' | 'faltan' | 'nada' | 'muchos'
    // Tipografías ACTIVAS en la web que no están en el catálogo de esta PC.
    soloEnLaWeb: [], // [{ tipo: 'tipografía', nombre, id }]
  };

  // Con una lista que no se pudo leer, o leída de su copia anterior, no se toca la web.
  if (store.listas) {
    const { problemas } = store.listas();
    if (problemas.length) throw new Error(problemas.join(' '));
  }
  const deCopia = listasDeCopia(store);
  if (deCopia.length) throw new Error(`La lista de ${deCopia.join(' y la de ')} está dañada y se está viendo la copia anterior: no se publicó nada. Primero revisala y confirmala (cartel rojo), o volvé a un respaldo.`);

  // Categoría y palabras de búsqueda (contrato §16.8): hasta que la tabla tenga esas
  // columnas se publica sin ellas.
  const columnas = await supabase.columnasQueHay(cfg, 'modelos_rotulos', ['categoria', 'palabras']);
  const sinColumna = [['categoria', 'las categorías'], ['palabras', 'las palabras de búsqueda']]
    .filter(([c]) => !columnas.includes(c) && models.some((m) => m[c])).map(([, que]) => que);
  if (sinColumna.length) result.avisos.push(`La web todavía no tiene lugar para ${sinColumna.join(' ni para ')} de los modelos: se publicó todo lo demás. Cuando esté, publicá de nuevo.`);

  // Lo que la web tiene publicado ahora. Si no se puede leer, no se publica
  // nada: sin eso no se sabe qué ya está arriba.
  const modelosWeb = new Map((await supabase.listModelosRotulos(cfg)).map((f) => [String(f.id), f]));
  const fuentesWeb = new Map((await supabase.listTipografiasRotulos(cfg)).map((f) => [String(f.id), f]));
  // Lo que las tablas nombraban al empezar, más todo lo que esta publicación
  // toque: de eso hoy no se borra nada.
  const recienModelos = rutasDeModelos([...modelosWeb.values()]);
  const recienFuentes = rutasDeFuentes([...fuentesWeb.values()]);
  // Lo que esta publicación sube —o comprueba que es el archivo de esta PC, por
  // el nombre con su huella—: entra al registro de lo que subió esta app.
  const propiosModelos = new Set();
  const propiosFuentes = new Set();

  for (let i = 0; i < models.length; i++) {
    const m = models[i];
    const nombre = m.nombre || m.id;
    try {
      const conArchivo = [];
      const faltan = [];
      for (const key of SIZE_KEYS) {
        const s = m.sizes?.[key];
        if (!s?.arteFile) continue;
        const ext = (s.ext || 'png').toLowerCase();
        // PORTABILIDAD: ruta reconstruida desde la base actual (local o compartida).
        const filePath = path.join(store.modelDir(m.id), s.arteFile);
        if (!estaEnDisco(filePath)) { faltan.push(key); continue; }
        const buf = fs.readFileSync(filePath);
        conArchivo.push({
          key, s, buf,
          contentType: (ext === 'jpg' || ext === 'jpeg') ? 'image/jpeg' : 'image/png',
          ruta: `${m.id}/${key}-${huella(buf)}.${ext}`,
        });
      }
      if (faltan.length) result.faltanArchivos.push({ tipo: 'modelo', nombre, tamanos: faltan.map((k) => NOMBRE_TAMANO[k]) });
      if (conArchivo.length === 0) {
        // Sin ningún archivo acá: su fila y sus archivos publicados no se tocan.
        if (faltan.length === 0) result.saltados.push({ nombre, motivo: 'sin arte' });
        continue;
      }

      // La fila como está AHORA en la web (otra PC pudo publicar mientras tanto).
      const previo = await supabase.getModeloRotulo(cfg, m.id);
      for (const r of rutasDeModelos(previo ? [previo] : [])) recienModelos.add(r);

      // 1) Lo que cambió, arriba.
      const nuevos = {};
      const archivos = [];
      for (const t of conArchivo) {
        const a = await subirSiCambio(supabase, cfg, {
          bucket: BUCKET_MODELOS, ruta: t.ruta, buf: t.buf, contentType: t.contentType,
          urlActual: previo?.sizes?.[t.key]?.arte_url,
        });
        a.nombre = `${nombre} (${NOMBRE_TAMANO[t.key]})`;
        archivos.push(a);
        recienModelos.add(t.ruta);
        propiosModelos.add(t.ruta);
        // arte_incluye_recuadro por tamaño (contrato §16.1): el de ese tamaño, o
        // el del modelo si no tiene el suyo. La columna del modelo se sigue
        // publicando igual, para la web que todavía no lee este dato.
        nuevos[t.key] = {
          arte_url: a.url, textBox: t.s.textBox || null, cutMm: t.s.cutMm || null,
          arte_incluye_recuadro: typeof t.s.arteIncluyeRecuadro === 'boolean' ? t.s.arteIncluyeRecuadro : !!m.arteIncluyeRecuadro,
          demasia_mm: DEMASIA_MM,
          // El fondo que tapa la franja pintada del arte (contrato §16.6), con fondo
          // obligatorio esté o no marcado que el arte trae el recuadro.
          ...(limpiarCubre(t.s.recuadroCubre) ? { recuadro_obligatorio: true, recuadro_cubre: limpiarCubre(t.s.recuadroCubre) } : {}),
          // Fondo obligatorio (contrato §16.5): sólo en los marcados.
          ...(t.s.recuadroObligatorio === true && !(typeof t.s.arteIncluyeRecuadro === 'boolean' ? t.s.arteIncluyeRecuadro : m.arteIncluyeRecuadro) ? { recuadro_obligatorio: true } : {}),
        };
      }
      // El tamaño cuyo archivo falta en esta PC queda como está publicado.
      for (const key of faltan) {
        const publicado = previo?.sizes?.[key];
        if (!publicado) continue;
        nuevos[key] = publicado;
        const ruta = rutaEnBucket(BUCKET_MODELOS, publicado.arte_url);
        if (ruta && !(await supabase.publicObjectInfo(cfg, BUCKET_MODELOS, ruta)).existe) {
          result.avisos.push(`${nombre} (${NOMBRE_TAMANO[key]}): lo publicado no responde y en esta PC falta el archivo para volver a subirlo.`);
        }
      }
      const sizes = {};
      for (const key of SIZE_KEYS) if (nuevos[key]) sizes[key] = nuevos[key];

      // numero = el del modelo; nombre = el que lee el cliente (el número, si no se cargó).
      const row = {
        id: m.id,
        numero: m.numero || m.nombre || '',
        nombre: m.titulo || m.nombre || '',
        ...Object.fromEntries(columnas.map((c) => [c, m[c] || ''])),
        sizes,
        arte_incluye_recuadro: !!m.arteIncluyeRecuadro,
        activo: true,
        orden: Number.isFinite(m.orden) ? m.orden : i,
      };
      // 2) Justo antes de escribir: cada archivo que la fila nombra, responde.
      await comprobarArchivos(supabase, cfg, archivos);
      // 3) La tabla pasa a nombrarlos (por modelo → aísla fallas). Los viejos
      //    quedan arriba: se van con la limpieza, pasado un día.
      await supabase.upsertModelosRotulos(cfg, [row]);
      result.publicados += 1;
      for (const a of archivos) anotar(result, a.nombre, a);
    } catch (e) {
      result.errores.push({ nombre, error: e.message });
    }
  }

  // --- Tipografías: bucket `rotulos-fuentes` + tabla `tipografias_rotulos`. ---
  for (let i = 0; i < fonts.length; i++) {
    const fnt = fonts[i];
    const familia = fnt.familia || fnt.id;
    try {
      const ext = (fnt.ext || 'ttf').toLowerCase();
      // PORTABILIDAD: ruta reconstruida desde fontsDir() + <id>.<ext> (igual que
      // rotulos:read-font), no el `archivo` absoluto guardado.
      const filePath = path.join(store.fontsDir(), `${fnt.id}.${ext}`);
      if (!estaEnDisco(filePath)) {
        // Falta en esta PC: lo publicado de esa tipografía no se toca.
        result.faltanArchivos.push({ tipo: 'tipografía', nombre: familia });
        continue;
      }
      const buf = fs.readFileSync(filePath);
      const previo = await supabase.getTipografiaRotulo(cfg, fnt.id);
      for (const r of rutasDeFuentes(previo ? [previo] : [])) recienFuentes.add(r);
      const ruta = `${fnt.id}-${huella(buf)}.${ext}`;
      const a = await subirSiCambio(supabase, cfg, {
        bucket: BUCKET_FUENTES, ruta, buf, urlActual: previo?.archivo_url,
        contentType: ext === 'otf' ? 'font/otf' : (ext === 'ttc' ? 'font/collection' : 'font/ttf'),
      });
      recienFuentes.add(ruta);
      propiosFuentes.add(ruta);
      const row = {
        id: fnt.id,
        familia,
        archivo_url: a.url,
        ext,
        activo: true,
        orden: Number.isFinite(fnt.orden) ? fnt.orden : i,
      };
      await comprobarArchivos(supabase, cfg, [a]);
      await supabase.upsertTipografiasRotulos(cfg, [row]); // por fuente → aísla fallas
      result.fuentesPublicadas += 1;
      anotar(result, `tipografía ${familia}`, a);
    } catch (e) {
      result.fuentesErrores.push({ familia, error: e.message });
    }
  }

  // --- Lo que la web tiene publicado y NO está en el catálogo de esta PC ---
  // Un modelo así, si está ACTIVO, el cliente lo puede pedir y el pedido falla
  // al armarse: se apaga (activo = false) si el operador lo confirmó. La fila
  // no se borra. Además sus archivos pasan a caché largo (mismo contenido,
  // nombre nuevo), como siempre.
  // El catálogo se vuelve a leer acá: un modelo que entró mientras se publicaba
  // (otra PC, en la carpeta compartida) ya no es "uno que esta PC no tiene".
  const idsModelos = new Set(models.map((m) => String(m.id)));
  try { for (const m of store.listModels()) idsModelos.add(String(m.id)); } catch (_) { /* queda la lista del principio */ }
  // Y solo se apaga si TODO lo de esta PC quedó publicado: si el catálogo nuevo
  // no llegó a la web (falló una subida, falta un archivo), apagar los de antes
  // dejaría la web sin modelos. Se apaga en la publicación que salga entera.
  const publicacionEntera = result.publicados > 0 && result.errores.length === 0
    && !result.faltanArchivos.some((f) => f.tipo === 'modelo');
  const porQueNo = result.errores.length ? 'errores' : (result.faltanArchivos.some((f) => f.tipo === 'modelo') ? 'faltan' : 'nada');
  // ¿Son muchos? Se cuenta con lo que la web tenía al empezar: lo mismo que el
  // operador vio en el cartel (compararConLaWeb).
  const activosAlEmpezar = [...modelosWeb.values()].filter((f) => f.activo !== false);
  const porApagar = activosAlEmpezar.filter((f) => aApagar.has(String(f.id)) && !idsModelos.has(String(f.id))).length;
  const faltaConfirmar = sonMuchos(porApagar, activosAlEmpezar.length) && confirmaMuchos !== true;
  let frenados = 0;
  for (const [id, filaVieja] of modelosWeb) {
    if (idsModelos.has(id)) continue;
    let nombre = modeloDeLaWeb(filaVieja);
    try {
      const filaWeb = await supabase.getModeloRotulo(cfg, id); // como está ahora
      if (!filaWeb) continue; // ya lo quitaron de la web
      nombre = modeloDeLaWeb(filaWeb);
      if (filaWeb.activo !== false) {
        let apagado = false;
        if (aApagar.has(id) && models.length > 0 && (!publicacionEntera || faltaConfirmar)) frenados += 1;
        if (aApagar.has(id) && models.length > 0 && publicacionEntera && !faltaConfirmar) {
          try {
            await supabase.apagarModeloRotulo(cfg, id);
            apagado = true;
          } catch (e) {
            result.errores.push({ nombre: `${nombre} (no se pudo apagar en la web)`, error: e.message });
          }
        }
        (apagado ? result.apagados : result.activosSinApagar).push({ id, nombre });
      }
      for (const r of rutasDeModelos([filaWeb])) recienModelos.add(r);
      const sizes = { ...(filaWeb.sizes || {}) };
      const renovados = [];
      const hechos = [];
      for (const [key, s] of Object.entries(filaWeb.sizes || {})) {
        const x = await renovarArchivo(supabase, cfg, {
          bucket: BUCKET_MODELOS,
          urlActual: s?.arte_url,
          esPropio: (ruta) => ruta.startsWith(`${id}/`),
          nombreNuevo: (h, ext) => `${id}/${key}-${h}.${ext}`,
        });
        if (x.estado === 'ajena') continue;
        hechos.push({ nombre: `${nombre} (${NOMBRE_TAMANO[key] || key})`, r: x.r });
        if (x.estado === 'renovada' && x.url !== s.arte_url) {
          sizes[key] = { ...s, arte_url: x.url };
          renovados.push(x.r);
          recienModelos.add(x.r.ruta);
          propiosModelos.add(x.r.ruta);
        }
      }
      if (renovados.length) {
        await comprobarArchivos(supabase, cfg, renovados);
        await supabase.cambiarDireccionRotulo(cfg, 'modelos_rotulos', id, { sizes });
      }
      for (const h of hechos) anotar(result, h.nombre, h.r);
    } catch (e) {
      result.errores.push({ nombre: `${nombre} (está en la web, no en esta PC)`, error: e.message });
    }
  }
  if (frenados > 0) result.sinApagarPorque = publicacionEntera ? 'muchos' : porQueNo; // lo pasa a palabras resumenPublicacion
  const porNombre = (a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es', { numeric: true });
  result.apagados.sort(porNombre);
  result.activosSinApagar.sort(porNombre);
  // Tipografías activas en la web que esta PC no tiene: igual que los modelos (una
  // "borrada" en la PC se seguía vendiendo). Sólo con las de esta PC todas publicadas:
  // así la web siempre queda con alguna.
  const idsFuentes = new Set(fonts.map((f) => String(f.id)));
  try { for (const f of store.listFonts()) idsFuentes.add(String(f.id)); } catch (_) { /* queda la lista del principio */ }
  const pedidasFuentes = new Set((apagarFuentes || []).map(String));
  const fuentesActivas = [...fuentesWeb.values()].filter((f) => f.activo !== false);
  const nFuentes = fuentesActivas.filter((f) => pedidasFuentes.has(String(f.id)) && !idsFuentes.has(String(f.id))).length;
  const noApagarFuentes = nFuentes === 0 ? null
    : result.fuentesErrores.length ? 'errores'
      : result.faltanArchivos.some((f) => f.tipo === 'tipografía') ? 'faltan'
        : result.fuentesPublicadas === 0 ? 'nada'
          : (sonMuchos(nFuentes, fuentesActivas.length) && confirmaMuchos !== true) ? 'muchos' : null;
  result.fuentesSinApagarPorque = noApagarFuentes;
  for (const [id, filaVieja] of fuentesWeb) {
    if (idsFuentes.has(id)) continue;
    const item = { tipo: 'tipografía', nombre: filaVieja.familia || id, id };
    try {
      const filaWeb = await supabase.getTipografiaRotulo(cfg, id);
      if (!filaWeb) continue;
      item.nombre = filaWeb.familia || id;
      if (filaWeb.activo !== false) {
        let apagada = false;
        if (pedidasFuentes.has(id) && !noApagarFuentes) {
          try { await supabase.apagarTipografiaRotulo(cfg, id); apagada = true; } catch (e) {
            result.fuentesErrores.push({ familia: `${item.nombre} (no se pudo apagar en la web)`, error: e.message });
          }
        }
        if (apagada) result.fuentesApagadas.push({ id, nombre: item.nombre }); else result.soloEnLaWeb.push(item);
      }
      for (const r of rutasDeFuentes([filaWeb])) recienFuentes.add(r);
      const x = await renovarArchivo(supabase, cfg, {
        bucket: BUCKET_FUENTES,
        urlActual: filaWeb.archivo_url,
        esPropio: (ruta) => esDeEste(id, ruta),
        nombreNuevo: (h, ext) => `${id}-${h}.${ext}`,
      });
      if (x.estado === 'ajena') continue;
      if (x.estado === 'renovada' && x.url !== filaWeb.archivo_url) {
        recienFuentes.add(x.r.ruta);
        propiosFuentes.add(x.r.ruta);
        await comprobarArchivos(supabase, cfg, [x.r]);
        await supabase.cambiarDireccionRotulo(cfg, 'tipografias_rotulos', id, { archivo_url: x.url });
      }
      anotar(result, `tipografía ${item.nombre}`, x.r);
    } catch (e) {
      result.fuentesErrores.push({ familia: `${item.nombre} (está en la web, no en esta PC)`, error: e.message });
    }
  }

  // --- Limpieza: lo que subió esta app y las tablas dejaron de nombrar hace más de un día ---
  const limpiezas = [
    await limpiarBucket({
      supabase, cfg, anotador, bucket: BUCKET_MODELOS, recien: recienModelos, subidos: propiosModelos,
      nombradas: () => usoDeRotulos(supabase, cfg, BUCKET_MODELOS),
    }),
    await limpiarBucket({
      supabase, cfg, anotador, bucket: BUCKET_FUENTES, recien: recienFuentes, subidos: propiosFuentes,
      nombradas: () => usoDeRotulos(supabase, cfg, BUCKET_FUENTES),
    }),
  ];
  for (const l of limpiezas) {
    result.archivosBorrados += l.borrados;
    result.archivosEnEspera += l.enEspera;
    if (l.aviso && !result.avisos.includes(l.aviso)) result.avisos.push(l.aviso);
  }

  return result;
}

// Las listas de esta PC que estaban dañadas y se leyeron de su copia anterior (.bak).
const listasDeCopia = (store) => [store.estadoModels?.() === 'bak' && 'modelos', store.estadoFonts?.() === 'bak' && 'tipografías'].filter(Boolean);

// ANTES de publicar: qué modelos tiene ACTIVOS la web que el catálogo de esta PC
// no tiene. Son los que la publicación va a apagar si el operador confirma.
// Lo mismo con las tipografías. Solo lee.
// → { enCatalogo, activosEnLaWeb, seApagan: [{ id, nombre }], muchos, catalogoVacio,
//     fuentesActivas, fuentesSeApagan: [{ id, nombre }], fuentesMuchas }
// (muchos: apagarlos pide una confirmación aparte → sonMuchos)
async function compararConLaWeb({ supabase, cfg, store }) {
  const deCopia = listasDeCopia(store); // de ésas no se ofrece apagar nada
  const models = store.listModels();
  const ids = new Set(models.map((m) => String(m.id)));
  const activos = (await supabase.listModelosRotulos(cfg)).filter((f) => f.activo !== false);
  // Sin modelos en esta PC no se apaga nada (un catálogo que no cargó no puede
  // dejar la web sin modelos): la lista va vacía, igual que al publicar.
  const seApagan = models.length === 0 || deCopia.includes('modelos') ? [] : activos
    .filter((f) => !ids.has(String(f.id)))
    .map((f) => ({ id: String(f.id), nombre: modeloDeLaWeb(f) }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
  const fonts = store.listFonts();
  const idsF = new Set(fonts.map((f) => String(f.id)));
  const fActivas = (await supabase.listTipografiasRotulos(cfg)).filter((f) => f.activo !== false);
  // Sin ninguna tipografía en esta PC no se apaga ninguna (la web quedaría sin letras).
  const fuentesSeApagan = fonts.length === 0 || deCopia.includes('tipografías') ? [] : fActivas
    .filter((f) => !idsF.has(String(f.id)))
    .map((f) => ({ id: String(f.id), nombre: String(f.familia || f.id) }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
  return {
    listasDeCopia: deCopia,
    enCatalogo: models.length, activosEnLaWeb: activos.length, seApagan, muchos: sonMuchos(seApagan.length, activos.length), catalogoVacio: models.length === 0,
    fuentesActivas: fActivas.length, fuentesSeApagan, fuentesMuchas: sonMuchos(fuentesSeApagan.length, fActivas.length),
  };
}

// UNA tipografía que se está por borrar de esta PC: ¿la web la ofrece? Solo lee.
// → { publicada, otras, pedidos }  (otras = cuántas activas quedarían; pedidos = los
//   que están sin armar con esa letra, como en pedidosSinArmar)
async function fuenteEnLaWeb({ supabase, cfg, id, conPedidos = true }) {
  const activas = (await supabase.listTipografiasRotulos(cfg)).filter((f) => f.activo !== false);
  const publicada = activas.some((f) => String(f.id) === String(id));
  const filas = conPedidos ? await supabase.listRotulosSinArmar(cfg) : [];
  return { publicada, otras: activas.length - (publicada ? 1 : 0), pedidos: filas.filter((f) => String(f.tipografia_id) === String(id)).map(pedidoCorto) };
}
// La apaga (activo = false), sin borrar la fila ni el archivo. Nunca la última.
async function apagarFuente({ supabase, cfg, id }) {
  const { publicada, otras } = await fuenteEnLaWeb({ supabase, cfg, id, conPedidos: false });
  if (!publicada) return { apagada: false };
  if (otras === 0) throw new Error('es la única tipografía que la web tiene activa: no se puede apagar');
  await supabase.apagarTipografiaRotulo(cfg, id);
  return { apagada: true };
}

// Pedidos de rótulos SIN ARMAR que usan alguno de esos modelos: para avisar
// antes de borrar o reemplazar un modelo. Solo lee.
// → [{ id, modeloId, etiqueta: 'PR-123' | 'sin número todavía', nombre }]
async function pedidosSinArmar({ supabase, cfg, ids }) {
  const buscados = new Set((ids || []).map(String).filter(Boolean));
  if (buscados.size === 0) return [];
  const filas = await supabase.listRotulosSinArmar(cfg);
  return filas
    .filter((f) => buscados.has(String(f.modelo_id)))
    .map(pedidoCorto);
}
const pedidoCorto = (f) => ({
  id: f.id,
  modeloId: String(f.modelo_id),
  etiqueta: f.numero_presupuesto != null ? `PR-${f.numero_presupuesto}` : 'sin número todavía',
  nombre: String(f.nombre || '').replace(/\s+/g, ' ').trim(),
});

// ¿El archivo (suelto en la raíz del bucket) es de este id? `<id>.<ext>` (nombre
// viejo) o `<id>-<huella>.<ext>`.
function esDeEste(id, ruta) {
  const r = String(ruta || '');
  const pref = String(id);
  if (!r.startsWith(pref) || r.includes('/')) return false;
  return /^(-[0-9a-f]{12})?\.[a-z0-9]+$/i.test(r.slice(pref.length));
}

// ---- Mazos de /busca2: la imagen de vista previa ----

// La limpieza del bucket de mazos (misma regla). A este bucket también sube
// imágenes el panel de la web: esas no están en el registro y no se tocan.
function limpiarMazos({ supabase, cfg, anotador, recien = [], subidos = [] }) {
  return limpiarBucket({
    supabase, cfg, anotador, bucket: BUCKET_MAZOS,
    recien: new Set([...recien].filter(Boolean)),
    subidos: [...subidos].filter(Boolean),
    nombradas: () => usoDeMazos(supabase, cfg),
  });
}

// Publica la ficha de un mazo con su imagen. `fila` = la ficha SIN preview_path.
// Mismo orden: imagen nueva arriba → se la pide → ficha. La imagen anterior
// queda arriba un día más (limpieza), si la había subido esta app.
async function publicarMazo({ supabase, cfg, fila, buf, anotador = crearAnotador(null) }) {
  const id = String(fila.id);
  const previo = await supabase.getMazoBusca2(cfg, id); // null = mazo nuevo
  const ruta = `${id}-${huella(buf)}.png`;
  const a = await subirSiCambio(supabase, cfg, {
    bucket: BUCKET_MAZOS, ruta, buf, contentType: 'image/png', urlActual: previo?.preview_path,
  });
  await comprobarArchivos(supabase, cfg, [a]);
  await supabase.upsertMazosBusca2(cfg, [{ ...fila, preview_path: a.url }]);
  const limpieza = await limpiarMazos({
    supabase, cfg, anotador, subidos: [ruta],
    recien: [ruta, rutaEnBucket(BUCKET_MAZOS, previo?.preview_path)],
  });
  return { previewUrl: a.url, subido: a.subido, cacheControl: a.cacheControl, cacheLargo: a.cacheLargo, limpieza };
}

// Borra un mazo de la web: se va la ficha. Su imagen NO se borra ahora: la web
// guarda la lista unos minutos y la seguiría pidiendo. Se va con la limpieza,
// pasado un día, si la había subido esta app.
async function borrarMazo({ supabase, cfg, id, anotador = crearAnotador(null) }) {
  const mazoId = String(id);
  let previo = null;
  try { previo = await supabase.getMazoBusca2(cfg, mazoId); } catch (_) { /* se borra igual */ }
  await supabase.deleteMazoBusca2(cfg, mazoId);
  const limpieza = await limpiarMazos({
    supabase, cfg, anotador,
    recien: [rutaEnBucket(BUCKET_MAZOS, previo?.preview_path)],
  });
  return { limpieza };
}

// ¿Cuántas fichas tienen la imagen publicada a la vieja (sin caché)? Solo mira
// los nombres: las que no son de nuestro bucket no cuentan.
function mazosSinCache(filas) {
  return (filas || []).filter((f) => {
    const ruta = rutaEnBucket(BUCKET_MAZOS, f?.preview_path);
    return !!ruta && !tieneHuella(ruta);
  }).length;
}

// Pasa a caché largo las imágenes de mazos YA publicadas a la vieja: baja cada
// una, la vuelve a subir con nombre nuevo y caché, y cambia la ficha. La vieja
// queda arriba: no se puede saber quién la subió, así que no se borra sola. Lo
// dispara el operador con un botón.
async function renovarMazos({ supabase, cfg, anotador = crearAnotador(null) }) {
  const filas = await supabase.listMazosBusca2(cfg);
  const result = {
    total: filas.length, renovadas: 0, yaEstaban: 0, ajenas: 0, errores: [], cacheControl: '', sinCacheLargo: [],
    archivosBorrados: 0, archivosEnEspera: 0, aviso: '',
  };
  const recien = rutasDeMazos(filas);
  const subidos = new Set();
  for (const f of filas) {
    const id = String(f.id);
    try {
      // La ficha como está ahora (otra PC pudo volver a publicarla).
      const ahora = await supabase.getMazoBusca2(cfg, id);
      if (!ahora) continue; // la borraron mientras tanto
      const viejaAhora = rutaEnBucket(BUCKET_MAZOS, ahora.preview_path);
      if (viejaAhora) recien.add(viejaAhora);
      const x = await renovarArchivo(supabase, cfg, {
        bucket: BUCKET_MAZOS,
        urlActual: ahora.preview_path,
        esPropio: (ruta) => esDeEste(id, ruta),
        nombreNuevo: (h) => `${id}-${h}.png`,
      });
      if (x.estado === 'ajena') { result.ajenas += 1; continue; } // no la subió PrintLayout
      if (x.estado === 'ya') { result.yaEstaban += 1; continue; }
      if (x.url !== ahora.preview_path) {
        recien.add(x.r.ruta);
        subidos.add(x.r.ruta);
        await comprobarArchivos(supabase, cfg, [x.r]);
        await supabase.patchMazoBusca2(cfg, id, { preview_path: x.url });
      }
      result.renovadas += 1;
      if (x.r.cacheLargo) result.cacheControl = x.r.cacheControl;
      else result.sinCacheLargo.push({ archivo: f.nombre || id, cacheControl: x.r.cacheControl || '(sin cabecera)' });
    } catch (e) {
      result.errores.push({ nombre: f.nombre || id, error: e.message });
    }
  }
  const lim = await limpiarMazos({ supabase, cfg, anotador, recien, subidos });
  result.archivosBorrados = lim.borrados;
  result.archivosEnEspera = lim.enEspera;
  result.aviso = lim.aviso;
  return result;
}

module.exports = {
  BUCKET_MODELOS,
  BUCKET_FUENTES,
  BUCKET_MAZOS,
  BUCKET_SELLOS_DIBUJOS,
  BUCKET_SELLOS_FUENTES,
  UN_DIA_MS,
  DEMASIA_MM,
  huella,
  tieneHuella,
  rutaEnBucket,
  esDeEste,
  subirSiCambio,
  comprobarArchivos,
  asegurarArchivo,
  renovarArchivo,
  leerDireccion,
  usoDe,
  usoDeRotulos,
  usoDeMazos,
  usoDeSellos,
  claveProyecto,
  crearAnotador,
  limpiarBucket,
  publicarRotulos,
  sonMuchos,
  compararConLaWeb,
  fuenteEnLaWeb,
  apagarFuente,
  pedidosSinArmar,
  publicarMazo,
  borrarMazo,
  mazosSinCache,
  renovarMazos,
};
