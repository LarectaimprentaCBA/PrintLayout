import { useEffect, useMemo, useState } from 'react';
import { renderTagArtPreview } from '../lib/pdfPreview.js';
import { isTagSheet, tagSheetInfo } from '../lib/tagSheets.js';
import { describeCells, hasCuts } from '../lib/templates.js';
import { PLANCHA_LIST } from '../rotulos/planchas.js';

const SIN_CARPETA = 'General';
const TODAS = '__todas__';
const SELECTED_KEY = 'printlayout.newTabModal.selectedCarpeta';

// Modal "Nuevo trabajo" — hub central para empezar un trabajo nuevo. Tiene
// tres vistas:
//   - main: las opciones agrupadas por para qué sirven (empezar una hoja,
//     acomodar imágenes, desde un PDF, trabajos especiales, arreglar una
//     imagen) + un buscador (Enter abre la primera que coincide).
//   - rotulos: elegir plancha + modelo de rótulos escolares.
//   - templates: sub-lista buscable con las plantillas guardadas. Click =
//     abre la plantilla en tab y cierra el modal.
//
// Cada opcion cierra el modal y delega al caller. Los flujos que requieren
// file picker (Auto, Cantidad, PDF) los maneja App.jsx con inputs hidden.
export default function NewTabModal({
  open,
  templates = [],
  syncing = false,
  onSync,
  onDeleteTemplate,
  onDeleteSharedTemplate,
  canShare = false,
  onPickTemplate,
  isLaRecta = false,
  onToggleOficial,
  onCreateGrid,
  onBlankSheet,
  onVectorize,
  onImageTool,
  onStickerPdf,
  onAutoPack,
  onCountPack,
  onMultiSize,
  onPhotoSize,
  onUploadPdf,
  onOpenJobsList,
  onImportDobble,
  onCreateRotulos,
  onClose,
}) {
  const [view, setView] = useState('main'); // 'main' | 'templates' | 'rotulos'
  const [query, setQuery] = useState('');
  const [buscar, setBuscar] = useState('');   // buscador de la vista principal
  // Sub-vista Rótulos: plancha elegida + buscador de modelo.
  const [rotPlancha, setRotPlancha] = useState(PLANCHA_LIST[0]?.id || 'plancha1');
  const [rotModels, setRotModels] = useState([]);
  const [rotQuery, setRotQuery] = useState('');
  const [rotModelId, setRotModelId] = useState('');
  const [selectedCarpeta, setSelectedCarpeta] = useState(() => {
    try {
      return localStorage.getItem(SELECTED_KEY) || TODAS;
    } catch {
      return TODAS;
    }
  });

  const pickCarpeta = (cat) => {
    setSelectedCarpeta(cat);
    try { localStorage.setItem(SELECTED_KEY, cat); } catch {}
  };

  useEffect(() => {
    if (!open) {
      setView('main');
      setQuery('');
      setBuscar('');
      setRotQuery('');
      setRotModelId('');
    }
  }, [open]);

  // Cargar los modelos de rótulos al entrar a la sub-vista.
  useEffect(() => {
    if (!open || view !== 'rotulos') return;
    let cancelled = false;
    (async () => {
      try {
        const m = await window.printlayout?.rotulos?.modelsList?.();
        if (!cancelled) setRotModels(Array.isArray(m) ? m : []);
      } catch { if (!cancelled) setRotModels([]); }
    })();
    return () => { cancelled = true; };
  }, [open, view]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (view !== 'main') setView('main');
        else if (buscar) setBuscar('');
        else onClose?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, view, buscar, onClose]);

  // Lista de carpetas (incluye "Todas" siempre primero). Cada una con count
  // total (sin filtro de query — el conteo es el universo, no la vista).
  const carpetas = useMemo(() => {
    const counts = new Map();
    for (const t of templates) {
      const cat = (t.categoria || '').trim() || SIN_CARPETA;
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
    const keys = Array.from(counts.keys()).sort((a, b) => {
      if (a === SIN_CARPETA) return 1;
      if (b === SIN_CARPETA) return -1;
      return a.localeCompare(b);
    });
    return [
      { id: TODAS, label: 'Todas', count: templates.length },
      ...keys.map((k) => ({ id: k, label: k, count: counts.get(k) })),
    ];
  }, [templates]);

  // Plantillas visibles en el pane derecho: filtradas por query (si hay) y
  // por carpeta seleccionada (excepto si query, donde mostramos todas las
  // matcheadas para no esconder coincidencias).
  const visibleTemplates = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = templates;
    if (!q && selectedCarpeta !== TODAS) {
      list = list.filter((t) => {
        const cat = (t.categoria || '').trim() || SIN_CARPETA;
        return cat === selectedCarpeta;
      });
    }
    if (q) {
      list = list.filter((t) =>
        `${t.name || ''} ${t.categoria || ''}`.toLowerCase().includes(q),
      );
    }
    return [...list].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [templates, query, selectedCarpeta]);
  const hasQuery = query.trim() !== '';

  if (!open) return null;

  const handleOption = (fn) => () => {
    onClose?.();
    fn?.();
  };

  // Las opciones, ordenadas por para qué sirven (antes eran 13 tarjetas iguales
  // en fila). `palabras` suma términos para el buscador; `ayuda` es el texto
  // largo que se ve al dejar el mouse encima.
  const cant = templates.length;
  const grupos = [
    {
      id: 'empezar', titulo: 'Empezar una hoja', tono: 'text-accent-400',
      tarjetas: [
        {
          id: 'plantilla', titulo: 'Plantilla existente',
          texto: cant === 0 ? 'Todavía no hay plantillas' : `${cant} plantilla${cant === 1 ? '' : 's'} guardada${cant === 1 ? '' : 's'}`,
          ayuda: 'Abre una de las plantillas guardadas (tarjetas, stickers, planchas…)',
          palabras: 'plantillas guardadas elegir', disabled: cant === 0, onClick: () => setView('templates'),
          icono: (<><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8 H16 M8 12 H16 M8 16 H13" strokeLinecap="round" /></>),
        },
        {
          id: 'grilla', titulo: 'Grilla rápida', texto: 'Filas × columnas, a medida',
          ayuda: 'Filas por columnas con el tamaño de hoja y de pieza que quieras',
          palabras: 'filas columnas tarjetas etiquetas circulos', onClick: handleOption(onCreateGrid),
          icono: (<><rect x="3" y="3" width="8" height="8" rx="1" /><rect x="13" y="3" width="8" height="8" rx="1" /><rect x="3" y="13" width="8" height="8" rx="1" /><rect x="13" y="13" width="8" height="8" rx="1" /></>),
        },
        onBlankSheet && {
          id: 'hoja-blanco', titulo: 'Hoja en blanco', texto: 'Mover y medir libre, como en Corel',
          ayuda: 'Tirás imágenes y las movés, agrandás y medís libremente (como en Corel)',
          palabras: 'corel libre mover medir pegar', onClick: handleOption(onBlankSheet),
          icono: (<><rect x="4" y="3" width="16" height="18" rx="1.5" /><rect x="7.5" y="7" width="6" height="5" rx="0.6" /><path d="M12 15.5 L17 15.5 M14.5 13 L14.5 18" strokeLinecap="round" /></>),
        },
        {
          id: 'abrir', titulo: 'Abrir trabajo guardado', texto: 'Un archivo .pljob',
          ayuda: 'Buscar un trabajo guardado (.pljob): cliente, fecha, etc.',
          palabras: 'pljob archivo cliente abrir desde', onClick: handleOption(onOpenJobsList),
          icono: (<path d="M3 7 H10 L12 5 H21 V19 H3 Z" strokeLinejoin="round" />),
        },
      ],
    },
    {
      id: 'acomodar', titulo: 'Acomodar imágenes solas', tono: 'text-emerald-400',
      tarjetas: [
        {
          id: 'por-tamano', titulo: 'Acomodar por tamaño', texto: 'Fijás el alto o el ancho en mm',
          ayuda: 'Subís imágenes o PDF y fijás alto o ancho en mm: se acomodan solas en la hoja',
          palabras: 'auto imagenes medida alto ancho', onClick: handleOption(onAutoPack),
          icono: (<><path d="M4 7 L20 7 M4 12 L20 12 M4 17 L20 17" strokeLinecap="round" /><path d="M4 4 L4 20 M20 4 L20 20" strokeLinecap="round" /></>),
        },
        {
          id: 'por-cantidad', titulo: 'Acomodar por cantidad', texto: 'N copias al mayor tamaño posible',
          ayuda: 'N copias (imagen o PDF) al máximo tamaño que entra en la hoja',
          palabras: 'copias cantidad maximo', onClick: handleOption(onCountPack),
          icono: (<><text x="12" y="16" textAnchor="middle" fontSize="11" fill="currentColor" stroke="none">N</text><rect x="3" y="4" width="18" height="16" rx="1.5" /></>),
        },
        onMultiSize && {
          id: 'medidas-multiples', titulo: 'Medidas múltiples', texto: 'Casilleros de distintos tamaños',
          ayuda: 'Casilleros de distintos tamaños (ancho × alto + cantidad), se acomodan solos',
          palabras: 'casilleros tamanos distintos', onClick: handleOption(onMultiSize),
          icono: (<><rect x="3" y="3" width="10" height="7" rx="1" /><rect x="15" y="3" width="6" height="5" rx="1" /><rect x="3" y="12" width="6" height="9" rx="1" /><rect x="11" y="12" width="10" height="6" rx="1" /></>),
        },
        onPhotoSize && {
          id: 'fotos-medida', titulo: 'Fotos con medida', texto: 'Cada foto con su tamaño',
          ayuda: 'Subís fotos y a cada una le ponés su tamaño; se acomodan y paginan solas',
          palabras: 'foto fotos polaroid tamano', onClick: handleOption(onPhotoSize),
          icono: (<><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9.5" r="1.8" /><path d="M4 18 L10 12 L14 16 L17 13 L20 16" strokeLinecap="round" strokeLinejoin="round" /></>),
        },
      ],
    },
    {
      id: 'pdf', titulo: 'Desde un PDF', tono: 'text-amber-400', mitad: true,
      tarjetas: [
        onStickerPdf && {
          id: 'pdf-cliente', titulo: 'PDF del cliente para cortar', texto: 'Stickers ya armados, con su corte',
          ayuda: 'Stickers ya armados en varias hojas: se imprimen a tamaño exacto y se cortan por su línea o por el contorno',
          palabras: 'sticker stickers calcos contorno corte cliente', onClick: onStickerPdf,
          icono: (<><rect x="4" y="3" width="16" height="18" rx="1.5" /><circle cx="9.5" cy="9" r="2.6" strokeDasharray="1.6 1.4" /><rect x="12.5" y="13" width="5" height="5" rx="1.2" strokeDasharray="1.6 1.4" /></>),
        },
        {
          id: 'pdf-plantilla', titulo: 'Subir PDF de plantilla', texto: 'Marcas, cajas y cortes en un PDF',
          ayuda: 'Un PDF con páginas de marcas / cajas / cortes: crea una plantilla nueva',
          palabras: 'plantilla nueva marcas cajas cortes corel', onClick: handleOption(onUploadPdf),
          icono: (<><path d="M6 3 H14 L19 8 V21 H6 Z" strokeLinejoin="round" /><path d="M14 3 V8 H19" strokeLinejoin="round" /><path d="M12 12 V18 M9 15 L12 18 L15 15" strokeLinecap="round" strokeLinejoin="round" /></>),
        },
      ],
    },
    {
      id: 'especiales', titulo: 'Trabajos especiales', tono: 'text-sky-400', mitad: true,
      tarjetas: [
        onCreateRotulos && {
          id: 'rotulos', titulo: 'Rótulos escolares', texto: 'Plancha de etiquetas con nombre',
          ayuda: 'Plancha de etiquetas con nombre (elegís plancha + modelo)',
          palabras: 'etiquetas escolares nombre rotulo', onClick: () => setView('rotulos'),
          icono: (<><rect x="3" y="5" width="18" height="5" rx="1.2" /><rect x="3" y="14" width="8" height="5" rx="1.2" /><rect x="13" y="14" width="8" height="5" rx="1.2" /></>),
        },
        onImportDobble && {
          id: 'dobble', titulo: 'Importar mazo Dobble', texto: 'Un mazo sobre plantilla redonda',
          ayuda: 'Abrir un mazo (.json) y posarlo sobre una plantilla redonda',
          palabras: 'cartas mazo juego json', onClick: handleOption(onImportDobble),
          icono: (<><circle cx="9" cy="9" r="5" /><circle cx="15" cy="15" r="5" /></>),
        },
      ],
    },
    {
      id: 'imagen', titulo: 'Arreglar una imagen', tono: 'text-fuchsia-400',
      tarjetas: [
        onVectorize && {
          id: 'vectorizar', titulo: 'Vectorizar imagen', texto: 'Logo o dibujo a vectores',
          ayuda: 'Pasa un logo o un dibujo a vectores (PDF o SVG) y une los colores parecidos',
          palabras: 'vector vectores svg logo trazar colores', onClick: onVectorize,
          icono: (<><path d="M5 18 C5 9 12 6 19 6" strokeLinecap="round" /><rect x="3" y="16" width="4" height="4" rx="0.6" /><rect x="17" y="4" width="4" height="4" rx="0.6" /><path d="M5 16 V10 M19 8 H13" strokeLinecap="round" strokeDasharray="1.5 1.8" /></>),
        },
        onImageTool && {
          id: 'quitar-fondo', titulo: 'Quitar fondo', texto: 'Fondo transparente en fotos y logos',
          ayuda: 'Saca el fondo de una foto o de un logo y lo deja transparente',
          palabras: 'transparente recortar remove bg png sin fondo', onClick: () => onImageTool('fondo'),
          icono: (<><rect x="3" y="3" width="18" height="18" rx="2" strokeDasharray="2.2 2" /><circle cx="12" cy="9.5" r="2.8" /><path d="M6.5 19 C6.5 15.5 9 14 12 14 C15 14 17.5 15.5 17.5 19" strokeLinecap="round" /></>),
        },
        onImageTool && {
          id: 'mejorar-imagen', titulo: 'Mejorar imagen', texto: 'Agranda con IA una imagen chica',
          ayuda: 'Agranda ×2 o ×4 con IA una imagen chica o borrosa, para que imprima bien',
          palabras: 'agrandar calidad ia pixelada borrosa nitidez upscale bigjpg resolucion', onClick: () => onImageTool('mejorar'),
          icono: (<><rect x="3" y="13" width="8" height="8" rx="1" /><path d="M13 3 H21 V11" strokeLinecap="round" strokeLinejoin="round" /><path d="M21 3 L12.5 11.5" strokeLinecap="round" /><path d="M6 6 L6.9 8.1 L9 9 L6.9 9.9 L6 12 L5.1 9.9 L3 9 L5.1 8.1 Z" fill="currentColor" stroke="none" /></>),
        },
      ],
    },
  ].map((g) => ({ ...g, tarjetas: g.tarjetas.filter(Boolean).map((t) => ({ ...t, tono: g.tono })) }))
    .filter((g) => g.tarjetas.length > 0);
  // Los grupos chicos (`mitad`) van de a dos por fila.
  const filas = [];
  for (const g of grupos) {
    const ultima = filas[filas.length - 1];
    if (g.mitad && ultima && ultima.length === 1 && ultima[0].mitad) ultima.push(g);
    else filas.push([g]);
  }
  const hayBusqueda = buscar.trim() !== '';
  const clave = sinAcentos(buscar.trim());
  const encontradas = hayBusqueda
    ? grupos.flatMap((g) => g.tarjetas).filter((t) => sinAcentos(`${t.titulo} ${t.texto} ${t.ayuda} ${t.palabras || ''}`).includes(clave))
    : [];
  const abrirPrimera = () => { const t = encontradas.find((x) => !x.disabled); if (t) t.onClick(); };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div className={`flex max-h-[88vh] max-w-[95vw] flex-col rounded-lg border border-ink-700 bg-ink-900 shadow-2xl ${view === 'main' ? 'w-[1040px]' : 'w-[640px]'}`} data-ventana="nuevo-trabajo">
        <div className="flex items-center justify-between gap-4 border-b border-ink-700 px-4 py-3">
          <div className="flex items-center gap-2">
            {view !== 'main' && (
              <button
                type="button"
                onClick={() => setView('main')}
                className="rounded p-1 text-ink-400 hover:bg-ink-800 hover:text-ink-100"
                title="Volver"
              >
                <svg viewBox="0 0 16 16" className="h-4 w-4" stroke="currentColor" strokeWidth="1.75" fill="none">
                  <path d="M10 3 L5 8 L10 13" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
            <h3 className="text-sm font-semibold text-ink-100">
              {view === 'templates' ? 'Elegir plantilla' : view === 'rotulos' ? 'Rótulos escolares' : 'Nuevo trabajo'}
            </h3>
          </div>
          {view === 'main' && (
            <input
              value={buscar}
              onChange={(e) => setBuscar(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && hayBusqueda) { e.preventDefault(); abrirPrimera(); } }}
              placeholder="Buscar: sticker, fondo, pdf, fotos…"
              data-dato="buscar-opcion"
              className="w-72 max-w-[45%] rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-xs text-ink-100 outline-none placeholder:text-ink-500 focus:border-accent-500"
              autoFocus
            />
          )}
          <button
            type="button"
            onClick={onClose}
            className="text-ink-400 hover:text-ink-100"
            title="Cerrar (Esc)"
          >
            ✕
          </button>
        </div>

        {view === 'main' ? (
          <div className="min-h-0 space-y-3.5 overflow-y-auto p-4" data-zona="opciones">
            {hayBusqueda ? (
              encontradas.length === 0 ? (
                <p className="px-3 py-10 text-center text-xs text-ink-400">Nada coincide con «{buscar.trim()}».</p>
              ) : (
                <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                  {encontradas.map((t, i) => <Tarjeta key={t.id} t={t} primera={i === 0} />)}
                </div>
              )
            ) : (
              filas.map((fila, i) => (
                <div key={i} className={fila.length > 1 ? 'grid grid-cols-1 gap-x-2 gap-y-3.5 md:grid-cols-2' : ''}>
                  {fila.map((g) => (
                    <section key={g.id} data-grupo={g.id}>
                      <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-500">{g.titulo}</h4>
                      <div className={`grid gap-2 ${fila.length > 1 ? 'grid-cols-2' : 'grid-cols-2 md:grid-cols-4'}`}>
                        {g.tarjetas.map((t) => <Tarjeta key={t.id} t={t} />)}
                      </div>
                    </section>
                  ))}
                </div>
              ))
            )}
          </div>
        ) : view === 'rotulos' ? (
          <div className="flex flex-col gap-4 p-4">
            <label className="text-xs text-ink-300">
              <span className="mb-1 block">Tipo de plancha</span>
              <select
                value={rotPlancha}
                onChange={(e) => setRotPlancha(e.target.value)}
                className="w-full rounded border border-ink-700 bg-ink-800 px-2 py-1.5 text-sm text-ink-100 outline-none focus:border-accent-500"
              >
                {PLANCHA_LIST.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>

            <div className="text-xs text-ink-300">
              <span className="mb-1 block">Número de modelo</span>
              <input
                value={rotQuery}
                onChange={(e) => { setRotQuery(e.target.value); setRotModelId(''); }}
                placeholder="Escribí el número o nombre del modelo…"
                className="w-full rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm text-ink-100 outline-none focus:border-accent-500"
                autoFocus
              />
              <div className="mt-2 max-h-56 overflow-y-auto rounded border border-ink-800">
                {rotModels.length === 0 ? (
                  <p className="px-3 py-6 text-center text-[11px] text-ink-500">No hay modelos cargados. Cargá uno en “Rótulos → Modelos”.</p>
                ) : (
                  rotModels
                    .filter((m) => {
                      const q = rotQuery.trim().toLowerCase();
                      return !q || String(m.nombre || '').toLowerCase().includes(q);
                    })
                    .map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => { setRotModelId(m.id); setRotQuery(m.nombre || ''); }}
                        className={`flex w-full items-center gap-3 border-b border-ink-800 px-3 py-2 text-left last:border-b-0 hover:bg-ink-800 ${rotModelId === m.id ? 'bg-accent-600/20' : ''}`}
                      >
                        {m.thumb
                          ? <img src={m.thumb} alt="" className="h-8 w-12 shrink-0 rounded object-cover" />
                          : <div className="h-8 w-12 shrink-0 rounded bg-ink-800" />}
                        <span className="text-sm text-ink-100">{m.nombre || '(sin nombre)'}</span>
                        {rotModelId === m.id && <span className="ml-auto text-[11px] text-accent-300">✓ elegido</span>}
                      </button>
                    ))
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setView('main')}
                className="rounded border border-ink-700 px-3 py-1.5 text-xs text-ink-200 hover:bg-ink-800"
              >
                Volver
              </button>
              <button
                type="button"
                disabled={!rotPlancha || !rotModelId}
                onClick={() => onCreateRotulos?.({ planchaId: rotPlancha, modeloId: rotModelId })}
                className="rounded bg-accent-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-accent-500 disabled:opacity-40"
              >
                Continuar
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 border-b border-ink-700 px-4 py-2">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar plantilla por nombre o carpeta…"
                className="flex-1 rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm text-ink-100 outline-none focus:border-accent-500"
                autoFocus
              />
              {onSync && (
                <button
                  type="button"
                  onClick={onSync}
                  disabled={syncing}
                  className="rounded border border-ink-700 px-2 py-1.5 text-xs text-ink-300 hover:bg-ink-800 disabled:opacity-40"
                  title="Pullear plantillas compartidas desde el repo"
                >
                  {syncing ? '…' : '↻'}
                </button>
              )}
            </div>
            <div className="flex flex-1 overflow-hidden">
              {/* Pane izquierdo: carpetas. */}
              <div className="w-44 shrink-0 overflow-y-auto border-r border-ink-700 py-2">
                <ul className="space-y-0.5 px-1">
                  {carpetas.map((c) => {
                    const isActive = !hasQuery && c.id === selectedCarpeta;
                    return (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => pickCarpeta(c.id)}
                          className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs ${
                            isActive
                              ? 'bg-accent-600/20 text-accent-200'
                              : 'text-ink-300 hover:bg-ink-800 hover:text-ink-100'
                          }`}
                        >
                          <span className="truncate">{c.label}</span>
                          <span className="ml-1 shrink-0 text-[10px] text-ink-500">{c.count}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
              {/* Pane derecho: plantillas de la carpeta seleccionada (o todas si hay query). */}
              <div className="flex-1 overflow-y-auto px-3 py-2">
                {visibleTemplates.length === 0 ? (
                  <p className="px-3 py-8 text-center text-xs text-ink-400">
                    {templates.length === 0
                      ? 'Todavia no hay plantillas. Subi un PDF desde "Nuevo trabajo".'
                      : hasQuery
                        ? 'No hay plantillas que coincidan.'
                        : 'Esta carpeta esta vacia.'}
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {visibleTemplates.map((t) => (
                      <li key={t.id}>
                        <div className="group flex items-center gap-3 rounded-md border border-transparent px-3 py-2 hover:border-ink-700 hover:bg-ink-800">
                          {isTagSheet(t) && (
                            <TagSheetThumb
                              template={t}
                              onClick={() => {
                                onClose?.();
                                onPickTemplate?.(t.id);
                              }}
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              onClose?.();
                              onPickTemplate?.(t.id);
                            }}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex items-center gap-1.5 truncate text-sm font-medium text-ink-100">
                              <span className="truncate">{t.name}</span>
                              {t.oficial && (
                                <span
                                  className="shrink-0 rounded bg-amber-500/20 px-1 text-[9px] font-semibold uppercase tracking-wide text-amber-300"
                                  title="Plancha oficial (alimenta la web/CRM)"
                                >
                                  oficial
                                </span>
                              )}
                              {t.sharedAt && (
                                <span className="shrink-0 text-accent-400" title="Compartida con el equipo">☁</span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] text-ink-400">
                              {hasQuery && t.categoria ? `${t.categoria} · ` : ''}
                              {isTagSheet(t)
                                ? `plancha de tags · ${tagSheetInfo(t.tags.cortesBase).pieces} tags`
                                : describeCells(t)}
                              {hasCuts(t) && (
                                <span className="ml-2 text-accent-400">corte</span>
                              )}
                              {' · '}
                              {Math.round(t.pageWidthMm)}×{Math.round(t.pageHeightMm)} mm
                            </div>
                          </button>
                          {isLaRecta && onToggleOficial && (
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); onToggleOficial(t); }}
                              className={`shrink-0 rounded border px-2 py-1 text-[11px] opacity-0 transition group-hover:opacity-100 ${
                                t.oficial
                                  ? 'border-amber-500/40 text-amber-300 hover:bg-amber-500/15'
                                  : 'border-ink-600 text-ink-300 hover:bg-ink-700'
                              }`}
                              title={t.oficial ? 'Quitar de oficiales (deja de alimentar la web)' : 'Marcar como oficial (alimenta la web/CRM)'}
                            >
                              {t.oficial ? 'Quitar oficial' : 'Marcar oficial'}
                            </button>
                          )}
                          {/* Borrar: bloqueado para oficiales salvo modo La Recta.
                              Si la plantilla es compartida y esta PC puede
                              escribir el repo, el borrado es REAL (todas las PCs). */}
                          {(!t.oficial || isLaRecta) && t.sharedAt && canShare && onDeleteSharedTemplate ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (confirm(
                                  `¿Borrar "${t.name}" de TODAS las PCs?\n\n`
                                  + 'Se quita del repositorio compartido y desaparece en todas '
                                  + 'las computadoras del taller (cuando cada una sincronice).\n\n'
                                  + 'Esto NO se puede deshacer.',
                                )) onDeleteSharedTemplate(t.id);
                              }}
                              className="shrink-0 rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300 opacity-0 transition hover:bg-red-500/15 group-hover:opacity-100"
                              title="Borrar del repositorio compartido (todas las PCs)"
                            >
                              Borrar de todas
                            </button>
                          ) : onDeleteTemplate && (!t.oficial || isLaRecta) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (confirm(`¿Eliminar la plantilla "${t.name}"?`)) {
                                  onDeleteTemplate(t.id);
                                }
                              }}
                              className="shrink-0 rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300 opacity-0 transition hover:bg-red-500/15 group-hover:opacity-100"
                              title="Eliminar plantilla"
                            >
                              Eliminar
                            </button>
                          )}
                          {t.oficial && !isLaRecta && (
                            <span
                              className="shrink-0 text-[10px] text-ink-500"
                              title="Plancha oficial: solo La Recta puede editarla o borrarla"
                            >
                              🔒
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </>
        )}

        <div className="flex justify-end border-t border-ink-700 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-ink-700 px-3 py-1 text-xs text-ink-200 hover:bg-ink-800"
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}

const sinAcentos = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Una opción de "Nuevo trabajo": ícono del color de su grupo, nombre y una
// línea corta. El texto largo queda al dejar el mouse encima.
function Tarjeta({ t, primera = false }) {
  return (
    <button
      type="button"
      onClick={t.onClick}
      disabled={t.disabled}
      title={t.ayuda}
      data-tarjeta={t.id}
      className={`group flex items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition ${
        t.disabled
          ? 'cursor-not-allowed border-ink-800 bg-ink-900/40 opacity-50'
          : `bg-ink-800/60 hover:border-accent-500/60 hover:bg-ink-800 ${primera ? 'border-accent-500/60' : 'border-ink-700'}`
      }`}
    >
      <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-ink-900 ${t.disabled ? 'text-ink-500' : t.tono}`}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-5 w-5">{t.icono}</svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium leading-tight text-ink-100">{t.titulo}</span>
        <span className="mt-0.5 block truncate text-[11px] leading-tight text-ink-400">{t.texto}</span>
      </span>
    </button>
  );
}

// Miniatura del FRENTE de una plancha de tags, para reconocerla de un vistazo en
// la lista. Al pasar el mouse se ve grande (frente y dorso lado a lado).
function TagSheetThumb({ template, onClick }) {
  const [front, setFront] = useState(null);
  const [back, setBack] = useState(null);
  const [hover, setHover] = useState(null); // { x, y } de la miniatura
  useEffect(() => {
    let vivo = true;
    renderTagArtPreview(template, 'front', 28)
      .then((u) => { if (vivo) setFront(u); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [template]);
  useEffect(() => {
    if (!hover || back) return undefined;
    let vivo = true;
    renderTagArtPreview(template, 'back', 28)
      .then((u) => { if (vivo) setBack(u); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [hover, back, template]);
  const ratio = (template.pageWidthMm || 1) / (template.pageHeightMm || 1);
  const h = 84;
  const w = Math.max(40, Math.min(150, Math.round(h * ratio)));
  const bigH = 380;
  const bigW = Math.round(bigH * ratio);
  return (
    <button
      type="button"
      onClick={onClick}
      data-miniatura="tags"
      onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover({ x: r.right + 10, y: r.top }); }}
      onMouseLeave={() => setHover(null)}
      className="shrink-0 overflow-hidden rounded border border-ink-600 bg-white"
      style={{ width: w, height: h }}
      title={template.name}
    >
      {front && <img src={front} alt="" draggable={false} className="h-full w-full object-contain" />}
      {hover && front && (
        <div
          className="pointer-events-none fixed z-[70] flex gap-2 rounded-md border border-ink-600 bg-ink-900 p-2 shadow-2xl"
          style={{
            left: Math.min(hover.x, window.innerWidth - (bigW * 2 + 40)),
            top: Math.max(8, Math.min(hover.y - 40, window.innerHeight - bigH - 50)),
          }}
        >
          {[['Frente', front], ['Dorso', back]].map(([lbl, url]) => (
            <div key={lbl} className="text-center">
              <div className="bg-white" style={{ width: bigW, height: bigH }}>
                {url && <img src={url} alt="" className="h-full w-full object-contain" />}
              </div>
              <div className="mt-1 text-[10px] text-ink-300">{lbl}</div>
            </div>
          ))}
        </div>
      )}
    </button>
  );
}
