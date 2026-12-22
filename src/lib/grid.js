// Calculo de grillas uniformes para el modo "grilla rapida".

export function computeGrid({
  paperW,
  paperH,
  cellW,
  cellH,
  marginX = 0,
  marginY = 0,
  spacingX = 0,
  spacingY = 0,
  bottomReserveMm = 0,
  topReserveMm = 0,
}) {
  // Franjas reservadas para el QR de corte (que se ancla al borde físico
  // inferior). Reducen el alto útil. Casos:
  //  - Sin reserva (ambas 0): comportamiento IDÉNTICO al histórico (centrado).
  //  - Solo abajo (bottomReserve>0, single-faz): celdas pegadas al margen
  //    superior, la franja del QR queda libre abajo.
  //  - Simétrica (top y bottom>0, DOBLE FAZ): celdas CENTRADAS en la hoja con la
  //    misma franja libre arriba y abajo (para que al dar vuelta la hoja el
  //    posado quede balanceado). El QR igual va solo abajo.
  const bottomReserve = Math.max(0, Number(bottomReserveMm) || 0);
  const topReserve = Math.max(0, Number(topReserveMm) || 0);
  const usableW = paperW - 2 * marginX;
  const usableH = paperH - 2 * marginY - topReserve - bottomReserve;
  if (usableW <= 0 || usableH <= 0 || cellW <= 0 || cellH <= 0) {
    return { cells: [], cols: 0, rows: 0 };
  }
  // n columnas: n*cellW + (n-1)*spacingX <= usableW
  // => n <= (usableW + spacingX) / (cellW + spacingX)
  // Con una tolerancia de 0,01 mm: en un calce EXACTO (ej. 3 × 70 = 210) la
  // cuenta en coma flotante da 2,9999… y se perdía una columna/fila (m7.12).
  const TOL_MM = 0.01;
  const cols = Math.max(0, Math.floor((usableW + spacingX + TOL_MM) / (cellW + spacingX)));
  const rows = Math.max(0, Math.floor((usableH + spacingY + TOL_MM) / (cellH + spacingY)));
  if (cols === 0 || rows === 0) {
    return { cells: [], cols, rows };
  }
  // Tope de seguridad: mientras se TIPEA el tamaño, un valor chico transitorio
  // (ej. "1" antes de "15") daría decenas de miles de celdas; armarlas y dibujar
  // sus cortes (los círculos son 65 puntos c/u) CONGELA la app. Si la cantidad es
  // absurda, no armamos nada y devolvemos overflow para que la UI avise en vez de
  // trabarse. 5000 celdas es muchísimo más que cualquier trabajo real.
  const MAX_CELLS = 5000;
  if (cols * rows > MAX_CELLS) {
    return { cells: [], cols, rows, overflow: true };
  }
  // Centrar la grilla horizontalmente y verticalmente sobre el area util.
  const totalGridW = cols * cellW + (cols - 1) * spacingX;
  const totalGridH = rows * cellH + (rows - 1) * spacingY;
  const startX = marginX + (usableW - totalGridW) / 2;
  // Alineación vertical:
  //  - Reserva simétrica (topReserve>0, doble faz): centrado en la hoja.
  //  - Reserva solo abajo (single-faz): pegado al margen superior.
  //  - Sin reserva: centrado (histórico).
  const startY = topReserve > 0
    ? marginY + topReserve + (usableH - totalGridH) / 2
    : bottomReserve > 0
      ? marginY
      : marginY + (usableH - totalGridH) / 2;
  const cells = [];
  let id = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      cells.push({
        id: id++,
        x: startX + c * (cellW + spacingX),
        y: startY + r * (cellH + spacingY),
        w: cellW,
        h: cellH,
      });
    }
  }
  return { cells, cols, rows };
}

// Prueba la celda en orientacion directa (W x H), rotada (H x W) o auto (la
// que rinda mas). En auto y empate, prefiere directa.
// rotateMode: 'auto' (default) | 'direct' | 'rotated'
// El resultado lleva `orientation: 'direct' | 'rotated'` para que la UI sepa
// cual se eligio realmente.
export function computeBestGrid(params, { rotateMode = 'auto' } = {}) {
  const direct = computeGrid(params);
  const square = params.cellW === params.cellH;

  if (rotateMode === 'direct' || square) {
    return { ...direct, orientation: 'direct' };
  }

  const rotatedParams = {
    ...params,
    cellW: params.cellH,
    cellH: params.cellW,
  };
  const rotated = computeGrid(rotatedParams);

  if (rotateMode === 'rotated') {
    return { ...rotated, orientation: 'rotated' };
  }

  // rotateMode === 'auto'
  if (rotated.cells.length > direct.cells.length) {
    return { ...rotated, orientation: 'rotated' };
  }
  return { ...direct, orientation: 'direct' };
}

