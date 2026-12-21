// Metodos de extension de imagen para agregar sangrado/bleed antes de imprimir.
//
// Todas las funciones reciben:
//   dataUrl       — imagen fuente (PNG o JPEG dataUrl).
//   srcSizeMm     — { w, h } tamano fisico que el usuario declara que tiene la imagen.
//   targetSizeMm  — { w, h } tamano fisico al que se quiere llevar.
//   options       — especifico por metodo.
//
// Todas devuelven { dataUrl, width, height, sizeMm }.
//
// Diseno comun:
// - Se respeta el aspect del bitmap. Si el aspect declarado (srcSizeMm) no coincide
//   con el aspect del archivo, la imagen NO se distorsiona: se usa la densidad mas
//   alta de pxPerMm y la imagen queda centrada con gaps que el metodo de bleed
//   rellena segun su logica.
// - La UNICA forma de deformar es pedirlo a proposito con `stretch` (ver
//   extendWithMethod): la imagen se estira ANTES de entrar al metodo, y de ahi
//   en mas todo sigue igual, con esa imagen ya estirada como "el archivo".
// - Salida en PNG para preservar el snap-a-blanco-puro de normalizeImageToSrgb
//   (igual que el resto del pipeline).

function loadImage(dataUrl) {
  // Ya es una imagen lista para dibujar (la que arma stretchSource): va tal cual.
  if (dataUrl && typeof dataUrl !== 'string') return Promise.resolve(dataUrl);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la imagen.'));
    img.src = dataUrl;
  });
}

// Capa fina sobre HTMLImageElement: calcula canvas final + posicion donde
// dibujar la imagen sin distorsion. drawW/drawH son los pixeles reales con
// los que se va a dibujar; pxPerMm es la densidad efectiva.
//
// Si la imagen es mas CHICA que el target: la imagen queda centrada con
// drawX/drawY > 0 (gap para el bleed).
// Si la imagen es mas GRANDE que el target: se escala hacia abajo (preserva
// aspect) para que entre adentro del target. drawW/drawH < sw/sh; el bleed
// rellena el espacio restante igual que en el caso chico.
//
// overflow = true: NO se achica para que entre. La imagen se dibuja a su tamano
// declarado aunque se pase del target; lo que sobra queda fuera del canvas (se
// recorta) y el bleed rellena solo los lados donde no llega. Lo usa "Encoger /
// agrandar" cuando el contenido va a mas del 100%.
function computeLayout(img, srcSizeMm, targetSizeMm, offsetMm, overflow = false) {
  const sw = img.naturalWidth;
  const sh = img.naturalHeight;
  if (!Number.isFinite(srcSizeMm?.w) || !Number.isFinite(srcSizeMm?.h)
      || srcSizeMm.w <= 0 || srcSizeMm.h <= 0) {
    throw new Error('srcSizeMm invalido.');
  }
  if (!Number.isFinite(targetSizeMm?.w) || !Number.isFinite(targetSizeMm?.h)
      || targetSizeMm.w <= 0 || targetSizeMm.h <= 0) {
    throw new Error('targetSizeMm invalido.');
  }
  // Densidad base del archivo: max() entre las dos posibles para no perder
  // calidad cuando el aspect declarado y el del archivo difieren.
  const pxPerMmBase = Math.max(sw / srcSizeMm.w, sh / srcSizeMm.h);
  // Si la imagen declarada excede el target en alguno de los dos lados,
  // escalamos el tamano efectivo para que entre. fitScale <= 1.
  const fitScale = overflow ? 1 : Math.min(
    1,
    targetSizeMm.w / srcSizeMm.w,
    targetSizeMm.h / srcSizeMm.h,
  );
  // Subir pxPerMm cuando hay que fittear hace que el mismo bitmap ocupe
  // menos mm fisicos en el canvas, sin tocar drawW/drawH (= sw/sh). Asi
  // la matematica de 9-slice (que mapea pixels src a pixels dst) sigue
  // funcionando 1:1.
  const pxPerMm = pxPerMmBase / fitScale;
  const canvasW = Math.max(1, Math.round(targetSizeMm.w * pxPerMm));
  const canvasH = Math.max(1, Math.round(targetSizeMm.h * pxPerMm));
  const drawW = sw;
  const drawH = sh;
  // Offset opcional en mm para reposicionar la imagen dentro del target
  // (centrarla visualmente cuando viene descentrada de fabrica). El bleed
  // de cada metodo (mirror/replicate/color) rellena el espacio que queda
  // libre alrededor de la imagen desplazada.
  const offXmm = Number.isFinite(offsetMm?.x) ? offsetMm.x : 0;
  const offYmm = Number.isFinite(offsetMm?.y) ? offsetMm.y : 0;
  const drawX = Math.round((canvasW - drawW) / 2 + offXmm * pxPerMm);
  const drawY = Math.round((canvasH - drawH) / 2 + offYmm * pxPerMm);
  return { sw, sh, pxPerMm, canvasW, canvasH, drawW, drawH, drawX, drawY, fitScale };
}

