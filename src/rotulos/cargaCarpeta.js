// "Cargar carpeta" de Rótulos escolares: de la lista de archivos de una carpeta
// a los modelos guardados en el catálogo, pasando por la revisión del operador.
//
//   analizarCarpeta → un "item" por modelo, con el recuadro del nombre ya puesto
//                     en cada tamaño y la marca de si hay que mirarlo.
//   guardarLote     → guarda los modelos (copia de resguardo antes), y deja el
//                     catálogo ordenado por número.
//
// El modelo que ya estaba cargado y es el mismo dibujo conserva su identidad
// (su id): la web y los pedidos lo nombran por ese id.
//
// La parte de lienzo (prepararArte) llega por parámetro para poder probar esto
// con node.

import {
  CLAVES_TAMANO, TAMANOS, arteIncluyeRecuadroDe, motivosParaRevisar, emparejarModelos,
} from './detectarRecuadro.js';

const NOMBRE_TAMANO = { grande: 'grande', intermedio: 'mediano', chico: 'chico' };

// El "slot" de un tamaño dentro de un item: de dónde sale la imagen, cómo quedó
// y dónde va el nombre. `dataUrl` queda vacío hasta que haga falta (se vuelve a
// armar desde el archivo): 273 imágenes en memoria no hacen falta para revisar.
function slotDe(p, archivo) {
  return {
    rel: archivo.rel,
    archivo: archivo.nombre,
    giro: p.giro,
    vertical: p.vertical || null,
    ext: p.ext,
    wPx: p.wPx,
    hPx: p.hPx,
    textBox: p.textBox,
    tipo: p.tipo,
    confianza: p.confianza,
    notas: p.notas || {},
    thumb: p.thumb || null,
    dataUrl: null,
  };
}

// Por qué hay que mirar este modelo (lista vacía = quedó listo).
export function motivosDe(item) {
  return [...motivosParaRevisar(item.slots), ...(item.fallas || [])];
}

// 'listo' | 'revisar' | 'fuera' (el operador eligió no cargarlo)
export function estadoDe(item) {
  if (!item.incluir) return 'fuera';
  if (item.revisado) return 'listo';
  return motivosDe(item).length === 0 ? 'listo' : 'revisar';
}

// Primero los que hay que mirar; dentro de cada grupo, por número.
export function ordenParaRevisar(items) {
  const peso = { revisar: 0, listo: 1, fuera: 2 };
  return [...items].sort((a, b) => (peso[estadoDe(a)] - peso[estadoDe(b)]) || (Number(a.numero) - Number(b.numero)));
}

export function resumenLote(items) {
  const r = { total: items.length, listos: 0, revisar: 0, fuera: 0, yaCargados: 0, girados: [], conSangrado: 0 };
  for (const it of items) {
    r[{ listo: 'listos', revisar: 'revisar', fuera: 'fuera' }[estadoDe(it)]] += 1;
    if (it.idExistente) r.yaCargados += 1;
    const slots = CLAVES_TAMANO.map((k) => it.slots[k]).filter(Boolean);
    if (slots.some((s) => s.notas?.girada)) r.girados.push(it.numero);
    if (slots.some((s) => s.notas?.sangrado)) r.conSangrado += 1;
  }
  return r;
}

// Lee y prepara cada imagen de la carpeta. `listado` = lo que devolvió
// rotulos:carpeta-elegir. `modelosCargados` = el catálogo de hoy.
//   sigue(): false = el operador canceló → devuelve null.
// → { items, sinPar: [{ id, nombre }] }  (sinPar = cargados que no vienen en la carpeta)
export async function analizarCarpeta({ api, listado, modelosCargados = [], preparar, onProgreso, sigue = () => true }) {
  const total = listado.modelos.length + modelosCargados.length;
  let hecho = 0;
  const items = [];
  for (const m of listado.modelos) {
    if (!sigue()) return null;
    onProgreso?.(hecho, total, `Leyendo el modelo ${m.numero}…`);
    const slots = {};
    const fallas = [];
    let firma = null;
    for (const key of CLAVES_TAMANO) {
      const archivo = m.archivos?.[key];
      slots[key] = null;
      if (!archivo) continue;
      try {
        const r = await api.carpetaLeer(archivo.rel);
        if (!r?.ok) throw new Error(r?.error || 'no se pudo leer');
        const p = await preparar(r.dataUrl, key, { giro: 'auto', ext: r.ext });
        slots[key] = slotDe(p, archivo);
        if (key === 'grande') firma = p.firma || null;
      } catch (e) {
        fallas.push(`${archivo.nombre}: ${e.message || 'no se pudo leer'}`);
      }
    }
    items.push({
      numero: String(m.numero),
      slots,
      firma,
      fallas,
      arteIncluyeRecuadro: arteIncluyeRecuadroDe(slots),
      incluir: CLAVES_TAMANO.some((k) => slots[k]),
      revisado: false,
      idExistente: null,
    });
    hecho += 1;
  }

  // ¿Cuáles de los ya cargados son el mismo dibujo? (se compara el grande)
  const viejos = [];
  for (const m of modelosCargados) {
    if (!sigue()) return null;
    onProgreso?.(hecho, total, `Comparando con el modelo ${m.nombre} ya cargado…`);
    try {
      const s = m.sizes?.grande;
      if (s?.arteFile) {
        const r = await api.readImage({ modelId: m.id, arteFile: s.arteFile });
        if (r?.ok) {
          const p = await preparar(r.dataUrl, 'grande', { giro: 'auto', ext: s.ext || 'png' });
          viejos.push({ id: m.id, nombre: m.nombre, firma: p.firma });
        }
      }
    } catch (_) { /* si no se puede comparar, se trata como modelo distinto */ }
    hecho += 1;
  }
  const pares = emparejarModelos(viejos, items.filter((i) => i.firma).map((i) => ({ numero: i.numero, firma: i.firma })));
  for (const it of items) it.idExistente = pares.get(it.numero) || null;
  const usados = new Set(pares.values());
  onProgreso?.(total, total, '');
  return { items, sinPar: modelosCargados.filter((m) => !usados.has(m.id)).map((m) => ({ id: m.id, nombre: m.nombre })) };
}

