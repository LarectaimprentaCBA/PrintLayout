// MEJORAR IMAGEN y QUITAR FONDO: una sola ventana con las dos cosas (se abre
// desde cualquiera de las dos tarjetas de "Nuevo trabajo" y arranca con esa
// prendida; la otra queda a un clic, porque muchas veces se necesitan juntas:
// el logo de WhatsApp chico y con fondo blanco).
//
//   - QUITAR EL FONDO, de dos maneras:
//       · "Foto (automático)": un modelo reconoce la figura (persona, producto).
//       · "Fondo de un color": saca el color que toca el borde (logos y
//         stickers; los automáticos se comen los blancos de adentro del dibujo).
//     La ventana elige sola según la imagen y se puede cambiar. Es en vivo.
//   - MEJORAR: agranda ×2 o ×4 con IA. Tarda, así que se pide con un botón.
//
// El trabajo lo hace el motor (python/imagen_engine.py, por
// window.printlayout.imagenIA). Salidas: Guardar (PNG/JPG) o usar en una hoja en
// blanco.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { prepararImagen } from '../lib/imagenEntrada.js';
import { readImageFile } from '../lib/images.js';
import { medidaInicial } from '../lib/vectorColors.js';
import {
  tamanoMejorado, puedeMejorar, textoImpresion, tiempoEstimado, nombreSalida, pasoTolerancia,
} from '../lib/imagenTamano.js';

const LADO_MAX = 7000;      // una foto de celular entra entera (12 MP = 4000 px)
const LADO_VISTA = 4000;    // píxeles de la vista de pantalla (al acercar se ve el detalle real)
const ZOOM_MIN = 0.2;
const ZOOM_MAX = 40;

const TITULO = { fondo: 'Quitar fondo', mejorar: 'Mejorar imagen' };
const BAJADA = {
  fondo: 'Saca el fondo de una foto o de un logo y lo deja transparente',
  mejorar: 'Agranda una imagen chica o borrosa con IA, para que imprima bien',
};
const AYUDA = {
  fondo: 'Sirve para fotos (personas, productos, mascotas) y para logos o stickers sobre un fondo liso. '
    + 'El fondo queda transparente y el borde limpio, listo para ponerlo sobre cualquier color.',
  mejorar: 'Sirve para las imágenes que llegan chicas o comprimidas por WhatsApp: las agranda ×2 o ×4 '
    + 'reconstruyendo el detalle, así se pueden imprimir más grandes sin que se vean pixeladas.',
};

// Cuadriculado de fondo: deja ver qué quedó transparente.
const CUADRICULA = {
  backgroundColor: '#ffffff',
  backgroundImage: 'linear-gradient(45deg, #d9dde5 25%, transparent 25%), linear-gradient(-45deg, #d9dde5 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #d9dde5 75%), linear-gradient(-45deg, transparent 75%, #d9dde5 75%)',
  backgroundSize: '16px 16px',
  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0',
};

const SIN_FONDO = { como: null, tolerancia: 14, huecos: false };
const SIN_MEJORA = { activa: false, tipo: 'dibujo', escala: 4 };

// Lo que se le pide al motor.
const opDe = (f, m) => ({
  fondo: f.como, tolerancia: f.tolerancia, huecos: !!f.huecos,
  mejorar: m?.activa ? m.tipo : null, escala: m?.escala || 4,
});

function textoAvance(a) {
  if (!a) return 'Trabajando…';
  if (a.etapa === 'bajar') return `Bajando la pieza para recortar fotos (solo la primera vez)… ${a.mb ?? 0} de ${a.totalMb ?? '…'} MB`;
  if (a.etapa === 'mejorar') return `Mejorando la imagen con IA… ${Math.round(a.pct || 0)} %`;
  if (a.etapa === 'recortar') return 'Recortando el fondo…';
  return 'Preparando la vista…';
}