// Reparte una lista de imageIds entre celdas objetivo de forma equitativa.
// - targetCellIndices: array<number> con los indices de celdas a llenar (orden ascendente).
// - imageIds: array<string> con los IDs de imagen en orden de carga.
//
// Algoritmo: cada imagen sale floor(N/K) veces; las primeras (N%K) imagenes
// salen una vez mas. Orden agrupado: A A A B B B C C C.
// Si imageIds.length > targetCellIndices.length, se usan solo las primeras
// targetCellIndices.length imagenes con 1 copia c/u.
//
// Retorna: Map<cellIdx, imageId>.
export function distributeEvenly(targetCellIndices, imageIds) {
  const result = new Map();
  const N = targetCellIndices.length;
  const K = imageIds.length;
  if (N === 0 || K === 0) return result;

  if (K >= N) {
    for (let i = 0; i < N; i++) {
      result.set(targetCellIndices[i], imageIds[i]);
    }
    return result;
  }

  const base = Math.floor(N / K);
  const extras = N % K;
  let cellPos = 0;
  for (let imgIdx = 0; imgIdx < K; imgIdx++) {
    const copies = imgIdx < extras ? base + 1 : base;
    for (let c = 0; c < copies; c++) {
      result.set(targetCellIndices[cellPos], imageIds[imgIdx]);
      cellPos += 1;
    }
  }
  return result;
}

// Dado un array de celdas (top-left origin, mm), devuelve polilineas rectangulares
// listas para guardar en template.cortes. Cada polilinea va clockwise y cerrada
// (primer punto repetido al final), mismo formato que produce parse_template.py
// para rectangulos vectoriales en la pagina de cortes.
//
// cutMarginMm achica el rectangulo de corte hacia adentro de la celda. Es decir,
// la imagen se imprime al tamano de la celda y la cuchilla corta cutMarginMm
// adentro en cada lado. Si la celda queda demasiado chica (<=0 en algun lado),
// se descarta.
export function cellsToCuts(cells, { cutMarginMm = 0 } = {}) {
  const m = Math.max(0, Number(cutMarginMm) || 0);
  const polylines = [];
  for (const c of cells) {
    const x0 = c.x + m;
    const y0 = c.y + m;
    const x1 = c.x + c.w - m;
    const y1 = c.y + c.h - m;
    if (x1 - x0 <= 0 || y1 - y0 <= 0) continue;
    polylines.push([
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ]);
  }
  return polylines;
}