// PURO: tamaño en píxeles de la imagen estirada. `stretch` = proporción nueva /
// proporción del archivo (1 = igual; 1,1 = 10 % más ancha; 0,9 = más alta). Se
// agranda el lado que crece y el otro queda igual, así ningún lado pierde
// definición. Si el resultado es enorme se achica parejo hasta maxPixels.
export function stretchedPixelSize(sw, sh, stretch, maxPixels = 40e6) {
  const k = Number(stretch);
  if (!(sw > 0) || !(sh > 0) || !Number.isFinite(k) || k <= 0) return { w: sw, h: sh };
  let w = k >= 1 ? sw * k : sw;
  let h = k >= 1 ? sh : sh / k;
  if (w * h > maxPixels) {
    const f = Math.sqrt(maxPixels / (w * h));
    w *= f;
    h *= f;
  }
  return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
}

// La imagen ya estirada, lista para pasarle a cualquier método en lugar del
// dataUrl (loadImage la deja pasar). Es un canvas con naturalWidth/Height
// anotados, que es lo único que los métodos le preguntan a la imagen.
async function stretchSource(dataUrl, stretch) {
  const img = await loadImage(dataUrl);
  const { w, h } = stretchedPixelSize(img.naturalWidth, img.naturalHeight, stretch);
  const { canvas, ctx } = makeCanvas(w, h);
  ctx.drawImage(img, 0, 0, w, h);
  canvas.naturalWidth = w;
  canvas.naturalHeight = h;
  return canvas;
}

function makeCanvas(canvasW, canvasH) {
  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  // Suavizado de alta calidad cuando hay que escalar (downsample/upsample).
  // Default Chromium = 'low' (bilineal) -> borroso. 'high' usa un filtro mejor
  // (tipo lanczos/bicubico) y produce imagenes nitidas.
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

function output(canvas, targetSizeMm) {
  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: canvas.width,
    height: canvas.height,
    sizeMm: { w: targetSizeMm.w, h: targetSizeMm.h },
  };
}

// ----------------------------------------------------------------------------
// 1) Mirror — refleja los bordes de la imagen hacia afuera.
//
// Estrategia: dibuja la imagen 9 veces (centro + 4 lados + 4 esquinas) con los
// flips apropiados; los excesos quedan fuera del canvas y se clippean. Es el
// metodo mas robusto para fondos con textura natural.
// ----------------------------------------------------------------------------
export async function extendMirror(dataUrl, srcSizeMm, targetSizeMm, { offsetMm, overflow } = {}) {
  const img = await loadImage(dataUrl);
  const { canvasW, canvasH, drawW, drawH, drawX, drawY } =
    computeLayout(img, srcSizeMm, targetSizeMm, offsetMm, overflow);
  const { canvas, ctx } = makeCanvas(canvasW, canvasH);

  // sx/sy: -1 = flip en ese eje, 1 = identidad.
  const tiles = [
    { dx: drawX - drawW, dy: drawY - drawH, sx: -1, sy: -1 }, // TL
    { dx: drawX,         dy: drawY - drawH, sx:  1, sy: -1 }, // T
    { dx: drawX + drawW, dy: drawY - drawH, sx: -1, sy: -1 }, // TR
    { dx: drawX - drawW, dy: drawY,         sx: -1, sy:  1 }, // L
    { dx: drawX + drawW, dy: drawY,         sx: -1, sy:  1 }, // R
    { dx: drawX - drawW, dy: drawY + drawH, sx: -1, sy: -1 }, // BL
    { dx: drawX,         dy: drawY + drawH, sx:  1, sy: -1 }, // B
    { dx: drawX + drawW, dy: drawY + drawH, sx: -1, sy: -1 }, // BR
  ];
  for (const t of tiles) {
    ctx.save();
    // Traslada al centro de la celda destino, escala con sx/sy, dibuja centrado.
    ctx.translate(t.dx + drawW / 2, t.dy + drawH / 2);
    ctx.scale(t.sx, t.sy);
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }
  // Centro (sin transform).
  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  return output(canvas, targetSizeMm);
}