export default function ImageToolsModal({ open, modo = 'fondo', onClose, onUseInSheet, sheetLabel = 'Usar en una hoja en blanco' }) {
  const api = typeof window !== 'undefined' ? window.printlayout?.imagenIA : null;
  const inputRef = useRef(null);
  const colorRef = useRef(null);
  const areaRef = useRef(null);
  const serieRef = useRef(0);            // cambia al cargar otra imagen, cancelar o cerrar: lo viejo se descarta
  const corridaRef = useRef({ corriendo: false, pendiente: null });
  const bytesRef = useRef(null);         // la imagen tal como se le mandó al motor (para volver a cargarla al cancelar)
  const aplicadoRef = useRef(null);
  const arrastreRef = useRef(null);

  const [fase, setFase] = useState('vacio');     // 'vacio' | 'cargando' | 'listo'
  const [origen, setOrigen] = useState(null);    // { nombre, url, w, h, srcW, srcH }
  const [info, setInfo] = useState(null);        // lo que devuelve el motor al cargar
  const [disp, setDisp] = useState(null);        // { ok, mejorar, modelo, modeloMb }
  const [fondo, setFondo] = useState(SIN_FONDO);       // lo pedido (se aplica en vivo)
  const [mejora, setMejora] = useState(SIN_MEJORA);    // lo elegido (se aplica con el botón)
  const [mejAp, setMejAp] = useState(null);            // la mejora que ya está aplicada
  const [aplicado, setAplicado] = useState(null);      // el pedido del resultado que se ve
  const [resultado, setResultado] = useState(null);    // { url, w, h, alfa, quitado, escala }
  const [trabajando, setTrabajando] = useState(false);
  const [avance, setAvance] = useState(null);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);      // { text, path? }
  const [vista, setVista] = useState('resultado'); // 'resultado' | 'comparar' | 'original'
  const [corte, setCorte] = useState(0.5);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [sobre, setSobre] = useState(false);     // arrastrando un archivo encima
  const [ocupado, setOcupado] = useState(null);  // 'guardar' | 'hoja'
  const [sucio, setSucio] = useState(false);
  const [fondoVista, setFondoVista] = useState('cuadros'); // 'cuadros' | 'blanco' | 'negro' | '#rrggbb'
  const [sinMotor, setSinMotor] = useState(null);

  aplicadoRef.current = aplicado;

  // ---- abrir / cerrar ----
  const soltarTodo = useCallback(() => {
    serieRef.current += 1;
    corridaRef.current = { corriendo: false, pendiente: null };
    bytesRef.current = null;
    setFase('vacio'); setInfo(null); setFondo(SIN_FONDO); setMejora(SIN_MEJORA); setMejAp(null); setAplicado(null);
    setTrabajando(false); setAvance(null); setError(null); setAviso(null); setOcupado(null); setSucio(false);
    setVista('resultado'); setCorte(0.5); setZoom(1); setPan({ x: 0, y: 0 }); setFondoVista('cuadros');
    setResultado((r) => { if (r?.url) URL.revokeObjectURL(r.url); return null; });
    setOrigen((o) => { if (o?.url) URL.revokeObjectURL(o.url); return null; });
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    let vivo = true;
    setSinMotor(null); setDisp(null);
    if (!api) setSinMotor('Esta herramienta solo funciona en el programa instalado.');
    else {
      api.disponible().then((d) => {
        if (!vivo) return;
        setDisp(d);
        if (!d?.ok) setSinMotor(d?.error || 'A esta instalación le falta el motor de imágenes.');
      }).catch(() => {});
    }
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
    if (fase === 'listo' && sucio && !window.confirm(`¿Cerrar ${TITULO[modo]}? La imagen todavía no se guardó ni se usó.`)) return;
    onClose?.();
  };

  // ---- pedirle al motor (de a uno; si llegan varios cambios seguidos, vale el último) ----
  const correr = useCallback((op) => {
    const st = corridaRef.current;
    st.pendiente = op;
    if (st.corriendo) return;
    st.corriendo = true;
    setTrabajando(true); setError(null); setAviso(null);
    (async () => {
      const serie = serieRef.current;
      try {
        while (st.pendiente && serie === serieRef.current) {
          const actual = st.pendiente;
          st.pendiente = null;
          setAvance({ etapa: actual.mejorar ? 'mejorar' : actual.fondo ? 'recortar' : 'mostrar', pct: 0 });
          const r = await api.procesar(actual, LADO_VISTA);
          if (serie !== serieRef.current) return;
          if (!r?.ok) {
            if (st.pendiente) continue;       // ya hay un pedido más nuevo
            // No salió: los controles vuelven a lo que se está viendo.
            const a = aplicadoRef.current;
            setFondo((f) => ({ ...f, como: a?.fondo ?? null, ...(a?.fondo ? { tolerancia: a.tolerancia, huecos: a.huecos } : {}) }));
            setMejAp(a?.mejorar ? { activa: true, tipo: a.mejorar, escala: a.escala } : null);
            if (!a?.mejorar) setMejora((m) => ({ ...m, activa: r.codigo === 'ya-grande' || r.codigo === 'sin-placa' ? false : m.activa }));
            setError(r?.error || 'No se pudo trabajar la imagen.');
            continue;
          }
          const url = URL.createObjectURL(new Blob([r.png], { type: 'image/png' }));
          setResultado((ant) => { if (ant?.url) URL.revokeObjectURL(ant.url); return { url, w: r.w, h: r.h, alfa: r.alfa, quitado: r.quitado, escala: r.escala }; });
          setAplicado(actual);
          setSucio(!!(actual.fondo || actual.mejorar));
          if (actual.fondo === 'ia') setDisp((d) => (d ? { ...d, modelo: true } : d));
        }
      } finally {
        if (serie === serieRef.current) { st.corriendo = false; setTrabajando(false); setAvance(null); }
      }
    })();
  }, [api]);

  // ---- cargar una imagen ----
  const cargar = async (file) => {
    if (!file || !api || sinMotor) return;
    serieRef.current += 1;
    const serie = serieRef.current;
    corridaRef.current = { corriendo: false, pendiente: null };
    setError(null); setAviso(null); setTrabajando(false); setAvance(null);
    setResultado((r) => { if (r?.url) URL.revokeObjectURL(r.url); return null; });
    setAplicado(null); setMejAp(null); setSucio(false);
    setFase('cargando');
    try {
      const img = await prepararImagen(file, LADO_MAX);
      if (serie !== serieRef.current) return;
      const url = URL.createObjectURL(img.blob);
      setOrigen((o) => { if (o?.url) URL.revokeObjectURL(o.url); return { nombre: file.name || 'imagen', url, w: img.w, h: img.h, srcW: img.srcW, srcH: img.srcH }; });
      const bytes = new Uint8Array(await img.blob.arrayBuffer());
      bytesRef.current = bytes;
      const r = await api.cargar(bytes);
      if (serie !== serieRef.current) return;
      if (!r?.ok) throw new Error(r?.error || 'No se pudo abrir la imagen.');
      setInfo(r);
      setVista('resultado'); setZoom(1); setPan({ x: 0, y: 0 }); setFondoVista('cuadros');
      setFase('listo');
      const parecDibujo = r.fondoLiso || r.alfa;
      if (modo === 'mejorar') {
        // Queda todo elegido; se pide con el botón (tarda).
        setFondo({ ...SIN_FONDO, tolerancia: r.tolerancia });
        setMejora({ activa: true, tipo: parecDibujo ? 'dibujo' : 'foto', escala: 4 });
      } else {
        setMejora({ ...SIN_MEJORA, tipo: parecDibujo ? 'dibujo' : 'foto' });
        const f = { como: r.alfa ? null : (r.fondoLiso ? 'liso' : 'ia'), tolerancia: r.tolerancia, huecos: false };
        setFondo(f);
        if (f.como) correr(opDe(f, null));
        else setAviso({ text: 'Esta imagen ya viene con el fondo transparente.' });
      }
    } catch (err) {
      if (serie !== serieRef.current) return;
      setError(err?.message || 'No se pudo abrir la imagen.');
      setFase('vacio');
      setOrigen((o) => { if (o?.url) URL.revokeObjectURL(o.url); return null; });
    }
  };

  // Cancelar a mitad de camino: se corta el motor (lo ya calculado vivía en su
  // memoria) y se vuelve a abrir la imagen. Si lo que se veía antes era SOLO un
  // fondo quitado, se rehace solo —es rápido— y queda como estaba; una mejora no
  // se rehace (tarda minutos): ahí la imagen vuelve a como vino. La casilla de
  // "Mejorar" queda como estaba, para reintentar con otro tamaño.
  const cancelar = async () => {
    if (!trabajando) return;
    serieRef.current += 1;
    const serie = serieRef.current;
    corridaRef.current = { corriendo: false, pendiente: null };
    const previo = aplicadoRef.current;
    const rehacer = previo?.fondo && !previo?.mejorar ? previo : null;
    try { await api?.cerrar?.(); } catch (_) { /* ya cerrado */ }
    setTrabajando(false); setAvance(null); setError(null);
    setResultado((r) => { if (r?.url) URL.revokeObjectURL(r.url); return null; });
    setAplicado(null); setMejAp(null); setSucio(false);
    setFondo((f) => (rehacer
      ? { ...f, como: rehacer.fondo, tolerancia: rehacer.tolerancia ?? f.tolerancia, huecos: !!rehacer.huecos }
      : { ...f, como: null }));
    setVista('resultado');
    if (bytesRef.current) {
      const r = await api.cargar(bytesRef.current);
      if (serie !== serieRef.current) return;
      if (!r?.ok) { setError(r?.error || 'No se pudo volver a abrir la imagen.'); return; }
    }
    if (rehacer) { correr(rehacer); setAviso({ text: 'Cancelado: la imagen queda como estaba antes.' }); }
    else setAviso({ text: 'Cancelado: la imagen quedó como vino.' });
  };

  // ---- opciones ----
  const cambiarFondo = (parcial) => {
    if (fase !== 'listo' || ocupado) return;
    const nuevo = { ...fondo, ...parcial };
    setFondo(nuevo);
    correr(opDe(nuevo, mejAp));
  };
  const aplicarMejora = () => {
    if (fase !== 'listo' || ocupado || trabajando) return;
    const m = { ...mejora, activa: true };
    setMejora(m); setMejAp(m);
    correr(opDe(fondo, m));
  };
  const prenderMejora = (si) => {
    if (fase !== 'listo' || ocupado) return;
    setMejora((m) => ({ ...m, activa: si }));
    if (!si && mejAp?.activa) { setMejAp(null); correr(opDe(fondo, null)); }
  };
  const pendienteMejora = mejora.activa && (!mejAp?.activa || mejAp.tipo !== mejora.tipo || mejAp.escala !== mejora.escala);
  // Ya está hecha (y a la vista) la mejora que dicen los controles.
  const mejoraLista = !pendienteMejora && !!aplicado?.mejorar && aplicado.mejorar === mejora.tipo && aplicado.escala === mejora.escala;
  const puede = info ? puedeMejorar(info.w, info.h, mejora.tipo, info.maxEntrada) : false;
  const tm = info ? tamanoMejorado(info.w, info.h, mejora.escala, info.maxSalida) : null;

  // ---- teclado, pegar ----
  const teclasRef = useRef(null);
  teclasRef.current = (e) => {
    const mia = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'Escape') { mia(); if (trabajando) cancelar(); else cerrar(); return; }
    if (/^(INPUT|TEXTAREA)$/.test(e.target?.tagName || '') && e.target?.type !== 'checkbox') return;
    if (fase !== 'listo') return;
    const k = (e.key || '').toLowerCase();
    if (k === 'f4' || k === '0') { mia(); setZoom(1); setPan({ x: 0, y: 0 }); }
  };
  const pegarRef = useRef(null);
  pegarRef.current = (e) => {
    if (ocupado || trabajando || fase === 'cargando') return;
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

  // El original y el resultado tienen la misma forma: comparten el recuadro.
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
    arrastreRef.current = { x: e.clientX, y: e.clientY, pan };
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch (_) { /* puntero que ya no está */ }
  };
  const alMover = (e) => {
    const a = arrastreRef.current;
    if (!a) return;
    if (a.divisor) { setCorte(Math.min(1, Math.max(0, (e.clientX - a.izq) / Math.max(1, a.ancho)))); return; }
    setPan({ x: a.pan.x + e.clientX - a.x, y: a.pan.y + e.clientY - a.y });
  };
  const bajarDivisor = (e) => {
    e.stopPropagation();
    const r = areaRef.current.getBoundingClientRect();
    arrastreRef.current = { divisor: true, izq: r.left + left, ancho: dw };
    try { areaRef.current.setPointerCapture?.(e.pointerId); } catch (_) { /* puntero que ya no está */ }
  };

  // ---- salidas ----
  const guardar = async () => {
    if (ocupado || trabajando || !resultado) return;
    setOcupado('guardar'); setError(null); setAviso(null);
    try {
      const r = await api.guardar(nombreSalida(origen?.nombre, { ...aplicado, escala: resultado.escala }), !!resultado.alfa);
      if (r?.canceled) return;
      if (!r?.ok) throw new Error(r?.error || 'No se pudo guardar.');
      setSucio(false);
      setAviso({ text: `Guardada (${r.w} × ${r.h} px)`, path: r.path });
    } catch (err) {
      setError(err?.message || 'No se pudo guardar.');
    } finally { setOcupado(null); }
  };
  const usarEnHoja = async () => {
    if (ocupado || trabajando || !resultado || !onUseInSheet) return;
    setOcupado('hoja'); setError(null); setAviso(null);
    try {
      const r = await api.completa();
      if (!r?.ok) throw new Error(r?.error || 'No se pudo preparar la imagen.');
      const archivo = new File([r.png], nombreSalida(origen?.nombre, { ...aplicado, escala: resultado.escala }), { type: 'image/png' });
      const img = await readImageFile(archivo, { physicalSizeMmOverride: medidaInicial(r.w, r.h) });
      await onUseInSheet(img);
      setSucio(false);
      onClose?.();
    } catch (err) {
      setError(err?.message || 'No se pudo pasar a la hoja.');
    } finally { setOcupado(null); }
  };

  if (!open) return null;

  const listo = fase === 'listo';
  const hayResultado = !!resultado && !!(aplicado?.fondo || aplicado?.mejorar);
  const verOriginal = !hayResultado || vista === 'original';
  const btn = 'rounded border border-ink-700 px-2.5 py-1.5 text-xs text-ink-200 hover:bg-ink-800 disabled:cursor-not-allowed disabled:opacity-40';
  const btnFuerte = 'rounded bg-accent-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-500 disabled:cursor-not-allowed disabled:opacity-40';
  const tramo = (activo) => `flex-1 px-2 py-1.5 ${activo ? 'bg-accent-600 text-white' : 'text-ink-300 hover:bg-ink-800'}`;
  const fondoCaja = fondoVista === 'cuadros' ? CUADRICULA
    : { backgroundColor: fondoVista === 'blanco' ? '#ffffff' : fondoVista === 'negro' ? '#000000' : fondoVista };
  const colorLibre = /^#/.test(fondoVista) ? fondoVista : '#ff3fa4';
  const achicada = origen && (origen.srcW !== origen.w || origen.srcH !== origen.h);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" data-ventana="imagen" data-modo={modo}
      onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setSobre(true); } }}
      onDragLeave={(e) => { if (!e.relatedTarget || e.target === e.currentTarget) setSobre(false); }}
      onDrop={(e) => { e.preventDefault(); setSobre(false); const f = e.dataTransfer?.files?.[0]; if (f && fase !== 'cargando' && !ocupado && !trabajando) cargar(f); }}
    >
      <div className="flex h-[94vh] w-[96vw] max-w-[110rem] flex-col rounded-lg border border-ink-700 bg-ink-900 shadow-2xl">
        {/* Encabezado */}
        <div className="flex items-center justify-between gap-3 border-b border-ink-700 px-4 py-2.5">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-ink-100">{TITULO[modo]}</h3>
            <p className="mt-0.5 truncate text-xs text-ink-400">
              {listo && origen
                ? `${origen.nombre} · ${origen.srcW} × ${origen.srcH} px${achicada ? ` (se trabaja a ${origen.w} × ${origen.h})` : ''}`
                : BAJADA[modo]}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {listo && hayResultado && (
              <div className="flex overflow-hidden rounded-md border border-ink-700 text-xs" role="group" aria-label="Qué se ve">
                {[['resultado', 'Resultado'], ['comparar', 'Comparar'], ['original', 'Original']].map(([id, texto]) => (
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
          ref={inputRef} type="file" accept="image/*,.heic,.heif" className="hidden" data-carpeta="imagen-ia"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) cargar(f); }}
        />
        <input ref={colorRef} type="color" className="hidden" onChange={(e) => setFondoVista(e.target.value)} />

        <div className="flex min-h-0 flex-1">
          {/* Imagen */}
          <div
            ref={areaRef}
            className={`relative min-w-0 flex-1 select-none overflow-hidden bg-ink-950 ${listo ? 'cursor-grab active:cursor-grabbing' : ''} ${sobre ? 'ring-2 ring-inset ring-accent-500' : ''}`}
            onPointerDown={alBajar} onPointerMove={alMover} onPointerUp={() => { arrastreRef.current = null; }} onPointerCancel={() => { arrastreRef.current = null; }}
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
                    <p className="mt-2 max-w-md text-xs leading-relaxed text-ink-500">{AYUDA[modo]}</p>
                  </>
                )}
                {error && <div className="max-w-md rounded border border-red-900 bg-red-950/40 px-3 py-2 text-xs text-red-300">{error}</div>}
              </div>
            )}

            {fase !== 'vacio' && base > 0 && origen && (
              <div className="absolute shadow-2xl" style={{ left, top, width: dw, height: dh, ...(verOriginal && fase !== 'cargando' ? CUADRICULA : fondoCaja) }} data-zona="imagen">
                {hayResultado && vista !== 'original' && (
                  <img src={resultado.url} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" data-dato="resultado" />
                )}
                {(verOriginal || vista === 'comparar') && (
                  <img
                    src={origen.url} alt="" draggable={false}
                    className="pointer-events-none absolute inset-0 h-full w-full"
                    style={hayResultado && vista === 'comparar' ? { clipPath: `inset(0 ${(1 - corte) * 100}% 0 0)` } : undefined}
                  />
                )}
                {hayResultado && vista === 'comparar' && (
                  <>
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

            {/* Los carteles van pegados a la ventana, no a la imagen: de cerca se siguen viendo. */}
            {fase !== 'vacio' && hayResultado && vista === 'comparar' && (
              <>
                <div className="pointer-events-none absolute left-3 top-3 rounded bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white">◀ Original</div>
                <div className="pointer-events-none absolute right-3 top-3 rounded bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white">Resultado ▶</div>
              </>
            )}

            {fase === 'cargando' && (
              <div className="absolute inset-0 flex items-center justify-center bg-ink-950/55">
                <div className="rounded-lg border border-ink-700 bg-ink-900 px-5 py-4 text-sm font-medium text-ink-100 shadow-2xl">Abriendo la imagen…</div>
              </div>
            )}

            {listo && trabajando && (
              <div className="absolute left-1/2 top-4 w-[26rem] max-w-[90%] -translate-x-1/2 rounded-lg border border-ink-700 bg-ink-900/95 p-3 shadow-2xl" data-zona="avance" onPointerDown={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-ink-100">{textoAvance(avance)}</span>
                  <button type="button" className={btn} data-accion="cancelar" onClick={cancelar}>Cancelar</button>
                </div>
                {(avance?.etapa === 'mejorar' || avance?.etapa === 'bajar') && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded bg-ink-800">
                    <div className="h-full bg-accent-500 transition-[width] duration-300" style={{ width: `${Math.max(2, Math.min(100, avance?.pct || 0))}%` }} />
                  </div>
                )}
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
                  Rueda: acercar · Arrastrar: mover
                </div>
              </>
            )}
          </div>

          {/* Panel de opciones */}
          {listo && info && (
            <div className="flex w-80 shrink-0 flex-col overflow-y-auto border-l border-ink-700" data-zona="panel">
              {/* Quitar el fondo */}
              <div className="border-b border-ink-700 p-3" data-zona="fondo">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink-100">
                  <input type="checkbox" data-accion="fondo" checked={!!fondo.como} disabled={!!ocupado} onChange={(e) => cambiarFondo({ como: e.target.checked ? (info.fondoLiso ? 'liso' : 'ia') : null })} />
                  Quitar el fondo
                </label>
                {fondo.como && (
                  <>
                    <div className="mt-2.5 flex overflow-hidden rounded-md border border-ink-700 text-xs" role="group" aria-label="Cómo quitar el fondo">
                      <button type="button" data-accion="fondo-ia" className={tramo(fondo.como === 'ia')} onClick={() => cambiarFondo({ como: 'ia' })} title="Reconoce la figura sola: personas, productos, mascotas">Foto (automático)</button>
                      <button type="button" data-accion="fondo-liso" className={tramo(fondo.como === 'liso')} onClick={() => cambiarFondo({ como: 'liso' })} title="Saca el color de fondo que toca el borde: logos y stickers">Fondo de un color</button>
                    </div>
                    {fondo.como === 'liso' ? (
                      <>
                        <p className="mt-2 text-[11px] leading-relaxed text-ink-400">
                          Saca el color del fondo{' '}
                          <span className="inline-block h-3 w-3 rounded-sm border border-ink-500 align-[-2px]" style={{ backgroundColor: info.fondoHex }} title={info.fondoHex} />
                          {' '}que toca el borde. Para logos y stickers.
                        </p>
                        <div className="mt-2 flex items-center justify-between gap-2 text-xs text-ink-300">
                          <span title="Más alta: saca también los tonos parecidos al fondo. Más baja: cuida los colores claros del dibujo.">Sensibilidad</span>
                          <div className="flex items-center gap-1">
                            <button type="button" data-accion="tolerancia-menos" className="h-7 w-7 rounded border border-ink-700 text-sm text-ink-200 hover:bg-ink-800 disabled:opacity-30" disabled={fondo.tolerancia <= 2} onClick={() => cambiarFondo({ tolerancia: pasoTolerancia(fondo.tolerancia, -1) })} title="Saca menos">−</button>
                            <span className="w-9 text-center text-sm font-semibold tabular-nums text-ink-100" data-dato="tolerancia">{fondo.tolerancia}</span>
                            <button type="button" data-accion="tolerancia-mas" className="h-7 w-7 rounded border border-ink-700 text-sm text-ink-200 hover:bg-ink-800 disabled:opacity-30" disabled={fondo.tolerancia >= 60} onClick={() => cambiarFondo({ tolerancia: pasoTolerancia(fondo.tolerancia, 1) })} title="Saca más">+</button>
                          </div>
                        </div>
                        <label className="mt-2 flex cursor-pointer items-start gap-2 text-[11px] leading-snug text-ink-300">
                          <input type="checkbox" data-accion="huecos" className="mt-0.5" checked={fondo.huecos} onChange={(e) => cambiarFondo({ huecos: e.target.checked })} />
                          <span>Quitar también ese color adentro del dibujo <span className="text-ink-500">(el interior de las letras)</span></span>
                        </label>
                      </>
                    ) : (
                      <p className="mt-2 text-[11px] leading-relaxed text-ink-400">
                        Reconoce sola la figura (personas, productos, mascotas) y saca todo lo demás.
                        {disp && !disp.modelo ? <span className="text-ink-300"> La primera vez baja una pieza de {disp.modeloMb} MB; después ya no necesita internet.</span> : null}
                      </p>
                    )}
                    <div className="mt-3 flex items-center justify-between gap-2 text-xs text-ink-300">
                      <span title="Solo para mirar cómo quedó el recorte; no cambia la imagen.">Ver sobre</span>
                      <div className="flex items-center gap-1" data-zona="ver-sobre">
                        {[['cuadros', CUADRICULA, 'Transparente'], ['blanco', { backgroundColor: '#fff' }, 'Blanco'], ['negro', { backgroundColor: '#000' }, 'Negro']].map(([id, estilo, titulo]) => (
                          <button
                            key={id} type="button" data-fondo-vista={id} title={titulo} onClick={() => setFondoVista(id)}
                            className={`h-6 w-6 rounded border ${fondoVista === id ? 'border-accent-400 ring-1 ring-accent-400' : 'border-ink-600'}`}
                            style={id === 'cuadros' ? { ...estilo, backgroundSize: '8px 8px', backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0' } : estilo}
                          />
                        ))}
                        <button
                          type="button" data-fondo-vista="color" title="Otro color"
                          onClick={() => { setFondoVista(colorLibre); if (colorRef.current) { colorRef.current.value = colorLibre; colorRef.current.click(); } }}
                          className={`h-6 w-6 rounded border ${/^#/.test(fondoVista) ? 'border-accent-400 ring-1 ring-accent-400' : 'border-ink-600'}`}
                          style={{ backgroundColor: colorLibre }}
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Mejorar */}
              <div className="border-b border-ink-700 p-3" data-zona="mejorar">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink-100">
                  <input type="checkbox" data-accion="mejorar" checked={mejora.activa} disabled={!!ocupado || trabajando || !disp?.mejorar} onChange={(e) => prenderMejora(e.target.checked)} />
                  Mejorar la imagen <span className="font-normal text-ink-400">(agrandar con IA)</span>
                </label>
                {disp && !disp.mejorar && (
                  <p className="mt-2 text-[11px] leading-relaxed text-amber-300/90">A esta instalación le falta el programa que mejora las imágenes. Actualizá PrintLayout.</p>
                )}
                {mejora.activa && disp?.mejorar && (
                  <>
                    <div className="mt-2.5 flex overflow-hidden rounded-md border border-ink-700 text-xs" role="group" aria-label="Qué tipo de imagen es">
                      <button type="button" data-accion="tipo-dibujo" disabled={trabajando} className={tramo(mejora.tipo === 'dibujo')} onClick={() => setMejora((m) => ({ ...m, tipo: 'dibujo' }))} title="Logos, ilustraciones, texto: bordes netos y colores planos">Dibujo o logo</button>
                      <button type="button" data-accion="tipo-foto" disabled={trabajando} className={tramo(mejora.tipo === 'foto')} onClick={() => setMejora((m) => ({ ...m, tipo: 'foto' }))} title="Fotos: conserva la textura (piel, pelo, tela). Tarda más.">Foto</button>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 text-xs text-ink-300">
                      <span>Agrandar</span>
                      <div className="flex overflow-hidden rounded-md border border-ink-700" role="group" aria-label="Cuánto agrandar">
                        {[2, 4].map((n) => (
                          <button key={n} type="button" data-accion={`escala-${n}`} disabled={trabajando} className={`w-12 py-1 ${mejora.escala === n ? 'bg-accent-600 text-white' : 'text-ink-300 hover:bg-ink-800'}`} onClick={() => setMejora((m) => ({ ...m, escala: n }))}>×{n}</button>
                        ))}
                      </div>
                    </div>
                    <div className="mt-2.5 space-y-1 rounded border border-ink-800 bg-ink-950/60 p-2 text-[11px] leading-snug" data-dato="tamanos">
                      <div className="text-ink-400">Ahora: <span className="tabular-nums text-ink-200">{info.w} × {info.h} px</span> · imprime bien hasta <span className="text-ink-200">{textoImpresion(info.w, info.h)}</span></div>
                      {puede && tm && (
                        <div className="text-ink-400">Mejorada: <span className="tabular-nums text-ink-100">{tm.w} × {tm.h} px</span> · hasta <span className="font-medium text-green-300">{textoImpresion(tm.w, tm.h)}</span></div>
                      )}
                    </div>
                    {puede ? (
                      <>
                        <button type="button" data-accion="mejorar-ahora" className={`${btnFuerte} mt-3 w-full`} disabled={!pendienteMejora || trabajando || !!ocupado} onClick={aplicarMejora}>
                          {pendienteMejora ? (aplicado?.mejorar ? 'Aplicar el cambio' : 'Mejorar ahora') : mejoraLista ? '✓ Mejorada' : 'Mejorando…'}
                        </button>
                        {pendienteMejora && !trabajando && (
                          <p className="mt-1.5 text-center text-[11px] text-ink-500">Tarda {tiempoEstimado(info.w, info.h, mejora.tipo)}{mejora.tipo === 'foto' ? ' (las fotos son lo más lento)' : ''}</p>
                        )}
                      </>
                    ) : (
                      <p className="mt-2 text-[11px] leading-relaxed text-amber-300/90">
                        Esta imagen ya es grande: no hace falta agrandarla{mejora.tipo === 'foto' && puedeMejorar(info.w, info.h, 'dibujo', info.maxEntrada) ? ' como foto (como dibujo sí se puede)' : ''}.
                      </p>
                    )}
                  </>
                )}
              </div>

              <div className="p-3 text-[11px] leading-relaxed text-ink-500">
                {hayResultado
                  ? (aplicado?.fondo
                    ? 'Mirá el borde de cerca con la rueda del mouse y compará con el original arriba a la derecha.'
                    : 'Acercate con la rueda del mouse y tocá «Comparar» arriba a la derecha para ver el antes y el después.')
                  : 'Elegí qué hacerle a la imagen. Las dos cosas se pueden usar juntas.'}
              </div>
            </div>
          )}
        </div>

        {/* Pie */}
        <div className="flex items-center justify-between gap-3 border-t border-ink-700 px-4 py-2.5">
          <div className="min-w-0 flex-1 text-xs" data-zona="pie">
            {listo && error && <span className="text-red-300">{error}</span>}
            {listo && !error && aviso && (
              <span className="text-green-300">
                {aviso.text}{aviso.path ? <> — <button type="button" className="break-all underline decoration-dotted hover:text-green-200" onClick={() => window.printlayout?.shell?.showItem?.(aviso.path)} title="Mostrar en la carpeta">{aviso.path}</button></> : null}
              </span>
            )}
            {listo && !error && !aviso && hayResultado && (
              <span className="text-ink-400">
                {resultado.w} × {resultado.h} px · imprime bien hasta {textoImpresion(resultado.w, resultado.h)}
                {resultado.alfa ? ' · fondo transparente' : ''}
              </span>
            )}
          </div>
          <div className="flex shrink-0 gap-2">
            {fase !== 'vacio' && (
              <button type="button" className={btn} data-accion="otra-imagen" disabled={fase === 'cargando' || !!ocupado || trabajando} onClick={() => inputRef.current?.click()}>Otra imagen…</button>
            )}
            <button type="button" className={btn} data-accion="guardar" disabled={!listo || !hayResultado || trabajando || !!ocupado} onClick={guardar} title="Guarda la imagen (PNG; JPG si no tiene transparencia)">
              {ocupado === 'guardar' ? 'Guardando…' : 'Guardar…'}
            </button>
            {onUseInSheet && (
              <button type="button" className={btnFuerte} data-accion="usar-hoja" disabled={!listo || !hayResultado || trabajando || !!ocupado} onClick={usarEnHoja}>
                {ocupado === 'hoja' ? 'Pasando a la hoja…' : sheetLabel}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