// CORTE LINEAL (tipo guillotina): en una grilla REGULAR de piezas rectangulares
// PEGADAS, en vez de cortar 4 lados por celda (ej. 100 cortes cortos en 5x5),
// corta con LÍNEAS COMPLETAS de lado a lado: cols+1 verticales + rows+1
// horizontales (ej. 12 cortes largos). Muchísimo más rápido y más prolijo (los
// bordes quedan perfectos porque son una sola recta). Solo sirve con piezas que
// comparten fondo liso (un mínimo desfase entre filas/columnas no se nota).
//
// Reglas (pedido de Mariano, aclarado 2026-10-16):
//  - TODAS las líneas van EXACTAS sobre el borde de la celda, incluidas las 4
//    del perímetro: pegadas al borde izquierdo, derecho, arriba y abajo, y
//    después a intervalos del tamaño de la celda. Así TODAS las piezas salen
//    del tamaño exacto (una grilla de 20x30 da piezas de 20x30, también las
//    del borde).
//  - Lo ÚNICO que sobresale son las PUNTAS de cada línea: `overcutMm` (1mm por
//    lado) más allá del bloque, para que las líneas se crucen en las esquinas
//    y cada pieza se separe entera.
//
// OJO (regresión arreglada en v0.1.181): antes el perímetro se CORRÍA
// `overcutMm` hacia afuera, además del overrun de las puntas. Eso hacía que las
// piezas del borde salieran 2mm más grandes y con un filo de papel en blanco
// entre el dibujo y el corte ("el recuadro queda por dentro del corte").
//
// Deriva las X e Y únicas de los bordes de las celdas (con piezas pegadas quedan
// cols+1 y rows+1). Formato idéntico al resto: polilínea = array de [x,y] en mm
// top-left. Cada línea es una polilínea de 2 puntos.
export function cellsToLinearCuts(cells, { overcutMm = 1 } = {}) {
  if (!Array.isArray(cells) || cells.length === 0) return [];
  const EPS = 0.05; // tolerancia mm para deduplicar bordes coincidentes
  const uniqSorted = (vals) => {
    const sorted = [...vals].sort((a, b) => a - b);
    const out = [];
    for (const v of sorted) {
      if (out.length === 0 || Math.abs(v - out[out.length - 1]) > EPS) out.push(v);
    }
    return out;
  };
  const xs = uniqSorted(cells.flatMap((c) => [c.x, c.x + c.w]));
  const ys = uniqSorted(cells.flatMap((c) => [c.y, c.y + c.h]));
  const minX = xs[0];
  const maxX = xs[xs.length - 1];
  const minY = ys[0];
  const maxY = ys[ys.length - 1];
  const oc = Math.max(0, Number(overcutMm) || 0);
  // Las PUNTAS de cada línea se pasan `oc` del bloque, para que se crucen en las
  // esquinas y la pieza se separe entera. La POSICIÓN de la línea no se toca.
  const yTop = minY - oc;
  const yBot = maxY + oc;
  const xLeft = minX - oc;
  const xRight = maxX + oc;
  const cuts = [];
  // Verticales: TODAS en su X exacto (también las dos del perímetro).
  for (const x of xs) cuts.push([[x, yTop], [x, yBot]]);
  // Horizontales: TODAS en su Y exacto (también las dos del perímetro).
  for (const y of ys) cuts.push([[xLeft, y], [xRight, y]]);
  return cuts;
}

// Como cellsToCuts pero genera circunferencias (sampleadas como polilineas).
// El circulo va inscripto en la celda y centrado; radio = min(w,h)/2 - margen.
// 64 segmentos = paso angular de 5.6 grados, suficiente para que el plotter
// haga la curva sin escalones visibles a tamano sticker.
export function cellsToCircleCuts(cells, { cutMarginMm = 0, segments = 64 } = {}) {
  const m = Math.max(0, Number(cutMarginMm) || 0);
  const polylines = [];
  for (const c of cells) {
    const cx = c.x + c.w / 2;
    const cy = c.y + c.h / 2;
    const r = Math.min(c.w, c.h) / 2 - m;
    if (r <= 0) continue;
    const poly = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      poly.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    polylines.push(poly);
  }
  return polylines;
}

