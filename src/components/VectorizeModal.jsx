// VECTORIZAR: pasa una imagen (logo, dibujo, captura de WhatsApp) a un vector de
// colores planos. El trabajo pesado lo hace el motor (python/vectorize_engine.py,
// por window.printlayout.vectorizar): acá se elige la imagen, se ve el resultado
// al lado del original y, lo más importante, se manejan los COLORES:
//
//   - UNIR los colores parecidos (un contorno que salió partido en tres
//     marrones pasa a ser uno solo), eligiéndolos de la lista o tocándolos en
//     el dibujo;
//   - QUITAR un color (queda transparente: sacar el fondo blanco de un logo);
//   - cambiarle el color a uno; más o menos colores con − / +.
//
// Cada cambio es solo una lista nueva de grupos de colores (lib/vectorColors.js):
// el motor vuelve a trazar en 1-2 s sin analizar la imagen de nuevo.
//
// Salidas: Guardar PDF, Guardar SVG, o "Usar en la hoja en blanco" (entra a su
// medida en mm y al exportar/imprimir sale en vectores).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  agruparAuto, absorberVacios, unir, ocultar, pintar, menosColores, masColores, puedeMas,
  paraMotor, hexDe, pxDe, cuantosVisibles, parecidos, medidaInicial,
} from '../lib/vectorColors.js';
import { prepararImagen } from '../lib/imagenEntrada.js';
import { readImageFile } from '../lib/images.js';
import { adjuntarPaginaPdf } from '../lib/pdfPaginaSuelta.js';

const LADO_MAX = 4096;      // lo que acepta el motor (más no mejora nada)
const LADO_VISTA = 3000;    // píxeles de la vista que va a la hoja en blanco
const ZOOM_MIN = 0.2;
const ZOOM_MAX = 40;
const MM_MIN = 5;
const MM_MAX = 2000;
const CLAVE_MEJORAR = 'printlayout.vectorizar.mejorar';

