// "Llenar la franja" (orden del 30/12/2026, contrato web §16.6): una pasada por los
// modelos ya cargados cuyo dibujo trae pintado el recuadro del nombre. De cada tamaño
// calcula, SIN guardar nada:
//   - el lugar del nombre nuevo: la franja entera (antes quedaba muy adentro y la
//     letra salía chica);
//   - el fondo que la tapa, para que en otro color no asome el blanco del dibujo.
// La pantalla muestra el antes y el después, y recién con el sí del operador se anota
// (con copia de la lista antes).
//
// El lugar del nombre que el operador acomodó a mano NO se toca. Se sabe así: es del
// programa sólo si está anotado como encontrado por el buscador Y sigue siendo el que
// ponía el buscador de antes en ese mismo dibujo. Ante la duda, es suyo.
//
// La parte de lienzo (prepararArte) llega por parámetro: se prueba con node.

import { CLAVES_MARCA, cubreDe, esObligatorioSuelto, incluyeRecuadroDe } from './marcaRecuadro.js';
import { NOMBRE_TAMANO, TOLERANCIA_BUSCADOR, mismaCaja } from './paraRevisar.js';
import { verticalDe } from './medirCatalogo.js';
import { aRecto, cubreSugerido } from './placa.js';

// ¿El lugar del nombre se sale del fondo que lo va a tapar? (0,3 mm de tolerancia)
function seSale(caja, cubre) {
  const a = aRecto(caja); const c = aRecto(cubre); const t = 0.3;
  return a.x < c.x - t || a.y < c.y - t || a.x + a.w > c.x + c.w + t || a.y + a.h > c.y + c.h + t;
}

// Los tamaños que puede tocar: los que dicen "el arte ya trae el recuadro", y los de
// "fondo obligatorio" (una franja blanca que el operador destildó a mano, como el 2),
// que todavía no tienen su fondo puesto.
export function candidatos(models) {
  const out = [];
  for (const m of models || []) {
    for (const key of CLAVES_MARCA) {
      const s = m?.sizes?.[key];
      if (!s?.arteFile || !s.textBox || cubreDe(m, key)) continue;
      if (incluyeRecuadroDe(m, key) || esObligatorioSuelto(m, key)) out.push({ m, key, s });
    }
  }
  return out;
}

// Decide un tamaño con lo que midió prepararArte (`p`: placaEn, cajaBuscador, tipo).
// → { estado: 'cambia' | 'queda', porque?, aMano, antes, despues, motivos, dudoso?, sinTildar? }
//   dudoso    al guardarlo queda en "Para revisar" (tapa dibujo, deja blanco a la vista...)
//   sinTildar viene destildado: el fondo tapa dibujo, o sus puntas no se pudieron medir
export function decidirTamano(m, key, p) {
  const s = m.sizes[key];
  const incluye = incluyeRecuadroDe(m, key);
  const placa = p?.placaEn || null;
  const aMano = s.deteccion?.tipo !== 'recuadro' || !mismaCaja(s.textBox, p?.cajaBuscador, TOLERANCIA_BUSCADOR);
  const antes = { textBox: s.textBox, incluye, obligatorio: esObligatorioSuelto(m, key), cubre: null };
  const queda = (porque) => ({ estado: 'queda', porque, aMano, antes, despues: antes, motivos: [] });
  if (!placa) return queda('No hay una franja lisa debajo del nombre.');
  if (placa.clase === 'fondo') return queda('El color que hay debajo del nombre es el fondo de todo el rótulo, no una franja.');
  const cubre = cubreSugerido(placa);
  if (!cubre && !incluye) return queda('La franja no es blanca.');
  const yaLlena = mismaCaja(s.textBox, placa.textBox, 0.1);
  const textBox = aMano || yaLlena ? s.textBox : placa.textBox;
  if (!cubre && textBox === s.textBox) return queda(aMano ? 'La franja es de color (no se tapa) y el lugar del nombre lo acomodaste vos.' : 'La franja es de color (no se tapa) y el nombre ya la llena.');
  const motivos = cubre ? [...placa.motivos] : [];
  const afuera = !!cubre && seSale(textBox, cubre);
  if (afuera) motivos.push('El lugar del nombre, que acomodaste a mano, se sale del fondo.');
  const dudas = cubre ? placa.dudas || [] : [];
  if (cubre && !incluye) motivos.push('En este tamaño habías destildado «el arte ya trae el recuadro»: el fondo pasa a ser fijo.');
  return { estado: 'cambia', aMano, antes, despues: { textBox, incluye, cubre }, motivos, dudoso: afuera || dudas.length > 0, sinTildar: dudas.includes('tapa') || dudas.includes('puntas'), ...(cubre ? {} : { deColor: true }) };
}

