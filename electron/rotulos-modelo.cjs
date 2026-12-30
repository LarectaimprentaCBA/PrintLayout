// Guardar un modelo de rótulos: los archivos de arte de cada tamaño y lo que se
// anota de cada uno en el índice. Solo disco y datos, sin electron (se prueba
// con node). Los handlers del main (rotulos:model-save, rotulos:models-anotar)
// usan esto.
//
// De cada tamaño se guarda:
//   arteFile, artePath, ext, wPx, hPx, cutMm, textBox      (como siempre)
//   arteIncluyeRecuadro   la marca "el arte ya trae el recuadro" de ESE tamaño
//   deteccion             lo que se sabe del recuadro: { tipo, confianza, visto }
//                         (lo usa la vista "Para revisar")
//   recuadroObligatorio   true = "fondo obligatorio": el recuadro va siempre
//                         (contrato §16.5). Junto con arteIncluyeRecuadro sólo si
//                         el tamaño tiene recuadroCubre
//   recuadroCubre         { x, y, w, h, rotation, r? } el fondo fijo que tapa la franja
//                         pintada del arte (contrato §16.6). Lleva siempre
//                         recuadroObligatorio
//   (y del modelo: titulo, categoria, palabras = lo que lee y busca el cliente en la
//    web, contrato §16.8. `nombre` sigue siendo el NÚMERO del modelo.)
//   arteHuella            la huella del archivo de arte (para saber, al volver a una
//                         copia de la lista, si el dibujo es el mismo)

const fs = require('node:fs');
const path = require('node:path');

const crypto = require('node:crypto');

const TAMANOS = ['grande', 'intermedio', 'chico'];
const huellaDe = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);
const TIPOS = new Set(['recuadro', 'libre', 'suave', 'nada', 'mano', 'cambio', 'distinto']);
const CONFIANZAS = new Set(['alta', 'media', 'baja']);

// Lo que se guarda de la detección, y nada más (lo que llega de la pantalla no
// se copia tal cual al índice). → objeto limpio o null.
function limpiarDeteccion(d) {
  if (!d || typeof d !== 'object') return null;
  const out = {
    tipo: TIPOS.has(d.tipo) ? d.tipo : 'mano',
    confianza: CONFIANZAS.has(d.confianza) ? d.confianza : 'baja',
    visto: !!d.visto,
  };
  if (d.marcaCambiada) out.marcaCambiada = true;
  if (d.fondoDudoso) out.fondoDudoso = true;
  return out;
}

// Un recuadro válido (mm y grados), o null.
function limpiarCaja(b) {
  if (!b || typeof b !== 'object') return null;
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
  const x = n(b.x); const y = n(b.y); const w = n(b.w); const h = n(b.h);
  if (x === null || y === null || w === null || h === null || !(w > 0) || !(h > 0)) return null;
  return { x, y, w, h, rotation: n(b.rotation) || 0 };
}

// El fondo que tapa la franja: una caja válida más el radio de las puntas, o null.
function limpiarCubre(c) {
  const b = limpiarCaja(c);
  if (!b) return null;
  const r = Math.min(Number(c.r), b.w / 2, b.h / 2);
  return r > 0 ? { ...b, r } : b;
}