// Corte CONTINUO de círculos pegados ("en S").
//
// Para qué: hoy cada círculo es un recorrido cerrado aparte. Una fila de 8 son 8
// bajadas de cuchilla, 8 subidas, 8 viajes en el aire y 16 arranques/frenadas, y
// ahí es donde el plotter pierde el tiempo (la curva en sí es rápida).
//
// La idea: con los círculos PEGADOS, el punto más a la derecha de uno es el más
// a la izquierda del siguiente. Entonces se puede hacer la mitad de ABAJO del
// primero, seguir con la mitad de ARRIBA del segundo, abajo del tercero… en un
// solo trazo con forma de onda. Una segunda onda hace las mitades que faltan y
// los círculos quedan completos. Una fila entera son DOS recorridos.
//
// Y en el punto de unión las dos mitades llegan con la MISMA tangente (vertical),
// así que la onda no tiene esquina: la cuchilla no frena ni gira.
//
// OJO: los círculos se tocan en un PUNTO, no comparten una línea. Entre dos
// vecinos sigue quedando el recorte con forma de triangulito, así que la demasía
// del arte se conserva en todo el borde salvo en esos 4 puntos. Por eso esto NO
// exige fondo liso (a diferencia de cellsToLinearCuts).
//
// Si una fila no cumple (hay separación, o los círculos no son todos iguales),
// esa fila cae al corte de siempre: círculos cerrados uno por uno.
// DEMASÍA (`cutMarginMm`): el corte se mete esos mm hacia adentro de la celda,
// así el diseño sobra por fuera del corte y un desfase del plotter no deja un
// filo blanco. Lo que tiene que tocarse NO son las celdas sino los CÍRCULOS de
// corte: el modal consigue eso haciendo que las celdas se solapen `2*margen`
// (separación horizontal negativa), y acá se verifica sobre el círculo.
export function cellsToSerpentineCircleCuts(cells, { cutMarginMm = 0, segments = 64, overcutDeg = 2 } = {}) {
  if (!Array.isArray(cells) || cells.length === 0) return [];
  const EPS = 0.05; // mm
  const half = Math.max(4, Math.round(segments / 2));
  const d = (overcutDeg * Math.PI) / 180;
  const m = Math.max(0, Number(cutMarginMm) || 0);
  const radio = (c) => Math.min(c.w, c.h) / 2 - m;

  // Punto del círculo en el ángulo a. Coordenadas mm top-left (y crece hacia
  // abajo), así que a=90° cae ABAJO en la hoja y a=270° arriba.
  const pt = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];

  // Media circunferencia de izquierda a derecha, por abajo o por arriba.
  // Abajo: a de 180° a 0°. Arriba: a de 180° a 360°. Las dos empiezan en el
  // punto de más a la izquierda y terminan en el de más a la derecha.
  const medio = (cx, cy, r, abajo, desdeA, hastaA) => {
    const a0 = desdeA != null ? desdeA : Math.PI;
    const a1 = hastaA != null ? hastaA : (abajo ? 0 : 2 * Math.PI);
    const out = [];
    for (let i = 0; i <= half; i++) out.push(pt(cx, cy, r, a0 + (a1 - a0) * (i / half)));
    return out;
  };

  // Filas: celdas con la misma Y, ordenadas por X.
  const filas = new Map();
  for (const c of cells) {
    const k = Math.round(c.y / EPS);
    if (!filas.has(k)) filas.set(k, []);
    filas.get(k).push(c);
  }
  const clavesOrdenadas = [...filas.keys()].sort((a, b) => a - b);

  const cuts = [];
  for (const k of clavesOrdenadas) {
    const fila = filas.get(k).slice().sort((a, b) => a.x - b.x);
    // Tramos de celdas IGUALES y PEGADAS: solo ahí se puede encadenar.
    let i = 0;
    while (i < fila.length) {
      let j = i;
      while (j + 1 < fila.length
        && Math.abs(fila[j + 1].w - fila[j].w) < EPS
        && Math.abs(fila[j + 1].h - fila[j].h) < EPS
        // Lo que tiene que tocarse es el CÍRCULO: la distancia entre
        // centros tiene que ser exactamente un diámetro de corte.
        && radio(fila[j]) > 0
        && Math.abs((fila[j + 1].x - fila[j].x) - 2 * radio(fila[j])) < EPS) j++;
      const tramo = fila.slice(i, j + 1);
      if (tramo.length < 2) {
        // Uno solo: no hay con quién encadenar, va como siempre.
        cuts.push(...cellsToCircleCuts(tramo, { cutMarginMm: m, segments }));
      } else {
        for (const esB of [false, true]) {
          const onda = [];
          tramo.forEach((c, n) => {
            const cx = c.x + c.w / 2;
            const cy = c.y + c.h / 2;
            const r = radio(c);
            const abajo = (n % 2 === 0) !== esB;
            // Las PUNTAS de la onda se pasan unos grados hacia la otra mitad,
            // para que las dos pasadas se crucen y la pieza no quede colgando
            // de un hilo si el plotter afloja un pelo.
            const primera = n === 0;
            const ultima = n === tramo.length - 1;
            const a0 = Math.PI + (primera ? (abajo ? d : -d) : 0);
            const a1 = (abajo ? 0 : 2 * Math.PI) + (ultima ? (abajo ? -d : d) : 0);
            const pts = medio(cx, cy, r, abajo, a0, a1);
            onda.push(...(n === 0 ? pts : pts.slice(1)));
          });
          // La segunda onda va al revés: arranca donde terminó la primera y la
          // cuchilla no cruza la fila en el aire.
          cuts.push(esB ? onda.reverse() : onda);
        }
      }
      i = j + 1;
    }
  }
  return cuts;
}