// Calcula todo. sigue(): false = cortar.
// → { filas: [{ id, nombre, key, tamano, arteFile, ext, wPx, hPx, cutMm, updatedAt, ...decidirTamano }], sinLeer } | null
export async function calcularLlenado({ api, models, preparar, onProgreso, sigue = () => true }) {
  const lista = candidatos(models);
  const filas = []; const sinLeer = [];
  for (let i = 0; i < lista.length; i++) {
    if (!sigue()) return null;
    const { m, key, s } = lista[i];
    onProgreso?.(i, lista.length, `Midiendo el modelo ${m.nombre}…`);
    try {
      const r = await api.readImage({ modelId: m.id, arteFile: s.arteFile });
      if (!r?.ok) throw new Error(r?.error || 'no se pudo leer');
      const p = await preparar(r.dataUrl, key, { giro: 0, ext: s.ext || 'png', sangrado: false, vertical: verticalDe(s.textBox), medirEn: s.textBox });
      filas.push({
        id: m.id, nombre: m.nombre, key, tamano: NOMBRE_TAMANO[key], arteFile: s.arteFile, ext: s.ext || 'png',
        wPx: s.wPx, hPx: s.hPx, cutMm: s.cutMm, updatedAt: m.updatedAt || null, ...decidirTamano(m, key, p),
      });
    } catch (_) { sinLeer.push({ id: m.id, nombre: m.nombre, key, tamano: NOMBRE_TAMANO[key] }); }
  }
  onProgreso?.(lista.length, lista.length, '');
  const orden = (a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es', { numeric: true }) || CLAVES_MARCA.indexOf(a.key) - CLAVES_MARCA.indexOf(b.key);
  return { filas: filas.sort(orden), sinLeer };
}

// Lo que se anota de un tamaño que se guarda con dudas: queda en "Para revisar" por el
// fondo, sin que vuelva lo que el operador ya había dado por bueno.
function conDuda(d) {
  const yaVisto = !d || d.visto;
  return { tipo: yaVisto && d?.tipo !== 'recuadro' ? 'mano' : d.tipo, confianza: yaVisto ? 'alta' : d.confianza, ...(!yaVisto && d.marcaCambiada ? { marcaCambiada: true } : {}), visto: false, fondoDudoso: true };
}

// Las que vienen tildadas al abrir.
export const vieneTildada = (f) => f.estado === 'cambia' && !f.sinTildar;

// Lo que se manda a anotar de las filas aceptadas, contra el catálogo como está AHORA:
// un modelo que cambió desde que se calculó (otra PC) no se toca.
// → { cambios, vencidos: [nombre, ...] }
export function cambiosDeLlenado(filas, modelosDeAhora) {
  const hoy = new Map((modelosDeAhora || []).map((m) => [m.id, m]));
  const porId = new Map(); const vencidos = new Set();
  for (const f of filas || []) {
    if (f.estado !== 'cambia') continue;
    const m = hoy.get(f.id); const s = m?.sizes?.[f.key];
    if (!s || (m.updatedAt || null) !== f.updatedAt || s.arteFile !== f.arteFile) { vencidos.add(String(f.nombre)); continue; }
    if (!porId.has(f.id)) porId.set(f.id, { id: f.id, sizes: {} });
    const { textBox, cubre } = f.despues;
    porId.get(f.id).sizes[f.key] = {
      ...(textBox === f.antes.textBox ? {} : { textBox }),
      ...(cubre ? { recuadroCubre: cubre, recuadroObligatorio: true } : {}),
      ...(cubre && f.dudoso ? { deteccion: conDuda(s.deteccion) } : {}),
    };
  }
  return { cambios: [...porId.values()], vencidos: [...vencidos] };
}
