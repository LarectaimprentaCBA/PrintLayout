import { useEffect, useRef, useState } from 'react';
import LabelTextPanel from './LabelTextPanel.jsx';
import {
  totalCells,
  hasCuts,
  cutsForPage,
  findCellPageInfo,
  cellsHomogeneous,
  fixedPageCount,
  cellSizeSummary,
  formatMm,
} from '../lib/templates.js';
import { readImageFiles } from '../lib/images.js';
import { isTagSheet, tagSheetInfo, normTagHole, tagBackLayout } from '../lib/tagSheets.js';
import { isStickerSheet } from '../lib/stickerSheets.js';
import {
  normPerforations, newPerfLine, perfBounds, orientLine, lineLength, describeLine,
  setLineLength, setLineStart, rotateLine90, duplicateLine,
} from '../lib/perforations.js';
import SidebarImageItem from './SidebarImageItem.jsx';
import { contourCoverConflicts } from '../lib/contour/colorBleed.js';
import { clampLinearBleedMm, LINEAR_BLEED_STEP_MM, LINEAR_BLEED_MAX_MM } from '../lib/linearBleed.js';
import { linearCutIgnores } from '../lib/cutRegen.js';

// Tolerancia de simplificación del contorno (mm). Normaliza valores viejos del
// Chaikin (escala 0–3) que quedarían fuera de la escala nueva 0–0.5 → default 0.12.
const SIMPLIFY_MAX_MM = 0.5;
function normSimplifyMm(v) {
  return (typeof v === 'number' && v >= 0 && v <= SIMPLIFY_MAX_MM) ? v : 0.12;
}

// Input mm inline para Properties: edita un valor numerico, valida en blur o
// Enter. No emite mientras escribis para no regenerar cortes en cada tecla.
function NumberMmInput({ value, onChange, title, disabled = false }) {
  const [text, setText] = useState(String(value ?? 0));
  useEffect(() => { setText(String(value ?? 0)); }, [value]);
  const commit = () => {
    const n = parseFloat(String(text).replace(',', '.'));
    if (!Number.isFinite(n) || n < 0) {
      setText(String(value ?? 0));
      return;
    }
    const clamped = Math.min(50, Math.max(0, n));
    if (Math.abs(clamped - (value ?? 0)) > 1e-6) onChange?.(clamped);
    else setText(String(value ?? 0));
  };
  return (
    <span className="inline-flex items-center gap-1" title={title}>
      <input
        type="text"
        inputMode="decimal"
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
          if (e.key === 'Escape') { setText(String(value ?? 0)); e.currentTarget.blur(); }
        }}
        className="w-12 rounded border border-ink-700 bg-ink-800 px-1.5 py-0.5 text-right text-xs text-ink-100 outline-none focus:border-accent-500 disabled:cursor-not-allowed"
      />
      <span className="text-[10px] text-ink-500">mm</span>
    </span>
  );
}

// Input entero >= 1 con state local + commit en blur/Enter. Soluciona el
// problema clasico de inputs controlados type="number": si el usuario borra
// todo para retipear, parseInt('')=NaN y el input "salta" al valor previo.
function IntInput({ value, onChange, min = 1 }) {
  const [text, setText] = useState(String(value ?? min));
  useEffect(() => { setText(String(value ?? min)); }, [value, min]);
  const commit = () => {
    const n = parseInt(text, 10);
    if (!Number.isFinite(n) || n < min) {
      setText(String(value ?? min));
      return;
    }
    if (n !== value) onChange?.(n);
    else setText(String(value ?? min));
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      value={text}
      onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, ''))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
        if (e.key === 'Escape') { setText(String(value ?? min)); e.currentTarget.blur(); }
      }}
      className="w-10 rounded border border-ink-700 bg-ink-800 px-1 py-0.5 text-center text-xs text-ink-100 outline-none focus:border-accent-500"
    />
  );
}

