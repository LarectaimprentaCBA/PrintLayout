import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  freeSheetPapers, paperSize, paperIdOf, placeNew, printQuality, scalePercent, isStretched,
  snapLines, moveItem, resizeItem, setItemSize, setItemScale, restoreProportion,
  alignToPaper, outsidePaper, duplicateItem, measure, snapPoint, rulerTicks, fitScale,
  fmtMm, parseMm, groupBox, mapToBox, rotateGroup, itemsInRect, alignItems, distributeItems, reorderMany,
  afterCrop, isTypingField, sheetKeysBlocked, VENTANA_SELECTOR,
} from '../lib/freeSheet.js';
import {
  sheetMemory, newSheetMemory, sheetSnapshot, rememberCrop, imagesToRestore,
} from '../lib/freeSheetHistory.js';
import { copyImages, clipboardImage, plainCopy } from '../lib/imageClipboard.js';
import { copyToSystem, isOwnClipboard, pastedFiles, pasteFromButton } from '../lib/systemClipboard.js';
import { useEditHistory } from '../lib/useEditHistory.js';
import ImageCropModal from './ImageCropModal.jsx';

// HOJA EN BLANCO (estilo Corel). Una hoja de papel donde se tiran imágenes y se
// mueven, agrandan, giran y miden libremente, con las medidas reales a la vista.
//
// Props:
//   doc            { paper: { w, h }, items: [{ id, imageId, x, y, w, h, rot }] }  (mm)
//   images         [{ id, name, dataUrl, width, height, physicalSizeMm }]
//   onDocChange    (doc) => void
//   onAddFiles     async (files) => imágenes nuevas (ya agregadas a `images`)
//   onUpdateImage  (id, cambios) => void       (al recortar una imagen)
//   onPrint, onExport  () => void              (opcionales)
//   historyRef     ref donde se dejan { undo, redo } para los botones de arriba
//   onHistoryChange ({ canUndo, canRedo }) => void
//   historyKey     clave de la hoja (la pestaña): su deshacer se recuerda al
//                  cambiar de pestaña y volver (ver freeSheetHistory.js)
//   onNotify       (texto, tipo = 'success' | 'info') => void
//   mensaje        texto de estado (opcional; por ejemplo "Cargando…")

