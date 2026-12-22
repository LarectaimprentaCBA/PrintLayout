import { centerCellsInSheet } from './grid.js';

// Packing por filas/columnas para "auto-acomodar imagenes".
// Se fija una dimension (alto o ancho) en mm y la otra se calcula proporcional
// al aspect ratio de cada imagen.
//
// - fixedDim === 'alto'  -> empaqueta por filas (todas las imagenes con misma
//                           altura, ancho variable; sin huecos verticales).
// - fixedDim === 'ancho' -> empaqueta por columnas (todas con mismo ancho,
//                           alto variable; sin huecos horizontales).
//
// Modos:
// - repeatToFill=false (default): cada imagen se coloca una sola vez. Si no
//   entra en la hoja actual y multiPage=true, se abre una hoja nueva.
//   La ultima hoja puede quedar a medio llenar.
// - repeatToFill=true: ademas de paginar (cada imagen una vez), una pasada
//   final cicla las imagenes en cada hoja rellenando los huecos hasta que
//   ninguna entre. Cap de `maxRefillCycles` por hoja para evitar loops.
//
// Si multiPage=false y repeatToFill=true: una sola hoja ciclada (compat).

/**
 * Franja que se reserva arriba y abajo para el QR de corte al acomodar "por
 * tamaño" (misma fórmula que la grilla rápida). Se suma al margen vertical del
 * acomodo. 0 si la hoja no lleva QR.
 */
export function qrReserveMm({ conQr = false, qrBottomMm = 9.5, qrSizeMm = 8, marginY = 0 } = {}) {
  if (!conQr) return 0;
  const bottom = Number.isFinite(Number(qrBottomMm)) ? Number(qrBottomMm) : 9.5;
  const size = Number.isFinite(Number(qrSizeMm)) ? Number(qrSizeMm) : 8;
  return Math.max(0, bottom + size / 2 + 1 + 1 - (Number(marginY) || 0));
}

/**
 * Receta del acomodo "por tamaño" de una plantilla (para re-acomodar con
 * "Cantidad por foto"), o null si la plantilla no es de ese tipo.
 * Las nuevas la traen en template.autoPack; las viejas (de antes de guardarla)
 * se reconstruyen mirando las celdas: si todas comparten alto → 'alto'; si
 * comparten ancho → 'ancho'. Márgenes/separación caen a los defaults del modal.
 * Nunca son "por tamaño" (auditoría M7.6): las de medidas múltiples (sus
 * casilleros son la receta, aunque coincidan en una medida), las de PDF, tags,
 * rótulos ni las de casilleros con forma propia. Re-acomodarlas armaba una hoja
 * nueva con la medida de cada FOTO y se perdían los casilleros.
 */
export function sizeRecipeOf(tpl) {
  if (!tpl) return null;
  if (tpl.autoPack?.mode === 'size' && tpl.autoPack.fixedValueMm > 0) {
    return {
      fixedDim: tpl.autoPack.fixedDim === 'ancho' ? 'ancho' : 'alto',
      fixedValueMm: tpl.autoPack.fixedValueMm,
      marginX: tpl.autoPack.marginX ?? 5,
      marginY: tpl.autoPack.marginY ?? 5,
      spacingX: tpl.autoPack.spacingX ?? 2,
      spacingY: tpl.autoPack.spacingY ?? 2,
    };
  }
  if (tpl.multiSize || tpl.pdfBase64 || tpl.tags || tpl.rotulos) return null;
  // Detección para plantillas viejas: sólo si es un acomodo "por tamaño"
  // (celdas de tamaños distintos que comparten UNA dimensión).
  const cells = tpl.pages?.[0]?.celdas ?? tpl.celdas ?? [];
  if (cells.length < 2) return null;
  if (cells.some((c) => c && c.shape)) return null;
  const round = (n) => Math.round(n * 100) / 100;
  const hs = new Set(cells.map((c) => round(c.h)));
  const ws = new Set(cells.map((c) => round(c.w)));
  // Grilla uniforme (mismo w y h) = NO es "por tamaño" (es por cantidad/grilla).
  if (hs.size === 1 && ws.size === 1) return null;
  let fixedDim = null;
  let fixedValueMm = null;
  if (hs.size === 1) { fixedDim = 'alto'; fixedValueMm = cells[0].h; }
  else if (ws.size === 1) { fixedDim = 'ancho'; fixedValueMm = cells[0].w; }
  else return null;
  return { fixedDim, fixedValueMm, marginX: 5, marginY: 5, spacingX: 2, spacingY: 2 };
}

