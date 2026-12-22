// Deshacer / rehacer de la HOJA EN BLANCO. PURO (sin pantalla).
//
// La historia de cada hoja (una por pestaña) vive acá y no en la pantalla, así:
//   - abrir "Recortar" (o cualquier cosa que vuelva a armar la hoja) no la borra;
//   - al volver a una pestaña se sigue pudiendo deshacer lo de antes.
// Y el RECORTE entra en la historia: cada versión de una imagen recortada queda
// guardada con una marca corta (`vers`: imageId → marca). La foto de la hoja que
// se anota lleva esas marcas; al deshacer, las imágenes vuelven a la versión de
// esa foto.

import { createHistory } from './editHistory.js';

// Cuántas hojas recuerdan su historia (las de las últimas pestañas usadas).
export const HOJAS_CON_MEMORIA = 8;

const memorias = new Map(); // clave → memoria (en orden de uso: la última, al final)

/** Memoria nueva, suelta (sin clave). */
export function newSheetMemory() {
  return {
    history: createHistory(),
    vers: {},             // imageId → marca de la versión que se ve ahora
    base: {},             // imageId → marca de cómo era ANTES del primer recorte
    versiones: new Map(), // marca → campos de la imagen en esa versión
    n: 0,
  };
}

/** La memoria de la hoja `clave` (la crea si no hay). */
export function sheetMemory(clave) {
  let m = memorias.get(clave);
  if (m) {
    memorias.delete(clave);
  } else {
    m = newSheetMemory();
  }
  memorias.set(clave, m);
  while (memorias.size > HOJAS_CON_MEMORIA) memorias.delete(memorias.keys().next().value);
  return m;
}

/** Lo que se anota en cada paso. */
export function sheetSnapshot(mem, paper, items) {
  return { paper, items, vers: mem.vers };
}

/**
 * Se recortó la imagen `vieja` con estos `cambios`: se guardan cómo era (la
 * primera vez) y la versión nueva. Devuelve las marcas nuevas (`mem.vers`).
 */
export function rememberCrop(mem, vieja, cambios) {
  const id = vieja?.id;
  if (id == null || !cambios) return mem.vers;
  if (!mem.base[id]) {
    const t0 = `${id}#0`;
    const antes = {};
    for (const k of Object.keys(cambios)) antes[k] = vieja[k] === undefined ? null : vieja[k];
    mem.versiones.set(t0, antes);
    mem.base[id] = t0;
  }
  mem.n += 1;
  const t = `${id}#${mem.n}`;
  mem.versiones.set(t, { ...cambios });
  mem.vers = { ...mem.vers, [id]: t };
  pruneVersions(mem);
  return mem.vers;
}

/**
 * Volver a una foto anotada: qué imágenes hay que cambiar para que queden como
 * en esa foto. → [{ id, cambios }]. Deja `mem.vers` como en la foto.
 */
export function imagesToRestore(mem, versFoto) {
  const destino = versFoto && typeof versFoto === 'object' ? versFoto : {};
  const ids = new Set([...Object.keys(mem.vers), ...Object.keys(destino)]);
  const out = [];
  for (const id of ids) {
    const quiero = destino[id] ?? mem.base[id];
    const tengo = mem.vers[id] ?? mem.base[id];
    if (quiero && quiero !== tengo && mem.versiones.has(quiero)) out.push({ id, cambios: { ...mem.versiones.get(quiero) } });
  }
  mem.vers = { ...destino };
  return out;
}

// Las versiones que ya no puede alcanzar ningún paso (se fueron del historial)
// se sueltan: son imágenes enteras y pesan.
export function pruneVersions(mem) {
  const usadas = new Set([...Object.values(mem.base), ...Object.values(mem.vers)]);
  for (const foto of mem.history.entries) {
    try {
      const v = JSON.parse(foto)?.vers;
      if (v) for (const t of Object.values(v)) usadas.add(t);
    } catch { /* foto rara: no cuenta */ }
  }
  for (const t of [...mem.versiones.keys()]) if (!usadas.has(t)) mem.versiones.delete(t);
}