export default function PropertiesSidebar({
  template,
  images,
  assignments,
  imageMap,
  selectedCell,
  viewingFace,
  canShare,
  sharing,
  minPages,
  onChangeMinPages,
  onShare,
  onEditMargin,
  onSetCutId,
  onSetConQr,
  dobbleBusy = false,
  onReposeDobble,
  onChangeDobbleColor,
  onSetDobbleImage,
  onClearDobbleImage,
  onSetDobbleCaja,
  onClearDobbleCaja,
  onPublishMazo,
  onChangeWhiteBorder,
  onChangeBorderLine,
  onChangeBorderColor,
  onToggleDoubleSided,
  onSetTagHole,
  perfSel = null,
  onSelectPerf,
  onSetPerforations,
  onChangeLinearBleed,
  onSetTagBackLayout,
  labelTextPanel = null,
  onUpdateTemporal,
  onRestorePdfCut,
  currentPage,
  onEditStickerCuts,
  onPasteImage,
  onApplyContour,
  contourDirty = false,
  contourComputing = false,
  onSaveTemporal,
  onRenameTemplate,
  onAdaptSheet,
  onSetCategoria,
  categoriasList = [],
  onAddImages,
  onImportPdfImages,
  extractingPdf,
  onRemoveImage,
  onClearCell,
  onClearAll,
  onAddImageToCell,
  onFillAll,
  onAutoZoom,
  onRotate,
  onEditImage,
  onCropImage,
  onDownloadImage,
  onCycleFit,
  onSelectImage,
  onResetWork,
  hasPersistedWork,
  layoutFitMode = 'contain',
  onFitWholeSheet,
  onResetFocalPoint,
  onSetImageFrame,
}) {
  // Mostrar control "Hojas" solo en plantillas legacy con celdas homogeneas:
  // ahi tiene sentido pedir N hojas iguales para posar a mano.
  const showHojasControl =
    !!template
    && fixedPageCount(template) === null
    && cellsHomogeneous(template)
    && typeof onChangeMinPages === 'function';
  // Corte lineal (guillotina): el corte son líneas de lado a lado y no usa
  // margen, forma, radio ni agujero (ver lib/cutRegen.js). Esos controles se
  // ven apagados con una nota: antes se veían activos y no hacían nada (M9.9).
  const conLineal = linearCutIgnores(template);
  const multiInputRef = useRef(null);
  const singleInputRef = useRef(null);
  const dobbleImgInputRef = useRef(null);
  const dobbleCajaInputRef = useRef(null);
  const [dragKind, setDragKind] = useState(null); // 'pdf' | 'image' | null
  const dragCounterRef = useRef(0);

  const usageById = new Map();
  if (assignments) {
    for (const id of assignments) {
      if (!id) continue;
      usageById.set(id, (usageById.get(id) ?? 0) + 1);
    }
  }

  const isPdf = (f) =>
    (f?.type || '').toLowerCase() === 'application/pdf'
    || /\.pdf$/i.test(f?.name || '');

  const isImg = (f) =>
    /^image\/(jpe?g|png|heic|heif)$/i.test(f?.type || '')
    || /\.(jpe?g|png|heic|heif)$/i.test(f?.name || '');

  // Un solo botón "Cargar": acepta imágenes Y PDF sin que el usuario tenga que
  // elegir el tipo. Cada archivo se manda a donde corresponde (imágenes se
  // agregan directo; PDF va al extractor de imágenes embebidas). Mismo criterio
  // que el drag&drop.
  const handleCombinedPick = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const imgs = files.filter(isImg);
    const pdfs = files.filter(isPdf);
    // La pestaña que las pidió: leer tarda, y si mientras tanto se cambia de
    // pestaña no tienen que caer en la otra (App las descarta con aviso).
    const tplId = template?.id;
    if (imgs.length) {
      const loaded = await readImageFiles(imgs);
      if (loaded.length) onAddImages?.(loaded, { tplId });
    }
    if (pdfs.length) onImportPdfImages?.(pdfs);
  };

  const handleDragEnter = (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragCounterRef.current += 1;
    // Sin acceso a los files hasta el drop. Asumimos generico hasta entonces.
    setDragKind('any');
  };

  const handleDragOver = (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) setDragKind(null);
  };

  const handleDrop = async (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    dragCounterRef.current = 0;
    setDragKind(null);
    const files = Array.from(e.dataTransfer.files);
    const pdfs = files.filter(isPdf);
    if (pdfs.length) {
      onImportPdfImages?.(pdfs);
      return;
    }
    const imgs = files.filter(isImg);
    if (imgs.length === 0) return;
    const tplId = template?.id;
    const loaded = await readImageFiles(imgs);
    if (loaded.length > 0) onAddImages?.(loaded, { tplId });
  };

  // Imagen de fondo de carta (Dobble): la leemos a dataUrl embebido y la
  // mandamos al renderer compartido (estilo.fondoImagen).
  const handleDobbleImagePick = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => onSetDobbleImage?.(reader.result);
    reader.readAsDataURL(file);
  };

  // Imagen de caja (Dobble): cubre toda la celda 'caja' del troquel de la caja.
  const handleDobbleCajaPick = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => onSetDobbleCaja?.(reader.result);
    reader.readAsDataURL(file);
  };

  const handleSinglePick = async (e) => {
    const files = e.target.files;
    if (!files || files.length === 0 || selectedCell === null) return;
    const tplId = template?.id;
    const loaded = await readImageFiles(files);
    if (loaded.length > 0) {
      onAddImageToCell?.(selectedCell, loaded[0], { tplId });
    }
    e.target.value = '';
  };

  const selectedImgId = selectedCell !== null ? assignments?.[selectedCell] : null;
  const selectedImg = selectedImgId ? imageMap?.get(selectedImgId) : null;

  return (
    <aside
      className={`relative flex w-72 shrink-0 flex-col border-l border-ink-700 bg-ink-900 ${
        dragKind ? 'ring-2 ring-accent-500/60' : ''
      }`}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={multiInputRef}
        type="file"
        accept="image/jpeg,image/png,image/jpg,image/heic,image/heif,.heic,.heif,application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={handleCombinedPick}
      />
      <input
        ref={singleInputRef}
        type="file"
        accept="image/jpeg,image/png,image/jpg,image/heic,image/heif,.heic,.heif"
        className="hidden"
        onChange={handleSinglePick}
      />

      {isStickerSheet(template) && (
        <div className="border-b border-ink-700 px-3 py-2.5" data-panel="stickers">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-300">PDF del cliente</h2>
          <p className="mt-1.5 text-xs text-ink-400">
            {template.stickers.pageCount} {template.stickers.pageCount === 1 ? 'hoja' : 'hojas'} de{' '}
            {Math.round(template.stickers.artWmm)} × {Math.round(template.stickers.artHmm)} mm, a tamaño exacto y
            centradas en el papel.
          </p>
          <ul className="mt-2 space-y-0.5 text-xs">
            {(template.cortesPorPagina || []).map((c, i) => (
              <li
                key={i}
                className={`flex justify-between rounded px-1.5 py-0.5 ${i === (currentPage ?? 0) ? 'bg-ink-800 text-ink-100' : 'text-ink-300'}`}
              >
                <span>Hoja {i + 1}</span>
                <span className={c.length ? 'text-accent-400' : 'text-ink-500'}>
                  {c.length ? `${c.length} ${c.length === 1 ? 'corte' : 'cortes'}` : 'sin corte'}
                </span>
              </li>
            ))}
          </ul>
          {onEditStickerCuts && (
            <button
              type="button"
              onClick={onEditStickerCuts}
              className="mt-2.5 w-full rounded border border-accent-500/40 bg-accent-500/10 px-2 py-1.5 text-[11px] font-medium text-accent-200 hover:bg-accent-500/20"
            >
              Cambiar papel o cortes…
            </button>
          )}
        </div>
      )}
      {!isStickerSheet(template) && (<>
      <div className="flex items-center justify-between border-b border-ink-700 px-3 py-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-300">
          {isTagSheet(template) ? 'Logo del cliente' : `Imágenes (${images?.length ?? 0})`}
        </h2>
        <div className="flex gap-1">
          <button
            disabled={!template || extractingPdf}
            onClick={() => multiInputRef.current?.click()}
            title={isTagSheet(template)
              ? 'Elegí el logo: se pone solo en todos los tags del dorso'
              : 'Cargar imágenes (JPG, PNG, HEIC) o PDF'}
            data-accion="cargar-imagenes"
            className="rounded bg-accent-600 px-2 py-1 text-xs font-medium text-white hover:bg-accent-500 disabled:opacity-40"
          >
            {extractingPdf
              ? 'Extrayendo…'
              : isTagSheet(template)
                ? (images?.length ? 'Cambiar logo' : '+ Cargar logo')
                : '+ Cargar'}
          </button>
          {onPasteImage && template && (
            <button
              type="button"
              data-accion="pegar-imagen"
              onClick={onPasteImage}
              title="Pegar la imagen copiada (Ctrl+V): reemplaza la del casillero elegido o, si no hay ninguno elegido, va al primero libre"
              className="rounded border border-accent-500/50 bg-accent-500/10 px-2 py-1 text-[11px] text-accent-200 hover:bg-accent-500/20"
            >
              Pegar
            </button>
          )}
          {images && images.length > 0 && (
            <button
              onClick={() => {
                if (confirm('¿Vaciar el layout y quitar todas las imágenes?')) onClearAll?.();
              }}
              className="rounded border border-ink-700 px-2 py-1 text-[11px] text-ink-300 hover:bg-ink-800"
            >
              Vaciar
            </button>
          )}
        </div>
      </div>

      {dragKind && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-accent-500/10">
          <div className="rounded border border-accent-500/60 bg-ink-950/80 px-3 py-2 text-xs text-accent-200">
            Soltá archivos para agregar
            <div className="mt-0.5 text-[10px] text-ink-400">
              PDF → extraer imágenes · JPG/PNG → cargar
            </div>
          </div>
        </div>
      )}

      <div className="shrink-0 max-h-[40vh] overflow-y-auto p-2">
        {!template ? (
          <p className="px-2 py-3 text-xs text-ink-400">
            Seleccioná una plantilla primero.
          </p>
        ) : (!images || images.length === 0) && isTagSheet(template) ? (
          <p className="px-2 py-3 text-xs text-ink-400">
            Hacé clic en <b>+ Cargar logo</b> (o arrastrá el archivo acá). Se pone solo en
            los {template.celdasDorso?.length ?? 0} tags del dorso, entero y centrado.
          </p>
        ) : !images || images.length === 0 ? (
          <p className="px-2 py-3 text-xs text-ink-400">
            Hacé clic en <b>+ Cargar</b> para subir imágenes (JPG, PNG, HEIC) o un PDF.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {images.map((img) => (
              <SidebarImageItem
                key={img.id}
                image={img}
                used={usageById.get(img.id) ?? 0}
                totalCells={assignments?.length ?? 0}
                isSelected={selectedImgId === img.id}
                onSelect={onSelectImage}
                onRemove={onRemoveImage}
                onFillAll={onFillAll}
                onAutoZoom={onAutoZoom}
                onRotate={onRotate}
                onEditImage={onEditImage}
                onCropImage={onCropImage}
                onDownloadImage={onDownloadImage}
                onCycleFit={onCycleFit}
              />
            ))}
          </ul>
        )}
      </div>
      </>)}

      <div className="shrink-0 border-t border-ink-700 px-3 py-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-300">
          {selectedCell !== null
            ? `Celda seleccionada${
                template?.doubleSided ? ` · ${viewingFace === 'back' ? 'dorso' : 'frente'}` : ''
              }`
            : 'Plantilla'}
        </h2>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3 text-xs">
        {selectedCell !== null && template ? (
          <div className="space-y-2">
            <div className="text-ink-300">
              {(() => {
                const info = findCellPageInfo(template, selectedCell, viewingFace);
                return (
                  <>
                    Celda <span className="text-ink-100">{info.localIdx + 1}</span> de {info.pageSize}
                    <span className="ml-2 text-ink-500">· hoja {info.page + 1}</span>
                  </>
                );
              })()}
            </div>
            {selectedImg ? (
              <>
                <div className="truncate text-ink-200" title={selectedImg.name}>
                  {selectedImg.name}
                </div>
                <div className="flex gap-1.5">
                  <button
                    onClick={() => singleInputRef.current?.click()}
                    className="flex-1 rounded border border-ink-700 px-2 py-1 text-[11px] text-ink-200 hover:bg-ink-800"
                  >
                    Reemplazar
                  </button>
                  <button
                    onClick={() => onClearCell?.(selectedCell)}
                    className="flex-1 rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/10"
                  >
                    Quitar
                  </button>
                </div>
                {(selectedImg.fitOverride ?? layoutFitMode) === 'cover'
                  && typeof onResetFocalPoint === 'function' && (
                  <div className="rounded border border-ink-700 bg-ink-800/40 px-2 py-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-ink-300">
                        Encuadre
                        <span className="ml-1 text-[10px] text-ink-500">
                          {selectedImg.focalPoint ? '(manual)' : '(auto)'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => onResetFocalPoint(selectedImg.id)}
                        disabled={!selectedImg.focalPoint}
                        title="Volver al encuadre automático (caras o centro)"
                        className="rounded border border-ink-700 px-2 py-0.5 text-[11px] text-ink-200 hover:bg-ink-800 disabled:opacity-40 disabled:hover:bg-transparent"
                      >
                        Centrar / Auto
                      </button>
                    </div>
                    <p className="mt-1 text-[10px] leading-snug text-ink-500">
                      Arrastrá la foto en la hoja para subirla/bajarla dentro de la celda.
                    </p>
                  </div>
                )}
                {typeof onSetImageFrame === 'function' && !template.dobble && (
                  <div className="rounded border border-ink-700 bg-ink-800/40 px-2 py-1.5">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-ink-300">
                        Marco de esta foto
                        <span className="ml-1 text-[10px] text-ink-500">
                          {selectedImg.frame ? '(propio)' : '(hoja)'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => onSetImageFrame(selectedImg.id, null)}
                        disabled={!selectedImg.frame}
                        title="Volver al marco de la hoja (heredar)"
                        className="rounded border border-ink-700 px-2 py-0.5 text-[11px] text-ink-200 hover:bg-ink-800 disabled:opacity-40 disabled:hover:bg-transparent"
                      >
                        Usar el de la hoja
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-ink-400">Borde blanco</span>
                      <NumberMmInput
                        value={selectedImg.frame?.whiteBorderMm ?? template.cellWhiteBorderMm ?? 0}
                        onChange={(v) => onSetImageFrame(selectedImg.id, { ...selectedImg.frame, whiteBorderMm: v })}
                        title="Marco blanco solo para ESTA foto. El corte no cambia; la foto se achica hacia adentro. 0 = sin borde."
                      />
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-ink-400">Línea de marco</span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          value={selectedImg.frame?.color ?? template.cellBorderColor ?? '#000000'}
                          onChange={(e) => onSetImageFrame(selectedImg.id, { ...selectedImg.frame, color: e.target.value })}
                          title="Color de la línea del marco (solo esta foto)"
                          className="h-5 w-6 cursor-pointer rounded border border-ink-700 bg-ink-800 p-0"
                        />
                        <NumberMmInput
                          value={selectedImg.frame?.lineMm ?? template.cellBorderLineMm ?? 0}
                          onChange={(v) => onSetImageFrame(selectedImg.id, { ...selectedImg.frame, lineMm: v })}
                          title="Grosor de la línea (mm) solo para esta foto. 0 = sin línea."
                        />
                      </div>
                    </div>
                  </div>
                )}
                {template.cutShape === 'contour' && onUpdateTemporal && (
                  <ContourImageOverride
                    template={template}
                    imgId={selectedImg.id}
                    onUpdate={onUpdateTemporal}
                    onApply={onApplyContour}
                    dirty={contourDirty}
                    computing={contourComputing}
                  />
                )}
              </>
            ) : (
              <button
                onClick={() => singleInputRef.current?.click()}
                className="w-full rounded bg-accent-600 px-2 py-1.5 text-xs font-medium text-white hover:bg-accent-500"
              >
                Agregar imagen aquí
              </button>
            )}
          </div>
        ) : !template ? (
          <p className="text-ink-400">Ninguna plantilla seleccionada.</p>
        ) : (
          <dl className="space-y-1.5 text-ink-300">
            <div>
              <dt className="text-ink-400 mb-1">Nombre</dt>
              <dd>
                {onRenameTemplate ? (
                  <input
                    defaultValue={template.name}
                    key={template.id + template.name}
                    onBlur={(e) => onRenameTemplate(template, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.target.blur();
                      if (e.key === 'Escape') {
                        e.target.value = template.name;
                        e.target.blur();
                      }
                    }}
                    className="w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100 outline-none focus:border-accent-500"
                  />
                ) : (
                  <span className="text-ink-100">{template.name}</span>
                )}
              </dd>
            </div>
            {!template.temporal && (
              <div>
                <dt className="text-ink-400 mb-1">Carpeta</dt>
                <dd>
                  {onSetCategoria ? (
                    <>
                      <input
                        list="properties-categorias"
                        defaultValue={template.categoria || ''}
                        key={template.id + (template.categoria || '')}
                        placeholder="Sin carpeta"
                        onBlur={(e) => onSetCategoria(template, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.target.blur();
                          if (e.key === 'Escape') {
                            e.target.value = template.categoria || '';
                            e.target.blur();
                          }
                        }}
                        className="w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100 outline-none focus:border-accent-500"
                      />
                      <datalist id="properties-categorias">
                        {categoriasList.map((c) => (
                          <option key={c} value={c} />
                        ))}
                      </datalist>
                    </>
                  ) : (
                    <span className="text-ink-100">{template.categoria || '—'}</span>
                  )}
                </dd>
              </div>
            )}
            <p className="text-[11px] leading-snug text-ink-400" data-resumen="hoja">{resumenHoja(template)}</p>
            {showHojasControl && (
              <div className="flex items-center justify-between">
                <dt className="text-ink-400">Hojas</dt>
                <dd className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onChangeMinPages(Math.max(1, (minPages ?? 1) - 1))}
                    disabled={(minPages ?? 1) <= 1}
                    title="Quitar una hoja (solo se quitan vacías)"
                    className="rounded border border-ink-700 px-1.5 py-0.5 text-xs text-ink-200 hover:bg-ink-800 disabled:opacity-40"
                  >
                    −
                  </button>
                  <IntInput
                    value={minPages ?? 1}
                    onChange={onChangeMinPages}
                    min={1}
                  />
                  <button
                    type="button"
                    onClick={() => onChangeMinPages((minPages ?? 1) + 1)}
                    title="Agregar una hoja para posar a mano"
                    className="rounded border border-ink-700 px-1.5 py-0.5 text-xs text-ink-200 hover:bg-ink-800"
                  >
                    +
                  </button>
                </dd>
              </div>
            )}
            <div className={isStickerSheet(template) ? 'hidden' : 'flex items-center justify-between'}>
              <dt className="text-ink-400">Doble faz</dt>
              <dd className="flex items-center gap-2">
                <span className={template.doubleSided ? 'text-accent-400' : 'text-ink-500'}>
                  {template.doubleSided ? 'Sí' : 'No'}
                </span>
                {onToggleDoubleSided && !template.pages && !template.dobble && (
                  <button
                    type="button"
                    onClick={onToggleDoubleSided}
                    title={template.doubleSided
                      ? 'Quitar el dorso de esta plantilla'
                      : 'Agregar un dorso (reverso) a esta plantilla'}
                    className="rounded border border-ink-700 bg-ink-800 px-2 py-0.5 text-[10px] text-ink-100 hover:bg-ink-700"
                  >
                    {template.doubleSided ? 'Quitar' : 'Agregar'}
                  </button>
                )}
              </dd>
            </div>
            {template.dobble && (
              <div className="mt-1 space-y-2 rounded border border-accent-500/30 bg-accent-500/5 px-2 py-2">
                <input
                  ref={dobbleImgInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/jpg,image/webp"
                  className="hidden"
                  onChange={handleDobbleImagePick}
                />
                <input
                  ref={dobbleCajaInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/jpg,image/webp"
                  className="hidden"
                  onChange={handleDobbleCajaPick}
                />
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-accent-200">Mazo Dobble</span>
                  <span className="text-[11px] text-ink-300">carta ⌀ {template.dobble.diametroMM} mm</span>
                </div>
                <div className="text-[10px] leading-snug text-ink-500">
                  n{template.dobble.n ?? '?'} · {template.dobble.cartas ?? '?'} cartas · sangrado{' '}
                  {template.dobble.bleedMM} mm · {template.dobble.cellsPerPage ?? '?'}/hoja
                  {template.dobble.doubleSided ? ' · doble faz' : ''}
                  <div>El tamaño lo define la plantilla.</div>
                </div>

                {/* Fondo de carta (color + imagen). Persiste con la plantilla. */}
                <div className="space-y-1.5 border-t border-accent-500/20 pt-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">
                    Fondo de carta
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-ink-400">Color</span>
                    <input
                      type="color"
                      value={template.dobbleFondo?.color || '#ffffff'}
                      disabled={dobbleBusy}
                      onChange={(e) => onChangeDobbleColor?.(e.target.value)}
                      title="Color de fondo de la carta (detrás de los símbolos)"
                      className="h-5 w-8 cursor-pointer rounded border border-ink-700 bg-ink-800 p-0 disabled:opacity-40"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={dobbleBusy}
                      onClick={() => dobbleImgInputRef.current?.click()}
                      className="flex-1 rounded border border-ink-700 px-2 py-1 text-[11px] text-ink-200 hover:bg-ink-800 disabled:opacity-40"
                    >
                      {template.dobbleFondo?.imagen ? 'Cambiar imagen…' : 'Imagen de fondo…'}
                    </button>
                    {template.dobbleFondo?.imagen && (
                      <button
                        type="button"
                        disabled={dobbleBusy}
                        onClick={() => onClearDobbleImage?.()}
                        title="Quitar la imagen de fondo"
                        className="rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                  {template.dobbleFondo?.imagen && (
                    <div className="text-[10px] text-ink-500">
                      Imagen recortada al círculo de la carta (con sangrado), detrás de los símbolos.
                    </div>
                  )}
                </div>

                {/* Caja: una imagen que cubre TODA la celda de la caja. Persiste
                    con la plantilla (template.cajaFondo). */}
                <div className="space-y-1.5 border-t border-accent-500/20 pt-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">
                    Caja
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={dobbleBusy}
                      onClick={() => dobbleCajaInputRef.current?.click()}
                      className="flex-1 rounded border border-ink-700 px-2 py-1 text-[11px] text-ink-200 hover:bg-ink-800 disabled:opacity-40"
                    >
                      {template.cajaFondo?.imagen ? 'Cambiar caja…' : 'Subir caja completa'}
                    </button>
                    {template.cajaFondo?.imagen && (
                      <button
                        type="button"
                        disabled={dobbleBusy}
                        onClick={() => onClearDobbleCaja?.()}
                        title="Quitar la imagen de la caja"
                        className="rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                  <div className="text-[10px] text-ink-500">
                    {template.cajaFondo?.imagen
                      ? 'La imagen cubre toda la caja. El corte/hendido lo hace el plotter (QR).'
                      : 'Imagen que cubre toda la celda de la caja (cover).'}
                  </div>
                </div>

                {onReposeDobble && (
                  <button
                    type="button"
                    disabled={dobbleBusy}
                    onClick={onReposeDobble}
                    title="Posar este mismo mazo sobre otra plantilla (cambia tamaño/hoja)"
                    className="w-full rounded border border-accent-500/40 bg-accent-500/10 px-2 py-1 text-[11px] font-medium text-accent-200 hover:bg-accent-500/20 disabled:opacity-40"
                  >
                    Cambiar plantilla…
                  </button>
                )}
                {onPublishMazo && (
                  <button
                    type="button"
                    disabled={dobbleBusy}
                    onClick={onPublishMazo}
                    title="Deja el mazo listo en la web: guarda el PDF, registra el mazo y publica la ficha en el catálogo."
                    className="w-full rounded border border-t border-accent-500/50 bg-accent-600 px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-accent-500 disabled:opacity-40"
                  >
                    Guardar y publicar mazo
                  </button>
                )}
                {dobbleBusy && (
                  <div className="text-[10px] text-ink-500">Regenerando cartas…</div>
                )}
              </div>
            )}
            <PanelSection id="corte" title="Corte" summary={resumenCorte(template)} defaultOpen>
            <div className="flex justify-between">
              <dt className="text-ink-400">Cortes</dt>
              <dd>
                {isStickerSheet(template) ? (
                  <span className={cutsForPage(template, currentPage ?? 0).length ? 'text-accent-400' : 'text-ink-500'}>
                    {cutsForPage(template, currentPage ?? 0).length
                      ? `${cutsForPage(template, currentPage ?? 0).length} en esta hoja`
                      : 'esta hoja no se corta'}
                  </span>
                ) : hasCuts(template) ? (
                  <span className="text-accent-400">
                    {template.cortes.length} {template.cortes.length === 1 ? 'línea de corte' : 'líneas de corte'}
                  </span>
                ) : (
                  <span className="text-ink-500">sin corte</span>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-ink-400">Margen marcas</dt>
              <dd className="flex items-center gap-2">
                {/* Stickers y rótulos: las marcas están donde las dibujó la plancha. */}
                {isStickerSheet(template) || template.rotulos ? (
                  <span>{template.markMarginMm ?? 10} mm</span>
                ) : template.temporal && onUpdateTemporal ? (
                  <NumberMmInput
                    value={template.markMarginMm ?? 0}
                    onChange={(v) => onUpdateTemporal({ markMarginMm: v })}
                    title="Distancia desde el borde de la hoja a las marcas L. 0 = sin marcas (no se puede cortar)."
                  />
                ) : (
                  <>
                    <span>{template.markMarginMm ?? 10} mm</span>
                    {onEditMargin && (
                      <button
                        onClick={onEditMargin}
                        className="rounded border border-ink-700 px-1.5 py-0.5 text-[10px] text-ink-300 hover:bg-ink-800"
                      >
                        Editar
                      </button>
                    )}
                  </>
                )}
              </dd>
            </div>
            {template.corteDelPdf && onRestorePdfCut && (
              <div className="space-y-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1.5">
                <div className="text-[10px] text-amber-200">El corte ya no es el del PDF (quedó guardado).</div>
                <button
                  type="button"
                  onClick={onRestorePdfCut}
                  className="w-full rounded border border-amber-500/60 px-1.5 py-0.5 text-[10px] text-amber-100 hover:bg-amber-500/20"
                >
                  Volver al corte del PDF
                </button>
              </div>
            )}
            {template.temporal && onUpdateTemporal && !template.dobble && !isTagSheet(template) && !isStickerSheet(template) && !template.rotulos && (
              <>
                {conLineal && (
                  <p className="text-[10px] leading-snug text-ink-500" data-nota="corte-lineal">
                    Con corte lineal no se usan margen, forma ni agujero: corta en líneas rectas de lado a lado. Se cambia en las medidas de la grilla.
                  </p>
                )}
                <div className={`flex items-center justify-between ${conLineal ? 'opacity-40' : ''}`}>
                  <dt className="text-ink-400">Margen corte</dt>
                  <dd className="flex items-center gap-2">
                    <NumberMmInput
                      value={template.cutMarginMm ?? 0}
                      onChange={(v) => onUpdateTemporal({ cutMarginMm: v })}
                      disabled={conLineal}
                      title={conLineal ? 'Con corte lineal no se usa.' : 'Cuanto se mete la cuchilla hacia adentro de la celda. 0 = corta justo en el borde.'}
                    />
                  </dd>
                </div>
                <div className={`flex items-center justify-between ${conLineal ? 'opacity-40' : ''}`}>
                  <dt className="text-ink-400">Forma</dt>
                  <dd>
                    <fieldset disabled={conLineal} title={conLineal ? 'Con corte lineal no se usa.' : undefined} className="flex gap-0.5 rounded border border-ink-700 bg-ink-800 p-0.5 disabled:cursor-not-allowed">
                      <button
                        type="button"
                        onClick={() => onUpdateTemporal({ cutShape: 'rect' })}
                        className={`rounded px-2 py-0.5 text-[10px] ${
                          (template.cutShape ?? 'rect') === 'rect'
                            ? 'bg-accent-600 text-white'
                            : 'text-ink-300 hover:bg-ink-700'
                        }`}
                      >
                        Rect
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateTemporal({ cutShape: 'circle' })}
                        className={`rounded px-2 py-0.5 text-[10px] ${
                          template.cutShape === 'circle'
                            ? 'bg-accent-600 text-white'
                            : 'text-ink-300 hover:bg-ink-700'
                        }`}
                      >
                        Círculo
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateTemporal({ cutShape: 'rounded' })}
                        title="Corte rectangular con las puntas redondeadas (elegís el radio abajo)"
                        className={`rounded px-2 py-0.5 text-[10px] ${
                          template.cutShape === 'rounded'
                            ? 'bg-accent-600 text-white'
                            : 'text-ink-300 hover:bg-ink-700'
                        }`}
                      >
                        Redond.
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateTemporal({ cutShape: 'contour' })}
                        title="Corta por el contorno de cada imagen (saca el fondo y sigue la silueta)"
                        className={`rounded px-2 py-0.5 text-[10px] ${
                          template.cutShape === 'contour'
                            ? 'bg-accent-600 text-white'
                            : 'text-ink-300 hover:bg-ink-700'
                        }`}
                      >
                        Contorno
                      </button>
                    </fieldset>
                  </dd>
                </div>
                {template.cutShape === 'rounded' && (
                  <div className={`flex items-center justify-between ${conLineal ? 'opacity-40' : ''}`}>
                    <dt className="text-ink-400">Radio puntas</dt>
                    <dd className="flex items-center gap-1">
                      {/* Se escribe tranquilo y se aplica al salir o con Enter: antes
                          cada tecla regeneraba el corte y al borrar volvía a 3 (no
                          dejaba escribir otro número). */}
                      <NumberMmInput
                        value={template.cornerRadiusMm ?? 3}
                        onChange={(v) => onUpdateTemporal({ cornerRadiusMm: v })}
                        disabled={conLineal}
                        title="Radio de las puntas redondeadas del corte (mm)."
                      />
                    </dd>
                  </div>
                )}
                <TroquelControls template={template} onUpdate={onUpdateTemporal} disabled={conLineal} />
                {template.cutShape === 'contour' && (
                  <ContourControls
                    recortadas={contourCoverConflicts(template, assignments, imageMap, layoutFitMode)}
                    onEnteras={onFitWholeSheet}
                    template={template}
                    onUpdate={onUpdateTemporal}
                    onApply={onApplyContour}
                    dirty={contourDirty}
                    computing={contourComputing}
                  />
                )}
              </>
            )}
            {isTagSheet(template) && onSetTagHole && (
              <TagHoleControls template={template} onChange={onSetTagHole} onSetBackLayout={onSetTagBackLayout} />
            )}
            {onChangeLinearBleed && template.linearCut === true && (template.cutShape ?? 'rect') === 'rect' && hasCuts(template) && (
              <LinearBleedControls template={template} onChange={onChangeLinearBleed} />
            )}
            {onSetPerforations && hasCuts(template) && (
              <PerforationControls template={template} selId={perfSel} onSelect={onSelectPerf} onChange={onSetPerforations} />
            )}
            </PanelSection>
            {hasCuts(template) && (onSetConQr || onSetCutId) && (
              <PanelSection id="qr" title="QR de corte" summary={template.conQr !== false ? (template.cutId || 'automático') : 'no se dibuja'}>
            {hasCuts(template) && onSetConQr && (
              <div className="flex items-center justify-between">
                <dt className="text-ink-400">Dibujar QR</dt>
                <dd>
                  <label
                    className="flex cursor-pointer items-center gap-1.5"
                    title="Prende o apaga el dibujo del QR de corte en la hoja. No modifica la plantilla ni mueve las celdas: sólo se ve/no se ve en pantalla y en la impresión. Apagalo en plantillas donde el QR pisaría."
                  >
                    <input
                      type="checkbox"
                      checked={template.conQr !== false}
                      onChange={(e) => onSetConQr(e.target.checked)}
                      className="accent-accent-600"
                    />
                    <span className="text-xs text-ink-300">
                      {template.conQr !== false ? 'Sí' : 'No'}
                    </span>
                  </label>
                </dd>
              </div>
            )}
            {hasCuts(template) && onSetCutId && (
              <div className="flex items-center justify-between">
                <dt className="text-ink-400">Nombre</dt>
                <dd>
                  <input
                    value={template.cutId ?? ''}
                    onChange={(e) => onSetCutId(e.target.value.replace(/[^A-Za-z0-9_-]/g, ''))}
                    placeholder="autom."
                    title="Texto del QR que se dibuja en la hoja y nombre del .plt. Sólo letras, números, guión y guión bajo."
                    className="w-36 rounded border border-ink-700 bg-ink-800 px-2 py-0.5 text-right text-xs text-ink-100 outline-none focus:border-accent-500"
                  />
                </dd>
              </div>
            )}
              </PanelSection>
            )}
            {(onChangeWhiteBorder || onChangeBorderLine) && !template.dobble && !isStickerSheet(template) && (
              <PanelSection id="marco" title="Marco de las fotos" summary={resumenMarco(template)}>
            {onChangeWhiteBorder && !template.dobble && (
              <div className="flex items-center justify-between">
                <dt className="text-ink-400">Borde blanco</dt>
                <dd>
                  <NumberMmInput
                    value={template.cellWhiteBorderMm ?? 0}
                    onChange={onChangeWhiteBorder}
                    title="Marco blanco parejo alrededor de cada foto. El tamaño del corte NO cambia: la foto se achica hacia adentro. 0 = sin borde."
                  />
                </dd>
              </div>
            )}
            {onChangeBorderLine && !template.dobble && (
              <div className="flex items-center justify-between">
                <dt className="text-ink-400">Línea de marco</dt>
                <dd className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={template.cellBorderColor || '#000000'}
                    onChange={(e) => onChangeBorderColor?.(e.target.value)}
                    title="Color de la línea del marco"
                    className="h-5 w-6 cursor-pointer rounded border border-ink-700 bg-ink-800 p-0"
                  />
                  <NumberMmInput
                    value={template.cellBorderLineMm ?? 0}
                    onChange={onChangeBorderLine}
                    title="Grosor de la línea dibujada en el borde de cada foto/tarjeta (mm). 0 = sin línea."
                  />
                </dd>
              </div>
            )}
              </PanelSection>
            )}
            {labelTextPanel && (
              <PanelSection
                id="texto"
                title="Texto en la etiqueta"
                summary={template.labelText?.on ? 'prendido' : 'apagado'}
                defaultOpen={template.labelText?.on === true}
              >
            {labelTextPanel && <LabelTextPanel template={template} {...labelTextPanel} embedded />}
              </PanelSection>
            )}
            <PanelSection id="medidas" title="Medidas de la hoja" summary={`${Math.round(template.pageWidthMm)} × ${Math.round(template.pageHeightMm)} mm`}>
            <div className="flex items-center justify-between">
              <dt className="text-ink-400">Hoja</dt>
              <dd className="flex items-center gap-1.5">
                <span>{Math.round(template.pageWidthMm)} × {Math.round(template.pageHeightMm)} mm</span>
                {onAdaptSheet && (
                  <button
                    type="button"
                    onClick={onAdaptSheet}
                    title="Adaptar la plantilla a otra hoja (si el proveedor te cambió el tamaño). Crea una copia adaptada."
                    className="rounded border border-ink-700 bg-ink-800 px-1.5 py-0.5 text-[10px] text-ink-200 hover:bg-ink-700"
                  >
                    Adaptar…
                  </button>
                )}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-400">{isTagSheet(template) ? 'Lugares para el logo' : 'Celdas'}</dt>
              <dd>{totalCells(template)}</dd>
            </div>
            <CellSizesRows template={template} />
            </PanelSection>
            {(!template.temporal || template.sourceTemplateId) && (
              <>
                <div className="flex items-center justify-between">
                  <dt className="text-ink-400">Compartida</dt>
                  <dd className={template.sharedAt ? 'text-accent-400' : 'text-ink-500'}>
                    {template.sharedAt ? 'Sí' : 'No'}
                  </dd>
                </div>
                {onShare && (
                  <div className="pt-1">
                    <button
                      onClick={() => onShare(template)}
                      disabled={!canShare || sharing}
                      title={
                        canShare
                          ? template.sharedAt
                            ? 'Subir cambios al repo compartido'
                            : 'Subir al repo compartido (la van a recibir todas las PCs)'
                          : 'Token de sync no configurado en este build'
                      }
                      className="w-full rounded border border-accent-500/40 px-2 py-1 text-[11px] text-accent-300 hover:bg-accent-500/10 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {sharing
                        ? 'Subiendo…'
                        : template.sharedAt
                        ? 'Subir cambios'
                        : 'Compartir'}
                    </button>
                  </div>
                )}
              </>
            )}
            {template.temporal && !template.tabBacked && (
              <div className="space-y-2">
                <div className="rounded border border-amber-500/30 bg-amber-500/5 px-2 py-1.5 text-[11px] text-amber-200">
                  Grilla temporal — vive solo en esta sesión.
                </div>
                {onSaveTemporal && (
                  <button
                    type="button"
                    onClick={() => onSaveTemporal(template)}
                    className="w-full rounded border border-accent-500/40 bg-accent-500/10 px-2 py-1.5 text-[11px] font-medium text-accent-200 hover:bg-accent-500/20"
                  >
                    Guardar plantilla…
                  </button>
                )}
              </div>
            )}
            {/* En tabs derivadas de un template "al vuelo" (grilla, auto,
                cantidad): ofrecer guardar como plantilla permanente. Si la
                tab vino de una plantilla guardada (sourceTemplateId), el
                boton no aparece porque ya existe en el store. */}
            {template.tabBacked && !template.sourceTemplateId && onSaveTemporal && !isStickerSheet(template) && (
              <button
                type="button"
                onClick={() => onSaveTemporal(template)}
                className="w-full rounded border border-accent-500/40 bg-accent-500/10 px-2 py-1.5 text-[11px] font-medium text-accent-200 hover:bg-accent-500/20"
              >
                Guardar como plantilla…
              </button>
            )}
            {onResetWork && hasPersistedWork && (
              <div className="pt-2 mt-2 border-t border-ink-800">
                <button
                  type="button"
                  onClick={() => {
                    if (confirm('¿Empezar de cero en esta plantilla?\n\nSe borran todas las imágenes, asignaciones e historial de deshacer. Esta acción no se puede deshacer.')) {
                      onResetWork();
                    }
                  }}
                  title="Borra todo el trabajo en curso de esta plantilla y arranca limpio. No se puede deshacer."
                  className="w-full rounded border border-red-500/30 px-2 py-1.5 text-[11px] text-red-300 hover:bg-red-500/10"
                >
                  Empezar de cero
                </button>
              </div>
            )}
          </dl>
        )}
      </div>
    </aside>
  );
}

