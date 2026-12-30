// Carga de lo que necesita una plancha de rótulos: modelo, arte por tamaño y
// tipografía. Separado de planchaJob.js (que arrastra el motor de PDF) para
// poder probarlo en node con la API inyectada.
//
// Los errores llevan un CÓDIGO FIJO de motivo (err.code). Los pedidos de la web
// avisan una vez por pedido y código: si el pedido falla porque el modelo no
// existe y después (ya publicado el modelo) falla por la tipografía, son dos
// avisos distintos.
//   API_NO_DISPONIBLE      la app no tiene la API de rótulos (no debería pasar)
//   MODELOS_NO_DISPONIBLES no se pudo leer la lista de modelos
//   MODELO_INEXISTENTE     el modelo del pedido no está en esta PC
//   FUENTE                 (estricto) hay nombre y la tipografía no se pudo cargar
//   ARTE                   (estricto) el modelo tiene el tamaño y su arte no se pudo leer
//   PLANCHA_INEXISTENTE    (estricto) la plancha del pedido no existe
//   TAMANO_INEXISTENTE     (estricto) la plancha usa un tamaño que el modelo no tiene
//                          (las celdas de ese tamaño saldrían en blanco)
//   CARACTER_FALTA         (estricto) la tipografía no tiene alguna letra del nombre
//                          (el navegador la dibujaba con OTRA letra, sin avisar)
//
// `estricto` lo usan los pedidos automáticos: ahí un PDF sin el nombre o sin el
// arte se entregaría mal sin que nadie lo vea, así que es un error. A mano (la
// pantalla de rótulos) sigue como siempre: lo que falta se ve en la vista.

import { planchaCeldas, existePlancha } from './planchas.js';
import { incluyeRecuadroDe, recuadroQueVa } from './marcaRecuadro.js';
import { textoDe, tienePropio } from './textoPorTamano.js';
import { leerCmap, caracteresFaltantes, describirCaracter } from '../vendor/tarjetas-motor/pdf/glifos.js';

export const fallo = (code, message) => Object.assign(new Error(message), { code });

// Cache de familias de fuente cargadas como FontFace (por fontId) para no
// re-registrarlas en cada armado/impresión.
const fontFamilyCache = new Map();

export async function ensureFamily(api, fontId) {
  if (!fontId || !api) return null;
  if (fontFamilyCache.has(fontId)) return fontFamilyCache.get(fontId);
  let r = null;
  try { r = await api.readFont(fontId); } catch { r = null; }
  if (!r?.ok) return null;
  const fam = `PLRot_${fontId}`;
  try {
    const buf = await fetch(r.dataUrl).then((x) => x.arrayBuffer());
    const face = new FontFace(fam, buf);
    await face.load();
    document.fonts.add(face);
    fontFamilyCache.set(fontId, fam);
    return fam;
  } catch {
    return null;
  }
}

// Qué letras tiene cada tipografía (tabla cmap), por fontId. null = no se pudo leer.
const fontCmapCache = new Map();

// Caracteres de `texto` que la tipografía `fontId` NO tiene (sin repetir). El
// lienzo del navegador no avisa: dibuja esas letras con otra fuente (la de
// sistema) y el rótulo sale con letras mezcladas. Devuelve null si la fuente no
// se pudo revisar (no se pudo leer su tabla de letras).
export async function caracteresSinLetra(api, fontId, texto) {
  if (!fontId || !api) return null;
  let cmap = fontCmapCache.get(fontId);
  if (cmap === undefined) {
    cmap = null;
    try {
      const r = await api.readFont(fontId);
      if (r?.ok) {
        const buf = await fetch(r.dataUrl).then((x) => x.arrayBuffer());
        cmap = leerCmap(new Uint8Array(buf));
      }
    } catch { cmap = null; }
    // Solo se recuerda si se pudo leer (si falló, el próximo intento prueba de nuevo).
    if (cmap) fontCmapCache.set(fontId, cmap);
  }
  if (!cmap) return null;
  return caracteresFaltantes(String(texto ?? ''), cmap);
}

// Saneo mínimo de una caja {x,y,w,h,rotation} con NaN (datos viejos).
export function sanitizeBox(box) {
  if (!box) return box;
  if ([box.x, box.y, box.w, box.h].every(Number.isFinite)) return box;
  const num = (v, d) => (Number.isFinite(v) ? v : d);
  return { ...box, x: num(box.x, 0), y: num(box.y, 0), w: num(box.w, 2), h: num(box.h, 1) };
}

// Tamaños que USA una plancha (en orden de aparición).
export function planchaUsedSizes(planchaId) {
  const seen = new Set(); const list = [];
  for (const c of planchaCeldas(planchaId).celdas) if (!seen.has(c.size)) { seen.add(c.size); list.push(c.size); }
  return list;
}