export function packImagesByFixedDimension({
  images,           // [{ naturalWidth, naturalHeight }]
  fixedDim,         // 'alto' | 'ancho'
  fixedValueMm,
  paperW, paperH,   // mm
  marginX = 5,
  marginY = 5,
  spacingX = 2,
  spacingY = 2,
  repeatToFill = false,
  multiPage = true,
  maxPages = 100,
  maxRefillCycles = 50,
}) {
  const innerW = paperW - 2 * marginX;
  const innerH = paperH - 2 * marginY;

  if (innerW <= 0 || innerH <= 0 || !fixedValueMm || fixedValueMm <= 0) {
    return {
      cells: [], pages: [], pageCount: 0, placed: 0, uniqueUsed: 0,
      total: images.length, skipped: [],
    };
  }

  const direction = fixedDim === 'ancho' ? 'cols' : 'rows';

  const computeWH = (img) => {
    if (!img?.naturalWidth || !img?.naturalHeight) return null;
    if (fixedDim === 'alto') {
      const h = fixedValueMm;
      const w = (img.naturalWidth / img.naturalHeight) * h;
      return { w, h };
    }
    const w = fixedValueMm;
    const h = (img.naturalHeight / img.naturalWidth) * w;
    return { w, h };
  };

  const newPageState = () => ({
    curX: marginX,
    curY: marginY,
    rowH: 0,
    colW: 0,
  });

  // Intenta colocar (w, h) en la hoja con el state dado. Si entra, muta el
  // state y devuelve { cell }; si no, devuelve { reason }.
  const tryPlaceOnPage = (state, w, h) => {
    if (w > innerW + 0.01 || h > innerH + 0.01) {
      return { reason: 'no entra' };
    }
    if (direction === 'rows') {
      let { curX, curY, rowH } = state;
      if (curX !== marginX && curX + w > marginX + innerW + 0.01) {
        curX = marginX;
        curY += rowH + spacingY;
        rowH = 0;
      }
      if (curY + h > marginY + innerH + 0.01) {
        return { reason: 'sin espacio en la hoja' };
      }
      const cell = { x: curX, y: curY, w, h };
      state.curX = curX + w + spacingX;
      state.curY = curY;
      state.rowH = Math.max(rowH, h);
      return { cell };
    }
    // direction === 'cols'
    let { curX, curY, colW } = state;
    if (curY !== marginY && curY + h > marginY + innerH + 0.01) {
      curY = marginY;
      curX += colW + spacingX;
      colW = 0;
    }
    if (curX + w > marginX + innerW + 0.01) {
      return { reason: 'sin espacio en la hoja' };
    }
    const cell = { x: curX, y: curY, w, h };
    state.curX = curX;
    state.curY = curY + h + spacingY;
    state.colW = Math.max(colW, w);
    return { cell };
  };

  const cells = [];
  const skipped = [];
  const pageStates = [newPageState()];

  if (repeatToFill && !multiPage) {
    // Modo compat: una sola hoja ciclada.
    const state = pageStates[0];
    let cycle = 0;
    while (cycle < 1000) {
      let placedInCycle = 0;
      for (let i = 0; i < images.length; i++) {
        const dims = computeWH(images[i]);
        if (!dims) {
          if (cycle === 0) skipped.push({ index: i, reason: 'sin dimensiones' });
          continue;
        }
        const r = tryPlaceOnPage(state, dims.w, dims.h);
        if (r.cell) {
          cells.push({ ...r.cell, imageIndex: i, page: 0 });
          placedInCycle++;
        } else if (cycle === 0) {
          skipped.push({ index: i, reason: r.reason });
        }
      }
      cycle++;
      if (placedInCycle === 0) break;
    }
  } else {
    // Pasada 1: cada imagen una vez (FIRST-FIT). Probamos TODAS las hojas ya
    // abiertas antes de abrir una nueva: así una imagen chica llena el hueco que
    // una grande dejó en una hoja anterior, en vez de arrancar hoja nueva y
    // dejar huecos (bug con proporciones mezcladas). Con tamaños uniformes se
    // comporta igual que antes (cada hoja se llena antes de abrir la siguiente).
    for (let i = 0; i < images.length; i++) {
      const dims = computeWH(images[i]);
      if (!dims) {
        skipped.push({ index: i, reason: 'sin dimensiones' });
        continue;
      }
      let placed = false;
      let lastReason = 'sin espacio en la hoja';
      for (let p = 0; p < pageStates.length; p++) {
        const r = tryPlaceOnPage(pageStates[p], dims.w, dims.h);
        if (r.cell) {
          cells.push({ ...r.cell, imageIndex: i, page: p });
          placed = true;
          break;
        }
        // "no entra" (más grande que la hoja) es igual en todas las hojas → no
        // sigue probando.
        if (r.reason === 'no entra') { lastReason = 'no entra'; break; }
        lastReason = r.reason;
      }
      if (placed) continue;
      if (lastReason === 'no entra') {
        skipped.push({ index: i, reason: 'no entra' });
        continue;
      }
      // No entró en ninguna hoja abierta: abrir una nueva (si se permite).
      if (!multiPage || pageStates.length >= maxPages) {
        skipped.push({ index: i, reason: lastReason });
        continue;
      }
      const newState = newPageState();
      const r2 = tryPlaceOnPage(newState, dims.w, dims.h);
      if (r2.cell) {
        pageStates.push(newState);
        cells.push({ ...r2.cell, imageIndex: i, page: pageStates.length - 1 });
      } else {
        skipped.push({ index: i, reason: r2.reason || 'sin espacio en la hoja' });
      }
    }

    // Pasada 2: si repeatToFill, rellenar cada hoja hasta que NINGUNA imagen
    // entre (hoja realmente llena). Ciclamos las imagenes de a UNA (round-robin)
    // en vez de "una pasada completa por ciclo": asi, con pocas imagenes (p.ej.
    // 1 sola), igual se llena toda la hoja en vez de cortar a las N celdas.
    // Cortamos cuando hay `validIndices.length` intentos seguidos sin colocar
    // (no entra ninguna). El `guard` es un tope duro anti-loop que NO limita el
    // llenado real: cada colocacion consume area, asi el corte real es la hoja
    // llena, no un numero fijo de ciclos.
    if (repeatToFill) {
      const validIndices = [];
      for (let i = 0; i < images.length; i++) {
        if (computeWH(images[i])) validIndices.push(i);
      }
      if (validIndices.length > 0) {
        const guardMax = 1000000;
        for (let p = 0; p < pageStates.length; p++) {
          let ptr = 0;
          let missStreak = 0;
          let guard = 0;
          while (missStreak < validIndices.length && guard < guardMax) {
            const i = validIndices[ptr % validIndices.length];
            const dims = computeWH(images[i]);
            const r = tryPlaceOnPage(pageStates[p], dims.w, dims.h);
            if (r.cell) {
              cells.push({ ...r.cell, imageIndex: i, page: p });
              missStreak = 0;
            } else {
              missStreak += 1;
            }
            ptr += 1;
            guard += 1;
          }
        }
      }
    }
  }

  // Centrar los disenos en cada hoja (la ultima fila/columna incompleta queda
  // centrada en vez de pegada al margen arriba-izquierda).
  {
    const pageIdxs = new Set(cells.map((c) => c.page));
    for (const p of pageIdxs) {
      const pageCells = cells.filter((c) => c.page === p);
      centerCellsInSheet(pageCells, { direction, innerW, innerH, marginX, marginY });
    }
  }

  // Agrupar celdas por hoja preservando orden de placement.
  const numPages = cells.length > 0
    ? Math.max(...cells.map((c) => c.page)) + 1
    : 0;
  const pages = [];
  for (let p = 0; p < numPages; p++) {
    pages.push(cells.filter((c) => c.page === p));
  }

  const uniqueUsed = new Set(cells.map((c) => c.imageIndex)).size;

  return {
    cells,
    pages,
    pageCount: numPages,
    placed: cells.length,
    uniqueUsed,
    total: images.length,
    skipped,
  };
}

