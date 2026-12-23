// CORTE DE UNA HOJA: volver a armarlo cuando se toca Forma / Margen corte /
// Margen marcas / Agujero / Corte lineal, y saber cuándo el corte de una pestaña
// ya no es el de su plantilla (para que no comparta el .plt con otros trabajos).
//
// Puro (sin pantalla) → se prueba en node (src/lib/__tests__/cutRegen.test.mjs).

import {
  generateCuts, generateCutsPerCell, generateCutsWithTroquel, cellsToLinearCuts,
  cellsToSerpentineCircleCuts, troquelCutForCell,
} from './grid.js';

function cortesDeCeldas(celdas, next) {
  const cutM = next.cutMarginMm ?? 0;
  const shape = next.cutShape ?? 'rect';
  const cornerR = Number(next.cornerRadiusMm) || 0;
  // Si las celdas tienen forma propia (medidas múltiples: rect + círculo
  // mezclados), el corte se regenera POR CELDA respetando cada forma.
  const perCellShapes = celdas.some((c) => c.shape);
  const troquelOn = next.troquel && next.troquel.enabled && (Number(next.troquel.diameterMm) > 0);
  // El corte lineal es SOLO para rectángulos: con otra forma se ignora (antes
  // una plantilla vieja con "lineal" tildado y Forma Círculo/Redond. cortaba
  // líneas rectas sobre las piezas redondas).
  const linearOn = linearCutApplies(next);
  const serpentineOn = next.serpentineCut === true && shape === 'circle' && !perCellShapes;
  if (serpentineOn) {
    // Corte continuo de círculos pegados: dos ondas por fila. La pieza recién
    // se suelta con la SEGUNDA onda, así que los agujeros del troquel van
    // antes de las dos (si no, se cortarían con la pieza ya libre).
    const agujeros = troquelOn
      ? celdas.map((c) => troquelCutForCell(c, {
        diameterMm: next.troquel.diameterMm,
        fromTopMm: next.troquel.fromTopMm,
        dxMm: next.troquel.dxMm,
      })).filter(Boolean)
      : [];
    return [...agujeros, ...cellsToSerpentineCircleCuts(celdas, { cutMarginMm: cutM })];
  }
  if (linearOn) {
    // Corte lineal (guillotina): líneas completas de lado a lado, piezas
    // pegadas, perímetro corrido hacia afuera. Ignora troquel/forma.
    return cellsToLinearCuts(celdas, { overcutMm: next.linearOvercutMm ?? 1 });
  }
  if (troquelOn) {
    // Troquel interno: por cada celda, primero el agujero y después el corte
    // externo (cortar el ojal con la pieza aún sujeta).
    return generateCutsWithTroquel(celdas, {
      cutShape: shape, cutMarginMm: cutM, cornerRadiusMm: cornerR,
      troquel: next.troquel, perCellShapes,
    });
  }
  return perCellShapes
    ? generateCutsPerCell(celdas, { cutMarginMm: cutM })
    : generateCuts(celdas, { cutShape: shape, cutMarginMm: cutM, cornerRadiusMm: cornerR });
}

const mismaLista = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * ¿El corte de esta hoja es el lineal (líneas de lado a lado) y por eso NO usa
 * Margen corte / Forma / Radio / Agujero? Mismo criterio que cortesDeCeldas:
 * solo con Forma Rect (con Círculo / Redond. / Contorno el lineal no corta).
 * Lo usa el panel para mostrar esos controles apagados (auditoría M9.9).
 */
export function linearCutIgnores(t) {
  return linearCutApplies(t);
}

/**
 * ¿El corte lineal manda en esta hoja? Solo con "Corte lineal" tildado Y forma
 * Rectángulo. Con Círculo, Redondeado o Contorno el tilde queda guardado pero
 * no corta (al volver a Rect vuelve). Mismo criterio que linearBleed.js.
 */