// Carga modelo + arte + fuente para una receta. Devuelve, por tamaño presente,
// el arte (dataUrl) + su textBox EFECTIVO (override de la plancha o el del
// modelo). Lo usan tanto los PNG de pantalla como el PDF impreso.
// `api`: la de window.printlayout.rotulos (se puede inyectar en tests).
export async function loadRotulosInputs(spec, { estricto = false, api: apiIn } = {}) {
  const api = apiIn !== undefined ? apiIn : (typeof window !== 'undefined' ? window.printlayout?.rotulos : null);
  if (!api) throw fallo('API_NO_DISPONIBLE', 'API de rótulos no disponible.');
  let models;
  try {
    models = await api.modelsList();
  } catch (err) {
    throw fallo('MODELOS_NO_DISPONIBLES', `No se pudo leer la lista de modelos de rótulos (${err?.message || err}).`);
  }
  const model = (Array.isArray(models) ? models : []).find((m) => m.id === spec.modeloId);
  if (!model) throw fallo('MODELO_INEXISTENTE', 'El modelo de rótulos ya no existe.');

  if (estricto && !existePlancha(spec.planchaId)) {
    throw fallo('PLANCHA_INEXISTENTE', `La plancha "${spec.planchaId}" del pedido no existe en esta versión de la app.`);
  }
  const usedSizes = planchaUsedSizes(spec.planchaId);
  const family = await ensureFamily(api, spec.fontId);
  // Los textos distintos que lleva la plancha: el general (si algún tamaño lo usa) y los
  // propios de un tamaño (§16.7).
  const textos = [];
  for (const size of usedSizes) {
    const t = String(textoDe(spec.text, spec.nombrePorTamano, size) ?? '');
    if (t.trim() && !textos.some((x) => x.t === t)) textos.push({ t, size: tienePropio(spec.nombrePorTamano, size) ? size : null });
  }
  if (estricto && !family && textos.length) {
    throw fallo('FUENTE', `No se pudo cargar la tipografía del pedido (${spec.fontId || 'sin tipografía'}) en esta PC: el nombre saldría sin letra.`);
  }
  if (estricto && family) {
    for (const { t, size } of textos) {
      const faltan = await caracteresSinLetra(api, spec.fontId, t);
      if (faltan && faltan.length) {
        throw fallo('CARACTER_FALTA', `La tipografía del pedido (${spec.fontId}) no tiene ${faltan.map(describirCaracter).join(', ')}: el nombre «${t}»${size ? ` (el texto propio del tamaño ${size === 'intermedio' ? 'mediano' : size})` : ''} saldría con otra letra. Corregí el nombre o la tipografía en la web.`);
      }
    }
  }

  const sizesInput = {};
  for (const size of usedSizes) {
    const s = model.sizes?.[size];
    if (!s?.artePath || !s?.textBox) {
      // Tamaño que el modelo no tiene: a mano la celda queda vacía (se ve en la
      // vista); en un pedido automático saldría en blanco sin que nadie lo vea.
      if (estricto) {
        throw fallo('TAMANO_INEXISTENTE', `El modelo "${model.nombre || model.id}" no tiene el tamaño "${size}" que usa la plancha: esas etiquetas saldrían en blanco.`);
      }
      continue;
    }
    let arteDataUrl = null;
    try { const r = await api.readImage({ modelId: model.id, arteFile: s.arteFile }); if (r?.ok) arteDataUrl = r.dataUrl; } catch { /* noop */ }
    if (estricto && !arteDataUrl) {
      throw fallo('ARTE', `No se pudo leer el arte del tamaño "${size}" del modelo "${model.nombre || model.id}" en esta PC.`);
    }
    const textBox = sanitizeBox(spec.boxOverrides?.[size] || s.textBox);
    // La marca "el arte ya trae el recuadro" va POR TAMAÑO (marcaRecuadro.js):
    // hay modelos donde un tamaño trae la placa y otro no. El programa dibuja
    // el recuadro solo donde el arte no lo trae.
    const incluye = incluyeRecuadroDe(model, size);
    sizesInput[size] = { arteDataUrl, wPx: s.wPx, hPx: s.hPx, cutMm: s.cutMm, textBox, arteIncluyeRecuadro: incluye, ...recuadroQueVa(model, size, { noBox: spec.noBox, boxColor: spec.boxColor, obligatorios: spec.recuadroObligatorio, cubres: spec.recuadroCubre }) };
  }
  return { model, family, usedSizes, sizesInput, arteIncluyeRecuadro: !!model.arteIncluyeRecuadro };
}
