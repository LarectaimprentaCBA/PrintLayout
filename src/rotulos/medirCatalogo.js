// La primera vez que se abre con un catálogo cargado antes de que existiera la
// vista "Para revisar": vuelve a pasar el buscador por los artes guardados para
// saber qué confianza tiene cada recuadro. NO mueve ningún recuadro: solo anota
// (paraRevisar.js → anotarMedida).
//
// La parte de lienzo (prepararArte) llega por parámetro: se prueba con node.

import { CLAVES_MARCA } from './marcaRecuadro.js';
import { anotarMedida, sinMedir } from './paraRevisar.js';

// Cómo se lee un arte ya guardado: si su recuadro está girado un cuarto de
// vuelta, es un arte vertical (el nombre va parado).
export function verticalDe(textBox) {
  const rot = Math.round(textBox?.rotation || 0);
  return rot === -90 ? 'izq' : (rot === 90 ? 'der' : null);
}

// Mide los modelos que tienen algún tamaño sin anotar.
//   saltear: Set de "id/tamaño" que ya se intentaron y no se pudieron leer
//   sigue(): false = cortar (no se anota nada)
// → { cambios, medidos, sinLeer:[ "id/tamaño" ], marcasCambiadas:[{ nombre, key, incluye }] } o null si se cortó
export async function medirCatalogo({ api, models, preparar, onProgreso, sigue = () => true, saltear = new Set() }) {
  const faltan = sinMedir(models).filter((x) => !saltear.has(`${x.id}/${x.key}`));
  const ids = new Set(faltan.map((x) => x.id));
  const aMedir = (models || []).filter((m) => ids.has(m.id));
  // Para repartir la marca por tamaño hace falta mirar TODOS los tamaños del modelo.
  const total = aMedir.reduce((n, m) => n + CLAVES_MARCA.filter((k) => m.sizes?.[k]?.arteFile && m.sizes[k].textBox).length, 0);
  const out = { cambios: [], medidos: 0, sinLeer: [], marcasCambiadas: [] };
  let hecho = 0;
  for (const m of aMedir) {
    const medidas = {};
    for (const key of CLAVES_MARCA) {
      const s = m.sizes?.[key];
      if (!s?.arteFile || !s.textBox) continue;
      if (!sigue()) return null;
      onProgreso?.(hecho, total, `Mirando el modelo ${m.nombre}…`);
      try {
        const r = await api.readImage({ modelId: m.id, arteFile: s.arteFile });
        if (!r?.ok) throw new Error(r?.error || 'no se pudo leer');
        const p = await preparar(r.dataUrl, key, { giro: 0, ext: s.ext || 'png', sangrado: false, vertical: verticalDe(s.textBox) });
        medidas[key] = { textBox: p.textBox, cajaBuscador: p.cajaBuscador, tipo: p.tipo, confianza: p.confianza };
      } catch (_) {
        out.sinLeer.push(`${m.id}/${key}`);
      }
      hecho += 1;
    }
    const cambio = anotarMedida(m, medidas);
    if (!cambio) continue;
    out.cambios.push({ ...cambio, updatedAt: m.updatedAt || null });
    out.medidos += Object.keys(cambio.sizes).length;
    for (const [key, datos] of Object.entries(cambio.sizes)) {
      if (typeof datos.arteIncluyeRecuadro === 'boolean') out.marcasCambiadas.push({ nombre: m.nombre, key, incluye: datos.arteIncluyeRecuadro });
    }
  }
  onProgreso?.(total, total, '');
  return out;
}

// Antes de anotar: de lo medido queda solo lo que sigue valiendo en el catálogo
// como está AHORA (otra PC, o una carga de carpeta, pudo cambiarlo mientras se
// medía): el modelo no cambió y el tamaño sigue sin anotar.
export function cambiosVigentes(cambios, modelosDeAhora) {
  const hoy = new Map((modelosDeAhora || []).map((m) => [m.id, m]));
  const out = [];
  for (const c of cambios || []) {
    const m = hoy.get(c.id);
    if (!m || (m.updatedAt || null) !== (c.updatedAt || null)) continue;
    const sizes = {};
    for (const [key, datos] of Object.entries(c.sizes || {})) {
      if (m.sizes?.[key] && !m.sizes[key].deteccion) sizes[key] = datos;
    }
    if (Object.keys(sizes).length > 0) out.push({ id: c.id, sizes });
  }
  return out;
}
