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

// Datos de la pestaña de la PC que compartio: no son de la plantilla.
const CAMPOS_DE_PESTANA = ['temporal', 'tabBacked', 'sourceTemplateId'];

function sinCamposDePestana(tpl) {
  const out = { ...tpl };
  for (const k of CAMPOS_DE_PESTANA) delete out[k];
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
  const errors = [];

  for (const entry of remote) {
    const localTpl = localById.get(entry.id);
    // Si ya existe local con mismo hash, no hacer nada.
    if (localTpl && localTpl.sharedHash === entry.hash) continue;

    // Mismo contenido que el compartido, solo cambio la marca: no se baja.
    if (localTpl && entry.hash && hashTemplateContent(localTpl) === entry.hash) {
      try {
        const saved = store.save({ id: localTpl.id, sharedAt: entry.updatedAt, sharedHash: entry.hash });
        relinked.push({ id: saved.id, name: saved.name });
        // Cuenta como actualizada para que la pantalla refresque la lista.
        updated.push({ id: saved.id, name: saved.name, soloMarca: true });
      } catch (err) {
        errors.push({ id: entry.id, name: entry.name, error: err.message });
      }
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

  // `replaced` y `cleaned` quedan vacios: eran las plantillas locales que se
  // borraban por tener el mismo nombre (ya no se borra ninguna). Se mantienen
  // en la respuesta para que la pantalla siga entendiendo el resumen.
  return { ok: true, added, updated, replaced: [], cleaned: [], removed, relinked, sameName, errors };
}

module.exports = { syncPullTemplates, sinCamposDePestana };
