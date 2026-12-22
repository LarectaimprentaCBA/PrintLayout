// Prepara las fotos de "Imprimir con PrintLayout" y anota las que NO se
// pudieron abrir. Antes una foto rota (o un HEIC raro) se salteaba sin avisar:
// salían menos fotos de las que se mandaron y nadie se enteraba (auditoría M8.3).
// Función sin React ni pantalla, para poder probarla sola con node.

/**
 * @param {{path?:string, name?:string}[]} files
 * @param {object} op
 * @param {(file:object) => Promise<object|null>} op.cargar  abre UNA foto (loadPhoto)
 * @param {Map<string,object>} [op.cache]  ruta → foto ya preparada (no se rehace)
 * @param {(done:number, total:number) => void} [op.alAvanzar]
 * @param {() => boolean} [op.cancelado]  true = dejar de trabajar (se cerró / cambió la lista)
 * @param {() => Promise<void>} [op.ceder]  pausa entre fotos para no congelar la ventana
 * @returns {Promise<{fotos:object[], fallidas:{name:string, motivo:string}[], cancelado:boolean}>}
 */
export async function cargarFotos(files, { cargar, cache = new Map(), alAvanzar, cancelado = () => false, ceder } = {}) {
  const fotos = [];
  const fallidas = [];
  const lista = Array.isArray(files) ? files : [];
  for (let i = 0; i < lista.length; i++) {
    const f = lista[i];
    const ruta = f?.path;
    let p = ruta ? cache.get(ruta) : null;
    if (!p) {
      let motivo = '';
      try {
        p = await cargar(f);
        if (!p) motivo = 'no se pudo leer';
        else if (ruta) cache.set(ruta, p);
      } catch (err) {
        p = null;
        motivo = (err && err.message) || 'no se pudo leer';
      }
      if (cancelado()) return { fotos, fallidas, cancelado: true };
      if (ceder) await ceder();
      if (cancelado()) return { fotos, fallidas, cancelado: true };
      if (!p) fallidas.push({ name: f?.name || ruta || `foto ${i + 1}`, motivo });
    }
    if (p) fotos.push(p);
    if (alAvanzar) alAvanzar(i + 1, lista.length);
  }
  return { fotos, fallidas, cancelado: false };
}

// El aviso para la pantalla: cuántas y cuáles (las primeras, si son muchas).
export function avisoFallidas(fallidas, maxNombres = 5) {
  const n = Array.isArray(fallidas) ? fallidas.length : 0;
  if (!n) return '';
  const nombres = fallidas.slice(0, maxNombres).map((f) => f.name).join(', ');
  const resto = n > maxNombres ? ` y ${n - maxNombres} más` : '';
  return n === 1
    ? `1 foto no se pudo abrir y NO se va a imprimir: ${nombres}.`
    : `${n} fotos no se pudieron abrir y NO se van a imprimir: ${nombres}${resto}.`;
}
