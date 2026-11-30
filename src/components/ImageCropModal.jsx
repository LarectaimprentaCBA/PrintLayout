import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  cropRectFromDataUrl,
  cropPolygonFromDataUrl,
  cropEllipseFromDataUrl,
  detectUniformBorder,
} from '../lib/imageCropTools.js';
import { computeStickerContour, contoursToPixelPolys } from '../lib/stickerContour.js';
import { resizeCropRect, nudgeCropRect, setCropSize } from '../lib/cropResize.js';
import ContourTolerancePreview from './ContourTolerancePreview.jsx';

// Modal de recorte manual de una imagen del sidebar. Modos:
//   - Rectangular: bbox con handles + boton "Detectar borde".
//   - Circulo: elipse inscrita en el bbox (cuadrado = circulo, rect = ovalo).
//   - Libre (poligonal): poligono con vertices arrastrables.
//   - Contorno: recorta el PNG por la silueta detectada (transparente afuera),
//     con el mismo motor de contorno del corte por contorno del plotter.
// Al aplicar se reemplaza dataUrl/width/height de la imagen (no reversible).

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

export default function ImageCropModal({ open, image, onApply, onApplyAll, sheetImages = [], samePdfImages = [], onClose }) {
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
  const [contourOffset, setContourOffset] = useState(0); // offset en px (+ afuera / − adentro)
  // Silueta trazada (fracciones) para la tolerancia actual — se re-mapea al toque
  // al mover offset/huecos (mergeContours), sin re-trazar (potrace es lo caro).
  const [tracedContours, setTracedContours] = useState(null);
  const [contourTracing, setContourTracing] = useState(false);
  const [contourErr, setContourErr] = useState(null);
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
    setContourOffset(0);
    setTracedContours(null);
    setContourErr(null);
    setDetectResult(null);
    setError(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [open, image?.id, W, H]);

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
  }, [open, image?.id, W, zoom, mode]);

  // Modo Contorno: trazar la silueta (potrace) al abrir / cambiar tolerancia.
  // Debounced: el trazado es lo caro; el offset/huecos NO re-traza (re-mapea).
  useEffect(() => {
    if (!open || !image || mode !== 'contour') return undefined;
    let cancelled = false;
    setContourTracing(true);
    const timer = setTimeout(async () => {
      try {
        const blob = await dataUrlToBlob(image.dataUrl);
        const sc = await computeStickerContour(blob, { tolerance: contourTol });
        if (cancelled) return;
        setTracedContours(sc.contours);
        setContourErr(null);
      } catch (err) {
        if (cancelled) return;
        console.error('Contorno (trazado) falló:', err);
        setTracedContours(null);
        setContourErr('No se pudo detectar la silueta.');
      } finally {
        if (!cancelled) setContourTracing(false);
      }
    }, 260);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [open, image?.id, mode, contourTol]);

  // Línea roja del corte = silueta trazada + offset/huecos (re-mapeo instantáneo).
  const contourLines = useMemo(() => {
    if (mode !== 'contour' || !tracedContours || W < 1 || H < 1) return [];
    try {
      return contoursToPixelPolys(tracedContours, W, H, { offsetPx: contourOffset, includeHoles: contourHoles });
    } catch (err) {
      console.error('Contorno (mapeo) falló:', err);
      return [];
    }
  }, [mode, tracedContours, contourOffset, contourHoles, W, H]);

  // Rango del slider de offset, proporcional al tamaño de la imagen.
  const contourMaxOff = Math.max(8, Math.round(Math.min(W, H) * 0.12));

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
    dragRef.current = { type: 'polyVertex', idx };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }

  function onPointerMove(e) {
    const d = dragRef.current;
    if (!d) return;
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
      const nx = clamp(p.x, 0, W);
      const ny = clamp(p.y, 0, H);
      setPoly((prev) =>
        prev.map((pt, i) => (i === d.idx ? { x: nx, y: ny } : pt)),
      );
    }
  }

  function onPointerUp() {
    dragRef.current = null;
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
  }

  // En modo poligonal "agregar puntos": click en area vacia agrega vertice.
  // Si se hace click cerca del primer vertice con >=3 puntos -> cerrar.
  function onSvgClick(e) {
    if (mode !== 'poly' || polyClosed) return;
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
    if (mode !== 'poly' || polyClosed) return;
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
    const side = Math.min(W, H);
    return { x: (W - side) / 2, y: (H - side) / 2, w: side, h: side };
  }

  // Entrar a modo círculo: si la selección es la imagen entera (o no hay),
  // arrancamos con un cuadrado centrado para que se vea un círculo lindo.
  function enterCircleMode() {
    setMode('circle');
    setRect((r) => {
      const isFull = !r || (r.x === 0 && r.y === 0 && r.w === W && r.h === H);
      return isFull ? centeredSquare() : r;
    });
  }

  function handleReset() {
    if (mode === 'rect') {
      setRect({ x: 0, y: 0, w: W, h: H });
      setDetectResult(null);
    } else if (mode === 'circle') {
      setRect(centeredSquare());
    } else if (mode === 'contour') {
      setContourTol(CONTOUR_TOL_DEFAULT);
      setContourHoles(false);
      setContourOffset(0);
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
        if (rect.x === 0 && rect.y === 0 && rect.w === W && rect.h === H) {
          onClose?.();
          return;
        }
        result = await cropRectFromDataUrl(image.dataUrl, rect);
      } else if (mode === 'circle') {
        if (!rect || rect.w < 2 || rect.h < 2) {
          throw new Error('El círculo es demasiado chico.');
        }
        result = await cropEllipseFromDataUrl(image.dataUrl, rect);
      } else if (mode === 'contour') {
        // Reusar la silueta ya trazada si es la de la tolerancia actual; si no
        // (p.ej. click antes de que termine el debounce), trazar fresco.
        const contours = tracedContours || (await computeStickerContour(await dataUrlToBlob(image.dataUrl), { tolerance: contourTol })).contours;
        const polys = contourClipPolys(contours, W, H, { offsetPx: contourOffset, includeHoles: contourHoles });
        if (polys.length === 0) {
          throw new Error('No se detectó una silueta. Probá ajustando la tolerancia.');
        }
        result = await cropPolygonFromDataUrl(image.dataUrl, polys, { evenOdd: true });
      } else {
        if (!polyClosed || poly.length < 3) {
          throw new Error('Cerrá el polígono antes de aplicar.');
        }
        result = await cropPolygonFromDataUrl(image.dataUrl, poly);
      }
      // Escalado del physicalSizeMm: si la imagen tenia tamaño fisico, lo
      // adaptamos proporcionalmente al recorte.
      let physicalSizeMm = image.physicalSizeMm ?? null;
      if (physicalSizeMm && W > 0 && H > 0) {
        physicalSizeMm = {
          w: physicalSizeMm.w * (result.width / W),
          h: physicalSizeMm.h * (result.height / H),
        };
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
      });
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
      if (rect.x === 0 && rect.y === 0 && rect.w === W && rect.h === H) {
        setError('No hay recorte para aplicar (cubre toda la imagen).');
        return;
      }
      recipe = {
        mode,
        nx: rect.x / W, ny: rect.y / H, nw: rect.w / W, nh: rect.h / H,
      };
    } else if (mode === 'contour') {
      // Cada imagen se recorta por SU PROPIA silueta con los mismos params
      // (tolerancia + huecos + offset). En un lote de iguales da el mismo recorte.
      // El offset se normaliza al tamaño de cada imagen (fracción del lado menor).
      recipe = {
        mode: 'contour', tolerance: contourTol, includeHoles: contourHoles,
        offsetFrac: contourOffset / Math.max(1, Math.min(W, H)),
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
      for (const img of targets) {
        const sw = img?.width || 0;
        const sh = img?.height || 0;
        if (!img?.dataUrl || sw < 2 || sh < 2) {
          setBulkProgress({ done: entries.length, total: targets.length });
          continue;
        }
        let result;
        if (recipe.mode === 'rect') {
          const r = { x: recipe.nx * sw, y: recipe.ny * sh, w: recipe.nw * sw, h: recipe.nh * sh };
          result = await cropRectFromDataUrl(img.dataUrl, r);
        } else if (recipe.mode === 'circle') {
          const r = { x: recipe.nx * sw, y: recipe.ny * sh, w: recipe.nw * sw, h: recipe.nh * sh };
          result = await cropEllipseFromDataUrl(img.dataUrl, r);
        } else if (recipe.mode === 'contour') {
          const blob = await dataUrlToBlob(img.dataUrl);
          const sc = await computeStickerContour(blob, { tolerance: recipe.tolerance });
          const offPx = (recipe.offsetFrac || 0) * Math.min(sw, sh);
          const polys = contourClipPolys(sc.contours, sw, sh, { offsetPx: offPx, includeHoles: recipe.includeHoles });
          if (polys.length === 0) {
            setBulkProgress({ done: entries.length, total: targets.length });
            continue;
          }
          result = await cropPolygonFromDataUrl(img.dataUrl, polys, { evenOdd: true });
        } else {
          const pts = recipe.pts.map((p) => ({ x: p.nx * sw, y: p.ny * sh }));
          result = await cropPolygonFromDataUrl(img.dataUrl, pts);
        }
        let physicalSizeMm = img.physicalSizeMm ?? null;
        if (physicalSizeMm && sw > 0 && sh > 0) {
          physicalSizeMm = {
            w: physicalSizeMm.w * (result.width / sw),
            h: physicalSizeMm.h * (result.height / sh),
          };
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
      if (mode !== 'rect' && mode !== 'circle') return;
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
  }, [open, onClose, mode, W, H]);

  if (!open || !image) return null;

  // Todo lo que se dibuja encima de la imagen se mide en píxeles de PANTALLA:
  // `u` = 1 px de pantalla expresado en px de la imagen (el SVG usa px de imagen).
  const u = 1 / (pxScale > 0 ? pxScale : 1);
  const handleSize = 9 * u;   // tirador de 9 px
  const strokeWidth = u;      // línea de corte de 1 px
  const vertexR = 5 * u;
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
          <div className="flex items-center gap-1 rounded-md border border-ink-700 bg-ink-950 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode('rect')}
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
              onClick={() => setMode('poly')}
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
              onClick={() => setMode('contour')}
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
            {mode === 'rect' ? (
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
                <label className="flex items-center gap-2 text-ink-300">
                  <span>Tolerancia</span>
                  <input
                    type="range"
                    min="0"
                    max="128"
                    step="1"
                    value={contourTol}
                    onChange={(e) => setContourTol(Number(e.target.value))}
                    className="h-1.5 w-40 cursor-pointer accent-accent-500"
                  />
                  <span className="w-8 tabular-nums text-ink-400">{contourTol}</span>
                </label>
                <label className="flex items-center gap-2 text-ink-300">
                  <span>Margen</span>
                  <input
                    type="range"
                    min={-contourMaxOff}
                    max={contourMaxOff}
                    step="1"
                    value={clamp(contourOffset, -contourMaxOff, contourMaxOff)}
                    onChange={(e) => setContourOffset(Number(e.target.value))}
                    className="h-1.5 w-40 cursor-pointer accent-accent-500"
                  />
                  <span className="w-16 tabular-nums text-ink-400">
                    {contourOffset > 0 ? `+${contourOffset}` : contourOffset}px
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5 text-ink-300">
                  <input
                    type="checkbox"
                    checked={contourHoles}
                    onChange={(e) => setContourHoles(e.target.checked)}
                    className="h-3.5 w-3.5 accent-accent-500"
                  />
                  <span>Calado (huecos transparentes)</span>
                </label>
                {contourTracing ? (
                  <span className="text-accent-300">Detectando silueta…</span>
                ) : contourErr ? (
                  <span className="text-red-300">{contourErr}</span>
                ) : (
                  <span className="text-ink-400">
                    La línea roja es el corte. Tolerancia: silueta. Margen: − adentro / + afuera.
                  </span>
                )}
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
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
            <div className="relative">
              <img
                src={image.dataUrl}
                alt=""
                draggable={false}
                className="block max-h-[calc(100vh-220px)] max-w-[calc(100vw-100px)] object-contain"
                style={{ userSelect: 'none' }}
              />
              {/* Preview en vivo de la silueta (modo Contorno) — rojo sobre lo que queda. */}
              {mode === 'contour' && (
                <ContourTolerancePreview
                  imageUrl={image.dataUrl}
                  tolerance={contourTol}
                  includeHoles={contourHoles}
                  style={{ left: 0, top: 0, width: '100%', height: '100%' }}
                />
              )}
              <svg
                ref={svgRef}
                viewBox={`0 0 ${W} ${H}`}
                preserveAspectRatio="none"
                className="absolute inset-0 h-full w-full"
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
                  const hitThickness = 10 * u;
                  const barW = Math.max(0, rect.w - 2 * corner);
                  const barH = Math.max(0, rect.h - 2 * corner);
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
                    {/* Move zone (interior, no invade los bordes) */}
                    <rect
                      x={rect.x + corner}
                      y={rect.y + corner}
                      width={Math.max(1, rect.w - 2 * corner)}
                      height={Math.max(1, rect.h - 2 * corner)}
                      fill="transparent"
                      style={{ cursor: 'move', pointerEvents: 'all' }}
                      onPointerDown={startMoveRect}
                    />
                    {/* Resize bars: cubren todo el lado (excepto esquinas) */}
                    {SIDE_KEYS.map((side) => {
                      let x, y, w, h, cursor;
                      if (side === 'n') {
                        x = rect.x + corner;
                        y = rect.y - hitThickness / 2;
                        w = barW;
                        h = hitThickness;
                        cursor = 'ns-resize';
                      } else if (side === 's') {
                        x = rect.x + corner;
                        y = rect.y + rect.h - hitThickness / 2;
                        w = barW;
                        h = hitThickness;
                        cursor = 'ns-resize';
                      } else if (side === 'w') {
                        x = rect.x - hitThickness / 2;
                        y = rect.y + corner;
                        w = hitThickness;
                        h = barH;
                        cursor = 'ew-resize';
                      } else {
                        x = rect.x + rect.w - hitThickness / 2;
                        y = rect.y + corner;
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
                          y={hy - handleSize / 2}
                          width={handleSize}
                          height={handleSize}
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
                      return (
                        <g key={h}>
                          <rect
                            x={hx - agarre / 2}
                            y={hy - agarre / 2}
                            width={agarre}
                            height={agarre}
                            fill="transparent"
                            style={{ cursor, pointerEvents: 'all' }}
                            onPointerDown={(e) => startResizeRect(e, h)}
                          />
                          <rect
                            data-tirador={h}
                            x={hx - handleSize / 2}
                            y={hy - handleSize / 2}
                            width={handleSize}
                            height={handleSize}
                            fill="#ffffff"
                            stroke="#0b1220"
                            strokeWidth={strokeWidth}
                            style={{ pointerEvents: 'none' }}
                          />
                        </g>
                      );
                    })}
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
                    {polyClosed && poly.map((p, i) => {
                      const next = poly[(i + 1) % poly.length];
                      return (
                        <line
                          key={`edge-${i}`}
                          x1={p.x}
                          y1={p.y}
                          x2={next.x}
                          y2={next.y}
                          stroke="transparent"
                          strokeWidth={vertexR * 1.4}
                          style={{ cursor: 'copy' }}
                          onClick={(e) => onEdgeClick(e, i)}
                        />
                      );
                    })}
                    {/* Vertices */}
                    {poly.map((p, i) => (
                      <circle
                        key={`v-${i}`}
                        cx={p.x}
                        cy={p.y}
                        r={vertexR}
                        fill={i === 0 && !polyClosed ? '#fbbf24' : '#7dd3fc'}
                        stroke="#0c4a6e"
                        strokeWidth={strokeWidth * 0.6}
                        style={{ cursor: 'grab' }}
                        onPointerDown={(e) => startDragVertex(e, i)}
                        onDoubleClick={(e) => onVertexDblClick(e, i)}
                      />
                    ))}
                  </g>
                )}

                {/* Modo contorno: línea de corte roja (silueta + offset) */}
                {mode === 'contour' && contourLines.map((poly, i) => (
                  <polygon
                    key={`ct-${i}`}
                    points={poly.map(([x, y]) => `${x},${y}`).join(' ')}
                    fill="none"
                    stroke="#ef4444"
                    strokeWidth={strokeWidth * 1.4}
                    strokeLinejoin="round"
                    style={{ pointerEvents: 'none' }}
                  />
                ))}
              </svg>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-ink-700 bg-ink-900 px-4 py-3 text-sm">
          <div className="text-xs text-ink-400">
            {(mode === 'rect' || mode === 'circle') && rect && (
              <span className="inline-flex items-center gap-1.5" data-campo="medidaRecorte">
                {mode === 'rect' ? 'Recorte:' : 'Círculo:'}
                <CropNumber
                  name="recorteAncho"
                  title="Ancho del recorte en píxeles. Escribí el número y Enter."
                  value={rect.w}
                  onCommit={(v) => setRect((r) => (r ? setCropSize(r, { w: v }, W, H) : r))}
                />
                ×
                <CropNumber
                  name="recorteAlto"
                  title="Alto del recorte en píxeles. Escribí el número y Enter."
                  value={rect.h}
                  onCommit={(v) => setRect((r) => (r ? setCropSize(r, { h: v }, W, H) : r))}
                />
                px <span className="text-ink-500">(de {W}×{H})</span>
              </span>
            )}
            {mode === 'poly' && (
              <>Polígono: {poly.length} {poly.length === 1 ? 'punto' : 'puntos'}{polyClosed ? ' (cerrado)' : ' (abierto)'}</>
            )}
            {mode === 'contour' && (
              <>Contorno: recorta por la silueta · tolerancia {contourTol} · margen {contourOffset > 0 ? `+${contourOffset}` : contourOffset}px{contourHoles ? ' · calado' : ''}</>
            )}
            {bulkProgress && (
              <span className="ml-3 text-accent-300">Aplicando a todas… {bulkProgress.done}/{bulkProgress.total}</span>
            )}
            {error && <span className="ml-3 text-red-300">{error}</span>}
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
                title={`Aplica este mismo recorte a TODAS las ${sheetCount} imágenes de la hoja/documento. Se puede deshacer con Ctrl+Z.`}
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

// Casillero para escribir una medida del recorte (px). Aplica al salir o con
// Enter; un valor inválido vuelve al que estaba.
function CropNumber({ value, onCommit, name, title }) {
  const shown = String(Math.round(value));
  const [text, setText] = useState(shown);
  useEffect(() => { setText(shown); }, [shown]);
  const commit = () => {
    const n = parseFloat(String(text).replace(',', '.'));
    if (Number.isFinite(n) && n > 0 && Math.round(n) !== Math.round(value)) onCommit(n);
    else setText(shown);
  };
  return (
    <input
      name={name}
      type="text"
      inputMode="numeric"
      value={text}
      title={title}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
      className="w-16 rounded border border-ink-700 bg-ink-950 px-1.5 py-0.5 text-right text-xs text-ink-100 outline-none focus:border-accent-500"
    />
  );
}
