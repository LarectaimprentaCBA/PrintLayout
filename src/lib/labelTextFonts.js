// Tipografías para el "Texto en la etiqueta" (solo navegador): las instaladas
// en Windows + las de la biblioteca de Rótulos. Carga cada una UNA vez, la deja
// disponible para dibujar en pantalla (FontFace) y guarda sus bytes para
// incrustarla en el PDF.

const cargadas = new Map(); // clave → Promise<{ family, bytes, ascent, descent }>
let listaPr = null;

export function fontKey(ref) {
  return ref && ref.id ? `${ref.src === 'lib' ? 'lib' : 'windows'}:${ref.id}` : '';
}

function api() {
  return typeof window !== 'undefined' ? window.printlayout : null;
}

async function leerBytes(ref) {
  const a = api();
  if (!a) throw new Error('sin acceso a las tipografías');
  if (ref.src === 'lib') {
    const r = await a.rotulos.readFont(ref.id);
    if (!r?.ok) throw new Error(r?.error || 'No se encontró la tipografía.');
    return new Uint8Array(await (await fetch(r.dataUrl)).arrayBuffer());
  }
  const r = await a.fonts.readSystem(ref.id);
  if (!r?.ok) throw new Error(r?.error || 'Esa tipografía no está instalada en esta PC.');
  return r.bytes instanceof Uint8Array ? r.bytes : new Uint8Array(r.bytes);
}

let lienzo = null;
function ctx2d() {
  if (!lienzo) lienzo = document.createElement('canvas').getContext('2d');
  return lienzo;
}

/**
 * Carga una tipografía. Devuelve:
 *   family  → nombre para usar en pantalla (font-family)
 *   bytes   → el archivo, para incrustar en el PDF
 *   ascent / descent → cuánto sube y baja la letra, como fracción del tamaño
 */
export function loadLabelFont(ref) {
  const key = fontKey(ref);
  if (!key) return Promise.reject(new Error('sin tipografía'));
  let pr = cargadas.get(key);
  if (pr) return pr;
  pr = (async () => {
    const bytes = await leerBytes(ref);
    const family = `PLTxt_${key.replace(/[^a-z0-9]/gi, '_')}`;
    // Copia propia del buffer: FontFace se lo puede quedar.
    const face = new FontFace(family, bytes.slice().buffer);
    await face.load();
    document.fonts.add(face);
    const c = ctx2d();
    c.font = `200px "${family}"`;
    const m = c.measureText('Hg');
    const asc = Number.isFinite(m.fontBoundingBoxAscent) ? m.fontBoundingBoxAscent / 200 : 0.8;
    const desc = Number.isFinite(m.fontBoundingBoxDescent) ? m.fontBoundingBoxDescent / 200 : 0.2;
    return { family, bytes, ascent: asc || 0.8, descent: desc || 0.2 };
  })();
  pr.catch(() => { if (cargadas.get(key) === pr) cargadas.delete(key); });
  cargadas.set(key, pr);
  return pr;
}

/** Medidor de ancho (en puntos) para una tipografía ya cargada. */
export function makeMeasure(family) {
  const memo = new Map();
  return (line, sizePt) => {
    const s = String(line ?? '');
    let w = memo.get(s);
    if (w === undefined) {
      const c = ctx2d();
      c.font = `200px "${family}"`;
      w = c.measureText(s).width / 200;
      if (memo.size > 2000) memo.clear();
      memo.set(s, w);
    }
    return w * sizePt;
  };
}

/**
 * Las tipografías que se pueden elegir.
 * @returns {Promise<{ lib: Array<{src,id,name}>, windows: Array<{src,id,name}>, error?: string }>}
 */
export function listLabelFonts({ refresh = false } = {}) {
  if (listaPr && !refresh) return listaPr;
  listaPr = (async () => {
    const a = api();
    const out = { lib: [], windows: [] };
    if (!a) return out;
    try {
      const fl = await a.rotulos.fontsList();
      out.lib = (Array.isArray(fl) ? fl : []).map((f) => ({ src: 'lib', id: f.id, name: f.familia || f.id }));
      out.lib.sort((x, y) => x.name.localeCompare(y.name, 'es', { sensitivity: 'base' }));
    } catch (err) { out.error = err.message; }
    try {
      const r = await a.fonts.listSystem();
      if (r?.ok) out.windows = r.fuentes.map((f) => ({ src: 'windows', id: f.id, name: f.nombre }));
      else out.error = r?.error || out.error;
    } catch (err) { out.error = err.message; }
    return out;
  })();
  listaPr.catch(() => { listaPr = null; });
  return listaPr;
}

/** La tipografía con la que arranca: Arial si está; si no, la primera que haya. */
export function defaultFont(lista) {
  const w = lista?.windows || [];
  return w.find((f) => f.id.toLowerCase() === 'arial.ttf') || w[0] || (lista?.lib || [])[0] || null;
}