// Qué cortes le tocan a una grilla regular según el modo elegido. Los lugares
// que arman una grilla (crearla y re-editar su geometría) tienen que decidir
// igual, así que la regla vive acá y no copiada en cada uno.
export function cutsForGridMode(cells, {
  cutShape = 'rect', cutMarginMm = 0, linearCut = false, serpentineCut = false, overcutMm = 1,
} = {}) {
  const modo = gridCutModes({ cutShape, linearCut, serpentineCut });
  if (modo.linearCut) return cellsToLinearCuts(cells, { overcutMm });
  if (modo.serpentineCut) return cellsToSerpentineCircleCuts(cells, { cutMarginMm });
  return generateCuts(cells, { cutShape, cutMarginMm });
}

// Qué modos de corte valen con una forma: "Corte lineal" es solo para
// rectángulos y "Corte continuo (en S)" solo para círculos. En el modal de la
// grilla el tilde de la otra forma queda oculto: no puede seguir mandando
// (auditoría M7.8).
export function gridCutModes({ cutShape = 'rect', linearCut = false, serpentineCut = false } = {}) {
  const circulo = cutShape === 'circle';
  return {
    linearCut: linearCut === true && !circulo,
    serpentineCut: serpentineCut === true && circulo,
  };
}

// Radio de esquina (mm) por tamaño de rótulo escolar. Única fuente de los radios
// del CORTE redondeado (el PDF dibuja el arte a celda llena; el redondeo vive en
// el .plt). Si cambian, hay que borrar el .plt fijo para que se regenere.
export const ROUNDED_RADIUS_BY_SIZE = { grande: 3.15, intermedio: 1.57, chico: 1.47 };

// Como cellsToCuts pero con esquinas REDONDEADAS: por celda una polilínea cerrada
// (mm, top-left, clockwise igual que cellsToCuts) = 4 lados rectos + 4 arcos de
// esquina, radio según cell.size (ROUNDED_RADIUS_BY_SIZE), sampleados con
// segmentsPerCorner puntos por esquina. Pensado para la plancha de rótulos, cuyo
// layout es fijo → el corte también.
export function cellsToRoundedRectCuts(cells, { cutMarginMm = 0, cornerRadiusMm = 0, segmentsPerCorner = 8 } = {}) {
  const m = Math.max(0, Number(cutMarginMm) || 0);
  const seg = Math.max(1, Math.round(segmentsPerCorner));
  const D = Math.PI / 180;
  const polylines = [];
  for (const c of cells) {
    const x0 = c.x + m;
    const y0 = c.y + m;
    const x1 = c.x + c.w - m;
    const y1 = c.y + c.h - m;
    const w = x1 - x0;
    const h = y1 - y0;
    if (w <= 0 || h <= 0) continue;
    // Radio: si viene un cornerRadiusMm explícito (>0) manda ese (grillas /
    // cartas donde el usuario elige el redondeo); si no, cae al fijo por tamaño
    // (rótulos). Se acota a la mitad del lado más corto.
    const rWanted = Number(cornerRadiusMm) > 0
      ? Number(cornerRadiusMm)
      : (ROUNDED_RADIUS_BY_SIZE[c.size] || 0);
    const r = Math.max(0, Math.min(rWanted, w / 2, h / 2));
    const poly = [];
    if (r <= 0) {
      poly.push([x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]);
      polylines.push(poly);
      continue;
    }
    // Arco (centro cc, de aStart a aEnd) sampleado. En coords y-abajo el orden
    // top→right→bottom→left resulta clockwise, igual que cellsToCuts.
    const arc = (ccx, ccy, aStart, aEnd) => {
      for (let i = 0; i <= seg; i++) {
        const a = aStart + (aEnd - aStart) * (i / seg);
        poly.push([ccx + r * Math.cos(a), ccy + r * Math.sin(a)]);
      }
    };
    poly.push([x0 + r, y0]);                    // inicio del lado superior
    arc(x1 - r, y0 + r, -90 * D, 0);            // esquina sup-derecha
    arc(x1 - r, y1 - r, 0, 90 * D);             // esquina inf-derecha
    arc(x0 + r, y1 - r, 90 * D, 180 * D);       // esquina inf-izquierda
    arc(x0 + r, y0 + r, 180 * D, 270 * D);      // esquina sup-izquierda
    poly.push([x0 + r, y0]);                    // cierre
    polylines.push(poly);
  }
  return polylines;
}

