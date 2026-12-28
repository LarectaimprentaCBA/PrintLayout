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
//   3. El orden, porque la web está en vivo: primero se sube el archivo nuevo
//      (y se lo pide para ver que responde), después se actualiza la tabla y
//      recién al final se borra el viejo. En ningún momento la tabla apunta a un
//      archivo que no existe; si algo falla a mitad, queda todo como estaba.
//
// Lo ya publicado con el nombre viejo (sin huella) se renueva solo: su dirección
// no coincide con la nueva, así que la próxima publicación lo sube con caché,
// cambia la tabla y borra el viejo. Y lo que está en la web pero NO en el
// catálogo de esta PC (un modelo que se borró acá después de publicarlo) también
// pasa a caché largo: se baja el archivo publicado y se vuelve a subir igual,
// con nombre nuevo (renovarArchivo); de la fila solo cambia la dirección.
//
// No toca cómo se arma ni cómo se imprime nada: solo cómo se publican archivos.
// `supabase` (el cliente) llega por parámetro para poder probarlo sin red real.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const BUCKET_MODELOS = 'rotulos-modelos';
const BUCKET_FUENTES = 'rotulos-fuentes';
const BUCKET_MAZOS = 'mazos-busca2';
const SIZE_KEYS = ['grande', 'intermedio', 'chico'];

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