// Escribe los artes de un modelo en `dir` y devuelve sus tamaños para el índice.
//   sizes: { <tamaño>: { dataUrl, ext, wPx, hPx, cutMm, textBox, arteIncluyeRecuadro?, deteccion? }
//                      | { conservar: true } }
//     conservar = ese tamaño no cambia: queda el archivo y lo anotado en `previo`
//                 (el tamaño que no vino en la carpeta y el modelo ya tenía).
//                 Con `aunqueFalte`, también si su archivo no está: el tamaño sigue en
//                 el modelo, para volver a cargarle la imagen.
//   previo: el modelo como está hoy en el índice (o null si es nuevo)
//   escribir(ruta, buffer): async, la escritura con reintentos del main
//   aBuffer(dataUrl): Buffer
// Los archivos de arte que ya no corresponden se quitan. → { savedSizes }
async function escribirTamanos({ dir, sizes, previo = null, escribir, aBuffer }) {
  fs.mkdirSync(dir, { recursive: true });
  const savedSizes = {};
  const keepFiles = new Set();
  for (const key of TAMANOS) {
    const s = sizes?.[key];
    if (!s) continue;
    if (s.conservar) {
      const p = previo?.sizes?.[key];
      if (p?.arteFile && (s.aunqueFalte || fs.existsSync(path.join(dir, p.arteFile)))) {
        savedSizes[key] = { ...p, artePath: path.join(dir, p.arteFile) };
        keepFiles.add(p.arteFile);
      }
      continue;
    }
    if (!s.dataUrl) continue;
    const ext = String(s.ext || 'png').toLowerCase();
    const arteFile = `${key}.${ext}`;
    const ruta = path.join(dir, arteFile);
    const bytes = aBuffer(s.dataUrl);
    // El mismo dibujo no se vuelve a escribir: queda con su fecha.
    let igual = false;
    try { igual = fs.readFileSync(ruta).equals(bytes); } catch (_) { /* no estaba */ }
    if (!igual) await escribir(ruta, bytes);
    keepFiles.add(arteFile);
    const entrada = {
      arteFile,
      artePath: path.join(dir, arteFile),
      ext,
      wPx: s.wPx || null,
      hPx: s.hPx || null,
      cutMm: s.cutMm || null, // {w,h,radius} fijo del tamaño
      textBox: s.textBox || null, // {x,y,w,h,rotation} en mm/grados, relativa al rótulo
    };
    // Un arte de antes que sigue igual queda sin huella, como en las copias viejas.
    const p = previo?.sizes?.[key];
    if (!igual || !p || p.arteFile !== arteFile) entrada.arteHuella = huellaDe(bytes);
    else if (p.arteHuella) entrada.arteHuella = p.arteHuella;
    if (typeof s.arteIncluyeRecuadro === 'boolean') entrada.arteIncluyeRecuadro = s.arteIncluyeRecuadro;
    const cubre = limpiarCubre(s.recuadroCubre);
    if (cubre || (s.recuadroObligatorio === true && s.arteIncluyeRecuadro !== true)) entrada.recuadroObligatorio = true;
    if (cubre) entrada.recuadroCubre = cubre;
    const deteccion = limpiarDeteccion(s.deteccion);
    if (deteccion) entrada.deteccion = deteccion;
    savedSizes[key] = entrada;
  }
  // Podar artes viejos que ya no van (tamaño quitado, o cambió png<->jpg). Son
  // nombres DISTINTOS a los recién escritos: borrarlos no recrea nada.
  try {
    for (const f of fs.readdirSync(dir)) {
      if (!keepFiles.has(f)) { try { fs.rmSync(path.join(dir, f), { force: true }); } catch (_) { /* noop */ } }
    }
  } catch (_) { /* noop */ }
  return { savedSizes };
}

// Anota datos en tamaños de modelos SIN tocar los archivos de arte: la marca por
// tamaño, lo que se sabe de la detección y el recuadro (al traerlo de un
// respaldo). Un modelo o un tamaño que no existe se saltea.
//   cambios: [{ id, arteIncluyeRecuadro?, sizes: { <tamaño>: { deteccion?, arteIncluyeRecuadro?, textBox?, recuadroObligatorio?, recuadroCubre? (null = sacarlo) } } }]
// → { lista (nueva), tocados }
function anotarEnLista(lista, cambios, ahora = new Date().toISOString()) {
  const out = (lista || []).map((m) => m);
  let tocados = 0;
  for (const c of cambios || []) {
    const i = out.findIndex((m) => m && m.id === c?.id);
    if (i < 0) continue;
    const m = { ...out[i], sizes: { ...(out[i].sizes || {}) } };
    let cambio = false; let deFondo = false;
    for (const key of TAMANOS) {
      const datos = c.sizes?.[key];
      if (!datos || !m.sizes[key]) continue;
      const s = { ...m.sizes[key] };
      if (typeof datos.arteIncluyeRecuadro === 'boolean' && s.arteIncluyeRecuadro !== datos.arteIncluyeRecuadro) { s.arteIncluyeRecuadro = datos.arteIncluyeRecuadro; cambio = true; deFondo = true; }
      if (typeof datos.recuadroObligatorio === 'boolean' && !!s.recuadroObligatorio !== datos.recuadroObligatorio) {
        if (datos.recuadroObligatorio) s.recuadroObligatorio = true; else delete s.recuadroObligatorio;
        cambio = true; deFondo = true;
      }
      // El fondo que tapa la franja: un rectángulo lo pone, null lo saca.
      if (datos.recuadroCubre !== undefined) {
        const cubre = limpiarCubre(datos.recuadroCubre);
        if (JSON.stringify(cubre) !== JSON.stringify(s.recuadroCubre || null) && (cubre || datos.recuadroCubre === null)) {
          if (cubre) s.recuadroCubre = cubre; else delete s.recuadroCubre;
          cambio = true; deFondo = true;
        }
      }
      if (s.recuadroCubre) s.recuadroObligatorio = true; // el que tapa la franja va siempre
      else if (datos.recuadroCubre === null && datos.recuadroObligatorio !== true) delete s.recuadroObligatorio; // se va con el fondo que lo ponía
      else if (s.arteIncluyeRecuadro === true) delete s.recuadroObligatorio; // sin ese fondo no pueden ir juntas
      const caja = limpiarCaja(datos.textBox);
      if (caja) { s.textBox = caja; cambio = true; deFondo = true; }
      const deteccion = limpiarDeteccion(datos.deteccion);
      if (deteccion) { s.deteccion = deteccion; cambio = true; }
      m.sizes[key] = s;
    }
    if (typeof c.arteIncluyeRecuadro === 'boolean' && !!m.arteIncluyeRecuadro !== c.arteIncluyeRecuadro) { m.arteIncluyeRecuadro = c.arteIncluyeRecuadro; cambio = true; deFondo = true; }
    if (!cambio) continue;
    // Anotar que ya se miró no es un cambio del modelo: la fecha solo se mueve
    // cuando cambia cómo se imprime (recuadro o marca).
    if (deFondo) m.updatedAt = ahora;
    out[i] = m;
    tocados += 1;
  }
  return { lista: out, tocados };
}