const REGLA = 22;             // ancho de las reglas, px
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 40;
const IMAN_PX = 7;            // a cuántos px de pantalla se pega
const PX_POR_MM_PANTALLA = 96 / 25.4; // para mostrar el zoom como en Corel (100 % = tamaño real)
const TIRADORES = [
  ['nw', 0, 0, 'nwse-resize'], ['n', 0.5, 0, 'ns-resize'], ['ne', 1, 0, 'nesw-resize'],
  ['w', 0, 0.5, 'ew-resize'], ['e', 1, 0.5, 'ew-resize'],
  ['sw', 0, 1, 'nesw-resize'], ['s', 0.5, 1, 'ns-resize'], ['se', 1, 1, 'nwse-resize'],
];
const CALIDAD = {
  buena: { texto: 'buena', clase: 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200', ayuda: 'Sale nítida.' },
  regular: { texto: 'regular', clase: 'border-amber-500/60 bg-amber-500/15 text-amber-200', ayuda: 'De cerca puede verse un poco blanda.' },
  baja: { texto: 'baja', clase: 'border-red-500/70 bg-red-500/15 text-red-200', ayuda: 'Va a salir pixelada: la imagen es chica para este tamaño.' },
};

// Alinear, con las mismas teclas que Corel. El dibujo: la línea y dos barras.
const ALINEAR = [
  ['izq', 'L', 'a la izquierda', 'M2 1v14', [[4, 3, 10, 4], [4, 9, 6, 4]]],
  ['centroH', 'C', 'al centro, uno encima del otro', 'M8 1v14', [[3, 3, 10, 4], [5, 9, 6, 4]]],
  ['der', 'R', 'a la derecha', 'M14 1v14', [[2, 3, 10, 4], [6, 9, 6, 4]]],
  ['arriba', 'T', 'arriba', 'M1 2h14', [[3, 4, 4, 10], [9, 4, 4, 6]]],
  ['centroV', 'E', 'al medio, uno al lado del otro', 'M1 8h14', [[3, 3, 4, 10], [9, 5, 4, 6]]],
  ['abajo', 'B', 'abajo', 'M1 14h14', [[3, 2, 4, 10], [9, 6, 4, 6]]],
];
const DISTRIBUIR = [
  ['h', 'Mismo espacio entre las imágenes, a lo ancho (Shift+P). Hacen falta 3 o más.', 'M1.5 1v14M14.5 1v14', [[4, 4, 3, 8], [9, 4, 3, 8]]],
  ['v', 'Mismo espacio entre las imágenes, a lo alto (Shift+A). Hacen falta 3 o más.', 'M1 1.5h14M1 14.5h14', [[4, 4, 8, 3], [4, 9, 8, 3]]],
];

let contador = 0;
const nuevoId = () => `obj_${Date.now().toString(36)}_${(contador++).toString(36)}`;

export default function FreeSheet({
  doc, images = [], onDocChange, onAddFiles, onUpdateImage, onPrint, onExport, mensaje = null,
  historyRef = null, onHistoryChange, onPasteImages, onNotify, paperPresets = [], historyKey = null,
}) {
  const paper = doc?.paper ?? { w: 210, h: 297 };
  const items = Array.isArray(doc?.items) ? doc.items : [];
  const imgDe = useMemo(() => new Map(images.map((i) => [i.id, i])), [images]);

  // Los elegidos, en el orden en que se eligieron (al alinear manda el último).
  const [selIds, setSelIds] = useState([]);
  const setSel = (id) => setSelIds(id ? [id] : []);
  const [aLaHoja, setALaHoja] = useState(false); // alinear varias contra la hoja
  const [tool, setTool] = useState('select'); // 'select' | 'measure'
  const [iman, setIman] = useState(true);
  const [candado, setCandado] = useState(true); // al escribir ancho/alto, el otro acompaña
  const [zoom, setZoom] = useState(1);          // 1 = la hoja entera entra en la vista
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [area, setArea] = useState({ w: 0, h: 0 });
  // Mientras se arrastra, los objetos se dibujan con estos datos (se guarda al soltar).
  const [vivo, setVivo] = useState(null);       // { [id]: { x, y, w, h } }
  const [marco, setMarco] = useState(null);     // recuadro de selección { a, b } en mm
  const [guias, setGuias] = useState({ x: null, y: null });
  const [medida, setMedida] = useState(null);   // resultado de measure()
  const [cursor, setCursor] = useState(null);   // mm de la hoja
  const [espacio, setEspacio] = useState(false);
  const [cropId, setCropId] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [sobre, setSobre] = useState(false);    // arrastrando archivos encima
  const [medidaPapel, setMedidaPapel] = useState(null); // texto del papel "a medida"

  const raizRef = useRef(null);
  const areaRef = useRef(null);
  const dragRef = useRef(null);
  const inputRef = useRef(null);
  // Lo último de la hoja, para lo que tarda (cargar imágenes): si mientras tanto
  // se movió algo, no se pisa.
  const alDia = useRef({ paper, items });
  alDia.current = { paper, items };

  const escala = fitScale(paper, area.w, area.h) * zoom; // px por mm
  const origen = {
    x: area.w / 2 + pan.x - (paper.w * escala) / 2,
    y: area.h / 2 + pan.y - (paper.h * escala) / 2,
  };
  const snapMm = iman && escala > 0 ? IMAN_PX / escala : 0;

  const cambiar = (nuevo) => onDocChange?.({ paper, items, ...nuevo });
  const elegidos = selIds.map((id) => items.find((x) => x.id === id)).filter(Boolean);
  const itemSel = elegidos.length === 1 ? elegidos[0] : null; // null si hay varios
  const verItem = (it) => (vivo?.[it.id] ? { ...it, ...vivo[it.id] } : it);
  const cajaSel = groupBox(elegidos.map(verItem));
  const selVisto = itemSel ? verItem(itemSel) : null;
  const imgSel = itemSel ? imgDe.get(itemSel.imageId) ?? null : null;

  // Lo que ya no existe (se deshizo, se borró) deja de estar elegido.
  useEffect(() => {
    if (selIds.some((id) => !items.some((x) => x.id === id))) setSelIds((l) => l.filter((id) => items.some((x) => x.id === id)));
  }, [selIds, items]);

  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return undefined;
    const medir = () => {
      const r = el.getBoundingClientRect();
      setArea((a) => (Math.abs(a.w - r.width) > 0.5 || Math.abs(a.h - r.height) > 0.5 ? { w: r.width, h: r.height } : a));
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Deshacer / rehacer de todo lo que se hace en la hoja, recortes incluidos. La
  // historia vive afuera (por pestaña): abrir "Recortar" o cambiar de pestaña no
  // la borra. Mientras se recorta queda en pausa (la ventana tiene la suya).
  const memoria = useMemo(() => (historyKey != null ? sheetMemory(historyKey) : newSheetMemory()), [historyKey]);
  const [, setVers] = useState(memoria.vers); // para redibujar cuando cambian
  const historial = useEditHistory({
    active: !cropId,
    resetKey: 'hoja',
    history: memoria.history,
    snapshot: sheetSnapshot(memoria, paper, items),
    restore: (s) => {
      onDocChange?.({ paper: s.paper, items: s.items });
      for (const { id, cambios } of imagesToRestore(memoria, s.vers)) onUpdateImage?.(id, cambios);
      setVers(memoria.vers);
    },
    isHolding: () => !!dragRef.current,
    keysOff: () => hayVentana(),
  });
  // Deshacer / Rehacer se manejan con las flechas de la barra de arriba del programa.
  useEffect(() => {
    if (historyRef) historyRef.current = { undo: historial.undo, redo: historial.redo };
  });
  useEffect(() => {
    onHistoryChange?.({ canUndo: historial.canUndo, canRedo: historial.canRedo });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historial.canUndo, historial.canRedo]);

  // ---- Cuentas de pantalla ----
  const aMm = (e) => {
    const r = areaRef.current?.getBoundingClientRect();
    if (!r || !(escala > 0)) return { x: 0, y: 0 };
    return { x: (e.clientX - r.left - origen.x) / escala, y: (e.clientY - r.top - origen.y) / escala };
  };

  // La vista al día (si la rueda gira rápido llegan varios avisos juntos: cada
  // uno parte de lo que dejó el anterior, no de lo último que se dibujó).
  const vista = useRef({ zoom, pan });
  vista.current = { zoom, pan };
  const zoomPor = (factor, u = 0, v = 0) => {
    const ahora = vista.current;
    const nuevo = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, ahora.zoom * factor));
    if (Math.abs(nuevo - ahora.zoom) < 1e-4) return;
    const k = nuevo / ahora.zoom;
    const nuevoPan = { x: u - (u - ahora.pan.x) * k, y: v - (v - ahora.pan.y) * k };
    vista.current = { zoom: nuevo, pan: nuevoPan };
    setPan(nuevoPan);
    setZoom(nuevo);
  };
  const verHoja = () => { vista.current = { zoom: 1, pan: { x: 0, y: 0 } }; setZoom(1); setPan({ x: 0, y: 0 }); };

  const onWheel = (e) => {
    const r = areaRef.current?.getBoundingClientRect();
    if (!r) return;
    zoomPor(e.deltaY > 0 ? 1 / 1.2 : 1.2, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
  };

  // Cada objeto elegido, cuando el recuadro del grupo pasa de `de` a `a`.
  const repartir = (partes, de, a) => Object.fromEntries(partes.map((it) => [it.id, mapToBox(it, de, a)]));
  const ponerCajas = (cajas) => {
    const hoja = alDia.current;
    onDocChange?.({ paper: hoja.paper, items: hoja.items.map((x) => (cajas[x.id] ? { ...x, ...cajas[x.id] } : x)) });
  };

  // ---- Arrastres (mover, agrandar, correr la vista, medir) ----
  const empezar = (datos, e) => {
    dragRef.current = { ...datos, x0: e.clientX, y0: e.clientY, p0: aMm(e) };
    window.addEventListener('pointermove', alMover);
    window.addEventListener('pointerup', alSoltar);
    window.addEventListener('pointercancel', alSoltar);
  };

  function alMover(e) {
    const d = dragRef.current;
    if (!d) return;
    if (d.tipo === 'vista') {
      setPan({ x: d.pan.x + (e.clientX - d.x0), y: d.pan.y + (e.clientY - d.y0) });
      return;
    }
    const p = aMm(e);
    const sinIman = e.altKey || !iman;
    if (d.tipo === 'mover') {
      const dx = p.x - d.p0.x;
      const dy = p.y - d.p0.y;
      // Ctrl = en línea recta (horizontal o vertical), como en Corel.
      const eje = e.ctrlKey ? (Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y') : null;
      const m = moveItem(d.inicio, dx, dy, { lines: sinIman ? null : d.lineas, snapDist: sinIman ? 0 : snapMm, eje });
      d.ultimo = { x: m.x, y: m.y, w: d.inicio.w, h: d.inicio.h };
      setVivo(repartir(d.partes, d.inicio, d.ultimo));
      setGuias({ x: m.guiaX, y: m.guiaY });
    } else if (d.tipo === 'tamano') {
      const r = resizeItem(d.inicio, d.tirador, p, {
        shift: e.shiftKey, alt: e.altKey && d.tirador.length === 2,
        lines: sinIman && !(e.altKey && d.tirador.length === 2) ? null : (iman ? d.lineas : null),
        snapDist: iman ? snapMm : 0,
      });
      d.ultimo = r;
      setVivo(repartir(d.partes, d.inicio, r));
    } else if (d.tipo === 'marco') {
      d.b = p;
      d.tocar = e.altKey;
      setMarco({ a: d.p0, b: p });
    } else if (d.tipo === 'medir') {
      const b = sinIman ? p : snapPoint(p, d.lineas, snapMm);
      setMedida(measure(d.a, b, { recta: e.shiftKey }));
    }
  }

  function alSoltar() {
    const d = dragRef.current;
    dragRef.current = null;
    window.removeEventListener('pointermove', alMover);
    window.removeEventListener('pointerup', alSoltar);
    window.removeEventListener('pointercancel', alSoltar);
    if (!d) return;
    if ((d.tipo === 'mover' || d.tipo === 'tamano') && d.ultimo) {
      const u = d.ultimo;
      const cambio = Math.abs(u.x - d.inicio.x) > 0.005 || Math.abs(u.y - d.inicio.y) > 0.005
        || Math.abs(u.w - d.inicio.w) > 0.005 || Math.abs(u.h - d.inicio.h) > 0.005;
      if (cambio) ponerCajas(repartir(d.partes, d.inicio, u));
      // Un clic sin mover sobre una de varias elegidas: queda solo esa.
      else if (d.soloSiNoMueve) setSel(d.soloSiNoMueve);
    } else if (d.tipo === 'mover' && d.soloSiNoMueve) setSel(d.soloSiNoMueve);
    if (d.tipo === 'marco') {
      const mov = d.b ? Math.hypot(d.b.x - d.p0.x, d.b.y - d.p0.y) * escala : 0;
      const adentro = mov > 3 ? itemsInRect(alDia.current.items, d.p0, d.b, { tocar: d.tocar }).map((x) => x.id) : [];
      setSelIds([...d.previos, ...adentro.filter((id) => !d.previos.includes(id))]);
      setMarco(null);
    }
    setVivo(null);
    setGuias({ x: null, y: null });
  }

  const alApretarFondo = (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (e.button === 1) e.preventDefault();
    if (e.button === 0 && tool === 'measure' && !espacio) {
      const lineas = snapLines(paper, items);
      const a = iman && !e.altKey ? snapPoint(aMm(e), lineas, snapMm) : aMm(e);
      setMedida(measure(a, a));
      empezar({ tipo: 'medir', a, lineas }, e);
      return;
    }
    // Arrastrar sobre lo vacío = recuadro para elegir varias (Shift = sumar a las
    // que ya estaban). La vista se corre con Espacio o con la rueda apretada.
    if (e.button === 0 && !espacio) {
      const previos = e.shiftKey ? selIds : [];
      setSelIds(previos);
      empezar({ tipo: 'marco', previos, b: null, tocar: false }, e);
      return;
    }
    empezar({ tipo: 'vista', pan: { ...pan } }, e);
  };

  const arrastrar = (tipo, ids, e, mas = {}) => {
    const partes = items.filter((x) => ids.includes(x.id));
    empezar({ tipo, partes, inicio: groupBox(partes), lineas: snapLines(paper, items, ids), ultimo: null, ...mas }, e);
  };

  const alApretarObjeto = (it) => (e) => {
    if (e.button !== 0 || espacio || tool !== 'select') return; // sigue al fondo
    e.stopPropagation();
    if (e.shiftKey) {
      // Shift+clic suma o saca, como en Corel.
      if (selIds.includes(it.id)) { setSelIds(selIds.filter((id) => id !== it.id)); return; }
      const ids = [...selIds, it.id];
      setSelIds(ids);
      arrastrar('mover', ids, e);
      return;
    }
    if (selIds.includes(it.id) && selIds.length > 1) { arrastrar('mover', selIds, e, { soloSiNoMueve: it.id }); return; }
    setSel(it.id);
    arrastrar('mover', [it.id], e);
  };

  const alApretarTirador = (tirador) => (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    arrastrar('tamano', selIds, e, { tirador });
  };

  // ---- Acciones sobre lo elegido ----
  const poner = (cambios) => {
    if (!itemSel) return;
    cambiar({ items: items.map((x) => (x.id === itemSel.id ? { ...x, ...cambios } : x)) });
  };
  // Todo lo elegido junto: pasa a ocupar este recuadro (mover, agrandar).
  const ponerGrupo = (caja) => { if (cajaSel) ponerCajas(repartir(elegidos, cajaSel, { ...cajaSel, ...caja })); };
  const borrar = () => {
    if (!elegidos.length) return;
    cambiar({ items: items.filter((x) => !selIds.includes(x.id)) });
    setSel(null);
  };
  const duplicar = () => {
    if (!elegidos.length) return;
    const copias = items.filter((x) => selIds.includes(x.id)).map((x) => duplicateItem(x, nuevoId()));
    cambiar({ items: [...items, ...copias] });
    setSelIds(copias.map((x) => x.id));
  };
  const girar = () => {
    const nuevos = new Map(rotateGroup(elegidos).map((x) => [x.id, x]));
    cambiar({ items: items.map((x) => nuevos.get(x.id) ?? x) });
  };
  const ordenar = (donde) => { if (elegidos.length) cambiar({ items: reorderMany(items, selIds, donde) }); };
  const alinear = (donde) => { if (elegidos.length) cambiar({ items: alignItems(items, selIds, donde, paper, aLaHoja) }); };
  const distribuir = (sentido) => { if (elegidos.length > 2) cambiar({ items: distributeItems(items, selIds, sentido) }); };
  const centrar = () => { if (cajaSel) ponerGrupo(alignToPaper(cajaSel, paper, 'centro')); };

  // ---- Copiar y pegar (acá, en otra pestaña o en otro programa) ----
  const copiar = () => {
    const partes = items.filter((x) => selIds.includes(x.id) && imgDe.get(x.imageId)).map((x) => ({
      image: imgDe.get(x.imageId), box: { x: x.x, y: x.y, w: x.w, h: x.h, rot: x.rot || 0 },
    }));
    if (!copyImages(partes)) return;
    onNotify?.(`${partes.length > 1 ? `${partes.length} imágenes copiadas` : 'Imagen copiada'}. Pegá con Ctrl+V acá, en otra pestaña o en otro programa.`);
    copyToSystem(partes).then((pudo) => {
      if (!pudo) onNotify?.('Copiada dentro de PrintLayout, pero Windows no la aceptó: en otro programa no se va a poder pegar.', 'info');
    });
  };
  const pegarPropias = () => {
    const clip = clipboardImage();
    if (!clip) return;
    const hoja = alDia.current;
    const partes = clip.items ?? [{ image: clip.image, box: clip.box }];
    const nuevas = [];
    const usadas = new Map(); // la misma imagen copiada dos veces se guarda una sola
    for (const p of partes) {
      if (usadas.has(p.image.id)) continue;
      // Si la imagen ya está en esta hoja (misma, sin cambios), no se guarda dos veces.
      const propia = imgDe.get(p.image.id);
      if (propia && propia.dataUrl === p.image.dataUrl) usadas.set(p.image.id, propia);
      else { const img = plainCopy(p); usadas.set(p.image.id, img); nuevas.push(img); }
    }
    if (nuevas.length) {
      if (!onPasteImages) return;
      onPasteImages(nuevas);
    }
    // Mismo tamaño, giro y lugar entre ellas; centradas, un poco corridas de las anteriores.
    const grupo = partes[0].box ? groupBox(partes.map((p) => ({ x: 0, y: 0, ...p.box }))) : null;
    const corr = (hoja.items.length % 6) * 5;
    const r2 = (v) => Math.round(v * 100) / 100;
    const agregados = partes.map((p) => {
      const img = usadas.get(p.image.id);
      if (!grupo) {
        const { x, y, w, h } = placeNew(hoja.paper, img, hoja.items.length);
        return { id: nuevoId(), imageId: img.id, x, y, w, h, rot: 0 };
      }
      const b = { x: 0, y: 0, ...p.box };
      return {
        id: nuevoId(), imageId: img.id,
        x: r2((hoja.paper.w - grupo.w) / 2 + corr + b.x - grupo.x),
        y: r2((hoja.paper.h - grupo.h) / 2 + corr + b.y - grupo.y),
        w: b.w, h: b.h, rot: b.rot || 0,
      };
    });
    onDocChange?.({ paper: hoja.paper, items: [...hoja.items, ...agregados] });
    setSelIds(agregados.map((x) => x.id));
    setTool('select');
  };
  // Manda lo último que se copió: si fue en otro programa, eso; si fue acá, lo
  // nuestro (que recuerda tamaño y giro).
  const pegar = async (files) => {
    if (files.length && !(clipboardImage() && await isOwnClipboard())) { await agregar(files); return; }
    if (clipboardImage()) { pegarPropias(); return; }
    onNotify?.('No hay ninguna imagen copiada para pegar.', 'info');
  };

  // ---- Agregar imágenes ----
  const agregar = async (files, puntoMm = null) => {
    const lista = Array.from(files || []);
    if (!lista.length || !onAddFiles) return;
    setCargando(true);
    try {
      const nuevas = (await onAddFiles(lista)) || [];
      if (!nuevas.length) return;
      const hoja = alDia.current;
      // Piezas de un PDF armado: cada una en su lugar (ver pdfPieces.js).
      const lugares = typeof nuevas.lugares === 'function' ? nuevas.lugares(hoja.paper) : null;
      const sueltas = nuevas.filter((img) => !lugares?.has(img.id)).length;
      const agregados = nuevas.map((img, i) => {
        const pieza = lugares?.get(img.id);
        if (pieza) return { id: nuevoId(), imageId: img.id, x: pieza.x, y: pieza.y, w: pieza.w, h: pieza.h, rot: 0 };
        // Suelta con el mouse: queda centrada donde se soltó.
        const lugar = placeNew(hoja.paper, img, hoja.items.length + i, { punto: sueltas === 1 ? puntoMm : null });
        return { id: nuevoId(), imageId: img.id, x: lugar.x, y: lugar.y, w: lugar.w, h: lugar.h, rot: 0 };
      });
      onDocChange?.({ paper: hoja.paper, items: [...hoja.items, ...agregados] });
      setSelIds(agregados.map((x) => x.id));
      setTool('select');
    } finally {
      setCargando(false);
    }
  };

  // ---- Teclado ----
  const teclasRef = useRef(null);
  teclasRef.current = (e) => {
    // Escribiendo en un casillero, o con otra ventana abierta encima (imprimir,
    // nuevo trabajo…): las teclas son de ahí, no de la hoja.
    if (cropId || sheetKeysBlocked(e, document, raizRef.current)) return;
    if (e.key === ' ') { if (!espacio) setEspacio(true); e.preventDefault(); return; }
    if (e.key === 'Escape') { setMedida(null); if (tool !== 'select') setTool('select'); else setSel(null); return; }
    const k = (e.key || '').toLowerCase();
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (k === 'v') { setTool('select'); return; }
      if (k === 'm') { setTool('measure'); return; }
      if (k === 'f4' || k === '0') { verHoja(); return; }
    }
    // Pegar (Ctrl+V) entra por el evento 'paste', más abajo.
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && k === 'a') { e.preventDefault(); setTool('select'); setSelIds(items.map((x) => x.id)); return; }
    if (!elegidos.length) return;
    if (ctrl && !e.shiftKey && k === 'c') { if (!hayVentana()) { e.preventDefault(); copiar(); } return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); borrar(); return; }
    if (ctrl && k === 'd') { e.preventDefault(); duplicar(); return; }
    if (!ctrl && !e.altKey) {
      if (e.shiftKey && k === 'p') { distribuir('h'); return; }
      if (e.shiftKey && k === 'a') { distribuir('v'); return; }
      if (!e.shiftKey && k === 'p') { centrar(); return; }
      const al = !e.shiftKey && ALINEAR.find(([, tecla]) => tecla.toLowerCase() === k);
      if (al) { alinear(al[0]); return; }
    }
    const paso = e.shiftKey ? 10 : (e.ctrlKey ? 0.1 : 1);
    const mov = {
      ArrowLeft: [-paso, 0], ArrowRight: [paso, 0], ArrowUp: [0, -paso], ArrowDown: [0, paso],
    }[e.key];
    if (mov) {
      e.preventDefault();
      ponerGrupo({ x: cajaSel.x + mov[0], y: cajaSel.y + mov[1] });
    }
  };
  // Con otra ventana abierta encima (nuevo trabajo, imprimir…) no se copia ni se pega.
  const hayVentana = () => !!document.querySelector(VENTANA_SELECTOR);
  const pegadoRef = useRef(null);
  pegadoRef.current = (e) => {
    if (cropId || isTypingField(e.target) || hayVentana()) return;
    const files = pastedFiles(e); // enseguida: después del evento se vacía
    e.preventDefault();
    pegar(files);
  };
  useEffect(() => {
    const alPegar = (e) => pegadoRef.current?.(e);
    window.addEventListener('paste', alPegar);
    return () => window.removeEventListener('paste', alPegar);
  }, []);
  useEffect(() => {
    const down = (e) => teclasRef.current?.(e);
    const up = (e) => { if (e.key === ' ') setEspacio(false); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, []);

  // ---- Papel ----
  const apaisada = paper.w > paper.h;
  // Los tamaños de hoja de la app primero (los mismos de grillas y "Tamaño de hoja").
  const papeles = useMemo(() => freeSheetPapers(paperPresets), [paperPresets]);
  const papelId = paperIdOf(paper, papeles);
  const elegirPapel = (id) => {
    if (id === 'medida') { setMedidaPapel({ w: fmtMm(paper.w), h: fmtMm(paper.h) }); return; }
    const p = papeles.find((x) => x.id === id);
    if (!p) return;
    setMedidaPapel(null);
    cambiar({ paper: paperSize(p.w, p.h, apaisada) });
  };
  const girarPapel = (aApaisada) => cambiar({ paper: paperSize(paper.w, paper.h, aApaisada) });
  const aplicarMedidaPapel = (m) => {
    const w = parseMm(m.w);
    const h = parseMm(m.h);
    if (!(w > 0) || !(h > 0)) return;
    const lim = (v) => Math.max(20, Math.min(2000, v));
    cambiar({ paper: { w: lim(w), h: lim(h) } });
  };

  // ---- Recortar la imagen elegida ----
  const imgCrop = cropId ? imgDe.get(cropId) ?? null : null;
  const alRecortar = (cambios, recorte = null) => {
    const vieja = imgCrop;
    if (!vieja) return;
    // Lo que quedó conserva sus mm, y cada objeto que usa esa imagen su escala
    // (se achica lo mismo que la imagen). Ver afterCrop.
    const r = afterCrop(items, vieja, cambios, recorte);
    onUpdateImage?.(vieja.id, r.cambios);
    // Entra en el deshacer: Ctrl+Z vuelve a la imagen sin recortar.
    setVers(rememberCrop(memoria, vieja, r.cambios));
    cambiar({ items: r.items });
  };

  // ---- Datos para dibujar ----
  const px = (mm) => mm * escala;
  const visibleX = escala > 0 ? [(-origen.x) / escala, (area.w - origen.x) / escala] : [0, 0];
  const visibleY = escala > 0 ? [(-origen.y) / escala, (area.h - origen.y) / escala] : [0, 0];
  const marcasX = rulerTicks(visibleX[0], visibleX[1], escala);
  const marcasY = rulerTicks(visibleY[0], visibleY[1], escala);
  const calidad = selVisto && imgSel ? printQuality(selVisto, imgSel) : null;
  const esc = selVisto && imgSel ? scalePercent(selVisto, imgSel) : null;
  const deformada = selVisto && imgSel ? isStretched(selVisto, imgSel) : false;
  const afuera = elegidos.some((it) => outsidePaper(verItem(it), paper));
  const zoomPct = Math.round((escala / PX_POR_MM_PANTALLA) * 100);
  const cursorVista = espacio || dragRef.current?.tipo === 'vista' ? 'grab' : tool === 'measure' ? 'crosshair' : 'default';

  const elegirHerramienta = (id) => { setTool(id); if (id !== 'measure') setMedida(null); };

  return (
    <div
      ref={raizRef}
      className="flex h-full min-h-0 w-full flex-col bg-ink-950 text-ink-100"
      data-vista="hoja-en-blanco"
      // Un botón recién tocado no se queda con el teclado (si no, Espacio o Enter lo volverían a apretar).
      onClick={(e) => { const b = e.target.closest?.('button'); if (b && document.activeElement === b) b.blur(); }}
    >
      {/* ── Barra de propiedades (arriba, como en Corel) ── */}
      <div className="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-ink-700 bg-ink-900 px-3 py-1.5 text-xs" data-barra="propiedades">
        <div className="flex items-center gap-1.5" data-grupo="papel">
          <span className="text-ink-400">Hoja</span>
          <select
            name="papel"
            value={medidaPapel ? 'medida' : (papelId ?? 'medida')}
            onChange={(e) => elegirPapel(e.target.value)}
            className="rounded border border-ink-500 bg-ink-950 px-1.5 py-1 text-ink-100 outline-none focus:border-accent-500"
          >
            <optgroup label="Tamaños de hoja de la app">
              {papeles.filter((p) => p.grupo === 'app').map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </optgroup>
            <optgroup label="Otros">
              {papeles.filter((p) => p.grupo !== 'app').map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </optgroup>
            <option value="medida">A medida…</option>
          </select>
          {(medidaPapel || !papelId) && (
            <span className="flex items-center gap-1">
              <Texto
                name="papelAncho"
                valor={medidaPapel?.w ?? fmtMm(paper.w)}
                titulo="Ancho de la hoja en mm"
                onCommit={(t) => { const m = { w: t, h: medidaPapel?.h ?? fmtMm(paper.h) }; setMedidaPapel(m); aplicarMedidaPapel(m); }}
              />
              ×
              <Texto
                name="papelAlto"
                valor={medidaPapel?.h ?? fmtMm(paper.h)}
                titulo="Alto de la hoja en mm"
                onCommit={(t) => { const m = { w: medidaPapel?.w ?? fmtMm(paper.w), h: t }; setMedidaPapel(m); aplicarMedidaPapel(m); }}
              />
              <span className="text-ink-400">mm</span>
            </span>
          )}
          <span className="flex items-center rounded border border-ink-500 bg-ink-950 p-0.5">
            <button type="button" data-accion="papel-vertical" onClick={() => girarPapel(false)} title="Hoja vertical" className={`rounded px-1.5 py-0.5 ${!apaisada ? 'bg-ink-700 text-white' : 'text-ink-300 hover:bg-ink-800'}`}>
              <svg width="10" height="14" viewBox="0 0 10 14"><rect x="1" y="1" width="8" height="12" fill="none" stroke="currentColor" /></svg>
            </button>
            <button type="button" data-accion="papel-apaisada" onClick={() => girarPapel(true)} title="Hoja apaisada" className={`rounded px-1.5 py-0.5 ${apaisada ? 'bg-ink-700 text-white' : 'text-ink-300 hover:bg-ink-800'}`}>
              <svg width="14" height="10" viewBox="0 0 14 10"><rect x="1" y="1" width="12" height="8" fill="none" stroke="currentColor" /></svg>
            </button>
          </span>
          <span className="text-ink-500" data-campo="medida-hoja">{fmtMm(paper.w)} × {fmtMm(paper.h)} mm</span>
        </div>

        <span className="h-5 w-px bg-ink-700" />

        {cajaSel ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5" data-grupo="objeto">
            {elegidos.length > 1 && <span className="font-medium text-ink-100" data-aviso="varias">{elegidos.length} imágenes</span>}
            <Medida name="objAncho" rotulo="Ancho" titulo={elegidos.length > 1 ? 'Ancho de todo lo elegido junto' : 'Ancho de la imagen en la hoja'} valor={cajaSel.w} min={1} onCommit={(v) => ponerGrupo(setItemSize(cajaSel, { w: v }, { keepAspect: candado }))} />
            <button
              type="button"
              data-accion="candado"
              onClick={() => setCandado((c) => !c)}
              title={candado ? 'Proporción trabada: al cambiar un lado, el otro acompaña. Tocá para destrabar.' : 'Proporción libre: cada lado se cambia solo (deforma). Tocá para trabar.'}
              className={`flex h-7 w-7 items-center justify-center rounded border ${candado ? 'border-accent-500/70 bg-accent-500/15 text-accent-200' : 'border-ink-700 text-ink-400 hover:bg-ink-800'}`}
            >
              <svg width="12" height="14" viewBox="0 0 12 14" fill="none" stroke="currentColor" strokeWidth="1.3">
                <rect x="1.5" y="6" width="9" height="7" rx="1" />
                {candado ? <path d="M3.5 6V4a2.5 2.5 0 0 1 5 0v2" /> : <path d="M3.5 6V4a2.5 2.5 0 0 1 4.6-1.3" />}
              </svg>
            </button>
            <Medida name="objAlto" rotulo="Alto" titulo={elegidos.length > 1 ? 'Alto de todo lo elegido junto' : 'Alto de la imagen en la hoja'} valor={cajaSel.h} min={1} onCommit={(v) => ponerGrupo(setItemSize(cajaSel, { h: v }, { keepAspect: candado }))} />
            <span className="text-ink-400">mm</span>
            {esc && <span className="flex items-center gap-1" title="Tamaño respecto del tamaño real de la imagen (100 % = tamaño real)">
              <span className="text-ink-400">Escala</span>
              <Texto
                name="objEscala"
                ancho={deformada ? 'w-16' : 'w-12'}
                valor={deformada ? `${Math.round(esc.w)}/${Math.round(esc.h)}` : fmtMm(esc.w, 0)}
                onCommit={(t) => { const v = parseMm(t); if (v > 0) poner(setItemScale(itemSel, imgSel, v)); }}
              />
              <span className="text-ink-400">%</span>
            </span>}
            {calidad && (
              <span
                data-aviso="calidad"
                data-calidad={calidad.calidad}
                className={`rounded border px-1.5 py-0.5 ${CALIDAD[calidad.calidad].clase}`}
                title={`A este tamaño la imagen sale impresa a ${calidad.ppi} puntos por pulgada. ${CALIDAD[calidad.calidad].ayuda}`}
              >
                {calidad.ppi} ppp · {CALIDAD[calidad.calidad].texto}
              </span>
            )}
            {deformada && (
              <button type="button" data-accion="sin-deformar" onClick={() => poner(restoreProportion(itemSel, imgSel))} className="rounded border border-amber-500/60 bg-amber-500/15 px-1.5 py-0.5 text-amber-200 hover:bg-amber-500/25" title="Está deformada. Tocá para volver a la proporción de la imagen.">
                Deformada · arreglar
              </button>
            )}
            <span className="flex items-center gap-0.5 rounded border border-ink-600 bg-ink-950 p-0.5" data-grupo="alinear">
              {ALINEAR.map(([donde, tecla, texto, linea, barras]) => (
                <BotonAlinear
                  key={donde} id={`alinear-${donde}`} linea={linea} barras={barras} onClick={() => alinear(donde)}
                  titulo={`Alinear ${texto} (${tecla}). ${elegidos.length > 1 && !aLaHoja ? 'La última que elegiste queda quieta.' : 'Respecto de la hoja.'}`}
                />
              ))}
              {elegidos.length > 1 && (
                <>
                  <span className="mx-0.5 h-4 w-px bg-ink-600" />
                  {DISTRIBUIR.map(([sentido, titulo, linea, barras]) => (
                    <BotonAlinear key={sentido} id={`distribuir-${sentido}`} titulo={titulo} linea={linea} barras={barras} disabled={elegidos.length < 3} onClick={() => distribuir(sentido)} />
                  ))}
                  <button
                    type="button"
                    data-accion="alinear-a-la-hoja"
                    data-activa={aLaHoja ? 'si' : 'no'}
                    onClick={() => setALaHoja((v) => !v)}
                    title={aLaHoja ? 'Se alinean con la hoja. Tocá para alinear con la última que elegiste.' : 'Se alinean con la última que elegiste. Tocá para alinear con la hoja.'}
                    className={`ml-0.5 h-6 rounded px-1.5 ${aLaHoja ? 'bg-accent-600 text-white' : 'text-ink-200 hover:bg-ink-700'}`}
                  >
                    A la hoja
                  </button>
                </>
              )}
            </span>
            {afuera && <span data-aviso="afuera" className="rounded border border-red-500/60 bg-red-500/15 px-1.5 py-0.5 text-red-200" title="Una parte queda fuera de la hoja y no se imprime.">Se sale de la hoja</span>}
          </div>
        ) : (
          <span className="text-ink-400" data-ayuda="general">
            {tool === 'measure'
              ? 'Regla: hacé clic y arrastrá de un punto a otro. Shift = bien horizontal o vertical. Esc = salir.'
              : items.length
                ? 'Tocá una imagen para ver y cambiar sus medidas. Para elegir varias: Shift+clic, o arrastrá un recuadro alrededor.'
                : 'Arrastrá imágenes o PDF a la hoja, pegalas con Ctrl+V, o tocá el botón + de la izquierda.'}
          </span>
        )}

        <div className="ml-auto flex items-center gap-1.5">
          {onExport && (
            <button type="button" data-accion="exportar" onClick={onExport} disabled={!items.length} className="rounded border border-ink-700 bg-ink-800 px-3 py-1 text-ink-100 hover:border-accent-500 disabled:opacity-40">Exportar PDF</button>
          )}
          {onPrint && (
            <button type="button" data-accion="imprimir" onClick={onPrint} disabled={!items.length} className="rounded bg-accent-600 px-3 py-1 font-medium text-white hover:bg-accent-500 disabled:opacity-40">Imprimir</button>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* ── Caja de herramientas (costado izquierdo) ── */}
        <div className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-ink-700 bg-ink-900 py-2" data-barra="herramientas">
          <Herramienta id="select" activa={tool === 'select'} onElegir={elegirHerramienta} titulo="Seleccionar y mover (V)">
            <svg width="16" height="16" viewBox="0 0 16 16"><path d="M3 1.5 L3 13 L6.2 10 L8.4 14.6 L10.2 13.8 L8 9.3 L12.4 9.3 Z" fill="currentColor" /></svg>
          </Herramienta>
          <Herramienta id="measure" activa={tool === 'measure'} onElegir={elegirHerramienta} titulo="Regla: medir de un punto a otro (M)">
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="-1" y="6.5" width="20" height="5" transform="rotate(-45 9 9)" /><path d="M5.2 9.3l1.4 1.4M7.3 7.2l1.4 1.4M9.4 5.1l1.4 1.4" /></svg>
          </Herramienta>
          <span className="my-1 h-px w-7 bg-ink-700" />
          <Accion id="agregar" titulo="Agregar imágenes o PDF" onClick={() => inputRef.current?.click()}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3"><rect x="2" y="3" width="14" height="12" rx="1.5" /><path d="M9 6v6M6 9h6" /></svg>
          </Accion>
          <Accion id="recortar" titulo="Recortar (y deformar) la imagen elegida" disabled={!imgSel} onClick={() => setCropId(imgSel.id)}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M5 1v12h12M1 5h12v12" /></svg>
          </Accion>
          <Accion id="girar" titulo="Girar 90°" disabled={!elegidos.length} onClick={girar}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M14.5 9a5.5 5.5 0 1 1-2-4.2" /><path d="M12.5 1.5v3.5h-3.5" /></svg>
          </Accion>
          <Accion id="centrar" titulo="Centrar en la hoja (P)" disabled={!elegidos.length} onClick={centrar}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="2" y="2" width="14" height="14" /><rect x="6" y="6" width="6" height="6" fill="currentColor" stroke="none" /></svg>
          </Accion>
          <Accion id="tamano-real" titulo="Tamaño real (escala 100 %)" disabled={!itemSel || !imgSel} onClick={() => poner(setItemScale(itemSel, imgSel, 100))}>
            <span className="text-[10px] font-semibold leading-none">1:1</span>
          </Accion>
          <Accion id="duplicar" titulo="Duplicar (Ctrl+D)" disabled={!elegidos.length} onClick={duplicar}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3"><rect x="2" y="5" width="10" height="11" rx="1" /><path d="M6 5V2h10v11h-4" /></svg>
          </Accion>
          <Accion id="copiar" titulo="Copiar (Ctrl+C): después se pega acá, en otra pestaña o en otro programa" disabled={!elegidos.length} onClick={copiar}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3"><rect x="6" y="6" width="10" height="10" rx="1" /><path d="M12 6V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h3" /></svg>
          </Accion>
          <Accion id="pegar" titulo="Pegar lo copiado (Ctrl+V): de acá, de otra pestaña o de otro programa" onClick={pasteFromButton}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M6 3H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1h-2" /><rect x="6" y="1.5" width="6" height="3" rx="0.8" /><path d="M9 8v5M6.5 10.5h5" /></svg>
          </Accion>
          <Accion id="al-frente" titulo="Traer al frente" disabled={!elegidos.length} onClick={() => ordenar('frente')}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="7" y="7" width="9" height="9" /><rect x="2" y="2" width="9" height="9" fill="currentColor" /></svg>
          </Accion>
          <Accion id="al-fondo" titulo="Mandar al fondo" disabled={!elegidos.length} onClick={() => ordenar('fondo')}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="2" y="2" width="9" height="9" /><rect x="7" y="7" width="9" height="9" fill="currentColor" /></svg>
          </Accion>
          <Accion id="borrar" titulo="Sacar de la hoja (Supr)" disabled={!elegidos.length} onClick={borrar}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M3 5h12M7 5V3h4v2M5 5l.7 10h6.6L13 5" /></svg>
          </Accion>
          <span className="my-1 h-px w-7 bg-ink-700" />
          <Accion id="iman" titulo={iman ? 'Imán prendido: al mover, se pega a los bordes y al centro. Alt = sin imán por un momento.' : 'Imán apagado'} onClick={() => setIman((v) => !v)} activo={iman}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4"><path d="M4 3v6a5 5 0 0 0 10 0V3h-3v6a2 2 0 0 1-4 0V3z" /><path d="M4 6h3M11 6h3" /></svg>
          </Accion>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept="image/*,.heic,.heif,application/pdf"
            data-campo="archivos-hoja"
            className="hidden"
            onChange={(e) => { const f = Array.from(e.target.files || []); e.target.value = ''; agregar(f); }}
          />
        </div>

        {/* ── Mesa de trabajo con reglas ── */}
        <div className="relative min-h-0 min-w-0 flex-1" style={{ display: 'grid', gridTemplateColumns: `${REGLA}px 1fr`, gridTemplateRows: `${REGLA}px 1fr` }}>
          <div className="border-b border-r border-ink-700 bg-ink-900" />
          {/* regla de arriba */}
          <div className="relative overflow-hidden border-b border-ink-700 bg-ink-900" data-regla="x">
            <svg width="100%" height={REGLA} className="absolute inset-0">
              {marcasX.map((m) => {
                const x = origen.x + px(m.mm);
                return (
                  <g key={m.mm}>
                    <line x1={x} y1={m.grande ? 8 : 15} x2={x} y2={REGLA} stroke="#8793a8" strokeWidth="1" />
                    {m.grande && <text x={x + 2} y={9} fontSize="10" fill="#d3dae6">{m.texto}</text>}
                  </g>
                );
              })}
              {cursor && <line x1={origen.x + px(cursor.x)} y1="0" x2={origen.x + px(cursor.x)} y2={REGLA} stroke="#f59e0b" strokeWidth="1" />}
            </svg>
          </div>
          {/* regla del costado */}
          <div className="relative overflow-hidden border-r border-ink-700 bg-ink-900" data-regla="y">
            <svg width={REGLA} height="100%" className="absolute inset-0">
              {marcasY.map((m) => {
                const y = origen.y + px(m.mm);
                return (
                  <g key={m.mm}>
                    <line x1={m.grande ? 8 : 15} y1={y} x2={REGLA} y2={y} stroke="#8793a8" strokeWidth="1" />
                    {m.grande && <text x={9} y={y + 2} fontSize="10" fill="#d3dae6" transform={`rotate(-90 9 ${y + 2})`}>{m.texto}</text>}
                  </g>
                );
              })}
              {cursor && <line x1="0" y1={origen.y + px(cursor.y)} x2={REGLA} y2={origen.y + px(cursor.y)} stroke="#f59e0b" strokeWidth="1" />}
            </svg>
          </div>

          <div
            ref={areaRef}
            data-vista="mesa"
            className={`relative overflow-hidden bg-ink-800 ${sobre ? 'ring-2 ring-inset ring-accent-500' : ''}`}
            style={{ cursor: cursorVista, touchAction: 'none' }}
            onWheel={onWheel}
            onPointerDown={alApretarFondo}
            onPointerMove={(e) => { const p = aMm(e); setCursor({ x: p.x, y: p.y }); }}
            onPointerLeave={() => setCursor(null)}
            onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setSobre(true); } }}
            onDragLeave={() => setSobre(false)}
            onDrop={(e) => {
              if (!e.dataTransfer?.files?.length) return;
              e.preventDefault();
              e.stopPropagation();
              setSobre(false);
              agregar(e.dataTransfer.files, aMm(e));
            }}
          >
            {/* la hoja */}
            <div
              data-vista="papel"
              className="absolute bg-white shadow-[0_2px_18px_rgba(0,0,0,0.55)]"
              style={{ left: origen.x, top: origen.y, width: px(paper.w), height: px(paper.h) }}
            />
            {!items.length && area.w > 0 && (
              <div
                className="pointer-events-none absolute flex items-center justify-center px-6 text-center text-sm text-slate-600"
                style={{ left: origen.x, top: origen.y, width: px(paper.w), height: px(paper.h) }}
              >
                <span>
                  Hoja en blanco<br />
                  <span className="text-xs">Arrastrá imágenes o PDF acá, pegalas con Ctrl+V,<br />o tocá el botón <b>+</b> de la izquierda.</span>
                </span>
              </div>
            )}

            {/* los objetos, en orden de capas */}
            {items.map((crudo) => {
              const it = verItem(crudo);
              const img = imgDe.get(it.imageId);
              const girada = it.rot === 90 || it.rot === 270;
              const w = px(it.w);
              const h = px(it.h);
              return (
                <div
                  key={it.id}
                  data-objeto={it.id}
                  className="absolute"
                  style={{ left: origen.x + px(it.x), top: origen.y + px(it.y), width: w, height: h, cursor: tool === 'select' && !espacio ? 'move' : undefined }}
                  onPointerDown={alApretarObjeto(crudo)}
                >
                  {img ? (
                    <img
                      src={img.dataUrl}
                      alt=""
                      draggable={false}
                      style={{
                        position: 'absolute', left: '50%', top: '50%',
                        width: girada ? h : w, height: girada ? w : h,
                        maxWidth: 'none', maxHeight: 'none',
                        transform: `translate(-50%, -50%) rotate(${it.rot || 0}deg)`,
                        userSelect: 'none', pointerEvents: 'none',
                      }}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center border border-dashed border-red-400 bg-red-50 text-[10px] text-red-500">falta la imagen</div>
                  )}
                </div>
              );
            })}

            {/* borde de la hoja por encima (se ve lo que queda afuera) */}
            <div
              className="pointer-events-none absolute border border-slate-500/70"
              style={{ left: origen.x, top: origen.y, width: px(paper.w), height: px(paper.h) }}
            />

            {/* líneas del imán */}
            {guias.x != null && (
              <div className="pointer-events-none absolute top-0 h-full border-l border-dashed border-fuchsia-400" style={{ left: origen.x + px(guias.x) }} data-guia="x" />
            )}
            {guias.y != null && (
              <div className="pointer-events-none absolute left-0 w-full border-t border-dashed border-fuchsia-400" style={{ top: origen.y + px(guias.y) }} data-guia="y" />
            )}

            {/* recuadro para elegir varias */}
            {marco && (
              <div
                data-caja="marco"
                className="pointer-events-none absolute border border-dashed border-accent-500 bg-accent-500/10"
                style={{
                  left: origen.x + px(Math.min(marco.a.x, marco.b.x)), top: origen.y + px(Math.min(marco.a.y, marco.b.y)),
                  width: px(Math.abs(marco.b.x - marco.a.x)), height: px(Math.abs(marco.b.y - marco.a.y)),
                }}
              />
            )}

            {/* con varias elegidas: el borde de cada una */}
            {elegidos.length > 1 && tool === 'select' && elegidos.map(verItem).map((it) => (
              <div
                key={it.id}
                data-caja="elegida"
                className="pointer-events-none absolute"
                style={{ left: origen.x + px(it.x), top: origen.y + px(it.y), width: px(it.w), height: px(it.h), border: '1px solid #38bdf8' }}
              />
            ))}

            {/* selección: recuadro fino + ocho tiradores (de una o de todas juntas) */}
            {cajaSel && tool === 'select' && (
              <>
                <div
                  data-caja="seleccion"
                  className="pointer-events-none absolute"
                  style={{
                    left: origen.x + px(cajaSel.x), top: origen.y + px(cajaSel.y), width: px(cajaSel.w), height: px(cajaSel.h),
                    border: `1px ${elegidos.length > 1 ? 'dashed' : 'solid'} #38bdf8`, boxShadow: '0 0 0 1px rgba(0,0,0,0.45)',
                  }}
                />
                {TIRADORES.map(([t, fx, fy, cur]) => (
                  <div
                    key={t}
                    data-tirador={t}
                    onPointerDown={alApretarTirador(t)}
                    className="absolute flex h-4 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                    style={{ left: origen.x + px(cajaSel.x + cajaSel.w * fx), top: origen.y + px(cajaSel.y + cajaSel.h * fy), cursor: cur }}
                    title={t.length === 2 ? 'Esquina: agranda o achica parejo · Alt = libre · Shift = desde el centro' : 'Lado: estira ese lado · Shift = desde el centro'}
                  >
                    <span className="block h-2 w-2 border border-black bg-white" />
                  </div>
                ))}
                {/* medidas al lado del objeto mientras se lo arrastra */}
                {vivo && (
                  <div
                    data-aviso="medida-viva"
                    className="pointer-events-none absolute -translate-x-1/2 whitespace-nowrap rounded bg-black/80 px-1.5 py-0.5 text-[11px] text-white"
                    style={{ left: origen.x + px(cajaSel.x + cajaSel.w / 2), top: origen.y + px(cajaSel.y + cajaSel.h) + 8 }}
                  >
                    {fmtMm(cajaSel.w)} × {fmtMm(cajaSel.h)} mm
                  </div>
                )}
              </>
            )}

            {/* regla de medir */}
            {medida && medida.dist > 0 && (() => {
              const ax = origen.x + px(medida.a.x);
              const ay = origen.y + px(medida.a.y);
              const bx = origen.x + px(medida.b.x);
              const by = origen.y + px(medida.b.y);
              return (
                <>
                  <svg className="pointer-events-none absolute inset-0 h-full w-full" data-vista="medida">
                    <line x1={ax} y1={ay} x2={bx} y2={by} stroke="#000" strokeWidth="3" opacity="0.5" />
                    <line x1={ax} y1={ay} x2={bx} y2={by} stroke="#f59e0b" strokeWidth="1.5" />
                    <circle cx={ax} cy={ay} r="3.5" fill="#f59e0b" stroke="#000" />
                    <circle cx={bx} cy={by} r="3.5" fill="#f59e0b" stroke="#000" />
                  </svg>
                  <div
                    data-aviso="medida"
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-full whitespace-nowrap rounded bg-amber-500 px-2 py-0.5 text-xs font-semibold text-black shadow"
                    style={{ left: (ax + bx) / 2, top: (ay + by) / 2 - 8 }}
                  >
                    {fmtMm(medida.dist)} mm
                  </div>
                </>
              );
            })()}

            {/* zoom, fijo en la esquina */}
            <div
              data-vista="zoom"
              className="absolute bottom-2 right-2 flex cursor-default items-center gap-1 rounded bg-ink-900/90 px-2 py-1 text-[11px] text-ink-200"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button type="button" data-zoom="menos" onClick={() => zoomPor(1 / 1.4)} className="rounded px-1.5 hover:bg-ink-700" title="Alejar">−</button>
              <span data-zoom="valor" className="min-w-[3.4em] text-center" title="100 % = tamaño real en la pantalla">{zoomPct}%</span>
              <button type="button" data-zoom="mas" onClick={() => zoomPor(1.4)} className="rounded px-1.5 hover:bg-ink-700" title="Acercar (también con la rueda del mouse)">+</button>
              <button type="button" data-zoom="hoja" onClick={verHoja} className="rounded px-1.5 hover:bg-ink-700" title="Ver la hoja entera (F4)">Ver hoja</button>
            </div>

            {(cargando || mensaje) && (
              <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded bg-black/80 px-3 py-1 text-xs text-white" data-aviso="estado">
                {cargando ? 'Cargando imágenes…' : mensaje}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Barra de estado (abajo) ── */}
      <div className="flex min-h-[26px] flex-wrap items-center gap-x-4 gap-y-0.5 border-t border-ink-700 bg-ink-900 px-3 py-1 text-[11px] text-ink-300" data-barra="estado">
        <span className="w-44 tabular-nums" data-campo="cursor">
          {cursor ? `X ${fmtMm(cursor.x)}   Y ${fmtMm(cursor.y)} mm` : 'X —   Y — mm'}
        </span>
        {medida && medida.dist > 0 ? (
          <span data-campo="medida" className="text-amber-200">
            Medida: <b>{fmtMm(medida.dist)} mm</b> · a lo ancho {fmtMm(medida.dx)} · a lo alto {fmtMm(medida.dy)} · ángulo {fmtMm(medida.angulo)}°
          </span>
        ) : selVisto && imgSel ? (
          <span data-campo="objeto" className="truncate">
            {imgSel.name || 'Imagen'} · {fmtMm(selVisto.w)} × {fmtMm(selVisto.h)} mm · archivo de {imgSel.width} × {imgSel.height} px · posición <span data-campo="posicion">X {fmtMm(selVisto.x)} Y {fmtMm(selVisto.y)}</span>
          </span>
        ) : cajaSel ? (
          <span data-campo="objeto" className="truncate">
            {elegidos.length} imágenes elegidas · {fmtMm(cajaSel.w)} × {fmtMm(cajaSel.h)} mm entre todas · Shift+clic = sumar o sacar una
          </span>
        ) : (
          <span className="text-ink-500">
            Rueda = zoom · Espacio y arrastrar (o rueda apretada) = correr la vista · arrastrar un recuadro = elegir varias · Ctrl+A = todas · flechas = mover 1 mm (Shift 10, Ctrl 0,1) · Ctrl al mover = en línea recta · Supr = sacar
          </span>
        )}
        <span className="ml-auto text-ink-500">{items.length} {items.length === 1 ? 'imagen' : 'imágenes'} en la hoja</span>
      </div>

      {imgCrop && (
        <ImageCropModal
          open
          image={imgCrop}
          getPlacement={() => {
            const it = items.find((x) => x.imageId === imgCrop.id);
            if (!it) return null;
            const girada = it.rot === 90 || it.rot === 270;
            return { wMm: girada ? it.h : it.w, hMm: girada ? it.w : it.h, fit: 'contain' };
          }}
          onApply={alRecortar}
          onClose={() => setCropId(null)}
        />
      )}
    </div>
  );
}

// Botón de herramienta (queda marcado mientras está en uso).
function Herramienta({ id, titulo, activa, onElegir, children }) {
  return (
    <button
      type="button"
      data-herramienta={id}
      data-activa={activa ? 'si' : 'no'}
      onClick={() => onElegir(id)}
      title={titulo}
      className={`flex h-9 w-9 items-center justify-center rounded border ${
        activa ? 'border-accent-500 bg-accent-600 text-white' : 'border-transparent text-ink-200 hover:bg-ink-700'
      }`}
    >
      {children}
    </button>
  );
}

// Botón chico de alinear o distribuir, en la barra de arriba.
function BotonAlinear({ id, titulo, linea, barras, onClick, disabled = false }) {
  return (
    <button type="button" data-accion={id} title={titulo} onClick={onClick} disabled={disabled} className="flex h-6 w-6 items-center justify-center rounded text-ink-100 hover:bg-ink-700 disabled:opacity-40">
      <svg width="16" height="16" viewBox="0 0 16 16">
        <path d={linea} stroke="#5b8cff" strokeWidth="1.4" />
        {barras.map(([x, y, w, h]) => <rect key={`${x},${y}`} x={x} y={y} width={w} height={h} fill="currentColor" />)}
      </svg>
    </button>
  );
}

// Botón de acción de la caja de herramientas (hace algo una vez).
function Accion({ id, titulo, onClick, disabled, children, activo = false }) {
  return (
    <button
      type="button"
      data-accion={id}
      onClick={onClick}
      disabled={disabled}
      title={titulo}
      className={`flex h-9 w-9 items-center justify-center rounded border disabled:opacity-40 ${
        activo ? 'border-amber-400/70 bg-amber-500/20 text-amber-200' : 'border-transparent text-ink-200 hover:bg-ink-700'
      }`}
    >
      {children}
    </button>
  );
}

// Casillero de texto que aplica al salir o con Enter.
function Texto({ valor, onCommit, name, titulo, ancho = 'w-14' }) {
  const [texto, setTexto] = useState(valor);
  // `vuelta` cambia en cada intento: si lo escrito no valía, vuelve el valor real.
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => { setTexto(valor); }, [valor, vuelta]);
  return (
    <input
      name={name}
      type="text"
      inputMode="decimal"
      value={texto}
      title={titulo}
      onChange={(e) => setTexto(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => { if (texto !== valor) { onCommit(texto); setVuelta((n) => n + 1); } }}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } else if (e.key === 'Escape') { setTexto(valor); } }}
      className={`${ancho} rounded border border-ink-500 bg-ink-950 px-1.5 py-1 text-right text-ink-100 outline-none focus:border-accent-500`}
    />
  );
}

