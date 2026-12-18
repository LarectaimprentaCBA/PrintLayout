// Plantillas CON MARCO (Polaroid): el corte envuelve a la foto y deja un borde.
//
// Regla (contrato web §14.1): si el marco tiene FRANJA ANCHA ABAJO (Polaroid) hay
// un "arriba" fijo, así que la foto entra DERECHA; nunca se gira sola para
// aprovechar el espacio. Girar sola cuando la foto y el casillero tienen
// orientaciones opuestas queda para las plantillas sin marco (10×15) y para las de
// borde PAREJO (square 10×14: girada queda igual de bien y no se recorta; decisión
// de Mariano, 2026-12-18). Con cualquier marco la foto entra en "Rellenar".
//
// Sale de los mismos datos que la web recibe (planchas_catalogo.marco_*): el
// catálogo se publica con frameForTemplate, así las dos puntas deciden igual.

const TOL = 0.5; // mm

const round1 = (n) => Math.round((Number(n) || 0) * 10) / 10;

// bbox de una polilínea [[x,y],…].
function bbox(poly) {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const [x, y] of poly) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

// Geometría del MARCO (el corte exterior) que envuelve la foto `i`. Busca, entre
// los cortes, el rectángulo que CONTIENE el centro de la celda y la ENVUELVE
// con borde; si hay varios, el más ajustado. Un corte que encierra MÁS de una foto
// (recorte de hoja, borde externo de un bloque) no es el marco de ninguna.
//
// Si el corte va hacia adentro de la foto (a sangre, sin borde) o no hay corte,
// devuelve los 4 campos en null. NO inventa marco. `minX`/`minY` = esquina del
// marco en la hoja (sin redondear).
export function frameForCell(celdasIn, cortesIn, i = 0) {
  const empty = { wmm: null, hmm: null, left: null, top: null };
  const celdas = Array.isArray(celdasIn) ? celdasIn : [];
  const cell = celdas[i] || {};
  const cortes = Array.isArray(cortesIn) ? cortesIn : [];
  if (!(cell.w > 0 && cell.h > 0)) return empty;

  const contiene = (b, c) => {
    const cx = c.x + c.w / 2;
    const cy = c.y + c.h / 2;
    return b.minX <= cx && cx <= b.maxX && b.minY <= cy && cy <= b.maxY;
  };

  let best = null;
  for (const poly of cortes) {
    if (!Array.isArray(poly) || poly.length < 2) continue;
    const b = bbox(poly);
    const bw = b.maxX - b.minX;
    const bh = b.maxY - b.minY;
    const envuelve = bw >= cell.w - TOL && bh >= cell.h - TOL;
    // Tiene que sobrar al menos un borde real; si el corte == la foto (a sangre,
    // margen 0) o va para adentro, no es un marco.
    const hayBorde = bw > cell.w + TOL || bh > cell.h + TOL;
    if (!envuelve || !hayBorde || !contiene(b, cell)) continue;
    if (celdas.some((c, j) => j !== i && contiene(b, c))) continue;
    const area = bw * bh;
    if (!best || area < best.area) {
      best = {
        area,
        wmm: round1(bw),
        hmm: round1(bh),
        left: round1(cell.x - b.minX),
        top: round1(cell.y - b.minY),
        minX: b.minX,
        minY: b.minY,
      };
    }
  }
  if (!best) return empty;
  const { area: _a, ...marco } = best;
  return marco;
}

// El marco de la plantilla = el de la primera foto, solo las 4 medidas.
export function frameForTemplate(t) {
  const { wmm, hmm, left, top } = frameForCell(t?.celdas, t?.cortes, 0);
  return { wmm, hmm, left, top };
}

// El marco que se PUBLICA en el catálogo: con la misma regla que usa la app (el
// corte por contorno y los tags no tienen marco).
export function publishedFrame(t) {
  return templateHasFrame(t) ? frameForTemplate(t) : { wmm: null, hmm: null, left: null, top: null };
}

// ¿La plantilla es de fotos con marco? El corte por CONTORNO no cuenta: sigue a
// cada imagen y puede quedar por afuera de la celda sin que haya ningún marco.
export function templateHasFrame(t) {
  if (!t || t.cutShape === 'contour' || t.tags) return false;
  return frameForTemplate(t).wmm !== null;
}

// ¿El marco tiene un "arriba" fijo? = la franja de abajo es más ancha que la de
// arriba (más de 1 mm). MISMA cuenta que hace la web con las columnas del catálogo:
//   abajo = marco_hmm − foto_top_mm − hmm;  abajo − foto_top_mm > 1
export function templateHasFixedUp(t) {
  if (!templateHasFrame(t)) return false;
  const f = frameForTemplate(t);
  const abajo = f.hmm - f.top - round1(t.celdas[0].h);
  return abajo - f.top > 1;
}

// ¿La foto que se está cargando entra girada 90°? Solo si la plantilla no tiene un
// "arriba" fijo, con todos los casilleros iguales y la orientación opuesta.
export function shouldAutoRotate(template, image) {
  const cells = template?.celdas;
  const cell = cells?.[0];
  if (!cell || !image || templateHasFixedUp(template)) return false;
  const iguales = cells.every((c) => Math.abs(c.w - cell.w) < 0.1 && Math.abs(c.h - cell.h) < 0.1);
  if (!iguales) return false;
  const orient = (w, h) => (w > h ? 'h' : h > w ? 'v' : 'c');
  // Un casillero "cuadrado" que viene de un PDF mide 85,00 × 84,99. Se compara con
  // las medidas redondeadas a 0,1 mm, que son las que tiene la web en el catálogo:
  // así las dos puntas deciden siempre lo mismo.
  const oc = orient(round1(cell.w), round1(cell.h));
  const oi = orient(Number(image.width) || 0, Number(image.height) || 0);
  return oc !== 'c' && oi !== 'c' && oc !== oi;
}

// Cómo entra una foto recién cargada a una plantilla con marco: en "Rellenar".
// `fitAuto` anota que lo puso la app (no la persona): así el botón Enteras /
// Rellenar de la hoja la sigue gobernando. Si la persona ya eligió el modo de la
// hoja, o la foto ya trae el suyo, no se toca.
// Una foto copiada de otra hoja puede traer el "Rellenar" que le puso la app allá:
// no vale acá, se decide de nuevo.
export function withFrameFit(template, imageIn) {
  const image = imageIn?.fitAuto ? { ...imageIn, fitOverride: undefined, fitAuto: undefined } : imageIn;
  if (!image || image.fitOverride !== undefined || template?.fitMode) return image;
  return templateHasFrame(template) ? { ...image, fitOverride: 'cover', fitAuto: true } : image;
}

// Al tocar Enteras / Rellenar de la hoja: las fotos que entraron en "Rellenar"
// solas vuelven a seguir a la hoja. Devuelve los cambios para updateImages.
export function releaseAutoFit(images) {
  return (images || [])
    .filter((im) => im?.fitAuto)
    .map((im) => ({ id: im.id, updates: { fitOverride: undefined, fitAuto: undefined } }));
}

// Qué botón (Enteras / Rellenar) se muestra prendido: si todas las fotos entraron
// en "Rellenar" solas, es "Rellenar" aunque la hoja no lo tenga elegido.
export function shownFitMode(layoutFitMode, images) {
  return images?.length > 0 && images.every((im) => im?.fitAuto) ? 'cover' : layoutFitMode;
}