// Dispatcher: forma 'rect' (default) usa cellsToCuts, 'circle' usa cellsToCircleCuts,
// 'rounded' usa cellsToRoundedRectCuts (radio por cell.size).
export function generateCuts(cells, { cutShape = 'rect', cutMarginMm = 0, cornerRadiusMm = 0 } = {}) {
  if (cutShape === 'circle') return cellsToCircleCuts(cells, { cutMarginMm });
  if (cutShape === 'rounded') return cellsToRoundedRectCuts(cells, { cutMarginMm, cornerRadiusMm });
  return cellsToCuts(cells, { cutMarginMm });
}

// Corte con forma POR CELDA (cada celda define su propia forma en cell.shape:
// 'circle' → círculo inscripto; cualquier otra → rectángulo). Para hojas con
// medidas/formas mezcladas (ej. "medidas múltiples" con rectángulos y círculos).
export function generateCutsPerCell(cells, { cutMarginMm = 0 } = {}) {
  const polylines = [];
  for (const c of cells) {
    const one = c.shape === 'circle'
      ? cellsToCircleCuts([c], { cutMarginMm })
      : cellsToCuts([c], { cutMarginMm });
    polylines.push(...one);
  }
  return polylines;
}

// Polilínea CERRADA con la forma de UNA pieza (el casillero), en mm. Es la MISMA
// geometría que generan los botones de "Forma corte" (Rectángulo / Círculo /
// Redondeado), así el corte por CONTORNO recortado contra ella calza exacto con
// lo que cortaría esa forma. shape 'none' (o celda inválida) → null = sin límite.
export function cellShapePoly(cell, { shape = 'rect', cutMarginMm = 0, cornerRadiusMm = 0 } = {}) {
  if (!cell || shape === 'none') return null;
  if (shape === 'circle') return cellsToCircleCuts([cell], { cutMarginMm })[0] ?? null;
  if (shape === 'rounded') {
    return cellsToRoundedRectCuts([cell], { cutMarginMm, cornerRadiusMm })[0] ?? null;
  }
  // Rectángulo: lo armamos acá explícito (cellsToCuts emite las marcas de corte,
  // no un anillo cerrado) para tener siempre un polígono válido para el clip.
  const m = Math.max(0, Number(cutMarginMm) || 0);
  const x0 = cell.x + m;
  const y0 = cell.y + m;
  const x1 = cell.x + cell.w - m;
  const y1 = cell.y + cell.h - m;
  if (x1 <= x0 || y1 <= y0) return null;
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
}

// Troquel interno (agujero) de UNA celda: un círculo chico dentro de la pieza,
// para colgar (ojal de etiqueta). Posición del centro:
//   - horizontal: centro de la celda + dxMm (dxMm>0 = hacia la derecha)
//   - vertical:   fromTopMm medido desde el BORDE SUPERIOR de la celda hacia abajo
// Devuelve la polilínea (círculo) o null si el diámetro es <= 0 o no entra.
export function troquelCutForCell(cell, { diameterMm = 0, fromTopMm = 0, dxMm = 0, segments = 48 } = {}) {
  const d = Math.max(0, Number(diameterMm) || 0);
  if (d <= 0) return null;
  const r = d / 2;
  const cx = cell.x + cell.w / 2 + (Number(dxMm) || 0);
  const cy = cell.y + (Number(fromTopMm) || 0);
  const poly = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    poly.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return poly;
}

// Cortes con TROQUEL INTERNO: por cada celda emite PRIMERO el círculo interno y
// DESPUÉS el corte externo, en ese orden, antes de pasar a la siguiente celda.
// Así el plotter corta el ojal (que necesita que la pieza siga sujeta a la hoja)
// y recién después el contorno externo que la libera. El troquel se aplica igual
// a todas las celdas. `perCellShapes` true = la forma externa la da cell.shape
// (medidas múltiples); false = la da cutShape (grilla homogénea).
export function generateCutsWithTroquel(cells, {
  cutShape = 'rect', cutMarginMm = 0, cornerRadiusMm = 0,
  troquel = null, perCellShapes = false,
} = {}) {
  const out = [];
  for (const c of cells) {
    if (troquel && troquel.enabled) {
      const hole = troquelCutForCell(c, {
        diameterMm: troquel.diameterMm,
        fromTopMm: troquel.fromTopMm,
        dxMm: troquel.dxMm,
      });
      if (hole) out.push(hole);
    }
    const shape = perCellShapes ? (c.shape === 'circle' ? 'circle' : 'rect') : cutShape;
    let outer;
    if (shape === 'circle') outer = cellsToCircleCuts([c], { cutMarginMm })[0];
    else if (shape === 'rounded') outer = cellsToRoundedRectCuts([c], { cutMarginMm, cornerRadiusMm })[0];
    else outer = cellsToCuts([c], { cutMarginMm })[0];
    if (outer) out.push(outer);
  }
  return out;
}

