// Vista previa con "Tamaño de hoja" (customPaper) distinto a la plantilla.
//
// Misma cuenta que la impresión (exportPdf): el diseño queda a su tamaño
// exacto y CENTRADO en el papel real, offset = (papel − plantilla) / 2. Las
// marcas que dibuja la app y el QR van contra el papel; los cortes viajan con
// el diseño (cutForPaper los corre lo mismo que el centrado).
//
// Devuelve todo en mm:
//   paperWmm / paperHmm   medidas del papel (= plantilla si no hay otro)
//   paperOffXmm / Ymm     dónde cae el diseño adentro del papel (puede ser < 0
//                         si el papel es más chico: el diseño se sale)
//   boxWmm / boxHmm       caja que abarca papel + diseño (para el encaje)
//   paperXmm / paperYmm   dónde va el papel dentro de esa caja
//   tplXmm / tplYmm       dónde va el diseño dentro de esa caja
//   hasPaper              el papel difiere de la plantilla (más de 0,05 mm)
export function paperLayout(template, paper) {
  const W = Number(template?.pageWidthMm) || 0;
  const H = Number(template?.pageHeightMm) || 0;
  const pw = Number(paper?.widthMm);
  const ph = Number(paper?.heightMm);
  const paperWmm = pw > 0 ? pw : W;
  const paperHmm = ph > 0 ? ph : H;
  const hasPaper = Math.abs(paperWmm - W) > 0.05 || Math.abs(paperHmm - H) > 0.05;
  const paperOffXmm = (paperWmm - W) / 2;
  const paperOffYmm = (paperHmm - H) / 2;
  const boxWmm = Math.max(paperWmm, W);
  const boxHmm = Math.max(paperHmm, H);
  return {
    paperWmm,
    paperHmm,
    paperOffXmm,
    paperOffYmm,
    boxWmm,
    boxHmm,
    paperXmm: (boxWmm - paperWmm) / 2,
    paperYmm: (boxHmm - paperHmm) / 2,
    tplXmm: (boxWmm - W) / 2,
    tplYmm: (boxHmm - H) / 2,
    hasPaper,
  };
}
