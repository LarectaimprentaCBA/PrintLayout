import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { detectUniformBorder } from '../lib/imageCropTools.js';
import { cropBest, hasBetterSource } from '../lib/cropBest.js';
import { computeStickerContour, contoursToPixelPolys } from '../lib/stickerContour.js';
import { resizeCropRect, nudgeCropRect, setCropSize } from '../lib/cropResize.js';
import { marginMmToPx, placementFor, polysBBox, mmPerPx } from '../lib/contourCrop.js';
import {
  normalizeDeform, isDeformed, changesShape, fitDisplayScale, deformDrag, panAfterRefit,
  visualSquare, deformedPhysicalMm, deformText,
} from '../lib/cropDeform.js';
import { stretchDataUrl } from '../lib/imageStretch.js';
import { useEditHistory } from '../lib/useEditHistory.js';
import ContourCropPreview from './ContourCropPreview.jsx';

// Modal de recorte manual de una imagen del sidebar. Modos:
//   - Rectangular: bbox con handles + boton "Detectar borde".
//   - Circulo: elipse inscrita en el bbox (cuadrado = circulo, rect = ovalo).
//   - Libre (poligonal): poligono con vertices arrastrables.
//   - Contorno: recorta el PNG por la silueta detectada (transparente afuera),
//     con el mismo motor de contorno del corte por contorno del plotter.
// Además, la herramienta "Deformar" estira o achica la imagen de un solo lado
// (como en Corel): se aplica junto con el recorte.
// Adentro de la ventana, Ctrl+Z deshace el último cambio y Ctrl+Y lo rehace.
// Al aplicar se reemplaza dataUrl/width/height de la imagen.

// Convierte un dataUrl a Blob (lo que come computeStickerContour).
async function dataUrlToBlob(dataUrl) {
  const res = await fetch(dataUrl);
  return res.blob();
}

// Contornos (fracciones) → polígonos {x,y} en px (W×H) con offset/huecos, vía el
// motor del corte por contorno (mergeContours). Para cropPolygonFromDataUrl.
function contourClipPolys(contours, W, H, { offsetPx, includeHoles }) {
  return contoursToPixelPolys(contours, W, H, { offsetPx, includeHoles })
    .map((poly) => poly.map(([x, y]) => ({ x, y })))
    .filter((p) => p.length >= 3);
}

const CONTOUR_TOL_DEFAULT = 32;