// Centra un conjunto de celdas dentro del area util de la hoja. Pensado para los
// "acomodar": cuando la ultima fila/columna queda incompleta, los disenos no
// quedan pegados arriba-izquierda sino centrados.
// - direction 'rows' (default): centra cada FILA (misma y) en horizontal y el
//   bloque entero en vertical. Asi una fila final con menos items queda centrada.
// - direction 'cols': centra cada COLUMNA (misma x) en vertical y el bloque en
//   horizontal.
// Muta las celdas (x/y) in place y las devuelve.
export function centerCellsInSheet(cells, {
  direction = 'rows',
  innerW,
  innerH,
  marginX = 0,
  marginY = 0,
  bottomReserveMm = 0,
  tol = 0.01,
} = {}) {
  if (!Array.isArray(cells) || cells.length === 0) return cells;

  // Franja reservada al pie: reduce el alto efectivo del centrado vertical.
  // Con reserve=0 es idéntico al comportamiento histórico.
  const reserve = Math.max(0, Number(bottomReserveMm) || 0);
  const effInnerH = innerH - reserve;

  const groupBy = (getKey) => {
    const groups = [];
    for (const c of cells) {
      const k = getKey(c);
      let g = groups.find((gr) => Math.abs(gr.key - k) < tol);
      if (!g) { g = { key: k, items: [] }; groups.push(g); }
      g.items.push(c);
    }
    return groups;
  };

  if (direction === 'cols') {
    for (const g of groupBy((c) => c.x)) {
      const minY = Math.min(...g.items.map((c) => c.y));
      const maxY = Math.max(...g.items.map((c) => c.y + c.h));
      const dy = marginY + (effInnerH - (maxY - minY)) / 2 - minY;
      for (const c of g.items) c.y += dy;
    }
    const minX = Math.min(...cells.map((c) => c.x));
    const maxX = Math.max(...cells.map((c) => c.x + c.w));
    const dx = marginX + (innerW - (maxX - minX)) / 2 - minX;
    for (const c of cells) c.x += dx;
  } else {
    for (const g of groupBy((c) => c.y)) {
      const minX = Math.min(...g.items.map((c) => c.x));
      const maxX = Math.max(...g.items.map((c) => c.x + c.w));
      const dx = marginX + (innerW - (maxX - minX)) / 2 - minX;
      for (const c of g.items) c.x += dx;
    }
    const minY = Math.min(...cells.map((c) => c.y));
    const maxY = Math.max(...cells.map((c) => c.y + c.h));
    const dy = marginY + (effInnerH - (maxY - minY)) / 2 - minY;
    for (const c of cells) c.y += dy;
  }
  return cells;
}

// Presets de hoja built-in (vienen con la app, no se pueden borrar ni editar).
// Los presets custom del usuario se cargan desde el store y se mergean en la UI.
export const BUILTIN_PAPER_PRESETS = [
  { id: 'a4', label: 'A4 (210×297)', w: 210, h: 297, builtin: true },
  { id: 'a3', label: 'A3 (297×420)', w: 297, h: 420, builtin: true },
  { id: 'a4l', label: 'A4 horizontal (297×210)', w: 297, h: 210, builtin: true },
  { id: 'a3l', label: 'A3 horizontal (420×297)', w: 420, h: 297, builtin: true },
];

// Alias retro-compat: codigo viejo que importe PAPER_PRESETS sigue funcionando
// con solo los presets built-in (el modal nuevo recibe la lista mergeada como prop).
export const PAPER_PRESETS = BUILTIN_PAPER_PRESETS;