// Vuelve a armar el arte de un slot desde su archivo (mismo giro, mismo
// sangrado). → { dataUrl, ext, wPx, hPx, original: { dataUrl, ext } }
export async function materializarSlot({ api, slot, key, preparar }) {
  const r = await api.carpetaLeer(slot.rel);
  if (!r?.ok) throw new Error(r?.error || `no se pudo leer ${slot.archivo}`);
  const p = await preparar(r.dataUrl, key, { giro: slot.giro, ext: r.ext });
  return { dataUrl: p.dataUrl, ext: p.ext, wPx: p.wPx, hPx: p.hPx, original: { dataUrl: r.dataUrl, ext: r.ext } };
}

// Guarda en el catálogo los modelos marcados para cargar.
//   borrarLosDemas: borrar los modelos de antes que NO vienen en la carpeta
//   (solo si todo lo demás se guardó bien).
// → { guardados, errores:[{numero,error}], borrados, respaldo, error? }
export async function guardarLote({ api, items, modelosCargados = [], borrarLosDemas = false, preparar, onProgreso }) {
  const res = { guardados: 0, errores: [], borrados: 0, respaldo: null, ids: [] };
  const aGuardar = items.filter((i) => i.incluir && CLAVES_TAMANO.some((k) => i.slots[k]))
    .sort((a, b) => Number(a.numero) - Number(b.numero));
  if (aGuardar.length === 0) return { ...res, error: 'No hay modelos para guardar.' };

  // Antes de pisar o borrar nada de lo que ya estaba: una copia.
  if (modelosCargados.length > 0) {
    const r = await api.modelsRespaldar();
    if (!r?.ok) return { ...res, error: `No se pudo hacer la copia de resguardo (${r?.error || 'sin detalle'}). No se guardó nada.` };
    res.respaldo = r.carpeta || null;
  }

  for (let n = 0; n < aGuardar.length; n++) {
    const it = aGuardar[n];
    onProgreso?.(n, aGuardar.length, `Guardando el modelo ${it.numero}…`);
    try {
      const sizes = {};
      let thumb = null;
      for (const key of CLAVES_TAMANO) {
        const s = it.slots[key];
        if (!s) continue;
        const arte = s.dataUrl ? s : await materializarSlot({ api, slot: s, key, preparar });
        const t = TAMANOS[key];
        sizes[key] = {
          dataUrl: arte.dataUrl,
          ext: arte.ext,
          wPx: arte.wPx,
          hPx: arte.hPx,
          cutMm: { w: t.cutW, h: t.cutH, radius: t.radius },
          textBox: s.textBox,
        };
        if (!thumb) thumb = s.thumb || null;
      }
      const r = await api.modelSave({
        id: it.idExistente || undefined,
        nombre: it.numero,
        arteIncluyeRecuadro: !!it.arteIncluyeRecuadro,
        thumb,
        sizes,
      });
      if (!r?.ok) throw new Error(r?.error || 'no se pudo guardar');
      res.guardados += 1;
      res.ids.push({ numero: it.numero, id: r.model.id });
    } catch (e) {
      res.errores.push({ numero: it.numero, error: e.message || 'no se pudo guardar' });
    }
  }
  onProgreso?.(aGuardar.length, aGuardar.length, '');

  // Los de antes que no vienen en la carpeta. Los que son el mismo dibujo de un
  // modelo de la carpeta (aunque ese no se haya cargado) NO se borran.
  if (borrarLosDemas && res.errores.length === 0) {
    const quedan = new Set([...res.ids.map((x) => x.id), ...items.map((i) => i.idExistente).filter(Boolean)]);
    for (const m of modelosCargados) {
      if (quedan.has(m.id)) continue;
      try {
        const r = await api.modelRemove(m.id);
        if (r?.ok !== false) res.borrados += 1;
      } catch (_) { /* queda cargado: no es grave */ }
    }
  }

  // El catálogo (y la web) por número.
  try { await api.modelsOrdenar(res.ids.map((x) => x.id)); } catch (_) { /* el orden no es grave */ }
  return res;
}

export { NOMBRE_TAMANO };
