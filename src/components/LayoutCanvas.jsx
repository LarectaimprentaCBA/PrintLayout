import { useEffect, useMemo, useRef, useState, Fragment } from 'react';
import {
  cellPositions,
  cellsForPage,
  pageStartOffset,
  fixedPageCount,
  safetyMm,
  cutsForPage,
  hasMixedOrientations,
  cellNeedsRotation,
} from '../lib/templates.js';
import { safeZoneCuts } from '../lib/safeZone.js';
import { cellsToCircleCuts } from '../lib/grid.js';
import { linearCutIgnores } from '../lib/cutRegen.js';
import { coverObjectPosition, coverCropRect, focalPoint } from '../lib/faceDetection.js';
import { renderPdfPage1Preview, renderTagArtPreview, renderStickerSheetPreview } from '../lib/pdfPreview.js';
import { mirrorCutsX, classifyTagCuts, normTagHole, tagBackPlacements } from '../lib/tagSheets.js';
import { qrMatrix, qrPlacementMm } from '../lib/exportPdf.js';
import { paperLayout } from '../lib/paperPreview.js';
import CellSlot from './CellSlot.jsx';
import { isStickerSheet } from '../lib/stickerSheets.js';
import ContourTolerancePreview from './ContourTolerancePreview.jsx';
import PerforationLayer from './PerforationLayer.jsx';
import { contourPieces, contourHoleCuts } from '../lib/perforations.js';
import { isFixedShape } from '../lib/contour/fixedShape.js';
import {
  colorBleedFor, bleedAllowances, bleedPlacement, getColorBleedImage, maxHaloMm, colorBleedActive,
} from '../lib/contour/colorBleed.js';
import { contourWorkingDim, SOLID_WORKING_DIM } from '../lib/contour/solidBgRemoval.js';

import LabelTextLayer, { LabelBoxEditor } from './LabelTextLayer.jsx';
import FotoTextoLayer from './FotoTextoLayer.jsx';
import { hasLabelText } from '../lib/labelText.js';
import {
  linearBleedMm, perimeterSides, sidesToExtend, bleedStripRects, containRect, getEdgeStrips,
} from '../lib/linearBleed.js';

const PX_PER_MM_AT_100 = 3.78;
// Medida en mm para mostrar: sin decimales si es entera, con coma si no.
const fmtMm = (v) => (Math.round(v * 10) / 10).toString().replace('.', ',');

// Sangrado de color (stickers por contorno): el sticker con su franja, dibujado
// ENCIMA de la celda y recortado para no pisar a la vecina. Es la misma imagen y
// la misma ubicación que usa la impresión (exportPdf), así que lo que se ve acá
// es lo que sale. Mientras se arma no muestra nada (queda la foto de siempre).
// Corte lineal + "Extender color en el borde": la franja de color hacia afuera
// del bloque, igual que sale impresa (misma cuenta que exportPdf).
function LinearBleedOverlay({ image, cell, sides, ext, fitMode, lineColor, pxPerMm }) {
  const drawn = fitMode === 'cover'
    ? { x: cell.x, y: cell.y, w: cell.w, h: cell.h }
    : containRect(cell, image.width, image.height);
  const franjas = bleedStripRects(cell, drawn, sidesToExtend(cell, drawn, sides), ext, 0.1);
  const recorte = fitMode === 'cover' ? coverCropRect(image, cell.w, cell.h) : null;
  const recKey = recorte ? `${recorte.x},${recorte.y},${recorte.w},${recorte.h}` : 'full';
  const [orillas, setOrillas] = useState(null);
  const hay = franjas.length > 0;
  useEffect(() => {
    if (lineColor || !hay) return undefined;
    let vivo = true;
    getEdgeStrips(image, recorte).then((o) => { if (vivo) setOrillas(o); }).catch(() => {});
    return () => { vivo = false; };
    // recorte va por recKey (es un objeto nuevo en cada render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image, recKey, lineColor, hay]);
  if (!hay || (!lineColor && !orillas)) return null;
  return franjas.map((f) => {
    const style = {
      left: f.rect.x * pxPerMm,
      top: f.rect.y * pxPerMm,
      width: f.rect.w * pxPerMm,
      height: f.rect.h * pxPerMm,
    };
    if (lineColor) {
      return <div key={f.kind} className="pointer-events-none absolute" style={{ ...style, background: lineColor }} />;
    }
    if (f.kind.length === 1) {
      return (
        <img
          key={f.kind}
          src={orillas[f.kind].dataUrl}
          alt=""
          draggable={false}
          className="pointer-events-none absolute select-none"
          style={{ ...style, maxWidth: 'none' }}
        />
      );
    }
    const [r, g, b, a] = orillas.corners[f.kind];
    return (
      <div
        key={f.kind}
        className="pointer-events-none absolute"
        style={{ ...style, background: `rgba(${r},${g},${b},${a / 255})` }}
      />
    );
  });
}

function ColorBleedOverlay({ image, params, cell, allow, pxPerMm }) {
  const [bl, setBl] = useState(null);
  useEffect(() => {
    let dead = false;
    getColorBleedImage(image, params, cell.w, cell.h)
      .then((r) => { if (!dead) setBl(r); })
      .catch((err) => { if (!dead) { setBl(null); console.warn('Sangrado de color:', err); } });
    return () => { dead = true; };
  }, [image.id, image.dataUrl, params.tolerance, params.detectHoles, params.haloMm, params.eraseMm, cell.w, cell.h]);
  if (!bl) return null;
  const pl = bleedPlacement(cell, bl.imgW, bl.imgH, bl.padFrac);
  const lim = (v) => Math.min(v, params.maxMm);
  const x0 = cell.x - lim(allow.l), y0 = cell.y - lim(allow.t);
  const x1 = cell.x + cell.w + lim(allow.r), y1 = cell.y + cell.h + lim(allow.b);
  return (
    <div
      className="pointer-events-none absolute overflow-hidden"
      style={{ left: x0 * pxPerMm, top: y0 * pxPerMm, width: (x1 - x0) * pxPerMm, height: (y1 - y0) * pxPerMm, zIndex: 5 }}
    >
      <img
        src={bl.url}
        alt=""
        draggable={false}
        className="absolute select-none"
        style={{
          left: (pl.x - x0) * pxPerMm, top: (pl.y - y0) * pxPerMm,
          width: pl.w * pxPerMm, height: pl.h * pxPerMm, maxWidth: 'none',
        }}
      />
    </div>
  );
}

// Overlay para RE-ENCUADRAR la foto arrastrándola dentro de su celda (modo
// cover). Actualiza image.focalPoint (normalizado 0..1). Paneo natural: arrastrar
// la foto hacia abajo revela más de arriba. El rango se clampa a lo que hay para
// mostrar (no se pasa del borde). Vive como overlay sobre la celda seleccionada
// para no chocar con el drag&drop de dnd-kit (que mueve la foto entre celdas).
function FocalPanOverlay({ image, innerWmm, innerHmm, pxPerMm, style, onChange }) {
  const dragRef = useRef(null);

  const onPointerDown = (e) => {
    e.stopPropagation();
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
    dragRef.current = { x: e.clientX, y: e.clientY, startFocalPx: focalPoint(image) };
  };

  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d || !image?.width || !image?.height) return;
    const crop = coverCropRect(image, innerWmm, innerHmm);
    if (!crop) return;
    const iw = image.width;
    const ih = image.height;
    const cellScreenW = innerWmm * pxPerMm;
    const cellScreenH = innerHmm * pxPerMm;
    if (cellScreenW <= 0 || cellScreenH <= 0) return;
    // pantalla -> px de imagen (el crop mapea al alto/ancho de la celda en px).
    const imgDx = (e.clientX - d.x) * (crop.w / cellScreenW);
    const imgDy = (e.clientY - d.y) * (crop.h / cellScreenH);
    // Paneo: arrastrar la foto mueve el contenido; el centro del recorte va al
    // revés (arrastrar abajo = revelar arriba = foco sube).
    let fx = d.startFocalPx.x - imgDx;
    let fy = d.startFocalPx.y - imgDy;
    // Clamp al rango del centro del recorte (no pasarse del borde de la imagen).
    fx = Math.max(crop.w / 2, Math.min(iw - crop.w / 2, fx));
    fy = Math.max(crop.h / 2, Math.min(ih - crop.h / 2, fy));
    onChange({ x: fx / iw, y: fy / ih });
  };

  const endDrag = (e) => {
    dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* noop */ }
  };

  return (
    <div
      className="absolute z-10 cursor-grab active:cursor-grabbing"
      style={style}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onClick={(e) => e.stopPropagation()}
      title="Arrastrá para reencuadrar la foto dentro de la celda"
      aria-hidden
    />
  );
}

