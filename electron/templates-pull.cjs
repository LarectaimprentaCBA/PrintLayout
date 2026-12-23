// Bajar las plantillas compartidas a esta PC (templates:sync-pull del main).
// Sacado del main a una funcion con sus dependencias inyectadas para poder
// probarlo sin red y sin el userData real (__tests__/templatesSync.test.cjs).
//
// Reglas:
//  - Una plantilla compartida vive en esta PC con EL MISMO id que en el
//    manifest. Si el hash del manifest es el que ya tiene guardado, no se toca.
//  - Hash distinto pero el contenido local ya es igual al compartido (p. ej.
//    "Compartir todas" re-subio sin cambios, o el hash ahora cubre mas campos):
//    solo se actualiza la marca, sin bajar nada ni pisar nada (auditoria M4.8).
//  - Si cambio de verdad, se baja y REEMPLAZA a la copia de esa compartida
//    (mismo id). Los datos de pestaña de la PC que la subio no se copian.
//  - Auditoria M4.9: NUNCA se borra una plantilla local que no sea la copia de
//    esa compartida. Antes, una local con el mismo nombre (pero otro id) se
//    borraba "para no duplicar", y era la plantilla propia de esta PC. Ahora
//    quedan las dos; se informan en `sameName`.
//  - Borrado "de todas las PCs": una plantilla que vino del repo (sharedAt) y
//    cuyo id ya no esta en el manifest se saca. Solo si el manifest trajo
//    alguna plantilla (un manifest vacio o un error de red no borra todo).
//  - Cambios de esta PC SIN compartir: si la copia local de una compartida se
//    edito en esta PC despues de su ultima sincronizacion (localEditedAt, que se
//    pone al guardar desde la pantalla y se borra al compartir o al bajar) y su
//    contenido ya no es el compartido, el pull NO la pisa: queda la local y se
//    informa en `keptLocal` (antes se perdian los cambios sin aviso).
//  - Nombre de corte (cutId = QR = nombre del .plt) repetido entre una plantilla
//    PROPIA de esta PC y una compartida (pueden convivir con el mismo nombre
//    desde M4.9): imprimir una pisaba el .plt de la otra. La propia pasa a
//    "<corte>-<4 del id>" (estable); la compartida no se toca. Va en
//    `cutIdRenamed`.

// Datos de la pestaña de la PC que compartio: no son de la plantilla.
// localEditedAt: marca de esta PC ("la edite y no la comparti"), no viaja.
const CAMPOS_DE_PESTANA = ['temporal', 'tabBacked', 'sourceTemplateId', 'localEditedAt'];

function sinCamposDePestana(tpl) {
  const out = { ...tpl };
  for (const k of CAMPOS_DE_PESTANA) delete out[k];
  return out;
}

// Guardado desde la pantalla (templates:save): marca que esta PC la edito.
function marcarEdicionLocal(tpl, ahora = new Date()) {
  if (!tpl || typeof tpl !== 'object') return tpl;
  return { ...tpl, localEditedAt: ahora.toISOString() };
}

// ¿La copia local de una compartida tiene cambios de esta PC sin compartir?
// localEditedAt existe solo si se edito DESPUES de su ultima sincronizacion
// (sharedAt): compartir y bajar la borran. No se comparan las dos fechas porque
// sharedAt la pone el reloj de la PC que compartio (si estaba adelantado, una
// edicion de aca pareceria "anterior" y se perderia). Ademas el contenido tiene
// que ser distinto del sincronizado: guardar sin cambiar nada no cuenta.
function tieneCambiosSinCompartir(localTpl, hashTemplateContent) {
  if (!localTpl || !localTpl.sharedAt || !localTpl.localEditedAt) return false;
  if (!localTpl.sharedHash) return true;
  return hashTemplateContent(localTpl) !== localTpl.sharedHash;
}

// --- Nombre de corte (misma regla que slugCutId / cutIdSuffix de
// src/lib/cutRegen.js; hay una prueba que las compara) ---
function slugCutId(name) {
  const s = String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/, '');
  return s || 'corte';
}
function cutIdSuffix(storeId) {
  const s = String(storeId || '').replace(/[^a-z0-9]/gi, '').slice(-4).toLowerCase();
  return s || 'x';
}
// Misma regla que cutIdConSufijo de src/lib/cutRegen.js: el sufijo no puede
// hacer el QR más denso que el del nombre base (la cámara del plotter no lo lee).
const QR_CAPACIDAD_M = [14, 26, 42, 62, 84, 106];
function cutIdConSufijo(base, sufijo) {
  const b = String(base || '');
  const s = String(sufijo || '');
  const tope = QR_CAPACIDAD_M.find((c) => c >= Math.max(b.length, 1)) ?? b.length;
  const lugar = tope - 1 - s.length;
  const corta = (lugar > 0 ? b.slice(0, lugar) : '').replace(/-+$/, '');
  return corta ? `${corta}-${s}` : s;
}
// Las que imprimen con QR/.plt propio: con corte, y no planchas de tags (cada
// trabajo lleva su nombre) ni de rotulos (nombre fijo de plancha).
function usaNombreDeCorte(t) {
  return !!t && Array.isArray(t.cortes) && t.cortes.length > 0
    && !(t.tags && Array.isArray(t.tags.cortesBase)) && !t.rotulos;
}
// Nombre de corte con el que sale: el guardado o, si no tiene, el del nombre.
function nombreDeCorte(t) {
  return String(t.cutId || slugCutId(t.name)).toLowerCase();
}