export function linearCutApplies(t) {
  return !!t && t.linearCut === true && (t.cutShape ?? 'rect') === 'rect';
}

/**
 * Cambio de Forma desde el panel: lo que hay que sumarle al cambio.
 * Con el corte lineal activo la Forma está apagada, así que si llega un cambio
 * de forma con "lineal" tildado es que estaba DORMIDO (plantilla vieja con
 * Círculo, o Redond./Contorno): se borra, para que al pasar a Rect no aparezca
 * de golpe un corte de guillotina que nadie pidió (y la Forma trabada).
 */
export function shapeChangeExtras(prev, updates) {
  if (!prev || !updates || !('cutShape' in updates)) return {};
  if (prev.linearCut === true && !linearCutApplies(prev)) return { linearCut: false };
  return {};
}

/** Forma con la que queda una grilla al guardar "Editar medidas" (solo Rect/Círculo en el editor). */
export function editGeometryShape(baseShape, cutShape, linearCut) {
  // El editor no conoce Redond. ni Contorno: con Rect se conservan. Pero si se
  // tildó "Corte lineal" (solo existe con Rect) y era redondeada, queda Rect:
  // si no, el tilde no cortaba nada.
  if (cutShape !== 'rect') return cutShape;
  if (baseShape === 'contour') return 'contour';
  if (baseShape === 'rounded') return linearCut ? 'rect' : 'rounded';
  return cutShape;
}

/**
 * Aviso al cambiar la Forma si eso apaga (o vuelve a prender) el corte continuo
 * en S, que es solo para círculos. → texto del aviso o null.
 */
export function serpentineShapeNotice(prev, updates) {
  if (!prev || prev.serpentineCut !== true || !updates || !('cutShape' in updates)) return null;
  if ((prev.celdas ?? []).some((c) => c.shape)) return null; // medidas múltiples: no aplica
  const antes = (prev.cutShape ?? 'rect') === 'circle';
  const ahora = (updates.cutShape ?? 'rect') === 'circle';
  if (antes && !ahora) {
    return 'El corte continuo (en S) es solo para círculos: con esta forma cada pieza se corta por separado. Volviendo a Círculo se recupera.';
  }
  if (!antes && ahora) return 'Vuelve el corte continuo (en S) de los círculos.';
  return null;
}

/**
 * Qué ajustes de corte y de armado pasan de una hoja a la hoja NUEVA que arma
 * "Cantidad por foto" (repackByQuantity) cuando NO es por contorno (esa usa
 * contourCarryFor). Antes se perdían el agujero, el radio de las puntas, el
 * corte lineal, el borde blanco y Enteras/Rellenar.
 *   uniforme: si los casilleros nuevos miden todos lo mismo (buildCutPages).
 *   El corte lineal solo pasa con casilleros iguales: con anchos mezclados las
 *   líneas de lado a lado cruzarían las fotos de otras filas.
 */
const REPACK_KEYS = ['cornerRadiusMm', 'troquel', 'serpentineCut', 'linearOvercutMm',
  'linearBleedMm', 'cellWhiteBorderMm', 'fitMode'];
export function repackCarryFor(src, { uniforme = true } = {}) {
  const out = { cutShape: src?.cutShape ?? 'rect' };
  if (!src) return out;
  for (const k of REPACK_KEYS) if (src[k] !== undefined) out[k] = src[k];
  if (src.linearCut === true && uniforme) out.linearCut = true;
  return out;
}

/**
 * Corte de la hoja armado desde sus casilleros. → { cortes, cortesPorPagina }
 *   Plantillas de VARIAS hojas con casilleros distintos (medidas múltiples):
 *   un corte por hoja (`cortesPorPagina`), cada hoja con su .plt y su QR.
 *   Antes se rehacía solo `cortes` y quedaba el `cortesPorPagina` viejo, que es
 *   el que manda al imprimir y cortar: cambiar Forma/Margen/Agujero no cambiaba
 *   el corte real.
 *   Si todas las hojas tienen el mismo corte (o es una sola), `cortesPorPagina`
 *   va undefined y vale `cortes` para todas.
 */