// Corte lineal: "Color hacia afuera". Franja con el color del borde de cada
// pieza, pintada solo por fuera del bloque, para que un corrimiento de la
// impresión no deje filo blanco donde cae la cuchilla. 0 = apagado.
function LinearBleedControls({ template, onChange }) {
  const v = Math.max(0, Number(template.linearBleedMm) || 0);
  const btn = 'h-5 w-5 rounded border border-ink-700 bg-ink-800 leading-none text-ink-200 hover:border-accent-500 disabled:opacity-40';
  return (
    <div className="space-y-1 rounded border border-ink-700 bg-ink-800/40 p-2" data-panel="color-hacia-afuera">
      <div className="flex items-center justify-between">
        <dt className="text-ink-400">Color hacia afuera</dt>
        <dd className="flex items-center gap-1">
          <button type="button" data-color-afuera="menos" className={btn} disabled={v <= 0} onClick={() => onChange(clampLinearBleedMm(v - LINEAR_BLEED_STEP_MM))} title="Menos">−</button>
          <span className="w-14 text-center text-xs text-ink-100" data-color-afuera="valor">{v > 0 ? `${formatMm(v)} mm` : 'no'}</span>
          <button type="button" data-color-afuera="mas" className={btn} disabled={v >= LINEAR_BLEED_MAX_MM} onClick={() => onChange(clampLinearBleedMm(v + LINEAR_BLEED_STEP_MM))} title="Más">+</button>
        </dd>
      </div>
      <p className="text-[10px] leading-snug text-ink-500">
        Estira el color del borde de las piezas hacia afuera del bloque, así si la
        impresión sale corrida no queda filo blanco en los cortes de afuera. Las
        piezas y el corte no cambian.
      </p>
    </div>
  );
}

