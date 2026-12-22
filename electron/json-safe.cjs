// Lectura y escritura SEGURAS de los archivos JSON del userData (auditoria
// G4.3 / M4.7). Mismo resguardo que estrenaron los "trabajos en curso"
// (work-states, v0.1.243), ahora en un solo lugar para todos:
//
//  - Escritura atomica: se escribe <archivo>.tmp y recien despues se renombra.
//    Un corte de luz a mitad de camino nunca deja el archivo principal a medias.
//  - Copia anterior: antes de reemplazar, el principal pasa a <archivo>.bak
//    (renombrar, sin copiar: no duplica el costo de escribir).
//  - "No hay archivo" y "no se pudo leer" son cosas DISTINTAS: si el principal
//    esta roto se usa el .bak; y el proximo guardado APARTA el roto como
//    <archivo>.roto-<fecha> en vez de tirarlo al .bak (que puede ser la unica
//    copia buena). Nunca se escribe encima de algo roto sin dejar copia.
//
// No depende de electron: recibe rutas completas.

const fs = require('node:fs');
const path = require('node:path');

// Rutas cuyo principal se leyo roto en esta sesion (ver arriba).
const principalRoto = new Set();

function leerYValidar(file, validar) {
  const raw = fs.readFileSync(file, 'utf-8');
  const parsed = JSON.parse(raw);
  if (validar && !validar(parsed)) throw new Error('el contenido no tiene la forma esperada');
  return parsed;
}

// Lee un JSON con respaldo. Devuelve:
//   { estado: 'ok',   datos }  principal sano
//   { estado: 'bak',  datos }  principal roto o ausente, se recupero la copia .bak
//   { estado: 'nada' }         no hay nada guardado (ni principal ni .bak)
//   { estado: 'roto', error }  hay algo guardado pero no se puede leer
// `validar(parsed)` devuelve false si la forma no sirve (cuenta como roto).
function leerJson(file, { validar, etiqueta = path.basename(file) } = {}) {
  const bak = `${file}.bak`;
  if (fs.existsSync(file)) {
    try {
      return { estado: 'ok', datos: leerYValidar(file, validar) };
    } catch (err) {
      console.error(`[${etiqueta}] no se pudo leer ${path.basename(file)}:`, err?.message || err);
      principalRoto.add(file);
      if (fs.existsSync(bak)) {
        try {
          const datos = leerYValidar(bak, validar);
          console.warn(`[${etiqueta}] se recupera la copia .bak`);
          return { estado: 'bak', datos };
        } catch (errBak) {
          console.error(`[${etiqueta}] la copia .bak tampoco se puede leer:`, errBak?.message || errBak);
        }
      }
      return { estado: 'roto', error: err };
    }
  }
  // Sin principal pero con .bak: se corto entre "principal → .bak" y
  // ".tmp → principal" (corte de luz). El .bak es el ultimo guardado bueno.
  if (fs.existsSync(bak)) {
    try {
      return { estado: 'bak', datos: leerYValidar(bak, validar) };
    } catch (err) {
      console.error(`[${etiqueta}] la copia .bak no se puede leer:`, err?.message || err);
      return { estado: 'roto', error: err };
    }
  }
  return { estado: 'nada' };
}

// Aparta un archivo roto con un nombre que no pisa a ningun otro. Primero
// intenta renombrar (barato); si no puede (antivirus, archivo tomado), copia.
// Si tampoco puede copiar, tira: NO se escribe encima sin dejar copia.
function apartarRoto(file, etiqueta = path.basename(file)) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let destino = `${file}.roto-${stamp}`;
  for (let n = 2; fs.existsSync(destino); n++) destino = `${file}.roto-${stamp}-${n}`;
  try {
    fs.renameSync(file, destino);
  } catch (_) {
    fs.copyFileSync(file, destino);
  }
  console.warn(`[${etiqueta}] archivo roto apartado en ${path.basename(destino)}`);
  return destino;
}

// Escribe `datos` como JSON de forma atomica, dejando el guardado anterior
// como .bak. `espacios` = indentacion de JSON.stringify (por defecto ninguna).
function escribirJson(file, datos, { espacios, etiqueta = path.basename(file) } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(datos, null, espacios), 'utf-8');
  if (fs.existsSync(file)) {
    if (principalRoto.has(file)) {
      apartarRoto(file, etiqueta);
    } else {
      // Best-effort: si no se puede dejar la copia, igual se guarda lo nuevo
      // (el rename de abajo es atomico, el principal nunca queda a medias).
      try { fs.renameSync(file, `${file}.bak`); } catch (err) {
        console.warn(`[${etiqueta}] no se pudo dejar el .bak:`, err?.message || err);
      }
    }
  }
  fs.renameSync(tmp, file);
  principalRoto.delete(file);
}

// Borra el archivo con su copia y su temporal (borrar de verdad, p. ej. al
// cerrar una pestaña: no tiene que resucitar del .bak).
function borrarJson(file) {
  for (const f of [file, `${file}.bak`, `${file}.tmp`]) {
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  principalRoto.delete(file);
}

// Escritura atomica de un archivo que eligio el usuario (.pljob): .tmp al lado
// y renombre encima. Si algo falla, el archivo anterior queda como estaba (antes
// se truncaba primero y un corte dejaba el .pljob vacio). Devuelve los bytes.
function escribirTextoAtomico(file, texto) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.guardando.tmp`;
  try {
    fs.writeFileSync(tmp, texto, 'utf-8');
    // Verificar lo escrito ANTES de reemplazar: una escritura truncada (disco
    // lleno) no tiene que pisar el archivo bueno.
    const esperado = Buffer.byteLength(texto, 'utf-8');
    const real = fs.statSync(tmp).size;
    if (real !== esperado) {
      throw new Error(`guardado incompleto: ${real} de ${esperado} bytes`);
    }
    fs.renameSync(tmp, file);
    return esperado;
  } catch (err) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) { /* nada */ }
    throw err;
  }
}

module.exports = { leerJson, escribirJson, borrarJson, apartarRoto, escribirTextoAtomico };