export function regenerateGridCuts(next) {
  const markM = next.markMarginMm ?? 0;
  if (markM <= 0) return { cortes: [], cortesPorPagina: undefined };
  const paginas = Array.isArray(next.pages) && next.pages.length > 1 ? next.pages : null;
  if (!paginas) {
    return { cortes: cortesDeCeldas(next.celdas ?? [], next), cortesPorPagina: undefined };
  }
  const porPagina = paginas.map((pg) => cortesDeCeldas(pg.celdas ?? [], next));
  const todasIguales = porPagina.every((c) => mismaLista(c, porPagina[0]));
  return { cortes: porPagina[0] ?? [], cortesPorPagina: todasIguales ? undefined : porPagina };
}

// ---------------------------------------------------------------------------
// ¿El corte de esta pestaña sigue siendo el de su plantilla guardada?
//
// El nombre de corte (cutId) es el texto del QR y el nombre del .plt. Varias
// pestañas de la misma plantilla comparten uno (así no se llena la carpeta de
// archivos iguales). Pero si en una pestaña el corte cambia (otra forma, otro
// margen, contorno según las fotos, otro papel), escribir ESE corte con el
// nombre compartido pisa el de los demás trabajos: el plotter cortaría sus
// hojas con la forma equivocada. Desde ese momento la pestaña lleva su propio
// nombre de corte.
// ---------------------------------------------------------------------------

/** Huella del corte que se manda al plotter (y del papel, si las marcas las dibuja la app). */
export function cutSignature(tpl, customPaper = null) {
  if (!tpl) return '';
  const partes = [
    JSON.stringify(tpl.cortes || []),
    JSON.stringify(tpl.cortesPorPagina || null),
    JSON.stringify(tpl.perforaciones || null),
    String(tpl.markMarginMm ?? ''),
  ];
  // Con hoja distinta (customPaper) y marcas dibujadas por la app, el corte se
  // corre con el papel: es otro corte.
  if (!tpl.pdfBase64 && customPaper && customPaper.widthMm > 0 && customPaper.heightMm > 0) {
    partes.push(`${customPaper.widthMm}x${customPaper.heightMm}`);
  }
  return partes.join('|');
}

/**
 * ¿Hay que pasar la pestaña a un nombre de corte propio?
 *   tab        plantilla de la pestaña
 *   stored     la plantilla GUARDADA de la que salió (la de la lista)
 *   compartido el nombre de corte que comparten los trabajos de esa plantilla
 *   customPaper hoja distinta elegida en esta pestaña (o null)
 */
export function needsOwnCutId(tab, stored, compartido, customPaper = null) {
  if (!tab?.cutId || tab.cutIdManual || !stored || !compartido) return false;
  if (tab.cutId !== compartido) return false;         // ya tiene uno propio
  if (tab.cutShape === 'contour') return true;        // el corte sale de las fotos de ESTE trabajo
  return cutSignature(tab, customPaper) !== cutSignature(stored, null);
}

// Slug estable para el cutId (QR + nombre del .plt) derivado del NOMBRE de una
// plantilla guardada. Minúsculas, sin acentos, espacios/símbolos -> '-', colapsa
// y recorta a ~24 chars (un QR de 8mm con nombre corto lo lee la cámara del
// plotter; nombres largos = QR denso). El server exige safeName===rawName, y
// [a-z0-9-] cumple [A-Za-z0-9_-].
// OJO: electron/templates-pull.cjs tiene la MISMA regla (el sync separa los
// nombres de corte repetidos); hay una prueba que las compara.
export function slugCutId(name) {
  const s = String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // saca tildes/diacríticos
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/, ''); // por si el corte a 24 dejó un guión colgando
  return s || 'corte';
}