// Input numérico (mm) para el troquel: acepta decimales y negativos (el
// corrimiento horizontal puede ser a la izquierda), sin el clamp 0–50 de
// NumberMmInput. `min` opcional para los que no pueden ser negativos.
function TroquelNumber({ value, onChange, min = null }) {
  const [text, setText] = useState(String(value ?? 0));
  useEffect(() => { setText(String(value ?? 0)); }, [value]);
  const commit = () => {
    let n = parseFloat(String(text).replace(',', '.'));
    if (!Number.isFinite(n)) { setText(String(value ?? 0)); return; }
    if (min != null && n < min) n = min;
    n = Math.max(-200, Math.min(200, n));
    if (Math.abs(n - (value ?? 0)) > 1e-6) onChange?.(n);
    else setText(String(value ?? 0));
  };
  return (
    <input
      type="text"
      inputMode="decimal"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
      className="w-16 rounded border border-ink-700 bg-ink-900 px-1.5 py-0.5 text-right text-[11px] text-ink-100 outline-none focus:border-accent-500"
    />
  );
}

// Troquel interno (agujero para colgar): un círculo chico dentro de cada pieza,
// con tamaño y posición configurables. Al activarlo/cambiarlo, onUpdate regenera
// los cortes con el agujero PRIMERO y el contorno externo después (por pieza).
// disabled: con corte lineal el agujero no se corta (se ve apagado, no engaña).
function TroquelControls({ template, onUpdate, disabled = false }) {
  const t = template.troquel || {};
  const enabled = t.enabled === true;
  const diameterMm = Number.isFinite(t.diameterMm) ? t.diameterMm : 4;
  const fromTopMm = Number.isFinite(t.fromTopMm) ? t.fromTopMm : 5;
  const dxMm = Number.isFinite(t.dxMm) ? t.dxMm : 0;

  const patch = (extra) => onUpdate({
    troquel: { enabled, diameterMm, fromTopMm, dxMm, ...extra },
  });

  return (
    <fieldset
      disabled={disabled}
      title={disabled ? 'Con corte lineal no se usa.' : undefined}
      className={`space-y-2 rounded border border-ink-700 bg-ink-800/40 p-2 ${disabled ? 'opacity-40' : ''}`}
    >
      <label className="flex items-center justify-between gap-2">
        <span className="text-ink-300">Troquel interno (agujero)</span>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => patch({ enabled: e.target.checked })}
          className="h-3.5 w-3.5 accent-accent-500"
        />
      </label>
      {enabled && !disabled && (
        <>
          <div className="flex items-center justify-between">
            <span className="text-ink-400">Diámetro (mm)</span>
            <TroquelNumber value={diameterMm} min={0} onChange={(v) => patch({ diameterMm: Math.max(0, v) })} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-ink-400" title={template.cutShape === 'contour' ? 'Distancia desde el punto más alto de la figura hasta el centro del agujero' : 'Distancia desde el borde de arriba de la pieza hasta el centro del agujero'}>Desde arriba (mm)</span>
            <TroquelNumber value={fromTopMm} min={0} onChange={(v) => patch({ fromTopMm: Math.max(0, v) })} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-ink-400" title="Corrimiento horizontal desde el centro. 0 = centrado; + hacia la derecha, − hacia la izquierda">Horizontal (mm)</span>
            <TroquelNumber value={dxMm} onChange={(v) => patch({ dxMm: v })} />
          </div>
          <p className="text-[10px] leading-snug text-ink-500">
            El plotter corta primero el agujero y después el contorno de cada pieza. Se ve en rojo en la vista previa.
          </p>
        </>
      )}
    </fieldset>
  );
}