// Plantilla PROPIA (sin sharedAt) con el mismo nombre de corte que una
// compartida: la propia pasa a "<corte>-<4 del id>".
// → [{ id, name, from (cutId guardado o null), antes (con el que salía), to }]
function separarCortesRepetidos(store) {
  const todas = store.list();
  const compartidos = new Set(
    todas.filter((t) => t.sharedAt && usaNombreDeCorte(t)).map(nombreDeCorte),
  );
  if (!compartidos.size) return [];
  const usados = new Set(todas.filter(usaNombreDeCorte).map(nombreDeCorte));
  const out = [];
  for (const t of todas) {
    if (t.sharedAt || !usaNombreDeCorte(t)) continue;
    const actual = nombreDeCorte(t);
    if (!compartidos.has(actual)) continue;
    const base = t.cutId || slugCutId(t.name);
    let nuevo = cutIdConSufijo(base, cutIdSuffix(t.id));
    // Rarisimo: ese tambien esta tomado → un pedazo mas largo del id.
    if (usados.has(nuevo.toLowerCase())) {
      const largo = String(t.id || '').replace(/[^a-z0-9]/gi, '').slice(-8).toLowerCase() || 'x';
      nuevo = cutIdConSufijo(base, largo);
    }
    store.save({ id: t.id, cutId: nuevo });
    usados.add(nuevo.toLowerCase());
    out.push({ id: t.id, name: t.name, from: t.cutId || null, antes: actual, to: nuevo });
  }
  return out;
}

async function syncPullTemplates({ listRemote, pullTemplate, store, hashTemplateContent }) {
  const remote = await listRemote();
  const local = store.list();
  const localById = new Map(local.map((t) => [t.id, t]));

  const added = [];
  const updated = [];
  const relinked = [];
  const sameName = [];
  const keptLocal = [];
  const errors = [];

  for (const entry of remote) {
    const localTpl = localById.get(entry.id);
    // Si ya existe local con mismo hash, no hacer nada.
    if (localTpl && localTpl.sharedHash === entry.hash) continue;

    // Mismo contenido que el compartido, solo cambio la marca: no se baja.
    if (localTpl && entry.hash && hashTemplateContent(localTpl) === entry.hash) {
      try {
        // Ya es igual a la compartida: deja de tener "cambios sin compartir".
        const saved = store.save({
          id: localTpl.id, sharedAt: entry.updatedAt, sharedHash: entry.hash, localEditedAt: undefined, // (se borra del disco)
        });
        relinked.push({ id: saved.id, name: saved.name });
        // Cuenta como actualizada para que la pantalla refresque la lista.
        updated.push({ id: saved.id, name: saved.name, soloMarca: true });
      } catch (err) {
        errors.push({ id: entry.id, name: entry.name, error: err.message });
      }
      continue;
    }

    // Esta PC la cambio y no lo compartio: no se pisa (ver arriba).
    if (tieneCambiosSinCompartir(localTpl, hashTemplateContent)) {
      keptLocal.push({ id: localTpl.id, name: localTpl.name });
      continue;
    }

    try {
      const full = await pullTemplate(entry.id);
      if (!full) {
        errors.push({ id: entry.id, name: entry.name, error: 'no encontrada en repo' });
        continue;
      }
      const saved = store.replace({
        ...sinCamposDePestana(full),
        id: entry.id,
        sharedAt: entry.updatedAt,
        sharedHash: entry.hash,
      });
      if (localTpl) {
        updated.push({ id: saved.id, name: saved.name });
      } else {
        added.push({ id: saved.id, name: saved.name });
        // Ya habia una plantilla propia de esta PC con ese nombre: se conserva.
        for (const t of local) {
          if (t.id !== entry.id && t.name === saved.name) sameName.push({ id: t.id, name: t.name, sharedId: saved.id });
        }
      }
    } catch (err) {
      errors.push({ id: entry.id, name: entry.name, error: err.message });
    }
  }

  // Propagacion de borrados (ver arriba).
  const removed = [];
  if (remote.length > 0) {
    const remoteIds = new Set(remote.map((e) => e.id));
    for (const t of store.list()) {
      if (t.sharedAt && !remoteIds.has(t.id)) {
        store.remove(t.id);
        removed.push({ id: t.id, name: t.name });
      }
    }
  }

  // Nombres de corte repetidos entre una propia y una compartida (ver arriba).
  let cutIdRenamed = [];
  try {
    cutIdRenamed = separarCortesRepetidos(store);
  } catch (err) {
    errors.push({ id: null, name: 'nombres de corte', error: err.message });
  }

  // `replaced` y `cleaned` quedan vacios: eran las plantillas locales que se
  // borraban por tener el mismo nombre (ya no se borra ninguna). Se mantienen
  // en la respuesta para que la pantalla siga entendiendo el resumen.
  return { ok: true, added, updated, replaced: [], cleaned: [], removed, relinked, sameName, keptLocal, cutIdRenamed, errors };
}

module.exports = {
  syncPullTemplates, sinCamposDePestana, marcarEdicionLocal, tieneCambiosSinCompartir,
  separarCortesRepetidos, slugCutId, cutIdSuffix, cutIdConSufijo,
};
