import { useEffect, useMemo, useRef, useState } from 'react';
import { extendWithMethod, sampleColorAt, coverShrinkPercent } from '../lib/imageBleed.js';
import { cutRectForCell, bleedMmForCell, safetyMm, cellsHomogeneous } from '../lib/templates.js';
import {
  contentBoxMm, boxToParams, validBox, resizeBox, setBoxSize, restoreAspect, stretchPercent,
} from '../lib/imageBox.js';

// Zoom de la vista: de 100 % (el casillero entero) a 16 veces.
const ZOOM_MAX = 16;
// Tiradores de la imagen (como en Corel): [nombre, x, y, cursor]. Las esquinas
// agrandan/achican parejo; los lados estiran (deforman).
const TIRADORES = [
  ['nw', 0, 0, 'nwse-resize'], ['n', 0.5, 0, 'ns-resize'], ['ne', 1, 0, 'nesw-resize'],
  ['w', 0, 0.5, 'ew-resize'], ['e', 1, 0.5, 'ew-resize'],
  ['sw', 0, 1, 'nesw-resize'], ['s', 0.5, 1, 'ns-resize'], ['se', 1, 1, 'nwse-resize'],
];
// Cambiar el tamaño a mano siempre trabaja en "Encoger / agrandar": con qué se
// rellena lo que falta, según el método que estaba elegido.
const RELLENO_DE = { mirror: 'mirror', replicate: 'replicate', color: 'color', edgeGrow: 'edgeGrow', crop: 'mirror' };
// A cuántos px de pantalla un lado se pega a una línea (corte / borde de la celda).
const IMAN_PX = 6;
// Editor por imagen con sangrado/corte/zona segura. Toma medidas de la
// plantilla activa (primera celda como referencia, asumiendo celdas
// homogeneas — caso de tarjetas).
//
// Props:
//   open, image, template, onSave, onClose, onTemplateSafetyChange
//
// onSave(updates): { dataUrl, width, height, physicalSizeMm, faces, autoZoomed }
// onTemplateSafetyChange(mm): se llama cuando el usuario cambia safetyMm.
export default function ImageEditorModal({
  open,
  image,
  template,
  cell = null,
  onSave,
  onApplyAll,
  sheetImages = [],
  samePdfImages = [],
  onClose,
  onTemplateSafetyChange,
}) {
  // Cantidad de imagenes en la hoja (para "aplicar a todas"). Incluye la actual.
  const sheetCount = Array.isArray(sheetImages) ? sheetImages.length : 0;
  // Imagenes del MISMO PDF (para "aplicar a este PDF"; puede abarcar varias hojas).
  const pdfCount = Array.isArray(samePdfImages) ? samePdfImages.length : 0;
  // Tamano declarado y target en mm (strings para inputs).
  const [actualW, setActualW] = useState('');
  const [actualH, setActualH] = useState('');
  const [targetW, setTargetW] = useState('');
  const [targetH, setTargetH] = useState('');

  // Metodo y opciones.
  const [method, setMethod] = useState('mirror');
  const [stripPx, setStripPx] = useState(8);
  const [color, setColor] = useState('#ffffff');
  const [shrinkPercent, setShrinkPercent] = useState(90);
  const [shrinkFillMode, setShrinkFillMode] = useState('mirror');
  const [centerRectMm, setCenterRectMm] = useState(null);
  const [cropPercent, setCropPercent] = useState(0);
  // Estilo de relleno del modo 'radial' (sticker redondo).
  const [radialStyle, setRadialStyle] = useState('stretch'); // 'stretch'|'replicate'|'mirror'|'color'
  // Estilo de relleno del modo 'edgeGrow' (recorte de forma libre).
  const [edgeGrowStyle, setEdgeGrowStyle] = useState('stretch'); // 'stretch'|'color'

  // Estado de UI.
  const [previewUrl, setPreviewUrl] = useState(null);
  const [busy, setBusy] = useState(false);
  // Progreso del "aplicar a todas" (null = no esta corriendo).
  const [bulkProgress, setBulkProgress] = useState(null); // { done, total }
  const [pickingColor, setPickingColor] = useState(false);
  const [showGuides, setShowGuides] = useState(true);
  const [draggingHandle, setDraggingHandle] = useState(null); // null | 'tl' | 'tr' | 'bl' | 'br' | 'move'
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  // Offset en mm para recentrar visualmente la imagen dentro del target.
  // Lo aplica el pipeline de bleed (extendWithMethod) y se controla con
  // click-drag sobre el preview cuando el zoom esta en 1x.
  const [imageOffsetMm, setImageOffsetMm] = useState({ x: 0, y: 0 });
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const imageDragStartRef = useRef(null);
  // Deformar: proporción nueva / proporción del archivo (1 = sin deformar).
  const [stretch, setStretch] = useState(1);
  // Al escribir el ancho o el alto: ¿el otro lado acompaña (no deforma)?
  const [keepAspect, setKeepAspect] = useState(true);
  // Tirador que se está arrastrando (null = ninguno).
  const [boxDrag, setBoxDrag] = useState(null);
  const boxDragRef = useRef(null);
  const applyBoxRef = useRef(() => false);
  // Mientras se cambia el tamaño, la vista muestra la imagen "en vivo" (sin el
  // relleno) hasta que el preview de verdad alcanza al último cambio.
  const [liveSize, setLiveSize] = useState(false);
  const sizeVersionRef = useRef(0);
  // Lo que se está escribiendo en Ancho / Alto (null = mostrar la medida real).
  const [sizeDraft, setSizeDraft] = useState({ w: null, h: null });
  // Offset que ya esta bakeado en el previewUrl actual. Mientras se arrastra,
  // imageOffsetMm avanza pero el preview todavia no se regenero — la diferencia
  // entre ambos se aplica como translate CSS en vivo al <img> para feedback
  // instantaneo. Cuando el debounce regenera el preview con el offset nuevo,
  // este ref se iguala y el translate vuelve a 0 sin salto visual.
  const previewOffsetMmRef = useRef({ x: 0, y: 0 });
  const panStartRef = useRef(null);
  const clampPanRef = useRef((pn) => pn);
  const debounceRef = useRef(null);
  const safetyDebounceRef = useRef(null);
  const previewBoxRef = useRef(null);
  // Tamano disponible del area del preview (el flex container con bg-ink-950).
  // Lo medimos en JS porque CSS aspect-ratio + max-width/max-height no resuelve
  // bien el caso "fit-to-container preservando ratio" para divs (a diferencia de
  // <img> con object-fit:contain). Versiones anteriores intentaban combinar
  // width:100% + height:auto + max-height:100%, pero cuando el contenedor era
  // mas ancho que alto y el target era cuadrado/portrait, el width quedaba al
  // 100% y la altura se clampeaba — frame deformado.
  const previewAreaRef = useRef(null);
  const [previewArea, setPreviewArea] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!open) return;
    const el = previewAreaRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (cr) setPreviewArea({ w: cr.width, h: cr.height });
    });
    ro.observe(el);
    const rect = el.getBoundingClientRect();
    setPreviewArea({ w: rect.width, h: rect.height });
    return () => ro.disconnect();
  }, [open]);

  // Datos derivados de la plantilla. En medidas múltiples el casillero real donde
  // cae la imagen (`cell`) tiene tamaño propio → se usa ese; si no viene, cae a la
  // primera celda (plantillas homogéneas, comportamiento de siempre).
  const refCell = cell ?? template?.celdas?.[0] ?? null;
  const homogeneous = useMemo(() => cellsHomogeneous(template), [template]);
  const cutRect = refCell ? cutRectForCell(template, refCell) : null;
  const bleedSides = refCell ? bleedMmForCell(template, refCell) : null;
  const safetyValue = safetyMm(template);
  const [safetyInput, setSafetyInput] = useState(String(safetyValue));

  useEffect(() => {
    setSafetyInput(String(safetyValue));
  }, [safetyValue, template?.id]);

  const aspectFromImg = image ? image.width / image.height : 1;

  // Inicializar al abrir.
  useEffect(() => {
    if (!open || !image) return;
    // physicalSizeMm es confiable en dos casos:
    //   1) Trusted (vino de override del caller, ej. pagina rasterizada de
    //      PDF, donde sabemos el tamano exacto). En ese caso lo respetamos
    //      siempre, sin importar la relacion con la celda.
    //   2) Heuristica: cuando es cercano al tamano de celda (caso JPG con
    //      DPI valido). Si excede al target por > 50%, viene de un PDF con
    //      la imagen renderizada a tamano gigante — no representa la tarjeta.
    const phys = image.physicalSizeMm;
    const physTrusted = !!image.physicalSizeMmTrusted && phys;
    const physReasonable = phys && refCell
      && phys.w <= refCell.w * 1.5
      && phys.h <= refCell.h * 1.5;
    if (physTrusted || physReasonable) {
      setActualW(phys.w.toFixed(1));
      setActualH(phys.h.toFixed(1));
    } else if (cutRect) {
      setActualW(cutRect.w.toFixed(1));
      setActualH(cutRect.h.toFixed(1));
    } else if (refCell) {
      setActualW(refCell.w.toFixed(1));
      setActualH(refCell.h.toFixed(1));
    } else if (phys) {
      // Sin plantilla pero con DPI: usar el DPI (caso edicion suelto).
      setActualW(phys.w.toFixed(1));
      setActualH(phys.h.toFixed(1));
    } else {
      const defaultW = 50;
      const defaultH = defaultW / aspectFromImg;
      setActualW(defaultW.toFixed(1));
      setActualH(defaultH.toFixed(1));
    }
    // Target = celda (incluso con physTrusted): asi el frame del preview tiene
    // el aspect ratio de la tarjeta y se muestran las guias de corte/zona
    // segura sobre la celda. La imagen se fitea adentro via fitScale. Lo que
    // evita la deformacion no es cambiar el target — es el method default
    // (ver bloque siguiente: physTrusted => mirror, no shrinkBleed).
    if (refCell) {
      setTargetW(refCell.w.toFixed(1));
      setTargetH(refCell.h.toFixed(1));
    } else if (image.physicalSizeMm) {
      setTargetW(String(image.physicalSizeMm.w));
      setTargetH(String(image.physicalSizeMm.h));
    } else {
      setTargetW('50');
      setTargetH((50 / aspectFromImg).toFixed(1));
    }
    // Snap a corte por defecto: si hay cutRect detectado, abrimos en modo
    // shrinkBleed con el % calculado para que el contenido caiga sobre el corte.
    // Si no hay corte, default a mirror (mas natural para fotos sin plantilla).
    // EXCEPCION: si el tamano fisico es confiable (ej. pagina de PDF
    // rasterizada), la imagen ya es lo que el cliente diseno —no le metemos
    // shrinkBleed automatico porque deformaria su arte con franja espejada
    // en los bordes. Default a mirror, que con src=target es no-op.
    if (physTrusted) {
      setMethod('mirror');
      setShrinkPercent(100);
      setShrinkFillMode('mirror');
    } else if (cutRect && refCell) {
      const snapPct = Math.max(cutRect.w / refCell.w, cutRect.h / refCell.h) * 100;
      setMethod('shrinkBleed');
      setShrinkPercent(Math.round(snapPct));
      setShrinkFillMode('mirror');
    } else {
      setMethod('mirror');
      setShrinkPercent(90);
      setShrinkFillMode('mirror');
    }
    setStripPx(8);
    setColor('#ffffff');
    setCenterRectMm(null);
    setPickingColor(false);
    setShowGuides(true);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setImageOffsetMm({ x: 0, y: 0 });
    previewOffsetMmRef.current = { x: 0, y: 0 };
    setStretch(1);
    setKeepAspect(true);
    setBoxDrag(null);
    setLiveSize(false);
    setSizeDraft({ w: null, h: null });
  }, [open, image?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const aw = parseFloat(actualW) || 0;
  const ah = parseFloat(actualH) || 0;
  const tw = parseFloat(targetW) || 0;
  const th = parseFloat(targetH) || 0;

  // "Encoger / agrandar": hasta cuánto llega el control y a partir de qué %
  // la imagen ya tapa toda la celda (ahí arranca "Recortar (zoom)").
  const shrinkMax = shrinkFillMode === 'nineSlice' ? 100 : 200;
  const shrinkCoverPct = tw > 0 && th > 0
    ? Math.min(200, Math.ceil(coverShrinkPercent(aspectFromImg * stretch, { w: tw, h: th })))
    : 100;

  // Inicializa centerRectMm cuando se entra a 9-slice por primera vez (default
  // = 60% central del area declarada).
  useEffect(() => {
    if (method !== 'nineSlice') return;
    if (centerRectMm) return;
    if (aw <= 0 || ah <= 0) return;
    setCenterRectMm({
      x: aw * 0.2,
      y: ah * 0.2,
      w: aw * 0.6,
      h: ah * 0.6,
    });
  }, [method, aw, ah, centerRectMm]);

  // Generar preview con debounce. 450ms da margen suficiente para que el user
  // termine de tipear antes de arrancar el procesado de canvas (que es sync e
  // intensivo en imagenes grandes y a veces bloquea el thread principal, lo
  // que hace que las siguientes teclas tipeadas en otros inputs se pierdan).
  useEffect(() => {
    if (!open || !image) return;
    if (aw <= 0 || ah <= 0 || tw <= 0 || th <= 0) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setBusy(true);
      // Capturamos el offset del momento del dispatch para anotar despues que
      // version del offset corresponde al dataUrl generado. Asi el translate
      // CSS en vivo sabe contra que valor calcular el delta.
      const usedOffset = { x: imageOffsetMm.x, y: imageOffsetMm.y };
      const usedSizeVersion = sizeVersionRef.current;
      try {
        const cfg = methodConfig({
          method, stripPx, color, shrinkPercent, shrinkFillMode, centerRectMm, cropPercent, radialStyle, edgeGrowStyle, stretch,
          offsetMm: usedOffset,
        });
        const out = await extendWithMethod(
          image.dataUrl,
          { w: aw, h: ah },
          { w: tw, h: th },
          cfg,
        );
        // Ref antes que setState: cuando React procesa el re-render disparado
        // por setPreviewUrl, el render leera el ref ya actualizado y no
        // aplicara translate residual (salto visual).
        previewOffsetMmRef.current = usedOffset;
        setPreviewUrl(out.dataUrl);
        // El preview ya tiene el último tamaño → se deja de mostrar "en vivo".
        if (usedSizeVersion === sizeVersionRef.current) setLiveSize(false);
      } catch (err) {
        console.error('preview fallo:', err);
      } finally {
        setBusy(false);
      }
    }, 450);
    return () => debounceRef.current && clearTimeout(debounceRef.current);
  }, [open, image, aw, ah, tw, th, method, stripPx, color, shrinkPercent, shrinkFillMode, centerRectMm, cropPercent, radialStyle, edgeGrowStyle, imageOffsetMm, stretch]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !image) return null;

  const apply = async () => {
    if (aw <= 0 || ah <= 0 || tw <= 0 || th <= 0) return;
    setBusy(true);
    try {
      const cfg = methodConfig({
        method, stripPx, color, shrinkPercent, shrinkFillMode, centerRectMm, cropPercent, radialStyle, edgeGrowStyle, stretch,
        offsetMm: imageOffsetMm,
      });
      const out = await extendWithMethod(
        image.dataUrl,
        { w: aw, h: ah },
        { w: tw, h: th },
        cfg,
      );
      onSave?.({
        dataUrl: out.dataUrl,
        width: out.width,
        height: out.height,
        physicalSizeMm: out.sizeMm,
        faces: [],
        autoZoomed: false,
      });
      onClose?.();
    } catch (err) {
      console.error('apply fallo:', err);
    } finally {
      setBusy(false);
    }
  };

  // Aplica la MISMA edicion (metodo de relleno + tamanos + posicion) a todas
  // las imagenes de la hoja. Pensado para lotes iguales (ej. 20 etiquetas del
  // mismo posado): dialas el sangrado en una y se replica identico en todas.
  const applyAll = async (targetsArg) => {
    if (aw <= 0 || ah <= 0 || tw <= 0 || th <= 0) return;
    const targets = Array.isArray(targetsArg) && targetsArg.length
      ? targetsArg
      : (sheetCount > 0 ? sheetImages : [image]);
    setBusy(true);
    setBulkProgress({ done: 0, total: targets.length });
    try {
      const cfg = methodConfig({
        method, stripPx, color, shrinkPercent, shrinkFillMode, centerRectMm, cropPercent, radialStyle, edgeGrowStyle, stretch,
        offsetMm: imageOffsetMm,
      });
      const entries = [];
      for (const img of targets) {
        if (!img?.dataUrl) {
          setBulkProgress({ done: entries.length, total: targets.length });
          continue;
        }
        const out = await extendWithMethod(
          img.dataUrl,
          { w: aw, h: ah },
          { w: tw, h: th },
          cfg,
        );
        entries.push({
          id: img.id,
          updates: {
            dataUrl: out.dataUrl,
            width: out.width,
            height: out.height,
            physicalSizeMm: out.sizeMm,
            faces: [],
            autoZoomed: false,
          },
        });
        setBulkProgress({ done: entries.length, total: targets.length });
      }
      onApplyAll?.(entries);
      onClose?.();
    } catch (err) {
      console.error('apply-all fallo:', err);
    } finally {
      setBusy(false);
      setBulkProgress(null);
    }
  };

  // Bleed implicito en el target. Si el target = refCell.w/h y hay bleedSides,
  // los lados del target tienen ese mismo bleed (cut esta interior al target).
  // Si no, no se muestran overlays de corte/safety.
  const isCircleCut = template?.cutShape === 'circle';
  const showCutOverlay =
    !!bleedSides && !!refCell
    && Math.abs(tw - refCell.w) < 0.5
    && Math.abs(th - refCell.h) < 0.5;
  const cutInsetT = showCutOverlay ? bleedSides.top : 0;
  const cutInsetR = showCutOverlay ? bleedSides.right : 0;
  const cutInsetB = showCutOverlay ? bleedSides.bottom : 0;
  const cutInsetL = showCutOverlay ? bleedSides.left : 0;
  const cutW = tw - cutInsetL - cutInsetR;
  const cutH = th - cutInsetT - cutInsetB;
  const safetyVal = parseFloat(safetyInput);
  const safetyOk = Number.isFinite(safetyVal) && safetyVal >= 0;
  const sVal = safetyOk ? safetyVal : 0;
  // Para corte circular: el circulo va inscripto y centrado en la celda.
  // El radio del corte = min(tw,th)/2 - cutMargin del template (default 0).
  const cutMarginMm = Number(template?.cutMarginMm) || 0;
  const circleRadiusMm = Math.max(0, Math.min(tw, th) / 2 - cutMarginMm);
  const safetyCircleRadiusMm = Math.max(0, circleRadiusMm - sVal);

  // El frame del preview tiene aspect ratio tw:th. Convertir mm → % para overlays.
  const pct = (mm, total) => (total > 0 ? (mm / total) * 100 : 0);

  const onSafetyChange = (v) => {
    setSafetyInput(v);
    const n = parseFloat(v);
    if (!Number.isFinite(n) || n < 0 || !onTemplateSafetyChange) return;
    if (safetyDebounceRef.current) clearTimeout(safetyDebounceRef.current);
    safetyDebounceRef.current = setTimeout(() => {
      onTemplateSafetyChange(n);
    }, 500);
  };

  // El casillero entero, al 100 %, entra justo en el área de la vista. Con el
  // zoom se agranda TODO (imagen + líneas de corte + zona segura) y se puede ir
  // más allá del recuadro: lo que recorta es el área de la vista, no el casillero.
  let frameW = 0;
  let frameH = 0;
  if (tw > 0 && th > 0 && previewArea.w > 0 && previewArea.h > 0) {
    const targetAR = tw / th;
    if (targetAR > previewArea.w / previewArea.h) {
      frameW = previewArea.w;
      frameH = previewArea.w / targetAR;
    } else {
      frameH = previewArea.h;
      frameW = previewArea.h * targetAR;
    }
  }
  // Hasta dónde se puede correr la vista: cualquier punto del casillero se
  // puede llevar al centro (las esquinas incluidas), pero no perderlo de vista.
  const clampPan = (pn, z) => {
    if (!(frameW > 0) || !(frameH > 0)) return pn;
    const maxX = (frameW * z) / 2;
    const maxY = (frameH * z) / 2;
    return {
      x: Math.max(-maxX, Math.min(maxX, pn.x)),
      y: Math.max(-maxY, Math.min(maxY, pn.y)),
    };
  };
  // Zoom dejando quieto el punto (u, v) — medido desde el centro del área. Con
  // (0, 0) el zoom es hacia el centro (botones − / +).
  const zoomTo = (nextRaw, u = 0, v = 0) => {
    const next = Math.max(1, Math.min(ZOOM_MAX, nextRaw));
    if (next <= 1.001) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    if (Math.abs(next - zoom) < 0.001) return;
    const k = next / zoom;
    setPan(clampPan({ x: u * (1 - k) + k * pan.x, y: v * (1 - k) + k * pan.y }, next));
    setZoom(next);
  };

  // Rueda: acerca/aleja hacia donde está el cursor (como Corel).
  const onWheel = (e) => {
    // No usamos preventDefault porque React onWheel es passive; stopPropagation
    // alcanza porque el modal esta en overlay fijo y el body no scrollea visible.
    e.stopPropagation();
    const area = previewAreaRef.current?.getBoundingClientRect();
    if (!area) return;
    const u = e.clientX - area.left - area.width / 2;
    const v = e.clientY - area.top - area.height / 2;
    zoomTo(zoom * (e.deltaY > 0 ? 1 / 1.2 : 1.2), u, v);
  };

  clampPanRef.current = (pn) => clampPan(pn, zoom);

  // Decide si el drag mueve la imagen (recentrar) o panea el preview zoomeado.
  // - zoom > 1: pan visual (existente).
  // - zoom == 1 y metodo no es 9-slice: mueve el contenido (imageOffsetMm).
  // - pickingColor o draggingHandle (9-slice corners): no hace nada.
  const canDragImage = method !== 'nineSlice';

  // ---- La caja de la imagen: se agarra de los tiradores, como en Corel ----
  const targetMm = { w: tw, h: th };
  const canTransform = method !== 'nineSlice' && method !== 'radial'
    && !(method === 'shrinkBleed' && shrinkFillMode === 'nineSlice');
  const box = canTransform
    ? contentBoxMm({
        method, fillMode: shrinkFillMode, aspect: aspectFromImg * stretch,
        srcMm: { w: aw, h: ah }, targetMm, shrinkPercent, cropPercent, offsetMm: imageOffsetMm,
      })
    : null;
  // El corte como caja (en un círculo, el cuadrado que lo contiene).
  const cutBox = !showCutOverlay
    ? null
    : isCircleCut
      ? (circleRadiusMm > 0
        ? { x: tw / 2 - circleRadiusMm, y: th / 2 - circleRadiusMm, w: circleRadiusMm * 2, h: circleRadiusMm * 2 }
        : null)
      : (cutW > 0 && cutH > 0 ? { x: cutInsetL, y: cutInsetT, w: cutW, h: cutH } : null);
  // Líneas a las que se pega un lado al arrastrarlo: borde de la celda y corte.
  const snapX = cutBox ? [0, cutBox.x, cutBox.x + cutBox.w, tw] : [0, tw];
  const snapY = cutBox ? [0, cutBox.y, cutBox.y + cutBox.h, th] : [0, th];
  // Lleva la imagen a una caja nueva. Devuelve false si la caja no se puede
  // (demasiado chica / grande / deformada) y entonces no cambia nada.
  const applyBox = (nb) => {
    if (!canTransform || !validBox(nb, targetMm, aspectFromImg)) return false;
    const p = boxToParams(nb, targetMm, aspectFromImg);
    if (method !== 'shrinkBleed') {
      setShrinkFillMode(RELLENO_DE[method] ?? 'mirror');
      setMethod('shrinkBleed');
    }
    setShrinkPercent(p.shrinkPercent);
    setStretch(Math.abs(p.stretch - 1) < 1e-6 ? 1 : p.stretch);
    setImageOffsetMm(p.offsetMm);
    sizeVersionRef.current += 1;
    setLiveSize(true);
    return true;
  };
  applyBoxRef.current = applyBox;

  const onBoxHandleDown = (handle) => (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (pickingColor || !box) return;
    e.preventDefault();
    const rect = previewBoxRef.current?.getBoundingClientRect();
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) return;
    boxDragRef.current = {
      handle, start: { ...box },
      left: rect.left, top: rect.top, width: rect.width, height: rect.height,
      tw, th, snapX, snapY,
    };
    setBoxDrag(handle);
  };

  useEffect(() => {
    if (!boxDrag) return undefined;
    const onMove = (e) => {
      const st = boxDragRef.current;
      if (!st) return;
      const p = {
        x: ((e.clientX - st.left) / st.width) * st.tw,
        y: ((e.clientY - st.top) / st.height) * st.th,
      };
      applyBoxRef.current(resizeBox(st.start, st.handle, p, {
        shift: e.shiftKey, alt: e.altKey, minSize: 1,
        snapX: st.snapX, snapY: st.snapY,
        // Ctrl = sin imán (para dejarla a un pelito de la línea).
        snapDist: e.ctrlKey ? 0 : (IMAN_PX * st.tw) / st.width,
      }));
    };
    const onUp = () => {
      setBoxDrag(null);
      boxDragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [boxDrag]);

  // Ancho / Alto escritos a mano o con − / +.
  const commitSize = (campo, texto) => {
    setSizeDraft((d) => ({ ...d, [campo]: null }));
    if (!box) return;
    const v = parseFloat(String(texto ?? '').replace(',', '.'));
    if (!Number.isFinite(v) || v <= 0) return;
    applyBox(setBoxSize(box, { [campo]: v }, { keepAspect }));
  };
  const stepSize = (campo, delta) => {
    if (!box) return;
    const actual = campo === 'w' ? box.w : box.h;
    const v = Math.max(1, Math.round((actual + delta) * 2) / 2);
    setSizeDraft((d) => ({ ...d, [campo]: null }));
    applyBox(setBoxSize(box, { [campo]: v }, { keepAspect }));
  };
  const deformPct = stretchPercent(stretch);
  const onPanStart = (e) => {
    if (pickingColor || draggingHandle) return;
    if (e.button !== 0 && e.button !== 1) return;
    if (zoom > 1.001) {
      if (e.button === 1) e.preventDefault();
      setIsPanning(true);
      panStartRef.current = { x: e.clientX, y: e.clientY, pan: { ...pan } };
      return;
    }
    if (e.button !== 0) return;
    // Al 100 % se mueve la imagen, agarrándola (no desde el fondo oscuro).
    if (!previewBoxRef.current || !previewBoxRef.current.contains(e.target)) return;
    if (canDragImage) {
      setIsDraggingImage(true);
      const rect = previewBoxRef.current?.getBoundingClientRect();
      imageDragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        offset: { ...imageOffsetMm },
        // mmPerPx: el preview transformado mide rect.width/height px pero
        // representa tw/th mm. Si zoom != 1 ya cortamos arriba, asi que el
        // factor es 1:1 sin compensacion.
        mmPerPxX: rect && rect.width > 0 ? tw / rect.width : 0,
        mmPerPxY: rect && rect.height > 0 ? th / rect.height : 0,
      };
    }
  };

  useEffect(() => {
    if (!isPanning) return;
    const onMove = (e) => {
      if (!panStartRef.current) return;
      const dx = e.clientX - panStartRef.current.x;
      const dy = e.clientY - panStartRef.current.y;
      setPan(clampPanRef.current({
        x: panStartRef.current.pan.x + dx,
        y: panStartRef.current.pan.y + dy,
      }));
    };
    const onUp = () => {
      setIsPanning(false);
      panStartRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isPanning]);

  useEffect(() => {
    if (!isDraggingImage) return;
    const onMove = (e) => {
      const st = imageDragStartRef.current;
      if (!st) return;
      const dx = e.clientX - st.x;
      const dy = e.clientY - st.y;
      setImageOffsetMm({
        x: st.offset.x + dx * st.mmPerPxX,
        y: st.offset.y + dy * st.mmPerPxY,
      });
    };
    const onUp = () => {
      setIsDraggingImage(false);
      imageDragStartRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isDraggingImage]);

  // Eyedropper: click sobre la imagen del preview samplea el pixel.
  const onPreviewClick = async (e) => {
    if (!pickingColor || !previewUrl) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const img = new Image();
    img.src = previewUrl;
    await new Promise((r) => { img.onload = r; });
    const px = (x / rect.width) * img.naturalWidth;
    const py = (y / rect.height) * img.naturalHeight;
    try {
      const sampled = await sampleColorAt(previewUrl, px, py);
      setColor(sampled);
      setPickingColor(false);
    } catch (err) {
      console.error('sample fallo:', err);
    }
  };

  // 9-slice: handlers para arrastrar las 4 esquinas del rect central.
  const onHandlePointerDown = (which) => (e) => {
    e.stopPropagation();
    setDraggingHandle(which);
  };

  useEffect(() => {
    if (!draggingHandle) return;
    const onMove = (e) => {
      const box = previewBoxRef.current;
      if (!box || !centerRectMm) return;
      const rect = box.getBoundingClientRect();
      const xPx = e.clientX - rect.left;
      const yPx = e.clientY - rect.top;
      // Mapear pixel del frame al espacio del area declarada (srcSizeMm).
      // 1) Posicion del mouse en mm dentro del frame (target).
      // 2) Restar el offset del area fitteada (declared image en frame).
      // 3) Dividir por fitScale para volver al espacio srcSizeMm.
      const fs = fitScale || 1;
      const declOffX = Math.max(0, (tw - aw * fs) / 2);
      const declOffY = Math.max(0, (th - ah * fs) / 2);
      const offsetXmm = ((xPx / rect.width) * tw - declOffX) / fs;
      const offsetYmm = ((yPx / rect.height) * th - declOffY) / fs;
      setCenterRectMm((prev) => {
        if (!prev) return prev;
        let { x, y, w, h } = prev;
        const cx2 = x + w;
        const cy2 = y + h;
        const minSize = 2;
        if (draggingHandle === 'tl') {
          x = Math.max(0, Math.min(cx2 - minSize, offsetXmm));
          y = Math.max(0, Math.min(cy2 - minSize, offsetYmm));
          w = cx2 - x;
          h = cy2 - y;
        } else if (draggingHandle === 'tr') {
          y = Math.max(0, Math.min(cy2 - minSize, offsetYmm));
          w = Math.max(minSize, Math.min(aw - x, offsetXmm - x));
          h = cy2 - y;
        } else if (draggingHandle === 'bl') {
          x = Math.max(0, Math.min(cx2 - minSize, offsetXmm));
          w = cx2 - x;
          h = Math.max(minSize, Math.min(ah - y, offsetYmm - y));
        } else if (draggingHandle === 'br') {
          w = Math.max(minSize, Math.min(aw - x, offsetXmm - x));
          h = Math.max(minSize, Math.min(ah - y, offsetYmm - y));
        }
        return { x, y, w, h };
      });
    };
    const onUp = () => setDraggingHandle(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingHandle, centerRectMm, aw, ah, tw, th]);

  // Si la imagen declarada excede el target, se encoge para que entre. El
  // rect celeste punteado muestra el area REAL que ocupa la imagen despues
  // del fit (sino se sale del marco).
  const fitScale = aw > 0 && ah > 0 && tw > 0 && th > 0
    ? Math.min(1, tw / aw, th / ah)
    : 1;
  const fittedAw = aw * fitScale;
  const fittedAh = ah * fitScale;
  const declaredOffsetX = Math.max(0, (tw - fittedAw) / 2);
  const declaredOffsetY = Math.max(0, (th - fittedAh) / 2);

  // Conversion centerRectMm (relativo a srcSizeMm) → coords del frame (target).
  // Aplicamos fitScale porque el espacio declarado se renderiza encogido
  // cuando excede el target.
  const center9Frame = centerRectMm
    ? {
        x: declaredOffsetX + centerRectMm.x * fitScale,
        y: declaredOffsetY + centerRectMm.y * fitScale,
        w: centerRectMm.w * fitScale,
        h: centerRectMm.h * fitScale,
      }
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"
    >
      <div className="flex h-[88vh] max-h-[760px] w-[92vw] max-w-[1280px] flex-col overflow-hidden rounded-lg border border-ink-700 bg-ink-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-ink-700 px-4 py-2">
          <h3 className="text-sm font-semibold text-ink-100 truncate" title={image.name}>
            Editar imagen — {image.name}
          </h3>
          <span className="text-[11px] text-ink-400">
            Archivo: {image.width} × {image.height} px
          </span>
        </div>

        <div className="flex flex-1 overflow-hidden">
          {/* Preview */}
          <div
            ref={previewAreaRef}
            data-vista="editor"
            className="relative flex min-w-0 min-h-0 flex-1 items-center justify-center overflow-hidden bg-ink-950 p-6"
            onWheel={onWheel}
            onPointerDown={onPanStart}
            style={{
              cursor: pickingColor
                ? 'crosshair'
                : isPanning
                  ? 'grabbing'
                  : zoom > 1.001
                    ? 'grab'
                    : 'default',
            }}
          >
            {(() => {
              if (!previewUrl || !(frameW > 0) || !(frameH > 0)) {
                return <span className="text-xs text-ink-400">Generando preview…</span>;
              }
              return (
              <>
                <div
                  ref={previewBoxRef}
                  data-vista="casillero"
                  className="absolute shadow-2xl"
                  onClick={onPreviewClick}
                  style={{
                    left: '50%',
                    top: '50%',
                    width: `${frameW * zoom}px`,
                    height: `${frameH * zoom}px`,
                    transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px))`,
                    cursor: pickingColor || zoom > 1.001
                      ? undefined
                      : isDraggingImage
                        ? 'grabbing'
                        : canDragImage
                          ? 'move'
                          : 'default',
                  }}
                >
                {(() => {
                  // Translate en vivo: si imageOffsetMm avanzo desde el ultimo
                  // preview bakeado, mostramos la imagen movida sin esperar al
                  // debounce. Cuando se regenera, el ref se iguala y este
                  // translate vuelve a 0 — sin salto.
                  const dxMm = imageOffsetMm.x - previewOffsetMmRef.current.x;
                  const dyMm = imageOffsetMm.y - previewOffsetMmRef.current.y;
                  const liveDx = (dxMm / tw) * frameW * zoom;
                  const liveDy = (dyMm / th) * frameH * zoom;
                  // Mientras se cambia el tamaño: la imagen tal cual va a quedar,
                  // encima del preview viejo (atenuado) hasta que llega el nuevo.
                  const enVivo = liveSize && !!box;
                  return (
                    <div className="pointer-events-none absolute inset-0 overflow-hidden">
                      <img
                        src={previewUrl}
                        alt="Preview"
                        className="h-full w-full object-fill"
                        draggable={false}
                        style={{
                          opacity: enVivo ? 0.25 : 1,
                          transform: !enVivo && (liveDx || liveDy)
                            ? `translate(${liveDx}px, ${liveDy}px)`
                            : undefined,
                        }}
                      />
                      {enVivo && (
                        <img
                          data-vista="imagen-en-vivo"
                          src={image.dataUrl}
                          alt=""
                          draggable={false}
                          className="absolute object-fill"
                          style={{
                            left: `${pct(box.x, tw)}%`,
                            top: `${pct(box.y, th)}%`,
                            width: `${pct(box.w, tw)}%`,
                            height: `${pct(box.h, th)}%`,
                            maxWidth: 'none',
                          }}
                        />
                      )}
                    </div>
                  );
                })()}

                {showGuides && (
                  <>
                    {/* Marco celda completa (= todo el target) */}
                    <div className="pointer-events-none absolute inset-0 border border-cyan-400/70" />

                    {/* Linea de corte */}
                    {showCutOverlay && !isCircleCut && (
                      <div
                        className="pointer-events-none absolute border-2 border-red-500"
                        style={{
                          left: `${pct(cutInsetL, tw)}%`,
                          top: `${pct(cutInsetT, th)}%`,
                          right: `${pct(cutInsetR, tw)}%`,
                          bottom: `${pct(cutInsetB, th)}%`,
                        }}
                      />
                    )}
                    {showCutOverlay && isCircleCut && circleRadiusMm > 0 && (
                      <svg
                        className="pointer-events-none absolute inset-0 h-full w-full"
                        viewBox={`0 0 ${tw} ${th}`}
                        preserveAspectRatio="none"
                      >
                        {/* Tinta oscura afuera del corte, agujero circular en el medio. */}
                        <path
                          d={`M0,0 L${tw},0 L${tw},${th} L0,${th} Z `
                            + `M${tw / 2},${th / 2 - circleRadiusMm} `
                            + `A${circleRadiusMm},${circleRadiusMm} 0 1 0 ${tw / 2},${th / 2 + circleRadiusMm} `
                            + `A${circleRadiusMm},${circleRadiusMm} 0 1 0 ${tw / 2},${th / 2 - circleRadiusMm} Z`}
                          fillRule="evenodd"
                          fill="rgba(0,0,0,0.65)"
                        />
                        <ellipse
                          cx={tw / 2}
                          cy={th / 2}
                          rx={circleRadiusMm}
                          ry={circleRadiusMm}
                          fill="none"
                          stroke="#ef4444"
                          strokeWidth={2}
                          vectorEffect="non-scaling-stroke"
                        />
                      </svg>
                    )}

                    {/* Zona segura (corte − safetyMm). Verde (green-400) en vez
                        de amarillo: el amarillo se perdia sobre fondos claros. */}
                    {showCutOverlay && !isCircleCut && safetyOk && sVal > 0 && (
                      <div
                        className="pointer-events-none absolute border border-dashed border-green-400"
                        style={{
                          left: `${pct(cutInsetL + sVal, tw)}%`,
                          top: `${pct(cutInsetT + sVal, th)}%`,
                          right: `${pct(cutInsetR + sVal, tw)}%`,
                          bottom: `${pct(cutInsetB + sVal, th)}%`,
                        }}
                      />
                    )}
                    {showCutOverlay && isCircleCut && safetyOk && sVal > 0 && safetyCircleRadiusMm > 0 && (
                      <svg
                        className="pointer-events-none absolute inset-0 h-full w-full"
                        viewBox={`0 0 ${tw} ${th}`}
                        preserveAspectRatio="none"
                      >
                        <ellipse
                          cx={tw / 2}
                          cy={th / 2}
                          rx={safetyCircleRadiusMm}
                          ry={safetyCircleRadiusMm}
                          fill="none"
                          stroke="#4ade80"
                          strokeWidth={1.25}
                          strokeDasharray="4 3"
                          vectorEffect="non-scaling-stroke"
                        />
                      </svg>
                    )}

                    {/* Marco del area que ocupa la imagen (cyan punteado).
                        Usa el area fitteada si la imagen excede el target. */}
                    {fittedAw > 0 && fittedAh > 0 && tw > 0 && th > 0 && (fittedAw !== tw || fittedAh !== th) && (
                      <div
                        className="pointer-events-none absolute border border-dashed border-cyan-300/60"
                        style={{
                          left: `${pct(declaredOffsetX, tw)}%`,
                          top: `${pct(declaredOffsetY, th)}%`,
                          width: `${pct(fittedAw, tw)}%`,
                          height: `${pct(fittedAh, th)}%`,
                        }}
                      />
                    )}
                  </>
                )}

                {/* 9-slice: rect central + handles */}
                {method === 'nineSlice' && center9Frame && (
                  <>
                    <div
                      className="pointer-events-none absolute border-2 border-fuchsia-400"
                      style={{
                        left: `${pct(center9Frame.x, tw)}%`,
                        top: `${pct(center9Frame.y, th)}%`,
                        width: `${pct(center9Frame.w, tw)}%`,
                        height: `${pct(center9Frame.h, th)}%`,
                      }}
                    />
                    {['tl', 'tr', 'bl', 'br'].map((h) => {
                      const hx = h.includes('r') ? center9Frame.x + center9Frame.w : center9Frame.x;
                      const hy = h.includes('b') ? center9Frame.y + center9Frame.h : center9Frame.y;
                      return (
                        <div
                          key={h}
                          onPointerDown={onHandlePointerDown(h)}
                          className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full border-2 border-fuchsia-400 bg-ink-900"
                          style={{
                            left: `${pct(hx, tw)}%`,
                            top: `${pct(hy, th)}%`,
                          }}
                        />
                      );
                    })}
                  </>
                )}

                {/* La imagen como objeto: marco fino + 8 tiradores (como Corel) */}
                {box && !pickingColor && (
                  <>
                    <div
                      data-caja="imagen"
                      className="pointer-events-none absolute"
                      style={{
                        left: `${pct(box.x, tw)}%`,
                        top: `${pct(box.y, th)}%`,
                        width: `${pct(box.w, tw)}%`,
                        height: `${pct(box.h, th)}%`,
                        border: '1px solid rgba(255,255,255,0.95)',
                        boxShadow: '0 0 0 1px rgba(0,0,0,0.55)',
                      }}
                    />
                    {TIRADORES.map(([h, fx, fy, cur]) => (
                      <div
                        key={h}
                        data-tirador={h}
                        onPointerDown={onBoxHandleDown(h)}
                        className="absolute flex h-4 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                        style={{
                          left: `${pct(box.x + box.w * fx, tw)}%`,
                          top: `${pct(box.y + box.h * fy, th)}%`,
                          cursor: cur,
                        }}
                        title={h.length === 2
                          ? 'Esquina: agranda o achica parejo · Alt = libre · Shift = desde el centro'
                          : 'Lado: estira la imagen · Shift = desde el centro'}
                      >
                        <span className="block h-2 w-2 border border-black bg-white" />
                      </div>
                    ))}
                  </>
                )}
                </div>

                {/* Zoom: fijo en la esquina del área (no se mueve con la vista) */}
                <div
                  data-vista="zoom"
                  className="pointer-events-auto absolute bottom-2 right-2 flex cursor-default items-center gap-1 rounded bg-ink-900/85 px-2 py-1 text-[11px] text-ink-200 backdrop-blur"
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  {zoom > 1.001 && (
                    <span className="mr-1 text-ink-300">Arrastrá para moverte</span>
                  )}
                  <button
                    type="button"
                    data-zoom="menos"
                    onClick={(e) => { e.stopPropagation(); zoomTo(zoom / 1.5); }}
                    disabled={zoom <= 1.001}
                    className="rounded px-1.5 hover:bg-ink-700 disabled:opacity-30"
                    title="Alejar"
                  >−</button>
                  <span data-zoom="valor" className="min-w-[3.2em] text-center">{(zoom * 100).toFixed(0)}%</span>
                  <button
                    type="button"
                    data-zoom="mas"
                    onClick={(e) => { e.stopPropagation(); zoomTo(zoom * 1.5); }}
                    disabled={zoom >= ZOOM_MAX - 0.001}
                    className="rounded px-1.5 hover:bg-ink-700 disabled:opacity-30"
                    title="Acercar (también con la rueda del mouse, hacia donde apuntás)"
                  >+</button>
                  {zoom > 1.001 && (
                    <button
                      type="button"
                      data-zoom="entero"
                      onClick={(e) => { e.stopPropagation(); zoomTo(1); }}
                      className="rounded px-1.5 hover:bg-ink-700"
                      title="Volver a ver el casillero entero"
                    >Ver entero</button>
                  )}
                </div>
              </>
              );
            })()}
          </div>

          {/* Panel de controles */}
          <div className="w-80 shrink-0 space-y-3 overflow-y-auto border-l border-ink-700 bg-ink-900 p-3">
            {/* Plantilla activa */}
            {template ? (
              <div className="rounded border border-ink-700 bg-ink-800/60 p-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-300">
                    Plantilla
                  </h4>
                  <button
                    onClick={() => {
                      if (refCell) {
                        setTargetW(refCell.w.toFixed(1));
                        setTargetH(refCell.h.toFixed(1));
                      }
                    }}
                    className="rounded border border-ink-700 px-2 py-0.5 text-[10px] text-ink-200 hover:bg-ink-700"
                    title="Resetea el tamaño objetivo a la celda de la plantilla"
                  >
                    Target = celda
                  </button>
                </div>
                <p className="mt-1 truncate text-[11px] text-ink-100" title={template.name}>
                  {template.name}
                </p>
                {refCell && (
                  <p className="text-[10px] text-ink-400">
                    Celda: {refCell.w.toFixed(1)} × {refCell.h.toFixed(1)} mm
                    {!homogeneous && ' · celdas heterogéneas'}
                  </p>
                )}
                {cutRect && (
                  <p className="text-[10px] text-ink-400">
                    Corte: {cutRect.w.toFixed(1)} × {cutRect.h.toFixed(1)} mm
                  </p>
                )}
                {bleedSides && (
                  <p className="text-[10px] text-ink-400">
                    Bleed: T {bleedSides.top.toFixed(1)} · R {bleedSides.right.toFixed(1)} · B {bleedSides.bottom.toFixed(1)} · L {bleedSides.left.toFixed(1)} mm
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded border border-ink-700 bg-ink-800/60 p-2 text-[11px] text-ink-400">
                Sin plantilla activa. Cargá una plantilla para ver corte y zona segura.
              </div>
            )}

            {/* Tamano actual */}
            <div>
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-300">
                  Tamaño actual
                </h4>
                {image.physicalSizeMm && (
                  <button
                    onClick={() => {
                      setActualW(image.physicalSizeMm.w.toFixed(1));
                      setActualH(image.physicalSizeMm.h.toFixed(1));
                    }}
                    className="rounded border border-ink-700 px-2 py-0.5 text-[10px] text-ink-200 hover:bg-ink-700"
                    title="Usa el tamaño físico que viene en los metadatos DPI del archivo"
                  >
                    Del archivo
                  </button>
                )}
              </div>
              <p className="mt-0.5 text-[10px] text-ink-500">
                {image.physicalSizeMm
                  ? `Archivo: ${image.physicalSizeMm.w.toFixed(1)} × ${image.physicalSizeMm.h.toFixed(1)} mm (DPI)`
                  : 'Cuánto mide hoy la imagen del cliente, en mm.'}
              </p>
              <div className="mt-1 grid grid-cols-2 gap-2">
                <label className="text-[10px] text-ink-400">
                  Ancho mm
                  <input
                    type="number" step="0.1"
                    value={actualW}
                    onChange={(e) => setActualW(e.target.value)}
                    className="mt-0.5 w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-sm text-ink-100 outline-none focus:border-accent-500"
                  />
                </label>
                <label className="text-[10px] text-ink-400">
                  Alto mm
                  <input
                    type="number" step="0.1"
                    value={actualH}
                    onChange={(e) => setActualH(e.target.value)}
                    className="mt-0.5 w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-sm text-ink-100 outline-none focus:border-accent-500"
                  />
                </label>
              </div>
            </div>

            {/* Tamano objetivo */}
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-300">
                Tamaño objetivo
              </h4>
              <p className="mt-0.5 text-[10px] text-ink-500">
                A qué tamaño total (con sangrado) llevarla.
              </p>
              <div className="mt-1 grid grid-cols-2 gap-2">
                <label className="text-[10px] text-ink-400">
                  Ancho mm
                  <input
                    type="number" step="0.1"
                    value={targetW}
                    onChange={(e) => setTargetW(e.target.value)}
                    className="mt-0.5 w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-sm text-ink-100 outline-none focus:border-accent-500"
                  />
                </label>
                <label className="text-[10px] text-ink-400">
                  Alto mm
                  <input
                    type="number" step="0.1"
                    value={targetH}
                    onChange={(e) => setTargetH(e.target.value)}
                    className="mt-0.5 w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-sm text-ink-100 outline-none focus:border-accent-500"
                  />
                </label>
              </div>
            </div>

            {/* Tamano de la imagen (agrandar / achicar / deformar) */}
            <div data-panel="tamano-imagen">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-300">
                  Tamaño de la imagen
                </h4>
                {box && stretch !== 1 && (
                  <button
                    data-accion="proporcion-original"
                    onClick={() => applyBox(restoreAspect(box, aspectFromImg))}
                    className="rounded border border-ink-700 px-2 py-0.5 text-[10px] text-ink-200 hover:bg-ink-700"
                    title="Deja de deformarla: vuelve a la proporción del archivo"
                  >
                    Sin deformar
                  </button>
                )}
              </div>
              {box ? (
                <>
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    {[['w', 'Ancho mm'], ['h', 'Alto mm']].map(([campo, rotulo]) => (
                      <label key={campo} className="text-[10px] text-ink-400">
                        {rotulo}
                        <span className="mt-0.5 flex items-center gap-1">
                          <button
                            type="button"
                            data-paso={`${campo}-menos`}
                            onClick={() => stepSize(campo, -0.5)}
                            className="h-6 w-6 shrink-0 rounded border border-ink-700 bg-ink-800 text-center text-sm leading-none text-ink-200 hover:border-accent-500 hover:text-white"
                            title="Medio milímetro menos"
                          >−</button>
                          <input
                            type="text"
                            inputMode="decimal"
                            data-campo={campo === 'w' ? 'ancho-imagen' : 'alto-imagen'}
                            value={sizeDraft[campo] ?? (campo === 'w' ? box.w : box.h).toFixed(1)}
                            onChange={(e) => setSizeDraft((d) => ({ ...d, [campo]: e.target.value }))}
                            onFocus={(e) => e.target.select()}
                            onBlur={(e) => { if (sizeDraft[campo] != null) commitSize(campo, e.target.value); }}
                            onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }}
                            className="w-full min-w-0 rounded border border-ink-700 bg-ink-800 px-1 py-1 text-center text-sm text-ink-100 outline-none focus:border-accent-500"
                          />
                          <button
                            type="button"
                            data-paso={`${campo}-mas`}
                            onClick={() => stepSize(campo, 0.5)}
                            className="h-6 w-6 shrink-0 rounded border border-ink-700 bg-ink-800 text-center text-sm leading-none text-ink-200 hover:border-accent-500 hover:text-white"
                            title="Medio milímetro más"
                          >+</button>
                        </span>
                      </label>
                    ))}
                  </div>
                  <label className="mt-1.5 flex cursor-pointer items-center gap-2 text-[11px] text-ink-200">
                    <input
                      type="checkbox"
                      data-campo="mantener-proporcion"
                      checked={keepAspect}
                      onChange={(e) => setKeepAspect(e.target.checked)}
                      className="cursor-pointer"
                    />
                    Mantener la proporción (no deformar)
                  </label>
                  <div className="mt-1.5 flex gap-1.5">
                    <button
                      data-accion="estirar-celda"
                      onClick={() => applyBox({ x: 0, y: 0, w: tw, h: th })}
                      className="flex-1 rounded border border-ink-700 bg-ink-800 px-2 py-1 text-[10px] text-ink-200 hover:bg-ink-700"
                      title="Deforma la imagen lo justo para que llene toda la celda, de borde a borde"
                    >
                      Estirar a la celda
                    </button>
                    {cutBox && (
                      <button
                        data-accion="estirar-corte"
                        onClick={() => applyBox(cutBox)}
                        className="flex-1 rounded border border-ink-700 bg-ink-800 px-2 py-1 text-[10px] text-ink-200 hover:bg-ink-700"
                        title="Deforma la imagen lo justo para que termine en la línea de corte; lo de afuera lo rellena el método elegido"
                      >
                        Estirar al corte
                      </button>
                    )}
                  </div>
                  {stretch !== 1 && (
                    <p data-aviso="deformada" className="mt-1 text-[10px] text-amber-300">
                      Deformada: {Math.abs(deformPct) < 0.05 ? 'menos de 0,1' : Math.abs(deformPct).toFixed(1).replace('.', ',')} % más {deformPct > 0 ? 'ancha' : 'alta'} que el original.
                    </p>
                  )}
                  <p className="mt-1 text-[10px] text-ink-500">
                    En la imagen: tirá de una <b>esquina</b> para agrandar o achicar parejo, o de un <b>lado</b> para
                    estirarla. Alt = libre · Shift = desde el centro · Ctrl = sin imán.
                  </p>
                </>
              ) : (
                <p className="mt-0.5 text-[10px] text-ink-500">
                  Con este método de relleno la imagen no se estira a mano. Elegí otro
                  (por ejemplo «Encoger / agrandar + bleed») para usar los tiradores.
                </p>
              )}
            </div>

            {/* Posicion */}
            {canDragImage && (
              <div>
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-300">
                    Posición
                  </h4>
                  <button
                    onClick={() => setImageOffsetMm({ x: 0, y: 0 })}
                    disabled={imageOffsetMm.x === 0 && imageOffsetMm.y === 0}
                    className="rounded border border-ink-700 px-2 py-0.5 text-[10px] text-ink-200 hover:bg-ink-700 disabled:opacity-40"
                    title="Volver al centro del target"
                  >
                    Centrar
                  </button>
                </div>
                <p className="mt-0.5 text-[10px] text-ink-500">
                  Arrastrá la imagen sobre el preview para reposicionarla. El bleed rellena alrededor.
                </p>
                {(imageOffsetMm.x !== 0 || imageOffsetMm.y !== 0) && (
                  <p className="mt-1 text-[10px] text-ink-400">
                    Offset: {imageOffsetMm.x.toFixed(1)} × {imageOffsetMm.y.toFixed(1)} mm
                  </p>
                )}
              </div>
            )}

            {/* Metodo */}
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-300">
                Método de relleno
              </h4>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="mt-1 w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-sm text-ink-100 outline-none focus:border-accent-500"
              >
                <option value="mirror">Espejo (recomendado)</option>
                <option value="replicate">Edge replicate (franja)</option>
                <option value="color">Color sólido</option>
                <option value="nineSlice">9-slice (centro fijo)</option>
                <option value="shrinkBleed">Encoger / agrandar + bleed</option>
                <option value="crop">Recortar bordes (zoom)</option>
                <option value="radial">Radial (sticker redondo)</option>
                <option value="edgeGrow">Ampliar bordes (recorte libre)</option>
              </select>

              {method === 'radial' && (
                <div className="mt-2 space-y-2">
                  <label className="block text-[10px] text-ink-400">
                    Estilo de borde
                    <select
                      value={radialStyle}
                      onChange={(e) => setRadialStyle(e.target.value)}
                      className="mt-0.5 w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100 outline-none focus:border-accent-500"
                    >
                      <option value="stretch">Estirar borde</option>
                      <option value="replicate">Edge replicate (franja)</option>
                      <option value="mirror">Espejo</option>
                      <option value="color">Color sólido</option>
                    </select>
                  </label>
                  {(radialStyle === 'stretch' || radialStyle === 'replicate') && (
                    <label className="block text-[10px] text-ink-400">
                      Ancho de franja: {stripPx} px
                      <input
                        type="range" min="2" max="32" step="1"
                        value={stripPx}
                        onChange={(e) => setStripPx(parseInt(e.target.value, 10))}
                        className="mt-0.5 w-full"
                      />
                    </label>
                  )}
                  {radialStyle === 'color' && (
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={color}
                        onChange={(e) => setColor(e.target.value)}
                        className="h-7 w-12 cursor-pointer rounded border border-ink-700 bg-ink-800"
                      />
                      <input
                        type="text"
                        value={color}
                        onChange={(e) => setColor(e.target.value)}
                        className="flex-1 rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100"
                      />
                      <button
                        onClick={() => setPickingColor(!pickingColor)}
                        className={`rounded border px-2 py-1 text-[10px] ${
                          pickingColor
                            ? 'border-accent-500 bg-accent-500/20 text-accent-300'
                            : 'border-ink-700 text-ink-200 hover:bg-ink-800'
                        }`}
                        title="Pipeta: click sobre el preview para samplear color"
                      >
                        Pipeta
                      </button>
                    </div>
                  )}
                  <p className="text-[10px] text-ink-500">
                    Rellena lo transparente de afuera del círculo sin mover ni
                    achicar el diseño. Así el corte puede ir justo en el borde y
                    el desfase no deja blanco.
                  </p>
                </div>
              )}

              {method === 'edgeGrow' && (
                <div className="mt-2 space-y-2">
                  <label className="block text-[10px] text-ink-400">
                    Estilo de borde
                    <select
                      value={edgeGrowStyle}
                      onChange={(e) => setEdgeGrowStyle(e.target.value)}
                      className="mt-0.5 w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100 outline-none focus:border-accent-500"
                    >
                      <option value="stretch">Estirar borde</option>
                      <option value="replicate">Edge replicate (franja)</option>
                      <option value="mirror">Espejo</option>
                      <option value="color">Color sólido</option>
                    </select>
                  </label>
                  {edgeGrowStyle === 'replicate' && (
                    <label className="block text-[10px] text-ink-400">
                      Ancho de franja: {stripPx} px
                      <input
                        type="range" min="2" max="32" step="1"
                        value={stripPx}
                        onChange={(e) => setStripPx(parseInt(e.target.value, 10))}
                        className="mt-0.5 w-full"
                      />
                    </label>
                  )}
                  {edgeGrowStyle === 'color' && (
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={color}
                        onChange={(e) => setColor(e.target.value)}
                        className="h-7 w-12 cursor-pointer rounded border border-ink-700 bg-ink-800"
                      />
                      <input
                        type="text"
                        value={color}
                        onChange={(e) => setColor(e.target.value)}
                        className="flex-1 rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100"
                      />
                      <button
                        onClick={() => setPickingColor(!pickingColor)}
                        className={`rounded border px-2 py-1 text-[10px] ${
                          pickingColor
                            ? 'border-accent-500 bg-accent-500/20 text-accent-300'
                            : 'border-ink-700 text-ink-200 hover:bg-ink-800'
                        }`}
                        title="Pipeta: click sobre el preview para samplear color"
                      >
                        Pipeta
                      </button>
                    </div>
                  )}
                  <p className="text-[10px] text-ink-500">
                    Para recortes de <b>forma libre</b> (o cualquier imagen con fondo
                    transparente): estira el borde real del diseño hacia afuera —
                    aunque el contorno sea irregular— sin mover ni achicar nada. Así
                    el corte cae sobre tinta y el desfase no deja blanco.
                  </p>
                </div>
              )}

              {method === 'crop' && (
                <div className="mt-2">
                  <label className="text-[10px] text-ink-400">
                    Recortar: {cropPercent}% (la imagen se agranda y los bordes caen afuera del corte)
                    <input
                      type="range" min="0" max="50" step="1"
                      value={cropPercent}
                      onChange={(e) => setCropPercent(parseInt(e.target.value, 10))}
                      className="mt-0.5 w-full"
                    />
                  </label>
                </div>
              )}

              {method === 'replicate' && (
                <div className="mt-2">
                  <label className="text-[10px] text-ink-400">
                    Ancho de franja: {stripPx} px
                    <input
                      type="range" min="2" max="32" step="1"
                      value={stripPx}
                      onChange={(e) => setStripPx(parseInt(e.target.value, 10))}
                      className="mt-0.5 w-full"
                    />
                  </label>
                </div>
              )}

              {method === 'color' && (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="h-7 w-12 cursor-pointer rounded border border-ink-700 bg-ink-800"
                  />
                  <input
                    type="text"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="flex-1 rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100"
                  />
                  <button
                    onClick={() => setPickingColor(!pickingColor)}
                    className={`rounded border px-2 py-1 text-[10px] ${
                      pickingColor
                        ? 'border-accent-500 bg-accent-500/20 text-accent-300'
                        : 'border-ink-700 text-ink-200 hover:bg-ink-800'
                    }`}
                    title="Pipeta: click sobre el preview para samplear color"
                  >
                    Pipeta
                  </button>
                </div>
              )}

              {method === 'nineSlice' && centerRectMm && (
                <div className="mt-2 space-y-1">
                  <p className="text-[10px] text-ink-500">
                    Arrastrá las esquinas magenta del preview para definir el área central que NO se debe deformar.
                  </p>
                  <div className="grid grid-cols-2 gap-1 text-[10px] text-ink-400">
                    <span>X: {centerRectMm.x.toFixed(1)} mm</span>
                    <span>Y: {centerRectMm.y.toFixed(1)} mm</span>
                    <span>W: {centerRectMm.w.toFixed(1)} mm</span>
                    <span>H: {centerRectMm.h.toFixed(1)} mm</span>
                  </div>
                </div>
              )}

              {method === 'shrinkBleed' && (
                <div className="mt-2 space-y-2">
                  <div className="text-[10px] text-ink-400">
                    <div className="flex items-center justify-between gap-2">
                      <span>Tamaño del contenido</span>
                      <span className="flex items-center gap-1">
                        <input
                          type="number" min="10" max={shrinkMax} step="0.5"
                          value={Math.round(Math.min(shrinkPercent, shrinkMax) * 10) / 10}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (Number.isFinite(v)) setShrinkPercent(Math.max(10, Math.min(shrinkMax, Math.round(v * 2) / 2)));
                          }}
                          className="w-14 rounded border border-ink-700 bg-ink-800 px-1 py-0.5 text-right text-xs text-ink-100 outline-none focus:border-accent-500"
                        />
                        %
                      </span>
                    </div>
                    <input
                      type="range" min="10" max={shrinkMax} step="1"
                      value={Math.min(shrinkPercent, shrinkMax)}
                      onChange={(e) => setShrinkPercent(parseFloat(e.target.value))}
                      className="mt-0.5 w-full"
                    />
                    <p className="mt-0.5 text-ink-500">
                      {shrinkFillMode === 'nineSlice'
                        ? 'Menos de 100 achica. (Con 9-slice no se puede agrandar.)'
                        : 'Menos de 100 achica. Más de 100 agranda: lo que se pasa del borde se recorta.'}
                    </p>
                  </div>
                  {shrinkFillMode !== 'nineSlice' && shrinkCoverPct > 100 && (
                    <button
                      onClick={() => setShrinkPercent(shrinkCoverPct)}
                      className="w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-[10px] text-ink-200 hover:bg-ink-700"
                      title="El tamaño justo en que la imagen tapa toda la celda y no queda nada para rellenar"
                    >
                      Llenar toda la celda ({shrinkCoverPct}%)
                    </button>
                  )}
                  {cutRect && refCell && (
                    <button
                      onClick={() => {
                        const pct = Math.max(cutRect.w / refCell.w, cutRect.h / refCell.h) * 100;
                        setShrinkPercent(Math.round(pct));
                      }}
                      className="w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-[10px] text-ink-200 hover:bg-ink-700"
                    >
                      Encajar al corte ({Math.round(Math.max(cutRect.w / refCell.w, cutRect.h / refCell.h) * 100)}%)
                    </button>
                  )}
                  <label className="block text-[10px] text-ink-400">
                    Rellenar bleed con
                    <select
                      value={shrinkFillMode}
                      onChange={(e) => setShrinkFillMode(e.target.value)}
                      className="mt-0.5 w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100 outline-none focus:border-accent-500"
                    >
                      <option value="mirror">Espejo</option>
                      <option value="replicate">Edge replicate</option>
                      <option value="color">Color sólido</option>
                      <option value="nineSlice">9-slice (centro fijo)</option>
                      <option value="edgeGrow">Ampliar bordes (forma libre)</option>
                    </select>
                  </label>
                  {shrinkFillMode === 'edgeGrow' && (
                    <div className="space-y-2 rounded border border-ink-800 bg-ink-950/40 p-2">
                      <label className="block text-[10px] text-ink-400">
                        Estilo de borde
                        <select
                          value={edgeGrowStyle}
                          onChange={(e) => setEdgeGrowStyle(e.target.value)}
                          className="mt-0.5 w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100 outline-none focus:border-accent-500"
                        >
                          <option value="stretch">Estirar borde</option>
                          <option value="replicate">Edge replicate (franja)</option>
                          <option value="mirror">Espejo</option>
                          <option value="color">Color sólido</option>
                        </select>
                      </label>
                      {edgeGrowStyle === 'replicate' && (
                        <label className="block text-[10px] text-ink-400">
                          Franja: {stripPx} px
                          <input
                            type="range" min="2" max="32" step="1"
                            value={stripPx}
                            onChange={(e) => setStripPx(parseInt(e.target.value, 10))}
                            className="mt-0.5 w-full"
                          />
                        </label>
                      )}
                      {edgeGrowStyle === 'color' && (
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={color}
                            onChange={(e) => setColor(e.target.value)}
                            className="h-7 w-12 cursor-pointer rounded border border-ink-700 bg-ink-800"
                          />
                          <input
                            type="text"
                            value={color}
                            onChange={(e) => setColor(e.target.value)}
                            className="flex-1 rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100"
                          />
                          <button
                            onClick={() => setPickingColor(!pickingColor)}
                            className={`rounded border px-2 py-1 text-[10px] ${
                              pickingColor
                                ? 'border-accent-500 bg-accent-500/20 text-accent-300'
                                : 'border-ink-700 text-ink-200 hover:bg-ink-800'
                            }`}
                            title="Pipeta: click sobre el preview para samplear color"
                          >
                            Pipeta
                          </button>
                        </div>
                      )}
                      <p className="text-[10px] text-ink-500">
                        Estas versiones (estirar/franja/espejo/color) siguen el borde real del
                        diseño, así andan con recortes de <b>forma libre</b> / fondo transparente.
                      </p>
                    </div>
                  )}
                  {shrinkFillMode === 'color' && (
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={color}
                        onChange={(e) => setColor(e.target.value)}
                        className="h-7 w-12 cursor-pointer rounded border border-ink-700 bg-ink-800"
                      />
                      <input
                        type="text"
                        value={color}
                        onChange={(e) => setColor(e.target.value)}
                        className="flex-1 rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100"
                      />
                    </div>
                  )}
                  {shrinkFillMode === 'replicate' && (
                    <label className="block text-[10px] text-ink-400">
                      Franja: {stripPx} px
                      <input
                        type="range" min="2" max="32" step="1"
                        value={stripPx}
                        onChange={(e) => setStripPx(parseInt(e.target.value, 10))}
                        className="mt-0.5 w-full"
                      />
                    </label>
                  )}
                </div>
              )}
            </div>

            {/* Zona segura */}
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-300">
                Zona segura
              </h4>
              <p className="mt-0.5 text-[10px] text-ink-500">
                Distancia interior al corte donde no debería caer contenido importante.
              </p>
              <label className="mt-1 block text-[10px] text-ink-400">
                Margen mm (por plantilla)
                <input
                  type="number" step="0.5" min="0"
                  value={safetyInput}
                  onChange={(e) => onSafetyChange(e.target.value)}
                  className="mt-0.5 w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-sm text-ink-100 outline-none focus:border-accent-500"
                />
              </label>
            </div>

            {/* Toggle guias */}
            <label className="flex cursor-pointer items-center gap-2 rounded border border-ink-700 bg-ink-800/60 px-2 py-1.5 text-[11px] text-ink-200">
              <input
                type="checkbox"
                checked={showGuides}
                onChange={(e) => setShowGuides(e.target.checked)}
                className="cursor-pointer"
              />
              Mostrar guías (corte / zona segura)
            </label>

            {showGuides && showCutOverlay && (
              <div className="rounded border border-ink-700 bg-ink-800/60 p-2 text-[10px] text-ink-400 space-y-0.5">
                <div className="flex items-center gap-1">
                  <span className="inline-block h-2 w-3 border border-cyan-400/70" /> Borde celda (área impresa)
                </div>
                <div className="flex items-center gap-1">
                  <span className="inline-block h-2 w-3 border-2 border-red-500" /> Línea de corte
                </div>
                <div className="flex items-center gap-1">
                  <span className="inline-block h-2 w-3 border border-dashed border-green-400" /> Zona segura
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-ink-700 px-4 py-2">
          <span className="text-[11px] text-ink-500">
            {bulkProgress
              ? `Aplicando a todas… ${bulkProgress.done}/${bulkProgress.total}`
              : busy ? 'Procesando…' : 'Live preview con cambios'}
          </span>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="rounded border border-ink-700 px-3 py-1 text-xs text-ink-200 hover:bg-ink-800"
            >
              Cancelar
            </button>
            {onApplyAll && pdfCount > 1 && pdfCount < sheetCount && (
              <button
                onClick={() => applyAll(samePdfImages)}
                disabled={busy}
                className="rounded border border-amber-500 bg-amber-500/15 px-3 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                title={`Aplica esta misma edición SOLO a las ${pdfCount} imágenes de este PDF (aunque estén en varias hojas). Se puede deshacer con Ctrl+Z.`}
              >
                {busy ? 'Procesando…' : `Aplicar a este PDF (${pdfCount})`}
              </button>
            )}
            {onApplyAll && sheetCount > 1 && (
              <button
                onClick={() => applyAll(sheetImages)}
                disabled={busy}
                className="rounded border border-accent-500 bg-accent-500/15 px-3 py-1 text-xs font-medium text-accent-200 hover:bg-accent-500/25 disabled:opacity-50"
                title={`Aplica esta misma edición a TODAS las ${sheetCount} imágenes de la hoja/documento. Se puede deshacer con Ctrl+Z.`}
              >
                {busy ? 'Procesando…' : `Aplicar a todas (${sheetCount})`}
              </button>
            )}
            <button
              onClick={apply}
              disabled={busy}
              className="rounded bg-accent-600 px-3 py-1 text-xs font-medium text-white hover:bg-accent-500 disabled:opacity-50"
            >
              {busy ? 'Procesando…' : 'Aplicar'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// `stretch` (deformar) vale para cualquier método: la imagen se estira antes.
function methodConfig({ stretch, ...resto }) {
  return { ...metodoBase(resto), stretch };
}

function metodoBase({ method, stripPx, color, shrinkPercent, shrinkFillMode, centerRectMm, cropPercent, radialStyle, edgeGrowStyle, offsetMm }) {
  switch (method) {
    case 'replicate':
      return { method, stripPx, offsetMm };
    case 'color':
      return { method, color, offsetMm };
    case 'nineSlice':
      return { method, centerRectMm };
    case 'shrinkBleed':
      return {
        method,
        shrinkPercent,
        fillMode: shrinkFillMode,
        fillOptions: shrinkFillMode === 'color'
          ? { color }
          : shrinkFillMode === 'edgeGrow'
            ? { fillMode: edgeGrowStyle, color, stripPx } // sub-estilo de edgeGrow
            : { stripPx },
        offsetMm,
      };
    case 'crop':
      return { method, cropPercent, offsetMm };
    case 'radial':
      return { method, radialStyle, stripPx, color, offsetMm };
    case 'edgeGrow':
      return { method, fillMode: edgeGrowStyle, color, stripPx, offsetMm };
    case 'mirror':
    default:
      return { method: 'mirror', offsetMm };
  }
}