// Ocho tiradores visibles, como en Corel: cuatro esquinas (proporcional) y
// cuatro lados. Los lados además se agarran desde cualquier punto del borde.
const CORNER_KEYS = ['nw', 'ne', 'se', 'sw'];
const SIDE_KEYS = ['n', 's', 'e', 'w'];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export default function ImageCropModal({ open, image, onApply, onApplyAll, sheetImages = [], samePdfImages = [], getPlacement, onClose, applyAllHint = null }) {
  const W = image?.width ?? 0;
  const H = image?.height ?? 0;
  // Cantidad de imagenes en la hoja (para "aplicar a todas"). Incluye la actual.
  const sheetCount = Array.isArray(sheetImages) ? sheetImages.length : 0;
  // Imagenes del MISMO PDF que la actual (para "aplicar a este PDF"). Puede
  // abarcar varias hojas. Incluye la actual.
  const pdfCount = Array.isArray(samePdfImages) ? samePdfImages.length : 0;

  const [mode, setMode] = useState('rect'); // 'rect' | 'circle' | 'poly' | 'contour'
  const [rect, setRect] = useState(null); // {x,y,w,h} en px de la imagen
  const [poly, setPoly] = useState([]); // [{x,y}, ...] en px
  const [polyClosed, setPolyClosed] = useState(false);
  // Modo "Contorno": params del quita-fondo/silueta (mismos que el corte por contorno).
  const [contourTol, setContourTol] = useState(CONTOUR_TOL_DEFAULT); // 0..128
  const [contourHoles, setContourHoles] = useState(false); // incluir huecos (calado)
  // Borde en MILÍMETROS, medido como queda la imagen en la hoja (+ afuera / − adentro).
  const [contourMm, setContourMm] = useState(0);
  // Lo que informa la vista rápida: caja de la silueta (px de la imagen) y avisos.
  const [contourInfo, setContourInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [detectResult, setDetectResult] = useState(null); // 'ok' | 'fail' | null
  const [error, setError] = useState(null);
  // Progreso del "aplicar a todas" (null = no esta corriendo).
  const [bulkProgress, setBulkProgress] = useState(null); // { done, total }

  // Zoom y pan del viewport. zoom=1 = fit-to-screen.
  // pan en pixeles del viewport (DOM).
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  // Cuántos píxeles de PANTALLA ocupa un píxel de la imagen (con el zoom). Con
  // esto la línea de corte y los tiradores se dibujan SIEMPRE del mismo tamaño en
  // pantalla (1 px la línea), sin engordar al acercar.
  const [pxScale, setPxScale] = useState(1);

  // Deformar: cuánto se estira el ancho (sx) y el alto (sy). 1 = como está.
  const [deform, setDeform] = useState({ sx: 1, sy: 1 });
  const { sx, sy } = deform;
  const deformada = isDeformed(sx, sy);
  // Herramienta "Deformar" prendida: los tiradores estiran la imagen en vez de
  // cambiar el recorte.
  const [deformTool, setDeformTool] = useState(false);
  // Mientras se arrastra un lado, la escala de la vista queda quieta (se vuelve
  // a acomodar al soltar).
  const [fitFijo, setFitFijo] = useState(null);
  const [vent, setVent] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  // Mismo lugar disponible que usa la imagen sin deformar (ver las clases del <img>).
  const fitAhora = fitDisplayScale(W, H, sx, sy, vent.w - 100, vent.h - 220);
  const fit = fitFijo ?? fitAhora;

  const svgRef = useRef(null);
  const viewportRef = useRef(null);
  // Estado de drag in-flight para handles/move/vertices.
  const dragRef = useRef(null);
  // Estado de pan in-flight (middle-click drag).
  const panRef = useRef(null);

  // Reset cuando abre o cambia la imagen.
  useEffect(() => {
    if (!open || !image) return;
    setMode('rect');
    setRect({ x: 0, y: 0, w: W, h: H });
    // Poligono inicial: 4 esquinas (rect completo).
    setPoly([
      { x: 0, y: 0 },
      { x: W, y: 0 },
      { x: W, y: H },
      { x: 0, y: H },
    ]);
    setPolyClosed(true);
    setContourTol(CONTOUR_TOL_DEFAULT);
    setContourHoles(false);
    setContourMm(0);
    setContourInfo(null);
    setDetectResult(null);
    setError(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setDeform({ sx: 1, sy: 1 });
    setDeformTool(false);
    setFitFijo(null);
  }, [open, image?.id, W, H]);

  useEffect(() => {
    if (!open) return undefined;
    const alCambiar = () => setVent({ w: window.innerWidth, h: window.innerHeight });
    alCambiar();
    window.addEventListener('resize', alCambiar);
    return () => window.removeEventListener('resize', alCambiar);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const medir = () => {
      const svg = svgRef.current;
      if (!svg || !(W > 0)) return;
      const ancho = svg.getBoundingClientRect().width; // incluye el zoom
      if (!(ancho > 0)) return;
      const esc = ancho / W;
      setPxScale((prev) => (Math.abs(prev - esc) / esc > 0.01 ? esc : prev));
    };
    medir();
    const svg = svgRef.current;
    let ro = null;
    if (svg && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(medir);
      ro.observe(svg);
    }
    window.addEventListener('resize', medir);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', medir);
    };
  }, [open, image?.id, W, zoom, mode, sx, sy, fit]);

  // Modo Contorno. La vista (ContourCropPreview) es rápida y de baja resolución;
  // el recorte fino se calcula recién al aplicar.
  // Dónde va la imagen en la hoja → para medir el borde en mm.
  const lugar = useMemo(
    () => (image ? placementFor(image, getPlacement?.(image.id) ?? null) : null),
    [image, getPlacement],
  );
  // Milímetros por píxel de la imagen tal como está hoy en la hoja: con esto
  // se muestran en mm las medidas del recorte (rectángulo y círculo).
  const mmPx = useMemo(() => (lugar ? mmPerPx(W, H, lugar) : 0) || 25.4 / 300, [lugar, W, H]);
  // Con la imagen estirada, cada lado tiene su medida.
  const mmPxX = mmPx * sx;
  const mmPxY = mmPx * sy;
  // La pieza que queda (su caja, en px de la imagen): es lo que se agarra para deformar.
  const entera = { x: 0, y: 0, w: W, h: H };
  const cajaUtil = (c) => (c && c.w > 0 && c.h > 0 ? c : null);
  const pieza = (mode === 'rect' || mode === 'circle')
    ? (cajaUtil(rect) ?? entera)
    : mode === 'poly'
      ? ((polyClosed && poly.length >= 3 && cajaUtil(polysBBox([poly]))) || entera)
      : (cajaUtil(contourInfo?.bbox) ?? entera);

  // Deshacer / rehacer (Ctrl+Z / Ctrl+Y) de todo lo que se cambia en la ventana.
  const historial = useEditHistory({
    active: !!open && !!image,
    resetKey: image?.id,
    snapshot: { mode, rect, poly, polyClosed, contourTol, contourHoles, contourMm, sx, sy },
    restore: (s) => {
      setMode(s.mode);
      setRect(s.rect);
      setPoly(Array.isArray(s.poly) ? s.poly : []);
      setPolyClosed(!!s.polyClosed);
      setContourTol(s.contourTol);
      setContourHoles(!!s.contourHoles);
      setContourMm(s.contourMm);
      setDeform(normalizeDeform({ sx: s.sx, sy: s.sy }));
      setDetectResult(null);
      setError(null);
    },
    isHolding: () => !!dragRef.current,
  });

  function elegirModo(m) {
    setDeformTool(false);
    setMode(m);
  }

  function ponerFactor(cual, valor) {
    setDeform((d) => normalizeDeform({ ...d, [cual]: valor }));
  }
  // Borde pedido (mm en la hoja) → px de la imagen, para la vista.
  const contourOffsetPx = useMemo(() => {
    if (mode !== 'contour' || !contourMm || !contourInfo?.bbox || !lugar) return 0;
    return marginMmToPx(contourMm, contourInfo.bbox, W, H, lugar);
  }, [mode, contourMm, contourInfo, lugar, W, H]);

  // La silueta fina de una imagen, con el borde en mm ya pasado a SUS píxeles.
  async function contourPolysFor(img, sw, sh, { tolerance, includeHoles, marginMm }) {
    const sc = await computeStickerContour(await dataUrlToBlob(img.dataUrl), { tolerance });
    const base = contourClipPolys(sc.contours, sw, sh, { offsetPx: 0, includeHoles });
    if (!base.length || !marginMm) return base;
    const donde = placementFor(img, getPlacement?.(img.id) ?? null);
    const off = marginMmToPx(marginMm, polysBBox(base), sw, sh, donde);
    return contourClipPolys(sc.contours, sw, sh, { offsetPx: off, includeHoles });
  }

  // Wheel = zoom centrado en el cursor. Limitamos zoom a [1, 8].
  // Con transform-origin: center, las formulas usan offsets relativos al
  // centro del viewport.
  function handleWheel(e) {
    e.preventDefault();
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rectVp = viewport.getBoundingClientRect();
    const u = e.clientX - rectVp.left - rectVp.width / 2;
    const v = e.clientY - rectVp.top - rectVp.height / 2;
    const delta = -Math.sign(e.deltaY) * 0.18;
    const next = Math.max(1, Math.min(8, zoom * (1 + delta)));
    if (Math.abs(next - zoom) < 0.001) return;
    const k = next / zoom;
    // Mantenemos el punto bajo el cursor fijo: pan' = u*(1-k) + k*pan
    setPan({ x: u * (1 - k) + k * pan.x, y: v * (1 - k) + k * pan.y });
    setZoom(next);
  }

  // Pan: middle-click drag o left-click drag sobre el fondo. Si estamos
  // agregando puntos del poligono (poly abierto), left-click no hace pan
  // — deja pasar el click para que onSvgClick agregue el vertice. Los
  // handles del rect / vertices del poligono hacen stopPropagation en sus
  // onPointerDown, asi que un click sobre ellos nunca llega aca.
  function handleViewportPointerDown(e) {
    if (e.button !== 0 && e.button !== 1) return;
    if (e.button === 0 && mode === 'poly' && !polyClosed) return;
    if (e.button === 1) e.preventDefault();
    panRef.current = {
      startMouse: { x: e.clientX, y: e.clientY },
      startPan: { ...pan },
    };
    window.addEventListener('pointermove', onPanMove);
    window.addEventListener('pointerup', onPanUp);
  }

  function onPanMove(e) {
    const p = panRef.current;
    if (!p) return;
    setPan({
      x: p.startPan.x + (e.clientX - p.startMouse.x),
      y: p.startPan.y + (e.clientY - p.startMouse.y),
    });
  }

  function onPanUp() {
    panRef.current = null;
    window.removeEventListener('pointermove', onPanMove);
    window.removeEventListener('pointerup', onPanUp);
  }

  // Botones de zoom: zoom centrado en el viewport (u=0, v=0).
  function zoomBy(factor) {
    const next = Math.max(1, Math.min(8, zoom * factor));
    if (Math.abs(next - zoom) < 0.001) return;
    const k = next / zoom;
    setPan({ x: k * pan.x, y: k * pan.y });
    setZoom(next);
  }

  function resetZoom() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }

  // Coordenadas del puntero -> coordenadas SVG (px imagen).
  function pointerToImage(e) {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const inv = ctm.inverse();
    const p = pt.matrixTransform(inv);
    return { x: p.x, y: p.y };
  }

  function startMoveRect(e) {
    if (e.button !== 0) return; // dejar pasar middle/right click al viewport
    e.preventDefault();
    e.stopPropagation();
    const p = pointerToImage(e);
    dragRef.current = {
      type: 'rectMove',
      startMouse: p,
      startRect: { ...rect },
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }

  function startResizeRect(e, handle) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const p = pointerToImage(e);
    dragRef.current = {
      type: 'rectResize',
      handle,
      startMouse: p,
      startRect: { ...rect },
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }

  function startDragVertex(e, idx) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    // Se guarda de dónde se lo agarró: el punto no pega un salto hasta el mouse.
    const p = pointerToImage(e);
    const pt = poly[idx];
    dragRef.current = { type: 'polyVertex', idx, dx: pt ? pt.x - p.x : 0, dy: pt ? pt.y - p.y : 0 };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }

  // Herramienta Deformar: se agarra un lado de la pieza.
  function startDeform(e, handle) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = {
      type: 'deform',
      handle,
      x: e.clientX,
      y: e.clientY,
      start: { sx, sy, pan: { ...pan }, zoom, b: fit, W, H, bbox: { ...pieza } },
      ultimo: null,
    };
    setFitFijo(fit);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }

  function onPointerMove(e) {
    const d = dragRef.current;
    if (!d) return;
    if (d.type === 'deform') {
      const r = deformDrag(d.start, d.handle, e.clientX - d.x, e.clientY - d.y);
      const n = normalizeDeform(r);
      d.ultimo = { ...n, pan: r.pan };
      setDeform(n);
      setPan(r.pan);
      return;
    }
    const p = pointerToImage(e);
    if (d.type === 'rectMove') {
      const dx = p.x - d.startMouse.x;
      const dy = p.y - d.startMouse.y;
      const nx = clamp(d.startRect.x + dx, 0, W - d.startRect.w);
      const ny = clamp(d.startRect.y + dy, 0, H - d.startRect.h);
      setRect({ x: nx, y: ny, w: d.startRect.w, h: d.startRect.h });
    } else if (d.type === 'rectResize') {
      // Reglas tipo Corel (ver cropResize.js): lado = ese lado; esquina =
      // proporcional; Alt = esquina libre; Shift = desde el centro.
      setRect(resizeCropRect(d.startRect, d.handle, p, {
        W, H, shift: e.shiftKey, alt: e.altKey,
      }));
    } else if (d.type === 'polyVertex') {
      const nx = clamp(p.x + (d.dx || 0), 0, W);
      const ny = clamp(p.y + (d.dy || 0), 0, H);
      setPoly((prev) =>
        prev.map((pt, i) => (i === d.idx ? { x: nx, y: ny } : pt)),
      );
    }
  }

  function onPointerUp() {
    const d = dragRef.current;
    if (d?.type === 'deform') {
      // Al soltar, la vista se vuelve a acomodar sin que la pieza salte de lugar.
      const fin = d.ultimo ?? d.start;
      const bNew = fitDisplayScale(W, H, fin.sx, fin.sy, vent.w - 100, vent.h - 220);
      setPan(d.start.zoom <= 1.001
        ? { x: 0, y: 0 }
        : panAfterRefit(fin.pan, {
          zoom: d.start.zoom, W, H, bbox: d.start.bbox, sx: fin.sx, sy: fin.sy, bOld: d.start.b, bNew,
        }));
      setFitFijo(null);
    }
    dragRef.current = null;
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
  }

  // En modo poligonal "agregar puntos": click en area vacia agrega vertice.
  // Si se hace click cerca del primer vertice con >=3 puntos -> cerrar.
  function onSvgClick(e) {
    if (deformTool || mode !== 'poly' || polyClosed) return;
    const p = pointerToImage(e);
    if (poly.length >= 3) {
      const first = poly[0];
      const dist = Math.hypot(p.x - first.x, p.y - first.y);
      const threshold = Math.max(W, H) * 0.03;
      if (dist < threshold) {
        setPolyClosed(true);
        return;
      }
    }
    setPoly((prev) => [...prev, { x: clamp(p.x, 0, W), y: clamp(p.y, 0, H) }]);
  }

  // Doble-click cierra el polígono cuando esta abierto.
  function onSvgDblClick(e) {
    if (deformTool || mode !== 'poly' || polyClosed) return;
    if (poly.length >= 3) {
      e.preventDefault();
      setPolyClosed(true);
    }
  }

  // Click en una arista (cuando polyClosed) inserta un vertice nuevo.
  function onEdgeClick(e, segIdx) {
    if (!polyClosed) return;
    e.stopPropagation();
    const p = pointerToImage(e);
    setPoly((prev) => {
      const next = [...prev];
      next.splice(segIdx + 1, 0, { x: p.x, y: p.y });
      return next;
    });
  }

  // Doble-click sobre un vertice lo elimina (si quedan >= 3).
  function onVertexDblClick(e, idx) {
    e.stopPropagation();
    if (!polyClosed) return;
    setPoly((prev) => (prev.length <= 3 ? prev : prev.filter((_, i) => i !== idx)));
  }

  async function handleDetectBorder() {
    if (!image) return;
    setBusy(true);
    setDetectResult(null);
    try {
      const found = await detectUniformBorder(image.dataUrl);
      if (found && found.w > 4 && found.h > 4) {
        setRect(found);
        setDetectResult('ok');
      } else {
        setDetectResult('fail');
      }
    } catch (err) {
      console.error('detectUniformBorder fallo:', err);
      setDetectResult('fail');
    } finally {
      setBusy(false);
    }
  }

  // Cuadrado centrado más grande que entra (para el círculo por defecto).
  function centeredSquare() {
    // Cuadrado como se VE (si la imagen está deformada, ya estirada).
    return visualSquare(W, H, sx, sy);
  }

  // Entrar a modo círculo: si la selección es la imagen entera (o no hay),
  // arrancamos con un cuadrado centrado para que se vea un círculo lindo.
  function enterCircleMode() {
    setDeformTool(false);
    setMode('circle');
    setRect((r) => {
      const isFull = !r || (r.x === 0 && r.y === 0 && r.w === W && r.h === H);
      return isFull ? centeredSquare() : r;
    });
  }

  function handleReset() {
    if (deformTool) {
      setDeform({ sx: 1, sy: 1 });
      return;
    }
    if (mode === 'rect') {
      setRect({ x: 0, y: 0, w: W, h: H });
      setDetectResult(null);
    } else if (mode === 'circle') {
      setRect(centeredSquare());
    } else if (mode === 'contour') {
      setContourTol(CONTOUR_TOL_DEFAULT);
      setContourHoles(false);
      setContourMm(0);
    } else {
      setPoly([
        { x: 0, y: 0 },
        { x: W, y: 0 },
        { x: W, y: H },
        { x: 0, y: H },
      ]);
      setPolyClosed(true);
    }
  }

  function handleStartPoly() {
    setPoly([]);
    setPolyClosed(false);
  }

  async function handleApply() {
    if (!image || busy) return;
    setBusy(true);
    setError(null);
    try {
      let result;
      if (mode === 'rect') {
        if (!rect || rect.w < 2 || rect.h < 2) {
          throw new Error('El rectángulo es demasiado chico.');
        }
        // Si el rect cubre toda la imagen, no hay cambio: cancelamos.
        if (!deformada && rect.x === 0 && rect.y === 0 && rect.w === W && rect.h === H) {
          onClose?.();
          return;
        }
        result = await cropBest(image, { mode: 'rect', rect });
      } else if (mode === 'circle') {
        if (!rect || rect.w < 2 || rect.h < 2) {
          throw new Error('El círculo es demasiado chico.');
        }
        result = await cropBest(image, { mode: 'circle', rect });
      } else if (mode === 'contour') {
        const polys = await contourPolysFor(image, W, H, {
          tolerance: contourTol, includeHoles: contourHoles, marginMm: contourMm,
        });
        if (polys.length === 0) {
          throw new Error('No quedó nada para recortar. Probá sacando menos fondo.');
        }
        result = await cropBest(image, { mode: 'poly', polys, evenOdd: true });
      } else {
        if (!polyClosed || poly.length < 3) {
          throw new Error('Cerrá el polígono antes de aplicar.');
        }
        result = await cropBest(image, { mode: 'poly', polys: poly });
      }
      // Escalado del physicalSizeMm: si la imagen tenia tamaño fisico, lo
      // adaptamos proporcionalmente al recorte. Se usa la PARTE de la imagen que
      // quedó (no los píxeles del resultado: si se volvió a dibujar desde el PDF
      // tiene más píxeles que la zona recortada).
      let physicalSizeMm = image.physicalSizeMm ?? null;
      if (physicalSizeMm && W > 0 && H > 0) {
        physicalSizeMm = deformedPhysicalMm(physicalSizeMm, result.frac, sx, sy);
      }
      // Qué parte quedó y cuánto se deformó (la hoja en blanco lo usa para que lo
      // recortado conserve sus mm aunque se haya vuelto a dibujar desde el PDF).
      const recorte = { frac: result.frac ?? null, sx, sy };
      // Deformada: se estiran de verdad los píxeles de lo que quedó.
      if (changesShape(sx, sy)) {
        result = { ...result, ...(await stretchDataUrl(result.dataUrl, sx / sy)) };
      }
      onApply?.({
        dataUrl: result.dataUrl,
        width: result.width,
        height: result.height,
        physicalSizeMm,
        // Recorte invalida la deteccion previa.
        faces: [],
        autoZoomed: false,
        coverCropRect: null,
        focalPoint: null,
      }, recorte);
      onClose?.();
    } catch (err) {
      console.error('Crop fallo:', err);
      setError(err.message || 'No se pudo aplicar el recorte.');
    } finally {
      setBusy(false);
    }
  }

  // Aplica el MISMO recorte a todas las imagenes de la hoja. El recorte se
  // expresa en coordenadas normalizadas (fracciones del ancho/alto) para que
  // caiga en la MISMA region relativa en cada imagen — pensado para lotes de
  // imagenes iguales (ej. 20 etiquetas del mismo posado, cambia el sabor).
  async function handleApplyAll(targetsArg) {
    if (!image || busy) return;
    // Receta normalizada del recorte actual.
    let recipe;
    if (mode === 'rect' || mode === 'circle') {
      if (!rect || rect.w < 2 || rect.h < 2) {
        setError('El recorte es demasiado chico.');
        return;
      }
      if (!deformada && rect.x === 0 && rect.y === 0 && rect.w === W && rect.h === H) {
        setError('No hay recorte para aplicar (cubre toda la imagen).');
        return;
      }
      recipe = {
        mode,
        nx: rect.x / W, ny: rect.y / H, nw: rect.w / W, nh: rect.h / H,
      };
    } else if (mode === 'contour') {
      // Cada imagen se recorta por SU PROPIA silueta con los mismos ajustes. El
      // borde va en mm: cada una lo pasa a sus píxeles según dónde está en la hoja.
      recipe = {
        mode: 'contour', tolerance: contourTol, includeHoles: contourHoles, marginMm: contourMm,
      };
    } else {
      if (!polyClosed || poly.length < 3) {
        setError('Cerrá el polígono antes de aplicar.');
        return;
      }
      recipe = { mode: 'poly', pts: poly.map((p) => ({ nx: p.x / W, ny: p.y / H })) };
    }

    const targets = Array.isArray(targetsArg) && targetsArg.length
      ? targetsArg
      : (sheetCount > 0 ? sheetImages : [image]);
    setBusy(true);
    setError(null);
    setBulkProgress({ done: 0, total: targets.length });
    try {
      const entries = [];
      for (const item of targets) {
        // Una imagen puede venir "sin abrir" (solo con cargar()): se abre acá,
        // de a una, para no tener todas en memoria a la vez.
        let img = item;
        if (!img?.dataUrl && typeof img?.cargar === 'function') {
          try { img = await img.cargar(); } catch { img = null; }
        }
        const sw = img?.width || 0;
        const sh = img?.height || 0;
        if (!img?.dataUrl || sw < 2 || sh < 2) {
          setBulkProgress({ done: entries.length, total: targets.length });
          continue;
        }
        let result;
        if (recipe.mode === 'rect') {
          const r = { x: recipe.nx * sw, y: recipe.ny * sh, w: recipe.nw * sw, h: recipe.nh * sh };
          result = await cropBest(img, { mode: 'rect', rect: r });
        } else if (recipe.mode === 'circle') {
          const r = { x: recipe.nx * sw, y: recipe.ny * sh, w: recipe.nw * sw, h: recipe.nh * sh };
          result = await cropBest(img, { mode: 'circle', rect: r });
        } else if (recipe.mode === 'contour') {
          const polys = await contourPolysFor(img, sw, sh, recipe);
          if (polys.length === 0) {
            setBulkProgress({ done: entries.length, total: targets.length });
            continue;
          }
          result = await cropBest(img, { mode: 'poly', polys, evenOdd: true });
        } else {
          const pts = recipe.pts.map((p) => ({ x: p.nx * sw, y: p.ny * sh }));
          result = await cropBest(img, { mode: 'poly', polys: pts });
        }
        let physicalSizeMm = img.physicalSizeMm ?? null;
        if (physicalSizeMm && sw > 0 && sh > 0) {
          physicalSizeMm = deformedPhysicalMm(physicalSizeMm, result.frac, sx, sy);
        }
        // La misma deformación para todas.
        if (changesShape(sx, sy)) {
          result = { ...result, ...(await stretchDataUrl(result.dataUrl, sx / sy)) };
        }
        entries.push({
          id: img.id,
          updates: {
            dataUrl: result.dataUrl,
            width: result.width,
            height: result.height,
            physicalSizeMm,
            faces: [],
            autoZoomed: false,
            coverCropRect: null,
            focalPoint: null,
          },
        });
        setBulkProgress({ done: entries.length, total: targets.length });
      }
      onApplyAll?.(entries);
      onClose?.();
    } catch (err) {
      console.error('Apply-all crop fallo:', err);
      setError(err.message || 'No se pudo aplicar a todas.');
    } finally {
      setBusy(false);
      setBulkProgress(null);
    }
  }

  const polyPointsAttr = useMemo(() => {
    if (!poly?.length) return '';
    return poly.map((p) => `${p.x},${p.y}`).join(' ');
  }, [poly]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') { onClose?.(); return; }
      // Flechas: mueven el recuadro de a 1 px (con Shift, de a 10). No cuando se
      // está escribiendo en un casillero.
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (deformTool || (mode !== 'rect' && mode !== 'circle')) return;
      const paso = e.shiftKey ? 10 : 1;
      const mov = {
        ArrowLeft: [-paso, 0], ArrowRight: [paso, 0], ArrowUp: [0, -paso], ArrowDown: [0, paso],
      }[e.key];
      if (!mov) return;
      e.preventDefault();
      setRect((r) => (r ? nudgeCropRect(r, mov[0], mov[1], W, H) : r));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, mode, W, H, deformTool]);

  if (!open || !image) return null;

  // Todo lo que se dibuja encima de la imagen se mide en píxeles de PANTALLA:
  // `u` = 1 px de pantalla expresado en px de la imagen (el SVG usa px de imagen).
  const u = 1 / (pxScale > 0 ? pxScale : 1);
  // Con la imagen deformada, un px de pantalla "para abajo" no mide lo mismo que
  // uno "para el costado" (en px de la imagen): los tiradores usan los dos.
  const uy = u * (sx / sy);
  const handleSize = 9 * u;   // tirador de 9 px
  const handleH = 9 * uy;
  const vertexRY = 6.5 * uy;
  const strokeWidth = u;      // línea de corte de 1 px
  const vertexR = 6.5 * u;      // punto de la forma libre (a la vista)
  const vertexGrab = 15 * u;    // zona para agarrarlo: bastante más grande que el punto
  const vertexGrabY = 15 * uy;
  const dash = `${5 * u} ${5 * u}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-stretch justify-stretch bg-black/80 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="m-4 flex w-full flex-col overflow-hidden rounded-xl border border-ink-700 bg-ink-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-ink-700 px-4 py-2.5">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-ink-100">Recortar imagen</div>
            <div className="truncate text-xs text-ink-400" title={image.name}>
              {image.name} · {W}×{H}px
            </div>
          </div>
          <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-md border border-ink-700 bg-ink-950 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => elegirModo('rect')}
              className={`rounded px-3 py-1 ${
                mode === 'rect'
                  ? 'bg-accent-600 text-white'
                  : 'text-ink-300 hover:bg-ink-800'
              }`}
            >
              Rectángulo
            </button>
            <button
              type="button"
              onClick={enterCircleMode}
              className={`rounded px-3 py-1 ${
                mode === 'circle'
                  ? 'bg-accent-600 text-white'
                  : 'text-ink-300 hover:bg-ink-800'
              }`}
            >
              Círculo
            </button>
            <button
              type="button"
              onClick={() => elegirModo('poly')}
              className={`rounded px-3 py-1 ${
                mode === 'poly'
                  ? 'bg-accent-600 text-white'
                  : 'text-ink-300 hover:bg-ink-800'
              }`}
            >
              Forma libre
            </button>
            <button
              type="button"
              onClick={() => elegirModo('contour')}
              className={`rounded px-3 py-1 ${
                mode === 'contour'
                  ? 'bg-accent-600 text-white'
                  : 'text-ink-300 hover:bg-ink-800'
              }`}
            >
              Contorno
            </button>
          </div>
            <button
              type="button"
              data-accion="deformar"
              onClick={() => setDeformTool((v) => !v)}
              title={deformTool
                ? 'Tocá de nuevo para seguir recortando. La deformación queda puesta.'
                : 'Estirar o achicar la imagen de un solo lado (sin mantener la proporción), como en Corel. Se aplica junto con el recorte.'}
              className={`rounded-md border px-3 py-1.5 text-xs ${
                deformTool
                  ? 'border-amber-400 bg-amber-500 font-semibold text-ink-950'
                  : deformada
                    ? 'border-amber-500/70 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    : 'border-ink-700 bg-ink-950 text-ink-300 hover:bg-ink-800'
              }`}
            >
              Deformar
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-ink-300 hover:bg-ink-800 hover:text-ink-100"
            title="Cancelar"
          >
            ✕
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-700 bg-ink-950 px-4 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {deformTool ? (
              <span className="text-ink-300" data-ayuda="deformar">
                Agarrá un <b className="text-amber-300">lado</b> de la pieza y arrastralo: la imagen se estira o se achica de ese lado solo. También podés escribir la medida abajo.
              </span>
            ) : mode === 'rect' ? (
              <>
                <button
                  type="button"
                  onClick={handleDetectBorder}
                  disabled={busy}
                  className="rounded border border-ink-700 bg-ink-800 px-3 py-1 text-ink-100 hover:border-accent-500 disabled:opacity-50"
                >
                  Detectar borde automáticamente
                </button>
                {detectResult === 'ok' && (
                  <span className="text-emerald-300">
                    Borde detectado, ajustá si hace falta.
                  </span>
                )}
                {detectResult === 'fail' && (
                  <span className="text-amber-300">
                    No se detectó un borde claro. Ajustalo a mano.
                  </span>
                )}
                <span className="text-ink-500">· Esquinas = proporcional · <b>Alt</b> = esquina libre · <b>Shift</b> = desde el centro (los dos lados juntos) · Flechas = mover 1 px</span>
              </>
            ) : mode === 'circle' ? (
              <span className="text-ink-400">
                Las esquinas lo agrandan o achican sin deformarlo; los lados lo estiran a óvalo. <b>Alt</b> = esquina libre · <b>Shift</b> = desde el centro · Flechas = mover 1 px. Lo de afuera queda transparente.
              </span>
            ) : mode === 'poly' ? (
              <>
                <button
                  type="button"
                  onClick={handleStartPoly}
                  className="rounded border border-ink-700 bg-ink-800 px-3 py-1 text-ink-100 hover:border-accent-500"
                >
                  Empezar polígono nuevo
                </button>
                <span className="text-ink-400">
                  {polyClosed
                    ? 'Arrastrá vértices. Click en arista = nuevo punto. Dobleclick en vértice = quitar.'
                    : poly.length === 0
                      ? 'Hacé clic para agregar puntos. Mínimo 3.'
                      : poly.length < 3
                        ? `Faltan ${3 - poly.length} punto${3 - poly.length === 1 ? '' : 's'} para poder cerrar.`
                        : 'Click cerca del primer punto (o doble click) para cerrar.'}
                </span>
              </>
            ) : (
              <>
                <div className="flex items-center gap-1.5 text-ink-300" data-control="fondo">
                  <span title="Qué tan parecido al fondo tiene que ser un color para sacarlo">Cuánto fondo sacar</span>
                  <StepButton label="−" title="Sacar menos fondo" onStep={() => setContourTol((v) => clamp(v - 2, 0, 128))} />
                  <input
                    type="range"
                    name="contornoFondo"
                    min="0"
                    max="128"
                    step="1"
                    value={contourTol}
                    onChange={(e) => setContourTol(Number(e.target.value))}
                    className="h-1.5 w-32 cursor-pointer accent-accent-500"
                  />
                  <StepButton label="+" title="Sacar más fondo" onStep={() => setContourTol((v) => clamp(v + 2, 0, 128))} />
                  <span className="w-6 tabular-nums text-ink-400">{contourTol}</span>
                </div>
                <div className="flex items-center gap-1.5 text-ink-300" data-control="borde">
                  <span title="Cuánto fondo dejar alrededor del dibujo (+) o cuánto comerse del borde (−)">Borde</span>
                  <StepButton label="−" title="Más adentro (0,1 mm)" onStep={() => setContourMm((v) => redondeoMm(v - 0.1))} />
                  <MmNumber name="contornoBorde" value={contourMm} onCommit={(v) => setContourMm(redondeoMm(v))} />
                  <StepButton label="+" title="Más afuera (0,1 mm)" onStep={() => setContourMm((v) => redondeoMm(v + 0.1))} />
                  <span className="text-ink-400">mm</span>
                  <input
                    type="range"
                    min="-5"
                    max="5"
                    step="0.1"
                    value={clamp(contourMm, -5, 5)}
                    onChange={(e) => setContourMm(redondeoMm(Number(e.target.value)))}
                    className="h-1.5 w-28 cursor-pointer accent-accent-500"
                    title="Hacia la izquierda: más adentro. Hacia la derecha: más afuera."
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-1.5 text-ink-300">
                  <input
                    type="checkbox"
                    name="contornoHuecos"
                    checked={contourHoles}
                    onChange={(e) => setContourHoles(e.target.checked)}
                    className="h-3.5 w-3.5 accent-accent-500"
                  />
                  <span>Sacar también el fondo de adentro (huecos)</span>
                </label>
                {contourInfo?.vacia ? (
                  <span className="text-red-300">Así no queda nada: sacá menos fondo.</span>
                ) : contourInfo?.sinFondo ? (
                  <span className="text-amber-300">No encuentro un fondo liso para sacar. Probá sacando más.</span>
                ) : (
                  <span className="text-ink-400">Lo cuadriculado se saca.</span>
                )}
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-0.5 rounded-md border border-ink-700 bg-ink-800 p-0.5">
              <button
                type="button"
                data-accion="deshacer"
                onClick={historial.undo}
                disabled={!historial.canUndo}
                className="rounded px-2 py-0.5 text-ink-300 hover:bg-ink-700 hover:text-ink-100 disabled:opacity-40"
                title="Deshacer el último cambio (Ctrl+Z)"
              >
                ↶ Deshacer
              </button>
              <button
                type="button"
                data-accion="rehacer"
                onClick={historial.redo}
                disabled={!historial.canRedo}
                className="rounded px-2 py-0.5 text-ink-300 hover:bg-ink-700 hover:text-ink-100 disabled:opacity-40"
                title="Rehacer lo que deshiciste (Ctrl+Y)"
              >
                Rehacer ↷
              </button>
            </div>
            <div className="flex items-center gap-0.5 rounded-md border border-ink-700 bg-ink-800 p-0.5">
              <button
                type="button"
                onClick={() => zoomBy(1 / 1.4)}
                disabled={zoom <= 1.001}
                className="rounded px-2 py-0.5 text-ink-300 hover:bg-ink-700 hover:text-ink-100 disabled:opacity-40"
                title="Alejar (también: scroll abajo)"
              >
                −
              </button>
              <button
                type="button"
                onClick={resetZoom}
                disabled={zoom <= 1.001 && pan.x === 0 && pan.y === 0}
                className="min-w-[3.5rem] rounded px-1 py-0.5 text-center text-ink-300 hover:bg-ink-700 hover:text-ink-100 disabled:opacity-40"
                title="Ajustar a la ventana"
              >
                {zoom.toFixed(1)}×
              </button>
              <button
                type="button"
                onClick={() => zoomBy(1.4)}
                disabled={zoom >= 7.99}
                className="rounded px-2 py-0.5 text-ink-300 hover:bg-ink-700 hover:text-ink-100 disabled:opacity-40"
                title="Acercar (también: scroll arriba)"
              >
                +
              </button>
            </div>
            <button
              type="button"
              onClick={handleReset}
              className="rounded border border-ink-700 bg-ink-800 px-3 py-1 text-ink-300 hover:border-accent-500 hover:text-ink-100"
            >
              Restaurar
            </button>
          </div>
        </div>

        {/* Canvas area */}
        <div
          ref={viewportRef}
          className="relative flex flex-1 items-center justify-center overflow-hidden bg-[repeating-conic-gradient(#1a1d24_0%_25%,#0f1115_0%_50%)] bg-[length:24px_24px]"
          onWheel={handleWheel}
          onPointerDown={handleViewportPointerDown}
          style={{
            cursor: panRef.current
              ? 'grabbing'
              : zoom > 1 && !(mode === 'poly' && !polyClosed)
                ? 'grab'
                : 'default',
          }}
        >
          <div
            className="relative flex max-h-full max-w-full items-center justify-center p-4"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: 'center center',
              transition: panRef.current || dragRef.current ? 'none' : undefined,
            }}
          >
            <div className="relative shrink-0">
              <img
                src={image.dataUrl}
                alt=""
                draggable={false}
                className="block max-h-[calc(100vh-220px)] max-w-[calc(100vw-100px)] object-contain"
                style={(deformada || fitFijo != null)
                  ? {
                    userSelect: 'none', width: W * sx * fit, height: H * sy * fit,
                    maxWidth: 'none', maxHeight: 'none', objectFit: 'fill',
                  }
                  : { userSelect: 'none' }}
              />
              {/* Modo Contorno: lo que se saca queda cuadriculado, encima de la imagen. */}
              {mode === 'contour' && (
                <ContourCropPreview
                  imageUrl={image.dataUrl}
                  imgW={W}
                  tolerance={contourTol}
                  holes={contourHoles}
                  offsetPx={contourOffsetPx}
                  pxScale={pxScale}
                  onInfo={setContourInfo}
                  style={{ left: 0, top: 0, width: '100%', height: '100%' }}
                />
              )}
              <svg
                ref={svgRef}
                viewBox={`0 0 ${W} ${H}`}
                preserveAspectRatio="none"
                className="absolute inset-0 h-full w-full"
                // Sin recortar lo que asoma: un punto o tirador justo en el borde de la
                // imagen se ve entero y se puede agarrar también del lado de afuera.
                style={{ overflow: 'visible' }}
                onClick={onSvgClick}
                onDoubleClick={onSvgDblClick}
              >
                {/* Mascara oscura afuera del recorte */}
                <defs>
                  <mask id="cropMask">
                    <rect x="0" y="0" width={W} height={H} fill="white" />
                    {mode === 'rect' && rect && (
                      <rect
                        x={rect.x}
                        y={rect.y}
                        width={rect.w}
                        height={rect.h}
                        fill="black"
                      />
                    )}
                    {mode === 'circle' && rect && (
                      <ellipse
                        cx={rect.x + rect.w / 2}
                        cy={rect.y + rect.h / 2}
                        rx={rect.w / 2}
                        ry={rect.h / 2}
                        fill="black"
                      />
                    )}
                    {mode === 'poly' && polyClosed && poly.length >= 3 && (
                      <polygon points={polyPointsAttr} fill="black" />
                    )}
                  </mask>
                </defs>
                {mode !== 'contour' && (
                  <rect
                    x="0"
                    y="0"
                    width={W}
                    height={H}
                    fill="rgba(0,0,0,0.68)"
                    mask="url(#cropMask)"
                    style={{ pointerEvents: 'none' }}
                  />
                )}

                {/* Modo rectangulo / circulo (mismo bbox con handles) */}
                {(mode === 'rect' || mode === 'circle') && rect && (() => {
                  // Las barras de resize 1D cubren cada lado completo, salvo
                  // un tramo de `corner` en cada punta, que es de la esquina.
                  const corner = 12 * u;
                  const cornerY = 12 * uy;
                  const hitThickness = 10 * u;
                  const hitThicknessY = 10 * uy;
                  const barW = Math.max(0, rect.w - 2 * corner);
                  const barH = Math.max(0, rect.h - 2 * cornerY);
                  return (
                  <g>
                    {/* Línea de corte (no captura): 1 px de pantalla, negra con
                        rayas blancas encima, así se ve sobre cualquier foto. El
                        corte pasa exacto por el medio de esa línea. */}
                    {mode === 'circle' ? (
                      <g fill="none" strokeWidth={strokeWidth} style={{ pointerEvents: 'none' }} data-linea="corte">
                        <ellipse cx={rect.x + rect.w / 2} cy={rect.y + rect.h / 2} rx={rect.w / 2} ry={rect.h / 2} stroke="#000000" />
                        <ellipse cx={rect.x + rect.w / 2} cy={rect.y + rect.h / 2} rx={rect.w / 2} ry={rect.h / 2} stroke="#ffffff" strokeDasharray={dash} />
                      </g>
                    ) : (
                      <>
                        <g stroke="rgba(255,255,255,0.28)" strokeWidth={strokeWidth} style={{ pointerEvents: 'none' }}>
                          <line x1={rect.x + rect.w / 3} y1={rect.y} x2={rect.x + rect.w / 3} y2={rect.y + rect.h} />
                          <line x1={rect.x + (rect.w * 2) / 3} y1={rect.y} x2={rect.x + (rect.w * 2) / 3} y2={rect.y + rect.h} />
                          <line x1={rect.x} y1={rect.y + rect.h / 3} x2={rect.x + rect.w} y2={rect.y + rect.h / 3} />
                          <line x1={rect.x} y1={rect.y + (rect.h * 2) / 3} x2={rect.x + rect.w} y2={rect.y + (rect.h * 2) / 3} />
                        </g>
                        <g fill="none" strokeWidth={strokeWidth} style={{ pointerEvents: 'none' }} data-linea="corte">
                          <rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} stroke="#000000" />
                          <rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} stroke="#ffffff" strokeDasharray={dash} />
                        </g>
                      </>
                    )}
                    {/* Con la herramienta Deformar el recorte queda quieto (solo se ve su línea) */}
                    {!deformTool && (<>
                    {/* Move zone (interior, no invade los bordes) */}
                    <rect
                      x={rect.x + corner}
                      y={rect.y + cornerY}
                      width={Math.max(1, rect.w - 2 * corner)}
                      height={Math.max(1, rect.h - 2 * cornerY)}
                      fill="transparent"
                      style={{ cursor: 'move', pointerEvents: 'all' }}
                      onPointerDown={startMoveRect}
                    />
                    {/* Resize bars: cubren todo el lado (excepto esquinas) */}
                    {SIDE_KEYS.map((side) => {
                      let x, y, w, h, cursor;
                      if (side === 'n') {
                        x = rect.x + corner;
                        y = rect.y - hitThicknessY / 2;
                        w = barW;
                        h = hitThicknessY;
                        cursor = 'ns-resize';
                      } else if (side === 's') {
                        x = rect.x + corner;
                        y = rect.y + rect.h - hitThicknessY / 2;
                        w = barW;
                        h = hitThicknessY;
                        cursor = 'ns-resize';
                      } else if (side === 'w') {
                        x = rect.x - hitThickness / 2;
                        y = rect.y + cornerY;
                        w = hitThickness;
                        h = barH;
                        cursor = 'ew-resize';
                      } else {
                        x = rect.x + rect.w - hitThickness / 2;
                        y = rect.y + cornerY;
                        w = hitThickness;
                        h = barH;
                        cursor = 'ew-resize';
                      }
                      if (w <= 0 || h <= 0) return null;
                      return (
                        <rect
                          key={side}
                          x={x}
                          y={y}
                          width={w}
                          height={h}
                          fill="transparent"
                          style={{ cursor, pointerEvents: 'all' }}
                          onPointerDown={(e) => startResizeRect(e, side)}
                        />
                      );
                    })}
                    {/* Tiradores de los LADOS (visibles, en el medio de cada lado) */}
                    {SIDE_KEYS.map((side) => {
                      const hx = side === 'w' ? rect.x : side === 'e' ? rect.x + rect.w : rect.x + rect.w / 2;
                      const hy = side === 'n' ? rect.y : side === 's' ? rect.y + rect.h : rect.y + rect.h / 2;
                      return (
                        <rect
                          key={`t-${side}`}
                          data-tirador={side}
                          x={hx - handleSize / 2}
                          y={hy - handleH / 2}
                          width={handleSize}
                          height={handleH}
                          fill="#ffffff"
                          stroke="#0b1220"
                          strokeWidth={strokeWidth}
                          style={{ cursor: side === 'n' || side === 's' ? 'ns-resize' : 'ew-resize', pointerEvents: 'all' }}
                          onPointerDown={(e) => startResizeRect(e, side)}
                        />
                      );
                    })}
                    {/* Tiradores de las ESQUINAS: zona de agarre amplia e
                        invisible + cuadradito visible encima. */}
                    {CORNER_KEYS.map((h) => {
                      const hx = h.includes('w') ? rect.x : rect.x + rect.w;
                      const hy = h.includes('n') ? rect.y : rect.y + rect.h;
                      const cursor =
                        h === 'nw' || h === 'se' ? 'nwse-resize' : 'nesw-resize';
                      const agarre = 18 * u;
                      const agarreY = 18 * uy;
                      return (
                        <g key={h}>
                          <rect
                            x={hx - agarre / 2}
                            y={hy - agarreY / 2}
                            width={agarre}
                            height={agarreY}
                            fill="transparent"
                            style={{ cursor, pointerEvents: 'all' }}
                            onPointerDown={(e) => startResizeRect(e, h)}
                          />
                          <rect
                            data-tirador={h}
                            x={hx - handleSize / 2}
                            y={hy - handleH / 2}
                            width={handleSize}
                            height={handleH}
                            fill="#ffffff"
                            stroke="#0b1220"
                            strokeWidth={strokeWidth}
                            style={{ pointerEvents: 'none' }}
                          />
                        </g>
                      );
                    })}
                    </>)}
                  </g>
                  );
                })()}

                {/* Modo poligonal */}
                {mode === 'poly' && (
                  <g>
                    {/* Lineas */}
                    {poly.length >= 2 && (
                      <polyline
                        points={polyPointsAttr + (polyClosed && poly.length >= 3 ? ` ${poly[0].x},${poly[0].y}` : '')}
                        fill="none"
                        stroke="#7dd3fc"
                        strokeWidth={strokeWidth}
                        style={{ pointerEvents: 'none' }}
                      />
                    )}
                    {/* Hitbox por arista (para insertar puntos) */}
                    {!deformTool && polyClosed && poly.map((p, i) => {
                      const next = poly[(i + 1) % poly.length];
                      return (
                        <line
                          key={`edge-${i}`}
                          x1={p.x}
                          y1={p.y}
                          x2={next.x}
                          y2={next.y}
                          stroke="transparent"
                          strokeWidth={8 * u}
                          style={{ cursor: 'copy' }}
                          onClick={(e) => onEdgeClick(e, i)}
                        />
                      );
                    })}
                    {/* Vertices */}
                    {!deformTool && poly.map((p, i) => (
                      <g key={`v-${i}`} data-punto={i}>
                        {/* Zona de agarre amplia e invisible (solo con la forma ya cerrada:
                            mientras se dibuja, un clic cerca tiene que poder poner otro punto). */}
                        {polyClosed && (
                          <ellipse
                            data-agarre="punto"
                            cx={p.x}
                            cy={p.y}
                            rx={vertexGrab}
                            ry={vertexGrabY}
                            fill="transparent"
                            style={{ cursor: 'grab' }}
                            onPointerDown={(e) => startDragVertex(e, i)}
                            onDoubleClick={(e) => onVertexDblClick(e, i)}
                          />
                        )}
                        <ellipse
                          cx={p.x}
                          cy={p.y}
                          rx={vertexR}
                          ry={vertexRY}
                          fill={i === 0 && !polyClosed ? '#fbbf24' : '#ffffff'}
                          stroke="#0284c7"
                          strokeWidth={strokeWidth * 2}
                          style={{ cursor: 'grab' }}
                          onPointerDown={(e) => startDragVertex(e, i)}
                          onDoubleClick={(e) => onVertexDblClick(e, i)}
                        />
                      </g>
                    ))}
                  </g>
                )}

                {/* Herramienta Deformar: se agarra un lado de la pieza y la imagen se estira */}
                {deformTool && (() => {
                  const b = pieza;
                  const tw = 11 * u;
                  const th = 11 * uy;
                  const gx = 14 * u;
                  const gy = 14 * uy;
                  return (
                    <g data-herramienta="deformar">
                      <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" stroke="#000000" strokeWidth={strokeWidth} style={{ pointerEvents: 'none' }} />
                      <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" stroke="#fbbf24" strokeWidth={strokeWidth} strokeDasharray={dash} style={{ pointerEvents: 'none' }} data-caja="pieza" />
                      {SIDE_KEYS.map((side) => {
                        const vertical = side === 'n' || side === 's';
                        const cursor = vertical ? 'ns-resize' : 'ew-resize';
                        const hx = side === 'w' ? b.x : side === 'e' ? b.x + b.w : b.x + b.w / 2;
                        const hy = side === 'n' ? b.y : side === 's' ? b.y + b.h : b.y + b.h / 2;
                        return (
                          <g key={`d-${side}`}>
                            {/* todo el lado sirve para agarrar */}
                            <rect
                              x={vertical ? b.x : hx - gx / 2}
                              y={vertical ? hy - gy / 2 : b.y}
                              width={vertical ? b.w : gx}
                              height={vertical ? gy : b.h}
                              fill="transparent"
                              style={{ cursor, pointerEvents: 'all' }}
                              onPointerDown={(e) => startDeform(e, side)}
                            />
                            <rect
                              data-deformar={side}
                              x={hx - tw / 2}
                              y={hy - th / 2}
                              width={tw}
                              height={th}
                              fill="#fbbf24"
                              stroke="#0b1220"
                              strokeWidth={strokeWidth}
                              style={{ cursor, pointerEvents: 'all' }}
                              onPointerDown={(e) => startDeform(e, side)}
                            />
                          </g>
                        );
                      })}
                    </g>
                  );
                })()}

              </svg>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-ink-700 bg-ink-900 px-4 py-3 text-sm">
          <div className="text-xs text-ink-400">
            {deformTool && (
              <span className="inline-flex items-center gap-1.5" data-campo="medidaDeformada">
                Queda de:
                <CropMm
                  name="deformarAncho"
                  title="Ancho de la pieza ya deformada, en milímetros. Escribí el número y Enter."
                  px={pieza.w}
                  mmPx={mmPxX}
                  onCommitPx={(v) => ponerFactor('sx', (sx * v) / pieza.w)}
                  onDeltaPx={(d) => ponerFactor('sx', (sx * (pieza.w + d)) / pieza.w)}
                />
                ×
                <CropMm
                  name="deformarAlto"
                  title="Alto de la pieza ya deformada, en milímetros. Escribí el número y Enter."
                  px={pieza.h}
                  mmPx={mmPxY}
                  onCommitPx={(v) => ponerFactor('sy', (sy * v) / pieza.h)}
                  onDeltaPx={(d) => ponerFactor('sy', (sy * (pieza.h + d)) / pieza.h)}
                />
                mm
                <button
                  type="button"
                  data-accion="sin-deformar"
                  onClick={() => setDeform({ sx: 1, sy: 1 })}
                  disabled={!deformada}
                  className="ml-1 rounded border border-ink-700 bg-ink-800 px-2 py-0.5 text-ink-200 hover:border-accent-500 disabled:opacity-40"
                  title="Volver a la forma original de la imagen"
                >
                  Sin deformar
                </button>
              </span>
            )}
            {!deformTool && (mode === 'rect' || mode === 'circle') && rect && (
              <span className="inline-flex items-center gap-1.5" data-campo="medidaRecorte">
                {mode === 'rect' ? 'Recorte:' : 'Círculo:'}
                <CropMm
                  name="recorteAncho"
                  title="Ancho del recorte en milímetros. Escribí el número y Enter."
                  px={rect.w}
                  mmPx={mmPxX}
                  onCommitPx={(v) => setRect((r) => (r ? setCropSize(r, { w: v }, W, H) : r))}
                  onDeltaPx={(d) => setRect((r) => (r ? setCropSize(r, { w: r.w + d }, W, H) : r))}
                />
                ×
                <CropMm
                  name="recorteAlto"
                  title="Alto del recorte en milímetros. Escribí el número y Enter."
                  px={rect.h}
                  mmPx={mmPxY}
                  onCommitPx={(v) => setRect((r) => (r ? setCropSize(r, { h: v }, W, H) : r))}
                  onDeltaPx={(d) => setRect((r) => (r ? setCropSize(r, { h: r.h + d }, W, H) : r))}
                />
                mm{' '}
                <span className="text-ink-500" data-campo="medidaEntera">
                  (la imagen entera mide {fmtMm(W * mmPxX)} × {fmtMm(H * mmPxY)} mm
                  {lugar?.origen === 'hoja' ? ' en la hoja' : lugar?.origen === 'fisico' ? '' : ' impresa a 300 ppp'})
                </span>
              </span>
            )}
            {!deformTool && mode === 'poly' && (
              <>Polígono: {poly.length} {poly.length === 1 ? 'punto' : 'puntos'}{polyClosed ? ' (cerrado)' : ' (abierto)'}</>
            )}
            {!deformTool && mode === 'contour' && (
              <span data-pie="contorno">Recorta por la silueta del dibujo. Borde {contourMm > 0 ? '+' : ''}{contourMm.toFixed(1).replace('.', ',')} mm{' '}
                <span className="text-ink-500">
                  {lugar?.origen === 'hoja' ? '(medido como queda en la hoja)'
                    : lugar?.origen === 'fisico' ? '(medido al tamaño real de la imagen)'
                      : '(la imagen todavía no está en la hoja: medido como impresa a 300 ppp)'}
                </span>
              </span>
            )}
            {deformada && (
              <span data-aviso="deformada" className="ml-3 text-amber-300">Deformada: {deformText(sx, sy)}.</span>
            )}
            {bulkProgress && (
              <span className="ml-3 text-accent-300">Aplicando a todas… {bulkProgress.done}/{bulkProgress.total}</span>
            )}
            {error && <span className="ml-3 text-red-300">{error}</span>}
            {!error && hasBetterSource(image) && (
              <span
                data-aviso="fuente-pdf"
                className="ml-3 text-emerald-300"
                title="Esta imagen es una página de PDF. Al aplicar, la parte que recortes se vuelve a dibujar desde el PDF con toda la definición (no se recortan los píxeles de la hoja achicada)."
              >
                Viene de un PDF: el recorte sale con toda la definición.
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-ink-100 hover:border-ink-500 disabled:opacity-50"
            >
              Cancelar
            </button>
            {onApplyAll && pdfCount > 1 && pdfCount < sheetCount && (
              <button
                type="button"
                onClick={() => handleApplyAll(samePdfImages)}
                disabled={busy || (mode === 'poly' && (!polyClosed || poly.length < 3))}
                className="rounded border border-amber-500 bg-amber-500/15 px-4 py-1.5 font-medium text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                title={`Aplica este mismo recorte SOLO a las ${pdfCount} imágenes de este PDF (aunque estén en varias hojas). Se puede deshacer con Ctrl+Z.`}
              >
                {busy ? 'Procesando…' : `Aplicar a este PDF (${pdfCount})`}
              </button>
            )}
            {onApplyAll && sheetCount > 1 && (
              <button
                type="button"
                onClick={() => handleApplyAll(sheetImages)}
                disabled={busy || (mode === 'poly' && (!polyClosed || poly.length < 3))}
                className="rounded border border-accent-500 bg-accent-500/15 px-4 py-1.5 font-medium text-accent-200 hover:bg-accent-500/25 disabled:opacity-50"
                title={applyAllHint || `Aplica este mismo recorte a TODAS las ${sheetCount} imágenes de la hoja/documento. Se puede deshacer con Ctrl+Z.`}
              >
                {busy ? 'Procesando…' : `Aplicar a todas (${sheetCount})`}
              </button>
            )}
            <button
              type="button"
              onClick={handleApply}
              disabled={busy || (mode === 'poly' && (!polyClosed || poly.length < 3))}
              className="rounded bg-accent-600 px-4 py-1.5 font-medium text-white hover:bg-accent-500 disabled:opacity-50"
            >
              {busy ? 'Procesando…' : 'Aplicar recorte'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function fmtMm(v) {
  return (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');
}

// Casillero para escribir una medida del recorte en MILÍMETROS (como mide hoy
// la imagen en la hoja), con botones para subir y bajar de a medio milímetro.
// Aplica al salir o con Enter; un valor inválido vuelve al que estaba. Por
// dentro el recorte sigue en píxeles de la imagen: `mmPx` hace la conversión.
function CropMm({ px, mmPx, onCommitPx, onDeltaPx, name, title, step = 0.5 }) {
  const mm = px * mmPx;
  const shown = fmtMm(mm);
  const [text, setText] = useState(shown);
  useEffect(() => { setText(shown); }, [shown]);
  const commit = () => {
    const n = parseFloat(String(text).replace(',', '.'));
    if (Number.isFinite(n) && n > 0 && Math.abs(n - mm) >= 0.05) onCommitPx(n / mmPx);
    else setText(shown);
  };
  return (
    <span className="inline-flex items-center gap-1">
      <StepButton label="−" title={'Achicar ' + fmtMm(step) + ' mm'} onStep={() => onDeltaPx(-step / mmPx)} />
      <input
        name={name}
        type="text"
        inputMode="decimal"
        value={text}
        title={title}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); onDeltaPx(step / mmPx); }
          else if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); onDeltaPx(-step / mmPx); }
        }}
        className="w-14 rounded border border-ink-700 bg-ink-950 px-1.5 py-0.5 text-right text-xs text-ink-100 outline-none focus:border-accent-500"
      />
      <StepButton label="+" title={'Agrandar ' + fmtMm(step) + ' mm'} onStep={() => onDeltaPx(step / mmPx)} />
    </span>
  );
}

// Borde en mm a un decimal, entre −20 y +20.
function redondeoMm(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(clamp(n, -20, 20) * 10) / 10;
}

// Botón de subir/bajar de a un paso. Si se deja apretado, sigue.
function StepButton({ label, title, onStep }) {
  const timers = useRef({ t: null, i: null });
  // Siempre el paso de AHORA: al dejarlo apretado no repite uno viejo.
  const paso = useRef(onStep);
  paso.current = onStep;
  const soltar = () => {
    clearTimeout(timers.current.t);
    clearInterval(timers.current.i);
    timers.current = { t: null, i: null };
  };
  useEffect(() => soltar, []);
  return (
    <button
      type="button"
      title={title}
      data-paso={label === '+' ? 'mas' : 'menos'}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        soltar();
        timers.current.t = setTimeout(() => { timers.current.i = setInterval(() => paso.current(), 70); }, 380);
      }}
      onPointerUp={soltar}
      onPointerLeave={soltar}
      onPointerCancel={soltar}
      onClick={onStep}
      className="h-5 w-5 rounded border border-ink-700 bg-ink-800 text-center text-xs leading-none text-ink-200 hover:border-accent-500 hover:text-white"
    >
      {label}
    </button>
  );
}

// Casillero para escribir el borde en mm (acepta coma o punto). Aplica al
// salir o con Enter; flechas arriba/abajo = 0,1 mm.
function MmNumber({ value, onCommit, name }) {
  const shown = value.toFixed(1).replace('.', ',');
  const [text, setText] = useState(shown);
  useEffect(() => { setText(shown); }, [shown]);
  const commit = () => {
    const n = parseFloat(String(text).replace(',', '.'));
    if (Number.isFinite(n)) onCommit(n);
    else setText(shown);
  };
  return (
    <input
      name={name}
      type="text"
      inputMode="decimal"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); onCommit(value + 0.1); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); onCommit(value - 0.1); }
      }}
      className="w-12 rounded border border-ink-700 bg-ink-950 px-1.5 py-0.5 text-right text-xs text-ink-100 outline-none focus:border-accent-500"
    />
  );
}