// Tirador para MOVER a mano el troquel interno (agujero para colgar). El agujero
// es uniforme en toda la grilla: se arrastra desde CUALQUIER pieza y se aplica a
// todas. Como la rotación de la imagen se hornea en el bitmap (el corte no sabe
// que giró), moverlo a mano es la forma de ponerlo donde va, sin importar el giro.
// Guarda dxMm (respecto del centro de la celda) y fromTopMm (desde el borde de
// arriba). Clampea para que el círculo entero quede dentro de la pieza.
function TroquelHandle({ cell, troquel, pxPerMm, onChange }) {
  const dragRef = useRef(null);
  const r = (Number(troquel.diameterMm) || 0) / 2;
  const dx = Number(troquel.dxMm) || 0;
  const fromTop = Number(troquel.fromTopMm) || 0;
  const cxMm = cell.x + cell.w / 2 + dx;
  const cyMm = cell.y + fromTop;
  const sizePx = Math.max(12, (Number(troquel.diameterMm) || 0) * pxPerMm);

  const onPointerDown = (e) => {
    e.stopPropagation();
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
    dragRef.current = { x: e.clientX, y: e.clientY, dx, fromTop };
  };
  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d || !(pxPerMm > 0)) return;
    let ndx = d.dx + (e.clientX - d.x) / pxPerMm;
    let nFromTop = d.fromTop + (e.clientY - d.y) / pxPerMm;
    // Que el círculo entero quede dentro de la celda.
    ndx = Math.max(r - cell.w / 2, Math.min(cell.w / 2 - r, ndx));
    nFromTop = Math.max(r, Math.min(cell.h - r, nFromTop));
    const round1 = (v) => Math.round(v * 10) / 10;
    onChange(round1(ndx), round1(nFromTop));
  };
  const endDrag = (e) => {
    dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* noop */ }
  };
  return (
    <div
      className="absolute z-30 rounded-full border-2 border-sky-400 bg-sky-400/25 cursor-grab active:cursor-grabbing"
      style={{ left: cxMm * pxPerMm - sizePx / 2, top: cyMm * pxPerMm - sizePx / 2, width: sizePx, height: sizePx }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onClick={(e) => e.stopPropagation()}
      title="Arrastrá para mover el agujero (se aplica a todas las piezas)"
    />
  );
}