// Deja el archivo arriba con caché largo y devuelve su dirección.
//   - Si la tabla YA apunta a esta misma dirección (mismo contenido) y el
//     archivo responde con caché largo → no se sube nada.
//   - Si no, se sube y se lo PIDE: si su dirección no responde, falla (y quien
//     llama no toca la tabla).
async function asegurarArchivo(supabase, cfg, { bucket, ruta, buf, contentType, urlActual }) {
  const url = supabase.publicObjectUrl(cfg, bucket, ruta);
  const largo = (info) => info.maxAge >= supabase.CACHE_UN_ANIO;
  if (urlActual === url) {
    const info = await supabase.publicObjectInfo(cfg, bucket, ruta);
    if (info.existe && largo(info)) {
      return { url, ruta, subido: false, cacheControl: info.cacheControl, cacheLargo: true };
    }
  }
  await supabase.uploadPublicObject(cfg, bucket, ruta, buf, contentType, { cacheSegundos: supabase.CACHE_UN_ANIO });
  const info = await supabase.publicObjectInfo(cfg, bucket, ruta);
  if (!info.existe) {
    throw new Error(`el archivo se subió pero su dirección no responde (${info.status}); en la web quedó todo como estaba`);
  }
  return { url, ruta, subido: true, cacheControl: info.cacheControl, cacheLargo: largo(info) };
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
// No toca la tabla ni borra el viejo: eso lo hace quien llama, en ese orden.
async function renovarArchivo(supabase, cfg, { bucket, urlActual, esPropio, nombreNuevo }) {
  const vieja = rutaEnBucket(cfg, bucket, urlActual);
  if (!vieja || !esPropio(vieja)) return { estado: 'ajena' };
  if (tieneHuella(vieja)) {
    const info = await supabase.publicObjectInfo(cfg, bucket, vieja);
    if (info.existe && info.maxAge >= supabase.CACHE_UN_ANIO) {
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

// Borra del bucket los archivos que la tabla YA NO nombra. Se llama DESPUÉS de
// actualizar la tabla. Si el borrado falla no es grave (queda un archivo de más
// que nadie pide): se avisa y se sigue.
async function borrarViejos(supabase, cfg, bucket, rutas, result, etiqueta) {
  const lista = [...new Set(rutas.filter(Boolean))];
  if (lista.length === 0) return;
  try {
    await supabase.removePublicObject(cfg, bucket, lista);
    result.archivosBorrados += lista.length;
  } catch (e) {
    result.avisos.push(`${etiqueta}: quedó sin borrar el archivo viejo (${e.message})`);
  }
}

// Publica el catálogo de rótulos: arte de cada modelo + tipografías.
// `store` = rotulos-store (listModels, modelDir, listFonts, fontsDir).
// No corta si un modelo o una tipografía falla: sigue con el resto y lo informa.
async function publicarRotulos({ supabase, cfg, store }) {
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
    archivosBorrados: 0, // viejos, borrados después de cambiar la tabla
    cacheControl: '', // la cabecera que devolvió la web al pedir un archivo
    sinCacheLargo: [], // archivos que la web NO devuelve con caché largo
    avisos: [],
    // Publicado en la web pero que no está en el catálogo de esta PC.
    soloEnLaWeb: [], // [{ tipo: 'modelo' | 'tipografía', nombre }]
  };

  // Lo que la web tiene publicado ahora. Si no se puede leer, no se publica
  // nada: sin eso no se sabe qué ya está arriba ni qué hay que borrar.
  const modelosWeb = new Map((await supabase.listModelosRotulos(cfg)).map((f) => [String(f.id), f]));
  const fuentesWeb = new Map((await supabase.listTipografiasRotulos(cfg)).map((f) => [String(f.id), f]));

  for (let i = 0; i < models.length; i++) {
    const m = models[i];
    try {
      const previo = modelosWeb.get(String(m.id));
      const sizes = {};
      const rutasNuevas = [];
      const hechos = [];
      for (const key of SIZE_KEYS) {
        const s = m.sizes?.[key];
        if (!s?.arteFile) continue;
        const ext = (s.ext || 'png').toLowerCase();
        // PORTABILIDAD: ruta reconstruida desde la base actual (local o compartida).
        const filePath = path.join(store.modelDir(m.id), s.arteFile);
        if (!fs.existsSync(filePath)) continue;
        const buf = fs.readFileSync(filePath);
        const contentType = (ext === 'jpg' || ext === 'jpeg') ? 'image/jpeg' : 'image/png';
        const ruta = `${m.id}/${key}-${huella(buf)}.${ext}`;
        // 1) El archivo nuevo, arriba y respondiendo.
        const r = await asegurarArchivo(supabase, cfg, {
          bucket: BUCKET_MODELOS, ruta, buf, contentType, urlActual: previo?.sizes?.[key]?.arte_url,
        });
        hechos.push({ nombre: `${m.nombre || m.id} (${key})`, r });
        rutasNuevas.push(ruta);
        sizes[key] = { arte_url: r.url, textBox: s.textBox || null, cutMm: s.cutMm || null };
      }
      if (rutasNuevas.length === 0) { result.saltados.push({ nombre: m.nombre || m.id, motivo: 'sin arte' }); continue; }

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
      // 2) La tabla pasa a nombrar los archivos nuevos (por modelo → aísla fallas).
      await supabase.upsertModelosRotulos(cfg, [row]);
      result.publicados += 1;
      for (const h of hechos) anotar(result, h.nombre, h.r);

      // 3) Recién ahora, los viejos que la tabla dejó de nombrar. Solo los de la
      //    carpeta de ESTE modelo.
      const viejas = Object.values(previo?.sizes || {})
        .map((s) => rutaEnBucket(cfg, BUCKET_MODELOS, s?.arte_url))
        .filter((r) => r && r.startsWith(`${m.id}/`) && !rutasNuevas.includes(r));
      await borrarViejos(supabase, cfg, BUCKET_MODELOS, viejas, result, m.nombre || m.id);
    } catch (e) {
      result.errores.push({ nombre: m.nombre || m.id, error: e.message });
    }
  }

  // --- Tipografías: bucket `rotulos-fuentes` + tabla `tipografias_rotulos`. ---
  for (let i = 0; i < fonts.length; i++) {
    const fnt = fonts[i];
    try {
      const ext = (fnt.ext || 'ttf').toLowerCase();
      // PORTABILIDAD: ruta reconstruida desde fontsDir() + <id>.<ext> (igual que
      // rotulos:read-font), no el `archivo` absoluto guardado.
      const filePath = path.join(store.fontsDir(), `${fnt.id}.${ext}`);
      if (!fs.existsSync(filePath)) {
        result.fuentesErrores.push({ familia: fnt.familia || fnt.id, error: 'archivo no encontrado' });
        continue;
      }
      const buf = fs.readFileSync(filePath);
      const contentType = ext === 'otf' ? 'font/otf' : (ext === 'ttc' ? 'font/collection' : 'font/ttf');
      const previo = fuentesWeb.get(String(fnt.id));
      const ruta = `${fnt.id}-${huella(buf)}.${ext}`;
      const r = await asegurarArchivo(supabase, cfg, {
        bucket: BUCKET_FUENTES, ruta, buf, contentType, urlActual: previo?.archivo_url,
      });
      const row = {
        id: fnt.id,
        familia: fnt.familia || fnt.id,
        archivo_url: r.url,
        ext,
        activo: true,
        orden: Number.isFinite(fnt.orden) ? fnt.orden : i,
      };
      await supabase.upsertTipografiasRotulos(cfg, [row]); // por fuente → aísla fallas
      result.fuentesPublicadas += 1;
      anotar(result, `tipografía ${fnt.familia || fnt.id}`, r);

      const vieja = rutaEnBucket(cfg, BUCKET_FUENTES, previo?.archivo_url);
      if (vieja && vieja !== ruta && esDeEste(fnt.id, vieja)) {
        await borrarViejos(supabase, cfg, BUCKET_FUENTES, [vieja], result, `tipografía ${fnt.familia || fnt.id}`);
      }
    } catch (e) {
      result.fuentesErrores.push({ familia: fnt.familia || fnt.id, error: e.message });
    }
  }

  // --- Lo que la web tiene publicado y NO está en el catálogo de esta PC ---
  // No se despublica ni se le cambia nada: solo se pasan sus archivos a caché
  // largo (mismo contenido, nombre nuevo), y se avisa que está.
  const idsModelos = new Set(models.map((m) => String(m.id)));
  for (const [id, filaWeb] of modelosWeb) {
    if (idsModelos.has(id)) continue;
    const nombre = filaWeb.nombre || id;
    result.soloEnLaWeb.push({ tipo: 'modelo', nombre });
    try {
      const sizes = { ...(filaWeb.sizes || {}) };
      const viejas = [];
      const hechos = [];
      for (const [key, s] of Object.entries(filaWeb.sizes || {})) {
        const x = await renovarArchivo(supabase, cfg, {
          bucket: BUCKET_MODELOS,
          urlActual: s?.arte_url,
          esPropio: (ruta) => ruta.startsWith(`${id}/`),
          nombreNuevo: (h, ext) => `${id}/${key}-${h}.${ext}`,
        });
        if (x.estado === 'ajena') continue;
        hechos.push({ nombre: `${nombre} (${key})`, r: x.r });
        if (x.estado === 'renovada' && x.url !== s.arte_url) {
          sizes[key] = { ...s, arte_url: x.url };
          viejas.push(x.vieja);
        }
      }
      if (viejas.length) {
        await supabase.cambiarDireccionRotulo(cfg, 'modelos_rotulos', id, { sizes });
      }
      for (const h of hechos) anotar(result, h.nombre, h.r);
      await borrarViejos(supabase, cfg, BUCKET_MODELOS, viejas, result, nombre);
    } catch (e) {
      result.errores.push({ nombre: `${nombre} (está en la web, no en esta PC)`, error: e.message });
    }
  }
  const idsFuentes = new Set(fonts.map((f) => String(f.id)));
  for (const [id, filaWeb] of fuentesWeb) {
    if (idsFuentes.has(id)) continue;
    const nombre = filaWeb.familia || id;
    result.soloEnLaWeb.push({ tipo: 'tipografía', nombre });
    try {
      const x = await renovarArchivo(supabase, cfg, {
        bucket: BUCKET_FUENTES,
        urlActual: filaWeb.archivo_url,
        esPropio: (ruta) => esDeEste(id, ruta),
        nombreNuevo: (h, ext) => `${id}-${h}.${ext}`,
      });
      if (x.estado === 'ajena') continue;
      const cambia = x.estado === 'renovada' && x.url !== filaWeb.archivo_url;
      if (cambia) await supabase.cambiarDireccionRotulo(cfg, 'tipografias_rotulos', id, { archivo_url: x.url });
      anotar(result, `tipografía ${nombre}`, x.r);
      if (cambia) await borrarViejos(supabase, cfg, BUCKET_FUENTES, [x.vieja], result, `tipografía ${nombre}`);
    } catch (e) {
      result.fuentesErrores.push({ familia: `${nombre} (está en la web, no en esta PC)`, error: e.message });
    }
  }

  return result;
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

// Publica la ficha de un mazo con su imagen. `fila` = la ficha SIN preview_path.
// Mismo orden: imagen nueva arriba → ficha → se borra la imagen vieja.
async function publicarMazo({ supabase, cfg, fila, buf }) {
  const id = String(fila.id);
  const previo = await supabase.getMazoBusca2(cfg, id); // null = mazo nuevo
  const ruta = `${id}-${huella(buf)}.png`;
  const r = await asegurarArchivo(supabase, cfg, {
    bucket: BUCKET_MAZOS, ruta, buf, contentType: 'image/png', urlActual: previo?.preview_path,
  });
  await supabase.upsertMazosBusca2(cfg, [{ ...fila, preview_path: r.url }]);
  const vieja = rutaEnBucket(cfg, BUCKET_MAZOS, previo?.preview_path);
  if (vieja && vieja !== ruta && esDeEste(id, vieja)) {
    // Sin importancia si falla: queda una imagen de más que nadie pide.
    try { await supabase.removePublicObject(cfg, BUCKET_MAZOS, [vieja]); } catch (_) { /* ignore */ }
  }
  return { previewUrl: r.url, subido: r.subido, cacheControl: r.cacheControl, cacheLargo: r.cacheLargo };
}

// Borra un mazo de la web: primero la ficha, después su imagen (la que nombraba
// la ficha, y la del nombre viejo por si quedó).
async function borrarMazo({ supabase, cfg, id }) {
  const mazoId = String(id);
  let previo = null;
  try { previo = await supabase.getMazoBusca2(cfg, mazoId); } catch (_) { /* se borra igual */ }
  await supabase.deleteMazoBusca2(cfg, mazoId);
  const deLaFicha = rutaEnBucket(cfg, BUCKET_MAZOS, previo?.preview_path);
  const rutas = [`${mazoId}.png`];
  if (deLaFicha && esDeEste(mazoId, deLaFicha)) rutas.push(deLaFicha);
  // La imagen es de yapa: si falla el borrado, no cortamos.
  try { await supabase.removePublicObject(cfg, BUCKET_MAZOS, [...new Set(rutas)]); } catch (_) { /* ignore */ }
  return true;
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
// una, la vuelve a subir con nombre nuevo y caché, cambia la ficha y borra la
// vieja. Lo dispara el operador con un botón (no corre solo).
async function renovarMazos({ supabase, cfg }) {
  const filas = await supabase.listMazosBusca2(cfg);
  const result = { total: filas.length, renovadas: 0, yaEstaban: 0, ajenas: 0, errores: [], cacheControl: '', sinCacheLargo: [] };
  for (const f of filas) {
    const id = String(f.id);
    try {
      const x = await renovarArchivo(supabase, cfg, {
        bucket: BUCKET_MAZOS,
        urlActual: f.preview_path,
        esPropio: (ruta) => esDeEste(id, ruta),
        nombreNuevo: (h) => `${id}-${h}.png`,
      });
      if (x.estado === 'ajena') { result.ajenas += 1; continue; } // no la subió PrintLayout
      if (x.estado === 'ya') { result.yaEstaban += 1; continue; }
      const cambia = x.url !== f.preview_path;
      if (cambia) await supabase.patchMazoBusca2(cfg, id, { preview_path: x.url });
      result.renovadas += 1;
      if (x.r.cacheLargo) result.cacheControl = x.r.cacheControl;
      else result.sinCacheLargo.push({ archivo: f.nombre || id, cacheControl: x.r.cacheControl || '(sin cabecera)' });
      if (cambia) {
        try { await supabase.removePublicObject(cfg, BUCKET_MAZOS, [x.vieja]); } catch (_) { /* ignore */ }
      }
    } catch (e) {
      result.errores.push({ nombre: f.nombre || id, error: e.message });
    }
  }
  return result;
}

module.exports = {
  BUCKET_MODELOS,
  BUCKET_FUENTES,
  BUCKET_MAZOS,
  huella,
  tieneHuella,
  rutaEnBucket,
  esDeEste,
  asegurarArchivo,
  renovarArchivo,
  publicarRotulos,
  publicarMazo,
  borrarMazo,
  mazosSinCache,
  renovarMazos,
};
