// Corte por CONTORNO de una hoja: piezas puras (sin pantalla) que usa App.jsx
// para decidir cuándo y cómo se rehace el corte. Se prueban en node
// (src/lib/__tests__/contornoArmado.test.mjs).

/**
 * Firma del borde blanco de una hoja por contorno (auditoría M2.6): con borde,
 * la foto se imprime achicada dentro de la celda y el contorno la sigue, así
 * que cambiar el borde tiene que re-mapear el corte. Devuelve undefined si no
 * hay ningún borde: así la firma de la hoja queda IGUAL que antes y los
 * trabajos sin borde no se recalculan solos al abrir esta versión.
 */
export function contourBorderSignature(tpl, assignments, imageMap) {
  if (!tpl || tpl.cutShape !== 'contour') return undefined;
  const hoja = Math.max(0, Number(tpl.cellWhiteBorderMm) || 0);
  const porImagen = {};
  const vistos = new Set();
  for (const id of assignments || []) {
    if (!id || vistos.has(id)) continue;
    vistos.add(id);
    const v = imageMap?.get?.(id)?.frame?.whiteBorderMm;
    if (v == null) continue;
    const n = Math.max(0, Number(v) || 0);
    if (n !== hoja) porImagen[id] = n;
  }
  const alguno = hoja > 0 || Object.values(porImagen).some((n) => n > 0);
  if (!alguno) return undefined;
  return Object.keys(porImagen).length ? { h: hoja, im: porImagen } : { h: hoja };
}

/**
 * "Gana el último pedido" para los cálculos de contorno (auditoría M2.8).
 * Cada cálculo pide un turno al arrancar; al terminar solo escribe si ningún
 * cálculo pedido DESPUÉS ya escribió. Así un trazado viejo y lento que termina
 * último no pisa el corte nuevo. Un cálculo nuevo que no llega a escribir
 * (ej. un re-mapeo sin trazado a mano) no anula al anterior.
 * `clave` separa los turnos por pestaña: lo que escribe una pestaña no anula
 * los cálculos de otra.
 */
export function createLatestWins() {
  let pedidos = 0;
  const escrito = new Map();
  return {
    start(clave = '') {
      pedidos += 1;
      const turno = pedidos;
      return {
        turno,
        /** true = puede escribir (y queda anotado como el último que escribió). */
        commit() {
          if ((escrito.get(clave) ?? 0) > turno) return false;
          escrito.set(clave, turno);
          return true;
        },
      };
    },
  };
}

// Ajustes de contorno de una hoja que tienen que viajar a una hoja armada a
// partir de ella ("Cantidad por foto"). Sin el corte: ese se calcula de nuevo
// con las fotos en sus casilleros nuevos.
const CONTOUR_KEYS = [
  'contourEngine', 'contourTolerance', 'contourThreshold', 'contourTurdsize',
  'contourAlphamax', 'contourOpttolerance', 'contourBleedMm', 'contourIncludeHoles',
  'contourOuterBorder', 'contourSmoothMm', 'contourClipShape', 'contourByImage',
  'contourColorBleedMm', 'contourEraseBorderMm', 'cornerRadiusMm', 'cellWhiteBorderMm',
  'fitMode',
];

/**
 * Corte de una hoja NUEVA armada desde `src` (auditoría M2.7). Si `src` corta
 * por contorno, la nueva también: sin corte todavía (se traza solo apenas
 * caen las fotos) y con los mismos ajustes. Antes decía "Contorno" pero llevaba
 * rectángulos de los casilleros y nunca se recalculaba.
 * Devuelve null si `src` no es por contorno (el que llama arma su corte).
 */
export function contourCarryFor(src) {
  if (!src || src.cutShape !== 'contour') return null;
  const out = { cutShape: 'contour', cortes: [], cortesPorPagina: undefined };
  for (const k of CONTOUR_KEYS) if (src[k] !== undefined) out[k] = src[k];
  return out;
}

/**
 * "Vaciar" una hoja por contorno (auditoría m2.9): el corte salía de las fotos
 * que había, así que se va con ellas. Devuelve el cambio a aplicar en la
 * plantilla de la pestaña, o null si no hay nada que limpiar (las grillas
 * conservan su corte: es de los casilleros, no de las fotos).
 */
export function contourClearPatch(tpl) {
  if (!tpl || tpl.cutShape !== 'contour') return null;
  const hay = (Array.isArray(tpl.cortes) && tpl.cortes.length > 0)
    || (Array.isArray(tpl.cortesPorPagina) && tpl.cortesPorPagina.length > 0);
  if (!hay) return null;
  return {
    cortes: [],
    cortesPorPagina: undefined,
    contourAppliedAssignSig: undefined,
    contourAppliedContentSig: undefined,
  };
}