// ----------------------------------------------------------------------------
// 2) Edge replicate ancho — toma una franja de stripPx pixeles del borde y la
// estira perpendicular para rellenar el bleed. Mejor que el de 1 px porque
// preserva variacion local del color/textura.
// ----------------------------------------------------------------------------
export async function extendEdgeReplicate(
  dataUrl, srcSizeMm, targetSizeMm, { stripPx = 8, offsetMm, overflow } = {},
) {
  const img = await loadImage(dataUrl);
  const { sw, sh, canvasW, canvasH, drawW, drawH, drawX, drawY } =
    computeLayout(img, srcSizeMm, targetSizeMm, offsetMm, overflow);
  const { canvas, ctx } = makeCanvas(canvasW, canvasH);

  const strip = Math.max(1, Math.min(stripPx, Math.floor(Math.min(sw, sh) / 2)));
  const rightGap = canvasW - (drawX + drawW);
  const bottomGap = canvasH - (drawY + drawH);

  // Strips de borde (estirados hacia afuera).
  if (drawY > 0) {
    // Top: source = img(0,0,sw,strip), dest = (drawX, 0, drawW, drawY)
    ctx.drawImage(img, 0, 0, sw, strip, drawX, 0, drawW, drawY);
  }
  if (bottomGap > 0) {
    ctx.drawImage(img, 0, sh - strip, sw, strip, drawX, drawY + drawH, drawW, bottomGap);
  }
  if (drawX > 0) {
    ctx.drawImage(img, 0, 0, strip, sh, 0, drawY, drawX, drawH);
  }
  if (rightGap > 0) {
    ctx.drawImage(img, sw - strip, 0, strip, sh, drawX + drawW, drawY, rightGap, drawH);
  }
  // Esquinas: tile de strip x strip estirado.
  if (drawX > 0 && drawY > 0) {
    ctx.drawImage(img, 0, 0, strip, strip, 0, 0, drawX, drawY);
  }
  if (rightGap > 0 && drawY > 0) {
    ctx.drawImage(img, sw - strip, 0, strip, strip, drawX + drawW, 0, rightGap, drawY);
  }
  if (drawX > 0 && bottomGap > 0) {
    ctx.drawImage(img, 0, sh - strip, strip, strip, 0, drawY + drawH, drawX, bottomGap);
  }
  if (rightGap > 0 && bottomGap > 0) {
    ctx.drawImage(img, sw - strip, sh - strip, strip, strip,
      drawX + drawW, drawY + drawH, rightGap, bottomGap);
  }
  // Centro.
  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  return output(canvas, targetSizeMm);
}

// ----------------------------------------------------------------------------
// 3) Color solido — pinta el canvas con un color y dibuja la imagen centrada
// arriba. color es un hex string '#rrggbb' o cualquier valor valido CSS.
// ----------------------------------------------------------------------------
export async function extendSolidColor(
  dataUrl, srcSizeMm, targetSizeMm, { color = '#ffffff', offsetMm, overflow } = {},
) {
  const img = await loadImage(dataUrl);
  const { canvasW, canvasH, drawW, drawH, drawX, drawY } =
    computeLayout(img, srcSizeMm, targetSizeMm, offsetMm, overflow);
  const { canvas, ctx } = makeCanvas(canvasW, canvasH);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvasW, canvasH);
  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  return output(canvas, targetSizeMm);
}