// Troquelado: líneas de puntos (un tramo cortado, un tramo sin cortar) para
// arrancar a mano. Se agregan las que hagan falta; cada una se mueve y se
// alarga arrastrándola en la hoja, o con las medidas de acá.
function PerforationControls({ template, selId, onSelect, onChange }) {
  const p = normPerforations(template.perforaciones);
  const zona = perfBounds(template);
  const W = template.pageWidthMm;
  const H = template.pageHeightMm;
  const poner = (linea) => onChange({ ...p, lineas: p.lineas.map((l) => (l.id === linea.id ? linea : l)) });
  const agregar = () => {
    const nueva = newPerfLine(template);
    onChange({ ...p, lineas: [...p.lineas, nueva] });
    onSelect?.(nueva.id);
  };
  const btn = 'rounded border border-ink-700 bg-ink-800 px-1.5 py-0.5 text-[10px] text-ink-200 hover:border-accent-500 hover:text-white';
  return (
    <div className="space-y-2 rounded border border-ink-700 bg-ink-800/40 p-2" data-panel="troquelado">
      <div className="flex items-center justify-between gap-2">
        <span className="text-ink-300" title="Línea de puntos para arrancar a mano">Troquelado</span>
        <button type="button" data-accion="agregar-troquelado" onClick={agregar} className={`${btn} whitespace-nowrap`}>+ Agregar línea</button>
      </div>
      {p.lineas.length === 0 ? (
        <p className="text-[10px] leading-snug text-ink-500">
          Para que una parte se pueda arrancar a mano: el plotter corta de a puntos en vez de corrido.
        </p>
      ) : (
        <>
          <CStepNum label="Cortado" title="Largo de cada tramo que el plotter corta" value={p.corteMm} step={0.5} min={0.5} max={50} onChange={(v) => onChange({ ...p, corteMm: v })} />
          <CStepNum label="Sin cortar" title="Largo de cada tramo que queda sin cortar (lo que sostiene el papel)" value={p.puenteMm} step={0.5} min={0.5} max={50} onChange={(v) => onChange({ ...p, puenteMm: v })} />
          <div className="space-y-1">
            {p.lineas.map((raw, i) => {
              const l = orientLine(raw);
              const sel = raw.id === selId;
              return (
                <div key={raw.id} data-linea-troquelado={i + 1} className={`rounded border ${sel ? 'border-accent-500 bg-ink-900/60' : 'border-ink-700'} p-1.5`}>
                  <button type="button" onClick={() => onSelect?.(sel ? null : raw.id)} className="flex w-full items-center justify-between gap-2 text-left">
                    <span className={sel ? 'text-white' : 'text-ink-300'}>Línea {i + 1}</span>
                    <span className="text-[10px] text-ink-500">{describeLine(l)}</span>
                  </button>
                  {sel && (
                    <div className="mt-1.5 space-y-1.5">
                      <CStepNum label="Largo" value={Math.round(lineLength(l) * 10) / 10} step={1} min={1} max={2000} onChange={(v) => poner(setLineLength(l, v, zona))} />
                      <CStepNum label="Desde la izq." title="Distancia desde el borde izquierdo de la hoja" value={l.x1} step={0.5} min={0} max={W} onChange={(v) => poner(setLineStart(l, v, l.y1, zona))} />
                      <CStepNum label="Desde arriba" title="Distancia desde el borde de arriba de la hoja" value={l.y1} step={0.5} min={0} max={H} onChange={(v) => poner(setLineStart(l, l.x1, v, zona))} />
                      <div className="flex flex-wrap gap-1">
                        <button type="button" data-accion="girar-troquelado" className={btn} title="Pasa de vertical a horizontal (o al revés)" onClick={() => poner(rotateLine90(l, zona))}>Girar</button>
                        <button type="button" data-accion="duplicar-troquelado" className={btn} title="Otra igual, 10 mm al lado" onClick={() => { const c = duplicateLine(l, zona); onChange({ ...p, lineas: [...p.lineas, c] }); onSelect?.(c.id); }}>Duplicar</button>
                        <button type="button" data-accion="borrar-troquelado" className={`${btn} hover:border-red-500`} onClick={() => { onChange({ ...p, lineas: p.lineas.filter((x) => x.id !== raw.id) }); onSelect?.(null); }}>Borrar</button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <p className="text-[10px] leading-snug text-ink-500">
            En la hoja: arrastrá la línea para moverla y sus puntas para alargarla o acortarla. El plotter hace primero el troquelado y después corta las piezas.
          </p>
        </>
      )}
    </div>
  );
}

// Plancha de tags: el agujero se decide por trabajo. Si la plancha lo trae
// dibujado, alcanza con el interruptor; a los tags que no lo traen la app les
// agrega uno redondo (tamaño y posición configurables, como en las grillas).
function TagHoleControls({ template, onChange, onSetBackLayout }) {
  const dorso = tagBackLayout(template);
  const info = tagSheetInfo(template.tags?.cortesBase);
  const h = normTagHole(template.tags?.hole);
  const faltan = info.withoutHole; // tags sin agujero dibujado
  return (
    <div className="space-y-2 rounded border border-accent-500/30 bg-accent-500/5 p-2" data-panel="tags-agujero">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">
        Plancha de tags · {info.pieces} tag{info.pieces === 1 ? '' : 's'}
      </div>
      <label className="flex cursor-pointer items-center justify-between gap-2">
        <span className="text-ink-200">Cortar el agujero</span>
        <input
          type="checkbox"
          name="cortarAgujero"
          checked={h.cut}
          onChange={(e) => onChange({ cut: e.target.checked })}
          className="h-3.5 w-3.5 accent-accent-500"
        />
      </label>
      <p className="text-[10px] leading-snug text-ink-500" data-nota="agujero">
        {info.holes === 0
          ? 'Esta plancha no trae el agujero dibujado: si lo prendés, la app agrega uno en cada tag.'
          : faltan === 0
            ? 'La plancha trae el agujero dibujado en todos los tags.'
            : `${info.withHole} tag${info.withHole === 1 ? ' trae' : 's traen'} el agujero dibujado; a los otros ${faltan} se lo agrega la app.`}
        {h.cut ? ' Se corta primero el agujero y después la silueta.' : ' Ahora se corta solo la silueta.'}
      </p>
      {onSetBackLayout && (
        <div className="border-t border-ink-700 pt-2" data-campo="dorsoTags">
          <div className="mb-1 text-ink-200">El dorso está dibujado</div>
          <div className="flex gap-0.5 rounded border border-ink-700 bg-ink-800 p-0.5">
            {[
              ['same', 'Como el frente', 'Cada dorso está en el mismo lugar que su tag del frente: la app lo da vuelta sola'],
              ['printed', 'Ya espejado', 'El dorso ya está armado tal cual se imprime: la app no lo toca'],
            ].map(([val, lbl, tip]) => (
              <button
                key={val}
                type="button"
                title={tip}
                data-dorso={val}
                onClick={() => { if (dorso !== val) onSetBackLayout(val); }}
                className={`flex-1 rounded px-1.5 py-0.5 text-[10px] ${dorso === val ? 'bg-accent-600 text-white' : 'text-ink-300 hover:bg-ink-700'}`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <p className="mt-1 text-[10px] leading-snug text-ink-500">
            Mirá el dorso con el corte prendido: el texto y el logo tienen que quedar adentro de cada tag. Si quedan corridos, probá la otra opción.
          </p>
        </div>
      )}
      {h.cut && faltan > 0 && (
        <>
          <div className="flex items-center justify-between">
            <span className="text-ink-400">Diámetro (mm)</span>
            <TroquelNumber value={h.diameterMm} min={0} onChange={(v) => onChange({ diameterMm: Math.max(0, v) })} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-ink-400" title="Distancia desde la punta de arriba del tag hasta el centro del agujero">Desde arriba (mm)</span>
            <TroquelNumber value={h.fromTopMm} min={0} onChange={(v) => onChange({ fromTopMm: Math.max(0, v) })} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-ink-400" title="Corrimiento horizontal desde el centro del tag. 0 = centrado; + a la derecha, − a la izquierda">Horizontal (mm)</span>
            <TroquelNumber value={h.dxMm} onChange={(v) => onChange({ dxMm: v })} />
          </div>
        </>
      )}
    </div>
  );
}

// Opciones de "Limitar a la forma" del corte por contorno: contra qué forma del
// casillero se recorta la silueta trazada. 'auto' solo tiene sentido cuando cada
// celda trae su propia forma (medidas múltiples), por eso se muestra aparte.
const CLIP_SHAPES = [
  ['none', 'Ninguna', 'Sin límite: el corte sigue solo la silueta de la imagen'],
  ['rect', 'Rect', 'Recorta contra el rectángulo del casillero'],
  ['circle', 'Círculo', 'Recorta contra el círculo del casillero (plantillas circulares)'],
  ['rounded', 'Redond.', 'Recorta contra el rectángulo de puntas redondeadas'],
];

// "Extender color" y "Borrar línea": los mismos dos controles para la hoja y para
// el contorno propio de una imagen.
function ContourColorFields({ extender, borrar, onExtender, onBorrar }) {
  const mm = (v) => Math.min(10, Math.max(0, Number(v) || 0));
  return (
    <>
      <div data-campo="extenderColor">
        <CStepNum
          label="Extender color"
          title="Pinta alrededor de cada sticker una franja con el color de su propio borde, para que el corte no deje filo blanco. No achica ni mueve el diseño, y el corte no cambia. 0 = apagado. Queda mejor si el borde es de color liso."
          hint="Franja de color alrededor, para que no quede filo blanco. Probá 2."
          value={extender} step={0.5} min={0} max={10}
          onChange={(v) => onExtender(mm(v))}
        />
      </div>
      <div data-campo="borrarBorde">
        <CStepNum
          label="Borrar línea"
          title="Para diseños que traen dibujada la línea por donde se corta: el corte se sigue copiando de esa línea, pero la línea no sale impresa (se tapa con el color que tiene justo adentro; si ahí hay blanco, queda blanco). Poné el grosor de la línea o un poquito más. 0 = apagado. No se aplica a imágenes que salen recortadas por Rellenar, con borde blanco o giradas por el casillero."
          hint="Si el diseño trae dibujada la línea de corte: no sale impresa."
          value={borrar} step={0.1} min={0} max={10}
          onChange={(v) => onBorrar(mm(v))}
        />
      </div>
    </>
  );
}

// Controles de la forma de corte "Contorno": motor + ajustes de hoja + avanzado,
// y override por imagen (default de hoja + ajuste propio de la imagen seleccionada).
function ContourControls({ template, onUpdate, onApply, dirty, computing, recortadas = 0, onEnteras }) {
  const [adv, setAdv] = useState(false);
  // Si las celdas traen forma propia (medidas múltiples), 'auto' es una opción
  // más: cada casillero se recorta con SU forma.
  const perCellShapes = (template.celdas ?? []).some((c) => c.shape);
  const CLIP_OPTS = perCellShapes
    ? [...CLIP_SHAPES.slice(0, 1), ['auto', 'Cada una', 'Recorta cada casillero con su propia forma'], ...CLIP_SHAPES.slice(1)]
    : CLIP_SHAPES;

  const dEngine = template.contourEngine ?? 'potrace';
  const dTol = template.contourTolerance ?? 32;
  const dBleed = template.contourBleedMm ?? 0;
  const dHoles = template.contourIncludeHoles === true;
  const dThr = template.contourThreshold ?? 128;
  const dTurd = template.contourTurdsize ?? 2;
  const dSmooth = normSimplifyMm(template.contourSmoothMm);
  const dOpt = template.contourOpttolerance ?? 0.2;
  const dOuter = template.contourOuterBorder ?? true;
  const dClip = template.contourClipShape ?? 'none';
  const nCutPts = (template.cortes || []).reduce((a, c) => a + (c?.length || 0), 0);

  return (
    <div className="space-y-2 rounded border border-ink-700 bg-ink-800/40 p-2" data-panel="contorno">
      {/* Lo de todos los días: cinco ajustes, con botones para subir y bajar. */}
      <CStepRange
        label="Cuánto fondo sacar"
        title="Qué tan parecido al fondo tiene que ser un color para sacarlo. Más = saca más."
        value={dTol} min={0} max={128} step={1} jump={2}
        onChange={(v) => onUpdate({ contourTolerance: v })}
      />
      <CStepNum
        label="Sangrado"
        title="Corre la línea de corte: positivo = corta por afuera del dibujo; negativo = por adentro."
        hint="+ corta por afuera · − por adentro"
        value={dBleed} step={0.1} min={-10} max={10}
        onChange={(v) => onUpdate({ contourBleedMm: v })}
      />
      <CStepRange
        label="Suavizado"
        title="Redondea los picos de la línea de corte. 0 = sigue el dibujo tal cual."
        value={dSmooth} min={0} max={0.5} step={0.02} jump={0.02}
        onChange={(v) => onUpdate({ contourSmoothMm: v })}
      />
      <ContourColorFields
        extender={Number(template.contourColorBleedMm) || 0}
        borrar={Number(template.contourEraseBorderMm) || 0}
        onExtender={(v) => onUpdate({ contourColorBleedMm: v })}
        onBorrar={(v) => onUpdate({ contourEraseBorderMm: v })}
      />
      {recortadas > 0 && (
        <div data-aviso="contorno-rellenar" className="rounded border border-amber-500/40 bg-amber-500/10 p-2 text-[10px] leading-snug text-amber-200">
          {recortadas === 1 ? 'Hay 1 imagen' : `Hay ${recortadas} imágenes`} en Rellenar que {recortadas === 1 ? 'sale recortada' : 'salen recortadas'}: ahí el corte no coincide con lo impreso, y Extender color y Borrar línea no actúan.
          {onEnteras && (
            <button
              type="button"
              onClick={onEnteras}
              className="mt-1 block w-full rounded bg-accent-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-accent-500"
            >
              Pasar a Enteras
            </button>
          )}
        </div>
      )}

      <ApplyContourButton onApply={onApply} dirty={dirty} computing={computing} />
      <p className="text-[10px] leading-snug text-ink-500">
        El rojo sobre las imágenes muestra lo que queda. Para ajustar UNA imagen aparte, hacé clic en su celda.
      </p>

      {/* Lo que casi nunca se toca. */}
      <button
        type="button"
        data-accion="contorno-avanzado"
        onClick={() => setAdv((a) => !a)}
        className="flex w-full items-center gap-1 border-t border-ink-700 pt-2 text-[10px] font-semibold uppercase tracking-wide text-ink-400 hover:text-ink-200"
      >
        <span className="text-ink-500">{adv ? '▼' : '▶'}</span> Avanzado
      </button>
      {adv && (
        <div className="space-y-2" data-panel="contorno-avanzado">
          <CCheck label="Cortar por el borde externo" checked={dOuter} onChange={(v) => onUpdate({ contourOuterBorder: v })} />
          <p className="text-[10px] leading-snug text-ink-500">
            Sigue el borde de afuera del diseño (el óvalo o la línea que ya trae la imagen) e ignora el dibujo interno. Apagalo para stickers con foto sin borde.
          </p>
          <CCheck label="Cortar huecos internos" checked={dHoles && !dOuter} disabled={dOuter} onChange={(v) => onUpdate({ contourIncludeHoles: v })} />
          <div>
            <div className="mb-0.5 text-ink-400">Limitar a la forma</div>
            <div className="flex gap-0.5 rounded border border-ink-700 bg-ink-800 p-0.5">
              {CLIP_OPTS.map(([val, lbl, tip]) => (
                <button
                  key={val}
                  type="button"
                  title={tip}
                  onClick={() => onUpdate({ contourClipShape: val })}
                  className={`flex-1 rounded px-1.5 py-0.5 text-[10px] ${dClip === val ? 'bg-accent-600 text-white' : 'text-ink-300 hover:bg-ink-700'}`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
          <p className="text-[10px] leading-snug text-ink-500">
            Recorta el contorno contra la forma del casillero, así nunca se sale de la pieza. En una plantilla circular elegí <b>Círculo</b>. <b>Ninguna</b> = sigue solo la silueta.
          </p>
          <CRow label="Motor">
            <div className="flex gap-0.5 rounded border border-ink-700 bg-ink-800 p-0.5">
              {['potrace', 'imagetracer'].map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => onUpdate({ contourEngine: e })}
                  className={`rounded px-1.5 py-0.5 text-[10px] ${dEngine === e ? 'bg-accent-600 text-white' : 'text-ink-300 hover:bg-ink-700'}`}
                >
                  {e === 'potrace' ? 'Potrace' : 'ImageTracer'}
                </button>
              ))}
            </div>
          </CRow>
          <CRange label="Umbral" value={dThr} min={1} max={254} step={1} onChange={(v) => onUpdate({ contourThreshold: v })} />
          <CRange label="Tamaño mínimo" value={dTurd} min={0} max={50} step={1} onChange={(v) => onUpdate({ contourTurdsize: v })} />
          <CRange label="Simplificación" value={dOpt} min={0} max={1} step={0.05} onChange={(v) => onUpdate({ contourOpttolerance: v })} />
          <div className="flex items-center justify-between text-[10px] text-ink-500">
            <span>Puntos de corte</span>
            <span className="tabular-nums text-ink-300">{nCutPts}</span>
          </div>
        </div>
      )}
    </div>
  );
}

// Botón para calcular el corte (trazar). Resaltado cuando hay cambios sin aplicar.
function ApplyContourButton({ onApply, dirty, computing }) {
  return (
    <button
      type="button"
      onClick={() => onApply?.()}
      disabled={computing || !onApply}
      className={`mt-1 w-full rounded px-2 py-1.5 text-[11px] font-medium disabled:opacity-60 ${
        computing
          ? 'bg-ink-700 text-ink-300'
          : dirty
            ? 'bg-accent-600 text-white hover:bg-accent-500'
            : 'border border-ink-700 text-ink-300 hover:bg-ink-800'
      }`}
    >
      {computing ? 'Calculando…' : dirty ? '✓ Aplicar contorno (hay cambios)' : '↻ Recalcular contorno'}
    </button>
  );
}

// Botón de subir/bajar de a un paso. Si se deja apretado, sigue.
function StepBtn({ label, title, onStep, disabled = false }) {
  const timers = useRef({ t: null, i: null });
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
      disabled={disabled}
      data-paso={label === '+' ? 'mas' : 'menos'}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        soltar();
        timers.current.t = setTimeout(() => { timers.current.i = setInterval(() => paso.current(), 90); }, 380);
      }}
      onPointerUp={soltar}
      onPointerLeave={soltar}
      onPointerCancel={soltar}
      onClick={() => paso.current()}
      className="h-5 w-5 shrink-0 rounded border border-ink-700 bg-ink-800 text-center text-xs leading-none text-ink-200 hover:border-accent-500 hover:text-white disabled:opacity-30"
    >
      {label}
    </button>
  );
}

const redondeo = (v) => Math.round(v * 100) / 100;

// Deslizador con − y + a los costados y el valor al final. El nombre va arriba
// para que entre completo.
function CStepRange({ label, title, value, min, max, step, jump = step, onChange }) {
  const poner = (v) => onChange(redondeo(Math.max(min, Math.min(max, v))));
  return (
    <div title={title}>
      <div className="mb-0.5 text-ink-300">{label}</div>
      <div className="flex items-center gap-1.5">
        <StepBtn label="−" title="Menos" disabled={value <= min} onStep={() => poner(value - jump)} />
        <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 flex-1 accent-accent-500" />
        <StepBtn label="+" title="Más" disabled={value >= max} onStep={() => poner(value + jump)} />
        <span className="w-8 text-right font-mono text-[11px] text-ink-300">{Number.isInteger(step) ? value : Number(value).toFixed(2)}</span>
      </div>
    </div>
  );
}

// Medida en mm con − y + (y se puede escribir). Debajo, una línea que dice
// para qué sirve; la explicación larga queda al dejar el mouse encima.
function CStepNum({ label, title, hint, value, step, min, max, onChange }) {
  const poner = (v) => onChange(redondeo(Math.max(min, Math.min(max, v))));
  return (
    <div title={title}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-ink-300">{label}</span>
        <span className="inline-flex items-center gap-1">
          <StepBtn label="−" title="Menos" disabled={value <= min} onStep={() => poner(Number(value) - step)} />
          <input
            type="number"
            step={step}
            min={min}
            max={max}
            value={value}
            onChange={(e) => onChange(Number(e.target.value))}
            className="w-12 rounded border border-ink-700 bg-ink-800 px-1.5 py-0.5 text-right text-xs text-ink-100 outline-none focus:border-accent-500"
          />
          <StepBtn label="+" title="Más" disabled={value >= max} onStep={() => poner(Number(value) + step)} />
          <span className="text-[10px] text-ink-500">mm</span>
        </span>
      </div>
      {hint && <p className="mt-0.5 text-[10px] leading-snug text-ink-500">{hint}</p>}
    </div>
  );
}

function CRow({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-ink-400">{label}</span>
      <span>{children}</span>
    </div>
  );
}
function CRange({ label, value, min, max, step, onChange }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-ink-400">{label}</span>
      <span className="flex items-center gap-2">
        <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-20 accent-accent-500" />
        <span className="w-8 text-right font-mono text-[11px] text-ink-300">{Number.isInteger(step) ? value : Number(value).toFixed(2)}</span>
      </span>
    </div>
  );
}
function CNum({ label, value, step, min, max, onChange }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-ink-400">{label}</span>
      <span className="inline-flex items-center gap-1">
        <input
          type="number"
          step={step}
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-12 rounded border border-ink-700 bg-ink-800 px-1.5 py-0.5 text-right text-xs text-ink-100 outline-none focus:border-accent-500"
        />
        <span className="text-[10px] text-ink-500">mm</span>
      </span>
    </div>
  );
}
function CCheck({ label, checked, onChange, disabled = false }) {
  return (
    <label className={`flex items-center justify-between gap-2 ${disabled ? 'opacity-40' : ''}`}>
      <span className="text-ink-400">{label}</span>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="h-3.5 w-3.5 accent-accent-500" />
    </label>
  );
}

// Renglones "Tamaño celda" (+ "Pieza cortada" si el margen de corte la achica).
// Con medidas mezcladas lista cada medida con su cantidad.
function CellSizesRows({ template }) {
  const sizes = cellSizeSummary(template);
  if (!sizes.length) return null;
  const MAX = 6;
  const shown = sizes.slice(0, MAX);
  const rest = sizes.slice(MAX).reduce((n, s) => n + s.count, 0);
  const m = Math.max(0, Number(template.cutMarginMm) || 0);
  const perCellShapes = (template.celdas ?? []).some((c) => c.shape);
  const shape = template.cutShape ?? 'rect';
  // Medida final de la pieza una vez cortada: solo cuando es inequívoca (una sola
  // medida, forma simple y un margen de corte que la achica).
  let piece = null;
  if (sizes.length === 1 && m > 0 && !perCellShapes && hasCuts(template)) {
    const { w, h } = sizes[0];
    if (shape === 'circle') {
      const d = Math.min(w, h) - 2 * m;
      if (d > 0) piece = `Ø ${formatMm(d)} mm`;
    } else if (shape === 'rect' || shape === 'rounded') {
      if (w - 2 * m > 0 && h - 2 * m > 0) piece = `${formatMm(w - 2 * m)} × ${formatMm(h - 2 * m)} mm`;
    }
  }
  return (
    <>
      <div className="flex justify-between gap-2">
        <dt className="text-ink-400" title="Ancho × alto de cada celda">{sizes.length === 1 ? 'Tamaño celda' : 'Tamaños'}</dt>
        <dd className="text-right">
          {sizes.length === 1 ? (
            <span>{formatMm(sizes[0].w)} × {formatMm(sizes[0].h)} mm</span>
          ) : (
            <ul className="space-y-0.5">
              {shown.map((s) => (
                <li key={`${s.w}x${s.h}`}>
                  <span className="text-ink-400">{s.count} de </span>{formatMm(s.w)} × {formatMm(s.h)} mm
                </li>
              ))}
              {rest > 0 && <li className="text-ink-400">y {rest} más de otras medidas</li>}
            </ul>
          )}
        </dd>
      </div>
      {piece && (
        <div className="flex justify-between gap-2">
          <dt className="text-ink-400" title="Medida de la pieza ya cortada: la celda menos el margen de corte de cada lado">Pieza cortada</dt>
          <dd>{piece}</dd>
        </div>
      )}
    </>
  );
}

// Formas fijas que puede tomar el corte de UNA imagen en una hoja por contorno.
const FIXED_SHAPE_OPTS = [
  ['rect', 'Rectáng.', 'Corta un rectángulo alrededor de la imagen, sin detectar su forma'],
  ['circle', 'Círculo', 'Corta un círculo (diámetro = el lado más corto de la imagen)'],
  ['oval', 'Óvalo', 'Corta un óvalo que toca los cuatro lados de la imagen'],
];

// Ajuste de contorno PROPIO de una imagen (se muestra en "Celda seleccionada"
// cuando la forma de corte es Contorno). Default = el de la hoja; tildando
// "ajuste propio" se guarda en template.contourByImage[imgId].
function ContourImageOverride({ template, imgId, onUpdate, onApply, dirty, computing }) {
  const [adv, setAdv] = useState(false);

  const dEngine = template.contourEngine ?? 'potrace';
  const dTol = template.contourTolerance ?? 32;
  const dBleed = template.contourBleedMm ?? 0;
  const dHoles = template.contourIncludeHoles === true;
  const dThr = template.contourThreshold ?? 128;
  const dTurd = template.contourTurdsize ?? 2;
  const dSmooth = normSimplifyMm(template.contourSmoothMm);
  const dOpt = template.contourOpttolerance ?? 0.2;
  const dOuter = template.contourOuterBorder ?? true;
  const dExtender = Number(template.contourColorBleedMm) || 0;
  const dBorrar = Number(template.contourEraseBorderMm) || 0;

  const byImg = template.contourByImage || {};
  const ov = byImg[imgId] || null;
  // FORMA FIJA: esta imagen no se detecta, se corta como rectángulo/círculo/óvalo
  // alrededor de donde se imprime. Guarda shape + shapeBleedMm + shapeCornerRadiusMm
  // en el mismo override; el resto de las claves son del contorno detectado.
  const SHAPE_KEYS = ['shape', 'shapeBleedMm', 'shapeCornerRadiusMm'];
  const fixedShape = ov && FIXED_SHAPE_OPTS.some(([v]) => v === ov.shape) ? ov.shape : null;
  const hasOv = !!ov && Object.keys(ov).some((k) => !SHAPE_KEYS.includes(k));
  const setShape = (shape) => {
    const n = { ...byImg };
    if (shape) {
      n[imgId] = { ...(ov || {}), shape };
    } else {
      const rest = { ...(ov || {}) };
      for (const k of SHAPE_KEYS) delete rest[k];
      if (Object.keys(rest).length) n[imgId] = rest; else delete n[imgId];
    }
    onUpdate({ contourByImage: n });
  };

  const setOv = (patch) => onUpdate({ contourByImage: { ...byImg, [imgId]: { ...(ov || {}), ...patch } } });
  const enableOv = () => onUpdate({ contourByImage: { ...byImg, [imgId]: { ...(ov || {}), tolerance: dTol, bleedMm: dBleed, includeHoles: dHoles, smoothMm: dSmooth, outerBorder: dOuter, colorBleedMm: dExtender, eraseBorderMm: dBorrar } } });
  const disableOv = () => {
    const n = { ...byImg };
    delete n[imgId];
    onUpdate({ contourByImage: n });
  };

  // Efectivos: lo del override si está seteado, sino el default de la hoja.
  const eng = hasOv && ov.engine !== undefined ? ov.engine : dEngine;
  const tol = hasOv && ov.tolerance !== undefined ? ov.tolerance : dTol;
  const bleed = hasOv && ov.bleedMm !== undefined ? ov.bleedMm : dBleed;
  const holes = hasOv && ov.includeHoles !== undefined ? ov.includeHoles : dHoles;
  const thr = hasOv && ov.threshold !== undefined ? ov.threshold : dThr;
  const turd = hasOv && ov.turdsize !== undefined ? ov.turdsize : dTurd;
  const smooth = hasOv && ov.smoothMm !== undefined ? normSimplifyMm(ov.smoothMm) : dSmooth;
  const opt = hasOv && ov.opttolerance !== undefined ? ov.opttolerance : dOpt;
  const outer = hasOv && ov.outerBorder !== undefined ? ov.outerBorder : dOuter;

  return (
    <div className="mt-2 space-y-2 rounded border border-accent-500/30 bg-accent-500/5 p-2">
      <div className="text-[11px] font-medium text-ink-200">Corte de esta imagen</div>
      <div className="flex gap-0.5 rounded border border-ink-700 bg-ink-800 p-0.5">
        {[[null, 'Detectar', 'Sigue la silueta del dibujo (lo normal)'], ...FIXED_SHAPE_OPTS].map(([val, lbl, tip]) => (
          <button
            key={lbl}
            type="button"
            title={tip}
            onClick={() => setShape(val)}
            className={`flex-1 rounded px-1 py-0.5 text-[10px] ${fixedShape === val ? 'bg-accent-600 text-white' : 'text-ink-300 hover:bg-ink-700'}`}
          >
            {lbl}
          </button>
        ))}
      </div>
      {fixedShape ? (
        <>
          <CNum label="Agrandar / achicar" value={ov.shapeBleedMm ?? 0} step={0.1} min={-20} max={20} onChange={(v) => setOv({ shapeBleedMm: v })} />
          {fixedShape === 'rect' && (
            <CNum label="Esquinas redondeadas" value={ov.shapeCornerRadiusMm ?? 0} step={0.5} min={0} max={50} onChange={(v) => setOv({ shapeCornerRadiusMm: Math.max(0, v) })} />
          )}
          <p className="text-[10px] leading-snug text-ink-500">
            No detecta la forma: corta {fixedShape === 'rect' ? 'un rectángulo' : fixedShape === 'circle' ? 'un círculo' : 'un óvalo'} alrededor de la imagen. Vale para todas las copias de esta imagen en la hoja. Con número negativo corta por adentro (así no queda filo blanco); positivo, por afuera.
          </p>
        </>
      ) : (
      <>
      <label className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-ink-200">Contorno propio de esta imagen</span>
        <input
          type="checkbox"
          checked={hasOv}
          onChange={(e) => (e.target.checked ? enableOv() : disableOv())}
          className="h-3.5 w-3.5 accent-accent-500"
        />
      </label>
      {hasOv ? (
        <>
          <CStepRange
            label="Cuánto fondo sacar"
            title="Qué tan parecido al fondo tiene que ser un color para sacarlo. Más = saca más."
            value={tol} min={0} max={128} step={1} jump={2}
            onChange={(v) => setOv({ tolerance: v })}
          />
          <CStepNum
            label="Sangrado"
            title="Corre la línea de corte: positivo = corta por afuera del dibujo; negativo = por adentro."
            hint="+ corta por afuera · − por adentro"
            value={bleed} step={0.1} min={-10} max={10}
            onChange={(v) => setOv({ bleedMm: v })}
          />
          <CStepRange
            label="Suavizado"
            title="Redondea los picos de la línea de corte. 0 = sigue el dibujo tal cual."
            value={smooth} min={0} max={0.5} step={0.02} jump={0.02}
            onChange={(v) => setOv({ smoothMm: v })}
          />
          <ContourColorFields
            extender={Number(ov.colorBleedMm ?? dExtender) || 0}
            borrar={Number(ov.eraseBorderMm ?? dBorrar) || 0}
            onExtender={(v) => setOv({ colorBleedMm: v })}
            onBorrar={(v) => setOv({ eraseBorderMm: v })}
          />

          <button
            type="button"
            onClick={() => setAdv((a) => !a)}
            className="flex w-full items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-ink-400 hover:text-ink-200"
          >
            <span className="text-ink-500">{adv ? '▼' : '▶'}</span> Avanzado
          </button>
          {adv && (
            <div className="space-y-2">
              <CCheck label="Cortar por el borde externo" checked={outer} onChange={(v) => setOv({ outerBorder: v })} />
              <CCheck label="Cortar huecos internos" checked={holes && !outer} disabled={outer} onChange={(v) => setOv({ includeHoles: v })} />
              <CRow label="Motor">
                <div className="flex gap-0.5 rounded border border-ink-700 bg-ink-800 p-0.5">
                  {['potrace', 'imagetracer'].map((e) => (
                    <button
                      key={e}
                      type="button"
                      onClick={() => setOv({ engine: e })}
                      className={`rounded px-1.5 py-0.5 text-[10px] ${eng === e ? 'bg-accent-600 text-white' : 'text-ink-300 hover:bg-ink-700'}`}
                    >
                      {e === 'potrace' ? 'Potrace' : 'ImageTracer'}
                    </button>
                  ))}
                </div>
              </CRow>
              <CRange label="Umbral" value={thr} min={1} max={254} step={1} onChange={(v) => setOv({ threshold: v })} />
              <CRange label="Tamaño mínimo" value={turd} min={0} max={50} step={1} onChange={(v) => setOv({ turdsize: v })} />
              <CRange label="Simplificación" value={opt} min={0} max={1} step={0.05} onChange={(v) => setOv({ opttolerance: v })} />
            </div>
          )}
        </>
      ) : (
        <p className="text-[10px] leading-snug text-ink-500">Usa el ajuste general de la hoja. Tildá para darle uno propio. Si la detección no sirve para esta imagen, elegí arriba Rectángulo, Círculo u Óvalo.</p>
      )}
      </>
      )}
      <ApplyContourButton onApply={onApply} dirty={dirty} computing={computing} />
    </div>
  );
}

// ── Secciones del panel (como los paneles acoplables de Corel) ─────────────
// Cada sección se abre y se cierra tocando su título y RECUERDA cómo quedó
// (por PC). Cerrada muestra a la derecha un resumen de lo que tiene adentro.
function PanelSection({ id, title, summary, defaultOpen = false, children }) {
  const clave = `printlayout.panel.${id}`;
  const [open, setOpen] = useState(() => {
    try {
      const v = window.localStorage.getItem(clave);
      return v === null ? defaultOpen : v === '1';
    } catch { return defaultOpen; }
  });
  const alternar = () => setOpen((o) => {
    const n = !o;
    try { window.localStorage.setItem(clave, n ? '1' : '0'); } catch { /* sin almacenamiento */ }
    return n;
  });
  return (
    <div className={`rounded border ${open ? 'border-ink-600 bg-ink-900/40' : 'border-ink-700'}`} data-seccion={id} data-abierta={open ? '1' : '0'}>
      <button
        type="button"
        onClick={alternar}
        className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left hover:bg-ink-800"
      >
        <span className="flex items-center gap-1.5">
          <span className="w-2 text-[9px] text-ink-400">{open ? '▼' : '▶'}</span>
          <span className="text-xs font-semibold text-ink-100">{title}</span>
        </span>
        {summary && <span className="truncate text-[11px] text-ink-400" data-resumen={id}>{summary}</span>}
      </button>
      {open && <div className="space-y-1.5 border-t border-ink-700 px-2 py-2">{children}</div>}
    </div>
  );
}

// "325 × 475 mm · 25 celdas de 54 × 89 mm"
function resumenHoja(template) {
  const hoja = `${Math.round(template.pageWidthMm)} × ${Math.round(template.pageHeightMm)} mm`;
  const n = totalCells(template);
  const que = isTagSheet(template) ? (n === 1 ? 'lugar para el logo' : 'lugares para el logo') : (n === 1 ? 'celda' : 'celdas');
  const sizes = cellSizeSummary(template);
  if (isStickerSheet(template)) return `papel de ${hoja}`;
  if (!n) return `${hoja} · sin celdas`;
  if (sizes.length === 1) return `${hoja} · ${n} ${que} de ${formatMm(sizes[0].w)} × ${formatMm(sizes[0].h)} mm`;
  return `${hoja} · ${n} ${que}${sizes.length > 1 ? ` de ${sizes.length} tamaños` : ''}`;
}

function resumenCorte(template) {
  if (isStickerSheet(template)) {
    const hojas = (template.cortesPorPagina || []).filter((c) => c.length > 0).length;
    return hojas ? `${hojas} ${hojas === 1 ? 'hoja con corte' : 'hojas con corte'}` : 'sin corte';
  }
  if (!hasCuts(template)) return 'sin corte';
  const n = template.cortes.length;
  const forma = isTagSheet(template) ? 'Tags'
    : (template.celdas ?? []).some((c) => c.shape) ? 'Varias formas'
      : ({ rect: 'Rectángulo', circle: 'Círculo', rounded: 'Redondeado', contour: 'Contorno' })[template.cutShape ?? 'rect'] || 'Rectángulo';
  return `${forma} · ${n} ${n === 1 ? 'corte' : 'cortes'}`;
}

function resumenMarco(template) {
  const b = Number(template.cellWhiteBorderMm) || 0;
  const l = Number(template.cellBorderLineMm) || 0;
  const partes = [];
  if (b > 0) partes.push(`borde ${formatMm(b)} mm`);
  if (l > 0) partes.push(`línea ${formatMm(l)} mm`);
  return partes.length ? partes.join(' · ') : 'sin marco';
}