// Nombre, categoría y palabras de búsqueda de un modelo. El nombre va en `titulo`: `nombre`
// es el número, con el que se reconoce el modelo en todos lados.
const nombresDe = (m) => ({ nombre: m?.titulo || '', categoria: m?.categoria || '', palabras: m?.palabras || '' });
function ponerNombre(m, campo, valor) {
  const k = campo === 'nombre' ? 'titulo' : campo;
  if (valor) m[k] = valor; else delete m[k];
}

// ¿La imagen está entera? Casi siempre alcanza con mirar cómo termina. Si no termina
// como corresponde puede ser que tenga algo pegado atrás (algunos programas lo hacen) o
// que esté cortada: ahí sí se recorre.
async function pngEntero(fd, size) {
  const c = Buffer.alloc(12);
  if (size >= 20) { await fd.read(c, 0, 12, size - 12); if (c.toString('latin1', 4, 8) === 'IEND') return true; }
  for (let o = 8; o + 12 <= size;) {
    await fd.read(c, 0, 8, o);
    if (c.toString('latin1', 4, 8) === 'IEND') return true;
    o += 12 + c.readUInt32BE(0);
  }
  return false;
}
async function jpgEntero(fd, size) {
  const c = Buffer.alloc(2);
  if (size >= 4) { await fd.read(c, 0, 2, size - 2); if (c[0] === 0xff && c[1] === 0xd9) return true; }
  const b = Buffer.alloc(size); await fd.read(b, 0, size, 0);
  for (let o = 2; o + 4 <= size;) {
    if (b[o] !== 0xff) return false;
    const m = b[o + 1];
    if (m === 0xff) { o += 1; continue; } // relleno
    if (m === 0xd9) return true;
    o += 2 + b.readUInt16BE(o + 2);
    if (m !== 0xda) continue;
    // Los datos de la imagen: hasta la próxima marca que no sea FF00 ni de reinicio.
    while (o + 1 < size && !(b[o] === 0xff && b[o + 1] !== 0 && b[o + 1] !== 0xff && !(b[o + 1] >= 0xd0 && b[o + 1] <= 0xd7))) o += 1;
    if (o + 1 < size && b[o + 1] === 0xd9) return true;
  }
  return false;
}

// Los artes que no se pueden usar: falta el archivo, está vacío, cortado o no es una
// imagen. De los sanos mira sólo el principio y el final.
// → [{ id, key, motivo }]
async function artesConProblema(models, modelDir) {
  const out = [];
  for (const m of models || []) {
    for (const key of TAMANOS) {
      const s = m?.sizes?.[key];
      if (!s?.arteFile) continue;
      let motivo = '';
      let fd = null;
      try {
        fd = await fs.promises.open(path.join(modelDir(m.id), path.basename(s.arteFile)), 'r');
        const { size } = await fd.stat();
        if (size === 0) motivo = 'El archivo del dibujo está vacío.';
        else {
          const punta = Buffer.alloc(Math.min(12, size)); await fd.read(punta, 0, punta.length, 0);
          const png = punta.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
          const jpg = punta[0] === 0xff && punta[1] === 0xd8;
          if (!png && !jpg) motivo = 'El archivo del dibujo está dañado: no es una imagen.';
          else if (!await (png ? pngEntero : jpgEntero)(fd, size)) motivo = 'El archivo del dibujo está cortado.';
        }
      } catch (err) {
        motivo = err.code === 'ENOENT' ? 'Falta el archivo del dibujo.' : `No se puede leer el archivo del dibujo (${err.code || err.message}).`;
      } finally { if (fd !== null) await fd.close().catch(() => {}); }
      if (motivo) out.push({ id: m.id, key, motivo });
    }
  }
  return out;
}

module.exports = { nombresDe, ponerNombre, huellaDe, artesConProblema, TAMANOS, limpiarDeteccion, limpiarCaja, limpiarCubre, escribirTamanos, anotarEnLista };