const claveDe = (g) => g.ids[0];
const sinExt = (n) => String(n || 'imagen').replace(/\.[a-z0-9]{2,5}$/i, '');
const nombreSeguro = (n) => sinExt(n).replace(/[\\/:*?"<>|]+/g, '_').trim() || 'vector';
const fmt = (v) => String(Math.round(v * 10) / 10).replace('.', ',');

const ETAPAS = {
  leer: 'Abriendo la imagen…',
  mejorar: 'Mejorando la imagen con IA…',
  analizar: 'Buscando los colores…',
  trazar: 'Dibujando los vectores…',
};

// Cuadriculado de fondo: deja ver qué quedó transparente.
const CUADRICULA = {
  backgroundColor: '#ffffff',
  backgroundImage: 'linear-gradient(45deg, #d9dde5 25%, transparent 25%), linear-gradient(-45deg, #d9dde5 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #d9dde5 75%), linear-gradient(-45deg, transparent 75%, #d9dde5 75%)',
  backgroundSize: '16px 16px',
  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0',
};

const ESTILOS = `
.vz-svg svg { display: block; width: 100%; height: 100%; }
.vz-svg [data-g] { transition: opacity .12s; }
.vz-svg .vz-tenue { opacity: .1; }
.vz-svg .vz-marca { fill: none !important; pointer-events: none; }
.vz-svg .vz-marca-a { stroke: #ffffff; stroke-width: 3.5px; }
.vz-svg .vz-marca-b { stroke: #ff1fd1; stroke-width: 1.75px; }
.vz-svg .vz-marca path, .vz-svg rect.vz-marca { vector-effect: non-scaling-stroke; }
`;

export default function VectorizeModal({ open, onClose, onUseInSheet, sheetLabel = 'Usar en la hoja en blanco' }) {
  const api = typeof window !== 'undefined' ? window.printlayout?.vectorizar : null;
  const inputRef = useRef(null);
  const colorRef = useRef(null);
  const areaRef = useRef(null);
  const vectorRef = useRef(null);
  const finosRef = useRef([]);
  const serieRef = useRef(0);          // cambia al cargar otra imagen o cerrar: lo viejo se descarta
  const trazoRef = useRef({ corriendo: false, pendiente: null });
  const arrastreRef = useRef(null);
  const inicialRef = useRef([]);       // los colores con que arrancó la imagen ("Empezar de nuevo")
  const pinturaRef = useRef(null);     // { clave, resultado }: el selector de color manda muchos cambios seguidos

  const [fase, setFase] = useState('vacio');   // 'vacio' | 'cargando' | 'listo'
  const [origen, setOrigen] = useState(null);  // { file, nombre, url, w, h, srcW, srcH }
  const [info, setInfo] = useState(null);      // lo que devuelve el motor al cargar
  const [grupos, setGrupos] = useState([]);
  const [sel, setSel] = useState([]);          // claves de los grupos elegidos
  const [historia, setHistoria] = useState([]);
  const [trazo, setTrazo] = useState(null);    // { svg, grupos, areas }
  const [trazando, setTrazando] = useState(false);
  const [avance, setAvance] = useState(null);  // { etapa, pct }
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);    // { text, path? }
  const [mejorar, setMejorar] = useState(() => {
    try { return localStorage.getItem(CLAVE_MEJORAR) !== '0'; } catch (_) { return true; }
  });
  const [anchoMm, setAnchoMm] = useState(100);
  const [anchoTexto, setAnchoTexto] = useState(null); // mientras se escribe
  const [vista, setVista] = useState('vector'); // 'vector' | 'comparar' | 'original'
  const [corte, setCorte] = useState(0.5);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [ocupado, setOcupado] = useState(null); // 'pdf' | 'svg' | 'hoja'
  const [sucio, setSucio] = useState(false);
  const [resalte, setResalte] = useState(null);
  const [sobre, setSobre] = useState(false);   // arrastrando un archivo encima
  const [sinMotor, setSinMotor] = useState(null);

  const finos = finosRef.current;
  const altoMm = info ? (anchoMm * info.h) / info.w : 0;

  // ---- abrir / cerrar ----
  const soltarTodo = useCallback(() => {
    serieRef.current += 1;
    trazoRef.current = { corriendo: false, pendiente: null };
    finosRef.current = [];
    setFase('vacio'); setInfo(null); setGrupos([]); setSel([]); setHistoria([]); setTrazo(null);
    setTrazando(false); setAvance(null); setError(null); setAviso(null); setOcupado(null);
    setSucio(false); setResalte(null); setVista('vector'); setCorte(0.5); setZoom(1); setPan({ x: 0, y: 0 });
    setOrigen((o) => { if (o?.url) URL.revokeObjectURL(o.url); return null; });
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    let vivo = true;
    setSinMotor(null);
    if (!api) setSinMotor('Vectorizar solo funciona en el programa instalado.');
    else api.disponible().then((d) => { if (vivo && !d?.ok) setSinMotor(d?.error || 'A esta instalación le falta el motor de vectorizado.'); }).catch(() => {});
    const quitar = api?.onProgreso?.((p) => { if (vivo) setAvance(p); });
    return () => {
      vivo = false;
      quitar?.();
      // Al cerrar se suelta el motor (libera memoria y corta lo que esté haciendo).
      try { api?.cerrar?.(); } catch (_) { /* ya cerrado */ }
      soltarTodo();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const cerrar = () => {
    if (ocupado) return;
    if (fase === 'listo' && sucio && !window.confirm('¿Cerrar Vectorizar? El dibujo todavía no se guardó ni se usó.')) return;
    onClose?.();
  };

  // ---- trazar (de a uno; si llegan varios cambios seguidos, vale el último) ----
  const trazar = useCallback((gs) => {
    const st = trazoRef.current;
    st.pendiente = gs;
    if (st.corriendo) return;
    st.corriendo = true;
    setTrazando(true);
    (async () => {
      const serie = serieRef.current;
      try {
        while (st.pendiente && serie === serieRef.current) {
          const actual = st.pendiente;
          st.pendiente = null;
          const r = await api.trazar(paraMotor(actual, finosRef.current));
          if (serie !== serieRef.current) return;
          if (!r?.ok) { setError(r?.error || 'No se pudo dibujar el vector.'); continue; }
          setError(null);
          setTrazo({ svg: r.svg, grupos: actual, areas: r.grupos.map((g) => g.px) });
        }
      } finally {
        if (serie === serieRef.current) { st.corriendo = false; setTrazando(false); }
      }
    })();
  }, [api]);

  // ---- cargar una imagen ----
  const cargar = async (file, conMejora = mejorar) => {
    if (!file || !api || sinMotor) return;
    serieRef.current += 1;
    const serie = serieRef.current;
    trazoRef.current = { corriendo: false, pendiente: null };
    setError(null); setAviso(null); setTrazando(false);
    setFase('cargando'); setAvance({ etapa: 'leer', pct: 0 });
    try {
      const img = await prepararImagen(file, LADO_MAX);
      if (serie !== serieRef.current) return;
      const url = URL.createObjectURL(img.blob);
      setOrigen((o) => { if (o?.url) URL.revokeObjectURL(o.url); return { file, nombre: file.name || 'imagen', url, w: img.w, h: img.h, srcW: img.srcW, srcH: img.srcH }; });
      const bytes = new Uint8Array(await img.blob.arrayBuffer());
      const r = await api.cargar(bytes, conMejora);
      if (serie !== serieRef.current) return;
      if (!r?.ok) throw new Error(r?.error || 'No se pudo vectorizar la imagen.');
      finosRef.current = r.finos;
      setAvance({ etapa: 'trazar', pct: 0 });
      let gs = agruparAuto(r.finos, { minPx: r.minPx });
      let t = await api.trazar(paraMotor(gs, r.finos));
      if (serie !== serieRef.current) return;
      if (!t?.ok) throw new Error(t?.error || 'No se pudo dibujar el vector.');
      // Un color que quedó sin área (era solo el borde entre otros dos) no es un color.
      const limpios = absorberVacios(gs, t.grupos.map((g) => g.px), r.finos, r.minPx / 4);
      if (limpios !== gs) {
        gs = limpios;
        t = await api.trazar(paraMotor(gs, r.finos));
        if (serie !== serieRef.current) return;
        if (!t?.ok) throw new Error(t?.error || 'No se pudo dibujar el vector.');
      }
      inicialRef.current = gs;
      setInfo(r);
      setGrupos(gs); setSel([]); setHistoria([]);
      setTrazo({ svg: t.svg, grupos: gs, areas: t.grupos.map((g) => g.px) });
      setAnchoMm(medidaInicial(img.srcW, img.srcH).w); setAnchoTexto(null);
      setVista('vector'); setZoom(1); setPan({ x: 0, y: 0 });
      setSucio(true);
      setFase('listo');
    } catch (err) {
      if (serie !== serieRef.current) return;
      setError(err?.message || 'No se pudo vectorizar la imagen.');
      setFase('vacio');
      setOrigen((o) => { if (o?.url) URL.revokeObjectURL(o.url); return null; });
    } finally {
      if (serie === serieRef.current) setAvance(null);
    }
  };

  const cancelarCarga = () => {
    serieRef.current += 1;
    try { api?.cerrar?.(); } catch (_) { /* ya cerrado */ }
    setFase('vacio'); setAvance(null);
    setOrigen((o) => { if (o?.url) URL.revokeObjectURL(o.url); return null; });
  };

  const cambiarMejorar = (v) => {
    setMejorar(v);
    try { localStorage.setItem(CLAVE_MEJORAR, v ? '1' : '0'); } catch (_) { /* sin memoria */ }
    if (fase === 'listo' && origen?.file) {
      if (historia.length && !window.confirm('Se vuelve a vectorizar la imagen y se pierden los cambios de colores. ¿Seguir?')) { setMejorar(!v); return; }
      cargar(origen.file, v);
    }
  };

  // ---- cambios de colores ----
  const cambiar = (nuevos, nuevaSel = [], { sinHistoria = false } = {}) => {
    if (!nuevos || nuevos === grupos) return;
    pinturaRef.current = null;
    if (!sinHistoria) setHistoria((h) => [...h.slice(-49), { grupos, sel }]);
    setGrupos(nuevos);
    setSel(nuevaSel.filter((k) => nuevos.some((g) => claveDe(g) === k)));
    setSucio(true); setAviso(null);
    trazar(nuevos);
  };
  const deshacer = () => {
    if (!historia.length || fase !== 'listo') return;
    const ant = historia[historia.length - 1];
    pinturaRef.current = null;
    setHistoria((h) => h.slice(0, -1));
    setGrupos(ant.grupos); setSel(ant.sel); setSucio(true);
    trazar(ant.grupos);
  };
  const indicesSel = useMemo(() => sel.map((k) => grupos.findIndex((g) => claveDe(g) === k)).filter((i) => i >= 0), [sel, grupos]);
  const gruposSel = indicesSel.map((i) => grupos[i]);
  const todosQuitados = gruposSel.length > 0 && gruposSel.every((g) => g.oculto);
  const cercanos = useMemo(() => (indicesSel.length ? parecidos(grupos, indicesSel, finos) : []), [indicesSel, grupos, finos]);

  const hacerUnir = () => {
    if (indicesSel.length < 2) return;
    const todos = new Set(indicesSel.flatMap((i) => grupos[i].ids));
    const nuevos = unir(grupos, indicesSel, finos);
    const unido = nuevos.find((g) => g.ids.every((id) => todos.has(id)) && g.ids.length === todos.size);
    cambiar(nuevos, unido ? [claveDe(unido)] : []);
  };
  const hacerQuitar = () => { if (indicesSel.length) cambiar(ocultar(grupos, indicesSel, !todosQuitados), sel); };
  // Mientras se mueve el selector de color llegan decenas de cambios: cuentan
  // como UNO solo para el Deshacer (vuelve al color de antes de abrirlo).
  const hacerPintar = (hex) => {
    if (indicesSel.length !== 1) return;
    const clave = sel[0];
    const sigue = pinturaRef.current?.clave === clave && pinturaRef.current.resultado === grupos;
    const nuevos = pintar(grupos, indicesSel[0], hex);
    cambiar(nuevos, sel, { sinHistoria: sigue });
    pinturaRef.current = { clave, resultado: nuevos };
  };
  const hacerMenos = () => cambiar(menosColores(grupos, finos), []);
  const hacerMas = () => cambiar(masColores(grupos, finos), []);
  const empezarDeNuevo = () => { if (inicialRef.current.length) cambiar(inicialRef.current, []); };
  const elegirParecidos = () => setSel((s) => [...new Set([...s, ...cercanos.map((i) => claveDe(grupos[i]))])]);
  const alternar = (clave, sumar) => setSel((s) => {
    if (!sumar) return s.length === 1 && s[0] === clave ? [] : [clave];
    return s.includes(clave) ? s.filter((k) => k !== clave) : [...s, clave];
  });

  // Áreas del último trazado, por clave (mientras se vuelve a trazar, la estimada).
  const totalPx = info ? info.w * info.h : 1;
  const areaDe = (g) => {
    const i = trazo?.grupos?.findIndex((x) => claveDe(x) === claveDe(g) && x.ids.length === g.ids.length) ?? -1;
    return i >= 0 ? trazo.areas[i] : pxDe(g, finos);
  };

  // ---- teclado, pegar ----
  const teclasRef = useRef(null);
  teclasRef.current = (e) => {
    // Las teclas que usa esta ventana no siguen de largo hacia lo que hay atrás.
    const mia = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'Escape') { mia(); if (fase === 'cargando') cancelarCarga(); else if (sel.length) setSel([]); else cerrar(); return; }
    if (/^(INPUT|TEXTAREA)$/.test(e.target?.tagName || '') && e.target?.type !== 'checkbox') return;
    if (fase !== 'listo' || ocupado) return;
    const k = (e.key || '').toLowerCase();
    if (k === 'z' && (e.ctrlKey || e.metaKey)) { mia(); deshacer(); }
    else if (k === 'u' && !e.ctrlKey && !e.metaKey && !e.altKey) { mia(); hacerUnir(); }
    else if ((k === 'delete' || k === 'backspace') && indicesSel.length) { mia(); hacerQuitar(); }
    else if (k === 'f4' || k === '0') { mia(); setZoom(1); setPan({ x: 0, y: 0 }); }
  };
  const pegarRef = useRef(null);
  pegarRef.current = (e) => {
    if (ocupado || fase === 'cargando') return;
    const f = Array.from(e.clipboardData?.files || []).find((x) => /^image\//.test(x.type));
    if (!f) return;
    e.preventDefault();
    cargar(new File([f], f.name && f.name !== 'image.png' ? f.name : 'pegada.png', { type: f.type }));
  };
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => teclasRef.current?.(e);
    const onPaste = (e) => pegarRef.current?.(e);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('paste', onPaste);
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('paste', onPaste); };
  }, [open]);

  // ---- vista: tamaño, zoom, mover ----
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el || !open) return undefined;
    const medir = () => {
      const r = el.getBoundingClientRect();
      setArea((a) => (Math.abs(a.w - r.width) > 0.5 || Math.abs(a.h - r.height) > 0.5 ? { w: r.width, h: r.height } : a));
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, fase]);

  const W = info?.w || origen?.w || 1;
  const H = info?.h || origen?.h || 1;
  const base = area.w > 0 ? Math.max(0.01, Math.min((area.w - 56) / W, (area.h - 56) / H)) : 0;
  const dw = W * base * zoom;
  const dh = H * base * zoom;
  const left = area.w / 2 - dw / 2 + pan.x;
  const top = area.h / 2 - dh / 2 + pan.y;

  const zoomEn = (factor, mx = 0, my = 0) => {
    const z2 = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom * factor));
    if (z2 === zoom) return;
    const k = z2 / zoom;
    setPan({ x: mx - (mx - pan.x) * k, y: my - (my - pan.y) * k });
    setZoom(z2);
  };
  const ruedaRef = useRef(null);
  ruedaRef.current = (e) => {
    if (fase !== 'listo') return;
    e.preventDefault();
    const r = areaRef.current.getBoundingClientRect();
    zoomEn(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
  };
  useEffect(() => {
    const el = areaRef.current;
    if (!el || !open) return undefined;
    const fn = (e) => ruedaRef.current?.(e);
    el.addEventListener('wheel', fn, { passive: false });
    return () => el.removeEventListener('wheel', fn);
  }, [open, fase]);

  const alBajar = (e) => {
    if (fase !== 'listo' || (e.button !== 0 && e.button !== 1)) return;
    arrastreRef.current = { x: e.clientX, y: e.clientY, pan, movio: false, boton: e.button, destino: e.target };
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch (_) { /* puntero que ya no está */ }
  };
  const alMover = (e) => {
    const a = arrastreRef.current;
    if (!a) return;
    if (a.divisor) {
      setCorte(Math.min(1, Math.max(0, (e.clientX - a.izq) / Math.max(1, a.ancho))));
      return;
    }
    const dx = e.clientX - a.x; const dy = e.clientY - a.y;
    if (!a.movio && Math.hypot(dx, dy) < 4) return;
    a.movio = true;
    setPan({ x: a.pan.x + dx, y: a.pan.y + dy });
  };
  const alSoltar = (e) => {
    const a = arrastreRef.current;
    arrastreRef.current = null;
    if (!a || a.divisor || a.movio || a.boton !== 0) return;
    // Clic sin arrastrar: elegir el color que se tocó (Shift o Ctrl suma).
    const nodo = a.destino?.closest?.('[data-g]');
    if (!nodo || !trazo) { if (!e.shiftKey && !e.ctrlKey) setSel([]); return; }
    const g = trazo.grupos[Number(nodo.getAttribute('data-g'))];
    if (!g || !grupos.some((x) => claveDe(x) === claveDe(g))) return;
    alternar(claveDe(g), e.shiftKey || e.ctrlKey);
  };
  const bajarDivisor = (e) => {
    e.stopPropagation();
    const r = areaRef.current.getBoundingClientRect();
    arrastreRef.current = { divisor: true, izq: r.left + left, ancho: dw };
    try { areaRef.current.setPointerCapture?.(e.pointerId); } catch (_) { /* puntero que ya no está */ }
  };

  // ---- el dibujo en pantalla ----
  const svgHtml = useMemo(() => (trazo?.svg
    ? trazo.svg.replace(/<svg([^>]*?) width="[^"]*" height="[^"]*"/, '<svg$1 width="100%" height="100%" preserveAspectRatio="none"')
    : ''), [trazo]);
  const vectorHtml = useMemo(() => ({ __html: svgHtml }), [svgHtml]);

  // Marca lo elegido (contorno) y, al pasar por un color de la lista, deja ver
  // solo ese color en el dibujo.
  useEffect(() => {
    const svg = vectorRef.current?.querySelector('svg');
    if (!svg || !trazo) return;
    svg.querySelectorAll('.vz-marca').forEach((n) => n.remove());
    const indice = (clave) => trazo.grupos.findIndex((g) => claveDe(g) === clave);
    const capas = svg.querySelectorAll('[data-g]');
    const iRes = resalte != null ? indice(resalte) : -1;
    capas.forEach((n) => n.classList.toggle('vz-tenue', iRes >= 0 && n.getAttribute('data-g') !== String(iRes)));
    for (const clave of sel) {
      const n = svg.querySelector(`[data-g="${indice(clave)}"]`);
      if (!n) continue;
      for (const tipo of ['vz-marca vz-marca-a', 'vz-marca vz-marca-b']) {
        const c = n.cloneNode(true);
        c.removeAttribute('data-g');
        c.setAttribute('class', tipo);
        svg.appendChild(c);
      }
    }
  }, [svgHtml, sel, resalte, trazo]);

  // ---- salidas ----
  const mm = { w: anchoMm };
  const guardar = async (tipo) => {
    if (ocupado || fase !== 'listo' || trazando) return;
    setOcupado(tipo); setError(null); setAviso(null);
    try {
      const r = await api.guardar(tipo, `${nombreSeguro(origen?.nombre)}.${tipo}`, mm);
      if (r?.canceled) return;
      if (!r?.ok) throw new Error(r?.error || 'No se pudo guardar.');
      setSucio(false);
      setAviso({ text: `Guardado en vectores (${fmt(anchoMm)} × ${fmt(altoMm)} mm)`, path: r.path });
    } catch (err) {
      setError(err?.message || 'No se pudo guardar.');
    } finally { setOcupado(null); }
  };
  const usarEnHoja = async () => {
    if (ocupado || fase !== 'listo' || trazando || !onUseInSheet) return;
    setOcupado('hoja'); setError(null); setAviso(null);
    try {
      const r = await api.hoja(mm, LADO_VISTA);
      if (!r?.ok) throw new Error(r?.error || 'No se pudo preparar el dibujo.');
      const bin = atob(r.pngBase64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const archivo = new File([bytes], `${nombreSeguro(origen?.nombre)} (vector).png`, { type: 'image/png' });
      const img = await readImageFile(archivo, { physicalSizeMmOverride: { w: r.mm.w, h: r.mm.h } });
      adjuntarPaginaPdf(img, r.pdfBase64, 'vectorizar');
      await onUseInSheet(img);
      setSucio(false);
      onClose?.();
    } catch (err) {
      setError(err?.message || 'No se pudo pasar a la hoja.');
    } finally { setOcupado(null); }
  };

  const ponerAncho = (v) => {
    const n = Math.min(MM_MAX, Math.max(MM_MIN, Math.round(Number(v) * 10) / 10));
    if (Number.isFinite(n)) setAnchoMm(n);
    setAnchoTexto(null);
  };

  if (!open) return null;

  const visibles = cuantosVisibles(grupos);
  const listo = fase === 'listo';
  const bloqueado = !!ocupado || trazando;
  const btn = 'rounded border border-ink-700 px-2.5 py-1.5 text-xs text-ink-200 hover:bg-ink-800 disabled:cursor-not-allowed disabled:opacity-40';
  const btnFuerte = 'rounded bg-accent-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-500 disabled:cursor-not-allowed disabled:opacity-40';
  const mejoraTexto = info?.mejora === 'ia4' ? 'mejorada con IA (×4)'
    : info?.mejora === 'ia2' ? 'mejorada con IA (×2)'
      : info?.mejora === 'grande' ? 'ya era grande: no hizo falta la IA'
        : info?.mejora === 'sin-ia' ? 'sin IA: esta PC no la pudo usar' : 'sin mejora con IA';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" data-ventana="vectorizar"
      onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setSobre(true); } }}
      onDragLeave={(e) => { if (!e.relatedTarget || e.target === e.currentTarget) setSobre(false); }}
      onDrop={(e) => { e.preventDefault(); setSobre(false); const f = e.dataTransfer?.files?.[0]; if (f && fase !== 'cargando' && !ocupado) cargar(f); }}
    >
      <style>{ESTILOS}</style>
      <div className="flex h-[94vh] w-[96vw] max-w-[110rem] flex-col rounded-lg border border-ink-700 bg-ink-900 shadow-2xl">
        {/* Encabezado */}
        <div className="flex items-center justify-between gap-3 border-b border-ink-700 px-4 py-2.5">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-ink-100">Vectorizar</h3>
            <p className="mt-0.5 truncate text-xs text-ink-400">
              {listo && origen
                ? `${origen.nombre} · ${origen.srcW} × ${origen.srcH} px · ${mejoraTexto}`
                : 'Pasa un logo o un dibujo a vectores de colores planos'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {listo && (
              <div className="flex overflow-hidden rounded-md border border-ink-700 text-xs" role="group" aria-label="Qué se ve">
                {[['vector', 'Vector'], ['comparar', 'Comparar'], ['original', 'Original']].map(([id, texto]) => (
                  <button
                    key={id} type="button" data-vista={id} onClick={() => setVista(id)}
                    className={`px-2.5 py-1 ${vista === id ? 'bg-accent-600 text-white' : 'text-ink-300 hover:bg-ink-800'}`}
                  >{texto}</button>
                ))}
              </div>
            )}
            <button type="button" onClick={cerrar} className="rounded px-2 py-1 text-sm text-ink-400 hover:bg-ink-800" title="Cerrar (Esc)">✕</button>
          </div>
        </div>

        <input
          ref={inputRef} type="file" accept="image/*,.heic,.heif" className="hidden" data-carpeta="vectorizar-imagen"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) cargar(f); }}
        />
        <input ref={colorRef} type="color" className="hidden" onChange={(e) => hacerPintar(e.target.value)} />

        <div className="flex min-h-0 flex-1">
          {/* Dibujo */}
          <div
            ref={areaRef}
            className={`relative min-w-0 flex-1 select-none overflow-hidden bg-ink-950 ${listo ? 'cursor-grab active:cursor-grabbing' : ''} ${sobre ? 'ring-2 ring-inset ring-accent-500' : ''}`}
            onPointerDown={alBajar} onPointerMove={alMover} onPointerUp={alSoltar} onPointerCancel={() => { arrastreRef.current = null; }}
            onDoubleClick={() => { if (listo) { setZoom(1); setPan({ x: 0, y: 0 }); } }}
          >
            {fase === 'vacio' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
                {sinMotor ? (
                  <div className="max-w-md rounded border border-red-900 bg-red-950/40 px-4 py-3 text-sm text-red-300">{sinMotor}</div>
                ) : (
                  <>
                    <button type="button" data-accion="elegir-imagen" onClick={() => inputRef.current?.click()} className="rounded-md bg-accent-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-accent-500">Elegir imagen</button>
                    <p className="text-xs text-ink-400">o arrastrala acá, o pegala con Ctrl+V</p>
                    <p className="mt-2 max-w-md text-xs leading-relaxed text-ink-500">
                      Sirve para logos, dibujos y capturas de WhatsApp: los pasa a vectores de colores planos,
                      que se agrandan sin pixelarse. Después podés unir los colores parecidos, quitar el fondo
                      y guardarlo como PDF o SVG, o usarlo en la hoja en blanco.
                    </p>
                    <label className="mt-1 flex cursor-pointer items-center gap-2 text-xs text-ink-300">
                      <input type="checkbox" checked={mejorar} onChange={(e) => cambiarMejorar(e.target.checked)} />
                      Mejorar la imagen con IA antes de vectorizar (recomendado)
                    </label>
                  </>
                )}
                {error && <div className="max-w-md rounded border border-red-900 bg-red-950/40 px-3 py-2 text-xs text-red-300">{error}</div>}
              </div>
            )}

            {fase !== 'vacio' && base > 0 && (
              <div className="absolute shadow-2xl" style={{ left, top, width: dw, height: dh, ...CUADRICULA }} data-zona="dibujo">
                {listo && (
                  <div
                    ref={vectorRef} className="vz-svg absolute inset-0" dangerouslySetInnerHTML={vectorHtml}
                    style={{ visibility: vista === 'original' ? 'hidden' : 'visible' }}
                  />
                )}
                {origen && (fase === 'cargando' || vista !== 'vector') && (
                  <img
                    src={origen.url} alt="" draggable={false}
                    className="pointer-events-none absolute inset-0 h-full w-full"
                    style={listo && vista === 'comparar' ? { clipPath: `inset(0 ${(1 - corte) * 100}% 0 0)` } : undefined}
                  />
                )}
                {listo && vista === 'comparar' && (
                  <>
                    <div className="pointer-events-none absolute left-2 top-2 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white">Original</div>
                    <div className="pointer-events-none absolute right-2 top-2 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white">Vector</div>
                    <div
                      className="absolute top-0 h-full w-6 -translate-x-1/2 cursor-ew-resize" style={{ left: `${corte * 100}%` }}
                      onPointerDown={bajarDivisor} data-accion="divisor" title="Arrastrá para comparar"
                    >
                      <div className="mx-auto h-full w-0.5 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)]" />
                      <div className="absolute left-1/2 top-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-black/40 bg-white text-xs font-bold text-ink-900 shadow">⇆</div>
                    </div>
                  </>
                )}
              </div>
            )}

            {fase === 'cargando' && (
              <div className="absolute inset-0 flex items-center justify-center bg-ink-950/55">
                <div className="w-80 rounded-lg border border-ink-700 bg-ink-900 p-4 shadow-2xl" data-zona="avance">
                  <div className="text-sm font-medium text-ink-100">{ETAPAS[avance?.etapa] || 'Trabajando…'}</div>
                  <div className="mt-3 h-2 overflow-hidden rounded bg-ink-800">
                    <div className="h-full bg-accent-500 transition-[width] duration-300" style={{ width: `${Math.max(3, Math.min(100, avance?.pct || 0))}%` }} />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-ink-400">
                    <span>{avance?.etapa === 'mejorar' ? 'Es lo que más tarda (hasta un minuto).' : 'Ya casi…'}</span>
                    <span>{Math.round(avance?.pct || 0)} %</span>
                  </div>
                  <div className="mt-3 text-right">
                    <button type="button" className={btn} onClick={cancelarCarga}>Cancelar</button>
                  </div>
                </div>
              </div>
            )}

            {listo && (
              <>
                <div className="absolute bottom-3 left-3 flex items-center gap-1 rounded-md border border-ink-700 bg-ink-900/90 p-1 text-xs text-ink-200" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                  <button type="button" className="h-6 w-6 rounded hover:bg-ink-800" onClick={() => zoomEn(1 / 1.3)} title="Alejar">−</button>
                  <span className="w-12 text-center tabular-nums">{Math.round(zoom * 100)} %</span>
                  <button type="button" className="h-6 w-6 rounded hover:bg-ink-800" onClick={() => zoomEn(1.3)} title="Acercar">+</button>
                  <button type="button" className="rounded px-2 py-0.5 hover:bg-ink-800" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} title="Ver todo (F4)">Ver todo</button>
                </div>
                <div className="pointer-events-none absolute bottom-3 right-3 rounded bg-ink-900/85 px-2 py-1 text-[11px] text-ink-400">
                  Rueda: acercar · Arrastrar: mover · Clic en el dibujo: elegir ese color (Shift suma)
                </div>
                {trazando && (
                  <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-ink-700 bg-ink-900/95 px-3 py-1 text-xs text-ink-200 shadow" data-zona="trazando">
                    Dibujando los vectores…
                  </div>
                )}
              </>
            )}
          </div>

          {/* Panel de colores */}
          {listo && (
            <div className="flex w-80 shrink-0 flex-col border-l border-ink-700" data-zona="panel">
              <div className="flex items-center justify-between border-b border-ink-700 px-3 py-2">
                <span className="text-xs font-semibold text-ink-100">Colores</span>
                <div className="flex items-center gap-1">
                  <button type="button" data-accion="menos" className="h-7 w-7 rounded border border-ink-700 text-sm text-ink-200 hover:bg-ink-800 disabled:opacity-30" disabled={visibles < 2 || !!ocupado} onClick={hacerMenos} title="Menos colores: une los dos más parecidos">−</button>
                  <span className="w-9 text-center text-sm font-semibold tabular-nums text-ink-100" data-dato="cantidad">{visibles}</span>
                  <button type="button" data-accion="mas" className="h-7 w-7 rounded border border-ink-700 text-sm text-ink-200 hover:bg-ink-800 disabled:opacity-30" disabled={!puedeMas(grupos) || !!ocupado} onClick={hacerMas} title="Más colores: separa el color que tiene los tonos más distintos">+</button>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-3" onMouseLeave={() => setResalte(null)}>
                <div className="grid grid-cols-4 gap-2">
                  {grupos.map((g) => {
                    const clave = claveDe(g);
                    const elegido = sel.includes(clave);
                    const pct = (areaDe(g) / totalPx) * 100;
                    return (
                      <button
                        key={clave} type="button" data-color={hexDe(g, finos)} data-elegido={elegido ? '1' : '0'}
                        onClick={() => alternar(clave, true)}
                        onMouseEnter={() => setResalte(g.oculto ? null : clave)}
                        title={g.oculto ? 'Quitado (transparente). Elegilo y tocá Restaurar para volver a ponerlo.' : `${fmt(pct)} % del dibujo`}
                        className={`group relative flex flex-col items-center gap-1 rounded-md border p-1.5 ${elegido ? 'border-fuchsia-400 bg-fuchsia-500/15' : 'border-transparent hover:border-ink-600 hover:bg-ink-800/60'}`}
                      >
                        <span className="relative block h-11 w-full overflow-hidden rounded border border-black/40" style={g.oculto ? CUADRICULA : { backgroundColor: hexDe(g, finos) }}>
                          {g.oculto && <span className="absolute inset-0 m-auto h-3 w-3 rounded-full border border-black/40" style={{ backgroundColor: hexDe(g, finos) }} />}
                          {elegido && <span className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-fuchsia-500 text-[10px] font-bold text-white shadow">✓</span>}
                        </span>
                        <span className={`text-[10px] tabular-nums ${g.oculto ? 'text-ink-500' : 'text-ink-300'}`}>{g.oculto ? 'quitado' : `${pct < 0.1 ? '<0,1' : fmt(pct)} %`}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-3 text-[11px] leading-relaxed text-ink-500">
                  Tocá los colores que quieras juntar (acá o en el dibujo) y después <b className="text-ink-300">Unir</b>.
                  Pasando el mouse por un color se ve dónde está.
                </p>
              </div>

              <div className="space-y-2 border-t border-ink-700 p-3">
                <div className="flex gap-2">
                  <button type="button" data-accion="unir" className={`${btnFuerte} flex-1`} disabled={indicesSel.length < 2 || !!ocupado} onClick={hacerUnir} title="Junta los colores elegidos en uno solo (U)">
                    Unir{indicesSel.length >= 2 ? ` (${indicesSel.length})` : ''}
                  </button>
                  <button type="button" data-accion="parecidos" className={`${btn} flex-1`} disabled={!cercanos.length || !!ocupado} onClick={elegirParecidos} title="Suma a la elección los colores parecidos a los elegidos">
                    Elegir parecidos{cercanos.length ? ` (${cercanos.length})` : ''}
                  </button>
                </div>
                <div className="flex gap-2">
                  <button type="button" data-accion="quitar" className={`${btn} flex-1`} disabled={!indicesSel.length || !!ocupado} onClick={hacerQuitar} title={todosQuitados ? 'Vuelve a poner el color' : 'Saca el color: queda transparente (Supr)'}>
                    {todosQuitados ? 'Restaurar' : 'Quitar'}
                  </button>
                  <button type="button" data-accion="pintar" className={`${btn} flex-1`} disabled={indicesSel.length !== 1 || !!ocupado} title="Cambia el color elegido por otro"
                    onClick={() => { if (colorRef.current) { colorRef.current.value = hexDe(gruposSel[0], finos); colorRef.current.click(); } }}>
                    Cambiar color
                  </button>
                </div>
                <div className="flex gap-2">
                  <button type="button" data-accion="deshacer" className={`${btn} flex-1`} disabled={!historia.length || !!ocupado} onClick={deshacer} title="Deshacer (Ctrl+Z)">Deshacer</button>
                  <button type="button" data-accion="reiniciar" className={`${btn} flex-1`} disabled={!historia.length || !!ocupado} onClick={empezarDeNuevo} title="Vuelve a los colores del principio">Empezar de nuevo</button>
                </div>
              </div>

              <div className="space-y-2 border-t border-ink-700 p-3">
                <div className="flex items-center justify-between gap-2 text-xs text-ink-300">
                  <span>Ancho</span>
                  <div className="flex items-center gap-1">
                    <button type="button" className="h-7 w-7 rounded border border-ink-700 text-sm text-ink-200 hover:bg-ink-800" onClick={() => ponerAncho(anchoMm - (anchoMm > 50 ? 10 : 5))} title="Más chico">−</button>
                    <input
                      type="text" inputMode="decimal" data-dato="ancho-mm"
                      value={anchoTexto ?? fmt(anchoMm)}
                      onChange={(e) => setAnchoTexto(e.target.value)}
                      onBlur={() => { if (anchoTexto != null) ponerAncho(String(anchoTexto).replace(',', '.')); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                      className="h-7 w-16 rounded border border-ink-700 bg-ink-950 px-1.5 text-right text-xs tabular-nums text-ink-100 focus:border-accent-500 focus:outline-none"
                    />
                    <button type="button" className="h-7 w-7 rounded border border-ink-700 text-sm text-ink-200 hover:bg-ink-800" onClick={() => ponerAncho(anchoMm + (anchoMm >= 50 ? 10 : 5))} title="Más grande">+</button>
                    <span className="w-24 text-[11px] text-ink-400">mm × {fmt(altoMm)} alto</span>
                  </div>
                </div>
                <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-snug text-ink-400">
                  <input type="checkbox" className="mt-0.5" checked={mejorar} disabled={!!ocupado} onChange={(e) => cambiarMejorar(e.target.checked)} />
                  <span>Mejorar la imagen con IA antes de vectorizar <span className="text-ink-500">(mejor en imágenes chicas; tarda más)</span></span>
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Pie */}
        <div className="flex items-center justify-between gap-3 border-t border-ink-700 px-4 py-2.5">
          <div className="min-w-0 flex-1 text-xs">
            {listo && error && <span className="text-red-300">{error}</span>}
            {listo && !error && aviso && (
              <span className="text-green-300">
                {aviso.text}{aviso.path ? <> — <button type="button" className="break-all underline decoration-dotted hover:text-green-200" onClick={() => window.printlayout?.shell?.showItem?.(aviso.path)} title="Mostrar en la carpeta">{aviso.path}</button></> : null}
              </span>
            )}
            {listo && !error && !aviso && (
              <span className="text-ink-400">
                {visibles} {visibles === 1 ? 'color' : 'colores'} · sale de {fmt(anchoMm)} × {fmt(altoMm)} mm
                {info?.mejora === 'sin-ia' && mejorar ? ' · la mejora con IA no anduvo en esta PC (placa de video): se vectorizó sin ella' : ''}
              </span>
            )}
          </div>
          <div className="flex shrink-0 gap-2">
            {listo && <button type="button" data-accion="otra" className={btn} disabled={bloqueado} onClick={() => inputRef.current?.click()}>Otra imagen…</button>}
            {listo && <button type="button" data-accion="guardar-svg" className={btn} disabled={bloqueado} onClick={() => guardar('svg')}>{ocupado === 'svg' ? 'Guardando…' : 'Guardar SVG'}</button>}
            {listo && <button type="button" data-accion="guardar-pdf" className={btn} disabled={bloqueado} onClick={() => guardar('pdf')}>{ocupado === 'pdf' ? 'Guardando…' : 'Guardar PDF'}</button>}
            {listo && onUseInSheet && <button type="button" data-accion="usar-hoja" className={btnFuerte} disabled={bloqueado} onClick={usarEnHoja}>{ocupado === 'hoja' ? 'Pasando…' : sheetLabel}</button>}
            {!listo && <button type="button" className={btn} onClick={cerrar}>Cerrar</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
