const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

// Persistencia del "trabajo en curso" por plantilla. Un archivo JSON por
// templateId, asi guardar uno no toca a los otros. NO se guarda el historial
// de undo/redo (es transient — se pierde al cerrar la app), solo el estado
// final: imagenes cargadas + asignaciones de celdas + minPages.
//
// Resguardos (auditoria G4.3): "no hay archivo" y "no se pudo leer" son cosas
// DISTINTAS. load() devuelve null solo si no hay nada guardado; si el archivo
// esta roto (o el disco falla) TIRA ERROR, asi la pantalla no toma la pestaña
// por vacia y no pisa el trabajo. Ademas cada guardado deja el anterior como
// <id>.json.bak, y un archivo roto se aparta como <id>.json.roto-<fecha> antes
// de escribir encima (nunca se tira sin dejar copia).

const SUBDIR = 'work-states';

// Ids cuyo archivo principal se leyo roto en esta sesion: el proximo guardado
// lo aparta en vez de rotarlo al .bak (que puede ser la unica copia buena).
const principalRoto = new Set();

function getDir() {
  return path.join(app.getPath('userData'), SUBDIR);
}

function getFilePath(templateId) {
  // Sanitize: solo permitir caracteres safe (los ids son tpl_xxx, dyn_xxx).
  const safe = String(templateId).replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(getDir(), `${safe}.json`);
}

// Lee y valida un archivo. Tira error si no se puede leer o no es un objeto.
function leerArchivo(file) {
  const raw = fs.readFileSync(file, 'utf-8');
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('el archivo no tiene un trabajo valido');
  }
  return parsed;
}

function load(templateId) {
  const file = getFilePath(templateId);
  const bak = `${file}.bak`;
  if (fs.existsSync(file)) {
    try {
      return leerArchivo(file);
    } catch (err) {
      console.error(`[work-states] failed to read ${templateId}:`, err);
      principalRoto.add(templateId);
      // Recuperar el guardado anterior si esta sano.
      if (fs.existsSync(bak)) {
        try {
          const prev = leerArchivo(bak);
          console.warn(`[work-states] ${templateId}: se recupera la copia .bak`);
          return prev;
        } catch (errBak) {
          console.error(`[work-states] ${templateId}: la copia .bak tampoco se puede leer:`, errBak);
        }
      }
      throw new Error(`No se pudo leer el trabajo guardado (${templateId}): ${err?.message || err}`);
    }
  }
  // Sin principal pero con .bak: se corto entre "principal → .bak" y
  // ".tmp → principal" (corte de luz). El .bak es el ultimo guardado bueno.
  if (fs.existsSync(bak)) {
    try {
      return leerArchivo(bak);
    } catch (err) {
      console.error(`[work-states] ${templateId}: la copia .bak no se puede leer:`, err);
      throw new Error(`No se pudo leer el trabajo guardado (${templateId}): ${err?.message || err}`);
    }
  }
  return null;
}

// Aparta un archivo roto con un nombre que no pisa a ningun otro. Primero
// intenta renombrar (barato); si no puede (antivirus, archivo tomado), copia.
// Si tampoco puede copiar, tira: NO se escribe encima sin dejar copia.
function apartarRoto(file) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let destino = `${file}.roto-${stamp}`;
  for (let n = 2; fs.existsSync(destino); n++) destino = `${file}.roto-${stamp}-${n}`;
  try {
    fs.renameSync(file, destino);
  } catch (_) {
    fs.copyFileSync(file, destino);
  }
  console.warn(`[work-states] archivo roto apartado en ${path.basename(destino)}`);
}

// Escritura atomica: tmp + rename. Asi un crash mid-write no corrompe el JSON
// (worst case: te quedaste con el ultimo save bueno). El guardado anterior
// queda como .bak (rename, sin copiar: no duplica el costo de escribir).
function save(templateId, state) {
  const file = getFilePath(templateId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  const payload = {
    ...state,
    savedAt: new Date().toISOString(),
  };
  fs.writeFileSync(tmp, JSON.stringify(payload), 'utf-8');
  if (fs.existsSync(file)) {
    if (principalRoto.has(templateId)) {
      apartarRoto(file);
    } else {
      // Best-effort: si no se puede hacer la copia, igual se guarda lo nuevo
      // (el rename de abajo es atomico, el principal nunca queda a medias).
      try { fs.renameSync(file, `${file}.bak`); } catch (err) {
        console.warn(`[work-states] ${templateId}: no se pudo dejar el .bak:`, err?.message || err);
      }
    }
  }
  fs.renameSync(tmp, file);
  principalRoto.delete(templateId);
  return { ok: true };
}

function remove(templateId) {
  const file = getFilePath(templateId);
  for (const f of [file, `${file}.bak`, `${file}.tmp`]) {
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  principalRoto.delete(templateId);
  return { ok: true };
}

function list() {
  const dir = getDir();
  if (!fs.existsSync(dir)) return [];
  try {
    // Un id cuenta si tiene principal o .bak (corte entre los dos renombres).
    // Los .tmp y los .roto-<fecha> no son pestañas.
    const ids = new Set();
    for (const name of fs.readdirSync(dir)) {
      if (name.endsWith('.json')) ids.add(name.slice(0, -5)); // quitar .json
      else if (name.endsWith('.json.bak')) ids.add(name.slice(0, -9));
    }
    return [...ids];
  } catch (err) {
    console.error('[work-states] failed to list:', err);
    return [];
  }
}

module.exports = { load, save, remove, list };