// Sufijo corto y ESTABLE (derivado del id del store) para desambiguar dos
// plantillas guardadas distintas que slugifican al mismo nombre.
export function cutIdSuffix(storeId) {
  const s = String(storeId || '').replace(/[^a-z0-9]/gi, '').slice(-4).toLowerCase();
  return s || 'x';
}

/** Nombre de corte propio de un trabajo: "<base>-<fecha y hora>". */
// El nombre de corte ES el texto del QR. El QR mide siempre lo mismo (8 mm),
// así que más letras = cuadraditos más chicos, y la cámara del plotter deja de
// leerlo (pasó en 0.1.243: "folletos-10x15-261223093334" = 29 cuadraditos de
// 0,28 mm en vez de 21 de 0,38). Capacidad de cada tamaño de QR (corrección M,
// texto): versión 1 = 14 letras, 2 = 26, 3 = 42…
const QR_CAPACIDAD_M = [14, 26, 42, 62, 84, 106];
export function qrTope(len) {
  return QR_CAPACIDAD_M.find((c) => c >= len) ?? len;
}

// `base` + "-" + `sufijo` sin que el QR quede más denso que el de `base`: si
// no entra, se acorta la base (nunca el sufijo, que es lo que lo hace único).
export function cutIdConSufijo(base, sufijo) {
  const b = String(base || '');
  const s = String(sufijo || '');
  const tope = qrTope(Math.max(b.length, 1));
  const lugar = tope - 1 - s.length;
  const corta = (lugar > 0 ? b.slice(0, lugar) : '').replace(/-+$/, '');
  return corta ? `${corta}-${s}` : s;
}

// Nombre de corte PROPIO de una pestaña: el de la plantilla + 4 letras (base 36
// de la hora en ms), con QR igual de legible que el de la plantilla. Si `base`
// trae la fecha larga de 0.1.243/244 (-yyMMddHHmmss) se la saca.
export function ownCutId(base, d = new Date()) {
  const limpio = String(base || '').replace(/[^A-Za-z0-9_-]/g, '').replace(/-\d{12}$/, '');
  const sufijo = d.getTime().toString(36).slice(-4);
  return limpio ? cutIdConSufijo(limpio, sufijo) : sufijo;
}

// Nombre propio viejo (0.1.243/244): "<compartido>-yyMMddHHmmss". Esos QR la
// cámara no los lee; la pestaña pasa a uno corto.
export function esNombrePropioLargo(cutId, compartido) {
  if (!cutId || !compartido) return false;
  return cutId.startsWith(`${compartido}-`) && /^\d{12}$/.test(cutId.slice(compartido.length + 1));
}

/** Lo que una COPIA de plantilla (Duplicar, Adaptar a otra hoja) no hereda. */
export function stripCutIdentity(tpl) {
  const { cutId: _c, cutIdManual: _m, corteDelPdf: _p, ...resto } = tpl || {};
  return resto;
}