export default function LayoutCanvas({
  template,
  assignments,
  imageMap,
  selectedCell,
  layoutFitMode = 'contain',
  cellsPerPage,
  pageCount,
  currentPage,
  onPageChange,
  onCellClick,
  onCellContextMenu,
  onSetFocalPoint,
  showBackground = true,
  showCuts = false,
  showSafety = false,
  face = 'front',
  qr = null,
  onUploadPdfClick,
  onCreateGridClick,
  onSetTroquelPos,
  onSetTagHolePos,
  labelBoxEditing = false,
  onSetLabelBox,
  perfSel = null,
  onSelectPerf,
  onSetPerforations,
  // "Tamaño de hoja" (customPaper): el papel real donde se imprime. El diseño
  // va centrado en él a tamaño exacto, y las marcas de la app y el QR van
  // contra ESTE papel (igual que exportPdf). null = el papel es la plantilla.
  paper = null,
}) {
  const {
    paperWmm, paperHmm, paperOffXmm, paperOffYmm, hasPaper,
    boxWmm, boxHmm, paperXmm, paperYmm, tplXmm, tplYmm,
  } = paperLayout(template, paper);

  // QR de corte para la vista previa (SVG). Mismo texto/posición que la
  // impresión (qrMatrix + qrPlacementMm compartidos con exportPdf). Solo en el
  // frente. En SVG la Y va hacia abajo, así que convertimos el borde inferior
  // (desde abajo) a un borde superior (desde arriba). Coordenadas del PAPEL.
  const qrPreview = useMemo(() => {
    // OJO: este hook corre SIEMPRE (antes del early-return por template null),
    // así que hay que tolerar template ausente sin tocar sus propiedades.
    if (!qr?.text || face === 'back' || !template) return null;
    const { n, cells } = qrMatrix(qr.text);
    const { xLeftMm, yBottomMm, sizeMm } = qrPlacementMm({
      pageWmm: paperWmm,
      sizeMm: qr.sizeMm,
      bottomMm: qr.bottomMm,
      centered: qr.centered,
    });
    const moduleMm = sizeMm / n;
    const yTopMm = paperHmm - (yBottomMm + sizeMm);
    return { cells, xLeftMm, yTopMm, sizeMm, moduleMm };
  }, [qr?.text, qr?.sizeMm, qr?.bottomMm, qr?.centered, face, !!template, paperWmm, paperHmm]);

  // Marcas de registro para la vista previa. SOLO cuando las DIBUJA LA APP
  // (grilla rápida / auto-pack, sin PDF de fondo): en las plantillas importadas
  // las marcas ya vienen embebidas en el PDF de fondo y se ven solas, así que no
  // las duplicamos. Mismas posiciones que la impresión (drawRegistrationMarks):
  // a markMarginMm de cada borde, círculos Ø5mm (o L de 10mm). Solo en el frente.
  const marksPreview = useMemo(() => {
    if (!template || face === 'back' || template.pdfBase64) return null;
    const m = Number(template.markMarginMm);
    if (!(m > 0)) return null;
    const cortes = cutsForPage(template, currentPage ?? 0);
    if (!cortes.length) return null;
    // Contra el PAPEL real (drawRegistrationMarks usa la hoja física).
    const W = paperWmm;
    const H = paperHmm;
    const left = m; const right = W - m; const top = m; const bottom = H - m;
    if (right <= left || bottom <= top) return null;
    return {
      type: template.markType === 'L' ? 'L' : 'circle',
      corners: [[left, top], [right, top], [left, bottom], [right, bottom]],
      W, H,
    };
  }, [template?.pdfBase64, template?.markMarginMm, template?.markType, paperWmm, paperHmm, template?.cortes, template?.cortesPorPagina, face, currentPage]);

  // Zona segura: cada polígono de corte "achicado" hacia adentro por safetyMm
  // (mismo margen que muestra el editor de imágenes). Usamos el motor Clipper que
  // ya usa la app para contornos, así funciona con cualquier forma (rect, círculo,
  // silueta). Se recalcula solo cuando cambian los cortes o el margen.
  const safeCuts = useMemo(() => {
    // OJO: corre antes del early-return por template null.
    if (!showSafety || !template) return null;
    // La zona segura se achica hacia adentro de la PIEZA, así que necesita el
    // contorno cerrado de cada una. Con el corte continuo en S, los recorridos
    // NO son el contorno de una pieza: son ondas abiertas que cruzan la fila
    // entera. Tomarlas como polígono dibujaba un engendro (media luna cerrada
    // con una recta a lo ancho de la hoja). Ahí las piezas son los círculos de
    // las celdas, así que los armamos de nuevo.
    const cortes = template.serpentineCut === true
      ? cellsToCircleCuts(cellsForPage(template, currentPage ?? 0, face), { cutMarginMm: Number(template.cutMarginMm) || 0 })
      : cutsForPage(template, currentPage ?? 0);
    if (cortes.length === 0) return null;
    const s = safetyMm(template);
    if (!(s > 0)) return null;
    // Una vez por forma distinta (96 stickers iguales = 1 cálculo, no 96).
    const out = safeZoneCuts(cortes, s);
    if (!out.length) return null;
    // Tags mirando el dorso: igual que el corte, se ve espejada.
    return template.tags?.pdfBase64 && face === 'back'
      ? mirrorCutsX(out, template.pageWidthMm)
      : out;
  }, [showSafety, template?.cortes, template?.cortesPorPagina, template?.safetyMm,
    template?.serpentineCut, template?.celdas, currentPage, face]);

  const scrollRef = useRef(null);
  const [fitScale, setFitScale] = useState(1);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [previewUrl, setPreviewUrl] = useState(null);

  // Recalcula el scale base que hace fit en el viewport.
  useEffect(() => {
    if (!template || !scrollRef.current) return;
    const el = scrollRef.current;
    // Medimos el contenedor PADRE (el <main>, overflow-hidden, sin barra de
    // scroll) en vez del que scrollea: así aparecer/desaparecer la barra NO
    // cambia la medida y el "encaje" no entra en loop (zoom que tiembla).
    const measureEl = el.parentElement || el;

    const fit = () => {
      const padding = 64;
      // Abajo va el paginador ("Hoja 1 de N"): se deja más lugar para que no
      // tape el QR ni las marcas de abajo (pb-16 en el contenedor).
      const availW = measureEl.clientWidth - padding;
      const availH = measureEl.clientHeight - padding - 32;
      // Encaja la caja que abarca papel + diseño (con "Tamaño de hoja" distinto
      // el diseño puede salirse del papel y también tiene que verse).
      const sheetWpx = boxWmm * PX_PER_MM_AT_100;
      const sheetHpx = boxHmm * PX_PER_MM_AT_100;
      const s = Math.min(availW / sheetWpx, availH / sheetHpx, 1);
      setFitScale(s > 0 ? s : 1);
    };

    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(measureEl);
    return () => ro.disconnect();
    // Solo depende del TAMAÑO de hoja (no de cada cambio de cortes/template), así
    // aplicar el contorno no re-suscribe el observer ni recalcula el encaje.
  }, [template?.id, boxWmm, boxHmm]);

  // Reset zoom cuando cambia la plantilla.
  useEffect(() => {
    setZoomLevel(1);
  }, [template?.id]);

  const scale = fitScale * zoomLevel;

  const clampZoom = (z) => Math.max(0.25, Math.min(z, 6));
  const zoomIn = () => setZoomLevel((z) => clampZoom(z * 1.2));
  const zoomOut = () => setZoomLevel((z) => clampZoom(z / 1.2));
  const zoomReset = () => setZoomLevel(1);

  // Ctrl + rueda = zoom centrado en el cursor.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cursorRelX = e.clientX - rect.left;
      const cursorRelY = e.clientY - rect.top;
      const contentX = el.scrollLeft + cursorRelX;
      const contentY = el.scrollTop + cursorRelY;

      setZoomLevel((prev) => {
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        const next = clampZoom(prev * factor);
        const realFactor = next / prev;
        requestAnimationFrame(() => {
          el.scrollLeft = contentX * realFactor - cursorRelX;
          el.scrollTop = contentY * realFactor - cursorRelY;
        });
        return next;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [template?.id]);

  // Índice de hoja para el fondo del preview. En plantillas multi-hoja (combo
  // pages=[A,A,B]) el fondo depende de la hoja actual (la 3 muestra el de B); en
  // las demás es siempre el top-level, así que fijamos 0 para no re-renderizar (ni
  // parpadear) al paginar.
  const bgPageIndex = template && fixedPageCount(template) !== null ? (currentPage ?? 0) : 0;

  // Plancha de tags: el fondo es el ARTE de la cara que se está mirando (frente
  // o dorso), no un PDF con marcas. Se ve siempre, en las dos caras.
  const isTags = !!template?.tags?.pdfBase64;
  // PDF de stickers del cliente: el fondo es la página del PDF de ESTA hoja.
  const isStickers = isStickerSheet(template);
  const tagFace = isTags && face === 'back' ? 'back' : 'front';
  // Tags a los que la app les AGREGA el agujero (no lo traen dibujado): ahí va el
  // tirador para moverlo a mano. Corre antes del return de "sin plantilla".
  const tagHoleBoxes = useMemo(() => {
    const base = template?.tags?.cortesBase;
    if (!Array.isArray(base)) return [];
    return classifyTagCuts(base).filter((p) => p.holes.length === 0).map((p) => p.box);
  }, [template?.tags?.cortesBase]);
  const tagHole = isTags ? normTagHole(template.tags.hole) : null;
  // Dorso dibujado en el mismo lugar que el frente: en pantalla se ve como va a
  // salir impreso, con el dorso de cada tag llevado al lugar que le toca al dar
  // vuelta la hoja (misma cuenta que la impresión).
  const tagBackGiros = useMemo(() => {
    if (!template?.tags?.pdfBase64 || template.tags.backLayout !== 'same') return null;
    return tagBackPlacements(template.tags.cortesBase, template.pageWidthMm);
  }, [template?.tags?.pdfBase64, template?.tags?.backLayout, template?.tags?.cortesBase, template?.pageWidthMm]);

  useEffect(() => {
    let cancelled = false;
    setPreviewUrl(null);
    if (!template) return;
    (async () => {
      try {
        const url = isStickers
          ? await renderStickerSheetPreview(template, bgPageIndex, 110)
          : isTags
            ? await renderTagArtPreview(template, tagFace, 110)
            : await renderPdfPage1Preview(template, 110, bgPageIndex);
        if (!cancelled) setPreviewUrl(url);
      } catch (err) {
        console.error('No se pudo renderizar el preview:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [template?.id, bgPageIndex, isTags, tagFace, isStickers, template?.stickers?.pdfId, template?.pageWidthMm, template?.pageHeightMm, template?.stickers?.offsetXmm, template?.stickers?.offsetYmm]);


  if (!template) {
    return (
      <main className="flex flex-1 items-center justify-center overflow-auto bg-ink-950 p-8">
        <div className="flex flex-col items-center gap-4 text-ink-400">
          <div className="flex h-[60vh] w-[42vh] flex-col items-center justify-center gap-4 rounded-md border border-dashed border-ink-600 bg-ink-900 px-8 shadow-2xl">
            <span className="text-center text-sm text-ink-300">
              Subí o seleccioná una plantilla para empezar
            </span>
            <div className="flex w-full flex-col gap-2">
              {onUploadPdfClick && (
                <button
                  onClick={onUploadPdfClick}
                  className="rounded bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500"
                >
                  + Subir PDF
                </button>
              )}
              {onCreateGridClick && (
                <button
                  onClick={onCreateGridClick}
                  className="rounded border border-accent-500/40 bg-ink-800 px-4 py-2 text-sm font-medium text-accent-300 hover:bg-ink-700"
                >
                  + Grilla rápida
                </button>
              )}
            </div>
            <p className="text-center text-[11px] text-ink-500">
              La grilla rápida es una hoja en blanco con celdas uniformes que vive solo en esta sesión.
            </p>
          </div>
        </div>
      </main>
    );
  }

  const isMultiPage = fixedPageCount(template) !== null;
  const cells = isMultiPage
    ? cellsForPage(template, currentPage ?? 0, face)
    : cellPositions(template, face);
  // Plantillas de orientaciones mezcladas: la misma imagen se muestra girada 90°
  // en los casilleros de la orientación opuesta (igual que la impresión).
  const mixedOrientations = hasMixedOrientations(template);
  const sheetW = template.pageWidthMm * PX_PER_MM_AT_100 * scale;
  const sheetH = template.pageHeightMm * PX_PER_MM_AT_100 * scale;
  const pageOffset = isMultiPage
    ? pageStartOffset(template, currentPage ?? 0, face)
    : (currentPage ?? 0) * (cellsPerPage ?? cells.length);
  const totalPages = pageCount ?? 1;
  const pxPerMm = PX_PER_MM_AT_100 * scale;
  // Capa en coordenadas del PAPEL, puesta dentro del diseño (por eso va corrida
  // en negativo cuando el papel es más grande).
  const paperSvgStyle = {
    left: -paperOffXmm * pxPerMm,
    top: -paperOffYmm * pxPerMm,
    width: paperWmm * pxPerMm,
    height: paperHmm * pxPerMm,
  };
  // Sangrado de color: cuánto puede salirse la franja de cada celda sin pisar a
  // la vecina (null si la hoja no lo usa). Sin hook: va después del return de
  // "sin plantilla" y es una cuenta barata.
  const haloMaxMm = maxHaloMm(template);
  const bleedAllow = colorBleedActive(template) ? bleedAllowances(cells, haloMaxMm) : null;
  // Corte lineal + "Extender color en el borde" (lados del perímetro por celda).
  const linExt = linearBleedMm(template);
  const linSides = linExt > 0 ? perimeterSides(cells) : null;

  return (
    <main className="relative flex flex-1 flex-col overflow-hidden bg-ink-950">
      <div
        ref={scrollRef}
        // scrollbar-gutter: stable reserva siempre el lugar de la barra de scroll.
        // Sin esto, al hacer zoom la barra aparece/desaparece, cambia el clientWidth,
        // el ResizeObserver recalcula el "fit" y el zoom "tiembla" (loop).
        className="flex-1 overflow-auto [scrollbar-gutter:stable]"
        onClick={(e) => {
          if (e.target === e.currentTarget) onCellClick?.(null);
        }}
      >
        <div
          className="flex min-h-full w-max min-w-full items-center justify-center p-8 pb-16"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCellClick?.(null);
          }}
        >
          {/* Caja papel + diseño. El PAPEL real (blanco, con sombra) va abajo y
              el diseño centrado encima, como sale impreso. Sin "Tamaño de hoja"
              distinto, papel y diseño coinciden y se ve igual que siempre. */}
          <div className="relative shrink-0" style={{ width: boxWmm * pxPerMm, height: boxHmm * pxPerMm }}>
          <div
            className="absolute bg-white shadow-2xl"
            style={{ left: paperXmm * pxPerMm, top: paperYmm * pxPerMm, width: paperWmm * pxPerMm, height: paperHmm * pxPerMm }}
          />
          <div
            className="absolute bg-white"
            style={{ left: tplXmm * pxPerMm, top: tplYmm * pxPerMm, width: sheetW, height: sheetH }}
          >
            {isTags && face === 'back' && tagBackGiros && previewUrl
              ? tagBackGiros.map((g, gi) => g.rects.map((r, ri) => (
                <div
                  key={`giro-${gi}-${ri}`}
                  className="pointer-events-none absolute overflow-hidden"
                  style={{ left: r.x * pxPerMm, top: r.y * pxPerMm, width: r.w * pxPerMm, height: r.h * pxPerMm }}
                >
                  <img
                    src={previewUrl}
                    alt=""
                    draggable={false}
                    className="absolute select-none"
                    style={{
                      left: (g.dxMm - r.x) * pxPerMm,
                      top: -r.y * pxPerMm,
                      width: sheetW,
                      height: sheetH,
                      maxWidth: 'none',
                    }}
                  />
                </div>
              )))
              : (showBackground || isTags || isStickers) && previewUrl && (
                <img
                  src={previewUrl}
                  alt=""
                  draggable={false}
                  className="pointer-events-none absolute inset-0 h-full w-full select-none"
                />
              )}
            {/* Tags: en el frente no se posa nada (el logo va en el dorso), así
                que no se dibujan casilleros encima del arte. */}
            {(isTags && face !== 'back' ? [] : cells).map((cell, i) => {
              const x = cell.x * pxPerMm;
              const y = cell.y * pxPerMm;
              const w = cell.w * pxPerMm;
              const h = cell.h * pxPerMm;
              const globalIdx = pageOffset + i;
              const imgId = assignments?.[globalIdx] ?? null;
              const img = imgId ? imageMap?.get(imgId) : null;
              const fitMode = img?.fitOverride ?? layoutFitMode;
              // Borde blanco: la foto entra en un rect interior; el encuadre por
              // caras se calcula con esas medidas interiores. Marco POR-IMAGEN:
              // img.frame pisa el de la plantilla campo por campo (mismo criterio
              // que el export), si no hereda el de la hoja.
              const borderMm = Math.max(0, Number(img?.frame?.whiteBorderMm ?? template.cellWhiteBorderMm) || 0);
              const bMm = borderMm > 0
                ? Math.min(borderMm, Math.max(0, Math.min(cell.w, cell.h) / 2 - 0.2))
                : 0;
              const innerWmm = cell.w - 2 * bMm;
              const innerHmm = cell.h - 2 * bMm;
              // Casillero que gira la foto 90°: la foto se muestra SIN girar en
              // una caja de medidas cruzadas y se gira con CSS (CellSlot), así que
              // el encuadre se calcula con las medidas cruzadas. Sin reencuadre
              // manual, igual que la impresión (rotatedCellFraming).
              const objectPosition =
                img && fitMode === 'cover'
                  ? (cellNeedsRotation(cell, img, mixedOrientations)
                    ? coverObjectPosition({ ...img, focalPoint: null }, innerHmm, innerWmm)
                    : coverObjectPosition(img, innerWmm, innerHmm))
                  : null;

              // Preview en vivo de la tolerancia: rojo sobre el sticker de la celda
              // seleccionada, solo en modo Contorno. Usa la tolerancia/huecos
              // efectivos (override de la imagen o default de la hoja).
              const showContourPreview =
                template.cutShape === 'contour'
                && img
                && selectedCell === globalIdx
                // Con forma fija (rectángulo/círculo/óvalo) no se detecta nada:
                // el rojo de la tolerancia confundiría.
                && !isFixedShape(template.contourByImage?.[imgId]?.shape);
              let previewTol = 32;
              let previewHoles = true;
              let previewOuter = true;
              if (showContourPreview) {
                const ov = template.contourByImage?.[imgId];
                previewTol = ov?.tolerance ?? template.contourTolerance ?? 32;
                previewHoles = ov?.includeHoles ?? (template.contourIncludeHoles === true);
                previewOuter = ov?.outerBorder ?? template.contourOuterBorder ?? true;
              }
              const bPx = bMm * pxPerMm;
              // Franja de color: solo en el frente, misma regla que la impresión.
              const bleedParams = img && bleedAllow && !(template.doubleSided && face === 'back')
                ? colorBleedFor(template, imgId, {
                  fitMode, borderMm: bMm, rotated: cellNeedsRotation(cell, img, mixedOrientations), cell, image: img,
                })
                : null;

              return (
                <Fragment key={globalIdx}>
                  <CellSlot
                    cellIdx={globalIdx}
                    image={img}
                    isSelected={selectedCell === globalIdx}
                    fitMode={fitMode}
                    objectPosition={objectPosition}
                    whiteBorderPx={bMm * pxPerMm}
                    borderLinePx={Math.max(0, Number(img?.frame?.lineMm ?? template.cellBorderLineMm) || 0) * pxPerMm}
                    borderLineColor={img?.frame?.color ?? template.cellBorderColor ?? '#000000'}
                    onClick={onCellClick}
                    onContextMenu={onCellContextMenu}
                    style={{ left: x, top: y, width: w, height: h }}
                    cutShape={cell.shape ?? template.cutShape ?? 'rect'}
                    cellWmm={cell.w}
                    cellHmm={cell.h}
                    cutMarginMm={template.cutMarginMm ?? 0}
                    cornerRadiusMm={template.cornerRadiusMm ?? 0}
                    cellNumber={template.doubleSided ? globalIdx + 1 : null}
                    rotate90={cellNeedsRotation(cell, img, mixedOrientations)}
                    cellWpx={w}
                    cellHpx={h}
                  />
                  {img && linSides && bMm === 0 && !bleedParams
                    && !cellNeedsRotation(cell, img, mixedOrientations) && (
                    <LinearBleedOverlay
                      image={img}
                      cell={cell}
                      sides={linSides[i]}
                      ext={linExt}
                      fitMode={fitMode}
                      lineColor={(Number(img?.frame?.lineMm ?? template.cellBorderLineMm) || 0) > 0
                        ? (img?.frame?.color ?? template.cellBorderColor ?? '#000000')
                        : null}
                      pxPerMm={pxPerMm}
                    />
                  )}
                  {bleedParams && (
                    <ColorBleedOverlay
                      image={img}
                      params={bleedParams}
                      cell={cell}
                      allow={bleedAllow[i]}
                      pxPerMm={pxPerMm}
                    />
                  )}
                  {showContourPreview && (
                    <ContourTolerancePreview
                      imageUrl={img.dataUrl}
                      tolerance={previewTol}
                      includeHoles={previewHoles}
                      detectHoles={!previewOuter}
                      lamina={contourWorkingDim(cell, img) > SOLID_WORKING_DIM}
                      style={{
                        left: x + bPx,
                        top: y + bPx,
                        width: innerWmm * pxPerMm,
                        height: innerHmm * pxPerMm,
                      }}
                    />
                  )}
                  {selectedCell === globalIdx
                    && img
                    && fitMode === 'cover'
                    && typeof onSetFocalPoint === 'function'
                    && (
                      <FocalPanOverlay
                        image={img}
                        innerWmm={innerWmm}
                        innerHmm={innerHmm}
                        pxPerMm={pxPerMm}
                        style={{
                          left: x + bPx,
                          top: y + bPx,
                          width: innerWmm * pxPerMm,
                          height: innerHmm * pxPerMm,
                        }}
                        onChange={(fp) => onSetFocalPoint(img.id, fp)}
                      />
                    )}
                </Fragment>
              );
            })}
            {/* Texto debajo de la foto (Polaroid de un pedido web). */}
            {template.fotoTexto && (
              <FotoTextoLayer
                template={template}
                cells={cells}
                assignments={assignments}
                imageMap={imageMap}
                pageOffset={pageOffset}
                pageIdx={currentPage ?? 0}
                face={face}
              />
            )}
            {/* Texto en la etiqueta: lo escrito para ESTA hoja, en cada etiqueta. */}
            {hasLabelText(template) && (
              <LabelTextLayer
                template={template}
                cells={cells}
                assignments={assignments}
                pageOffset={pageOffset}
                pageIdx={currentPage ?? 0}
                face={face}
              />
            )}
            {labelBoxEditing && hasLabelText(template) && typeof onSetLabelBox === 'function'
              && !(template.doubleSided && face === 'back') && (() => {
              // Etiqueta de referencia para mover el recuadro: la elegida si está
              // en esta hoja; si no, la primera que tenga imagen.
              const local = Number.isInteger(selectedCell) ? selectedCell - pageOffset : -1;
              let ref = local >= 0 && local < cells.length ? cells[local] : null;
              if (!ref) ref = cells.find((_, i) => assignments?.[pageOffset + i]) || cells[0];
              return (
                <LabelBoxEditor
                  cell={ref}
                  box={template.labelText.box}
                  pxPerMm={pxPerMm}
                  onChange={onSetLabelBox}
                />
              );
            })()}
            {showCuts && (() => {
              // Corte de la HOJA ACTUAL (por-página si la plantilla lo trae).
              // + los agujeros que se suman aparte cuando el corte es con forma.
              const soloCortes = cutsForPage(template, currentPage ?? 0);
              if (!soloCortes.length) return null;
              const cortesHoja = [...soloCortes, ...contourHoleCuts(template, currentPage ?? 0)];
              // Tags mirando el dorso: el corte está dibujado desde el frente, así
              // que se muestra espejado (como queda al dar vuelta la hoja) para
              // poder controlar que el dorso y el logo caigan adentro de cada tag.
              const pageCortes = isTags && face === 'back'
                ? mirrorCutsX(cortesHoja, template.pageWidthMm)
                : cortesHoja;
              return (
                <svg
                  viewBox={`0 0 ${template.pageWidthMm} ${template.pageHeightMm}`}
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-0 z-20 h-full w-full"
                >
                  {pageCortes.map((poly, i) => (
                    <polyline
                      key={i}
                      points={poly.map(([x, y]) => `${x},${y}`).join(' ')}
                      fill="none"
                      stroke="#ef4444"
                      strokeWidth={1.2}
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                </svg>
              );
            })()}
            {safeCuts && (
              <svg
                viewBox={`0 0 ${template.pageWidthMm} ${template.pageHeightMm}`}
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 z-20 h-full w-full"
              >
                {safeCuts.map((poly, i) => (
                  <polygon
                    key={i}
                    points={poly.map(([x, y]) => `${x},${y}`).join(' ')}
                    fill="none"
                    stroke="#4ade80"
                    strokeWidth={1}
                    strokeDasharray="3 2"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </svg>
            )}
            {/* Lo que cae afuera del papel no se imprime: oscurecido, y el borde
                del papel marcado con una línea fina. Las marcas y el QR van
                después, en coordenadas del PAPEL (corridas del diseño). */}
            {hasPaper && (
              <svg
                viewBox={`0 0 ${template.pageWidthMm} ${template.pageHeightMm}`}
                preserveAspectRatio="none"
                // Recortada al diseño (sin overflow-visible): así solo oscurece
                // la parte del DISEÑO que cae afuera del papel, nunca el papel.
                className="pointer-events-none absolute inset-0 z-[25] h-full w-full"
              >
                <path
                  fillRule="evenodd"
                  fill="rgba(15,18,24,0.62)"
                  d={`M0 0H${template.pageWidthMm}V${template.pageHeightMm}H0Z `
                    + `M${-paperOffXmm} ${-paperOffYmm}h${paperWmm}v${paperHmm}h${-paperWmm}Z`}
                />
                <rect
                  x={-paperOffXmm}
                  y={-paperOffYmm}
                  width={paperWmm}
                  height={paperHmm}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth={1}
                  strokeDasharray="4 3"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            )}
            {marksPreview && (
              <svg
                viewBox={`0 0 ${marksPreview.W} ${marksPreview.H}`}
                preserveAspectRatio="none"
                className="pointer-events-none absolute z-[26] overflow-visible"
                style={paperSvgStyle}
              >
                {marksPreview.type === 'circle' ? (
                  <>
                    {marksPreview.corners.map(([x, y], i) => (
                      <circle key={`g${i}`} cx={x} cy={y} r={4.5} fill="#ffffff" />
                    ))}
                    {marksPreview.corners.map(([x, y], i) => (
                      <circle key={`b${i}`} cx={x} cy={y} r={2.5} fill="#000000" />
                    ))}
                  </>
                ) : (
                  marksPreview.corners.map(([x, y], i) => {
                    const arm = 10;
                    const sx = x < marksPreview.W / 2 ? 1 : -1;
                    const sy = y < marksPreview.H / 2 ? 1 : -1;
                    return (
                      <g key={i}>
                        <line x1={x} y1={y} x2={x + sx * arm} y2={y} stroke="#000000" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                        <line x1={x} y1={y} x2={x} y2={y + sy * arm} stroke="#000000" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                      </g>
                    );
                  })
                )}
              </svg>
            )}
            {qrPreview && (
              <svg
                viewBox={`0 0 ${paperWmm} ${paperHmm}`}
                preserveAspectRatio="none"
                className="pointer-events-none absolute z-[26] overflow-visible"
                style={paperSvgStyle}
              >
                {/* Quiet zone blanca ~1mm (contraste) */}
                <rect
                  x={qrPreview.xLeftMm - 1}
                  y={qrPreview.yTopMm - 1}
                  width={qrPreview.sizeMm + 2}
                  height={qrPreview.sizeMm + 2}
                  fill="#ffffff"
                />
                {qrPreview.cells.map(([r, c], i) => (
                  <rect
                    key={i}
                    x={qrPreview.xLeftMm + c * qrPreview.moduleMm}
                    y={qrPreview.yTopMm + r * qrPreview.moduleMm}
                    width={qrPreview.moduleMm}
                    height={qrPreview.moduleMm}
                    fill="#000000"
                  />
                ))}
              </svg>
            )}
            {/* Tiradores para mover a mano el troquel interno (agujero). Uniforme
                en toda la grilla: arrastrás cualquiera y se mueven todos. Solo en
                grillas editables con troquel activo (no en plantillas de PDF). */}
            {/* Con corte lineal el agujero no se corta (cutRegen.js): sin tirador. */}
            {onSetTroquelPos && template.temporal && !template.pdfBase64
              && template.troquel?.enabled && Number(template.troquel.diameterMm) > 0
              && !linearCutIgnores(template)
              && (template.cutShape === 'contour'
                ? (face !== 'back' ? contourPieces(template, currentPage ?? 0).filter((b) => b.w > template.troquel.diameterMm && b.h > template.troquel.diameterMm) : [])
                : cells
              ).map((cell, i) => (
                <TroquelHandle
                  key={`troquel-${i}`}
                  cell={cell}
                  troquel={template.troquel}
                  pxPerMm={pxPerMm}
                  onChange={onSetTroquelPos}
                />
              ))}
            {/* Troquelado (líneas de puntos): se ven siempre que la hoja se corte
                y se arrastran a mano. Solo en el frente, que es desde donde está
                dibujado el corte. */}
            {face !== 'back' && template.perforaciones && cutsForPage(template, currentPage ?? 0).length > 0 && (
              <PerforationLayer
                template={template}
                cells={cells}
                pxPerMm={pxPerMm}
                selId={perfSel}
                onSelect={onSelectPerf}
                onChange={onSetPerforations}
              />
            )}
            {/* Tags: mismo tirador para el agujero que agrega la app (solo en el
                frente, que es desde donde está dibujado el corte). */}
            {onSetTagHolePos && isTags && face !== 'back' && tagHole.cut && tagHole.diameterMm > 0
              && tagHoleBoxes.map((box, i) => (
                <TroquelHandle
                  key={`tag-hole-${i}`}
                  cell={box}
                  troquel={tagHole}
                  pxPerMm={pxPerMm}
                  onChange={onSetTagHolePos}
                />
              ))}
          </div>
          </div>
        </div>
      </div>

      {/* Paginador (centrado abajo) */}
      <div className="pointer-events-none absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-md border border-ink-700 bg-ink-900/90 px-2 py-1 text-[11px] text-ink-300 backdrop-blur"
        style={{ pointerEvents: 'auto' }}>
        <button
          type="button"
          disabled={(currentPage ?? 0) <= 0}
          onClick={() => onPageChange?.((currentPage ?? 0) - 1)}
          className="rounded px-1.5 py-0.5 text-ink-200 hover:bg-ink-800 disabled:opacity-30"
          title="Hoja anterior"
        >
          ‹
        </button>
        <span>
          Hoja <span className="text-ink-100">{(currentPage ?? 0) + 1}</span> de{' '}
          <span className="text-ink-100">{totalPages}</span>
        </span>
        <button
          type="button"
          disabled={(currentPage ?? 0) >= totalPages - 1}
          onClick={() => onPageChange?.((currentPage ?? 0) + 1)}
          className="rounded px-1.5 py-0.5 text-ink-200 hover:bg-ink-800 disabled:opacity-30"
          title="Hoja siguiente"
        >
          ›
        </button>
      </div>

      {/* Zoom + tamaño hoja (abajo derecha) */}
      <div className="absolute bottom-3 right-4 flex items-center gap-2 rounded-md border border-ink-700 bg-ink-900/90 px-2 py-1 text-[11px] text-ink-300 backdrop-blur">
        <button
          type="button"
          onClick={zoomOut}
          title="Reducir zoom (Ctrl + rueda hacia abajo)"
          className="rounded px-1.5 py-0.5 text-ink-200 hover:bg-ink-800"
        >
          −
        </button>
        <button
          type="button"
          onClick={zoomReset}
          title="Ajustar a la pantalla"
          className="rounded px-1.5 py-0.5 text-ink-200 hover:bg-ink-800"
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          type="button"
          onClick={zoomIn}
          title="Aumentar zoom (Ctrl + rueda hacia arriba)"
          className="rounded px-1.5 py-0.5 text-ink-200 hover:bg-ink-800"
        >
          +
        </button>
        <span className="ml-1 text-ink-500">
          {hasPaper
            ? `Hoja ${fmtMm(paperWmm)} × ${fmtMm(paperHmm)} mm · diseño ${fmtMm(template.pageWidthMm)} × ${fmtMm(template.pageHeightMm)}`
            : `${Math.round(template.pageWidthMm)} × ${Math.round(template.pageHeightMm)} mm`}
        </span>
      </div>
    </main>
  );
}
