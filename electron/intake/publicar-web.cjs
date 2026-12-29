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

const BUCKET_MODELOS = 'rotulos-modelos';
const BUCKET_FUENTES = 'rotulos-fuentes';
const BUCKET_MAZOS = 'mazos-busca2';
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

// Ruta dentro del bucket de una dirección pública de ESTE proyecto, o null si la
// dirección es de otro lado (otra web, otro bucket, una ruta suelta): lo que no
// es nuestro no se toca.
function rutaEnBucket(cfg, bucket, url) {
  const base = `${cfg.supabaseUrl}/storage/v1/object/public/${bucket}/`;
  const u = String(url || '');
  if (!u.startsWith(base)) return null;
  const resto = u.slice(base.length).split(/[?#]/)[0];
  if (!resto) return null;
  try {
    const partes = resto.split('/').map(decodeURIComponent);
    if (partes.some((p) => !p || p === '.' || p === '..')) return null;
    return partes.join('/');
  } catch (_) {
    return null;
  }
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
  if (urlActual !== a.url) {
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
  const vieja = rutaEnBucket(cfg, bucket, urlActual);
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

// ---- Los archivos viejos: se anotan y se borran pasado un día ----

// El anotador: un archivo por PC donde queda, de cada archivo que las tablas no
// nombran, CUÁNDO se lo vio así por primera vez y su `sello` (cambia si alguien
// lo vuelve a subir). Forma:
//   { v: 1, proyectos: { '<supabaseUrl>': { '<bucket>/<ruta>': { visto, sello } } } }
// Sin `archivo` anota en memoria (nunca llega a borrar nada: lado seguro).
function crearAnotador(archivo) {
  const vacio = () => ({ v: 1, proyectos: {} });
  let memoria = vacio();
  const forma = (d) => !!d && typeof d === 'object' && !!d.proyectos && typeof d.proyectos === 'object';
  const leerTodo = () => {
    if (!archivo) return memoria;
    const r = leerJson(archivo, { validar: forma, etiqueta: 'web-archivos-viejos' });
    return (r.estado === 'ok' || r.estado === 'bak') ? r.datos : vacio();
  };
  return {
    // → { '<ruta>': { visto, sello } } de ese bucket
    leer(cfg, bucket) {
      const proy = leerTodo().proyectos[cfg.supabaseUrl] || {};
      const pref = `${bucket}/`;
      const out = {};
      for (const [k, e] of Object.entries(proy)) {
        if (k.startsWith(pref) && e && Number.isFinite(e.visto)) out[k.slice(pref.length)] = { visto: e.visto, sello: String(e.sello || '') };
      }
      return out;
    },
    // Reemplaza lo anotado de ese bucket.
    guardar(cfg, bucket, mapa) {
      const todo = leerTodo();
      const proy = { ...(todo.proyectos[cfg.supabaseUrl] || {}) };
      const pref = `${bucket}/`;
      for (const k of Object.keys(proy)) if (k.startsWith(pref)) delete proy[k];
      for (const [ruta, e] of Object.entries(mapa)) proy[pref + ruta] = { visto: e.visto, sello: e.sello };
      const nuevo = { v: 1, proyectos: { ...todo.proyectos, [cfg.supabaseUrl]: proy } };
      if (archivo) escribirJson(archivo, nuevo, { etiqueta: 'web-archivos-viejos' });
      else memoria = nuevo;
    },
  };
}

// ¿El nombre tiene la forma de un archivo subido por PrintLayout? Devuelve
// { id, conHuella } o null. Lo que no tiene esa forma no se mira ni se borra.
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
};
// Carpetas hacia adentro que se miran al listar (el arte va en <modelo>/).
const NIVELES = { [BUCKET_MODELOS]: 1, [BUCKET_FUENTES]: 0, [BUCKET_MAZOS]: 0 };

// Las rutas (dentro de su bucket) que nombran las filas de cada tabla.
function rutasDeModelos(cfg, filas) {
  const s = new Set();
  for (const f of filas || []) {
    for (const t of Object.values(f?.sizes || {})) {
      const r = rutaEnBucket(cfg, BUCKET_MODELOS, t?.arte_url);
      if (r) s.add(r);
    }
  }
  return s;
}
function rutasDeFuentes(cfg, filas) {
  const s = new Set();
  for (const f of filas || []) { const r = rutaEnBucket(cfg, BUCKET_FUENTES, f?.archivo_url); if (r) s.add(r); }
  return s;
}
function rutasDeMazos(cfg, filas) {
  const s = new Set();
  for (const f of filas || []) { const r = rutaEnBucket(cfg, BUCKET_MAZOS, f?.preview_path); if (r) s.add(r); }
  return s;
}

// LIMPIEZA de un bucket. Va al final de cada publicación.
//
// Regla: se borra un archivo solo si las tablas no lo nombran, esta PC ya lo
// había visto sin nombrar hace MÁS DE UN DÍA, y desde entonces nadie lo volvió a
// subir. Nunca uno que las tablas dejaron de nombrar en esta misma publicación.
//
//   nombradas() → { rutas: Set, ids: [] }  lo que las tablas nombran AHORA. Se
//                 vuelve a leer acá, lo último antes de borrar.
//   recien      → Set de rutas que las tablas nombraban cuando empezó esta
//                 publicación, o que esta publicación tocó: hoy no se borran.
//   ids         → Set de ids conocidos (catálogo de esta PC + tablas): para
//                 reconocer como propio un archivo con el nombre viejo, sin huella.
//
// El día se cuenta con la hora del servidor (la trae el listado). Un archivo que
// vuelve a estar en uso sale de la lista; uno que se vuelve a subir (cambia su
// sello) empieza la cuenta de nuevo.
// → { borrados, enEspera, aviso }. No tira: si algo falla no se borra nada.
async function limpiarBucket({ supabase, cfg, anotador, bucket, nombradas, recien, ids }) {
  const out = { borrados: 0, enEspera: 0, aviso: '' };
  try {
    const { archivos, ahora } = await supabase.listarBucket(cfg, bucket, { niveles: NIVELES[bucket] || 0 });
    const enUso = await nombradas();
    const conocidos = new Set([...ids, ...(enUso.ids || []).map(String)]);
    const antes = anotador.leer(cfg, bucket);
    const despues = {};
    const aBorrar = [];
    for (const a of archivos) {
      if (enUso.rutas.has(a.ruta)) continue; // en uso: no se anota
      const forma = FORMAS[bucket](a.ruta);
      const e = antes[a.ruta];
      const esRecien = recien.has(a.ruta);
      // ¿Es nuestro? Con huella lo es seguro; con el nombre viejo, solo si es de
      // un id conocido o si ya lo teníamos visto.
      if (!forma || !(forma.conHuella || conocidos.has(forma.id) || e || esRecien)) continue;
      if (!e || e.sello !== a.sello || esRecien || !(ahora >= e.visto)) {
        despues[a.ruta] = { visto: ahora, sello: a.sello }; // la cuenta empieza hoy
      } else if (ahora - e.visto > UN_DIA_MS) {
        aBorrar.push(a.ruta);
      } else {
        despues[a.ruta] = e;
      }
    }
    let falla = '';
    for (let i = 0; i < aBorrar.length; i += 100) {
      const tanda = aBorrar.slice(i, i + 100);
      try {
        await supabase.removePublicObject(cfg, bucket, tanda);
        out.borrados += tanda.length;
      } catch (err) {
        falla = err.message;
        for (const r of tanda) despues[r] = antes[r]; // se reintenta la próxima vez
      }
    }
    out.enEspera = Object.keys(despues).length;
    if (falla) out.aviso = `Quedaron sin borrar archivos viejos de ${bucket} (${falla}). Se vuelve a intentar en la próxima publicación.`;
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

// Publica el catálogo de rótulos: arte de cada modelo + tipografías.
// `store` = rotulos-store (listModels, modelDir, listFonts, fontsDir).
// `anotador` = crearAnotador(<archivo de esta PC>).
// No corta si un modelo o una tipografía falla: sigue con el resto y lo informa.
async function publicarRotulos({ supabase, cfg, store, anotador = crearAnotador(null) }) {
  const models = store.listModels();
  const fonts = store.listFonts();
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
    // Publicado en la web pero que no está en el catálogo de esta PC.
    soloEnLaWeb: [], // [{ tipo: 'modelo' | 'tipografía', nombre, id }]
  };

  // Lo que la web tiene publicado ahora. Si no se puede leer, no se publica
  // nada: sin eso no se sabe qué ya está arriba.
  const modelosWeb = new Map((await supabase.listModelosRotulos(cfg)).map((f) => [String(f.id), f]));
  const fuentesWeb = new Map((await supabase.listTipografiasRotulos(cfg)).map((f) => [String(f.id), f]));
  // Lo que las tablas nombraban al empezar, más todo lo que esta publicación
  // toque: de eso hoy no se borra nada.
  const recienModelos = rutasDeModelos(cfg, [...modelosWeb.values()]);
  const recienFuentes = rutasDeFuentes(cfg, [...fuentesWeb.values()]);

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
      for (const r of rutasDeModelos(cfg, previo ? [previo] : [])) recienModelos.add(r);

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
        nuevos[t.key] = { arte_url: a.url, textBox: t.s.textBox || null, cutMm: t.s.cutMm || null };
      }
      // El tamaño cuyo archivo falta en esta PC queda como está publicado.
      for (const key of faltan) {
        const publicado = previo?.sizes?.[key];
        if (!publicado) continue;
        nuevos[key] = publicado;
        const ruta = rutaEnBucket(cfg, BUCKET_MODELOS, publicado.arte_url);
        if (ruta && !(await supabase.publicObjectInfo(cfg, BUCKET_MODELOS, ruta)).existe) {
          result.avisos.push(`${nombre} (${NOMBRE_TAMANO[key]}): lo publicado no responde y en esta PC falta el archivo para volver a subirlo.`);
        }
      }
      const sizes = {};
      for (const key of SIZE_KEYS) if (nuevos[key]) sizes[key] = nuevos[key];

      // numero = con el que el cliente busca en "Nuevo trabajo" (hoy = nombre).
      const row = {
        id: m.id,
        numero: m.numero || m.nombre || '',
        nombre: m.nombre || '',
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
      for (const r of rutasDeFuentes(cfg, previo ? [previo] : [])) recienFuentes.add(r);
      const ruta = `${fnt.id}-${huella(buf)}.${ext}`;
      const a = await subirSiCambio(supabase, cfg, {
        bucket: BUCKET_FUENTES, ruta, buf, urlActual: previo?.archivo_url,
        contentType: ext === 'otf' ? 'font/otf' : (ext === 'ttc' ? 'font/collection' : 'font/ttf'),
      });
      recienFuentes.add(ruta);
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
  // No se despublica ni se le cambia nada: solo se pasan sus archivos a caché
  // largo (mismo contenido, nombre nuevo), y se avisa que está.
  const idsModelos = new Set(models.map((m) => String(m.id)));
  for (const [id, filaVieja] of modelosWeb) {
    if (idsModelos.has(id)) continue;
    const item = { tipo: 'modelo', nombre: filaVieja.nombre || id, id };
    result.soloEnLaWeb.push(item);
    try {
      const filaWeb = await supabase.getModeloRotulo(cfg, id); // como está ahora
      if (!filaWeb) { result.soloEnLaWeb.pop(); continue; } // ya lo quitaron de la web
      item.nombre = filaWeb.nombre || id;
      for (const r of rutasDeModelos(cfg, [filaWeb])) recienModelos.add(r);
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
        hechos.push({ nombre: `${item.nombre} (${NOMBRE_TAMANO[key] || key})`, r: x.r });
        if (x.estado === 'renovada' && x.url !== s.arte_url) {
          sizes[key] = { ...s, arte_url: x.url };
          renovados.push(x.r);
          recienModelos.add(x.r.ruta);
        }
      }
      if (renovados.length) {
        await comprobarArchivos(supabase, cfg, renovados);
        await supabase.cambiarDireccionRotulo(cfg, 'modelos_rotulos', id, { sizes });
      }
      for (const h of hechos) anotar(result, h.nombre, h.r);
    } catch (e) {
      result.errores.push({ nombre: `${item.nombre} (está en la web, no en esta PC)`, error: e.message });
    }
  }
  const idsFuentes = new Set(fonts.map((f) => String(f.id)));
  for (const [id, filaVieja] of fuentesWeb) {
    if (idsFuentes.has(id)) continue;
    const item = { tipo: 'tipografía', nombre: filaVieja.familia || id, id };
    result.soloEnLaWeb.push(item);
    try {
      const filaWeb = await supabase.getTipografiaRotulo(cfg, id);
      if (!filaWeb) { result.soloEnLaWeb.pop(); continue; }
      item.nombre = filaWeb.familia || id;
      for (const r of rutasDeFuentes(cfg, [filaWeb])) recienFuentes.add(r);
      const x = await renovarArchivo(supabase, cfg, {
        bucket: BUCKET_FUENTES,
        urlActual: filaWeb.archivo_url,
        esPropio: (ruta) => esDeEste(id, ruta),
        nombreNuevo: (h, ext) => `${id}-${h}.${ext}`,
      });
      if (x.estado === 'ajena') continue;
      if (x.estado === 'renovada' && x.url !== filaWeb.archivo_url) {
        recienFuentes.add(x.r.ruta);
        await comprobarArchivos(supabase, cfg, [x.r]);
        await supabase.cambiarDireccionRotulo(cfg, 'tipografias_rotulos', id, { archivo_url: x.url });
      }
      anotar(result, `tipografía ${item.nombre}`, x.r);
    } catch (e) {
      result.fuentesErrores.push({ familia: `${item.nombre} (está en la web, no en esta PC)`, error: e.message });
    }
  }

  // --- Limpieza: los archivos que las tablas dejaron de nombrar hace más de un día ---
  const limpiezas = [
    await limpiarBucket({
      supabase, cfg, anotador, bucket: BUCKET_MODELOS, recien: recienModelos,
      ids: new Set([...idsModelos, ...modelosWeb.keys()]),
      nombradas: async () => {
        const filas = await supabase.listModelosRotulos(cfg);
        return { rutas: rutasDeModelos(cfg, filas), ids: filas.map((f) => f.id) };
      },
    }),
    await limpiarBucket({
      supabase, cfg, anotador, bucket: BUCKET_FUENTES, recien: recienFuentes,
      ids: new Set([...idsFuentes, ...fuentesWeb.keys()]),
      nombradas: async () => {
        const filas = await supabase.listTipografiasRotulos(cfg);
        return { rutas: rutasDeFuentes(cfg, filas), ids: filas.map((f) => f.id) };
      },
    }),
  ];
  for (const l of limpiezas) {
    result.archivosBorrados += l.borrados;
    result.archivosEnEspera += l.enEspera;
    if (l.aviso) result.avisos.push(l.aviso);
  }

  return result;
}

// Saca de la web un modelo que NO está en el catálogo de esta PC: borra su fila
// del catálogo online. Sus archivos no se borran ahora (alguien puede tener la
// web abierta): quedan anotados y se van con la limpieza, pasado un día.
// → { nombre, yaNoEstaba, archivosEnEspera, aviso }
async function quitarModeloDeLaWeb({ supabase, cfg, store, anotador = crearAnotador(null), id }) {
  const mid = String(id || '').trim();
  if (!mid) throw new Error('Falta decir qué modelo.');
  if (store.listModels().some((m) => String(m.id) === mid)) {
    throw new Error('Ese modelo está en el catálogo de esta PC. Para sacarlo de la web, primero borralo del catálogo.');
  }
  const fila = await supabase.getModeloRotulo(cfg, mid);
  if (!fila) return { nombre: mid, yaNoEstaba: true, archivosEnEspera: 0, aviso: '' };
  await supabase.deleteModeloRotulo(cfg, mid);
  const lim = await limpiarBucket({
    supabase, cfg, anotador, bucket: BUCKET_MODELOS,
    recien: rutasDeModelos(cfg, [fila]),
    ids: new Set([mid]),
    nombradas: async () => {
      const filas = await supabase.listModelosRotulos(cfg);
      return { rutas: rutasDeModelos(cfg, filas), ids: filas.map((f) => f.id) };
    },
  });
  return { nombre: fila.nombre || mid, yaNoEstaba: false, archivosEnEspera: lim.enEspera, aviso: lim.aviso };
}

// ¿El archivo (suelto en la raíz del bucket) es de este id? `<id>.<ext>` (nombre
// viejo) o `<id>-<huella>.<ext>`.
function esDeEste(id, ruta) {
  const r = String(ruta || '');
  const pref = String(id);
  if (!r.startsWith(pref) || r.includes('/')) return false;
  return /^(-[0-9a-f]{12})?\.[a-z0-9]+$/i.test(r.slice(pref.length));
}

// ---- Mazos de /busca2: la imagen de vista previa ----

// La limpieza del bucket de mazos (misma regla del día).
function limpiarMazos({ supabase, cfg, anotador, recien = [], ids = [] }) {
  return limpiarBucket({
    supabase, cfg, anotador, bucket: BUCKET_MAZOS,
    recien: new Set([...recien].filter(Boolean)),
    ids: new Set([...ids].map(String)),
    nombradas: async () => {
      const filas = await supabase.listMazosBusca2(cfg);
      return { rutas: rutasDeMazos(cfg, filas), ids: filas.map((f) => f.id) };
    },
  });
}

// Publica la ficha de un mazo con su imagen. `fila` = la ficha SIN preview_path.
// Mismo orden: imagen nueva arriba → se la pide → ficha. La imagen anterior
// queda arriba un día más (limpieza).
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
    supabase, cfg, anotador, ids: [id],
    recien: [ruta, rutaEnBucket(cfg, BUCKET_MAZOS, previo?.preview_path)],
  });
  return { previewUrl: a.url, subido: a.subido, cacheControl: a.cacheControl, cacheLargo: a.cacheLargo, limpieza };
}