// Helper para pipeta: lee el color de un pixel en la imagen (en coordenadas
// del dataUrl original). Devuelve '#rrggbb'.
export async function sampleColorAt(dataUrl, px, py) {
  const img = await loadImage(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const x = Math.max(0, Math.min(canvas.width - 1, Math.round(px)));
  const y = Math.max(0, Math.min(canvas.height - 1, Math.round(py)));
  const [r, g, b] = ctx.getImageData(x, y, 1, 1).data;
  const hex = (n) => n.toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

// ----------------------------------------------------------------------------
// 4) 9-slice — el rect central queda 1:1 (sin distorsion), los 8 sectores
// externos se estiran a sus zonas correspondientes en el target.
//
// centerRectMm = { x, y, w, h } en mm relativos al area srcSizeMm (origen
// top-left = esquina superior-izquierda de la imagen declarada).
//
// Bueno para tarjetas con marco/borde decorativo: el contenido central NO se
// deforma, solo se estira el marco.
// ----------------------------------------------------------------------------
export async function extendNineSlice(
  dataUrl, srcSizeMm, targetSizeMm, { centerRectMm } = {},
) {
  if (!centerRectMm) {
    throw new Error('extendNineSlice requiere centerRectMm.');
  }
  const img = await loadImage(dataUrl);
  const { sw, sh, pxPerMm, canvasW, canvasH, drawW, drawH, drawX, drawY } =
    computeLayout(img, srcSizeMm, targetSizeMm);
  const { canvas, ctx } = makeCanvas(canvasW, canvasH);

  // Center rect en pixeles del archivo. Coordenadas del centerRectMm son
  // relativas a srcSizeMm; las mapeamos al espacio de drawW/drawH centrado
  // sobre el canvas.
  // El factor mm->px del archivo es sw / srcSizeMm.w (o equivalente en H).
  // Como respetamos aspect, hay un pxPerMm unico, pero el centerRect viene en
  // coordenadas declaradas, asi que usamos sw/srcSizeMm.w para x y sh/srcSizeMm.h
  // para y (puede haber diferencia minima si aspect declarado != aspect real).
  const fx = sw / srcSizeMm.w;
  const fy = sh / srcSizeMm.h;
  // Source rect (en pixels del archivo).
  let srcCx = Math.round(centerRectMm.x * fx);
  let srcCy = Math.round(centerRectMm.y * fy);
  let srcCw = Math.round(centerRectMm.w * fx);
  let srcCh = Math.round(centerRectMm.h * fy);
  srcCx = Math.max(0, Math.min(sw - 1, srcCx));
  srcCy = Math.max(0, Math.min(sh - 1, srcCy));
  srcCw = Math.max(1, Math.min(sw - srcCx, srcCw));
  srcCh = Math.max(1, Math.min(sh - srcCy, srcCh));

  // Destination center rect en el canvas. Mantiene el tamano pixel del source
  // (1:1, sin escalar). Lo centramos relativo al centro del rect del source.
  // El centro del source (en su area declarada) cae en (centerRectMm.x + w/2,
  // centerRectMm.y + h/2) sobre srcSizeMm. Para mantener consistencia con la
  // imagen centrada, hacemos que el centro del dst rect caiga en el centro del
  // canvas trasladado igual.
  // Para simplificar y mantener el centro del rect del centro: ponemos el
  // dst center rect a la misma posicion logica que en el source, pero en el
  // espacio del target. El sector central NO escala, asi que dst dims = src dims.
  const dstCx = drawX + srcCx;
  const dstCy = drawY + srcCy;
  const dstCw = srcCw;
  const dstCh = srcCh;

  // Source: 9 sectores (left/center/right por cols; top/middle/bottom por rows).
  const sLeftW = srcCx;
  const sCentW = srcCw;
  const sRightW = sw - (srcCx + srcCw);
  const sTopH = srcCy;
  const sMidH = srcCh;
  const sBotH = sh - (srcCy + srcCh);

  // Destination: cada lado/esquina cubre el espacio entre dstCx/dstCy y los
  // bordes del canvas.
  const dLeftW = dstCx;
  const dCentW = dstCw;
  const dRightW = canvasW - (dstCx + dstCw);
  const dTopH = dstCy;
  const dMidH = dstCh;
  const dBotH = canvasH - (dstCy + dstCh);

  // 9 drawImage calls. Saltea los sectores degenerados.
  const draw = (sx, sy, sw_, sh_, dx, dy, dw, dh) => {
    if (sw_ <= 0 || sh_ <= 0 || dw <= 0 || dh <= 0) return;
    ctx.drawImage(img, sx, sy, sw_, sh_, dx, dy, dw, dh);
  };
  // Row 1 (top).
  draw(0,                  0,             sLeftW,  sTopH, 0,                  0,             dLeftW,  dTopH);
  draw(srcCx,              0,             sCentW,  sTopH, dstCx,              0,             dCentW,  dTopH);
  draw(srcCx + srcCw,      0,             sRightW, sTopH, dstCx + dstCw,      0,             dRightW, dTopH);
  // Row 2 (middle).
  draw(0,                  srcCy,         sLeftW,  sMidH, 0,                  dstCy,         dLeftW,  dMidH);
  draw(srcCx,              srcCy,         sCentW,  sMidH, dstCx,              dstCy,         dCentW,  dMidH);
  draw(srcCx + srcCw,      srcCy,         sRightW, sMidH, dstCx + dstCw,      dstCy,         dRightW, dMidH);
  // Row 3 (bottom).
  draw(0,                  srcCy + srcCh, sLeftW,  sBotH, 0,                  dstCy + dstCh, dLeftW,  dBotH);
  draw(srcCx,              srcCy + srcCh, sCentW,  sBotH, dstCx,              dstCy + dstCh, dCentW,  dBotH);
  draw(srcCx + srcCw,      srcCy + srcCh, sRightW, sBotH, dstCx + dstCw,      dstCy + dstCh, dRightW, dBotH);

  return output(canvas, targetSizeMm);
}

// ----------------------------------------------------------------------------
// 5) Shrink + bleed — encoge el contenido para que entre dentro de un area
// "interior" del target (tipicamente la zona segura o el corte), y rellena
// el espacio entre el contenido encogido y el borde del target con un metodo
// de bleed elegido (mirror / edge replicate / color).
//
// options:
//   shrinkPercent: 10–300 → que % del target ocupa el contenido (default 90).
//                  100 = entra justo (toca dos lados, sin recortar nada).
//                  Menos de 100 = se achica y el bleed rellena alrededor.
//                  MAS de 100 = se agranda: lo que se pasa del target se
//                  recorta, y el bleed rellena solo donde todavia no llega.
//                  Es el punto intermedio entre "encoger" y "recortar (zoom)",
//                  que arranca recien cuando la imagen ya tapa todo.
//   fillMode: 'mirror' | 'replicate' | 'color' (default 'mirror').
//   fillOptions: opciones especificas del fillMode (color, stripPx).
// ----------------------------------------------------------------------------
export const SHRINK_PERCENT_MIN = 10;
export const SHRINK_PERCENT_MAX = 300;

// PURO: tamano en mm que ocupa el contenido para un % dado, manteniendo el
// aspect del archivo. Con 100 entra justo en el target; con mas, se pasa.
// 9-slice no admite pasarse (estira el marco para llegar siempre al borde).
export function shrinkContentSizeMm(aspect, targetSizeMm, shrinkPercent, fillMode) {
  const tope = fillMode === 'nineSlice' ? 100 : SHRINK_PERCENT_MAX;
  const n = Number(shrinkPercent);
  const pct = Math.max(SHRINK_PERCENT_MIN, Math.min(tope, Number.isFinite(n) ? n : 90)) / 100;
  const fitWmm = targetSizeMm.w * pct;
  const fitHmm = targetSizeMm.h * pct;
  let w = fitWmm;
  let h = fitWmm / aspect;
  if (h > fitHmm) {
    h = fitHmm;
    w = fitHmm * aspect;
  }
  return { w, h, pct };
}

// PURO: el % a partir del cual el contenido tapa TODO el target (ya no queda
// nada para rellenar). Siempre >= 100. Es donde arranca "Recortar (zoom)".
export function coverShrinkPercent(aspect, targetSizeMm) {
  const t = targetSizeMm.w / targetSizeMm.h;
  if (!(aspect > 0) || !(t > 0)) return 100;
  return Math.max(t / aspect, aspect / t) * 100;
}

export async function extendShrinkAndBleed(
  dataUrl, srcSizeMm, targetSizeMm,
  { shrinkPercent = 90, fillMode = 'mirror', fillOptions = {}, offsetMm } = {},
) {
  const img = await loadImage(dataUrl);
  const sw = img.naturalWidth;
  const sh = img.naturalHeight;

  // Calcular tamano del contenido en mm, manteniendo aspect del file.
  const { w: contentWmm, h: contentHmm, pct } =
    shrinkContentSizeMm(sw / sh, targetSizeMm, shrinkPercent, fillMode);
  // Mas del 100%: el contenido se pasa del target y se recorta (no se achica
  // para que entre). Con 100 o menos queda exactamente como antes.
  const overflow = pct > 1;

  // Trick: el archivo de imagen (sw x sh pixels) representa la "version
  // encogida" a contentMm. No hace falta rasterizar nada — solo redeclarar
  // su srcSizeMm a contentMm y dejar que el metodo de bleed haga su trabajo.
  // pxPerMm de la salida = sw/contentWmm = sh/contentHmm (siempre iguales
  // porque contentMm respeta el aspect del file). Asi el bitmap original se
  // usa a su resolucion completa, sin perder calidad.
  const newSrcMm = { w: contentWmm, h: contentHmm };
  const fillOpts = { ...fillOptions, offsetMm, overflow };
  switch (fillMode) {
    case 'replicate':
      return extendEdgeReplicate(dataUrl, newSrcMm, targetSizeMm, fillOpts);
    case 'color':
      return extendSolidColor(dataUrl, newSrcMm, targetSizeMm, fillOpts);
    case 'nineSlice': {
      const centerRectMm = fillOptions.centerRectMm ?? {
        x: contentWmm * 0.2,
        y: contentHmm * 0.2,
        w: contentWmm * 0.6,
        h: contentHmm * 0.6,
      };
      return extendNineSlice(dataUrl, newSrcMm, targetSizeMm, { centerRectMm });
    }
    case 'edgeGrow':
      // "Ampliar bordes": estira el borde real (opaco más cercano) hacia afuera.
      // Es el único relleno que anda con recortes de forma libre / transparencia,
      // ahora también combinable con el encogido. fillOptions.fillMode define el
      // sub-estilo (stretch/replicate/mirror/color).
      return extendEdgeGrow(dataUrl, newSrcMm, targetSizeMm, fillOpts);
    case 'mirror':
    default:
      return extendMirror(dataUrl, newSrcMm, targetSizeMm, { offsetMm, overflow });
  }
}

// ----------------------------------------------------------------------------
// 6) Crop — agranda la imagen mas alla del target y recorta lo que sobra.
//
// Util para logos con bordes blancos que querias "comerte": el contenido cae
// adentro del corte y los bordes se van fuera de la celda (se pierden al
// imprimir/cortar). cropPercent = 0 hace cover-fit (igual que background-size:
// cover). cropPercent > 0 escala extra hacia adentro.
// ----------------------------------------------------------------------------
export async function extendCrop(
  dataUrl, srcSizeMm, targetSizeMm, { cropPercent = 0, offsetMm } = {},
) {
  const img = await loadImage(dataUrl);
  const sw = img.naturalWidth;
  const sh = img.naturalHeight;
  // Resolucion del canvas: la maxima densidad pxPerMm del archivo, para no
  // perder calidad cuando los aspect declarados difieren.
  const pxPerMm = Math.max(sw / srcSizeMm.w, sh / srcSizeMm.h);
  const canvasW = Math.max(1, Math.round(targetSizeMm.w * pxPerMm));
  const canvasH = Math.max(1, Math.round(targetSizeMm.h * pxPerMm));
  const { canvas, ctx } = makeCanvas(canvasW, canvasH);
  // Cover-fit (escala minima que llena ambos lados) + extra zoom del recorte.
  const zoom = 1 + Math.max(0, cropPercent) / 100;
  const coverScale = Math.max(canvasW / sw, canvasH / sh);
  const drawScale = coverScale * zoom;
  const drawW = sw * drawScale;
  const drawH = sh * drawScale;
  const offXmm = Number.isFinite(offsetMm?.x) ? offsetMm.x : 0;
  const offYmm = Number.isFinite(offsetMm?.y) ? offsetMm.y : 0;
  const drawX = (canvasW - drawW) / 2 + offXmm * pxPerMm;
  const drawY = (canvasH - drawH) / 2 + offYmm * pxPerMm;
  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  return output(canvas, targetSizeMm);
}

// ----------------------------------------------------------------------------
// 7) Radial — para stickers REDONDOS. Rellena lo transparente estirando hacia
// afuera, por angulo, el color del anillo exterior del diseno. El centro opaco
// queda intacto; solo se llena el vacio de afuera (las esquinas que dejo el
// recorte circular, y/o el gap si el target es mas grande que la imagen). Asi el
// diseno "sangra" mas alla del corte circular: si el plotter se desfasa, el
// corte cae sobre el color del borde y no sobre blanco. NO mete el corte para
// adentro ni achica el diseno (ideal cuando el contenido llega justo al borde).
// ----------------------------------------------------------------------------
// radialStyle define COMO se llena la zona transparente de afuera del circulo:
//   'stretch'   — estira el color del anillo del borde hacia afuera (constante).
//                 stripPx = que tan adentro se muestrea el anillo (mas suave).
//   'replicate' — repite hacia afuera una franja de stripPx del borde (textura).
//   'mirror'    — refleja el diseno del borde hacia afuera (espejo radial).
//   'color'     — rellena con un color solido elegido.
function hexToRgbTriplet(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return [255, 255, 255];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export async function extendRadial(
  dataUrl, srcSizeMm, targetSizeMm,
  { offsetMm, radialStyle = 'stretch', stripPx = 8, color = '#ffffff' } = {},
) {
  const img = await loadImage(dataUrl);
  const { canvasW, canvasH, drawW, drawH, drawX, drawY } =
    computeLayout(img, srcSizeMm, targetSizeMm, offsetMm);
  const { canvas, ctx } = makeCanvas(canvasW, canvasH);
  ctx.drawImage(img, drawX, drawY, drawW, drawH);

  const id = ctx.getImageData(0, 0, canvasW, canvasH);
  const d = id.data;
  // Centro del diseno (la imagen ya quedo centrada con su offset).
  const cx = drawX + drawW / 2;
  const cy = drawY + drawH / 2;
  const TWO_PI = Math.PI * 2;
  const BUCKETS = 1440; // ~0.25° por bucket
  const strip = Math.max(1, Math.round(stripPx));
  const [cr, cg, cb] = hexToRgbTriplet(color);

  // 1) Radio opaco maximo por angulo (el borde exterior del diseno).
  const edgeR = new Float32Array(BUCKETS);
  for (let y = 0; y < canvasH; y++) {
    for (let x = 0; x < canvasW; x++) {
      if (d[(y * canvasW + x) * 4 + 3] <= 128) continue; // transparente
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      let b = Math.floor(((Math.atan2(dy, dx) + Math.PI) / TWO_PI) * BUCKETS);
      if (b < 0) b = 0; else if (b >= BUCKETS) b = BUCKETS - 1;
      if (dist > edgeR[b]) edgeR[b] = dist;
    }
  }
  // 2) Rellenar cada pixel transparente segun el estilo elegido.
  for (let y = 0; y < canvasH; y++) {
    for (let x = 0; x < canvasW; x++) {
      const idx = (y * canvasW + x) * 4;
      if (d[idx + 3] >= 200) continue; // ya opaco: no tocar el diseno
      if (radialStyle === 'color') {
        d[idx] = cr; d[idx + 1] = cg; d[idx + 2] = cb; d[idx + 3] = 255;
        continue;
      }
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const ang = Math.atan2(dy, dx);
      let b = Math.floor(((ang + Math.PI) / TWO_PI) * BUCKETS);
      if (b < 0) b = 0; else if (b >= BUCKETS) b = BUCKETS - 1;
      const R = edgeR[b];
      if (R < 2) continue; // no hay opaco en esa direccion
      const out = dist > R ? dist - R : 0; // cuanto cae afuera del borde
      let srcR;
      if (radialStyle === 'replicate') {
        srcR = R - 1 - (out % strip); // repite la franja del borde hacia afuera
      } else if (radialStyle === 'mirror') {
        srcR = R - out; // refleja el diseno a traves del borde
        if (srcR < 1) srcR = 1;
      } else {
        // 'stretch' (default): estira el color del anillo (a stripPx de adentro).
        srcR = R - Math.min(strip, R - 1);
      }
      let sx = Math.round(cx + Math.cos(ang) * srcR);
      let sy = Math.round(cy + Math.sin(ang) * srcR);
      if (sx < 0) sx = 0; else if (sx >= canvasW) sx = canvasW - 1;
      if (sy < 0) sy = 0; else if (sy >= canvasH) sy = canvasH - 1;
      const sIdx = (sy * canvasW + sx) * 4;
      d[idx] = d[sIdx];
      d[idx + 1] = d[sIdx + 1];
      d[idx + 2] = d[sIdx + 2];
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(id, 0, 0);
  return output(canvas, targetSizeMm);
}

// Ampliar bordes de un recorte de FORMA LIBRE (o cualquier imagen con
// transparencia): rellena TODO lo transparente tomando como referencia el pixel
// opaco MÁS CERCANO. A diferencia de 'radial' (que tira rayos desde el centro y
// solo sirve para formas redondas/convexas), esto anda con contornos arbitrarios
// y cóncavos. NO mueve ni achica el diseño. Mismos estilos que 'radial':
//   'stretch'   — estira el color del borde hacia afuera (default).
//   'replicate' — repite una franja de `stripPx` del borde hacia afuera (textura).
//   'mirror'    — refleja el diseño a través del borde (espejo).
//   'color'     — color sólido elegido.
export async function extendEdgeGrow(
  dataUrl, srcSizeMm, targetSizeMm,
  { offsetMm, fillMode = 'stretch', color = '#ffffff', stripPx = 8, overflow } = {},
) {
  const img = await loadImage(dataUrl);
  const { canvasW, canvasH, drawW, drawH, drawX, drawY } =
    computeLayout(img, srcSizeMm, targetSizeMm, offsetMm, overflow);
  const { canvas, ctx } = makeCanvas(canvasW, canvasH);
  ctx.drawImage(img, drawX, drawY, drawW, drawH);

  const W = canvasW, H = canvasH, N = W * H;
  const id = ctx.getImageData(0, 0, W, H);
  const d = id.data;
  const OPAQUE = 200; // umbral alpha: >= es "diseño", el resto se rellena

  if (fillMode === 'color') {
    const [cr, cg, cb] = hexToRgbTriplet(color);
    for (let i = 0; i < N; i++) {
      if (d[i * 4 + 3] >= OPAQUE) continue;
      d[i * 4] = cr; d[i * 4 + 1] = cg; d[i * 4 + 2] = cb; d[i * 4 + 3] = 255;
    }
    ctx.putImageData(id, 0, 0);
    return output(canvas, targetSizeMm);
  }

  if (fillMode === 'stretch') {
    // Cada pixel transparente toma el color del opaco más cercano.
    growEdgesToTransparent(d, W, H, OPAQUE);
    ctx.putImageData(id, 0, 0);
    return output(canvas, targetSizeMm);
  }

  // 'replicate' | 'mirror': con el campo de "opaco más cercano" (seed) sabemos,
  // para cada pixel transparente, hacia dónde está el borde y a qué distancia
  // (`out`). Muestreamos HACIA ADENTRO desde el borde: replicate repite una
  // franja de `strip`, mirror refleja el diseño a través del borde.
  const { seedX, seedY } = nearestOpaqueSeeds(d, W, H, OPAQUE);
  const strip = Math.max(1, Math.round(stripPx));
  for (let i = 0; i < N; i++) {
    if (d[i * 4 + 3] >= OPAQUE) continue;
    const sx = seedX[i]; if (sx < 0) continue;
    const sy = seedY[i];
    const x = i % W, y = (i / W) | 0;
    const vx = sx - x, vy = sy - y;        // pixel → borde (hacia adentro)
    const out = Math.sqrt(vx * vx + vy * vy) || 1;
    const nx = vx / out, ny = vy / out;     // unitario hacia adentro
    const depth = fillMode === 'replicate' ? (out % strip) : out; // mirror = out
    let px = Math.round(sx + nx * depth);
    let py = Math.round(sy + ny * depth);
    if (px < 0) px = 0; else if (px >= W) px = W - 1;
    if (py < 0) py = 0; else if (py >= H) py = H - 1;
    let si = (py * W + px) * 4;
    if (d[si + 3] < OPAQUE) si = (sy * W + sx) * 4; // cayó en transparente → color del borde
    d[i * 4] = d[si]; d[i * 4 + 1] = d[si + 1]; d[i * 4 + 2] = d[si + 2]; d[i * 4 + 3] = 255;
  }
  ctx.putImageData(id, 0, 0);
  return output(canvas, targetSizeMm);
}

// PURO (sin canvas): campo de "opaco más cercano". Para cada pixel devuelve la
// coord (seedX, seedY) del pixel con alpha >= `threshold` más cercano (-1 si no
// hay ninguno). Transformada de distancia por propagación de semilla en dos
// pasadas (forward + backward) — O(N), euclidiana aproximada. `data` = RGBA W×H.
export function nearestOpaqueSeeds(data, W, H, threshold = 200) {
  const N = W * H;
  const seedX = new Int32Array(N).fill(-1);
  const seedY = new Int32Array(N).fill(-1);
  // Distancia² al opaco más cercano encontrado hasta ahora (0 = es opaco). Se
  // guarda en vez de recalcularla en cada comparación: es lo que más pesa en una
  // lámina de 3000 px.
  const best = new Int32Array(N).fill(0x7fffffff);
  for (let y = 0, i = 0; y < H; y++) {
    for (let x = 0; x < W; x++, i++) {
      if (data[i * 4 + 3] >= threshold) { seedX[i] = x; seedY[i] = y; best[i] = 0; }
    }
  }
  const consider = (x, y, i, ni) => {
    const sx = seedX[ni]; if (sx < 0) return;
    const sy = seedY[ni];
    const dx = x - sx, dy = y - sy, d = dx * dx + dy * dy;
    if (d < best[i]) { best[i] = d; seedX[i] = sx; seedY[i] = sy; }
  };
  for (let y = 0, i = 0; y < H; y++) {
    for (let x = 0; x < W; x++, i++) {
      if (best[i] === 0) continue;
      if (x > 0) consider(x, y, i, i - 1);
      if (y > 0) consider(x, y, i, i - W);
      if (x > 0 && y > 0) consider(x, y, i, i - W - 1);
      if (x < W - 1 && y > 0) consider(x, y, i, i - W + 1);
    }
  }
  for (let y = H - 1, i = N - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--, i--) {
      if (best[i] === 0) continue;
      if (x < W - 1) consider(x, y, i, i + 1);
      if (y < H - 1) consider(x, y, i, i + W);
      if (x < W - 1 && y < H - 1) consider(x, y, i, i + W + 1);
      if (x > 0 && y < H - 1) consider(x, y, i, i + W - 1);
    }
  }
  return { seedX, seedY };
}

// PURO (sin canvas): rellena en su lugar cada pixel transparente con el RGB del
// opaco más cercano (estira el borde) y alpha 255. Devuelve `data`.
export function growEdgesToTransparent(data, W, H, threshold = 200) {
  const { seedX, seedY } = nearestOpaqueSeeds(data, W, H, threshold);
  for (let i = 0; i < W * H; i++) {
    if (data[i * 4 + 3] >= threshold) continue;
    const sx = seedX[i]; if (sx < 0) continue;
    const si = seedY[i] * W + sx;
    data[i * 4] = data[si * 4]; data[i * 4 + 1] = data[si * 4 + 1];
    data[i * 4 + 2] = data[si * 4 + 2]; data[i * 4 + 3] = 255;
  }
  return data;
}

// ----------------------------------------------------------------------------
// Dispatcher convenientecome — recibe { method, ...options } y aplica.
// ----------------------------------------------------------------------------
export async function extendWithMethod(
  dataUrl, srcSizeMm, targetSizeMm, methodConfig,
) {
  const { method, stretch, ...opts } = methodConfig ?? {};
  // Deformar a propósito: la imagen se estira primero y el método trabaja sobre
  // esa (su proporción pasa a ser la nueva). Con 1 o sin dato no se toca nada.
  const k = Number(stretch);
  if (Number.isFinite(k) && k > 0 && Math.abs(k - 1) > 1e-4) {
    dataUrl = await stretchSource(dataUrl, k);
  }
  switch (method) {
    case 'mirror': return extendMirror(dataUrl, srcSizeMm, targetSizeMm, opts);
    case 'replicate': return extendEdgeReplicate(dataUrl, srcSizeMm, targetSizeMm, opts);
    case 'color': return extendSolidColor(dataUrl, srcSizeMm, targetSizeMm, opts);
    case 'nineSlice': return extendNineSlice(dataUrl, srcSizeMm, targetSizeMm, opts);
    case 'shrinkBleed': return extendShrinkAndBleed(dataUrl, srcSizeMm, targetSizeMm, opts);
    case 'crop': return extendCrop(dataUrl, srcSizeMm, targetSizeMm, opts);
    case 'radial': return extendRadial(dataUrl, srcSizeMm, targetSizeMm, opts);
    case 'edgeGrow': return extendEdgeGrow(dataUrl, srcSizeMm, targetSizeMm, opts);
    default:
      // Default = mirror (es el mas seguro para fotos reales).
      return extendMirror(dataUrl, srcSizeMm, targetSizeMm, opts);
  }
}
