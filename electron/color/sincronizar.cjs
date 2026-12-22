// Los dos caminos que mueven calibraciones entre las PC del taller:
//  - cambiarActiva: activar/desactivar una en esta PC (y subir el cambio si está compartida).
//  - pullCalibraciones: bajar las compartidas y mezclarlas con las de esta PC.
// Reciben el almacén y el sync como parámetros para poder probarlos sin red (ver
// __tests__/unaActiva.test.cjs, que simula dos PC contra un "GitHub" de mentira).
'use strict';

// Devuelve { r, subida }: `r` es la respuesta para la pantalla (al toque) y `subida`
// la promesa de lo que se sube en segundo plano (el handler no la espera).
async function cambiarActiva({ store, sync, id, active }) {
  const r = store.setActive(id, active);
  // Si la calibración está compartida y hay token, propagar el estado activo/inactivo.
  // También el de las que se apagaron al activar esta (misma impresora): antes ese
  // apagado quedaba solo en esta PC, y las demás terminaban con DOS activas.
  // De a una, para no pisarse el manifest entre sí.
  const ids = r.ok ? [id, ...(r.desactivadas || [])] : [];
  const subida = (async () => {
    if (!sync.hasToken()) return;
    for (const cid of ids) {
      const cal = store.get(cid);
      if (!cal || !cal.sharedAt) continue;
      try {
        // eslint-disable-next-line no-await-in-loop
        const pr = await sync.push(cal);
        if (pr.ok) store.markShared(cid, pr.updatedAt, pr.hash);
      } catch (_) { /* sin red: queda para la próxima vez que se active/comparta */ }
    }
  })();
  return { r, subida };
}

// La impresora de una calibración que baja: la IP es la que viene; la cola y el
// puerto (datos de esta PC, que no se suben) quedan los que ya había.
function conColaLocal(local, ipRemota) {
  const out = { ip: ipRemota || '' };
  if (local && local.queue) out.queue = local.queue;
  if (local && local.port) out.port = local.port;
  return out;
}

// Baja las calibraciones compartidas. Gana la más nueva (updatedAt) por impresora; la
// anterior local se guarda como backup. Propaga borrados (si el manifest tiene ≥1 entrada).
async function pullCalibraciones({ store, sync, borrarPerfil }) {
  const rm = await sync.getRemote();
  const remote = rm.calibraciones;
  const local = store.list();
  const localById = new Map(local.map((c) => [c.id, c]));
  let added = 0, updated = 0, removed = 0;
  // ids que entraron o cambiaron: el renderer les regenera el .icc.
  const idsTocados = [];
  for (const entry of remote) {
    const loc = localById.get(entry.id);
    if (loc && loc.sharedHash === entry.hash) continue; // sin cambios
    if (loc && loc.updatedAt && entry.updatedAt && new Date(loc.updatedAt) > new Date(entry.updatedAt)) continue; // local más nuevo gana
    const full = await sync.pull(entry.id);
    if (!full) continue;
    if (loc) store.addBackup(loc);
    store.save({
      id: full.id,
      engineVersion: full.engineVersion || 1,
      // La cola y el puerto son de ESTA PC (no viajan): si ya la teníamos, se
      // conservan. Antes se perdían al bajar un cambio hecho en otra PC, y con
      // ellos la forma de reconocer la impresora cuando le cambia la IP.
      correctPrinter: conColaLocal(loc && loc.correctPrinter, full.correctIp),
      referencePrinter: conColaLocal(loc && loc.referencePrinter, full.referenceIp),
      paperName: full.paperName || '',
      lutSize: full.lutSize || 17,
      lut: full.lut || [],
      results: full.results || null,
      active: !!full.active,
      origen: full.origen || null,
      archivoOrigen: full.archivoOrigen || null,
      createdAt: full.createdAt,
      updatedAt: full.updatedAt || entry.updatedAt,
      sharedAt: entry.updatedAt,
      sharedHash: entry.hash,
    });
    if (loc) updated++; else added++;
    idsTocados.push(full.id);
  }
  // Propagar borrados: local compartida cuyo id ya no está en el manifest. SOLO si el
  // manifest EXISTE (aunque esté vacío). Si no existe (404) o hubo error de red (que
  // lanza y cae al catch), NO se borra nada.
  if (rm.exists) {
    const remoteIds = new Set(remote.map((e) => e.id));
    for (const c of store.list()) {
      if (c.sharedAt && !remoteIds.has(c.id)) {
        store.addBackup(c); store.remove(c.id); if (borrarPerfil) borrarPerfil(c.id); removed++;
      }
    }
  }
  // Lo que bajó entra con su "activa" tal cual vino, y puede chocar con otra activa
  // de la misma impresora (la de esta PC, o una vieja que en el manifest quedó activa
  // porque la apagó una versión anterior sin subirlo). Queda UNA por impresora: la
  // más nueva. Como todas las PC aplican la misma regla a los mismos datos, todas
  // terminan usando la misma.
  const desactivadas = store.dejarUnaActivaPorImpresora();
  return { added, updated, removed, idsTocados, desactivadas };
}

module.exports = { cambiarActiva, pullCalibraciones };
