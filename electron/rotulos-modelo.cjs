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

const fs = require('node:fs');
const path = require('node:path');

const TAMANOS = ['grande', 'intermedio', 'chico'];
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

// Escribe los artes de un modelo en `dir` y devuelve sus tamaños para el índice.
//   sizes: { <tamaño>: { dataUrl, ext, wPx, hPx, cutMm, textBox, arteIncluyeRecuadro?, deteccion? }
//                      | { conservar: true } }
//     conservar = ese tamaño no cambia: queda el archivo y lo anotado en `previo`
//                 (el tamaño que no vino en la carpeta y el modelo ya tenía).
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
      if (p?.arteFile && fs.existsSync(path.join(dir, p.arteFile))) {
        savedSizes[key] = { ...p, artePath: path.join(dir, p.arteFile) };
        keepFiles.add(p.arteFile);
      }
      continue;
    }
    if (!s.dataUrl) continue;
    const ext = String(s.ext || 'png').toLowerCase();
    const arteFile = `${key}.${ext}`;
    await escribir(path.join(dir, arteFile), aBuffer(s.dataUrl));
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
    if (typeof s.arteIncluyeRecuadro === 'boolean') entrada.arteIncluyeRecuadro = s.arteIncluyeRecuadro;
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
//   cambios: [{ id, arteIncluyeRecuadro?, sizes: { <tamaño>: { deteccion?, arteIncluyeRecuadro?, textBox? } } }]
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

module.exports = { TAMANOS, limpiarDeteccion, limpiarCaja, escribirTamanos, anotarEnLista };