// Borra un mazo de la web: se va la ficha. Su imagen (la que nombraba la ficha,
// y la del nombre viejo por si quedó) NO se borra ahora: la web guarda la lista
// unos minutos y la seguiría pidiendo. Se va con la limpieza, pasado un día.
async function borrarMazo({ supabase, cfg, id, anotador = crearAnotador(null) }) {
  const mazoId = String(id);
  let previo = null;
  try { previo = await supabase.getMazoBusca2(cfg, mazoId); } catch (_) { /* se borra igual */ }
  await supabase.deleteMazoBusca2(cfg, mazoId);
  const limpieza = await limpiarMazos({
    supabase, cfg, anotador, ids: [mazoId],
    recien: [`${mazoId}.png`, rutaEnBucket(cfg, BUCKET_MAZOS, previo?.preview_path)],
  });
  return { limpieza };
}

// ¿Cuántas fichas tienen la imagen publicada a la vieja (sin caché)? Solo mira
// los nombres: las que no son de nuestro bucket no cuentan.
function mazosSinCache(cfg, filas) {
  return (filas || []).filter((f) => {
    const ruta = rutaEnBucket(cfg, BUCKET_MAZOS, f?.preview_path);
    return !!ruta && !tieneHuella(ruta);
  }).length;
}

// Pasa a caché largo las imágenes de mazos YA publicadas a la vieja: baja cada
// una, la vuelve a subir con nombre nuevo y caché, y cambia la ficha. La vieja
// queda arriba un día más (limpieza). Lo dispara el operador con un botón.
async function renovarMazos({ supabase, cfg, anotador = crearAnotador(null) }) {
  const filas = await supabase.listMazosBusca2(cfg);
  const result = {
    total: filas.length, renovadas: 0, yaEstaban: 0, ajenas: 0, errores: [], cacheControl: '', sinCacheLargo: [],
    archivosBorrados: 0, archivosEnEspera: 0, aviso: '',
  };
  const recien = rutasDeMazos(cfg, filas);
  for (const f of filas) {
    const id = String(f.id);
    try {
      // La ficha como está ahora (otra PC pudo volver a publicarla).
      const ahora = await supabase.getMazoBusca2(cfg, id);
      if (!ahora) continue; // la borraron mientras tanto
      const viejaAhora = rutaEnBucket(cfg, BUCKET_MAZOS, ahora.preview_path);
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
  const lim = await limpiarMazos({ supabase, cfg, anotador, recien, ids: filas.map((f) => f.id) });
  result.archivosBorrados = lim.borrados;
  result.archivosEnEspera = lim.enEspera;
  result.aviso = lim.aviso;
  return result;
}

module.exports = {
  BUCKET_MODELOS,
  BUCKET_FUENTES,
  BUCKET_MAZOS,
  UN_DIA_MS,
  huella,
  tieneHuella,
  rutaEnBucket,
  esDeEste,
  subirSiCambio,
  comprobarArchivos,
  asegurarArchivo,
  renovarArchivo,
  crearAnotador,
  limpiarBucket,
  publicarRotulos,
  quitarModeloDeLaWeb,
  publicarMazo,
  borrarMazo,
  mazosSinCache,
  renovarMazos,
};