// Una medida en mm con su rótulo y botones − / + (de a 1 mm; si se deja apretado, sigue).
function Medida({ rotulo, valor, onCommit, name, titulo, min = -5000, paso = 1 }) {
  const mostrado = fmtMm(valor);
  const ref = useRef(null);
  const actual = useRef(valor);
  actual.current = valor;
  const cb = useRef(onCommit);
  cb.current = onCommit;
  const soltar = () => { clearTimeout(ref.current?.t); clearInterval(ref.current?.i); ref.current = null; };
  useEffect(() => soltar, []);
  const mover = (d) => cb.current(Math.max(min, Math.round((actual.current + d) * 10) / 10));
  const boton = (d, etiqueta) => (
    <button
      type="button"
      data-paso={d > 0 ? 'mas' : 'menos'}
      title={`${d > 0 ? 'Sumar' : 'Restar'} ${paso} mm`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        soltar();
        ref.current = { t: setTimeout(() => { if (ref.current) ref.current.i = setInterval(() => mover(d), 70); }, 380), i: null };
      }}
      onPointerUp={soltar}
      onPointerLeave={soltar}
      onPointerCancel={soltar}
      onClick={() => mover(d)}
      className="h-6 w-5 rounded border border-ink-500 bg-ink-800 text-center leading-none text-ink-100 hover:border-accent-500 hover:text-white"
    >
      {etiqueta}
    </button>
  );
  return (
    <span className="flex items-center gap-1" title={titulo}>
      <span className="text-ink-400">{rotulo}</span>
      {boton(-paso, '−')}
      <Texto
        name={name}
        valor={mostrado}
        onCommit={(t) => { const v = parseMm(t); if (Number.isFinite(v) && v >= min) onCommit(v); }}
      />
      {boton(paso, '+')}
    </span>
  );
}