// Packing por cantidad-objetivo de celdas por hoja: el usuario fija N (ej. 6) y
// el algoritmo busca la (filas, columnas) que maximiza el tamano de celda dentro
// de la hoja, respetando un aspect ratio target.
//
// - El AR de la celda puede forzarse via cellAspect (W/H). Si no se pasa, se
//   calcula del promedio de las imagenes cargadas.
// - Si hay mas imagenes que count, se paginan (count por hoja). En la ultima
//   hoja, si M no es multiplo de count, las celdas sobrantes se rellenan
//   ciclando las imagenes de esa hoja con distribucion equitativa.
// - Si hay menos imagenes que count, una sola hoja con count celdas y las
//   imagenes se ciclan equitativamente.
//
// Devuelve la misma forma que packImagesByFixedDimension para reusar el wiring.

function distributeIndicesEvenly(N, K) {
  // Devuelve array de longitud N con valores 0..K-1 distribuidos parejo,
  // agrupados (A A A B B B ...). Las primeras (N%K) imagenes salen una vez mas.
  const result = [];
  if (N <= 0 || K <= 0) return result;
  const base = Math.floor(N / K);
  const extras = N % K;
  for (let k = 0; k < K; k++) {
    const copies = k < extras ? base + 1 : base;
    for (let c = 0; c < copies; c++) result.push(k);
  }
  return result;
}

