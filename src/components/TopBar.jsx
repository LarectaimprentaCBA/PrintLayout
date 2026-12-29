import { useEffect, useRef, useState } from 'react';
import ConfirmModal from './ConfirmModal.jsx';

function fmtMm(n) {
  if (!Number.isFinite(n)) return '?';
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

function PaperSizeControl({ template, customPaper, onChange, onSaveToTemplate, templateHasSavedPaper = false }) {
  const tpW = template?.pageWidthMm ?? 0;
  const tpH = template?.pageHeightMm ?? 0;
  const isCustom = !!customPaper;
  const dispW = isCustom ? customPaper.widthMm : tpW;
  const dispH = isCustom ? customPaper.heightMm : tpH;

  const [open, setOpen] = useState(false);
  const [draftW, setDraftW] = useState(String(dispW));
  const [draftH, setDraftH] = useState(String(dispH));
  const rootRef = useRef(null);

  // Sincronizamos los campos con el tamaño real SOLO al ABRIR el menú. Antes el
  // efecto corría con [dispW, dispH]: cualquier re-render de fondo (autoguardado,
  // refresco de la plantilla, un tpW recalculado con mínima diferencia) volvía a
  // setear los drafts y PISABA lo que el usuario estaba tipeando → el bug
  // aleatorio de "borro y no me deja escribir". Mientras el menú está abierto, el
  // draft es del usuario y nadie lo toca. Los campos solo se usan con el menú
  // abierto; el botón de afuera muestra dispW/dispH directo, así que no hace
  // falta mantenerlos sincronizados cuando está cerrado.
  useEffect(() => {
    if (!open) return;
    setDraftW(String(dispW));
    setDraftH(String(dispH));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Cerrar al click afuera.
  useEffect(() => {
    if (!open) return undefined;
    const onDocClick = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const apply = () => {
    // Aceptamos coma o punto como separador decimal (locale es-AR).
    const w = parseFloat(String(draftW).replace(',', '.'));
    const h = parseFloat(String(draftH).replace(',', '.'));
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return;
    if (Math.abs(w - tpW) < 0.01 && Math.abs(h - tpH) < 0.01) {
      onChange(null);
    } else {
      onChange({ widthMm: w, heightMm: h });
    }
    setOpen(false);
  };

  const reset = () => {
    onChange(null);
    setOpen(false);
  };

  if (!template) return null;

  return (
    <div ref={rootRef} className="relative flex items-center gap-2" title="Tamano fisico de la hoja">
      <span className="text-[11px] uppercase tracking-wider text-ink-400">Hoja</span>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs ${
          isCustom
            ? 'border-accent-500/60 bg-accent-600/10 text-accent-200 hover:bg-accent-600/20'
            : 'border-ink-700 bg-ink-800 text-ink-200 hover:bg-ink-700'
        }`}
      >
        <span>{fmtMm(dispW)}×{fmtMm(dispH)} mm</span>
        <span className="text-ink-400">▾</span>
      </button>
      {open && (
        <div className="absolute right-0 top-full z-30 mt-1 w-60 rounded-md border border-ink-700 bg-ink-800 p-2 text-xs text-ink-100 shadow-lg">
          <button
            type="button"
            onClick={reset}
            className={`block w-full rounded px-2 py-1.5 text-left ${
              !isCustom ? 'bg-accent-600 text-white' : 'hover:bg-ink-700'
            }`}
          >
            Plantilla ({fmtMm(tpW)}×{fmtMm(tpH)} mm)
          </button>
          <div className="mt-2 rounded border border-ink-700 px-2 py-2">
            <div className="mb-1.5 text-[10px] uppercase tracking-wider text-ink-400">
              Personalizado
            </div>
            <div className="flex items-center gap-1">
              <input
                type="text"
                inputMode="decimal"
                value={draftW}
                onChange={(e) => setDraftW(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') apply(); }}
                className="w-16 rounded border border-ink-700 bg-ink-900 px-1.5 py-1 text-center text-xs text-ink-100"
              />
              <span className="text-ink-400">×</span>
              <input
                type="text"
                inputMode="decimal"
                value={draftH}
                onChange={(e) => setDraftH(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') apply(); }}
                className="w-16 rounded border border-ink-700 bg-ink-900 px-1.5 py-1 text-center text-xs text-ink-100"
              />
              <span className="text-ink-400">mm</span>
            </div>
            <button
              type="button"
              onClick={apply}
              className="mt-2 w-full rounded bg-accent-600 px-2 py-1 text-xs font-medium text-white hover:bg-accent-500"
            >
              Aplicar
            </button>
            <p className="mt-1.5 text-[10px] leading-snug text-ink-400">
              El contenido se centra en la hoja. Util cuando el papel es algo
              mas grande/chico que la plantilla.
            </p>
          </div>
          {onSaveToTemplate && (
            <div className="mt-2 border-t border-ink-700 pt-2">
              <button
                type="button"
                onClick={() => onSaveToTemplate(customPaper)}
                disabled={!isCustom}
                title="Deja este tamaño de hoja guardado en la plantilla: cada vez que la abras, sale centrada en esta hoja."
                className="block w-full rounded bg-ink-700 px-2 py-1.5 text-xs font-medium text-ink-100 hover:bg-ink-600 disabled:opacity-40"
              >
                Fijar en la plantilla
              </button>
              {templateHasSavedPaper && (
                <button
                  type="button"
                  onClick={() => onSaveToTemplate(null)}
                  className="mt-1 block w-full rounded px-2 py-1 text-[11px] text-ink-400 hover:bg-ink-700 hover:text-ink-200"
                >
                  Quitar de la plantilla
                </button>
              )}
              <p className="mt-1 text-[10px] leading-snug text-ink-500">
                Queda guardado en esta PC.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Menú desplegable que agrupa las acciones de acomodado para no saturar la
// barra superior. Recibe items ya filtrados: [{ label, onClick, disabled, title }].
function AcomodarMenu({ items }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDocClick = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  if (items.length === 0) return null;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 rounded-md border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm font-medium text-ink-100 hover:bg-ink-700"
      >
        <span>Acomodar</span>
        <span className="text-ink-400">▾</span>
      </button>
      {open && (
        <div className="absolute right-0 top-full z-30 mt-1 w-56 overflow-hidden rounded-md border border-ink-700 bg-ink-800 py-1 shadow-lg">
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              disabled={it.disabled}
              title={it.title}
              onClick={() => { setOpen(false); it.onClick?.(); }}
              className="block w-full px-3 py-1.5 text-left text-sm text-ink-100 hover:bg-ink-700 disabled:opacity-40 disabled:hover:bg-transparent"
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Menú de la barra de arriba, como los de Corel: un nombre y, al abrirlo, las
// opciones con una línea que explica para qué sirve cada una.
//   items: [{ label, hint, shortcut, onClick, disabled } | { separator: true }]
//   footer: contenido libre al pie (p. ej. el ajuste de la cuchilla).
// Globito rojo del menú Pedidos: cuántos pedidos están con error (o "!" si
// solo hay un aviso del servicio, p. ej. no se puede leer la web).
function avisoPedidos(e) {
  if (!e) return null;
  if (e.pedidos > 0) return { texto: String(e.pedidos), titulo: `${e.pedidos} pedido(s) web con error` };
  if (e.avisos > 0) return { texto: '!', titulo: 'Hay un aviso de los pedidos web' };
  return null;
}

function Globito({ badge }) {
  if (!badge) return null;
  return (
    <span
      title={badge.titulo}
      className="ml-1 inline-flex min-w-[1.1rem] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold leading-4 text-white"
    >
      {badge.texto}
    </span>
  );
}

function BarMenu({ label, items = [], footer = null, name, badge = null }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDocClick = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const visibles = items.filter(Boolean);
  if (visibles.every((it) => it.separator) && !footer) return null;

  return (
    <div ref={rootRef} className="relative" data-menu={name}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs ${open ? 'bg-ink-700 text-white' : 'text-ink-100 hover:bg-ink-800'}`}
      >
        <span>{label}</span>
        <Globito badge={badge} />
        <span className="text-[9px] text-ink-400">▼</span>
      </button>
      {open && (
        <div className="absolute left-0 top-full z-40 mt-1 w-72 overflow-hidden rounded-md border border-ink-700 bg-ink-800 py-1 shadow-xl">
          {visibles.map((it, i) => (it.separator ? (
            <div key={`sep-${i}`} className="my-1 border-t border-ink-700" />
          ) : (
            <button
              key={it.label}
              type="button"
              disabled={it.disabled}
              onClick={() => { setOpen(false); it.onClick?.(); }}
              className="block w-full px-3 py-1.5 text-left hover:bg-ink-700 disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-ink-100">{it.label}<Globito badge={it.badge} /></span>
                {it.shortcut && <span className="shrink-0 text-[10px] text-ink-500">{it.shortcut}</span>}
              </span>
              {it.hint && <span className="mt-0.5 block text-[11px] leading-snug text-ink-400">{it.hint}</span>}
            </button>
          )))}
          {footer && (
            <div className={`px-3 py-2 ${visibles.length ? 'mt-1 border-t border-ink-700' : ''}`}>{footer}</div>
          )}
        </div>
      )}
    </div>
  );
}

// Cuchilla del plotter, dentro del menú Configuración (se toca solo al cambiar
// la cuchilla). Mismo valor y misma regla que el control que estaba en la barra.
function BladeOffsetRow({ value, onChange }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => { setDraft(String(value)); }, [value]);
  const apply = () => {
    const v = parseFloat(String(draft).replace(',', '.'));
    if (!Number.isFinite(v) || v <= 0) { setDraft(String(value)); return; }
    onChange(Math.round(v * 1000) / 1000);
  };
  const cambiado = parseFloat(String(draft).replace(',', '.')) !== Number(value);
  return (
    <div data-control="cuchilla">
      <div className="flex items-center justify-between gap-2">
        <span className="whitespace-nowrap text-sm text-ink-100">Cuchilla</span>
        <span className="flex items-center gap-1">
          <input
            type="number"
            min="0.05"
            step="0.05"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') apply(); }}
            className="w-16 rounded border border-ink-700 bg-ink-900 px-1.5 py-1 text-center text-xs text-ink-100"
          />
          <span className="text-xs text-ink-400">mm</span>
          <button
            type="button"
            onClick={apply}
            disabled={!cambiado}
            className="rounded bg-accent-600 px-2 py-1 text-xs font-medium text-white hover:bg-accent-500 disabled:opacity-40"
          >
            Aplicar
          </button>
        </span>
      </div>
      <p className="mt-1 text-[11px] leading-snug text-ink-400">
        Distancia entre el centro de giro y la punta. Típico 0,25 mm. Cambiar solo al reemplazar la cuchilla; se recuerda.
      </p>
    </div>
  );
}

// Botón "Cortar" con una flechita al lado para las variantes que se usan menos.
function CutButton({ canCut, cutting, onCut, extras = [] }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDocClick = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);
  const hayExtras = canCut && extras.length > 0;
  return (
    <div ref={rootRef} className="relative flex" data-control="cortar">
      <button
        onClick={onCut}
        disabled={!canCut || cutting}
        title={canCut ? 'Enviar el corte al plotter' : 'La plantilla no tiene página de corte'}
        className={`bg-accent-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-accent-500 disabled:opacity-40 ${hayExtras ? 'rounded-l-md' : 'rounded-md'}`}
      >
        {cutting ? 'Enviando…' : 'Cortar'}
      </button>
      {hayExtras && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          disabled={cutting}
          title="Más formas de cortar"
          data-accion="mas-cortes"
          className="rounded-r-md border-l border-accent-400/40 bg-accent-600 px-2 py-1.5 text-[10px] text-white hover:bg-accent-500 disabled:opacity-40"
        >
          ▼
        </button>
      )}
      {open && hayExtras && (
        <div className="absolute right-0 top-full z-40 mt-1 w-72 overflow-hidden rounded-md border border-ink-700 bg-ink-800 py-1 shadow-xl">
          {extras.map((it) => (
            <button
              key={it.label}
              type="button"
              onClick={() => { setOpen(false); it.onClick?.(); }}
              className="block w-full px-3 py-1.5 text-left hover:bg-ink-700"
            >
              <span className="block text-sm text-ink-100">{it.label}</span>
              {it.hint && <span className="mt-0.5 block text-[11px] leading-snug text-ink-400">{it.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Separador fino entre grupos de la segunda fila.
function BarDivider() {
  return <span className="mx-1 h-6 w-px shrink-0 bg-ink-700" aria-hidden="true" />;
}

export default function TopBar({
  canExport,
  canCut,
  doubleSided,
  viewingFace,
  onChangeFace,
  backMirror,
  onChangeBackMirror,
  backRotate180,
  onChangeBackRotate180,
  exporting,
  printing,
  cutting,
  onExport,
  onPrintFront,
  onPrintBack,
  onCut,
  onCutTwice,
  onExportCutToQr,
  layoutFitMode,
  onLayoutFitChange,
  showCuts,
  onShowCutsChange,
  showSafety,
  onShowSafetyChange,
  template,
  customPaper,
  onCustomPaperChange,
  onSavePaperToTemplate,
  templateHasSavedPaper = false,
  bladeOffsetMm,
  onBladeOffsetChange,
  // nuevas
  cellsPerPage,
  imagesLoaded,
  hasOccupiedCells,
  hasOccupiedCellsAllPages,
  totalPages,
  onDistributeEvenly,
  onOpenQuantities,
  onOpenFrontBackPose,
  onOpenDeckSets,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  // Jobs (Fase A)
  jobName,
  jobDirty,
  canSaveJob,
  onSaveJob,
  onSaveJobAs,
  onOpenJob,
  onOpenIntake,
  intakeErrores,
  onOpenMazosPublicados,
  onOpenQrCut,
  onOpenColorCal,
  // Utilidades globales
  onOpenTemplates,
  onOpenRotulos,
  onOpenSellos,
  onEditRotulos,
  onEditStickerCuts,
  onOpenPdfToImage,
  onOpenPdfEdit,
  onOpenVectorize,
  onOpenImageTool,
  onRepairPdf,
  onOpenRevistaMaker,
  revistaBusy,
  onCheckUpdates,
  updateChecking,
}) {
  const fitDisabled = !onLayoutFitChange;
  const pdfBusy = exporting || printing;

  const [distributeModalOpen, setDistributeModalOpen] = useState(false);
  const [distributeAllPages, setDistributeAllPages] = useState(false);

  const canDistribute =
    typeof onDistributeEvenly === 'function' &&
    (cellsPerPage ?? 0) >= 2 &&
    imagesLoaded > 0;

  const multiplePages = (totalPages ?? 1) > 1;

  // Si el modal se abre con el checkbox marcado de una sesion anterior pero ya no
  // hay varias hojas, reseteamos para que no quede colgado.
  useEffect(() => {
    if (!multiplePages && distributeAllPages) setDistributeAllPages(false);
  }, [multiplePages, distributeAllPages]);

  // Celdas ocupadas en el scope actual del modal (depende del checkbox).
  const occupiedInScope = distributeAllPages
    ? !!hasOccupiedCellsAllPages
    : !!hasOccupiedCells;

  const handleDistributeClick = () => {
    if (!canDistribute) return;
    // Abrir el modal si hay varias hojas (para que el usuario elija scope)
    // o si hay celdas ocupadas en la hoja actual (para que elija fill/replace).
    if (multiplePages || hasOccupiedCells) {
      setDistributeModalOpen(true);
    } else {
      onDistributeEvenly('fill-empty', 'page');
    }
  };

  const handleDistributeAction = (mode) => {
    const scope = distributeAllPages ? 'all-pages' : 'page';
    setDistributeModalOpen(false);
    onDistributeEvenly(mode, scope);
  };

  return (
    <>
      <header className="shrink-0 border-b border-ink-700 bg-ink-900" data-barra="arriba">
        {/* Fila 1 — menús (como en Corel): todo lo que NO es de cada trabajo. */}
        <div className="flex min-h-9 items-center gap-2 border-b border-ink-800 px-4 py-1" data-fila="menus">
          <div className="h-5 w-5 shrink-0 rounded bg-accent-500" />
          <h1 className="text-sm font-semibold tracking-wide">PrintLayout</h1>
          <span
            className="text-[10px] font-mono text-ink-500"
            title={`Versión ${__APP_VERSION__}`}
          >
            v{__APP_VERSION__}
          </span>
          <div className="ml-2 flex items-center gap-0.5">
            <BarMenu
              name="archivo"
              label="Archivo"
              items={[
                onOpenJob && { label: 'Abrir…', shortcut: 'Ctrl+O', hint: 'Abrir un trabajo guardado', onClick: onOpenJob },
                onSaveJob && { label: 'Guardar', shortcut: 'Ctrl+S', hint: 'Guarda el trabajo con sus fotos y textos', onClick: onSaveJob, disabled: !canSaveJob },
                onSaveJobAs && { label: 'Guardar como…', shortcut: 'Ctrl+Shift+S', hint: 'Guarda una copia con otro nombre', onClick: onSaveJobAs, disabled: !canSaveJob },
                onOpenTemplates && { separator: true },
                onOpenTemplates && { label: 'Plantillas guardadas', hint: 'Ver, renombrar y borrar las plantillas', onClick: onOpenTemplates },
              ]}
            />
            <BarMenu
              name="herramientas"
              label="Herramientas"
              items={[
                onOpenRotulos && { label: 'Rótulos escolares', hint: 'Cargar tipografías y modelos de rótulo', onClick: onOpenRotulos },
                onOpenSellos && { label: 'Sellos escolares', hint: 'Dibujos, tipografías y sellos sugeridos de la web', onClick: onOpenSellos },
                onOpenPdfToImage && { label: 'PDF → Imagen', hint: 'Convertir un PDF en imágenes JPG o PNG', onClick: onOpenPdfToImage },
                onOpenPdfEdit && { label: 'Editar PDF', hint: 'Sacar, ordenar o agregar páginas (guarda una copia)', onClick: onOpenPdfEdit },
                onOpenVectorize && { label: 'Vectorizar imagen', hint: 'Pasa un logo o un dibujo a vectores (PDF o SVG)', onClick: onOpenVectorize },
                onOpenImageTool && { label: 'Quitar fondo', hint: 'Deja transparente el fondo de una foto o de un logo', onClick: () => onOpenImageTool('fondo') },
                onOpenImageTool && { label: 'Mejorar imagen', hint: 'Agranda una imagen chica con IA para que imprima bien', onClick: () => onOpenImageTool('mejorar') },
                onRepairPdf && { label: 'Reparar PDF', hint: 'Para PDF de Canva que Corel no abre', onClick: onRepairPdf },
                onOpenRevistaMaker && { label: revistaBusy ? `Revistas — ${revistaBusy}` : 'Revistas', hint: 'Abre RevistaMaker (se instala solo la primera vez)', onClick: onOpenRevistaMaker, disabled: !!revistaBusy },
              ]}
            />
            <BarMenu
              name="pedidos"
              label="Pedidos"
              badge={avisoPedidos(intakeErrores)}
              items={[
                onOpenIntake && {
                  label: 'Pedidos de fotos',
                  hint: intakeErrores?.pedidos
                    ? `${intakeErrores.pedidos} pedido(s) con error: abrí para verlos`
                    : 'Entrada automática de pedidos desde la web',
                  badge: avisoPedidos(intakeErrores),
                  onClick: onOpenIntake,
                },
                onOpenMazosPublicados && { label: 'Mazos web', hint: 'Mazos publicados en la web /busca2', onClick: onOpenMazosPublicados },
              ]}
            />
            <BarMenu
              name="configuracion"
              label="Configuración"
              items={[
                onOpenQrCut && { label: 'Corte por QR', hint: 'Esta PC atiende el corte por QR del plotter', onClick: onOpenQrCut },
                onOpenColorCal && { label: 'Color de impresoras', hint: 'Que una impresora imprima igual que otra', onClick: onOpenColorCal },
                onCheckUpdates && { label: updateChecking ? 'Buscando actualización…' : 'Buscar actualización', hint: 'Baja la versión nueva sin cerrar la app', onClick: onCheckUpdates, disabled: updateChecking },
              ]}
              footer={onBladeOffsetChange ? <BladeOffsetRow value={bladeOffsetMm} onChange={onBladeOffsetChange} /> : null}
            />
          </div>
          {onEditStickerCuts && (
            <button
              type="button"
              data-accion="cambiar-cortes"
              onClick={onEditStickerCuts}
              title="Cambiar el papel o cómo se corta cada hoja de este PDF"
              className="rounded-md border border-accent-500/50 bg-accent-500/10 px-2.5 py-1 text-xs text-accent-200 hover:bg-accent-500/20"
            >
              Cambiar cortes
            </button>
          )}
          {onEditRotulos && (
            <button
              type="button"
              onClick={onEditRotulos}
              title="Editar esta plancha de rótulos (nombre, tipografía, colores…)"
              className="rounded-md border border-accent-500/50 bg-accent-500/10 px-2.5 py-1 text-xs text-accent-200 hover:bg-accent-500/20"
            >
              Editar rótulos
            </button>
          )}
          <div className="ml-1 flex items-center gap-0.5">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title="Deshacer (Ctrl+Z)"
              className="flex h-7 w-7 items-center justify-center rounded-md text-ink-200 hover:bg-ink-800 disabled:opacity-30 disabled:hover:bg-transparent"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 16 16"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
              >
                <path d="M3 7h7a3.5 3.5 0 0 1 0 7H6" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M6 4L3 7l3 3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title="Rehacer (Ctrl+Y)"
              className="flex h-7 w-7 items-center justify-center rounded-md text-ink-200 hover:bg-ink-800 disabled:opacity-30 disabled:hover:bg-transparent"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 16 16"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
              >
                <path d="M13 7H6a3.5 3.5 0 0 0 0 7h4" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M10 4l3 3-3 3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
          {(revistaBusy || updateChecking) && (
            <span className="text-[11px] text-accent-300" data-aviso="ocupado">
              {revistaBusy ? `Revistas: ${revistaBusy}` : 'Buscando actualización…'}
            </span>
          )}
          {(jobName !== undefined || canSaveJob) && (
            <div
              className="ml-auto max-w-[320px] truncate text-xs"
              title={jobName ? `Trabajo: ${jobName}` : 'Trabajo sin guardar'}
              data-trabajo="nombre"
            >
              <span className={jobDirty ? 'text-amber-300' : 'text-ink-300'}>
                {jobDirty ? '● ' : ''}
                {jobName || 'Sin titulo'}
              </span>
            </div>
          )}
        </div>

        {/* Fila 2 — el trabajo: a la izquierda cómo se VE; a la derecha la HOJA
            y la SALIDA (imprimir, exportar, cortar). */}
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-1.5" data-fila="trabajo">
          <div className="flex flex-wrap items-center gap-2" data-grupo="ver">
          {doubleSided && (
            <div className="flex items-center gap-2" title="¿Qué cara estás editando?">
              <span className="text-[11px] uppercase tracking-wider text-ink-400">Cara</span>
              <div className="flex overflow-hidden rounded-md border border-ink-700 bg-ink-800">
                <button
                  type="button"
                  onClick={() => onChangeFace?.('front')}
                  className={`px-2.5 py-1 text-xs ${
                    viewingFace === 'front'
                      ? 'bg-accent-600 text-white'
                      : 'text-ink-200 hover:bg-ink-700'
                  }`}
                >
                  Frente
                </button>
                <button
                  type="button"
                  onClick={() => onChangeFace?.('back')}
                  className={`border-l border-ink-700 px-2.5 py-1 text-xs ${
                    viewingFace === 'back'
                      ? 'bg-accent-600 text-white'
                      : 'text-ink-200 hover:bg-ink-700'
                  }`}
                >
                  Dorso
                </button>
              </div>
            </div>
          )}

          {doubleSided && viewingFace === 'back' && typeof onChangeBackMirror === 'function' && (
            <div
              className="flex items-center gap-1"
              title="Ajustes del dorso. Espejo: si el dorso cae mal ubicado (no detrás de su frente), probá el otro. Rotar: si el dorso sale cabeza abajo, ponelo en 180°."
            >
              <span className="text-[10px] uppercase tracking-wide text-ink-400">Dorso</span>
              <div className="flex overflow-hidden rounded-md border border-ink-700 bg-ink-800">
                <button
                  type="button"
                  onClick={() => onChangeBackMirror('y')}
                  title="Espejo arriba-abajo"
                  className={`px-2 py-1 text-xs ${
                    (backMirror ?? 'y') === 'y'
                      ? 'bg-accent-600 text-white'
                      : 'text-ink-200 hover:bg-ink-700'
                  }`}
                >
                  ↕
                </button>
                <button
                  type="button"
                  onClick={() => onChangeBackMirror('x')}
                  title="Espejo izquierda-derecha"
                  className={`border-l border-ink-700 px-2 py-1 text-xs ${
                    (backMirror ?? 'y') === 'x'
                      ? 'bg-accent-600 text-white'
                      : 'text-ink-200 hover:bg-ink-700'
                  }`}
                >
                  ↔
                </button>
              </div>
              <div className="flex overflow-hidden rounded-md border border-ink-700 bg-ink-800">
                <button
                  type="button"
                  onClick={() => onChangeBackRotate180(false)}
                  title="Dorso sin rotar"
                  className={`px-2 py-1 text-xs ${
                    !backRotate180
                      ? 'bg-accent-600 text-white'
                      : 'text-ink-200 hover:bg-ink-700'
                  }`}
                >
                  ↑
                </button>
                <button
                  type="button"
                  onClick={() => onChangeBackRotate180(true)}
                  title="Rotar dorso 180° (si sale cabeza abajo)"
                  className={`border-l border-ink-700 px-2 py-1 text-xs ${
                    backRotate180
                      ? 'bg-accent-600 text-white'
                      : 'text-ink-200 hover:bg-ink-700'
                  }`}
                >
                  180°
                </button>
              </div>
            </div>
          )}

          {onShowCutsChange && (
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-ink-300">
              <input
                type="checkbox"
                checked={!!showCuts}
                onChange={(e) => onShowCutsChange(e.target.checked)}
                className="h-3.5 w-3.5 accent-red-500"
              />
              <span>
                <span className="text-red-400">●</span> Corte
              </span>
            </label>
          )}

          {onShowSafetyChange && (
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-ink-300">
              <input
                type="checkbox"
                checked={!!showSafety}
                onChange={(e) => onShowSafetyChange(e.target.checked)}
                className="h-3.5 w-3.5 accent-green-500"
              />
              <span>
                <span className="text-green-400">●</span> Zona segura
              </span>
            </label>
          )}

          {!template?.freeSheet && !template?.stickers && (
          <div
            className={`flex items-center gap-2 ${fitDisabled ? 'opacity-40' : ''}`}
            title="Cómo entran las fotos en las celdas"
          >
            <span className="text-[11px] uppercase tracking-wider text-ink-400">Fotos</span>
            <div className="flex overflow-hidden rounded-md border border-ink-700 bg-ink-800">
              <button
                type="button"
                disabled={fitDisabled}
                onClick={() => onLayoutFitChange?.('contain')}
                className={`px-2.5 py-1 text-xs ${
                  layoutFitMode === 'contain'
                    ? 'bg-accent-600 text-white'
                    : 'text-ink-200 hover:bg-ink-700'
                }`}
              >
                Enteras
              </button>
              <button
                type="button"
                disabled={fitDisabled}
                onClick={() => onLayoutFitChange?.('cover')}
                className={`border-l border-ink-700 px-2.5 py-1 text-xs ${
                  layoutFitMode === 'cover'
                    ? 'bg-accent-600 text-white'
                    : 'text-ink-200 hover:bg-ink-700'
                }`}
              >
                Rellenar
              </button>
            </div>
          </div>
          )}

          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <div className="flex items-center gap-2" data-grupo="hoja">
          {template && onCustomPaperChange && (
            <PaperSizeControl
              template={template}
              customPaper={customPaper}
              onChange={onCustomPaperChange}
              onSaveToTemplate={onSavePaperToTemplate}
              templateHasSavedPaper={templateHasSavedPaper}
            />
          )}

          {(cellsPerPage ?? 0) >= 2 && (
            <AcomodarMenu
              items={[
                {
                  label: 'Repartir parejo',
                  onClick: handleDistributeClick,
                  disabled: !canDistribute,
                  title: imagesLoaded === 0
                    ? 'Cargá imágenes primero'
                    : 'Repartir las imágenes cargadas en las celdas de esta hoja',
                },
                ...(typeof onOpenQuantities === 'function' ? [{
                  label: 'Por cantidad',
                  onClick: () => onOpenQuantities(),
                  disabled: imagesLoaded === 0,
                  title: imagesLoaded === 0
                    ? 'Cargá fotos primero'
                    : 'Elegir cuántas copias de cada foto y acomodarlas',
                }] : []),
                ...(doubleSided && typeof onOpenFrontBackPose === 'function' ? [{
                  label: 'Posar frente/dorso',
                  onClick: () => onOpenFrontBackPose(),
                  title: 'Cargar pares frente/dorso con cantidad y posarlos emparejados',
                }] : []),
                ...(doubleSided && typeof onOpenDeckSets === 'function' ? [{
                  label: 'Armar juegos',
                  onClick: () => onOpenDeckSets(),
                  title: 'Cargar frentes y dorsos por separado y armar varios juegos: cada juego con una carta de cada frente, y los dorsos repartidos',
                }] : []),
              ]}
            />
          )}

            </div>
            <BarDivider />
            <div className="flex items-center gap-2" data-grupo="salida">
          {doubleSided ? (
            <>
              <button
                onClick={onPrintFront}
                disabled={!canExport || pdfBusy}
                className="rounded-md border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm font-medium text-ink-100 hover:bg-ink-700 disabled:opacity-40"
              >
                {printing === 'front' ? 'Imprimiendo…' : 'Imprimir frente'}
              </button>
              <button
                onClick={onPrintBack}
                disabled={!canExport || pdfBusy}
                className="rounded-md border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm font-medium text-ink-100 hover:bg-ink-700 disabled:opacity-40"
              >
                {printing === 'back' ? 'Imprimiendo…' : 'Imprimir dorso'}
              </button>
            </>
          ) : (
            <button
              onClick={onPrintFront}
              disabled={!canExport || pdfBusy}
              className="rounded-md border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm font-medium text-ink-100 hover:bg-ink-700 disabled:opacity-40"
            >
              {printing ? 'Imprimiendo…' : 'Imprimir'}
            </button>
          )}
          <button
            onClick={onExport}
            disabled={!canExport || pdfBusy}
            className="rounded-md border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm font-medium text-ink-100 hover:bg-ink-700 disabled:opacity-40"
          >
            {exporting ? 'Generando…' : 'Exportar PDF'}
          </button>
              <BarDivider />
              <CutButton
                canCut={canCut}
                cutting={cutting}
                onCut={onCut}
                extras={[
                  onCutTwice && { label: 'Cortar x2', hint: 'Doble pasada: cada figura se corta dos veces seguidas', onClick: onCutTwice },
                  onExportCutToQr && { label: 'Guardar corte QR', hint: 'Guarda el corte para cortarlo después escaneando el QR', onClick: onExportCutToQr },
                ].filter(Boolean)}
              />
            </div>
          </div>
        </div>
      </header>
      <ConfirmModal
        open={distributeModalOpen}
        title={
          occupiedInScope
            ? distributeAllPages
              ? 'Ya hay celdas ocupadas en estas hojas'
              : 'Ya hay celdas ocupadas en esta hoja'
            : 'Repartir parejo'
        }
        message={
          occupiedInScope
            ? '¿Querés llenar solo las celdas vacías o reemplazar todas las celdas con un reparto nuevo?'
            : distributeAllPages
              ? 'Las imágenes cargadas se van a repartir entre las celdas de todas las hojas.'
              : 'Las imágenes cargadas se van a repartir entre las celdas de esta hoja.'
        }
        actions={
          occupiedInScope
            ? [
                { label: 'Solo llenar vacías', value: 'fill-empty', variant: 'default' },
                { label: 'Reemplazar todo', value: 'replace-all', variant: 'primary' },
              ]
            : [{ label: 'Repartir', value: 'fill-empty', variant: 'primary' }]
        }
        onAction={handleDistributeAction}
        onCancel={() => setDistributeModalOpen(false)}
      >
        {multiplePages && (
          <label className="flex items-center gap-2 text-xs text-ink-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={distributeAllPages}
              onChange={(e) => setDistributeAllPages(e.target.checked)}
              className="h-3.5 w-3.5 accent-accent-600"
            />
            <span>Repartir en todas las hojas ({totalPages})</span>
          </label>
        )}
      </ConfirmModal>
    </>
  );
}