// ---------------------------------------------------------------------------
// Hojas de un acomodo automático (Auto-acomodar / "Cantidad por foto") con corte.
//
// Con corte, lo ideal es GRILLA ÚNICA: todas las hojas con los casilleros de la
// más llena (los sobrantes quedan como huecos), así el mismo corte sirve para
// todas. Pero eso SOLO vale si todos los casilleros miden lo mismo: con fotos
// de proporciones mezcladas (alto fijo, anchos distintos) cada foto caía en el
// casillero de otra (auditoría G7.2). En ese caso cada hoja conserva sus
// casilleros y lleva su propio corte (cortesPorPagina, ver regenerateGridCuts).
//
//   packPages: [[{x,y,w,h}, …] por hoja]   seq: índice de imagen por casillero,
//   en el orden de packPages aplanado.
//   → { pages, cellMapping, numPages, perPage, uniforme }
// ---------------------------------------------------------------------------
export function buildCutPages(packPages, seq) {
  const todas = packPages.flat();
  const ref = todas[0];
  const uniforme = !!ref && todas.every((c) => Math.abs(c.w - ref.w) < 0.05 && Math.abs(c.h - ref.h) < 0.05);
  if (!uniforme) {
    let cid = 0;
    const pages = packPages.map((pg) => ({ celdas: pg.map((c) => ({ id: cid++, x: c.x, y: c.y, w: c.w, h: c.h })) }));
    const perPage = Math.max(1, ...packPages.map((pg) => pg.length));
    return { pages, cellMapping: seq.slice(0, cid), numPages: pages.length, perPage, uniforme: false };
  }
  let baseGeom = packPages[0] ?? [];
  for (const pg of packPages) if (pg.length > baseGeom.length) baseGeom = pg;
  baseGeom = baseGeom.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h }));
  const perPage = Math.max(1, baseGeom.length);
  const numPages = Math.max(1, Math.ceil(seq.length / perPage));
  const pages = [];
  let cid = 0;
  for (let p = 0; p < numPages; p++) {
    pages.push({ celdas: baseGeom.map((c) => ({ id: cid++, x: c.x, y: c.y, w: c.w, h: c.h })) });
  }
  const cellMapping = [];
  for (let p = 0; p < numPages; p++) {
    for (let i = 0; i < perPage; i++) {
      const g = p * perPage + i;
      cellMapping.push(g < seq.length ? seq[g] : -1);
    }
  }
  return { pages, cellMapping, numPages, perPage, uniforme: true };
}

// ---------------------------------------------------------------------------
// Corte para un papel distinto ("Tamaño de hoja" / customPaper).
// SOLO si las marcas las dibuja la app (sin PDF de fondo): las marcas van al
// borde del papel real, así que el corte va con ese tamaño y corrido por el
// mismo centrado. Con marcas DENTRO del PDF se mueven con el diseño → el corte
// no se toca. Lo usan la impresión a mano y los pedidos de fotos de la web
// (antes el corte base del pedido no se corría: G3.2).
// ---------------------------------------------------------------------------
export function cutForPaper(tpl, cortes, customPaper = null) {
  const tW = tpl.pageWidthMm;
  const tH = tpl.pageHeightMm;
  if (tpl.pdfBase64) return { cortes, pageWidthMm: tW, pageHeightMm: tH };
  const cW = customPaper?.widthMm ?? tW;
  const cH = customPaper?.heightMm ?? tH;
  if (!(cW > 0) || !(cH > 0) || (Math.abs(cW - tW) < 0.001 && Math.abs(cH - tH) < 0.001)) {
    return { cortes, pageWidthMm: tW, pageHeightMm: tH };
  }
  const dx = (cW - tW) / 2;
  const dy = (cH - tH) / 2;
  const shifted = (cortes || []).map((poly) => poly.map(([x, y]) => [x + dx, y + dy]));
  return { cortes: shifted, pageWidthMm: cW, pageHeightMm: cH };
}

// ---------------------------------------------------------------------------
// El sync de plantillas le dio otro nombre de corte a una plantilla PROPIA que
// chocaba con una compartida (electron/templates-pull.cjs, `cutIdRenamed`): las
// pestañas abiertas de esa plantilla que seguían con el nombre viejo pasan al
// nuevo (si no, al imprimir pisarían el .plt de la compartida).
//   renombres: [{ id, antes, to }]   → respuesta para updateTab (o {} si nada).
// ---------------------------------------------------------------------------
export function cutIdTrasRenombre(tab, renombres) {
  const t = tab?.template;
  if (!t || !t.sourceTemplateId || !t.cutId || !Array.isArray(renombres)) return {};
  const r = renombres.find((x) => x && x.id === t.sourceTemplateId);
  if (!r || !r.to) return {};
  if (String(t.cutId).toLowerCase() !== String(r.antes || '').toLowerCase()) return {};
  return { template: { ...t, cutId: r.to } };
}