export function packImagesByCount({
  images,           // [{ naturalWidth, naturalHeight }]
  count,            // celdas por hoja (objetivo)
  paperW, paperH,
  marginX = 5,
  marginY = 5,
  spacingX = 2,
  spacingY = 2,
  cellAspect = null, // W/H del cell; si null, se calcula del promedio de imagenes
  fillSheet = false, // true = completar la hoja: extiende la grilla a TODO el
                     // espacio que entra a ese MISMO tamaño de celda (mismo
                     // tamaño, mas celdas), en vez de usar solo `count`.
}) {
  const empty = () => ({
    cells: [], pages: [], pageCount: 0, placed: 0, uniqueUsed: 0,
    total: images?.length || 0, skipped: [], grid: null,
  });

  const innerW = paperW - 2 * marginX;
  const innerH = paperH - 2 * marginY;
  let N = Math.floor(Number(count) || 0);

  if (innerW <= 0 || innerH <= 0 || N <= 0) return empty();

  // Aspect ratio target del cell
  let targetAR = Number(cellAspect);
  if (!Number.isFinite(targetAR) || targetAR <= 0) {
    const ars = (images || [])
      .filter((img) => img?.naturalWidth > 0 && img?.naturalHeight > 0)
      .map((img) => img.naturalWidth / img.naturalHeight);
    if (ars.length > 0) {
      targetAR = ars.reduce((s, a) => s + a, 0) / ars.length;
    } else {
      targetAR = innerW / innerH;
    }
  }

  // Probar todas las (rows, cols) con rows*cols >= N. Para no explotar el espacio
  // de busqueda, iteramos rows en 1..N y cols = ceil(N/rows). Eso da las
  // factorizaciones exactas y algunas con extras (cuando N no es divisible).
  // Tambien intentamos cols = ceil(N/rows) + 1 para cubrir casos donde sumar
  // una columna extra (con celdas vacias) rinde celdas mas grandes.
  let best = null;
  const candidates = new Set();
  for (let rows = 1; rows <= N; rows++) {
    const base = Math.ceil(N / rows);
    candidates.add(`${rows},${base}`);
    if (base > 1) candidates.add(`${rows},${base + 1}`);
  }
  for (const key of candidates) {
    const [rows, cols] = key.split(',').map(Number);
    if (rows * cols < N) continue;
    const availW = innerW - (cols - 1) * spacingX;
    const availH = innerH - (rows - 1) * spacingY;
    if (availW <= 0 || availH <= 0) continue;
    const maxW = availW / cols;
    const maxH = availH / rows;
    let cw = maxW;
    let ch = maxH;
    if (cw / ch > targetAR) cw = ch * targetAR;
    else ch = cw / targetAR;
    if (cw <= 0 || ch <= 0) continue;
    const area = cw * ch;
    const emptyCells = rows * cols - N;
    // Premia area; penaliza levemente celdas vacias (tie-break).
    const score = area - area * emptyCells * 0.001;
    if (!best || score > best.score) {
      best = { rows, cols, cw, ch, area, emptyCells, score };
    }
  }

  if (!best) return empty();

  const { cw, ch } = best;
  let { rows, cols } = best;

  // Cuántas filas/columnas de ESTE tamaño de celda entran realmente en la hoja.
  // Puede haber lugar para más que las rows×cols elegidas para `count` (cuando
  // el aspecto de la celda deja margen en una dirección) → eso es lo que
  // "completar la plancha" aprovecha.
  const colsMax = Math.max(cols, Math.floor((innerW + spacingX) / (cw + spacingX) + 1e-6));
  const rowsMax = Math.max(rows, Math.floor((innerH + spacingY) / (ch + spacingY) + 1e-6));
  const capacity = Math.max(N, colsMax * rowsMax);

  // "Completar la plancha": mismo tamaño de celda, pero se usa TODO el espacio.
  if (fillSheet) {
    rows = rowsMax;
    cols = colsMax;
    N = capacity;
  }

  // Construir grilla centrada en la hoja
  const totalGridW = cols * cw + (cols - 1) * spacingX;
  const totalGridH = rows * ch + (rows - 1) * spacingY;
  const startX = marginX + (innerW - totalGridW) / 2;
  const startY = marginY + (innerH - totalGridH) / 2;

  const allGridCells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      allGridCells.push({
        x: startX + c * (cw + spacingX),
        y: startY + r * (ch + spacingY),
        w: cw,
        h: ch,
      });
    }
  }

  // Solo usamos las primeras N celdas (orden left-to-right, top-to-bottom).
  const usableCells = allGridCells.slice(0, N);

  // Centrar las N celdas usadas: si N no llena la grilla, la fila final queda
  // centrada y el bloque usado se centra vertical (en vez de quedar arriba).
  centerCellsInSheet(usableCells, { direction: 'rows', innerW, innerH, marginX, marginY });

  const M = (images || []).filter(
    (img) => img?.naturalWidth > 0 && img?.naturalHeight > 0,
  ).length;
  if (M === 0) return empty();

  const validIndices = [];
  for (let i = 0; i < images.length; i++) {
    if (images[i]?.naturalWidth > 0 && images[i]?.naturalHeight > 0) {
      validIndices.push(i);
    }
  }

  const skipped = [];
  for (let i = 0; i < images.length; i++) {
    if (!images[i]?.naturalWidth || !images[i]?.naturalHeight) {
      skipped.push({ index: i, reason: 'sin dimensiones' });
    }
  }

  // Si M <= N: una hoja, ciclar imagenes en N celdas (distribuye parejo).
  // Si M > N: paginar (N celdas por hoja). En la ultima, si quedan huecos,
  // ciclar las imagenes de esa hoja.
  const pageCount = M <= N ? 1 : Math.ceil(M / N);

  const cells = [];
  const pages = [];

  for (let p = 0; p < pageCount; p++) {
    const pageStart = p * N;
    const pageEnd = Math.min(M, pageStart + N);
    const imagesOnPage = pageEnd - pageStart; // imagenes unicas en esta hoja

    let mapping;
    if (imagesOnPage >= N) {
      mapping = [];
      for (let i = 0; i < N; i++) mapping.push(i);
    } else {
      // Distribuir las `imagesOnPage` imagenes en N celdas.
      mapping = distributeIndicesEvenly(N, imagesOnPage);
    }

    const pageCells = usableCells.map((c, i) => ({
      x: c.x,
      y: c.y,
      w: c.w,
      h: c.h,
      imageIndex: validIndices[pageStart + mapping[i]],
      page: p,
    }));
    pages.push(pageCells);
    cells.push(...pageCells);
  }

  const uniqueUsed = new Set(cells.map((c) => c.imageIndex)).size;

  return {
    cells,
    pages,
    pageCount,
    placed: cells.length,
    uniqueUsed,
    total: images.length,
    skipped,
    grid: { rows, cols, cellW: cw, cellH: ch },
    // Máximo de celdas que entran a ESTE tamaño de celda (para ofrecer
    // "completar la plancha"). Con fillSheet, cells.length ya llega a esto.
    capacity,
  };
}
