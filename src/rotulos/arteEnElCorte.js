// Dónde cae el arte de un rótulo respecto del corte. Lo usan el PDF, la pestaña y
// la ventana de planchas, para que las tres muestren lo mismo.

// Sangrado del arte: el arte se imprime 1 mm MÁS GRANDE que el corte por cada
// lado (grande 62×42, interm 42×22, chico 42×9) y el corte queda adentro. Así
// la tolerancia normal de registro del plotter cae siempre sobre color y no se
// ve borde blanco / corte corrido (es lo que hace el flujo histórico de Corel).
export const BLEED_MM = 1;

export function centerCoverRect(iw, ih, cellW, cellH) {
  const cellAr = cellW / cellH;
  const imgAr = iw / ih;
  let cw;
  let ch;
  if (imgAr > cellAr) { ch = ih; cw = ih * cellAr; } else { cw = iw; ch = iw / cellAr; }
  return { x: (iw - cw) / 2, y: (ih - ch) / 2, w: cw, h: ch };
}

// Qué parte del arte queda DENTRO del corte (en píxeles del arte): el PDF lo pone
// con su demasía y el corte se come 1 mm por lado. Lo que se muestra en pantalla
// recorta lo mismo, para que se vea como sale.
export function arteDentroDelCorte(iw, ih, cutW, cutH) {
  const r = centerCoverRect(iw, ih, cutW + 2 * BLEED_MM, cutH + 2 * BLEED_MM);
  const pxPorMm = r.w / (cutW + 2 * BLEED_MM);
  return { x: r.x + BLEED_MM * pxPorMm, y: r.y + BLEED_MM * pxPorMm, w: cutW * pxPorMm, h: cutH * pxPorMm };
}
