import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import TopBar from './components/TopBar.jsx';
import TabsBar from './components/TabsBar.jsx';
import ConfirmModal from './components/ConfirmModal.jsx';
import LayoutCanvas from './components/LayoutCanvas.jsx';
import PropertiesSidebar from './components/PropertiesSidebar.jsx';
import { buildDobbleJob, buildComboTemplate } from './dobble/buildDobbleJob.js';
import { validarReceta } from './dobble/vendor/receta.js';
import DobblePoseModal from './components/DobblePoseModal.jsx';
import DobbleComboModal from './components/DobbleComboModal.jsx';
import PromptModal from './components/PromptModal.jsx';
import PdfUploadModal from './components/PdfUploadModal.jsx';
import PdfImageExtractModal from './components/PdfImageExtractModal.jsx';
import PdfToImageModal from './components/PdfToImageModal.jsx';
import PdfEditModal from './components/PdfEditModal.jsx';
import VectorizeModal from './components/VectorizeModal.jsx';
import ImageToolsModal from './components/ImageToolsModal.jsx';
import GridUploadModal from './components/GridUploadModal.jsx';
import ImagePackModal from './components/ImagePackModal.jsx';
import MultiSizeModal from './components/MultiSizeModal.jsx';
import PhotoSizeModal from './components/PhotoSizeModal.jsx';
import ImageCountPackModal from './components/ImageCountPackModal.jsx';
import ImageQuantitiesModal from './components/ImageQuantitiesModal.jsx';
import ImageSizeGroupsModal from './components/ImageSizeGroupsModal.jsx';
import ImageFrontBackPoseModal from './components/ImageFrontBackPoseModal.jsx';
import DeckSetsModal from './components/DeckSetsModal.jsx';
import IntakePanelModal from './components/IntakePanelModal.jsx';
import QrCutPanelModal from './components/QrCutPanelModal.jsx';
import ColorCalModal from './components/ColorCalModal.jsx';
import ImageEditorModal from './components/ImageEditorModal.jsx';
import ImageCropModal from './components/ImageCropModal.jsx';
import { setFileSizeMm } from './lib/packFiles.js';
import { registerPdfSource, setFilePdfSource, huella } from './lib/pdfRegion.js';
import SaveTemplateModal from './components/SaveTemplateModal.jsx';
import PublishMazoModal from './components/PublishMazoModal.jsx';
import MazosPublicadosModal from './components/MazosPublicadosModal.jsx';
import PrintModal from './components/PrintModal.jsx';
import SaveJobModal from './components/SaveJobModal.jsx';
import JobsListModal from './components/JobsListModal.jsx';
import NewTabModal from './components/NewTabModal.jsx';
import TemplatesManagerModal from './components/TemplatesManagerModal.jsx';
import AdaptSheetModal from './components/AdaptSheetModal.jsx';
import { scaleTemplateToSheet, canAdaptSheet } from './lib/templateResize.js';
import RotulosManagerModal from './components/RotulosManagerModal.jsx';
import SellosManagerModal from './components/SellosManagerModal.jsx';
import RotulosPlanchaModal from './components/RotulosPlanchaModal.jsx';
import { buildRotulosSheet, buildRotulosPdfBytes, buildRotulosTemplate } from './rotulos/planchaJob.js';
import { repeatPdfPage } from './rotulos/repeatPages.js';
import { createRotuloIntakeHandler } from './rotulos/intakeOrder.js';
import { createTarjetasIntakeHandler } from './tarjetas/intakeTarjetas.js';
import { esCorteReservado, avisoCorteReservado } from './lib/cortesReservados.js';
import {
  regenerateGridCuts, needsOwnCutId, ownCutId, stripCutIdentity, buildCutPages, cutForPaper,
  editGeometryShape, repackCarryFor, serpentineShapeNotice, shapeChangeExtras,
  slugCutId, cutIdSuffix, cutIdTrasRenombre, cutIdConSufijo, esNombrePropioLargo,
} from './lib/cutRegen.js';
import { pestanaConJob, pestanaConJobId, choqueGuardarComo } from './lib/jobPaths.js';
import { customPaperAlAbrir } from './lib/jobPaper.js';
import { avisoSinCompartir, avisoCortesRenombrados } from './lib/syncAvisos.js';
import { contourBorderSignature, createLatestWins, contourCarryFor, contourClearPatch } from './lib/contourSheet.js';
import { LINEAR_BLEED_DEFAULT_MM } from './lib/linearBleed.js';
import PaperPresetsModal from './components/PaperPresetsModal.jsx';
import { useTemplates } from './hooks/useTemplates.js';
import { usePaperPresets } from './hooks/usePaperPresets.js';
import { useJobs } from './hooks/useJobs.js';
import { useTabs } from './hooks/useTabs.js';
import { BUILTIN_PAPER_PRESETS } from './lib/grid.js';
import { useLayoutEditor } from './hooks/useLayoutEditor.js';
import { readImageFiles, readImageFile, readFilesToImages, readPdfPiecesToImages } from './lib/images.js';
import { piecesWorthAsking, placePieces, wholePages } from './lib/pdfPieces.js';
import { pdfFileBytes } from './lib/pdfUnlock.js';
import FreeSheet from './components/FreeSheet.jsx';
import { placeNew } from './lib/freeSheet.js';
import StickerPdfModal from './components/StickerPdfModal.jsx';
import { copyImage, clipboardImage, bakedImage } from './lib/imageClipboard.js';
import { copyToSystem, isOwnClipboard, pastedFiles, pasteFromButton } from './lib/systemClipboard.js';
import { isStickerSheet } from './lib/stickerSheets.js';
import { buildFreeSheetPdfBytes } from './lib/freeSheetPdf.js';
import { packImagesByFixedDimension, sizeRecipeOf, qrReserveMm } from './lib/imagePacking.js';
import { prepareIncomingImageFiles } from './lib/heic.js';
import { setImportSkipReporter, reportImportSkips } from './lib/importReport.js';
import {
  exportLayoutToPdf,
  exportDoubleSidedLayoutToPdf,
  printLayoutPdf,
  buildPdf,
  buildDoubleSidedPdf,
  countPdfPages,
} from './lib/exportPdf.js';
import {
  hasCuts,
  fixedPageCount,
  totalCells,
  cellsCountOnPage,
  pageStartOffset,
  findCellPageInfo,
  cellForFlatIndex,
  hasMixedOrientations,
  cellNeedsRotation,
  backMirrorAxis,
  backRotate180,
  cutsForPage,
  cutIdForPage,
  cutPageCount,
  safetyMm,
} from './lib/templates.js';
import {
  isTagSheet, buildTagCuts, checkTagSheet, tagSheetInfo, normTagHole,
  upgradeTagSheet, withBackLayout,
} from './lib/tagSheets.js';
import { withNewSheet, withoutSheet, withSheetAt, sheetOf } from './lib/labelText.js';
import { applyToTab, TAB_CHANGED_TEXT } from './lib/tabGuard.js';
import { windowOpen, undoRedoAction } from './lib/modalOpen.js';
import { cutSyncKey, cutSyncShouldWrite } from './lib/cutSync.js';
import { asUserChange, customPaperChange } from './lib/tabDirty.js';
import { plotterCutsForPage, normPerforations } from './lib/perforations.js';
import { generateCuts, generateCutsPerCell, generateCutsWithTroquel, cellsToLinearCuts, cellsToSerpentineCircleCuts, cutsForGridMode, troquelCutForCell } from './lib/grid.js';
import { buildOrderJobs } from './intake/buildOrderJob.js';
import { createFotosIntakeHandler } from './intake/intakeFotos.js';
import { contourCutsByAssignments } from './lib/stickerContour.js';
import { isFixedShape } from './lib/contour/fixedShape.js';
import {
  buildCatalogRows,
  catalogRowForTemplate,
  slugifyCatalogId,
  buildCriterioCustomValue,
  CRITERIO_CUSTOM_KEY,
} from './intake/catalog.js';
import { rasterizePdfPages, renderPdfBytesToImages, rasterizePdfPagesAt } from './lib/pdfPreview.js';
import { facesBoundingBox } from './lib/faceDetection.js';
import { cropImageDataUrl } from './lib/imageCrop.js';
import { rotateImageDataUrl90CW, rotateFaces90CW, rotateFocalPoint90CW } from './lib/imageRotate.js';
import {
  quarterTurnsForPose, AUTO_ROTATED_MARK, BACK_EXTRA_TURNS, backsToTurn, turnedBackId, withTurnedBacks,
} from './lib/poseRotation.js';
import { puedeLlevarTexto } from './lib/fotoTexto.js';
import { shouldAutoRotate, withFrameFit, releaseAutoFit, shownFitMode } from './lib/photoFrame.js';
import { dbg } from './lib/debugLog.js';

// slugCutId / cutIdSuffix (nombre de corte desde el nombre de la plantilla)
// viven en src/lib/cutRegen.js: el sync de plantillas usa la misma regla.

// Tipo de marca de registro que lleva el .plt (CMD:103). DEBE COINCIDIR con las
// marcas que están IMPRESAS en la hoja, sino el cabezal no las encuentra:
//   0 = L (líneas)      5 = círculos
// - Plantillas con fondo PDF (marcas L embebidas de Corel) o rótulos (la app las
//   dibuja como L con drawCornerMarks) → L (0).
// - Grilla rápida / auto-acomodar / fotos (la app dibuja círculos con
//   drawRegistrationMarks) → círculos (5).
const PLT_MARK_L = 0;
const PLT_MARK_CIRCULO = 5;
function templateHasPdfBackground(tpl) {
  return !!tpl?.pdfBase64
    || (Array.isArray(tpl?.pages) && tpl.pages.some((p) => p?.pdfBase64));
}
function plotterMarkType(tpl) {
  return (templateHasPdfBackground(tpl) || tpl?.rotulos) ? PLT_MARK_L : PLT_MARK_CIRCULO;
}
// Campos que cambian el corte de una hoja (Forma, Margen corte/marcas, Agujero,
// Corte lineal / continuo).
const CUT_KEYS = ['cutShape', 'cutMarginMm', 'markMarginMm', 'cornerRadiusMm', 'troquel',
  'linearCut', 'serpentineCut', 'linearOvercutMm'];
// Lo que se guarda del corte ORIGINAL de una plantilla de PDF para poder volver.
const PDF_CUT_KEYS = ['cortes', 'cortesPorPagina', 'cutShape', 'cutMarginMm', 'cornerRadiusMm',
  'troquel', 'linearCut', 'serpentineCut', 'linearOvercutMm', 'contourClipShape'];
// "Medidas" del administrador: solo para grillas (una hoja de casilleros
// iguales). Tags, medidas múltiples, stickers, rótulos, Dobble, hoja en blanco
// y PDF tienen otra forma de armarse: editarlas como grilla las rompía.
function geometryEditable(t) {
  if (!t || t.pdfBase64 || isTagSheet(t) || isStickerSheet(t) || t.rotulos || t.dobble || t.freeSheet) return false;
  if (Array.isArray(t.pages) && t.pages.length > 0) return false;
  if ((t.celdas ?? []).some((c) => c.shape)) return false;
  return true;
}
// ¿El corte de esta hoja vino dibujado en el PDF de la plantilla?
function cutComesFromPdf(tpl) {
  return templateHasPdfBackground(tpl) && !isStickerSheet(tpl) && !isTagSheet(tpl) && !tpl?.rotulos;
}

export default function App() {
  const {
    templates,
    loading: templatesLoading,
    canShare,
    createFromPdf,
    update,
    remove,
    removeShared,
    share,
    syncPull,
  } = useTemplates();
  const {
    allPresets: paperPresetList,
    customPresets: customPaperPresets,
    canSync: canSyncPresets,
    save: savePaperPreset,
    remove: removePaperPreset,
    syncPull: syncPullPaperPresets,
    syncPush: syncPushPaperPresets,
  } = usePaperPresets();
  const {
    jobs,
    loading: jobsLoading,
    save: saveJobToDisk,
    remove: removeJobFromDisk,
    load: loadJobFromDisk,
  } = useJobs();
  // Multi-doc: el estado de "que estoy editando" vive en tabs. Cada tab tiene
  // su template embebido (id sintetico tabtpl_<tabId>), nombre, jobId si fue
  // guardado, isDirty, viewingFace, currentPage, customPaper. images +
  // assignments + minPages + undo/redo los maneja useLayoutEditor via su
  // templateStatesRef Map (keyed por template id) — al switchear tab cambia
  // el template id y useLayoutEditor restora el state.
  const {
    tabs,
    activeTab,
    activeTabId,
    restoring: tabsRestoring,
    pendingRestore,
    confirmRestore,
    discardRestore,
    createTab,
    closeTab,
    switchTab,
    updateActiveTab,
    updateTab,
    updateEveryTab,
    reorderTab,
  } = useTabs();
  const [sharing, setSharing] = useState(false);
  const [sharingAll, setSharingAll] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [presetsModalOpen, setPresetsModalOpen] = useState(false);
  const [pdfToImageOpen, setPdfToImageOpen] = useState(false);
  const [pdfEditOpen, setPdfEditOpen] = useState(false);
  const [vectorizeOpen, setVectorizeOpen] = useState(false);
  const [imageToolOpen, setImageToolOpen] = useState(null); // null | 'fondo' | 'mejorar'
  const [intakePanelOpen, setIntakePanelOpen] = useState(false);
  const [mazosPublicadosOpen, setMazosPublicadosOpen] = useState(false);
  const [qrCutPanelOpen, setQrCutPanelOpen] = useState(false);
  const [colorCalOpen, setColorCalOpen] = useState(false);
  const [colorRefreshTick, setColorRefreshTick] = useState(0);
  // Config del server QR (posición del QR + prefijo del nombre). Se usa para
  // dibujar el QR en la vista previa y en la impresión directa. Se refresca al
  // abrir la app y al cerrar el panel "Corte QR".
  const [qrConfig, setQrConfig] = useState(null);
  // Modo La Recta: esta PC administra (baja pedidos, edita/publica oficiales).
  // En las demás PCs el panel "Pedidos" se oculta y las oficiales son read-only.
  const [isLaRecta, setIsLaRecta] = useState(false);
  const refreshLaRecta = useCallback(() => {
    window.printlayout?.intake?.isLaRecta?.().then((v) => setIsLaRecta(!!v)).catch(() => {});
  }, []);

  const sinCompartirAvisadosRef = useRef(new Set());
  const runSyncWithToast = async ({ silent = false } = {}) => {
    setSyncing(true);
    try {
      const r = await syncPull();
      if (!r?.ok) {
        if (!silent) {
          setToast({ kind: 'error', text: `Sync fallo: ${r?.error ?? 'error'}` });
        }
        return;
      }
      // Plantillas propias que el sync pasó a otro nombre de corte (chocaban con
      // una compartida): las pestañas abiertas de esas plantillas también.
      if (r.cutIdRenamed?.length) {
        updateEveryTab((tab) => cutIdTrasRenombre(tab, r.cutIdRenamed));
      }
      // Avisos que se muestran siempre (aunque el sync sea silencioso): cambios
      // de esta PC que NO se pisaron, y QR que cambiaron.
      // En el sync automático (silencioso) cada "sin compartir" se avisa UNA vez
      // por sesión; al apretar Sincronizar se avisa siempre.
      const keptLocal = (r.keptLocal ?? []).filter((x) => !silent || !sinCompartirAvisadosRef.current.has(x?.id ?? x?.name));
      for (const x of r.keptLocal ?? []) sinCompartirAvisadosRef.current.add(x?.id ?? x?.name);
      const avisoExtra = [avisoSinCompartir({ ...r, keptLocal }), avisoCortesRenombrados(r)].filter(Boolean).join(' ');
      const a = r.added?.length ?? 0;
      const u = r.updated?.length ?? 0;
      const rep = r.replaced?.length ?? 0;
      const c = r.cleaned?.length ?? 0;
      const rem = r.removed?.length ?? 0;
      const errs = r.errors?.length ?? 0;
      if (errs > 0) {
        const failed = r.errors.map((e) => `${e.name}: ${e.error}`).join('; ');
        setToast({ kind: 'error', text: `Sync con errores — ${failed}${avisoExtra ? `. ${avisoExtra}` : ''}` });
      } else if (a + u + rep + c + rem > 0) {
        const parts = [];
        if (a) parts.push(`${a} nueva${a === 1 ? '' : 's'}`);
        if (u) parts.push(`${u} actualizada${u === 1 ? '' : 's'}`);
        if (rep) parts.push(`${rep} reemplazada${rep === 1 ? '' : 's'}`);
        if (c) parts.push(`${c} duplicada${c === 1 ? '' : 's'} eliminada${c === 1 ? '' : 's'}`);
        if (rem) parts.push(`${rem} borrada${rem === 1 ? '' : 's'} en el equipo`);
        // Una compartida nueva con el mismo nombre que una propia de esta PC:
        // quedan las dos (auditoría M4.9); se avisa para que se renombre una.
        const igual = [...new Set((r.sameName ?? []).map((s) => s.name))];
        const ojo = igual.length
          ? ` Ojo: ${igual.map((n) => `“${n}”`).join(', ')} ya ${igual.length === 1 ? 'existía' : 'existían'} en esta PC; quedaron las dos con el mismo nombre (conviene renombrar una).`
          : '';
        setToast({
          kind: igual.length || avisoExtra ? 'info' : 'success',
          text: `Plantillas: ${parts.join(', ')}.${ojo}${avisoExtra ? ` ${avisoExtra}` : ''}`,
        });
      } else if (avisoExtra) {
        setToast({ kind: 'info', text: `Plantillas: ${avisoExtra}` });
      } else if (!silent) {
        setToast({ kind: 'success', text: 'Plantillas sincronizadas, sin cambios.' });
      }
    } catch (err) {
      if (!silent) {
        setToast({ kind: 'error', text: `Sync fallo: ${err.message}` });
      }
      console.warn('Sync de plantillas fallo:', err);
    } finally {
      setSyncing(false);
    }
  };

  // El template de la tab activa ES el "selected": una copia self-contained
  // con id sintetico (tabtpl_<tabId>). Por eso ya no hace falta lookup en
  // templates list — el template ya viene completo. Si la tab esta vacia,
  // selected = null y la app muestra el estado "sin plantilla".
  const selected = activeTab?.template ?? null;
  const selectedId = selected?.id ?? null;

  // Lista unica de carpetas usadas por las plantillas (para autocomplete y
  // agrupado en la sidebar).
  const categoriasList = useMemo(() => {
    const set = new Set();
    for (const t of templates) {
      const c = (t.categoria || '').trim();
      if (c) set.add(c);
    }
    return Array.from(set).sort();
  }, [templates]);

  // viewingFace / currentPage / customPaper viven en la tab activa.
  const viewingFace = activeTab?.viewingFace ?? 'front';
  const currentPage = activeTab?.currentPage ?? 0;
  const customPaper = activeTab?.customPaper ?? null;

  const setViewingFace = useCallback(
    (face) => updateActiveTab({ viewingFace: face }),
    [updateActiveTab],
  );
  const setCurrentPage = useCallback(
    (p) => updateActiveTab((tab) => ({
      currentPage: typeof p === 'function' ? p(tab.currentPage) : p,
    })),
    [updateActiveTab],
  );
  // Elegir otra hoja es un cambio del trabajo (viaja en el .pljob): marca
  // "sin guardar" (si de verdad cambia).
  const setCustomPaper = useCallback(
    (cp) => updateActiveTab((tab) => customPaperChange(tab.customPaper, cp)),
    [updateActiveTab],
  );
  // Deja el "Tamaño de hoja" fijo EN LA PLANTILLA (no solo en la pestaña): lo
  // guarda en la plantilla del almacén (persiste entre sesiones) para que cada
  // vez que se abra salga centrada en esa hoja. `cp` null = quitarlo. Se guarda
  // localmente (no viaja por la sincronización de plantillas).
  const saveCustomPaperToTemplate = useCallback(
    (cp) => {
      const srcId = activeTab?.template?.sourceTemplateId;
      if (!srcId) {
        setToast({ kind: 'error', text: 'Esta hoja no viene de una plantilla guardada.' });
        return;
      }
      const stored = templates.find((t) => t.id === srcId);
      if (!stored) {
        setToast({ kind: 'error', text: 'No encuentro la plantilla en la lista.' });
        return;
      }
      const value = cp || null;
      update({ ...stored, customPaper: value })
        .then(() => {
          // Reflejarlo en la pestaña abierta para que quede consistente.
          updateActiveTab((tab) => (tab.template
            ? { template: { ...tab.template, customPaper: value }, customPaper: value }
            : {}));
          setToast({
            kind: 'success',
            text: value
              ? `Tamaño de hoja ${value.widthMm}×${value.heightMm} mm guardado en la plantilla.`
              : 'Se quitó el tamaño de hoja fijo de la plantilla.',
          });
        })
        .catch((e) => setToast({ kind: 'error', text: `No se pudo guardar: ${e.message}` }));
    },
    [activeTab, templates, update, updateActiveTab],
  );

  // Notas del historial (ver useLayoutEditor options.onHistoryTag): el handler
  // real se define más abajo (necesita updateActiveTab y el texto de etiqueta).
  const historyTagRef = useRef(null);
  const layout = useLayoutEditor(selected, viewingFace, {
    onHistoryTag: (tag, dir) => historyTagRef.current?.(tag, dir),
  });
  // ¿La pestaña que pidió unas imágenes (tplId) sigue en pantalla? Si no, avisa
  // y lo cargado NO se pone en la otra (ver lib/tabGuard.js).
  const sigueEnPestana = (tplId) => applyToTab(
    layout.isCurrentTemplate, tplId, null,
    () => setToast({ kind: 'error', text: TAB_CHANGED_TEXT }),
  );

  // Si la plantilla deja de ser doble-faz, volvemos al frente.
  useEffect(() => {
    if (!selected?.doubleSided && viewingFace !== 'front') {
      setViewingFace('front');
    }
  }, [selected?.doubleSided, viewingFace, setViewingFace]);
  const cellPickerRef = useRef(null);
  const pendingCellRef = useRef(null);
  // File picker para "+ Subir PDF" cuando se invoca desde el canvas vacio
  // (la sidebar tiene su propio input interno).
  const blankPdfInputRef = useRef(null);
  // PDF de stickers del cliente: el archivo elegido (o el del trabajo abierto,
  // al tocar "Cambiar cortes") mientras está abierta la ventana.
  const stickerPdfInputRef = useRef(null);
  const [stickerPdf, setStickerPdf] = useState(null); // { name, bytes | pdfId, receta?, editing? }
  // File pickers para los flujos disparados desde NewTabModal (mismos handlers
  // que ya usa la sidebar, pero con inputs al margen del DOM de la sidebar
  // — asi el modal funciona aunque la sidebar deje de estar en Fase D).
  const newTabAutoPickerRef = useRef(null);
  const newTabCountPickerRef = useRef(null);
  const newTabPhotoSizePickerRef = useRef(null);

  const [activeDrag, setActiveDrag] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [saveTemplatePrompt, setSaveTemplatePrompt] = useState(null); // template temporal | null
  const [printPrompt, setPrintPrompt] = useState(null); // { face } | null
  const [exportMarksPrompt, setExportMarksPrompt] = useState(false); // false | { tabId } (pregunta marcas al exportar)
  const [publishMazoPrompt, setPublishMazoPrompt] = useState(null); // { previewUrl } | null (publicar mazo a busca2)
  const [publishingMazo, setPublishingMazo] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [cutting, setCutting] = useState(false);
  const [toast, setToast] = useState(null);
  // Fit "de toda la hoja" (Enteras/Rellenar). Vive en la PLANTILLA de la pestaña
  // (no en un estado global): así se guarda con el trabajo, se restaura al
  // reiniciar y cada pestaña tiene el suyo (antes era global sin guardar → al
  // reiniciar volvía a "Enteras" y era compartido entre pestañas). setter más
  // abajo, tras handlePatchActiveTemplate.
  const layoutFitMode = selected?.fitMode ?? 'contain';
  const [showCuts, setShowCuts] = useState(true);
  const [showSafety, setShowSafety] = useState(true);

  // Auto-abrir el modal "Nuevo trabajo" cuando se queda en una sola tab vacia
  // (al arrancar la app, o tras cerrar la ultima tab que useTabs reemplaza
  // por una vacia nueva). Asi el usuario nunca ve un canvas vacio sin saber
  // que hacer. Guard 1: si ya abrimos para esta tab y el usuario lo cerro,
  // no lo abrimos de nuevo hasta que cambie a otra tab vacia distinta.
  // Guard 2: mientras useTabs todavia esta restaurando del disco, no
  // disparamos — sino se abriria el modal por un frame antes de que se
  // restauren las tabs persistidas.
  const autoOpenedForTabIdRef = useRef(null);
  useEffect(() => {
    if (tabsRestoring) return;
    if (tabs.length !== 1) return;
    const t = tabs[0];
    if (t.template || t.jobId) return;
    if (autoOpenedForTabIdRef.current === t.id) return;
    autoOpenedForTabIdRef.current = t.id;
    setNewTabModalOpen(true);
  }, [tabs, tabsRestoring]);

  // Sync inicial al arrancar: cuando termina de cargar las plantillas locales,
  // pulla el manifest remoto. Si trae cambios, refresca local y avisa con un
  // toast. Solo corre una vez, no entorpece nada si falla (red caida, etc).
  const syncedOnceRef = useRef(false);
  useEffect(() => {
    if (templatesLoading || syncedOnceRef.current) return;
    syncedOnceRef.current = true;
    runSyncWithToast({ silent: true });
    // Tambien pulleamos presets de hoja en silencio. No avisa nada si falla.
    syncPullPaperPresets().catch(() => {});
    // Y las calibraciones de color compartidas (otras PC las bajan al abrir).
    window.printlayout?.color?.syncPull?.().then((r) => {
      if (r && (r.added || r.updated || r.removed)) setColorRefreshTick((t) => t + 1);
    }).catch(() => {});
  }, [templatesLoading, syncPull, syncPullPaperPresets]);

  // PrintLayout vive en la bandeja por días: bajar cambios de calibración de color en
  // segundo plano cada 10 minutos (sin frenar nada; si la red falla, no pasa nada).
  useEffect(() => {
    const id = setInterval(() => {
      window.printlayout?.color?.syncPull?.().then((r) => {
        if (r && (r.added || r.updated || r.removed)) setColorRefreshTick((t) => t + 1);
      }).catch(() => {});
    }, 10 * 60 * 1000);
    return () => clearInterval(id);
  }, []);

  const handleShare = async (template) => {
    if (!template || sharing) return;
    setSharing(true);
    setToast(null);
    try {
      // Si la plantilla viene de un tab (id sintetico) pero esta backed por
      // una plantilla guardada (sourceTemplateId), primero pusheamos los
      // cambios locales del tab al store y despues compartimos esa version.
      let toShare = template;
      if (template.temporal && template.sourceTemplateId) {
        const {
          id: _ignoredId,
          temporal: _t,
          tabBacked: _tb,
          sourceTemplateId: _sti,
          ...rest
        } = template;
        toShare = await update({ ...rest, id: template.sourceTemplateId });
      }
      const r = await share(toShare);
      if (r?.ok) {
        // Reflejar sharedAt/sharedHash en el tab para que la UI muestre
        // "Compartida: Sí" y el boton diga "Subir cambios" sin reabrir.
        if (r.template) {
          updateActiveTab((tab) => {
            if (!tab.template) return {};
            if (tab.template.sourceTemplateId !== r.template.id
              && tab.template.id !== r.template.id) return {};
            return {
              template: {
                ...tab.template,
                sharedAt: r.template.sharedAt,
                sharedHash: r.template.sharedHash,
              },
            };
          });
        }
        setToast({
          kind: 'success',
          text: `Plantilla "${template.name}" compartida con el equipo.`,
        });
      } else {
        setToast({
          kind: 'error',
          text: `No se pudo compartir: ${r?.error || 'error desconocido'}`,
        });
      }
    } catch (err) {
      setToast({ kind: 'error', text: `Error al compartir: ${err.message}` });
    } finally {
      setSharing(false);
    }
  };

  // "Compartir todas": re-sube a las demás PC TODAS las plantillas que ya están
  // compartidas (con sus cambios actuales). Útil cuando Mariano edita varias de
  // una (ej. al cambiar el tamaño de papel). Secuencial: cada compartir toca el
  // manifest del repo, en serie no hay conflictos de sha. Reporta el resumen.
  const handleShareAll = async () => {
    if (sharingAll || sharing) return;
    const toShare = templates.filter((t) => t.sharedAt);
    if (toShare.length === 0) {
      setToast({ kind: 'info', text: 'No hay plantillas compartidas para actualizar.' });
      return;
    }
    if (!window.confirm(
      `Subir los cambios de ${toShare.length} plantilla(s) compartida(s) a TODAS las PC?\n\n`
      + 'Las otras computadoras las reciben al tocar "Actualizar" (o al abrir la app).',
    )) return;
    setSharingAll(true);
    let ok = 0;
    const failed = [];
    try {
      for (let i = 0; i < toShare.length; i++) {
        setToast({ kind: 'info', text: `Compartiendo plantillas… ${i + 1}/${toShare.length}` });
        try {
          const r = await share(toShare[i]);
          if (r?.ok) ok += 1; else failed.push(toShare[i].name);
        } catch (_) {
          failed.push(toShare[i].name);
        }
      }
      setToast({
        kind: failed.length ? 'error' : 'success',
        text: failed.length
          ? `Se compartieron ${ok} de ${toShare.length}. Fallaron: ${failed.slice(0, 6).join(', ')}${failed.length > 6 ? '…' : ''}.`
          : `${ok} plantilla(s) compartida(s). Las otras PC las reciben al Actualizar.`,
      });
    } finally {
      setSharingAll(false);
    }
  };

  // Blade offset para el plotter. Persiste en localStorage porque solo
  // cambia cuando se reemplaza fisicamente la cuchilla.
  const [bladeOffsetMm, setBladeOffsetMm] = useState(() => {
    const stored = parseFloat(localStorage.getItem('printlayout.bladeOffsetMm'));
    return Number.isFinite(stored) && stored > 0 ? stored : 0.25;
  });

  useEffect(() => {
    localStorage.setItem('printlayout.bladeOffsetMm', String(bladeOffsetMm));
  }, [bladeOffsetMm]);

  // Ajuste de dorso (mm): corrimiento fino del DORSO para compensar el desfase
  // que mete la impresora al dar vuelta la hoja a mano en doble faz. Es de ESTA
  // PC/impresora (por eso va en localStorage, como el blade offset). +X=derecha,
  // +Y=abajo. Se aplica solo al imprimir el dorso.
  const [backOffsetXmm, setBackOffsetXmm] = useState(() => {
    const s = parseFloat(localStorage.getItem('printlayout.backOffsetXmm'));
    return Number.isFinite(s) ? s : 0;
  });
  const [backOffsetYmm, setBackOffsetYmm] = useState(() => {
    const s = parseFloat(localStorage.getItem('printlayout.backOffsetYmm'));
    return Number.isFinite(s) ? s : 0;
  });
  useEffect(() => {
    localStorage.setItem('printlayout.backOffsetXmm', String(backOffsetXmm));
  }, [backOffsetXmm]);
  useEffect(() => {
    localStorage.setItem('printlayout.backOffsetYmm', String(backOffsetYmm));
  }, [backOffsetYmm]);

  // Modal de margen (solo para editar margen de plantilla existente).
  const [marginPrompt, setMarginPrompt] = useState(null);
  // { templateId, defaultValue } al marcar una plancha como oficial: pide el id
  // de catálogo (ej. "polaroid").
  const [oficialPrompt, setOficialPrompt] = useState(null);
  // Modal de subida de PDF (margen + doble faz).
  const [pdfUpload, setPdfUpload] = useState(null);
  // Modal de grilla rapida (plantilla en memoria, sin PDF).
  const [gridModalOpen, setGridModalOpen] = useState(false);
  // Dobble: receta por pestaña (templateId → receta resuelta) para re-render al
  // cambiar el fondo de carta o re-posar en otra plantilla; flag de ocupado.
  const dobbleRecetasRef = useRef(new Map());
  const [dobblePose, setDobblePose] = useState(null); // { receta } | null  (modal de posado abierto)
  const [gridForDobbleReceta, setGridForDobbleReceta] = useState(null); // receta esperando una plantilla nueva
  const [dobbleComboOpen, setDobbleComboOpen] = useState(false); // config del combo Mazo Dobble
  const [comboForReceta, setComboForReceta] = useState(null); // receta esperando un combo nuevo
  const [dobbleBusy, setDobbleBusy] = useState(false);
  // Editor de plantillas (botón "Plantillas" de la barra) + edición de medidas.
  const [templatesManagerOpen, setTemplatesManagerOpen] = useState(false);
  const [adaptSheetOpen, setAdaptSheetOpen] = useState(false);
  const [rotulosOpen, setRotulosOpen] = useState(false);
  const [sellosOpen, setSellosOpen] = useState(false);
  const [rotulosPlanchaOpen, setRotulosPlanchaOpen] = useState(false);
  // Precarga del armador: { planchaId, modeloId } (nuevo) o la receta completa
  // + { editing:true } (editar la pestaña activa).
  const [rotulosPlanchaInit, setRotulosPlanchaInit] = useState(null);
  const [editGeometryTemplate, setEditGeometryTemplate] = useState(null);
  const [quantitiesOpen, setQuantitiesOpen] = useState(false);
  const [poseFrontBackOpen, setPoseFrontBackOpen] = useState(false);
  const [deckSetsOpen, setDeckSetsOpen] = useState(false);
  // Imagen abierta en el editor.
  const [editingImageId, setEditingImageId] = useState(null);
  // Índice de celda (flat) desde donde se abrió el editor, para mostrar el
  // casillero REAL en medidas múltiples. null = se abrió desde el panel (sin
  // celda) → se busca la primera celda donde está asignada la imagen.
  const [editingCellIdx, setEditingCellIdx] = useState(null);
  // Imagen abierta en el modal de recorte manual.
  const [croppingImageId, setCroppingImageId] = useState(null);
  // Extraccion de imagenes desde PDF.
  const [extractingPdf, setExtractingPdf] = useState(false);
  const [pdfExtract, setPdfExtract] = useState(null); // { fileName, tmpDir, images }
  // Destino de las imagenes elegidas en el modal de PDF: null = panel Fotos (como
  // siempre); 'autopack'/'countpack' = alimentan el acomodar (mismo modal de PDF).
  const [pdfExtractDest, setPdfExtractDest] = useState(null);
  const [pdfExtractPending, setPdfExtractPending] = useState([]); // imagenes sueltas junto al PDF
  // Cola para importar VARIOS PDFs juntos (panel Fotos): se procesan de a uno
  // (abrir modal → elegir → confirmar → sigue el próximo). El ref evita que el
  // effect que avanza la cola dispare dos a la vez.
  const [pdfQueue, setPdfQueue] = useState([]);
  const pdfQueueBusyRef = useRef(false);
  // Auto-acomodar imagenes.
  const [autoPackFiles, setAutoPackFiles] = useState(null);
  // Cache de contornos por imagen+tolerancia (modo corte "Contorno"): ajustar
  // sangrado/huecos no re-traza, solo re-mapea.
  const contourCacheRef = useRef(new Map());
  // Acomodar por cantidad (N por hoja, maximo tamano).
  const [countPackFiles, setCountPackFiles] = useState(null);
  // Medidas múltiples (receta de casilleros de distintos tamaños) y Fotos con medida.
  const [multiSizeOpen, setMultiSizeOpen] = useState(false);
  const [photoSizeFiles, setPhotoSizeFiles] = useState(null);
  // Imagenes precargadas que se asignan a una plantilla recien creada.
  const [pendingAutoAssign, setPendingAutoAssign] = useState(null); // { templateId, images }
  const processedAutoAssignRef = useRef(null); // guard idempotencia (StrictMode doble-run)

  // ---- Jobs / Tabs ----
  // currentJobId/Name/isDirty viven en la tab activa.
  const currentJobId = activeTab?.jobId ?? null;
  const currentJobName = activeTab?.name ?? null;
  const isDirty = activeTab?.isDirty ?? false;
  const [saveJobModal, setSaveJobModal] = useState(null); // null | { saveAs: bool }
  const [jobsListOpen, setJobsListOpen] = useState(false);
  // Modal "Nuevo trabajo" (hub central de creacion).
  const [newTabModalOpen, setNewTabModalOpen] = useState(false);
  // Estado a aplicar al layout cuando un nuevo template termine de montar
  // (cambio de tab o abrir job). Mismo patron que pendingAutoAssign.
  // Cola: varias tabs pueden estar esperando que se les vuelque el layout
  // (p.ej. un pedido multi-tamaño abre varias a la vez). Cada entrada se aplica
  // cuando su templateId pasa a ser el activo.
  const [pendingTabLoads, setPendingTabLoads] = useState([]);
  // Confirm modal para cerrar tab dirty.
  const [closeTabConfirm, setCloseTabConfirm] = useState(null); // { id, name }
  // Ignora el primer fire del mutationTick effect (el initial render).
  const lastMutationTickRef = useRef(layout.mutationTick);

  // Helper para abrir un raw template en la tab actual (si vacia) o en una nueva.
  // initialLayout = { images?, assignmentsFront?, assignmentsBack?, minPages? }
  // si viene, se aplica via pendingTabLoad despues del cambio de template.
  const openInTab = useCallback((rawTemplate, opts = {}) => {
    const { name, jobId = null, forceNew = false, initialLayout = null } = opts;
    // "Tamaño de hoja" con el que abre: el que trae el trabajo (opts.customPaper,
    // ver jobPaper.js) o, si no lo trae, el fijo de la plantilla.
    const hojaInicial = Object.prototype.hasOwnProperty.call(opts, 'customPaper')
      ? (opts.customPaper ?? null)
      : (rawTemplate?.customPaper ?? null);
    const empty = !!activeTab && !activeTab.template && !activeTab.jobId;
    const reuse = !forceNew && empty;
    dbg(`[open] openInTab rawTplId=${rawTemplate?.id ?? '-'} forceNew=${forceNew} reuse=${reuse} activeTab=${activeTab?.id ?? '-'} initImages=${initialLayout?.images?.length ?? 0}`);

    // Si el raw template viene con id "real" (no sintetico de tab/job), lo
    // guardamos como sourceTemplateId. Asi PropertiesSidebar puede ocultar
    // el boton "Guardar como plantilla" cuando ya esta en el store.
    const rawId = rawTemplate?.id;
    const sourceTemplateId = rawId
      && typeof rawId === 'string'
      && !rawId.startsWith('tabtpl_')
      && !rawId.startsWith('jobtpl_')
      ? rawId
      : undefined;

    const buildTpl = (tplId) => {
      if (!rawTemplate) return null;
      const t = { ...rawTemplate, id: tplId, temporal: true, tabBacked: true };
      if (sourceTemplateId) t.sourceTemplateId = sourceTemplateId;
      // Plancha de tags abierta desde la lista: cada trabajo lleva SU nombre de
      // corte (ver el efecto que lo genera), nunca uno heredado de la plantilla.
      if (sourceTemplateId && isTagSheet(t)) { delete t.cutId; delete t.cutIdManual; }
      return t;
    };

    let tabId;
    let tplId;
    if (reuse) {
      tabId = activeTab.id;
      tplId = `tabtpl_${tabId}`;
      updateActiveTab({
        template: buildTpl(tplId),
        name: name ?? activeTab.name,
        jobId,
        isDirty: false,
        viewingFace: 'front',
        currentPage: 0,
        // La plantilla puede traer su propio "Tamaño de hoja" fijo (customPaper):
        // se aplica al abrir. Si no, arranca en null (= tamaño de la plantilla).
        // Un trabajo guardado trae el suyo (hojaInicial).
        customPaper: hojaInicial,
      });
    } else {
      tabId = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      tplId = `tabtpl_${tabId}`;
      createTab({
        id: tabId,
        template: buildTpl(tplId),
        name,
        jobId,
        isDirty: false,
        customPaper: hojaInicial,
      });
    }

    if (initialLayout) {
      const entry = {
        templateId: tplId,
        images: initialLayout.images || [],
        assignmentsFront: initialLayout.assignmentsFront || [],
        assignmentsBack: initialLayout.assignmentsBack || [],
        minPages: initialLayout.minPages ?? 1,
      };
      setPendingTabLoads((prev) => [
        ...prev.filter((p) => p.templateId !== tplId),
        entry,
      ]);
    }
    return tabId;
  }, [activeTab, updateActiveTab, createTab]);

  // Rótulos: el armador confirmó una receta → arma la HOJA (template + 3 PNG por
  // tamaño) y la vuelca en una PESTAÑA normal. Si spec.editing, re-arma la MISMA
  // pestaña; si no, abre una nueva. El corte .plt fijo se asegura acá (idempotente).
  const handleRotulosSubmit = useCallback(async (spec) => {
    setRotulosPlanchaOpen(false);
    setRotulosPlanchaInit(null);
    setToast({ kind: 'info', text: 'Armando plancha de rótulos…' });
    try {
      const sheet = await buildRotulosSheet(spec);
      try {
        await window.printlayout.qrcut.ensureBaseCut({
          planchaId: sheet.template.cutId,
          cortes: sheet.template.cortes,
          pageWidthMm: sheet.template.pageWidthMm,
          pageHeightMm: sheet.template.pageHeightMm,
          markMarginMm: sheet.template.markMarginMm,
          // Rótulos: la app dibuja las marcas como L (drawCornerMarks) → L.
          markType: PLT_MARK_L,
          bladeOffsetMm,
        });
      } catch { /* best-effort: el .plt no bloquea armar la pestaña */ }

      const initialLayout = {
        images: sheet.images,
        assignmentsFront: sheet.assignmentsFront,
        assignmentsBack: [],
        minPages: 1,
      };
      if (spec.editing && activeTab?.id) {
        // Re-armar EN LA MISMA pestaña: id nuevo del template → el layout se
        // resetea limpio (soporta cambio de tipo de plancha) y luego se cargan
        // los PNG + asignaciones nuevas.
        const tplId = `tabtpl_${activeTab.id}_${Date.now().toString(36)}`;
        updateActiveTab({
          template: { ...sheet.template, id: tplId, temporal: true, tabBacked: true },
          name: sheet.template.name,
          isDirty: false,
        });
        setPendingTabLoads((prev) => [
          ...prev.filter((p) => p.templateId !== tplId),
          { templateId: tplId, ...initialLayout },
        ]);
      } else {
        openInTab(sheet.template, { name: sheet.template.name, forceNew: true, initialLayout });
      }
      const n = sheet.assignmentsFront.filter(Boolean).length;
      setToast({ kind: 'success', text: `Plancha de rótulos armada (${n} rótulos).` });
    } catch (e) {
      setToast({ kind: 'error', text: `No se pudo armar la plancha: ${e.message}` });
    }
  }, [openInTab, activeTab, updateActiveTab, bladeOffsetMm]);

  // === Dobble: importar mazo (recta-dobble-deck) → POSAR sobre una plantilla ===
  // Ya no arma la hoja solo: abre el modal de posado para elegir (o crear) una
  // plantilla redonda. La plantilla define hoja/márgenes/separación/⌀ de celda/
  // corte; el ⌀ de la carta sale de la celda. Mismo principio que stickers.
  const handleImportDobble = useCallback(async () => {
    try {
      const r = await window.printlayout.dobble.importRecipe();
      if (!r || r.canceled) return;
      if (!r.ok) { setToast({ kind: 'error', text: `No se pudo importar: ${r.error}` }); return; }
      const val = validarReceta(r.receta);
      if (!val.ok) { setToast({ kind: 'error', text: `Receta inválida: ${val.errores.join(' · ')}` }); return; }
      if (val.avisos?.length) setToast({ kind: 'info', text: val.avisos.join(' · ') });
      setDobblePose({ receta: r.receta });
    } catch (err) {
      setToast({ kind: 'error', text: `Error importando: ${err.message}` });
    }
  }, []);

  // Posa una receta sobre una plantilla concreta (guardada o recién creada).
  // Abre una pestaña nueva con la plantilla + las cartas posadas y guarda la
  // receta (por tab) para re-renderizar al cambiar el fondo o re-posar.
  const poseDobbleOnTemplate = useCallback(async (template, receta) => {
    if (!template || !receta) return;
    setDobbleBusy(true);
    try {
      const fondo = template.dobbleFondo || {};
      const { spec, error, warning } = await buildDobbleJob(receta, {
        template,
        fondo: fondo.color,
        fondoImagen: fondo.imagen,
      });
      if (!spec) { setToast({ kind: 'error', text: error || 'No se pudo posar el mazo.' }); return; }
      const tabId = openInTab(spec.template, {
        name: spec.name,
        forceNew: true,
        initialLayout: {
          images: spec.images,
          assignmentsFront: spec.assignmentsFront,
          assignmentsBack: spec.assignmentsBack,
          minPages: spec.minPages,
        },
      });
      dobbleRecetasRef.current.set(`tabtpl_${tabId}`, receta);
      const d = spec.template.dobble;
      const resumen = d.combo
        ? `Mazo posado en combo: ${Math.min(d.cardCells, d.cartas)}/${d.cartas} cartas en ${d.pages} hojas${d.doubleSided ? ' (doble faz)' : ''}.`
        : `Mazo posado: ${d.cartas} cartas (⌀ ${d.diametroMM} mm), ${d.cellsPerPage}/hoja, ${spec.minPages} hoja(s).`;
      // No truncar en silencio: si sobran cartas, avisamos (kind info).
      setToast(warning
        ? { kind: 'info', text: `${resumen} ⚠ ${warning}` }
        : { kind: 'success', text: resumen });
    } catch (err) {
      setToast({ kind: 'error', text: `Error posando: ${err.message}` });
    } finally {
      setDobbleBusy(false);
    }
  }, [openInTab]);

  // Elegir una plantilla guardada desde el modal de posado.
  const handlePosePickTemplate = useCallback((templateId) => {
    const tpl = templates.find((t) => t.id === templateId);
    const receta = dobblePose?.receta;
    setDobblePose(null);
    if (!tpl || !receta) return;
    poseDobbleOnTemplate(tpl, receta);
  }, [templates, dobblePose, poseDobbleOnTemplate]);

  // Crear una plantilla redonda nueva y posar encima: dejamos la receta pendiente
  // y abrimos la grilla rápida (arranca en modo círculo).
  const handlePoseCreateTemplate = useCallback(() => {
    const receta = dobblePose?.receta;
    setDobblePose(null);
    if (!receta) return;
    setGridForDobbleReceta(receta);
    setGridModalOpen(true);
  }, [dobblePose]);

  // Armar un combo Mazo Dobble (3 hojas): dejamos la receta pendiente y abrimos
  // el config del combo (elegir 2 plantillas de Corel).
  const handlePoseCreateCombo = useCallback(() => {
    const receta = dobblePose?.receta;
    setDobblePose(null);
    setComboForReceta(receta || null);
    setDobbleComboOpen(true);
  }, [dobblePose]);

  // Confirmar el combo: arma la plantilla multi-hoja (pages=[A,A,B]), la GUARDA en
  // el store (reutilizable) y posa el mazo pendiente encima.
  const handleCreateCombo = useCallback(async ({ aId, bId, name }) => {
    const A = templates.find((t) => t.id === aId);
    const B = templates.find((t) => t.id === bId);
    const receta = comboForReceta;
    setDobbleComboOpen(false);
    setComboForReceta(null);
    if (!A || !B) { setToast({ kind: 'error', text: 'Faltan las plantillas del combo.' }); return; }
    const { template: combo, error } = buildComboTemplate(A, B, { name });
    if (!combo) { setToast({ kind: 'error', text: error || 'No se pudo armar el combo.' }); return; }
    setDobbleBusy(true);
    try {
      const saved = await update(combo);
      setToast({ kind: 'success', text: `Combo "${saved.name}" guardado (3 hojas). Ya podés reusarlo.` });
      if (receta) await poseDobbleOnTemplate(saved, receta);
    } catch (err) {
      setToast({ kind: 'error', text: `No se pudo guardar el combo: ${err.message}` });
    } finally {
      setDobbleBusy(false);
    }
  }, [templates, comboForReceta, update, poseDobbleOnTemplate]);

  // Re-posar el mazo de la pestaña activa en otra plantilla (sin re-elegir el .json).
  const handleReposeDobble = useCallback(() => {
    const t = activeTab?.template;
    const receta = t ? dobbleRecetasRef.current.get(t.id) : null;
    if (!receta) {
      setToast({ kind: 'error', text: 'No tengo la receta de este mazo (reimportá el .json).' });
      return;
    }
    setDobblePose({ receta });
  }, [activeTab]);

  // Cambiar el fondo de carta (color o imagen) de la pestaña Dobble activa:
  // re-renderiza TODAS las cartas con el nuevo fondo, lo persiste con la plantilla
  // (si la pestaña referencia una guardada) y recarga el layout.
  const applyDobbleFondo = useCallback(async (nextFondo) => {
    const tpl = activeTab?.template;
    if (!tpl?.dobble) return;
    const receta = dobbleRecetasRef.current.get(tpl.id);
    if (!receta) {
      setToast({ kind: 'error', text: 'No tengo la receta de este mazo (reimportá el .json).' });
      return;
    }
    const fondo = {};
    if (nextFondo?.color) fondo.color = nextFondo.color;
    if (nextFondo?.imagen) fondo.imagen = nextFondo.imagen;
    const fondoOut = Object.keys(fondo).length ? fondo : undefined;
    const tabDelCambio = activeTabIdRef.current;
    setDobbleBusy(true);
    try {
      const { spec, error } = await buildDobbleJob(receta, {
        template: { ...tpl, dobbleFondo: fondoOut },
        fondo: fondo.color,
        fondoImagen: fondo.imagen,
        dobleFaz: tpl.dobble.doubleSided,
        dpi: tpl.dobble.dpi,
      });
      if (!spec) { setToast({ kind: 'error', text: error || 'No se pudo aplicar el fondo.' }); return; }
      // Rehacer las cartas tarda: si mientras tanto se cambió de pestaña, NO se
      // vuelca en la que quedó abierta (pisaba otro trabajo).
      if (activeTabIdRef.current !== tabDelCambio) {
        setToast({ kind: 'error', text: 'Cambiaste de pestaña mientras se rehacían las cartas: el fondo no se aplicó. Volvé a la pestaña del mazo y elegilo de nuevo.' });
        return;
      }
      updateActiveTab({ template: { ...spec.template, id: tpl.id, temporal: true, tabBacked: true }, isDirty: true });
      layout.loadFromJob({
        images: spec.images,
        assignmentsFront: spec.assignmentsFront,
        assignmentsBack: spec.assignmentsBack,
        minPages: spec.minPages,
      });
      if (tpl.sourceTemplateId) {
        const storeTpl = templates.find((t) => t.id === tpl.sourceTemplateId);
        if (storeTpl) update({ ...storeTpl, dobbleFondo: fondoOut }).catch(() => {});
      }
    } catch (err) {
      setToast({ kind: 'error', text: `Error aplicando fondo: ${err.message}` });
    } finally {
      setDobbleBusy(false);
    }
  }, [activeTab, updateActiveTab, layout, templates, update]);

  // Helpers de fondo de carta: parten del fondo actual y cambian una clave.
  const dobbleFondoActual = () => activeTab?.template?.dobbleFondo || {};
  const handleDobbleColor = useCallback((color) => {
    applyDobbleFondo({ ...dobbleFondoActual(), color });
  }, [applyDobbleFondo, activeTab]);
  const handleDobbleImage = useCallback((dataUrl) => {
    applyDobbleFondo({ ...dobbleFondoActual(), imagen: dataUrl });
  }, [applyDobbleFondo, activeTab]);
  const handleDobbleClearImage = useCallback(() => {
    const { imagen, ...rest } = dobbleFondoActual();
    applyDobbleFondo(rest);
  }, [applyDobbleFondo, activeTab]);

  // Cambiar el fondo de CAJA (imagen que cubre toda la celda 'caja') del mazo
  // activo: re-renderiza todo con buildDobbleJob({ caja }), persiste
  // template.cajaFondo y recarga el layout. Calcado de applyDobbleFondo.
  const applyDobbleCaja = useCallback(async (nextCaja) => {
    const tpl = activeTab?.template;
    if (!tpl?.dobble) return;
    const receta = dobbleRecetasRef.current.get(tpl.id);
    if (!receta) {
      setToast({ kind: 'error', text: 'No tengo la receta de este mazo (reimportá el .json).' });
      return;
    }
    const caja = {};
    if (nextCaja?.color) caja.color = nextCaja.color;
    if (nextCaja?.imagen) caja.imagen = nextCaja.imagen;
    const cajaOut = Object.keys(caja).length ? caja : undefined;
    // El render de la carta lee el fondo de opts.fondo/fondoImagen (no del
    // template), así que lo reinyectamos para no perder el fondo de carta.
    const fondoActual = tpl.dobbleFondo || {};
    const tabDelCambio = activeTabIdRef.current;
    setDobbleBusy(true);
    try {
      const { spec, error } = await buildDobbleJob(receta, {
        template: { ...tpl, cajaFondo: cajaOut },
        caja,
        fondo: fondoActual.color,
        fondoImagen: fondoActual.imagen,
        dobleFaz: tpl.dobble.doubleSided,
        dpi: tpl.dobble.dpi,
      });
      if (!spec) { setToast({ kind: 'error', text: error || 'No se pudo aplicar la caja.' }); return; }
      if (activeTabIdRef.current !== tabDelCambio) {
        setToast({ kind: 'error', text: 'Cambiaste de pestaña mientras se rehacían las cartas: la caja no se aplicó. Volvé a la pestaña del mazo y elegila de nuevo.' });
        return;
      }
      updateActiveTab({ template: { ...spec.template, id: tpl.id, temporal: true, tabBacked: true }, isDirty: true });
      layout.loadFromJob({
        images: spec.images,
        assignmentsFront: spec.assignmentsFront,
        assignmentsBack: spec.assignmentsBack,
        minPages: spec.minPages,
      });
      if (tpl.sourceTemplateId) {
        const storeTpl = templates.find((t) => t.id === tpl.sourceTemplateId);
        if (storeTpl) update({ ...storeTpl, cajaFondo: cajaOut }).catch(() => {});
      }
    } catch (err) {
      setToast({ kind: 'error', text: `Error aplicando la caja: ${err.message}` });
    } finally {
      setDobbleBusy(false);
    }
  }, [activeTab, updateActiveTab, layout, templates, update]);

  // Helpers de caja: parten de la caja actual y cambian una clave.
  const dobbleCajaActual = () => activeTab?.template?.cajaFondo || {};
  const handleDobbleCaja = useCallback((dataUrl) => {
    applyDobbleCaja({ ...dobbleCajaActual(), imagen: dataUrl });
  }, [applyDobbleCaja, activeTab]);
  const handleDobbleClearCaja = useCallback(() => {
    const { imagen, ...rest } = dobbleCajaActual();
    applyDobbleCaja(rest);
  }, [applyDobbleCaja, activeTab]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  useEffect(() => {
    setCurrentPage(0);
  }, [selected?.id]);

  useEffect(() => {
    if (currentPage >= layout.pageCount) {
      setCurrentPage(Math.max(0, layout.pageCount - 1));
    }
  }, [layout.pageCount, currentPage]);

  // Atajos de teclado: Delete/Backspace borra la celda seleccionada.
  // Guards reforzados: chequeamos closest() del target y tambien
  // document.activeElement, porque cuando un input controlado se vacia React
  // puede disparar eventos donde target es el input pero activeElement ya no,
  // o viceversa. Sin ambas guards, vaciar un input con Backspace podia derivar
  // en clearCell() y comportamientos raros con el foco.
  useEffect(() => {
    if (layout.selectedCell === null || !selected) return;
    const SELECTOR = 'input, textarea, select, [contenteditable="true"]';
    function onKey(e) {
      const t = e.target;
      if (t && typeof t.closest === 'function' && t.closest(SELECTOR)) return;
      const active = document.activeElement;
      if (active && typeof active.matches === 'function' && active.matches(SELECTOR)) return;
      // Con una ventana abierta encima, Supr es de esa ventana: no borra el
      // casillero elegido de atrás (m9.12).
      if (windowOpen()) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        layout.clearCell(layout.selectedCell);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [layout, selected]);

  // Atajos de jobs y tabs:
  //   Ctrl+S = guardar, Ctrl+Shift+S = guardar como, Ctrl+O = abrir lista
  //   Ctrl+T = nueva tab vacia, Ctrl+W = cerrar tab activa
  //   Ctrl+Tab = siguiente tab, Ctrl+Shift+Tab = anterior
  //   Ctrl+1..9 = ir al tab N (1-indexed)
  // Guard: no disparar si el usuario esta tipeando en un input.
  useEffect(() => {
    const SELECTOR = 'input, textarea, select, [contenteditable="true"]';
    function onKey(e) {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      const isTab = e.key === 'Tab';
      const isDigit = /^[1-9]$/.test(e.key);
      if (!isTab && !isDigit && key !== 's' && key !== 'o' && key !== 't' && key !== 'w') return;
      const t = e.target;
      if (t && typeof t.closest === 'function' && t.closest(SELECTOR)) return;
      const active = document.activeElement;
      if (active && typeof active.matches === 'function' && active.matches(SELECTOR)) return;
      // Con una ventana abierta encima (imprimir, editor, avisos…) no se cierra
      // ni se cambia de pestaña, ni se guarda/abre por atajo: se terminaba
      // imprimiendo o guardando otro trabajo (m9.12).
      if (windowOpen()) { e.preventDefault(); return; }
      if (key === 's') {
        e.preventDefault();
        if (!selected) return;
        if (e.shiftKey) handleSaveJobAs();
        else handleSaveJobShortcut();
      } else if (key === 'o') {
        e.preventDefault();
        handleOpenJobsList();
      } else if (key === 't') {
        e.preventDefault();
        setNewTabModalOpen(true);
      } else if (key === 'w') {
        e.preventDefault();
        requestCloseTab(activeTabId);
      } else if (isTab) {
        e.preventDefault();
        const idx = tabs.findIndex((tt) => tt.id === activeTabId);
        if (idx < 0 || tabs.length < 2) return;
        const delta = e.shiftKey ? -1 : 1;
        const nextIdx = (idx + delta + tabs.length) % tabs.length;
        switchTab(tabs[nextIdx].id);
      } else if (isDigit) {
        e.preventDefault();
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < tabs.length) switchTab(tabs[idx].id);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, currentJobId, currentJobName, isDirty, tabs, activeTabId, layout.images, layout.assignmentsFront, layout.assignmentsBack, layout.minPages]);

  // Atajos globales de undo/redo: Ctrl+Z deshace, Ctrl+Y rehace.
  // Mismas guards que el listener de Delete/Backspace: si el usuario esta
  // tipeando en un input, no interceptamos (asi el navegador hace su undo
  // nativo del texto).
  // Con una ventana abierta encima (editor de imagen, Imprimir…) tampoco: el
  // Ctrl+Z es de esa ventana, no de la hoja de atrás (ver undoRedoAction).
  useEffect(() => {
    function onKey(e) {
      const accion = undoRedoAction(e);
      if (!accion) return;
      e.preventDefault();
      if (accion === 'undo') layout.undo();
      else layout.redo();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [layout]);

  const handleUploadPdf = (file) => {
    if (uploading) return;
    setPdfUpload({ file });
  };

  // Arma lo que se guarda de la pestaña `tabId` (por defecto la que está en
  // pantalla). Una pestaña que NO es la activa se arma con SU trabajo (el que
  // el editor tiene en memoria, o el del disco si no se abrió en esta sesión):
  // antes se armaba siempre con lo de la pantalla, y "Guardar y cerrar" sobre
  // otra pestaña escribía el trabajo equivocado en su archivo.
  // → { payload, tab } o null (con aviso) si no hay nada que guardar.
  const buildJobPayloadFor = async (tabId, name, existingId = null) => {
    const tab = tabs.find((t) => t.id === tabId);
    if (!tab?.template) {
      setToast({ kind: 'error', text: 'No hay plantilla activa para guardar.' });
      return null;
    }
    let work = layout.workOf(tab.template.id);
    if (!work) {
      try {
        const disco = await window.printlayout?.workStates?.load?.(tab.template.id);
        work = disco && Array.isArray(disco.images)
          ? disco
          : { images: [], assignmentsFront: [], assignmentsBack: [], minPages: 1 };
      } catch (err) {
        setToast({ kind: 'error', text: `No se pudo leer el trabajo de "${tab.name || 'la pestaña'}": ${err?.message || err}` });
        return null;
      }
    }
    return {
      tab,
      payload: {
        id: existingId || undefined,
        name,
        template: { ...tab.template },
        images: work.images || [],
        assignmentsFront: work.assignmentsFront || [],
        assignmentsBack: work.assignmentsBack || [],
        minPages: work.minPages ?? 1,
        // "Tamaño de hoja" elegido en la pestaña (null = el de la plantilla).
        // Antes no se guardaba y al reabrir el trabajo se perdía.
        customPaper: tab.customPaper ?? null,
      },
    };
  };

  // Las tres formas de guardar devuelven true si quedó guardado.
  const persistJob = async (name, { reuseId, tabId = activeTabId }) => {
    const tabAntes = tabs.find((t) => t.id === tabId);
    const armado = await buildJobPayloadFor(tabId, name, reuseId ? (tabAntes?.jobId ?? null) : null);
    if (!armado) return false;
    const r = await saveJobToDisk(armado.payload);
    if (!r?.ok) {
      setToast({
        kind: 'error',
        text: `No se pudo guardar el trabajo: ${r?.error ?? 'error'}`,
      });
      return false;
    }
    updateTab(tabId, {
      jobId: r.job.id,
      name: r.job.name,
      isDirty: false,
    });
    if (tabId === activeTabId) lastMutationTickRef.current = layout.mutationTick;
    setToast({
      kind: 'success',
      text: reuseId && tabAntes?.jobId
        ? `Trabajo "${r.job.name}" actualizado.`
        : `Trabajo "${r.job.name}" guardado.`,
    });
    return true;
  };

  // Reescribe el job en el path que ya tiene la tab (tras un Save As previo).
  const persistJobToPath = async (filePath, name, { tabId = activeTabId } = {}) => {
    const armado = await buildJobPayloadFor(tabId, name);
    if (!armado) return false;
    dbg(`[save] persistJobToPath tab=${tabId} tpl=${armado.tab.template?.id ?? '-'} path="${filePath}" images=${armado.payload.images.length}`);
    const r = await window.printlayout.jobs.saveToPath(filePath, armado.payload);
    if (!r?.ok) {
      setToast({
        kind: 'error',
        text: `No se pudo guardar: ${r?.error ?? 'error'}`,
      });
      return false;
    }
    updateTab(tabId, { isDirty: false });
    if (tabId === activeTabId) lastMutationTickRef.current = layout.mutationTick;
    setToast({ kind: 'success', text: `Guardado en ${r.path}`, path: r.path });
    return true;
  };

  // Abre el file picker y guarda al path elegido. Recibe defaultName para
  // pre-poblar el dialog. Si el usuario cancela, devuelve sin tocar nada.
  const persistJobAs = async (defaultName, { closeAfterId, tabId = activeTabId } = {}) => {
    const armado = await buildJobPayloadFor(tabId, defaultName);
    if (!armado) return false;
    // Primero se elige DÓNDE y recién después se escribe: si ese archivo ya está
    // abierto en OTRA pestaña, guardar encima dejaba las dos apuntando al mismo
    // .pljob (al guardar en una se pisaba lo de la otra). Ahí no se guarda.
    // Si la pestaña ya está guardada, la ventana abre en la carpeta de ese
    // archivo; si no, en la última carpeta donde se guardó un trabajo.
    const jobPathActual = tabs.find((t) => t.id === tabId)?.jobPath || null;
    const elegido = await window.printlayout.jobs.pickSavePath(defaultName, jobPathActual);
    if (elegido?.canceled) return false;
    if (!elegido?.ok || !elegido.path) {
      setToast({ kind: 'error', text: `No se pudo guardar: ${elegido?.error ?? 'error'}` });
      return false;
    }
    const otra = choqueGuardarComo(tabs, tabId, elegido.path);
    if (otra) {
      dbg(`[save] Guardar como: "${elegido.path}" ya está abierto en la pestaña ${otra.id} → no se guarda`);
      setToast({
        kind: 'error',
        text: `“${otra.name || 'Ese archivo'}” ya está abierto en otra pestaña: no se guardó encima. Elegí otro nombre, o cerrá esa pestaña y volvé a guardar.`,
      });
      return false;
    }
    const r = await window.printlayout.jobs.saveToPath(elegido.path, armado.payload);
    if (!r?.ok) {
      setToast({ kind: 'error', text: `No se pudo guardar: ${r?.error ?? 'error'}` });
      return false;
    }
    // Nombre = basename del path sin extension.
    const baseName = r.path.replace(/^.*[\\/]/, '').replace(/\.(pljob|json)$/i, '');
    updateTab(tabId, {
      jobPath: r.path,
      jobId: null,
      name: baseName,
      isDirty: false,
    });
    if (tabId === activeTabId) lastMutationTickRef.current = layout.mutationTick;
    setToast({ kind: 'success', text: `Guardado en ${r.path}`, path: r.path });
    if (closeAfterId) closeTab(closeAfterId);
    return true;
  };

  const handleSaveJobShortcut = () => {
    if (!selected) return;
    const tab = tabs.find((t) => t.id === activeTabId);
    if (tab?.jobPath) {
      // Tab guardada con file picker: reescribir en el mismo path.
      persistJobToPath(tab.jobPath, tab.name || 'Sin titulo');
    } else if (currentJobId) {
      // Legacy: tab guardada en userData/jobs/ — reusar id.
      persistJob(currentJobName || 'Sin titulo', { reuseId: true });
    } else {
      // Primera vez: abrir file picker.
      persistJobAs(currentJobName || 'Sin titulo');
    }
  };

  // "Guardar como": de la pestaña activa o de la que se eligió con clic derecho.
  const handleSaveJobAs = (tabId = activeTabId) => {
    const tab = tabs.find((t) => t.id === tabId);
    if (!tab?.template) return;
    persistJobAs(tab.name || 'Sin titulo', { tabId });
  };

  const submitSaveJob = async ({ name }) => {
    const isSaveAs = saveJobModal?.saveAs;
    const closeAfterId = saveJobModal?.closeAfterId;
    setSaveJobModal(null);
    // Save As: siempre crea nuevo (no reusa id). "Guardar" comun reusa si hay.
    const ok = await persistJob(name, { reuseId: !isSaveAs });
    if (ok && closeAfterId) closeTab(closeAfterId);
  };

  const performOpenJob = async (jobId) => {
    setJobsListOpen(false);
    // Ya abierto en una pestaña: vamos a esa (como el botón Abrir). Abrirlo otra
    // vez dejaba dos pestañas del mismo trabajo y al guardar una pisaba la otra.
    const yaAbierta = pestanaConJobId(tabs, jobId);
    if (yaAbierta) {
      dbg(`[open] lista: jobId=${jobId} ya estaba abierto → voy a la pestaña ${yaAbierta.id}`);
      switchTab(yaAbierta.id);
      setToast({ kind: 'info', text: `“${yaAbierta.name || 'Ese trabajo'}” ya estaba abierto.` });
      return;
    }
    const job = await loadJobFromDisk(jobId);
    if (!job) {
      setToast({ kind: 'error', text: 'No se pudo leer el trabajo.' });
      return;
    }
    if (!job.template) {
      setToast({ kind: 'error', text: 'El trabajo no tiene plantilla.' });
      return;
    }
    dbg(`[open] pljob desde lista jobId=${jobId} jobTplId=${job.template?.id ?? '-'} images=${job.images?.length ?? 0} | tabsAbiertas=${tabs.length} activa=${activeTabId}`);
    // Abrir el job en una tab. forceNew=true para no pisar la tab actual
    // si el usuario ya esta trabajando — cada job vive en su propia tab.
    openInTab(job.template, {
      name: job.name,
      jobId: job.id,
      forceNew: true,
      customPaper: customPaperAlAbrir(job),
      initialLayout: {
        images: job.images || [],
        assignmentsFront: job.assignmentsFront || [],
        assignmentsBack: job.assignmentsBack || [],
        minPages: job.minPages ?? 1,
      },
    });
  };

  const handleOpenJob = (jobId) => {
    // Tab nueva (o la que ya lo tenía abierto). No hace falta confirmar dirty
    // (no pisamos nada).
    performOpenJob(jobId);
  };

  // Abre un .pljob desde el filesystem via showOpenDialog. La tab resultante
  // tiene jobPath seteado, asi Ctrl+S sobreescribe el mismo archivo.
  const handleOpenJobFromFile = async () => {
    const r = await window.printlayout.jobs.openFromFile();
    if (r?.canceled) return;
    if (!r?.ok || !r.job) {
      setToast({ kind: 'error', text: `No se pudo abrir: ${r?.error ?? 'archivo invalido'}` });
      return;
    }
    // Si ese MISMO archivo ya está abierto, vamos a esa pestaña en vez de abrir
    // otra (auditoría M4.11): con dos, guardar en una pisaba lo de la otra.
    const yaAbierta = pestanaConJob(tabs, r.path);
    if (yaAbierta) {
      dbg(`[open] Abrir: "${r.path}" ya estaba abierto → voy a la pestaña ${yaAbierta.id}`);
      switchTab(yaAbierta.id);
      setToast({ kind: 'info', text: `“${yaAbierta.name || 'Ese trabajo'}” ya estaba abierto.` });
      return;
    }
    const job = r.job;
    if (!job.template) {
      setToast({ kind: 'error', text: 'El archivo no es un trabajo valido.' });
      return;
    }
    dbg(`[open] pljob desde archivo path="${r.path}" jobTplId=${job.template?.id ?? '-'} src=${job.template?.sourceTemplateId ?? '-'} images=${job.images?.length ?? 0} | tabsAbiertas=${tabs.length} activa=${activeTabId}`);
    const baseName = r.path.replace(/^.*[\\/]/, '').replace(/\.(pljob|json)$/i, '');
    const newTabId = openInTab(job.template, {
      name: job.name || baseName,
      forceNew: true,
      customPaper: customPaperAlAbrir(job),
      initialLayout: {
        images: job.images || [],
        assignmentsFront: job.assignmentsFront || [],
        assignmentsBack: job.assignmentsBack || [],
        minPages: job.minPages ?? 1,
      },
    });
    // Asignamos jobPath al tab NUEVO por su id explícito (openInTab lo devuelve).
    // Antes se hacía con updateActiveTab dentro de un setTimeout: ese closure
    // capturaba el activeTabId VIEJO (la pestaña anterior), así que el jobPath
    // caía en la pestaña equivocada → al guardar (Ctrl+S) se pisaba el .pljob de
    // otra pestaña. updateTab apunta por id y encola después del createTab.
    if (newTabId) updateTab(newTabId, { jobPath: r.path, isDirty: false });
  };

  // Abre un .pljob desde una RUTA ya conocida (doble clic en el archivo, que el
  // main reenvía). Mismo armado que handleOpenJobFromFile pero sin file picker.
  const openJobFromPath = async (filePath) => {
    if (!filePath) return;
    dbg(`[open] doble clic en .pljob path="${filePath}" | tabsAbiertas=${tabs.length} activa=${activeTabId}`);
    // Si ese MISMO archivo ya está abierto, no armamos una pestaña repetida: te
    // llevamos a la que ya tenías. Dos pestañas apuntando al mismo .pljob es un
    // problema real — al guardar en una se pisa lo que hiciste en la otra.
    const yaAbierta = pestanaConJob(tabs, filePath);
    if (yaAbierta) {
      dbg(`[open] ya estaba abierto → voy a la pestaña ${yaAbierta.id}`);
      switchTab(yaAbierta.id);
      setToast({ kind: 'info', text: `“${yaAbierta.name || 'Ese trabajo'}” ya estaba abierto.` });
      return;
    }
    const r = await window.printlayout.jobs.loadFromPath(filePath);
    if (!r?.ok || !r.job?.template) {
      dbg(`[open] FALLO al leer el .pljob: ${r?.error ?? 'archivo inválido'}`);
      setToast({ kind: 'error', text: `No se pudo abrir: ${r?.error ?? 'archivo inválido'}` });
      return;
    }
    const job = r.job;
    const baseName = filePath.replace(/^.*[\\/]/, '').replace(/\.(pljob|json)$/i, '');
    const newTabId = openInTab(job.template, {
      name: job.name || baseName,
      forceNew: true,
      customPaper: customPaperAlAbrir(job),
      initialLayout: {
        images: job.images || [],
        assignmentsFront: job.assignmentsFront || [],
        assignmentsBack: job.assignmentsBack || [],
        minPages: job.minPages ?? 1,
      },
    });
    if (newTabId) updateTab(newTabId, { jobPath: filePath, isDirty: false });
  };
  // Ref para que el listener (suscrito una sola vez) use siempre la última versión
  // de openJobFromPath sin re-suscribir en cada render.
  const openJobFromPathRef = useRef(null);
  openJobFromPathRef.current = openJobFromPath;
  // Si el doble clic llega mientras todavía se están reabriendo las pestañas de
  // la última vez (app recién abierta), esperamos a que terminen: así, si ese
  // .pljob ya era una de ellas, vamos a esa pestaña en vez de abrirlo repetido.
  const tabsRestoringRef = useRef(tabsRestoring);
  tabsRestoringRef.current = tabsRestoring;
  const pendingOpenPathRef = useRef(null);
  useEffect(() => {
    const off = window.printlayout?.jobs?.onOpenJobFile?.((filePath) => {
      if (tabsRestoringRef.current) { pendingOpenPathRef.current = filePath; return; }
      openJobFromPathRef.current?.(filePath);
    });
    return off;
  }, []);
  useEffect(() => {
    if (tabsRestoring) return;
    const p = pendingOpenPathRef.current;
    if (!p) return;
    pendingOpenPathRef.current = null;
    openJobFromPathRef.current?.(p);
  }, [tabsRestoring]);

  const handleDeleteJob = async (jobId) => {
    const r = await removeJobFromDisk(jobId);
    if (r?.ok) {
      setToast({ kind: 'success', text: 'Trabajo eliminado.' });
      // Si alguna tab apuntaba a este job, le sacamos el jobId (queda como
      // "Sin titulo" pero conserva el state — el usuario puede re-guardar).
      tabs.forEach((t) => {
        if (t.jobId === jobId) updateTab(t.id, { jobId: null });
      });
    }
  };

  // "Abrir trabajo" ahora abre file picker por default — el modelo del
  // negocio es file-based (un .pljob por cliente / trabajo). La lista
  // interna en userData/jobs/ solo sirve para jobs legacy guardados con
  // el modelo viejo; queda accesible como fallback si el usuario lo
  // necesita (Ctrl+Shift+O).
  const handleOpenJobsList = () => handleOpenJobFromFile();

  // Pide cerrar una tab. Si esta dirty, abre ConfirmModal con opciones
  // Guardar / Descartar / Cancelar. Si no, cierra directo.
  const requestCloseTab = useCallback((id) => {
    const tab = tabs.find((t) => t.id === id);
    if (!tab) return;
    if (tab.isDirty) {
      setCloseTabConfirm({ id, name: tab.name || 'Sin titulo' });
    } else {
      closeTab(id);
    }
  }, [tabs, closeTab]);

  const handleCloseTabConfirm = async (action) => {
    const ctx = closeTabConfirm;
    setCloseTabConfirm(null);
    if (!ctx) return;
    if (action === 'discard') {
      closeTab(ctx.id);
    } else if (action === 'save') {
      // Se guarda el trabajo DE ESA pestaña (aunque no sea la que está en
      // pantalla) y se cierra solo si quedó guardado.
      const tab = tabs.find((t) => t.id === ctx.id);
      if (!tab) return;
      if (tab.jobPath) {
        if (await persistJobToPath(tab.jobPath, tab.name || 'Sin titulo', { tabId: ctx.id })) closeTab(ctx.id);
      } else if (tab.jobId) {
        if (await persistJob(tab.name || 'Sin titulo', { reuseId: true, tabId: ctx.id })) closeTab(ctx.id);
      } else {
        // Sin path ni id legacy: file picker, cerrar despues.
        persistJobAs(tab.name || 'Sin titulo', { closeAfterId: ctx.id, tabId: ctx.id });
      }
    }
  };

  const handleEditMargin = () => {
    if (!selected) return;
    setMarginPrompt({ defaultValue: String(selected.markMarginMm ?? 10) });
  };

  // Aplica updates parciales a la plantilla de la tab activa (siempre es una
  // copia self-contained con id sintetico). Regenera cortes en base a
  // cutMarginMm + markMarginMm + cutShape. Si markMarginMm <= 0 sin cortes.
  const handleUpdateTemporalTemplate = (updatesIn) => {
    if (!activeTab?.template) return;
    const t0 = activeTab.template;
    // Cambio de Forma con un "Corte lineal" dormido (no era Rect): se borra, así
    // al pasar a Rect no aparece una guillotina que nadie pidió (ver cutRegen.js).
    const updates = { ...(updatesIn || {}), ...shapeChangeExtras(t0, updatesIn) };
    const tocaCorte = Object.keys(updates || {}).some((k) => CUT_KEYS.includes(k));
    // En una plantilla de PDF, "Margen marcas" solo dice dónde buscar las marcas
    // que trae el PDF: se corrige sin rehacer el corte (es el del PDF).
    const soloMargenMarcas = Object.keys(updates || {}).every((k) => k === 'markMarginMm');
    if (tocaCorte && soloMargenMarcas && cutComesFromPdf(t0) && !t0.corteDelPdf && t0.cutShape !== 'contour') {
      const v = Number(updates.markMarginMm);
      if (!(v > 0)) {
        setToast({ kind: 'error', text: 'Las marcas de esta plantilla vienen en el PDF: el margen no puede ser 0.' });
        return;
      }
      updateActiveTab((tab) => (tab.template ? { template: { ...tab.template, markMarginMm: v }, isDirty: true } : {}));
      return;
    }
    if (tocaCorte) {
      // Rótulos y planchas fijas (tarjetas-web…): su corte es el de la plancha y
      // su .plt lo usan TODOS los trabajos. Cambiarlo acá pisaba ese archivo y
      // el plotter cortaba mal las planchas de los demás.
      if (t0.rotulos || esCorteReservado(t0.cutId)) {
        setToast({ kind: 'error', text: 'Esta hoja usa el corte fijo de su plancha: no se puede cambiar acá.' });
        return;
      }
      // Plantilla de PDF: el corte viene DIBUJADO en el PDF. Tocar Forma o Margen
      // lo reemplaza por uno armado desde los casilleros → se avisa la primera
      // vez y se guarda el del PDF para poder volver ("Volver al corte del PDF").
      if (cutComesFromPdf(t0) && !t0.corteDelPdf && t0.cutShape !== 'contour'
        && !window.confirm(
          'El corte de esta plantilla viene dibujado en el PDF.\n\n'
          + 'Si cambiás la forma o el margen, se reemplaza por un corte armado desde los casilleros. '
          + 'Vale solo para este trabajo: la plantilla queda igual y podés volver con "Volver al corte del PDF".\n\n'
          + '¿Cambiar el corte?',
        )) return;
    }
    // El corte continuo en S es solo para círculos: al cambiar la Forma se apaga
    // (o vuelve) sin otra señal en el panel → aviso corto.
    const avisoEnS = serpentineShapeNotice(t0, updates);
    if (avisoEnS) setToast({ kind: 'info', text: avisoEnS });
    // Todo cambio de acá es del usuario: la pestaña queda "sin guardar" (M9.8).
    updateActiveTab((tab) => asUserChange(cambiarPlantilla(tab)));
    function cambiarPlantilla(tab) {
      const next = { ...tab.template, ...updates };
      if (tocaCorte && cutComesFromPdf(tab.template) && !tab.template.corteDelPdf) {
        const guardado = { cutId: tab.template.cutId };
        for (const k of PDF_CUT_KEYS) guardado[k] = tab.template[k];
        next.corteDelPdf = guardado;
      }
      // Al pasar a "Contorno" desde una forma no rectangular, arrancamos con el
      // límite puesto en ESA forma: si venías de Círculo, el contorno sale redondo
      // (antes salía el rectángulo de la foto y había que arreglarlo a mano).
      // En medidas múltiples (cada celda con su forma) usa 'auto' = la de cada una.
      if (updates.cutShape === 'contour'
        && tab.template.cutShape !== 'contour'
        && next.contourClipShape === undefined) {
        const prevShape = tab.template.cutShape ?? 'rect';
        next.contourClipShape = (next.celdas ?? []).some((c) => c.shape)
          ? 'auto'
          : (prevShape === 'circle' || prevShape === 'rounded') ? prevShape : 'none';
      }
      // Forma de corte "Contorno": los cortes son los contornos por imagen, los
      // recalcula un efecto async (contourCutsByAssignments). NO los regeneramos
      // como rectángulos acá para no pisarlos.
      if (next.cutShape === 'contour') return { template: next };
      // PDF de stickers: los cortes vienen del PDF / de la ventana de cortes, no
      // de casilleros (no tiene). Acá no se regeneran.
      if (isStickerSheet(next)) return { template: next };
      // Plancha de tags: el corte viene del PDF (silueta + agujero), no se arma
      // desde las celdas (que acá son los recuadros del logo).
      if (isTagSheet(next)) {
        next.cortes = buildTagCuts(next.tags.cortesBase, next.tags.hole);
        return { template: next };
      }
      // Radio de las puntas redondeadas (solo forma 'rounded'). Si eligen
      // redondeado y todavía no hay radio, arranca en 3 mm y se persiste.
      if ((next.cutShape ?? 'rect') === 'rounded' && !(Number(next.cornerRadiusMm) > 0)) {
        next.cornerRadiusMm = 3;
      }
      // Corte desde los casilleros. En plantillas de VARIAS hojas distintas
      // (medidas múltiples) rehace también el corte de cada hoja: antes quedaba
      // el viejo y era el que se imprimía y cortaba (ver src/lib/cutRegen.js).
      const r = regenerateGridCuts(next);
      next.cortes = r.cortes;
      next.cortesPorPagina = r.cortesPorPagina;
      return { template: next };
    }
  };

  // "Volver al corte del PDF": deshace los cambios de Forma/Margen en una
  // plantilla de PDF y vuelve a su corte original (y a su nombre de corte).
  const handleRestorePdfCut = () => {
    updateActiveTab((tab) => {
      const t = tab.template;
      if (!t?.corteDelPdf) return {};
      const { corteDelPdf, ...rest } = t;
      const next = { ...rest };
      for (const k of PDF_CUT_KEYS) next[k] = corteDelPdf[k];
      if (corteDelPdf.cutId) { next.cutId = corteDelPdf.cutId; next.cutIdManual = false; }
      return { template: next, isDirty: true };
    });
  };

  // Parchea la plantilla de la tab activa SIN regenerar cortes. Para ajustes que
  // no afectan el corte (ej. el borde blanco de las fotos). Sirve para cualquier
  // plantilla de la tab (grilla temporal, trabajo abierto, etc.).
  // Config del server QR: se lee al montar (y al cerrar el panel) para dibujar
  // el QR en la vista previa y en la impresión con la misma posición.
  useEffect(() => {
    window.printlayout?.qrcut?.getConfig?.()
      .then((c) => setQrConfig(c || null))
      .catch(() => {});
  }, []);

  // Marcador de arranque de sesión en el log de diagnóstico (temporal).
  useEffect(() => {
    dbg('===== SESIÓN nueva (app abierta) =====');
  }, []);

  // ¿La plantilla en curso está respaldada por el store (guardada, con nombre)?
  // sourceTemplateId guarda el id real (tpl_…) de la plantilla del store; una
  // grilla suelta / corte temporal no lo tiene.
  const isSavedTemplate = (t) => !!(t && t.sourceTemplateId);

  // cutId ESTABLE derivado del nombre de una plantilla guardada. Si otra
  // plantilla guardada distinta slugifica igual, agrega un sufijo estable del
  // id para no pisar el mismo <cutId>.plt. Devuelve { cutId, collided }.
  const deriveCutId = useCallback((tpl) => {
    const base = slugCutId(tpl?.name);
    const myId = tpl?.sourceTemplateId || tpl?.id;
    const clash = templates.some((t) => t.id !== myId && slugCutId(t.name) === base)
      || esCorteReservado(base); // nombre de una plancha fija (tarjetas-web, plancha1…)
    if (!clash) return { cutId: base, collided: false };
    return { cutId: cutIdConSufijo(base, cutIdSuffix(myId)), collided: true };
  }, [templates]);

  // Plantilla recién creada en la lista (Duplicar, Adaptar): su nombre de corte
  // propio, derivado de SU nombre.
  const sealCutId = async (saved) => {
    if (!saved || !hasCuts(saved) || isTagSheet(saved) || saved.cutId) return saved;
    const r = deriveCutId({ name: saved.name, sourceTemplateId: saved.id });
    return update({ ...saved, cutId: r.cutId });
  };

  // Nombre de corte por defecto UNA vez, cuando la hoja tiene cortes y todavía no
  // tiene nombre. Para plantillas GUARDADAS se deriva del nombre (estable → un
  // solo QR/.plt por plantilla, no uno por impresión); para cortes sueltos /
  // grillas no guardadas se mantiene el timestamp de siempre. Se persiste con la
  // hoja (viaja en el template del .pljob). Editable en las propiedades.
  useEffect(() => {
    if (!qrConfig || !selected || !hasCuts(selected) || selected.cutId) return;
    let def;
    // Tags: el corte cambia por TRABAJO (con o sin agujero), así que cada trabajo
    // lleva su propio nombre de corte aunque salga de una plancha guardada. Si
    // compartieran uno, el último que se imprime pisaría el corte de los demás.
    if (isSavedTemplate(selected) && !isTagSheet(selected)) {
      def = deriveCutId(selected).cutId;
    } else {
      const prefix = qrConfig.cutPrefix || '';
      const d = new Date();
      const p2 = (n) => String(n).padStart(2, '0');
      const stamp = `${String(d.getFullYear()).slice(2)}${p2(d.getMonth() + 1)}${p2(d.getDate())}`
        + `${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
      def = `${prefix}${stamp}`.replace(/[^A-Za-z0-9_-]/g, '');
    }
    updateActiveTab((tab) => (tab.template && hasCuts(tab.template) && !tab.template.cutId
      ? { template: { ...tab.template, cutId: def } }
      : {}));
  }, [qrConfig, selected, updateActiveTab, deriveCutId]);

  // Nombre de corte COMPARTIDO por los trabajos de una plantilla guardada, solo
  // mientras el corte sea el MISMO. Si en esta pestaña el corte cambia (otra
  // forma o margen, contorno según las fotos, otra hoja), escribir su .plt con
  // el nombre compartido pisaba el corte de los otros trabajos y el plotter los
  // cortaba mal. Desde ese momento la pestaña lleva su propio nombre de corte.
  const cutIdMustSplit = (t) => {
    if (!t || !isSavedTemplate(t) || isTagSheet(t) || t.rotulos || !hasCuts(t)) return false;
    if (templatesLoading) return false;
    const stored = templates.find((x) => x.id === t.sourceTemplateId);
    if (!stored) return false;
    const compartido = stored.cutId || deriveCutId(t).cutId;
    return needsOwnCutId(t, stored, compartido, activeTab?.customPaper ?? null);
  };
  useEffect(() => {
    if (!qrConfig || !cutIdMustSplit(selected)) return;
    const viejo = selected.cutId;
    const nuevo = ownCutId(viejo);
    updateActiveTab((tab) => (tab.template && tab.template.cutId === viejo
      ? { template: { ...tab.template, cutId: nuevo, cutIdManual: false } }
      : {}));
    // Sin aviso: pasa seguido (plantillas de 475 que se imprimen en hoja de 472)
    // y molestaba. El nombre nuevo se ve en el panel del QR.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, templates, templatesLoading, qrConfig, activeTab?.customPaper]);

  // Trabajos que en 0.1.243/244 quedaron con nombre propio LARGO (fecha de 12
  // cifras): ese QR la cámara del plotter no lo lee. Pasan a uno corto; las
  // hojas ya impresas con el QR largo hay que volver a imprimirlas.
  useEffect(() => {
    const t = selected;
    if (!qrConfig || !t || !isSavedTemplate(t) || t.cutIdManual || templatesLoading) return;
    const stored = templates.find((x) => x.id === t.sourceTemplateId);
    if (!stored) return;
    const compartido = stored.cutId || deriveCutId(t).cutId;
    if (!esNombrePropioLargo(t.cutId, compartido)) return;
    const viejo = t.cutId;
    const nuevo = ownCutId(compartido);
    updateActiveTab((tab) => (tab.template && tab.template.cutId === viejo
      ? { template: { ...tab.template, cutId: nuevo } }
      : {}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.cutId, selected?.sourceTemplateId, templates, templatesLoading, qrConfig]);

  // { dirty: false } = cambio automático (el contorno que se recalcula solo):
  // no marca "sin guardar". Lo demás lo pide el usuario y sí marca (M9.8).
  const handlePatchActiveTemplate = (updates, { dirty = true } = {}) => {
    if (!activeTab?.template) return;
    updateActiveTab((tab) => {
      if (!tab.template) return {};
      const r = { template: { ...tab.template, ...updates } };
      return dirty ? asUserChange(r) : r;
    });
  };

  // Cambia el fit de toda la hoja guardándolo en la plantilla de la pestaña.
  // Las fotos que entraron en "Rellenar" solas (plantillas con marco) vuelven a
  // seguir a la hoja: si no, el botón no les haría nada.
  const setLayoutFitMode = (v) => {
    handlePatchActiveTemplate({ fitMode: v === 'cover' ? 'cover' : 'contain' });
    layout.updateImages(releaseAutoFit(layout.images));
  };

  // "Pasar a Enteras" del aviso de contorno: la hoja y también las imágenes que
  // tenían su propio "Rellenar" (si no, seguirían saliendo recortadas).
  const handleFitWholeSheet = () => {
    handlePatchActiveTemplate({ fitMode: 'contain' });
    layout.updateImages(layout.images
      .filter((im) => im?.fitOverride === 'cover')
      .map((im) => ({ id: im.id, updates: { fitOverride: undefined, fitAuto: undefined } })));
  };

  // Agregar / quitar doble faz a la plantilla en curso (la de la tab). Al
  // activarlo, el dorso se deriva espejando el frente (backMirror). Deja el
  // espejo tipo "libro" (izq-der = 'x', lo validado por el usuario) si la
  // plantilla no traía uno; se puede cambiar arriba con "Cara: Dorso ↔/↕".
  // No toca la plantilla guardada hasta que se use "Guardar plantilla".
  const handleToggleDoubleSided = () => {
    const t = activeTab?.template;
    if (!t) return;
    const enabling = !t.doubleSided;
    handlePatchActiveTemplate({
      doubleSided: enabling,
      ...(enabling
        ? {
            backMirror: t.backMirror || 'x',
            backRotate180: typeof t.backRotate180 === 'boolean' ? t.backRotate180 : false,
          }
        : {}),
    });
    setToast(
      enabling
        ? { kind: 'success', text: 'Doble faz activado: elegí “Cara: Dorso” arriba para editar el reverso.' }
        : { kind: 'info', text: 'Doble faz quitado.' },
    );
  };

  // Renombrar el template = renombrar localmente la copia de la tab. No toca
  // la plantilla original guardada (que vive en templatesStore con su id
  // real). Para renombrar la guardada, hay que editarla desde el sidebar.
  const handleRenameTemplate = (template, newName) => {
    const trimmed = (newName || '').trim();
    if (!trimmed || trimmed === template.name) return;
    // Si es una plantilla guardada, con corte y sin override manual del cutId,
    // el QR/.plt sigue al nombre nuevo (como pediste).
    const followName = isSavedTemplate(template)
      && hasCuts(template)
      && !isTagSheet(template)
      && !template.cutIdManual;
    const nextCutId = followName
      ? deriveCutId({ name: trimmed, sourceTemplateId: template.sourceTemplateId }).cutId
      : null;
    updateActiveTab((tab) => asUserChange({
      template: tab.template
        ? {
            ...tab.template,
            name: trimmed,
            ...(nextCutId ? { cutId: nextCutId, cutIdManual: false } : {}),
          }
        : tab.template,
    }));
  };

  // Adaptar la plantilla en uso a otra hoja física (el proveedor cambió el tamaño
  // de la hoja unos mm). Encoge TODO junto (fondo/QR/marcas + celdas + corte) para
  // que entre en la hoja nueva y crea una plantilla NUEVA (la original queda de
  // respaldo). Ver src/lib/templateResize.js.
  const submitAdaptSheet = async (newWmm, newHmm) => {
    if (!selected) return;
    try {
      const scaled = scaleTemplateToSheet(selected, newWmm, newHmm);
      // Plantilla nueva del store: sin id/compartido/sintético heredado.
      const {
        id, sourceTemplateId, sharedAt, sharedHash, temporal, tabBacked,
        ...rest
      } = scaled;
      const nueva = {
        // Otra hoja = otro corte: NO hereda el nombre de corte de la original (si
        // lo heredaba, imprimir una pisaba el .plt de la otra).
        ...stripCutIdentity(rest),
        name: `${selected.name} (${Math.round(newWmm)}×${Math.round(newHmm)})`,
      };
      let saved = await update(nueva);
      saved = await sealCutId(saved);
      setAdaptSheetOpen(false);
      openInTab(saved, { name: saved.name, forceNew: true });
      setToast({ kind: 'success', text: `Plantilla adaptada creada: ${saved.name}. Hacé una hoja de prueba antes de una tirada.` });
    } catch (e) {
      setToast({ kind: 'error', text: `No se pudo adaptar la plantilla: ${e.message}` });
    }
  };

  // Categoria de tab no aplica (es metadata de la lista de plantillas, no del
  // documento en curso). No hacemos nada.
  const handleSetCategoria = () => {};

  // Convierte el template del tab activo en plantilla permanente del store.
  // Si la tab ya esta backed por un template del store (sourceTemplateId),
  // updateamos ese. Sino, se crea uno nuevo (id generado por save).
  // El tab sigue con su id sintetico, pero apuntando al store via
  // sourceTemplateId, asi aparece el boton Compartir.
  const submitSaveTemplate = async ({ name, categoria }) => {
    const tpl = saveTemplatePrompt;
    setSaveTemplatePrompt(null);
    if (!tpl) return;
    // No sobreescribir una plancha oficial desde otra PC.
    if (tpl.sourceTemplateId && isTemplateOfficial(tpl.sourceTemplateId) && !isLaRecta) {
      setToast({ kind: 'error', text: 'Es una plancha oficial: solo La Recta puede editarla.' });
      return;
    }
    try {
      const {
        id: _ignoredId,
        temporal: _t,
        tabBacked: _tb,
        sourceTemplateId: _sti,
        ...rest
      } = tpl;
      const esTags = isTagSheet(tpl);
      let saved = await update({
        ...rest,
        ...(tpl.sourceTemplateId ? { id: tpl.sourceTemplateId } : {}),
        name,
        categoria: categoria || undefined,
        // Tags: la plancha guardada no lleva nombre de corte (es por trabajo).
        ...(esTags ? { cutId: undefined, cutIdManual: undefined } : {}),
      });
      // Sellar el cutId derivado del NOMBRE (estable) salvo override manual. Se
      // hace con el id ya asignado por el store, así el sufijo de colisión es
      // estable y no depende de cuándo corrió el efecto de generación.
      let collidedCut = false;
      if (hasCuts(saved) && !tpl.cutIdManual && !esTags) {
        const r = deriveCutId({ name: saved.name, sourceTemplateId: saved.id });
        collidedCut = r.collided;
        if (r.cutId !== saved.cutId) {
          saved = await update({ ...saved, cutId: r.cutId });
        }
      }
      // Apuntar la tab al template guardado para que aparezca "Compartir".
      updateActiveTab((tab) => {
        if (!tab.template) return {};
        return {
          template: {
            ...tab.template,
            sourceTemplateId: saved.id,
            name: saved.name,
            categoria: saved.categoria,
            sharedAt: saved.sharedAt,
            sharedHash: saved.sharedHash,
            ...(hasCuts(saved) && !tpl.cutIdManual && !esTags
              ? { cutId: saved.cutId, cutIdManual: false }
              : {}),
          },
        };
      });
      setToast({
        kind: collidedCut ? 'info' : 'success',
        text: collidedCut
          ? `Plantilla "${saved.name}" guardada. Ya había otra con el mismo nombre: su QR/corte quedó como "${saved.cutId}" para no pisarlas.`
          : `Plantilla "${saved.name}" guardada en la lista.`,
      });
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `No se pudo guardar: ${err.message}` });
    }
  };

  // HOJA EN BLANCO (estilo Corel): una hoja sin casilleros donde las imágenes se
  // tiran y se mueven, agrandan y miden libremente. Lo que hay en la hoja vive
  // en template.freeSheet.items; el papel es pageWidthMm × pageHeightMm.
  const handleCreateBlankSheet = () => {
    setNewTabModalOpen(false);
    openInTab({
      name: 'Hoja en blanco',
      pdfBase64: null,
      pageWidthMm: 210,
      pageHeightMm: 297,
      pageCount: 1,
      singlePage: true,
      celdas: [],
      celdasDorso: [],
      cortes: [],
      markMarginMm: 0,
      conQr: false,
      freeSheet: { items: [] },
    }, { name: 'Hoja en blanco', forceNew: true });
  };

  // VECTORIZAR → hoja en blanco. El dibujo (su vista en píxeles + el mismo dibujo
  // como PDF en vectores, ver VectorizeModal) entra a la medida que se le puso.
  // Si la pestaña a la vista es una hoja en blanco se suma ahí; si no, se abre
  // una hoja en blanco nueva con el dibujo.
  const handleVectorToSheet = (img, que = 'vector') => {
    const esVector = que === 'vector';
    const objeto = (paper, cuantasHay) => {
      const l = placeNew(paper, img, cuantasHay);
      return {
        id: `obj_${Date.now().toString(36)}_v${Math.random().toString(36).slice(2, 6)}`,
        imageId: img.id, x: l.x, y: l.y, w: l.w, h: l.h, rot: 0,
      };
    };
    if (selected?.freeSheet) {
      layout.addToPool([img]);
      updateActiveTab((tab) => {
        if (!tab.template?.freeSheet) return {};
        const items = tab.template.freeSheet.items || [];
        const paper = { w: tab.template.pageWidthMm, h: tab.template.pageHeightMm };
        return {
          template: { ...tab.template, freeSheet: { ...tab.template.freeSheet, items: [...items, objeto(paper, items.length)] } },
          isDirty: true,
        };
      });
      setToast({ kind: 'success', text: esVector ? 'El dibujo vectorizado quedó en la hoja. Al exportar o imprimir sale en vectores.' : 'La imagen quedó en la hoja.' });
      return;
    }
    openInTab({
      name: 'Hoja en blanco',
      pdfBase64: null,
      pageWidthMm: 210,
      pageHeightMm: 297,
      pageCount: 1,
      singlePage: true,
      celdas: [],
      celdasDorso: [],
      cortes: [],
      markMarginMm: 0,
      conQr: false,
      freeSheet: { items: [objeto({ w: 210, h: 297 }, 0)] },
    }, { name: 'Hoja en blanco', forceNew: true, initialLayout: { images: [img] } });
    setToast({ kind: 'success', text: esVector ? 'El dibujo vectorizado quedó en una hoja en blanco nueva. Al exportar o imprimir sale en vectores.' : 'La imagen quedó en una hoja en blanco nueva.' });
  };

  // PDF DE STICKERS DEL CLIENTE: se elige el archivo, la ventana arma los cortes
  // de cada hoja y devuelve la plantilla lista (hoja = papel, arte centrado).
  const handlePickStickerPdf = async (file) => {
    if (!file) return;
    try {
      const bytes = await pdfFileBytes(file); // protegido: la copia destrabada
      setNewTabModalOpen(false);
      setStickerPdf({ name: file.name, bytes });
    } catch (err) {
      setToast({ kind: 'error', text: `No se pudo abrir el PDF: ${err.message}` });
    }
  };

  const handleEditStickerCuts = () => {
    const st = activeTab?.template?.stickers;
    if (!st?.pdfId) return;
    setStickerPdf({ name: activeTab.template.name || 'Stickers', pdfId: st.pdfId, receta: st.receta || {}, editing: true });
  };

  const handleConfirmStickerPdf = (tpl) => {
    const src = stickerPdf;
    setStickerPdf(null);
    if (!tpl) return;
    if (src?.editing) {
      // Mismo trabajo: cambian papel y cortes; nombre y QR de corte se conservan.
      updateActiveTab((tab) => (tab.template && isStickerSheet(tab.template) ? {
        template: {
          ...tab.template,
          pageWidthMm: tpl.pageWidthMm,
          pageHeightMm: tpl.pageHeightMm,
          cortes: tpl.cortes,
          cortesPorPagina: tpl.cortesPorPagina,
          stickers: tpl.stickers,
        },
        isDirty: true,
      } : {}));
      return;
    }
    openInTab(tpl, { name: tpl.name, forceNew: true });
    const n = tpl.cortesPorPagina.filter((c) => c.length > 0).length;
    setToast({
      kind: 'success',
      text: `${tpl.pageCount} ${tpl.pageCount === 1 ? 'hoja lista' : 'hojas listas'}${n < tpl.pageCount ? ` (${n} con corte)` : ''}. Imprimí y después cortá: cada hoja lleva su QR.`,
    });
  };

  // COPIAR Y PEGAR IMÁGENES entre pestañas. En una plantilla: Ctrl+C copia la
  // imagen del casillero elegido; Ctrl+V pega la copiada (venga de la hoja en
  // blanco o de otra plantilla) en el casillero elegido o, si no hay ninguno
  // elegido, en el primero libre. La hoja en blanco maneja sus propias teclas.
  // Con otros programas: lo copiado acá también queda en Windows, y lo copiado
  // afuera (una foto, o archivos) entra igual que si se arrastrara.
  const handleCopyCellImage = () => {
    if (!selected || selected.freeSheet || layout.selectedCell === null) return false;
    const img = layout.imageMap.get(layout.assignments?.[layout.selectedCell]);
    if (!img) return false;
    copyImage(img, null);
    copyToSystem([{ image: img, box: null }]);
    setToast({ kind: 'success', text: 'Imagen copiada. Pegala con Ctrl+V en otra pestaña o en otro programa.' });
    return true;
  };

  const handlePasteImage = async (files = []) => {
    if (!selected || selected.freeSheet) return false;
    const tplId = selected.id; // la pestaña donde se pegó (leer tarda)
    const deAfuera = files.length > 0 && !(clipboardImage() && await isOwnClipboard());
    const clip = deAfuera ? null : clipboardImage();
    if (!clip && !deAfuera) {
      setToast({ kind: 'info', text: 'No hay ninguna imagen copiada para pegar.' });
      return false;
    }
    if (isStickerSheet(selected) || selected.rotulos) {
      setToast({ kind: 'error', text: 'En este tipo de trabajo no se pueden pegar imágenes.' });
      return true;
    }
    try {
      if (deAfuera) {
        const nuevas = await readFilesToImages(files);
        if (!nuevas.length) return true;
        if (!sigueEnPestana(tplId)) return true;
        if (nuevas.length === 1 && layout.selectedCell !== null && !isTagSheet(selected)) {
          layout.addImageToCell(layout.selectedCell, withFrameFit(selected, nuevas[0]));
          setToast({ kind: 'success', text: 'Imagen pegada en el casillero elegido.' });
        } else {
          await handleAddImages(nuevas, { tplId });
        }
        return true;
      }
      if (clip.items?.length > 1 && !isTagSheet(selected)) {
        // Varias copiadas juntas en la hoja en blanco: una por casillero.
        const varias = [];
        for (const p of clip.items) {
          const una = withFrameFit(selected, await bakedImage(p));
          if (una.textoFoto && !puedeLlevarTexto(selected, una)) delete una.textoFoto;
          varias.push(una);
        }
        if (!sigueEnPestana(tplId)) return true;
        layout.addImages(varias);
        setToast({ kind: 'success', text: `${varias.length} imágenes pegadas.` });
        return true;
      }
      const copia = await bakedImage(clip);
      if (!copia) return false;
      if (!sigueEnPestana(tplId)) return true;
      // Con marco entra en "Rellenar", como cualquier foto cargada a mano. El texto
      // de un pedido web viaja solo si esta hoja puede dibujarlo.
      const img = withFrameFit(selected, copia);
      const sinTexto = !!img.textoFoto && !puedeLlevarTexto(selected, img);
      if (sinTexto) delete img.textoFoto;
      const nota = sinTexto ? ' El texto de abajo no se copia a esta hoja.' : '';
      if (isTagSheet(selected)) {
        await handleAddImages([img], { tplId }); // en los tags la imagen es el logo del dorso
      } else if (layout.selectedCell !== null) {
        layout.addImageToCell(layout.selectedCell, img);
        setToast({ kind: 'success', text: `Imagen pegada en el casillero elegido.${nota}` });
      } else {
        // Tal cual se copió: acá NO se gira sola para acomodarse a la plantilla
        // (si la giraste en la hoja en blanco, es porque la querías así).
        const libre = (layout.assignments || []).some((id) => id === null) || fixedPageCount(selected) === null;
        layout.addImages([img]);
        setToast(libre
          ? { kind: 'success', text: `Imagen pegada en el primer casillero libre.${nota}` }
          : { kind: 'info', text: 'No quedan casilleros libres: la imagen quedó en la lista de la derecha.' });
      }
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `No se pudo pegar la imagen: ${err.message}` });
    }
    return true;
  };

  const pegarRef = useRef(null);
  pegarRef.current = { copiar: handleCopyCellImage, pegar: handlePasteImage, enHoja: !!selected?.freeSheet, hay: !!selected };
  useEffect(() => {
    const CAMPO = 'input, textarea, select, [contenteditable="true"]';
    const noVa = (e) => {
      const r = pegarRef.current;
      if (!r.hay || r.enHoja) return true; // la hoja en blanco tiene lo suyo
      const t = e.target;
      if (t && typeof t.closest === 'function' && t.closest(CAMPO)) return true;
      const a = document.activeElement;
      if (a && typeof a.matches === 'function' && a.matches(CAMPO)) return true;
      // Con una ventana abierta encima (imprimir, recortar…) las teclas son de esa ventana.
      return !!document.querySelector('.fixed.inset-0.z-50');
    };
    function onKey(e) {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || (e.key || '').toLowerCase() !== 'c' || noVa(e)) return;
      // Si hay texto seleccionado en la pantalla, Ctrl+C es para copiar ese texto.
      if (String(window.getSelection?.() || '').trim()) return;
      if (pegarRef.current.copiar()) e.preventDefault();
    }
    // Ctrl+V (y el botón "Pegar") entran por el evento 'paste', que trae lo de Windows.
    function onPaste(e) {
      if (noVa(e)) return;
      const files = pastedFiles(e); // enseguida: después del evento se vacía
      e.preventDefault();
      pegarRef.current.pegar(files);
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('paste', onPaste); };
  }, []);

  // Deshacer / Rehacer de la hoja en blanco: la hoja lleva su propia historia y
  // la maneja con las flechas de la barra de arriba (las mismas de siempre).
  const freeHistoryRef = useRef(null);
  const [freeHistory, setFreeHistory] = useState({ canUndo: false, canRedo: false });

  const handleFreeSheetChange = (doc) => {
    updateActiveTab((tab) => (tab.template?.freeSheet ? {
      template: {
        ...tab.template,
        pageWidthMm: doc.paper.w,
        pageHeightMm: doc.paper.h,
        freeSheet: { ...tab.template.freeSheet, items: doc.items },
      },
      isDirty: true,
    } : {}));
  };

  // Lee los archivos (fotos, HEIC, PDF) y los suma a las imágenes del trabajo
  // SIN ponerlos en casilleros ni girarlos: la hoja en blanco los ubica sola.
  // Un PDF "armado" (varias tarjetas en una hoja, de Corel o Canva) puede entrar
  // con cada pieza suelta, en su lugar: se pregunta (ver pdfPieces.js).
  const handleFreeSheetAddFiles = async (files) => {
    // La hoja donde se soltaron (leer y separar piezas tarda). Si al terminar ya
    // es otra, no se suman: antes las imágenes iban a la otra pestaña y en esta
    // quedaba "falta la imagen" (el PDF las salteaba sin avisar).
    const tplId = selected?.id;
    try {
      const loaded = [];
      const separadas = []; // [{ pagina, ids: [imageId por pieza] }]
      for (const file of Array.from(files || [])) {
        const piezas = await piezasDePdf(file);
        if (piezas === 'cancelar') continue;
        if (piezas) {
          const hechas = await readPdfPiecesToImages(file.name, piezas.bytes, piezas.paginas);
          for (const pagina of piezas.paginas) {
            const ids = pagina.pieces.map((_, index) => hechas.find((h) => h.pageIndex === pagina.pageIndex && h.index === index)?.image.id ?? null);
            separadas.push({ pagina, ids });
          }
          loaded.push(...hechas.map((h) => h.image));
          // Las páginas que no se separan (un dorso liso, una vacía) entran enteras.
          const enteras = wholePages(piezas.pageCount, piezas.leidas);
          if (enteras.length) loaded.push(...await readFilesToImages([file], { pdfRealSize: true, pdfPages: enteras }));
          continue;
        }
        loaded.push(...await readFilesToImages([file], { pdfRealSize: true }));
      }
      if (!loaded.length) return [];
      if (!sigueEnPestana(tplId)) return [];
      layout.addToPool(loaded);
      // Dónde cae cada pieza (depende del papel de la hoja: lo pide la hoja).
      if (separadas.length) {
        // placePieces devuelve las piezas en el mismo orden (página por página).
        const ids = separadas.flatMap((s) => s.ids);
        loaded.lugares = (paper) => {
          const lugares = new Map();
          placePieces(paper, separadas.map((s) => s.pagina)).forEach((l, k) => {
            if (ids[k]) lugares.set(ids[k], { x: l.x, y: l.y, w: l.w, h: l.h });
          });
          return lugares;
        };
      }
      return loaded;
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `No se pudieron cargar las imágenes: ${err.message}` });
      return [];
    }
  };

  // ¿El PDF trae varias piezas y el usuario las quiere separadas?
  //   → { bytes, paginas } (separar) | null (como siempre) | 'cancelar'
  const [piezasPregunta, setPiezasPregunta] = useState(null);
  const piezasDePdf = async (file) => {
    const esPdf = (file?.type || '').toLowerCase() === 'application/pdf' || /\.pdf$/i.test(file?.name || '');
    if (!esPdf || !window.printlayout?.pdf?.splitPieces) return null;
    let bytes;
    let vale = null;
    let pageCount = 0;
    let leidas = [];
    try {
      bytes = await pdfFileBytes(file); // protegido: la copia destrabada
      const res = await window.printlayout.pdf.splitPieces(bytes);
      if (!res?.ok) { console.warn('No se pudieron buscar las piezas del PDF:', res?.error); return null; }
      vale = piecesWorthAsking(res.pages);
      pageCount = res.pageCount ?? res.pages?.length ?? 0;
      leidas = res.pages || [];
    } catch (err) {
      console.warn('No se pudieron buscar las piezas del PDF:', err);
      return null;
    }
    if (!vale) return null;
    let vista = null;
    try {
      const primera = vale.paginas[0];
      const [pg] = await rasterizePdfPagesAt(bytes, { dpi: 30, format: 'image/jpeg', pageIndices: [primera.pageIndex], as: 'dataurl' });
      vista = pg?.dataUrl ? { dataUrl: pg.dataUrl, pagina: primera } : null;
    } catch { /* sin vista previa */ }
    const eleccion = await new Promise((resolve) => setPiezasPregunta({ nombre: file.name, ...vale, vista, resolve }));
    if (eleccion === 'separar') return { bytes, paginas: vale.paginas, pageCount, leidas };
    return eleccion === 'cancelar' ? 'cancelar' : null;
  };
  const responderPiezas = (valor) => {
    piezasPregunta?.resolve(valor);
    setPiezasPregunta(null);
  };

  const handleCreateGrid = ({
    paperWidthMm,
    paperHeightMm,
    cells,
    cutMarginMm = 0,
    markMarginMm = 0,
    cutShape = 'rect',
    doubleSided = false,
    conQr = true,
    linearCut = false,
    serpentineCut = false,
    gridParams,
  }) => {
    // Solo generamos cortes si va a poder usarlos (necesita marcas L para
    // que el plotter alinee). Con markMarginMm=0 la grilla es sin corte.
    // Corte lineal (guillotina): líneas completas de lado a lado en vez de 4
    // cortes por celda. Piezas pegadas (el modal fuerza separación 0) + perímetro
    // 2mm hacia afuera. Solo para grillas regulares de fondo liso.
    const cortes = markMarginMm > 0
      ? cutsForGridMode(cells, { cutShape, cutMarginMm, linearCut, serpentineCut })
      : [];
    // Doble faz: NO horneamos las celdas del dorso. Se derivan al vuelo desde
    // `celdas` espejando segun backMirror (cellPositions/mirrorCellsForBack).
    // Posicion (backMirror) y rotacion (backRotate180) son INDEPENDIENTES y se
    // ajustan con dos toggles en la UI. Default: espejo izquierda-derecha
    // ("libro", lo validado por el usuario), sin rotar. Mismo default que el
    // toggle de doble faz y que el combo automático.
    const tpl = {
      name: doubleSided ? 'Grilla rápida doble faz' : 'Grilla rápida',
      pdfBase64: null,
      pageWidthMm: paperWidthMm,
      pageHeightMm: paperHeightMm,
      pageCount: 1,
      celdas: cells,
      celdasDorso: [],
      cortes,
      cutMarginMm,
      markMarginMm,
      cutShape,
      doubleSided,
      // Corte lineal (guillotina). Se persiste para que al re-editar propiedades
      // (handleUpdateTemporalTemplate) siga generando líneas completas.
      linearCut,
      // Corte lineal: franja de color hacia afuera del bloque (prendida de
      // entrada; se cambia en el panel de corte).
      linearBleedMm: linearCut ? LINEAR_BLEED_DEFAULT_MM : undefined,
      // Corte continuo de círculos pegados ("en S"): dos ondas por fila en vez
      // de un círculo cerrado por pieza.
      serpentineCut,
      // ¿Se dibuja el QR de corte en la hoja? Al crear "Con QR" ya reservó la
      // franja inferior (las celdas vienen subidas en `cells`).
      conQr,
      backMirror: doubleSided ? 'x' : undefined,
      backRotate180: doubleSided ? false : undefined,
      singlePage: true,
      // Guardamos los parámetros crudos para poder re-editar medidas exacto.
      gridParams,
    };
    // Si la grilla se creó para posar un mazo Dobble, posamos encima en vez de
    // abrir una hoja vacía. La plantilla queda como "Guardar como plantilla…".
    if (gridForDobbleReceta) {
      const receta = gridForDobbleReceta;
      setGridForDobbleReceta(null);
      setGridModalOpen(false);
      tpl.name = doubleSided ? 'Plantilla Dobble doble faz' : 'Plantilla Dobble';
      poseDobbleOnTemplate(tpl, receta);
      return;
    }
    openInTab(tpl, { name: tpl.name, forceNew: true });
    setGridModalOpen(false);
  };

  const submitPdfUpload = async ({
    margin: rawMargin, doubleSided, tags = false, tagsBackLayout = 'same', name, categoria,
  }) => {
    const file = pdfUpload?.file;
    setPdfUpload(null);
    if (!file) return;
    const margin = parseFloat(String(rawMargin ?? '').replace(',', '.'));
    if (!Number.isFinite(margin) || margin < 0 || margin > 50) {
      setToast({ kind: 'error', text: 'Margen inválido. Tiene que ser entre 0 y 50 mm.' });
      return;
    }
    setUploading(true);
    setToast(null);
    try {
      const saved = await createFromPdf(file, {
        markMarginMm: margin,
        doubleSided,
        tags,
        tagsBackLayout,
        name,
        categoria,
      });
      // Abrimos la plantilla recien creada en tab nueva (forceNew=true para
      // no pisar el trabajo en curso).
      openInTab(saved, { name: saved.name, forceNew: true });
      if (isTagSheet(saved)) {
        const info = tagSheetInfo(saved.tags.cortesBase);
        const avisos = checkTagSheet({
          cortesBase: saved.tags.cortesBase,
          cajas: saved.tags.cajas,
          backLayout: saved.tags.backLayout,
          pageWidthMm: saved.pageWidthMm,
          pageHeightMm: saved.pageHeightMm,
          markMarginMm: saved.markMarginMm,
        });
        const resumen = `Plancha de tags "${saved.name}" lista: ${info.pieces} tag${info.pieces === 1 ? '' : 's'}, `
          + `${saved.celdasDorso.length} lugar${saved.celdasDorso.length === 1 ? '' : 'es'} para el logo, `
          + (info.holes > 0
            ? `${info.withHole} con agujero dibujado.`
            : 'sin agujero dibujado (lo podés agregar desde "Agujero").')
          // Si el dorso solo calza de la otra manera, se cargó así y se avisa.
          + (saved.tags.backLayout !== (tagsBackLayout === 'printed' ? 'printed' : 'same')
            ? (saved.tags.backLayout === 'same'
              ? ' Vi que el dorso está dibujado en el mismo lugar que el frente, así que lo doy vuelta yo.'
              : ' Vi que el dorso ya está espejado, así que lo dejo como está.')
            : '');
        setToast(avisos.length
          ? { kind: 'error', text: `${resumen} ⚠ ${avisos.join(' ⚠ ')}` }
          : { kind: 'success', text: `${resumen} Cargá el logo desde el panel de la derecha.` });
        return;
      }
      setToast({
        kind: 'success',
        text: `Plantilla "${saved.name}" lista. ${saved.celdas.length} celda${
          saved.celdas.length === 1 ? '' : 's'
        }${saved.cortes?.length ? `, ${saved.cortes.length} polilíneas de corte` : ''}${
          doubleSided ? ' · doble faz' : ''
        }.`,
      });
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `No se pudo cargar el PDF: ${err.message}` });
    } finally {
      setUploading(false);
    }
  };

  // Rasteriza un PDF a 300dpi y devuelve entries con el shape que espera
  // PdfImageExtractModal (mismas claves que extract_pdf_images, con dataUrl
  // en vez de path). Lo usan dos flujos: fallback automatico cuando no hay
  // imagenes embebidas (PDF "a curvas") y el boton "Usar paginas enteras"
  // cuando las imagenes embebidas son tiles que no representan lo que se ve.
  const rasterizeBytesToImageEntries = async (bytes) => {
    // Copia: pdfjs se queda con el buffer que recibe (lo deja vacío). Sin la
    // copia, los bytes guardados del PDF no sirven para nada más después.
    const pages = await rasterizePdfPages(new Uint8Array(bytes.slice(0)), 300);
    if (!pages || pages.length === 0) return null;
    return pages.map((p) => {
      const base64 = p.dataUrl.slice(p.dataUrl.indexOf(',') + 1);
      return {
        xref: `page_${p.pageIndex}`,
        ext: 'png',
        width: p.widthPx,
        height: p.heightPx,
        dataUrl: p.dataUrl,
        thumbBase64: base64,
        placements: 1,
        sizeBytes: 0,
        placementMm: { w: p.widthMm, h: p.heightMm },
        pageIndex: p.pageIndex,
      };
    });
  };

  // Renderiza cada PIEZA del PDF (recorta la region de cada imagen desde la
  // pagina, componiendo mascaras/overlays) via el motor Python. Devuelve
  // { images, tmpDir } con la misma forma que extract (paths en tmpDir) o null.
  const regionsEntriesFromBytes = async (bytes) => {
    try {
      const res = await window.printlayout.pdf.renderRegions(bytes, 300);
      if (!res?.ok || !res.images?.length) return null;
      return { images: res.images, tmpDir: res.tmpDir };
    } catch (err) {
      console.error(err);
      return null;
    }
  };

  const handleImportPdfImages = async (file) => {
    if (!file || extractingPdf) return;
    setExtractingPdf(true);
    setToast(null);
    try {
      const bytes = await file.arrayBuffer();
      const result = await window.printlayout.pdf.extractImages(bytes);
      if (!result?.ok) {
        setToast({
          kind: 'error',
          text: `No se pudo procesar el PDF: ${result?.error ?? 'error desconocido'}`,
        });
        return;
      }
      if (result.images && result.images.length > 0) {
        // Si el PDF trae imagenes con transparencia (mascaras), las embebidas
        // salen como circulos/recuadros vacios: renderizamos cada PIEZA desde la
        // pagina (compone la mascara → el diseno real). Caso "tira de stickers".
        if (result.maskedImages) {
          const regions = await regionsEntriesFromBytes(bytes);
          if (regions) {
            if (result.tmpDir) {
              try { await window.printlayout.pdf.cleanupExtracted(result.tmpDir); } catch {}
            }
            setPdfExtract({
              fileName: file.name,
              tmpDir: regions.tmpDir,
              images: regions.images,
              mode: 'regions',
              pdfBytes: bytes,
            });
            return true;
          }
          // Si el render de piezas falló, seguimos con las embebidas (tmpDir intacto).
        }
        // Guardamos bytes en el ctx para poder ofrecer "Usar paginas enteras"
        // sin pedir el archivo de nuevo si las imagenes embebidas no sirven.
        setPdfExtract({
          fileName: file.name,
          tmpDir: result.tmpDir,
          images: result.images,
          mode: 'embedded',
          pdfBytes: bytes,
        });
        return true;
      }
      // No hay imagenes embebidas: probable PDF "a curvas" (vectorial puro).
      // Fallback: rasterizar cada pagina a 300dpi y ofrecerlas como imagenes.
      if (result.tmpDir) {
        try { await window.printlayout.pdf.cleanupExtracted(result.tmpDir); } catch {}
      }
      let images;
      try {
        images = await rasterizeBytesToImageEntries(bytes);
      } catch (err) {
        console.error(err);
        setToast({
          kind: 'error',
          text: `No se pudo rasterizar el PDF: ${err.message}`,
        });
        return;
      }
      if (!images) {
        setToast({
          kind: 'error',
          text: 'El PDF no tiene páginas legibles.',
        });
        return;
      }
      setPdfExtract({
        fileName: file.name,
        tmpDir: null,
        images,
        mode: 'rasterized',
        pdfBytes: bytes,
      });
      return true;
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `Error extrayendo imágenes: ${err.message}` });
    } finally {
      setExtractingPdf(false);
    }
    // false = no se abrió la ventana del PDF (falló o ya había otro en curso).
    return false;
  };

  // Importar VARIOS PDFs juntos (panel Fotos): acepta un File o un array. Los
  // encola; el effect de abajo los procesa de a uno (el modal de PDF es por
  // archivo). Cada PDF elegido suma sus imágenes al panel; al confirmar, sigue
  // el próximo solo.
  const handleImportPdfs = (input) => {
    const files = (Array.isArray(input) ? input : [input]).filter(Boolean);
    if (files.length === 0) return;
    setPdfQueue((q) => [...q, ...files]);
    if (files.length > 1) {
      setToast({ kind: 'info', text: `${files.length} PDFs en cola: los vas eligiendo de a uno.` });
    }
  };

  // Avanza la cola de PDFs: cuando no hay modal abierto ni extracción en curso y
  // quedan PDFs, procesa el siguiente. El ref sincrónico evita doble disparo.
  useEffect(() => {
    if (pdfExtract || extractingPdf || pdfQueueBusyRef.current || pdfQueue.length === 0) return;
    pdfQueueBusyRef.current = true;
    const [next, ...rest] = pdfQueue;
    setPdfQueue(rest);
    Promise.resolve(handleImportPdfImages(next)).finally(() => {
      pdfQueueBusyRef.current = false;
    });
  }, [pdfExtract, extractingPdf, pdfQueue]);

  // Si las imagenes embebidas no sirven (PDF con capas/overlay/fondo), el
  // usuario aprieta "Usar paginas enteras" en el modal y reabrimos en modo
  // rasterizado usando los bytes ya cargados.
  const handleSwitchToRasterized = async () => {
    const ctx = pdfExtract;
    if (!ctx?.pdfBytes || extractingPdf) return;
    setExtractingPdf(true);
    try {
      const images = await rasterizeBytesToImageEntries(ctx.pdfBytes);
      if (!images) {
        setToast({ kind: 'error', text: 'El PDF no tiene páginas legibles.' });
        return;
      }
      if (ctx.tmpDir) {
        try { await window.printlayout.pdf.cleanupExtracted(ctx.tmpDir); } catch {}
      }
      setPdfExtract({
        fileName: ctx.fileName,
        tmpDir: null,
        images,
        mode: 'rasterized',
        pdfBytes: ctx.pdfBytes,
      });
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `No se pudo rasterizar: ${err.message}` });
    } finally {
      setExtractingPdf(false);
    }
  };

  // Modo "piezas": recorta cada imagen del PDF desde la pagina (compone
  // mascaras/overlays). Lo dispara el boton del modal si el auto no acerto.
  const handleSwitchToRegions = async () => {
    const ctx = pdfExtract;
    if (!ctx?.pdfBytes || extractingPdf) return;
    setExtractingPdf(true);
    try {
      const regions = await regionsEntriesFromBytes(ctx.pdfBytes);
      if (!regions) {
        setToast({ kind: 'error', text: 'No se pudieron recortar las piezas del PDF.' });
        return;
      }
      if (ctx.tmpDir) {
        try { await window.printlayout.pdf.cleanupExtracted(ctx.tmpDir); } catch {}
      }
      setPdfExtract({
        fileName: ctx.fileName,
        tmpDir: regions.tmpDir,
        images: regions.images,
        mode: 'regions',
        pdfBytes: ctx.pdfBytes,
      });
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `No se pudieron recortar las piezas: ${err.message}` });
    } finally {
      setExtractingPdf(false);
    }
  };

  const submitPdfExtract = async (chosen) => {
    const ctx = pdfExtract;
    const tplId = selected?.id; // la pestaña donde se eligieron (leerlas tarda)
    setPdfExtract(null);
    const dest = pdfExtractDest;
    const pending = pdfExtractPending;
    if (!ctx || !chosen?.length) {
      setPdfExtractDest(null);
      setPdfExtractPending([]);
      if (ctx?.tmpDir) {
        try { await window.printlayout.pdf.cleanupExtracted(ctx.tmpDir); } catch {}
      }
      // Si el PDF era para el acomodar y había imágenes sueltas en el lote, abrí
      // el pack igual con esas (el usuario canceló solo la parte del PDF).
      if (dest && pending.length) {
        if (dest === 'autopack') setAutoPackFiles(pending);
        else setCountPackFiles(pending);
      }
      return;
    }
    try {
      // Cada entry: { file, placementMm }. placementMm prevalece sobre el DPI
      // del archivo embebido (el DPI casi nunca refleja el uso real en el PDF).
      // Si img.dataUrl existe (paginas rasterizadas de PDF a curvas), se usa
      // directo en vez de leer del tmpDir; si no, se lee el archivo extraido.
      const filesWithMeta = [];
      let counter = 1;
      // Páginas enteras: cada imagen recuerda de qué página del PDF salió, así
      // al RECORTARLA la zona se vuelve a dibujar desde el PDF (no se pixela).
      let pdfU8 = null;
      try {
        if (ctx.mode === 'rasterized' && ctx.pdfBytes?.byteLength > 0) {
          pdfU8 = new Uint8Array(ctx.pdfBytes.slice(0));
        }
      } catch { pdfU8 = null; } // sin el PDF a mano se recorta como siempre
      for (const img of chosen) {
        let bytes;
        if (img.dataUrl) {
          const base64 = img.dataUrl.slice(img.dataUrl.indexOf(',') + 1);
          const bin = atob(base64);
          bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        } else {
          const r = await window.printlayout.pdf.readExtractedImage(img.path);
          if (!r?.ok || !r.bytes) continue;
          bytes = r.bytes;
        }
        const mime = img.ext === 'png' ? 'image/png' : 'image/jpeg';
        const copies = Math.max(1, img.copies || 1);
        for (let i = 0; i < copies; i++) {
          const suffix = copies > 1 ? ` (${i + 1})` : '';
          const baseName = (ctx.fileName || 'pdf').replace(/\.pdf$/i, '');
          // Para paginas rasterizadas: nombrar por pagina (mas legible).
          const label = img.pageIndex
            ? `pag ${img.pageIndex}`
            : `${counter}`;
          const fileName = `${baseName} - ${label}${suffix}.${img.ext === 'png' ? 'png' : 'jpg'}`;
          filesWithMeta.push({
            file: new File([bytes], fileName, { type: mime }),
            placementMm: img.placementMm ?? null,
            pageIndex: pdfU8 && img.pageIndex ? img.pageIndex : null,
          });
        }
        counter++;
      }
      if (filesWithMeta.length === 0) {
        setToast({ kind: 'error', text: 'No se pudo leer ninguna imagen extraída.' });
        return;
      }
      // Destino = acomodar: las imágenes del PDF (+ las sueltas del lote) van al
      // pack, no al panel Fotos. Mismo modal/params que la importación normal.
      if (dest) {
        setPdfExtractDest(null);
        setPdfExtractPending([]);
        if (ctx?.tmpDir) {
          try { await window.printlayout.pdf.cleanupExtracted(ctx.tmpDir); } catch {}
        }
        // El tamaño real de cada pieza del PDF viaja anotado: en el acomodar se
        // muestra en mm y, si se recorta, el recorte sabe cuánto mide.
        for (const m of filesWithMeta) {
          setFileSizeMm(m.file, m.placementMm);
          if (m.pageIndex) setFilePdfSource(m.file, { bytes: pdfU8, pageIndex: m.pageIndex });
        }
        const packFiles = [...pending, ...filesWithMeta.map((m) => m.file)];
        if (dest === 'autopack') setAutoPackFiles(packFiles);
        else setCountPackFiles(packFiles);
        return;
      }
      // Grupo de este PDF: permite "aplicar a todas las de este PDF" al editar.
      const pdfGroup = `pdf:${(ctx.fileName || 'pdf')}:${Date.now()}`;
      const loaded = [];
      for (const item of filesWithMeta) {
        try {
          const img = await readImageFile(item.file, {
            physicalSizeMmOverride: item.placementMm,
          });
          img.pdfGroup = pdfGroup;
          if (item.pageIndex) registerPdfSource(img.dataUrl, { bytes: pdfU8, pageIndex: item.pageIndex });
          loaded.push(img);
        } catch (err) {
          console.warn('No se pudo cargar imagen extraida:', err);
        }
      }
      if (loaded.length === 0) {
        setToast({ kind: 'error', text: 'Las imágenes extraídas no se pudieron cargar.' });
        return;
      }
      if (!sigueEnPestana(tplId)) return;
      await handleAddImages(loaded, { tplId });
      if (!layout.isCurrentTemplate(tplId)) return; // el aviso ya salió
      setToast({
        kind: 'success',
        text: `${loaded.length} imagen${loaded.length === 1 ? '' : 'es'} importada${loaded.length === 1 ? '' : 's'} desde el PDF.`,
      });
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `Error importando: ${err.message}` });
    } finally {
      if (ctx?.tmpDir) {
        try { await window.printlayout.pdf.cleanupExtracted(ctx.tmpDir); } catch {}
      }
    }
  };

  // ¿Se puede posar frente/dorso sobre la plantilla actual? Requiere doble faz
  // legacy (grilla con celdas/celdasDorso, no multi-página) con celdas.
  const canPoseFrontBack = !!selected
    && !!selected.doubleSided
    && !isTagSheet(selected)
    && fixedPageCount(selected) === null
    && (layout.cellsPerPage || 0) > 0;

  // Lee una PIEZA del PDF (del modal de extracción) a un objeto imagen editable,
  // respetando su tamaño físico (placementMm). Mismo criterio que submitPdfExtract.
  const pieceToImage = async (piece, label) => {
    let bytes;
    if (piece.dataUrl) {
      const base64 = piece.dataUrl.slice(piece.dataUrl.indexOf(',') + 1);
      const bin = atob(base64);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else {
      const r = await window.printlayout.pdf.readExtractedImage(piece.path);
      if (!r?.ok || !r.bytes) return null;
      bytes = r.bytes;
    }
    const mime = piece.ext === 'png' ? 'image/png' : 'image/jpeg';
    const ext = piece.ext === 'png' ? 'png' : 'jpg';
    const file = new File([bytes], `${label}.${ext}`, { type: mime });
    return readImageFile(file, { physicalSizeMmOverride: piece.placementMm ?? null });
  };

  // Posar frente/dorso desde el modal de importación del PDF: cada frente se
  // empareja con su dorso y se arma la hoja doble faz sobre la plantilla actual.
  // El corte queda por PDF (esta hoja), y las imágenes quedan editables.
  const submitPdfExtractPose = async (plan) => {
    const ctx = pdfExtract;
    const tplId = selected?.id; // la pestaña donde se posa (cargar tarda)
    setPdfExtract(null);
    setPdfExtractDest(null);
    setPdfExtractPending([]);
    const pairs = Array.isArray(plan?.pairs) ? plan.pairs : [];
    if (!ctx || pairs.length === 0) {
      if (ctx?.tmpDir) { try { await window.printlayout.pdf.cleanupExtracted(ctx.tmpDir); } catch {} }
      return;
    }
    if (!canPoseFrontBack) {
      setToast({ kind: 'error', text: 'Necesitás una plantilla DOBLE FAZ seleccionada para posar frente y dorso.' });
      if (ctx?.tmpDir) { try { await window.printlayout.pdf.cleanupExtracted(ctx.tmpDir); } catch {} }
      return;
    }
    setToast({ kind: 'info', text: 'Posando frente y dorso…' });
    try {
      const baseName = (ctx.fileName || 'pdf').replace(/\.pdf$/i, '');
      // Grupo de este PDF: permite "aplicar a todas las de este PDF" al editar
      // (aunque el PDF ocupe varias hojas).
      const pdfGroup = `pdf:${(ctx.fileName || 'pdf')}:${Date.now()}`;
      // Cargar cada pieza única (frentes + dorsos) UNA vez → objeto imagen.
      const imgByXref = new Map();
      // role ('front'|'back'): "aplicar a todas las de este PDF" solo toca las del
      // MISMO rol → editar un frente no pisa el dorso (que suele ser único y
      // compartido por muchas cartas). El primer uso de una pieza fija su rol.
      // Clave por rol + pieza: frente y dorso giran distinto (M7.7), así que una
      // misma pieza usada de frente y de dorso son dos imágenes.
      const claveDe = (piece, role) => `${role}:${piece?.xref}`;
      const ensureLoaded = async (piece, label, role) => {
        if (!piece) return null;
        const clave = claveDe(piece, role);
        if (imgByXref.has(clave)) return imgByXref.get(clave);
        const loaded = await pieceToImage(piece, label);
        // Auto-rotar a la orientación de la plantilla, IGUAL que el import normal
        // (submitPdfExtract → handleAddImages). Sin esto el posado dejaba la
        // tarjeta "al revés" (apaisada en celda vertical o viceversa). El dorso
        // gira al revés que el frente: así queda derecho al dar vuelta la hoja.
        const { img: girada } = loaded ? await autoRotateForTemplate(loaded, { role }) : { img: null };
        const img = withFrameFit(selected, girada); // con marco: "Rellenar"
        if (img) { img.pdfGroup = pdfGroup; img.pdfRole = role; imgByXref.set(clave, img); }
        return img;
      };
      let counter = 1;
      for (const pair of pairs) {
        await ensureLoaded(pair.front, `${baseName} - ${counter++}`, 'front');
        await ensureLoaded(pair.back, `${baseName} - dorso`, 'back');
      }
      // Armar las tarjetas: cada frente (expandido por copias) con su dorso.
      const cards = [];
      for (const pair of pairs) {
        const frontImg = imgByXref.get(claveDe(pair.front, 'front'));
        const backImg = pair.back ? imgByXref.get(claveDe(pair.back, 'back')) : null;
        if (!frontImg) continue;
        const copies = Math.max(1, pair.front?.copies || 1);
        for (let c = 0; c < copies; c++) cards.push({ front: frontImg, back: backImg });
      }
      if (cards.length === 0) {
        setToast({ kind: 'error', text: 'No se pudo cargar ninguna carta del PDF.' });
        return;
      }
      const added = cards.length;
      // Si se cambió de pestaña mientras se cargaban, no se posa en la otra
      // (reemplazaba sus imágenes por las de este mazo).
      if (!sigueEnPestana(tplId)) return;
      // AGREGAR al mazo (no reemplaza) APROVECHANDO EL ESPACIO LIBRE: el lote
      // nuevo llena las celdas que quedaron libres y recién ahí abre hojas.
      const res = layout.appendFrontBackPairs(cards);
      if (!res) {
        setToast({ kind: 'error', text: 'No se pudo posar (¿la plantilla es doble faz?).' });
        return;
      }
      // Saltar a la hoja donde arrancó lo recién agregado.
      if (typeof res.startPage === 'number') setCurrentPage(res.startPage);
      setToast({
        kind: 'success',
        text: `+${added} carta${added === 1 ? '' : 's'} agregada${added === 1 ? '' : 's'} (aprovechando el espacio libre). Mazo: ${res.totalCards} carta${res.totalCards === 1 ? '' : 's'} en ${res.totalPages} hoja${res.totalPages === 1 ? '' : 's'}. Editá por PDF con «Aplicar a este PDF».`,
      });
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `Error posando: ${err.message}` });
    } finally {
      if (ctx?.tmpDir) { try { await window.printlayout.pdf.cleanupExtracted(ctx.tmpDir); } catch {} }
    }
  };

  // Convierte HEIC/HEIF a JPEG antes de abrir el modal de pack, asi las vistas
  // previas y el calculo de dimensiones (que usan <img>) funcionan.
  const convertHeicWithToast = async (files) => {
    const skipped = [];
    const out = await prepareIncomingImageFiles(files, {
      onHeicStart: (n) => setToast({
        kind: 'info',
        text: `Convirtiendo ${n} foto${n === 1 ? '' : 's'} de iPhone (HEIC)…`,
      }),
      onSkip: (s) => skipped.push(s),
    });
    reportImportSkips(skipped);
    return out;
  };

  const isPdfFile = (f) => (f?.type || '').toLowerCase().includes('pdf') || /\.pdf$/i.test(f?.name || '');

  // Arranca el acomodar (por tamaño o por cantidad). Si entre los archivos hay un
  // PDF, lo mandamos al MISMO modal de importar PDF (elegir páginas/imágenes,
  // "usar páginas enteras", copias); lo que el usuario elija alimenta el pack.
  // Las imágenes sueltas del mismo lote se juntan con lo que salga del PDF.
  const startPack = async (files, dest, setFiles) => {
    if (!files?.length) return;
    const pdfs = files.filter(isPdfFile);
    const imgs = files.filter((f) => !isPdfFile(f));
    const prepared = imgs.length ? await convertHeicWithToast(imgs) : [];
    if (pdfs.length === 0) {
      if (prepared.length) setFiles(prepared);
      return;
    }
    if (pdfs.length > 1) {
      setToast({ kind: 'info', text: 'Se procesa un PDF por vez; cargá los demás después.' });
    }
    if (extractingPdf) {
      // Hay otro PDF abriéndose: no le cambiamos el destino a ese.
      setToast({ kind: 'info', text: 'Esperá a que termine de abrir el PDF anterior.' });
      return;
    }
    setPdfExtractDest(dest);
    setPdfExtractPending(prepared);
    const abierto = await handleImportPdfImages(pdfs[0]);
    if (!abierto) {
      // El PDF no se pudo abrir: el destino "acomodar" no puede quedar pegado
      // (el próximo PDF importado a mano iría a parar al acomodo: m7.11). Las
      // imágenes sueltas del lote siguen al acomodo igual.
      setPdfExtractDest(null);
      setPdfExtractPending([]);
      if (prepared.length) setFiles(prepared);
    }
  };

  const handleStartAutoPack = (files) => startPack(files, 'autopack', setAutoPackFiles);
  const handleStartCountPack = (files) => startPack(files, 'countpack', setCountPackFiles);

  const submitCountPack = async ({
    paperWidthMm, paperHeightMm, pages, files, cellMapping,
    totalCells, uniqueUsed, totalInput, pageCount, countPerPage, conQr = false,
  }) => {
    setCountPackFiles(null);
    if (!files?.length) return;
    try {
      const loaded = await readImageFiles(files);
      if (loaded.length === 0) {
        setToast({ kind: 'error', text: 'No se pudieron leer las imágenes.' });
        return;
      }
      const name = pageCount > 1
        ? `Por cantidad (${countPerPage}/hoja · ${pageCount} hojas)`
        : `Por cantidad (${countPerPage} en hoja)`;
      const tpl = {
        name,
        pdfBase64: null,
        pageWidthMm: paperWidthMm,
        pageHeightMm: paperHeightMm,
        pageCount,
        celdas: pages[0]?.celdas ?? [],
        pages,
        celdasDorso: [],
        cortes: [],
        markMarginMm: 0,
        doubleSided: false,
        singlePage: true,
        // "Con QR": el acomodo ya reservó la franja del QR (celdas centradas con
        // lugar). conQr controla si el QR se dibuja cuando después agregás las
        // marcas de corte. Sin QR → false (no dibuja aunque agregues marcas).
        conQr,
      };
      const tabId = openInTab(tpl, { name, forceNew: true });
      setPendingAutoAssign({
        templateId: `tabtpl_${tabId}`,
        images: loaded,
        cellMapping,
      });
      setToast({
        kind: 'success',
        text: pageCount > 1
          ? `Plantilla creada: ${uniqueUsed} imágenes en ${pageCount} hojas (${countPerPage} por hoja).`
          : `Plantilla creada: ${countPerPage} celdas, ${uniqueUsed} imagen${uniqueUsed === 1 ? '' : 'es'}.`,
      });
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `Error en acomodar por cantidad: ${err.message}` });
    }
  };

  const handleStartPhotoSize = async (files) => {
    if (!files?.length) return;
    const prepared = await convertHeicWithToast(files);
    if (prepared.length) setPhotoSizeFiles(prepared);
  };

  // "Fotos con medida": cada foto a su tamaño, empaquetadas y paginadas. Arma la
  // plantilla multi-hoja con las fotos ya asignadas. Las caras se detectan al
  // leer las fotos (readImageFiles) → "Enfocar caras"/rellenado centrado andan.
  const submitPhotoSize = async ({
    paperWidthMm, paperHeightMm, pages, files, cellMapping, pageCount, placed, skipped,
  }) => {
    setPhotoSizeFiles(null);
    if (!files?.length || !placed) return;
    try {
      const loaded = await readImageFiles(files);
      if (loaded.length === 0) {
        setToast({ kind: 'error', text: 'No se pudieron leer las fotos.' });
        return;
      }
      const name = pageCount > 1
        ? `Fotos con medida (${placed} · ${pageCount} hojas)`
        : `Fotos con medida (${placed} fotos)`;
      const tpl = {
        name,
        pdfBase64: null,
        pageWidthMm: paperWidthMm,
        pageHeightMm: paperHeightMm,
        pageCount,
        celdas: pages[0]?.celdas ?? [],
        pages,
        celdasDorso: [],
        cortes: [],
        markMarginMm: 0,
        doubleSided: false,
        singlePage: true,
      };
      const tabId = openInTab(tpl, { name, forceNew: true });
      setPendingAutoAssign({
        templateId: `tabtpl_${tabId}`,
        images: loaded,
        cellMapping,
      });
      setToast({
        kind: 'success',
        text: skipped > 0
          ? `Hoja armada: ${placed} fotos (${skipped} no entraron).`
          : `Hoja armada: ${placed} fotos en ${pageCount} hoja${pageCount === 1 ? '' : 's'}.`,
      });
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `Error al armar por medida: ${err.message}` });
    }
  };

  // "Medidas múltiples": receta de casilleros de distintos tamaños, empaquetados
  // y paginados. Crea una plantilla multi-hoja con casilleros VACÍOS para llenar
  // después con fotos (mismos botones que cualquier plantilla).
  const submitMultiSize = ({
    paperWidthMm, paperHeightMm, pages, pageCount, placed, skipped,
    cutMarginMm = 0, markMarginMm = 0, conQr: wantQr = true, doubleSided = false,
  }) => {
    setMultiSizeOpen(false);
    if (!pages?.length || !placed) return;
    // Corte POR CELDA (cada casillero con su forma: rect o círculo). Como cada
    // hoja puede ser distinta, guardamos los cortes POR PÁGINA (cortesPorPagina):
    // al imprimir se guarda un .plt por hoja y cada hoja lleva su PROPIO QR.
    const hasCut = markMarginMm > 0;
    const cortesPorPagina = hasCut
      ? pages.map((pg) => generateCutsPerCell(pg.celdas ?? [], { cutMarginMm }))
      : [];
    const cortes = cortesPorPagina[0] ?? [];
    const name = pageCount > 1
      ? `Medidas múltiples (${placed} casilleros · ${pageCount} hojas)`
      : `Medidas múltiples (${placed} casilleros)`;
    const tpl = {
      name,
      pdfBase64: null,
      pageWidthMm: paperWidthMm,
      pageHeightMm: paperHeightMm,
      pageCount,
      celdas: pages[0]?.celdas ?? [],
      pages,
      celdasDorso: [],
      cortes,
      // Solo guardamos cortesPorPagina si hay más de una hoja (si es una sola,
      // alcanza con `cortes` y el flujo de QR de siempre).
      cortesPorPagina: hasCut && pages.length > 1 ? cortesPorPagina : undefined,
      cutMarginMm,
      markMarginMm: hasCut ? markMarginMm : 0,
      cutShape: 'rect',
      // "Con QR" (cada hoja lleva el suyo) solo si hay corte y el usuario lo dejó
      // tildado. El packer ya reservó la franja para que no pise los casilleros.
      conQr: wantQr && hasCut,
      doubleSided,
      backMirror: doubleSided ? 'x' : undefined,
      backRotate180: doubleSided ? false : undefined,
      singlePage: true,
      // Marca: plantilla de MEDIDAS MEZCLADAS (casilleros de tamaños varios).
      // Habilita "cantidad por foto POR TAMAÑO" (ver getCellSizeGroups).
      multiSize: true,
    };
    openInTab(tpl, { name, forceNew: true });
    setToast({
      kind: 'success',
      text: (skipped > 0
        ? `Plantilla creada: ${placed} casilleros (${skipped} no entraron).`
        : `Plantilla creada: ${placed} casilleros en ${pageCount} hoja${pageCount === 1 ? '' : 's'}.`)
        + (wantQr && hasCut && pageCount > 1 ? ' Cada hoja lleva su propio QR y corte.' : ''),
    });
  };

  const submitAutoPack = async ({
    paperWidthMm, paperHeightMm, pages, files, cellMapping,
    totalCells, uniqueUsed, totalInput, repeated, pageCount, conQr = false,
    autoPack = null, cutMarginMm = 0, markMarginMm = 0, cutShape = 'rect',
  }) => {
    setAutoPackFiles(null);
    if (!files?.length) return;
    try {
      const loaded = await readImageFiles(files);
      if (loaded.length === 0) {
        setToast({ kind: 'error', text: 'No se pudieron leer las imágenes.' });
        return;
      }
      const name = repeated
        ? `Auto-acomodar (${totalCells} celdas, ${loaded.length} imgs)`
        : pageCount > 1
          ? `Auto-acomodar (${loaded.length} imgs · ${pageCount} hojas)`
          : `Auto-acomodar (${loaded.length})`;
      // Corte: el MISMO para todas las hojas → se genera desde las celdas de la
      // 1ª hoja. Solo si markMarginMm>0 (necesita marcas L para que el plotter
      // alinee). Además, con corte NORMALIZAMOS a grilla única (todas las hojas
      // con el layout de la más llena; sobrantes = huecos) para que el corte
      // coincida en todas y nada quede "fuera de la grilla".
      let outPages = pages;
      let outCellMapping = cellMapping;
      let outPageCount = pageCount;
      if (markMarginMm > 0) {
        const packPages = pages.map((pg) => pg.celdas ?? []);
        const norm = buildCutPages(packPages, cellMapping);
        outPages = norm.pages;
        outCellMapping = norm.cellMapping;
        outPageCount = norm.numPages;
      }
      // Mismo corte en todas las hojas (grilla única) o uno por hoja si los
      // casilleros son de medidas distintas (ver buildCutPages).
      const corte = regenerateGridCuts({ celdas: outPages[0]?.celdas ?? [], pages: outPages, cutShape, cutMarginMm, markMarginMm });
      const cortes = corte.cortes;
      const tpl = {
        name,
        pdfBase64: null,
        pageWidthMm: paperWidthMm,
        pageHeightMm: paperHeightMm,
        pageCount: outPageCount,
        // Modelo multi-page: cada hoja tiene sus propias celdas. celdas legacy
        // queda como las de la primera hoja (para compatibilidad de helpers
        // que aun lo usan, como templateOrientation).
        celdas: outPages[0]?.celdas ?? [],
        pages: outPages,
        celdasDorso: [],
        cortes,
        cortesPorPagina: corte.cortesPorPagina,
        cutMarginMm,
        markMarginMm,
        cutShape,
        doubleSided: false,
        singlePage: true,
        // "Con QR": el acomodo ya reservó la franja del QR (celdas centradas con
        // lugar). conQr controla si el QR se dibuja al agregar las marcas.
        conQr,
        // Receta del acomodo "por tamaño" → habilita RE-ACOMODAR por cantidad
        // respetando el tamaño físico (ver repackByQuantity).
        autoPack,
      };
      const tabId = openInTab(tpl, { name, forceNew: true });
      setPendingAutoAssign({
        templateId: `tabtpl_${tabId}`,
        images: loaded,
        cellMapping: outCellMapping,
      });
      if (repeated) {
        setToast({
          kind: 'success',
          text: `Plantilla creada: ${totalCells} celdas repitiendo ${uniqueUsed} imagen${uniqueUsed === 1 ? '' : 'es'}.`,
        });
      } else if (uniqueUsed < totalInput) {
        setToast({
          kind: 'success',
          text: `Plantilla creada: ${uniqueUsed} de ${totalInput} imágenes en ${pageCount} hoja${pageCount === 1 ? '' : 's'} (${totalInput - uniqueUsed} no entraron).`,
        });
      } else {
        setToast({
          kind: 'success',
          text: `Plantilla creada: ${uniqueUsed} imágenes en ${pageCount} hoja${pageCount === 1 ? '' : 's'}.`,
        });
      }
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `Error en auto-acomodar: ${err.message}` });
    }
  };

  // Recupera la receta de acomodo "por tamaño" de una plantilla. Las nuevas la
  // traen en template.autoPack; las viejas (creadas antes de guardarla) se
  // reconstruyen mirando las celdas: si todas comparten alto → dim fija 'alto';
  // si comparten ancho → 'ancho'. Márgenes/separación caen a los defaults del
  // modal (el re-acomodo queda parejo aunque no sea idéntico al original).
  // (Las de medidas múltiples NUNCA son "por tamaño", aunque sus casilleros
  // coincidan en una medida: auditoría M7.6. Ver sizeRecipeOf.)
  const getSizeRecipe = (tpl) => sizeRecipeOf(tpl);

  const isSizePackTemplate = (tpl) =>
    fixedPageCount(tpl) !== null && getSizeRecipe(tpl) !== null;

  // Agrupa las celdas de una plantilla por TAMAÑO (ancho×alto + forma), en el
  // orden plano de asignación (mismas hojas/celdas que el array de assignments
  // del frente). Cada grupo trae los índices planos de sus celdas. Se usa para
  // "cantidad por foto por tamaño" en plantillas de medidas mezcladas. Ordena
  // por área descendente (los tamaños grandes primero).
  const getCellSizeGroups = (tpl) => {
    if (!tpl) return [];
    const pages = Array.isArray(tpl.pages) && tpl.pages.length > 0
      ? tpl.pages
      : [{ celdas: tpl.celdas ?? [] }];
    const round = (n) => Math.round((Number(n) || 0) * 100) / 100;
    const map = new Map();
    let flat = 0;
    for (const pg of pages) {
      const cells = pg?.celdas ?? [];
      for (const c of cells) {
        const shape = c.shape ?? tpl.cutShape ?? 'rect';
        const w = round(c.w);
        const h = round(c.h);
        const key = shape === 'circle' ? `c:${w}` : `r:${w}x${h}`;
        if (!map.has(key)) map.set(key, { key, w, h, shape, cellFlatIdxs: [] });
        map.get(key).cellFlatIdxs.push(flat);
        flat += 1;
      }
    }
    return [...map.values()]
      .map((g) => ({ ...g, count: g.cellFlatIdxs.length }))
      .sort((a, b) => (b.w * b.h) - (a.w * a.h));
  };

  // ¿Usar el modal "cantidad por foto POR TAMAÑO" (agrupado)? Sí para plantillas
  // de celdas FIJAS que NO son "por tamaño" (esas re-empaquetan con
  // repackByQuantity): medidas mezcladas y también grillas multi-hoja fijas
  // (quedan como 1 solo grupo). Las legacy (una hoja que crece) siguen con el
  // modal plano de siempre (applyImageQuantities).
  const isMultiSizeQtyTemplate = (tpl) => {
    if (!tpl) return false;
    if (isSizePackTemplate(tpl)) return false;
    if (fixedPageCount(tpl) === null) return false;
    return getCellSizeGroups(tpl).length >= 1 && totalCells(tpl) > 0;
  };

  // Aplica el plan del modal agrupado: { [groupKey]: [imageId, ...] }. Arma el
  // array plano de asignaciones (celda → foto) respetando el orden de celdas de
  // cada tamaño y lo aplica sobre la plantilla actual (no crea pestaña: la
  // geometría es fija, solo cambia el contenido). Deja huecos donde no se asignó.
  const applySizeGroups = (plan) => {
    const groups = getCellSizeGroups(selected);
    if (!groups.length) return;
    const flat = Array(totalCells(selected)).fill(null);
    for (const g of groups) {
      const seq = plan?.[g.key] ?? [];
      g.cellFlatIdxs.forEach((flatIdx, i) => {
        if (seq[i]) flat[flatIdx] = seq[i];
      });
    }
    const assigned = layout.assignCellsExplicit(flat);
    setCurrentPage(0);
    layout.setSelectedCell(null);
    setToast({
      kind: 'success',
      text: `${assigned || 0} casillero${assigned === 1 ? '' : 's'} acomodado${assigned === 1 ? '' : 's'} por tamaño.`
        + (selected?.doubleSided ? ' (frente; el dorso se completa aparte)' : ''),
    });
  };

  // "Cantidad por foto" sobre una plantilla "por tamaño": reacomoda TODAS las
  // copias pedidas (countsById) respetando el tamaño físico de cada foto,
  // paginando en cuantas hojas hagan falta. Abre el resultado en una pestaña
  // nueva (mismo camino probado que auto-acomodar). Devuelve true si acomodó.
  const repackByQuantity = (countsById) => {
    const imgs = layout.images;
    const recipe = getSizeRecipe(selected);
    if (!imgs?.length || !recipe) return false;

    // Expandir: cada foto repetida según su cantidad. Cada entrada recuerda a
    // qué imagen original pertenece (_imgId).
    const expanded = [];
    for (const img of imgs) {
      const q = Math.max(0, Math.floor(Number(countsById?.[img.id]) || 0));
      for (let k = 0; k < q; k++) {
        expanded.push({ naturalWidth: img.width, naturalHeight: img.height, _imgId: img.id });
      }
    }
    if (expanded.length === 0) return false;

    const paperW = selected.pageWidthMm ?? selected.pages?.[0]?.pageWidthMm ?? 210;
    const paperH = selected.pageHeightMm ?? 297;
    // "Con QR": la franja del QR (arriba y abajo) se reserva IGUAL que al
    // acomodar la primera vez. Antes se perdía y la última fila caía encima del
    // QR (auditoría M7.5).
    const reservaQr = qrReserveMm({
      conQr: selected.conQr === true,
      qrBottomMm: qrConfig?.qrBottomMm ?? 9.5,
      qrSizeMm: qrConfig?.qrSizeMm ?? 8,
      marginY: recipe.marginY,
    });
    const pack = packImagesByFixedDimension({
      images: expanded,
      fixedDim: recipe.fixedDim,
      fixedValueMm: recipe.fixedValueMm,
      paperW,
      paperH,
      marginX: recipe.marginX,
      marginY: recipe.marginY + reservaQr,
      spacingX: recipe.spacingX,
      spacingY: recipe.spacingY,
      repeatToFill: false,
      multiPage: true,
    });
    if (!pack || pack.cells.length === 0) {
      setToast({ kind: 'error', text: 'No se pudo reacomodar con esas cantidades.' });
      return false;
    }

    // Secuencia de imágenes HOJA POR HOJA, en el mismo orden que los casilleros
    // de pack.pages (pack.cells va en orden de colocación, que con hojas que se
    // llenan salteado no coincide: la foto caía en el casillero de otra).
    const seqImgIds = pack.pages.flat().map((c) => expanded[c.imageIndex]._imgId);

    // Imágenes únicas usadas (en orden de primera aparición) + índice para el mapeo.
    const imgById = new Map(imgs.map((i) => [i.id, i]));
    const usedOrder = [];
    const remap = new Map();
    for (const imgId of seqImgIds) {
      if (!remap.has(imgId)) { remap.set(imgId, usedOrder.length); usedOrder.push(imgId); }
    }
    const usedImages = usedOrder.map((id) => imgById.get(id));

    // GRILLA ÚNICA para todas las hojas (sobrantes = huecos, todas alineadas)
    // si los casilleros miden lo mismo; si no, cada hoja con los suyos.
    const seq = seqImgIds.map((id) => remap.get(id));
    const { pages, cellMapping, numPages, perPage, uniforme } = buildCutPages(pack.pages, seq);

    // Hereda el corte del template original.
    const markMarginMm = selected.markMarginMm ?? 0;
    const cutMarginMm = selected.cutMarginMm ?? 0;
    // Hoja por CONTORNO: la nueva también corta por contorno, con los mismos
    // ajustes y sin corte todavía (se traza solo apenas caen las fotos). Antes
    // decía "Contorno" pero cortaba los rectángulos de los casilleros y nunca se
    // recalculaba (auditoría M2.7).
    const contorno = contourCarryFor(selected);
    // Grilla: pasan también el agujero, el radio de las puntas, el corte
    // lineal, el borde blanco y Enteras/Rellenar (antes se perdían).
    const ajustes = contorno || repackCarryFor(selected, { uniforme });
    const corte = contorno
      ? { cortes: [], cortesPorPagina: undefined }
      : regenerateGridCuts({ ...ajustes, celdas: pages[0]?.celdas ?? [], pages, cutMarginMm, markMarginMm });
    const cortes = corte.cortes;
    const placed = seqImgIds.length;
    const name = `Por cantidad (${placed} copias · ${numPages} hoja${numPages === 1 ? '' : 's'})`;
    const tpl = {
      name,
      pdfBase64: null,
      pageWidthMm: paperW,
      pageHeightMm: paperH,
      pageCount: numPages,
      celdas: pages[0]?.celdas ?? [],
      pages,
      celdasDorso: [],
      cortes,
      cortesPorPagina: corte.cortesPorPagina,
      cutMarginMm,
      markMarginMm,
      cutShape: selected.cutShape ?? 'rect',
      // Contorno: los mismos ajustes y el corte vacío (se traza con las fotos).
      // Grilla: agujero, radio, lineal, borde blanco y Enteras/Rellenar.
      ...ajustes,
      doubleSided: false,
      singlePage: true,
      conQr: selected.conQr ?? false,
      autoPack: { mode: 'size', ...recipe },
    };
    const tabId = openInTab(tpl, { name, forceNew: true });
    setPendingAutoAssign({
      templateId: `tabtpl_${tabId}`,
      images: usedImages,
      cellMapping,
    });
    const holes = numPages * perPage - placed;
    setToast({
      kind: 'success',
      text: `${placed} copia${placed === 1 ? '' : 's'} en ${numPages} hoja${numPages === 1 ? '' : 's'}${holes > 0 ? ` (${holes} lugar${holes === 1 ? '' : 'es'} libre${holes === 1 ? '' : 's'})` : ''} (pestaña nueva).`,
    });
    return true;
  };

  // Cortes por contorno. Separamos dos clases de cambio:
  //  - TRAZADO (caro: quita-fondo + Potrace): motor/tolerancia/umbral/tamaño/
  //    suavizado/simplificación → requiere tocar "Aplicar contorno".
  //  - MAPEO (barato: solo offset + filtrar huecos): sangría y huecos →
  //    se aplican AL INSTANTE (re-mapean sobre lo ya trazado, cacheOnly).
  const contourAssignSig = (layout.assignmentsFront || []).join(',');
  // Huella del CONTENIDO de cada imagen asignada: editar una imagen (recortar,
  // girar, quitar fondo) deja el mismo id, así que la firma de arriba no cambia y
  // el contorno quedaba el de la imagen vieja (auditoría G2.1).
  const contourContentSig = (() => {
    if (selected?.cutShape !== 'contour') return '';
    const vistos = new Set();
    const partes = [];
    for (const id of layout.assignmentsFront || []) {
      if (!id || vistos.has(id)) continue;
      vistos.add(id);
      const im = layout.imageMap.get(id);
      // Imagen todavía sin cargar (pestaña a medio abrir): sin firma, así no
      // dispara un recálculo con la hoja incompleta.
      if (!im?.dataUrl) return null;
      partes.push(`${id}@${huella(im.dataUrl) ?? ''}`);
    }
    return partes.join('|');
  })();
  const pickByImage = (byImg, keys) => {
    if (!byImg) return null;
    const out = {};
    for (const [id, o] of Object.entries(byImg)) {
      const picked = {};
      for (const k of keys) if (o[k] !== undefined) picked[k] = o[k];
      if (Object.keys(picked).length) out[id] = picked;
    }
    return Object.keys(out).length ? out : null;
  };
  // includeHoles y suavizado ya NO afectan la máscara/trazado (detectHoles siempre
  // on; la unión/suavizado se hacen al mapear) → son MAPEO barato e instantáneo.
  const TRACE_KEYS = ['engine', 'tolerance', 'threshold', 'turdsize', 'alphamax', 'opttolerance', 'outerBorder'];
  // shape/shapeBleedMm/shapeCornerRadiusMm = FORMA FIJA de una imagen (rectángulo/
  // círculo/óvalo en vez de detectar): pura geometría → también es mapeo.
  const MAP_KEYS = ['bleedMm', 'includeHoles', 'smoothMm', 'shape', 'shapeBleedMm', 'shapeCornerRadiusMm'];
  // Imágenes con forma fija: su corte sigue a DONDE SE IMPRIME la imagen, así que
  // depende del encuadre (Enteras/Rellenar), del borde blanco y del tamaño de la
  // imagen. Eso entra en la firma SOLO si hay alguna (si no, la firma queda
  // idéntica a la de siempre y las hojas existentes no se recalculan solas).
  const contourFixedSig = (() => {
    if (selected?.cutShape !== 'contour' || !selected.contourByImage) return undefined;
    const out = {};
    for (const [id, o] of Object.entries(selected.contourByImage)) {
      if (!isFixedShape(o?.shape)) continue;
      const im = layout.imageMap.get(id);
      out[id] = [im?.fitOverride ?? null, im?.frame?.whiteBorderMm ?? null, im?.width ?? 0, im?.height ?? 0];
    }
    if (!Object.keys(out).length) return undefined;
    return { im: out, fm: selected.fitMode ?? 'contain', wb: selected.cellWhiteBorderMm ?? 0 };
  })();
  // Borde blanco: achica la foto dentro de la celda y el contorno la sigue
  // (auditoría M2.6) → cambiarlo re-mapea. Solo entra en la firma si hay algún
  // borde: sin borde la firma queda la de siempre (no se recalculan solas).
  const contourBorderSig = contourBorderSignature(selected, layout.assignmentsFront, layout.imageMap);
  const contourTraceSig = selected?.cutShape === 'contour'
    ? JSON.stringify({
      e: selected.contourEngine ?? 'potrace',
      t: selected.contourTolerance ?? 32,
      th: selected.contourThreshold ?? 128,
      tu: selected.contourTurdsize ?? 2,
      a: selected.contourAlphamax ?? 1.0,
      o: selected.contourOpttolerance ?? 0.2,
      ob: selected.contourOuterBorder ?? true,
      by: pickByImage(selected.contourByImage, TRACE_KEYS),
    })
    : '';
  // Sangría + huecos + suavizado son mapeo barato (offset/unión) → instantáneo.
  const contourMapSig = selected?.cutShape === 'contour'
    ? JSON.stringify({
      b: selected.contourBleedMm ?? 0,
      h: selected.contourIncludeHoles === true,
      s: selected.contourSmoothMm ?? 0.12,
      // El límite por forma de casillero es MAPEO (un recorte sobre lo ya
      // trazado) → cambiarlo se aplica al instante, sin re-trazar.
      cs: selected.contourClipShape ?? 'none',
      cm: selected.cutMarginMm ?? 0,
      cr: Number(selected.cornerRadiusMm) || 0,
      by: pickByImage(selected.contourByImage, MAP_KEYS),
      fx: contourFixedSig,
      wb: contourBorderSig,
    })
    : '';
  const [contourComputing, setContourComputing] = useState(false);
  // Id de la plantilla en la última corrida de contorno. Sirve para detectar un
  // CAMBIO DE PESTAÑA: en un switch NO recalculamos (los cortes ya están en la
  // plantilla, y recalcular con el layout a medio cargar hacía que el corte "se
  // moviera" o se escribiera en la pestaña equivocada).
  const contourTplRef = useRef(null);
  // Id de pestaña activa SIEMPRE al día, para que un cálculo async que termina
  // después de cambiar de pestaña no escriba el corte en la pestaña equivocada.
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;
  const contourTabSwitched = !!selected && selected.id !== contourTplRef.current;

  const contourFullRunningRef = useRef(false);
  const computeContourRef = useRef(null);
  // Dos cálculos a la vez (cambiar fotos mientras traza, "Aplicar" dos veces):
  // escribe el último pedido, no el último que termina (auditoría M2.8).
  const contourTurnsRef = useRef(null);
  if (!contourTurnsRef.current) contourTurnsRef.current = createLatestWins();
  // puedeTrazar: en un re-mapeo (cacheOnly) con el caché de trazado frío, trazar
  // de verdad en vez de no hacer nada. Solo lo pide un cambio REAL del usuario
  // (ver el efecto de re-mapeo): sin esto, tras reabrir la app el "Sangrado
  // (vivo)" cambiaba el número (y la franja de color) pero el corte quedaba
  // clavado en el valor viejo.
  const computeContourNow = useCallback(async (cacheOnly = false, puedeTrazar = false) => {
    if (!selected || selected.cutShape !== 'contour') return;
    const runTabId = activeTabIdRef.current;
    const cells = selected.celdas ?? [];
    const assignments = layout.assignmentsFront || [];
    if (!cells.length || !assignments.some(Boolean)) return;
    const turno = contourTurnsRef.current.start(runTabId);
    const params = {
      engine: selected.contourEngine ?? 'potrace',
      tolerance: selected.contourTolerance ?? 32,
      threshold: selected.contourThreshold ?? 128,
      turdsize: selected.contourTurdsize ?? 2,
      alphamax: selected.contourAlphamax ?? 1.0,
      opttolerance: selected.contourOpttolerance ?? 0.2,
      bleedMm: selected.contourBleedMm ?? 0,
      includeHoles: selected.contourIncludeHoles === true,
      outerBorder: selected.contourOuterBorder ?? true,
      smoothMm: selected.contourSmoothMm ?? 0.12,
      // "Limitar a la forma": recorta el contorno contra la forma del casillero
      // (círculo/redondeado/rectángulo) usando el MISMO margen/radio que usaría
      // esa forma de corte. Así una plantilla circular da línea redonda aunque la
      // imagen no tenga fondo recortable (antes salía el rectángulo de la foto).
      clipShape: selected.contourClipShape ?? 'none',
      clipMarginMm: selected.cutMarginMm ?? 0,
      clipCornerRadiusMm: Number(selected.cornerRadiusMm) || 0,
      // Encuadre de la hoja: lo usan las imágenes con FORMA FIJA para ubicar el
      // corte donde realmente se imprime la imagen.
      fitMode: selected.fitMode ?? 'contain',
      whiteBorderMm: selected.cellWhiteBorderMm ?? 0,
    };
    if (!cacheOnly) setContourComputing(true);
    try {
      // Corte por contorno POR HOJA: cuando el trabajo tiene más piezas que
      // celdas, se pagina (mismas celdas repetidas, imágenes DISTINTAS por hoja →
      // contornos distintos). Calculamos el contorno de CADA hoja con su tramo de
      // asignaciones y guardamos `cortesPorPagina`, así cada hoja lleva su propio
      // corte y su propio QR (base, base-h2, base-h3…). La paginación es la MISMA
      // que usa la impresión: ceil(asignaciones / celdas-por-hoja).
      // Plantillas con hojas DISTINTAS (medidas múltiples, `pages`): cada hoja
      // con SUS casilleros y su tramo de asignaciones. Antes se usaban los de la
      // hoja 1 para todas y el contorno de la hoja 2 caía corrido (G2.3).
      const hojas = Array.isArray(selected.pages) && selected.pages.length > 0
        ? selected.pages.map((pg) => pg?.celdas ?? [])
        : null;
      const perPage = Math.max(1, cells.length);
      const numPages = hojas ? hojas.length : Math.max(1, Math.ceil(assignments.length / perPage));
      const cortesPorPagina = [];
      const stats = { missing: 0 };
      const mixedOrientations = hasMixedOrientations(selected);
      let desde = 0;
      for (let p = 0; p < numPages; p++) {
        const pageCells = hojas ? hojas[p] : cells;
        const pageAssign = assignments.slice(desde, desde + pageCells.length);
        desde += pageCells.length;
        // eslint-disable-next-line no-await-in-loop
        const pc = await contourCutsByAssignments(pageAssign, pageCells, layout.imageMap, {
          params,
          paramsByImage: selected.contourByImage || null,
          cache: contourCacheRef.current,
          cacheOnly,
          mixedOrientations,
          stats,
        });
        cortesPorPagina.push(pc || []);
      }
      // Si cambiaste de pestaña mientras calculaba, NO escribimos (evita que el
      // corte de esta plantilla caiga en otra).
      if (activeTabIdRef.current !== runTabId) return;
      // Re-mapeo con el caché de trazado frío (tras reiniciar / cambiar de pestaña)
      // en una hoja que mezcla imágenes de FORMA FIJA con imágenes por contorno:
      // las de forma fija sí dan corte (no necesitan trazado) pero las otras no →
      // escribir esto dejaría a las de contorno SIN corte. En ese caso se traza
      // de verdad. (Sin formas fijas no pasa: ahí ninguna da corte y la red de
      // seguridad de abajo evita escribir, como siempre.)
      // Mismo problema al revés: una imagen que estaba en forma fija vuelve a
      // "Detectar" y nunca se trazó en esta sesión (hoja de una sola imagen recién
      // reabierta) → no hay ningún corte y quedaría dibujada la forma vieja. Se
      // reconoce porque la firma aplicada todavía nombra una forma ("shape").
      const hadFixed = typeof selected.contourAppliedMapSig === 'string'
        && selected.contourAppliedMapSig.includes('"shape"');
      if (cacheOnly && stats.missing > 0 && (hadFixed || puedeTrazar === true || cortesPorPagina.some((pc) => pc && pc.length))) {
        if (!contourFullRunningRef.current) {
          contourFullRunningRef.current = true;
          try { await computeContourRef.current?.(false); } finally { contourFullRunningRef.current = false; }
        }
        return;
      }
      // Red de seguridad: si hay celdas con imagen pero NINGUNA hoja dio contorno,
      // NO pisamos los cortes guardados. Pasa cuando el caché de trazado está frío
      // (tras cambiar de pestaña o reiniciar la app) y el re-mapeo no encuentra
      // nada → antes esto BORRABA el corte bueno. Se recalcula con "Aplicar
      // contorno". (Si el usuario vació las celdas, hasAssigned es false y sí se
      // limpia el corte, como corresponde.)
      const hasAssigned = assignments.some(Boolean);
      const anyCut = cortesPorPagina.some((pc) => pc && pc.length);
      if (hasAssigned && !anyCut) return;
      // Un cálculo pedido después ya escribió: este es viejo, no lo pisa.
      if (!turno.commit()) return;
      const cortes = cortesPorPagina[0] ?? [];
      // Solo guardamos cortesPorPagina si hay MÁS de una hoja (una sola → el
      // camino de siempre con `cortes`, así no cambia nada en trabajos de 1 hoja).
      const base = { cortes, cortesPorPagina: numPages > 1 ? cortesPorPagina : undefined };
      handlePatchActiveTemplate(
        cacheOnly
          ? { ...base, contourAppliedMapSig: contourMapSig }
          : {
            ...base,
            contourAppliedTraceSig: contourTraceSig,
            contourAppliedAssignSig: contourAssignSig,
            contourAppliedContentSig: contourContentSig ?? undefined,
            contourAppliedMapSig: contourMapSig,
          },
        // El contorno se recalcula solo (al abrir, al cambiar fotos): eso no es
        // un cambio del usuario. Lo que lo provocó ya marcó "sin guardar".
        { dirty: false },
      );
    } catch (err) {
      console.error('Calcular contornos falló', err);
    } finally {
      if (!cacheOnly) setContourComputing(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, layout.assignmentsFront, layout.imageMap, contourTraceSig, contourAssignSig, contourContentSig, contourMapSig]);

  computeContourRef.current = computeContourNow;

  // Auto FULL (traza): al entrar a Contorno o al cambiar las imágenes asignadas.
  // NO retraza en un cambio de pestaña (contourTabSwitched) ni si el trazado ya
  // corresponde a las imágenes actuales (contourAppliedAssignSig) — así el corte
  // guardado no se recalcula ni se mueve al ir y volver entre pestañas.
  useEffect(() => {
    if (!selected || selected.cutShape !== 'contour') return;
    // Cambio de pestaña: si esta plantilla YA tiene corte guardado, no lo
    // recalculamos (era lo que lo hacía "moverse"). Si no tiene corte todavía
    // (pestaña nueva), sí trazamos.
    if (contourTabSwitched && selected.cortes?.length) return;
    // Traza solo si NO hay corte todavía, o si tenemos una firma de asignación
    // aplicada que dejó de coincidir (el usuario cambió imágenes ESTA sesión).
    // Si ya hay corte y no hay firma previa (plantilla vieja recién cargada), NO
    // re-trazamos: respetamos el corte guardado (evita que "cambie solo" al abrir).
    // Igual si se EDITÓ una imagen asignada (misma id, otro contenido). Solo con
    // firma de contenido guardada: los trabajos de antes no se recalculan solos.
    const needTrace = !(selected.cortes?.length)
      || (selected.contourAppliedAssignSig != null
        && selected.contourAppliedAssignSig !== contourAssignSig)
      || (selected.contourAppliedContentSig != null && contourContentSig != null
        && selected.contourAppliedContentSig !== contourContentSig);
    if (needTrace) computeContourNow(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, selected?.cutShape, contourAssignSig, contourContentSig, contourTabSwitched]);

  // Instantáneo (cacheOnly): sangría/huecos/suavizado → re-mapea sobre lo ya
  // trazado. SOLO cuando esos parámetros cambiaron DE VERDAD (mover un slider),
  // no al cambiar de pestaña ni al reiniciar. Antes se disparaba en el render
  // posterior al switch (cuando contourTabSwitched pasaba a false) y re-mapeaba
  // desde un caché frío → pisaba el corte guardado con vacío. Al comparar contra
  // el mapSig APLICADO (guardado en la plantilla), en un switch/restore coinciden
  // → no se toca el corte.
  //
  // "tocada": el usuario cambió alguno de esos parámetros EN ESTA SESIÓN (la
  // firma dejó de ser la que tenía la pestaña cuando se la vio por primera vez).
  // Ahí, si el caché de trazado está frío (app recién abierta), se traza de
  // verdad para que el corte acompañe al número. Al abrir/restaurar NO se marca
  // (la firma es la primera que se ve) → el corte guardado no se recalcula solo.
  const contourMapSeenRef = useRef({});
  useEffect(() => {
    if (!selected || selected.cutShape !== 'contour') return;
    const vistas = contourMapSeenRef.current;
    let vista = vistas[selected.id];
    if (!vista) { vista = { primera: contourMapSig, tocada: false }; vistas[selected.id] = vista; }
    else if (vista.primera !== contourMapSig) vista.tocada = true;
    if (contourTabSwitched) return;
    // Sin corte previo no hay nada que re-mapear… salvo que haya imágenes con
    // FORMA FIJA: esas no necesitan trazado (es justo el caso "la detección no
    // dio nada y la paso a rectángulo").
    if (!(selected.cortes?.length) && !contourFixedSig) return;
    if (contourMapSig === (selected.contourAppliedMapSig ?? null)) return;
    computeContourNow(true, vista.tocada);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contourMapSig, selected?.contourAppliedMapSig, selected?.id, contourTabSwitched]);

  // Recuerda la plantilla de esta corrida DESPUÉS de los efectos de contorno,
  // así el próximo render sabe si hubo cambio de pestaña.
  useEffect(() => {
    contourTplRef.current = selected?.id ?? null;
  }, [selected?.id]);

  // Cambios de TRAZADO sin aplicar → resalta el botón "Aplicar contorno".
  const contourDirty = selected?.cutShape === 'contour'
    && !!selected.contourAppliedTraceSig
    && contourTraceSig !== selected.contourAppliedTraceSig;

  // Cuando la plantilla recien creada por auto-pack queda activa y el layout
  // hook ya tiene las celdas listas, asignamos las imagenes preloaded segun
  // el cellMapping (que puede repetir indices cuando es modo "repetir").
  useEffect(() => {
    if (!pendingAutoAssign) return;
    if (selected?.id !== pendingAutoAssign.templateId) return;
    if (layout.totalCellsCount === 0) return;
    // Idempotencia: loadImagesWithMapping AGREGA imágenes. En dev, StrictMode
    // corre el efecto dos veces con el mismo pendingAutoAssign → sin este guard
    // la imagen se cargaba duplicada en la lista. Procesamos cada objeto una vez.
    if (processedAutoAssignRef.current === pendingAutoAssign) return;
    processedAutoAssignRef.current = pendingAutoAssign;
    layout.loadImagesWithMapping(pendingAutoAssign.images, pendingAutoAssign.cellMapping);
    setPendingAutoAssign(null);
  }, [pendingAutoAssign, selected?.id, layout.totalCellsCount, layout.loadImagesWithMapping]);

  // Tras adoptar un template en una tab (abrir job, switchear tab con state
  // viejo, crear nueva tab con preset): esperamos a que el cambio de plantilla
  // este aplicado (selected.id matchea el templateId esperado) y volcamos
  // images + assignments al layout via loadFromJob. loadFromJob marca
  // skipNextSnapshot asi NO marca dirty.
  useEffect(() => {
    if (pendingTabLoads.length === 0) return;
    const entry = pendingTabLoads.find((p) => p.templateId === selected?.id);
    if (!entry) return;
    dbg(`[open] pendingLoad MATCH selected=${selected?.id} → loadFromJob images=${entry.images?.length ?? 0}`);
    layout.loadFromJob(entry);
    lastMutationTickRef.current = layout.mutationTick;
    updateActiveTab({ isDirty: false });
    setPendingTabLoads((prev) => prev.filter((p) => p.templateId !== entry.templateId));
  }, [pendingTabLoads, selected?.id, layout, updateActiveTab]);

  // Entrada automática: el main avisa que bajó un pedido de fotos. La lógica
  // vive en src/intake/intakeFotos.js (probada en node): arma UNA hoja por
  // tamaño y la guarda en la carpeta o la deja ABIERTA para que Mariano revise.
  // Nunca imprime/corta solo. Se crea UNA vez (recuerda qué hojas de cada pedido
  // ya abrió, para no duplicar pestañas en los reintentos); lo que cambia entre
  // renders (plantillas, pestañas, cuchilla) se lee de refs.
  const intakeTemplatesRef = useRef(templates);
  intakeTemplatesRef.current = templates;
  const intakeOpenInTabRef = useRef(openInTab);
  intakeOpenInTabRef.current = openInTab;
  const intakeSaveJobRef = useRef(saveJobToDisk);
  intakeSaveJobRef.current = saveJobToDisk;
  const intakeTabsRef = useRef(tabs);
  intakeTabsRef.current = tabs;
  const intakeBladeRef = useRef(bladeOffsetMm);
  intakeBladeRef.current = bladeOffsetMm;
  const handleIntakeOrder = useMemo(() => createFotosIntakeHandler({
    intake: window.printlayout?.intake,
    qrcut: window.printlayout?.qrcut,
    jobs: window.printlayout?.jobs,
    saveJobToDisk: (payload) => intakeSaveJobRef.current(payload),
    openInTab: (tpl, opts) => intakeOpenInTabRef.current(tpl, opts),
    tabAbierta: (tabId) => !!tabId && intakeTabsRef.current.some((t) => t.id === tabId),
    buildOrderJobs,
    getTemplates: () => intakeTemplatesRef.current,
    buildPdf,
    cutForPaper,
    plotterMarkType,
    getBladeOffsetMm: () => intakeBladeRef.current,
    toast: setToast,
    // eslint-disable-next-line no-new
    notify: (title, body) => { new Notification(title, { body }); },
    log: (...a) => console.error(...a),
  }), []);

  // Pedidos de fotos / busca2 que se están armando ahora: si el main reenvía
  // uno que todavía no terminó, se ignora (lo confirma el armado en curso).
  const armandoFotosRef = useRef(new Set());
  const armandoDobbleRef = useRef(new Set());
  const unaVezPorPedido = (set, handler) => (order) => {
    const k = String(order?.id);
    if (set.has(k)) return;
    set.add(k);
    Promise.resolve().then(() => handler(order)).catch(() => {}).finally(() => set.delete(k));
  };

  useEffect(() => {
    const api = window.printlayout?.intake;
    if (!api?.onOrderReady) return undefined;
    return api.onOrderReady(unaVezPorPedido(armandoFotosRef.current, handleIntakeOrder));
  }, [handleIntakeOrder]);

  // Entrada automática Dobble (TOTALMENTE automático, sin clic): el main bajó
  // <id>/receta.json (+ caja.jpg si hay). Acá posamos el combo por defecto,
  // exportamos el PDF doble faz y lo GUARDAMOS EN LA CARPETA sin diálogo. Al
  // terminar confirmamos al main para que marque procesado + limpie el bucket.
  const handleDobbleIntakeOrder = useCallback(async (order) => {
    const id = order?.id;
    const label = `PR-${order?.numero_presupuesto || id}`;
    // bytes (IPC: Buffer→Uint8Array/ArrayBuffer) → dataUrl base64 en chunks
    // (evita desbordar el call stack de String.fromCharCode con imágenes grandes).
    const bytesToDataUrl = (raw, mime) => {
      const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
      let bin = '';
      const CH = 0x8000;
      for (let i = 0; i < bytes.length; i += CH) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
      }
      return `data:${mime};base64,${btoa(bin)}`;
    };
    const mimeFromPath = (p) => {
      const ext = String(p || '').toLowerCase().split('.').pop();
      if (ext === 'png') return 'image/png';
      if (ext === 'webp') return 'image/webp';
      return 'image/jpeg';
    };
    try {
      setToast({ kind: 'info', text: `Procesando pedido busca2 ${label}…` });
      const cfg = await window.printlayout.intake.getConfig().catch(() => null);
      const comboId = cfg?.dobbleComboTemplateId || '';
      const outDir = (cfg?.dobbleOutputDir || '').replace(/[\\/]+$/, '');
      const comboBase = templates.find((t) => t.id === comboId) || null;

      // Sin combo o sin carpeta configurados no podemos exportar: NO marcamos
      // procesado (se reintenta cuando Mariano configure), avisamos.
      if (!comboBase) throw new Error('No hay plantilla combo busca2 configurada (elegila en Pedidos).');
      if (!outDir) throw new Error('No hay carpeta de salida busca2 configurada (elegila en Pedidos).');

      // Estampar el espejo/rotación del DORSO desde la config (default 'x' =
      // "libro", sin rotar). El combo guardado puede haberse creado antes de este
      // fix y NO traer backMirror → backMirrorAxis() caería al default 'y' y el
      // dorso quedaría mal ubicado. Los forzamos SIEMPRE con lo configurado.
      const combo = {
        ...comboBase,
        backMirror: cfg?.dobbleBackMirror === 'y' ? 'y' : 'x',
        backRotate180: !!cfg?.dobbleBackRotate180,
      };

      // 1) Leer receta.json (+ caja) desde temp (el main las bajó).
      const recetaBytes = await window.printlayout.intake.readFile(order.recetaPath);
      if (!recetaBytes) throw new Error('No se pudo leer la receta descargada.');
      const receta = JSON.parse(new TextDecoder('utf-8').decode(recetaBytes));
      let cajaDataUrl = null;
      if (order.cajaPath) {
        const cajaBytes = await window.printlayout.intake.readFile(order.cajaPath);
        if (cajaBytes) cajaDataUrl = bytesToDataUrl(cajaBytes, mimeFromPath(order.cajaPath));
      }

      // 2) Posar el combo (3 hojas A,A,B). La receta ya trae carta.fondoImagen y
      //    el dorso; la caja va al rol frente-caja vía caja.imagen.
      const { spec, warning, error } = await buildDobbleJob(receta, {
        template: combo,
        dobleFaz: order.doble_faz !== false,
        fondoImagen: receta?.carta?.fondoImagen || undefined,
        caja: cajaDataUrl ? { imagen: cajaDataUrl } : undefined,
      });
      if (error || !spec) throw new Error(error || 'No se pudo posar el mazo sobre el combo.');
      if (warning) console.warn('[intake-dobble]', warning);

      // 3) Exportar el PDF (doble faz si corresponde) → bytes, sin diálogo.
      const imageMap = new Map(spec.images.map((im) => [im.id, im]));
      const bytes = spec.template.doubleSided
        ? await buildDoubleSidedPdf(spec.template, spec.assignmentsFront, spec.assignmentsBack, imageMap)
        : await buildPdf(spec.template, spec.assignmentsFront, imageMap);

      // 4) Guardar SOLO en la carpeta (sin diálogo). El main arma el nombre
      //    "PR-<presupuesto> - <nombre del mazo> (pedido <id>).pdf": con el id,
      //    otro pedido del mismo presupuesto y mazo no pisa este PDF.
      const saved = await window.printlayout.dobble.saveSilent(
        outDir, order.numero_presupuesto, order.nombre_mazo, bytes, id,
      );
      if (!saved?.ok) throw new Error(saved?.error || 'No se pudo guardar el PDF.');
      const fileName = saved.fileName || 'PDF';

      // VERIFICACIÓN antes de dar el pedido por procesado. Si algo no da, tiramos
      // → el catch manda ok:false → el main NO marca procesado y la receta NO se
      // borra del bucket (se reintenta / queda para revisar).
      // 1) El PDF quedó en disco y pesa > 0.
      if (!(Number(saved.size) > 0)) {
        throw new Error('El PDF guardado quedó vacío (0 bytes en disco).');
      }
      // 2) Tiene la cantidad de páginas esperada. En el combo (multi-página) son
      //    las páginas fijas de la plantilla; en doble faz, ×2 (frente + dorso).
      const fpc = fixedPageCount(spec.template);
      const perFace = fpc != null ? fpc : Math.max(1, spec.minPages || 1);
      const expectedPages = spec.template.doubleSided ? perFace * 2 : perFace;
      let gotPages = 0;
      try {
        gotPages = await countPdfPages(bytes);
      } catch (e) {
        throw new Error(`El PDF generado no se pudo leer (${e.message}).`);
      }
      if (gotPages !== expectedPages) {
        throw new Error(`El PDF salió con ${gotPages} página(s), se esperaban ${expectedPages}.`);
      }
      // 3) No hubo aviso de que falte un símbolo o la caja (los avisos benignos,
      //    p.ej. "sobran cartas", no llevan "falt" y no bloquean).
      if (warning && /falt/i.test(warning)) {
        throw new Error(`Faltan elementos en el mazo: ${warning}`);
      }

      // Si el PDF quedó hecho pero la web no deja marcarlo, NO se anuncia
      // "procesado": el main reintenta solo la marca (sin rearmar) y avisa
      // (intake:order-done) cuando la logra.
      const marca = await window.printlayout.intake.dobbleOrderBuilt({ id, ok: true, pages: gotPages, expectedPages });
      if (marca?.ok === false) {
        setToast({
          kind: 'error',
          text: `${label}: PDF busca2 armado (${fileName}) pero no se pudo marcar en la web; se reintenta (no se vuelve a armar).`,
        });
        return;
      }
      try {
        // eslint-disable-next-line no-new
        new Notification('Pedido busca2 procesado', {
          body: `${label}: ${spec.minPages} hoja(s) guardadas en la carpeta.${warning ? ' (aviso: ' + warning + ')' : ''}`,
        });
      } catch (_) { /* sin permiso de notificaciones */ }
      setToast({ kind: 'success', text: `${label}: PDF busca2 guardado (${fileName})${warning ? ' · ' + warning : ''}.` });
    } catch (err) {
      console.error('[intake-dobble] armado falló:', err);
      try {
        await window.printlayout.intake.dobbleOrderBuilt({ id, ok: false, error: err.message });
      } catch (_) { /* ignore */ }
      setToast({ kind: 'error', text: `Error procesando el pedido busca2 ${label}: ${err.message}` });
    }
  }, [templates]);

  useEffect(() => {
    const api = window.printlayout?.intake;
    if (!api?.onDobbleOrderReady) return undefined;
    return api.onDobbleOrderReady(unaVezPorPedido(armandoDobbleRef.current, handleDobbleIntakeOrder));
  }, [handleDobbleIntakeOrder]);

  // Entrada automática de RÓTULOS (sin clic): la lógica vive en
  // src/rotulos/intakeOrder.js (probada en node de punta a punta). Acá solo se
  // le pasan las piezas de la app. Se crea UNA vez (recuerda a qué pedidos ya
  // les sonó la notificación de Windows); la compensación de cuchilla se lee
  // del ref, así siempre usa la actual.
  const bladeOffsetRef = useRef(bladeOffsetMm);
  bladeOffsetRef.current = bladeOffsetMm;
  const handleRotuloIntakeOrder = useMemo(() => createRotuloIntakeHandler({
    intake: window.printlayout?.intake,
    qrcut: window.printlayout?.qrcut,
    buildTemplate: buildRotulosTemplate,
    // Estricto: sin tipografía o sin arte NO se entrega (sería un PDF incompleto).
    buildPdf: (spec) => buildRotulosPdfBytes(spec, { estricto: true }),
    repeatPdfPage,
    markType: PLT_MARK_L, // rótulos: marcas L (drawCornerMarks)
    getBladeOffsetMm: () => bladeOffsetRef.current,
    toast: setToast,
    // eslint-disable-next-line no-new
    notify: (title, body) => { new Notification(title, { body }); },
    log: (...a) => console.error(...a),
  }), []);

  useEffect(() => {
    const api = window.printlayout?.intake;
    if (!api?.onRotuloOrderReady) return undefined;
    return api.onRotuloOrderReady((order) => { handleRotuloIntakeOrder(order); });
  }, [handleRotuloIntakeOrder]);

  // Entrada automática de TARJETAS (tabla `pedidos` de la web): la lógica vive
  // en src/tarjetas/intakeTarjetas.js (probada en node). La tarjeta se dibuja en
  // vectores con el motor de TarjetasApp y va a la plancha oficial "Tarjetas web".
  const handleTarjetasIntakeOrder = useMemo(() => createTarjetasIntakeHandler({
    intake: window.printlayout?.intake,
    qrcut: window.printlayout?.qrcut,
    buildPdf,
    countPdfPages,
    markType: PLT_MARK_CIRCULO, // plancha sin PDF de fondo: la app dibuja círculos
    getBladeOffsetMm: () => bladeOffsetRef.current,
    // Logo WEBP/GIF → PNG (el motor solo acepta PNG/JPG).
    aPng: async (bytes, mime) => {
      const bmp = await createImageBitmap(new Blob([bytes], { type: mime }));
      const c = document.createElement('canvas');
      c.width = bmp.width; c.height = bmp.height;
      c.getContext('2d').drawImage(bmp, 0, 0);
      const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
      return new Uint8Array(await blob.arrayBuffer());
    },
    toast: setToast,
    // eslint-disable-next-line no-new
    notify: (title, body) => { new Notification(title, { body }); },
    log: (...a) => console.error(...a),
  }), []);

  useEffect(() => {
    const api = window.printlayout?.intake;
    if (!api?.onTarjetaOrderReady || !api?.onTarjetaOrderError) return undefined;
    const offReady = api.onTarjetaOrderReady((order) => { handleTarjetasIntakeOrder(order); });
    const offError = api.onTarjetaOrderError((p) => { handleTarjetasIntakeOrder.datosInvalidos(p); });
    return () => { offReady(); offError(); };
  }, [handleTarjetasIntakeOrder]);

  // El main avisa (única fuente) qué pedidos quedaron marcados procesados y
  // cuáles dejaron de venir. Rótulos: se olvidan sus avisos ya dados. Fotos y
  // busca2: si estaban armados y recién ahora se pudieron marcar, se anuncia.
  useEffect(() => {
    const api = window.printlayout?.intake;
    if (!api?.onOrderDone || !api?.onOrdersGone) return undefined;
    const offDone = api.onOrderDone((p) => {
      if (p?.cola === 'rotulos') { handleRotuloIntakeOrder.ordenHecha(p); return; }
      if (p?.cola === 'tarjetas') { handleTarjetasIntakeOrder.ordenHecha(p); return; }
      if (p?.cola === 'fotos') handleIntakeOrder.ordenHecha(p);
      if (!p?.remarcado) return;
      const label = `PR-${p.numero_presupuesto || p.id}`;
      const que = p.cola === 'dobble' ? 'busca2' : 'de fotos';
      setToast({ kind: 'success', text: `${label}: pedido ${que} marcado procesado en la web (ya estaba armado).` });
      try {
        // eslint-disable-next-line no-new
        new Notification(`Pedido ${que} procesado`, { body: `${label}: quedó marcado en la web.` });
      } catch (_) { /* sin permiso de notificaciones */ }
    });
    const offGone = api.onOrdersGone((p) => {
      if (p?.cola === 'rotulos') handleRotuloIntakeOrder.ordenesIdas(p.ids);
      if (p?.cola === 'tarjetas') handleTarjetasIntakeOrder.ordenesIdas(p.ids);
      if (p?.cola === 'fotos') handleIntakeOrder.ordenesIdas(p.ids);
    });
    return () => { offDone(); offGone(); };
  }, [handleRotuloIntakeOrder, handleTarjetasIntakeOrder, handleIntakeOrder]);

  // Un pedido de la web no se pudo armar (o quedó en error). El aviso de
  // Windows ya lo dio el main (sirve con la ventana en la bandeja); acá, el cartel.
  useEffect(() => {
    const api = window.printlayout?.intake;
    if (!api?.onOrderFailed) return undefined;
    return api.onOrderFailed((p) => {
      if (p?.mensaje) setToast({ kind: 'error', text: p.mensaje });
    });
  }, []);

  // Contador de pedidos con error en el menú Pedidos (siempre a la vista, no
  // solo con el panel abierto).
  const [intakeErrores, setIntakeErrores] = useState({ pedidos: 0, avisos: 0 });
  useEffect(() => {
    const api = window.printlayout?.intake;
    if (!api?.onStatus) return undefined;
    const tomar = (s) => {
      if (!s || !Array.isArray(s.errored)) return;
      setIntakeErrores({ pedidos: s.errored.length, avisos: Array.isArray(s.avisos) ? s.avisos.length : 0 });
    };
    api.getErrored?.().then(tomar).catch(() => {});
    return api.onStatus(tomar);
  }, []);

  // Pedido de rótulos con cantidad inválida: el main no lo arma ni lo marca
  // procesado; acá solo se avisa (una vez por pedido y valor, lo controla el main).
  useEffect(() => {
    const api = window.printlayout?.intake;
    if (!api?.onRotuloOrderInvalid) return undefined;
    return api.onRotuloOrderInvalid((p) => {
      const text = p?.mensaje || 'Pedido de rótulos con cantidad de planchas inválida. No se armó; revisalo.';
      setToast({ kind: 'error', text });
      try {
        // eslint-disable-next-line no-new
        new Notification('Pedido de rótulos sin armar', { body: text });
      } catch (_) { /* sin permiso de notificaciones */ }
    });
  }, []);

  // Estado del modo La Recta + atajo OCULTO para la configuración inicial (en
  // las demás PCs el botón "Pedidos" no se muestra). Ctrl+Shift+L abre el panel.
  useEffect(() => {
    refreshLaRecta();
    const onKey = (e) => {
      if (e.ctrlKey && e.shiftKey && !e.altKey && (e.key === 'L' || e.key === 'l')) {
        e.preventDefault();
        setIntakePanelOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [refreshLaRecta]);

  // Marca dirty en la tab activa cuando hay una accion real del usuario.
  // mutationTick incrementa SOLO con acciones (no en restore por switch de
  // tab, no en undo/redo, no en loadFromJob). Asi switchear entre tabs no
  // ensucia nada.
  useEffect(() => {
    if (layout.mutationTick === lastMutationTickRef.current) return;
    lastMutationTickRef.current = layout.mutationTick;
    updateActiveTab({ isDirty: true });
  }, [layout.mutationTick, updateActiveTab]);

  const cancelPdfExtract = async () => {
    const ctx = pdfExtract;
    const dest = pdfExtractDest;
    const pending = pdfExtractPending;
    setPdfExtract(null);
    setPdfExtractDest(null);
    setPdfExtractPending([]);
    if (ctx?.tmpDir) {
      try { await window.printlayout.pdf.cleanupExtracted(ctx.tmpDir); } catch {}
    }
    // Acomodar con imágenes sueltas del lote aunque se cancele la parte del PDF.
    if (dest && pending.length) {
      if (dest === 'autopack') setAutoPackFiles(pending);
      else setCountPackFiles(pending);
    }
  };

  const submitMarginPrompt = async (raw) => {
    setMarginPrompt(null);
    const margin = parseFloat(String(raw ?? '').replace(',', '.'));
    if (!Number.isFinite(margin) || margin < 0 || margin > 50) {
      setToast({ kind: 'error', text: 'Margen inválido. Tiene que ser entre 0 y 50 mm.' });
      return;
    }
    if (!selected) return;
    try {
      await update({ ...selected, markMarginMm: margin });
      setToast({ kind: 'success', text: `Margen actualizado a ${margin} mm.` });
    } catch (err) {
      setToast({ kind: 'error', text: `No se pudo actualizar: ${err.message}` });
    }
  };

  // Una plancha "oficial" (alimenta la web/CRM) es solo-lectura salvo en modo
  // La Recta: no se puede borrar ni sobreescribir desde otras PCs.
  const isTemplateOfficial = (id) => !!templates.find((t) => t.id === id)?.oficial;

  const handleDelete = async (id) => {
    if (isTemplateOfficial(id) && !isLaRecta) {
      setToast({ kind: 'error', text: 'Es una plancha oficial: solo La Recta puede borrarla.' });
      return;
    }
    // Borra la plantilla del sidebar (lista permanente). Si alguna tab
    // adopto una copia derivada, sigue funcionando: el template de la tab
    // es self-contained.
    await remove(id);
  };

  // Borra una plantilla del REPOSITORIO COMPARTIDO: desaparece de esta PC y de
  // todas las demas (en su proximo sync). Solo para plantillas ya compartidas
  // y en PCs con permiso de escritura (canShare). Es irreversible.
  const handleDeleteShared = async (id) => {
    if (isTemplateOfficial(id) && !isLaRecta) {
      setToast({ kind: 'error', text: 'Es una plancha oficial: solo La Recta puede borrarla.' });
      return;
    }
    const name = templates.find((t) => t.id === id)?.name || 'la plantilla';
    setToast({ kind: 'info', text: `Borrando "${name}" de todas las PCs…` });
    try {
      const res = await removeShared(id);
      if (res?.ok) {
        setToast({ kind: 'success', text: `"${name}" borrada de todas las PCs.` });
      } else {
        setToast({ kind: 'error', text: `No se pudo borrar: ${res?.error ?? 'error'}` });
      }
    } catch (err) {
      setToast({ kind: 'error', text: `No se pudo borrar: ${err.message}` });
    }
  };

  // Marca/desmarca una plancha como oficial (solo modo La Recta). Opera sobre
  // la plantilla GUARDADA (id real). MARCAR pide el id de catálogo (lo confirma
  // Mariano); QUITAR es baja lógica en el catálogo (activo=false, no borra).
  const handleToggleOficial = async (tpl) => {
    if (!isLaRecta) return;
    const stored = templates.find((t) => t.id === tpl.id);
    if (!stored) return;
    if (!stored.oficial) {
      // Pedir el id de catálogo (ej. "polaroid").
      setOficialPrompt({
        templateId: stored.id,
        defaultValue: stored.catalogoId || slugifyCatalogId(stored.name),
      });
      return;
    }
    // Quitar de oficial → baja lógica (activo=false). Mantenemos catalogoId.
    try {
      const updated = await update({ ...stored, oficial: false });
      let msg = '';
      if (updated.catalogoId) {
        const r = await window.printlayout.intake.publishCatalog([catalogRowForTemplate(updated, false)]);
        msg = r?.ok ? ' Marcada inactiva en el catálogo.' : ` (catálogo: ${r?.error || 'no actualizado'})`;
      }
      setToast({ kind: 'success', text: `"${updated.name}" ya no es oficial.${msg}` });
    } catch (err) {
      setToast({ kind: 'error', text: `No se pudo cambiar: ${err.message}` });
    }
  };

  // Confirma el id de catálogo y marca la plancha como oficial + la publica.
  const submitOficialPrompt = async (rawId) => {
    const ctx = oficialPrompt;
    setOficialPrompt(null);
    if (!ctx?.templateId) return;
    const stored = templates.find((t) => t.id === ctx.templateId);
    if (!stored) return;
    const catalogoId = String(rawId || '').trim();
    if (!catalogoId) {
      setToast({ kind: 'error', text: 'El id de catálogo no puede estar vacío.' });
      return;
    }
    if (esCorteReservado(catalogoId)) {
      setToast({ kind: 'error', text: avisoCorteReservado(catalogoId) });
      return;
    }
    // No permitir que dos planchas usen el mismo id de catálogo.
    const clash = templates.find((t) => t.id !== stored.id && t.catalogoId === catalogoId);
    if (clash) {
      setToast({ kind: 'error', text: `El id "${catalogoId}" ya lo usa "${clash.name}". Elegí otro.` });
      return;
    }
    try {
      const updated = await update({ ...stored, oficial: true, catalogoId });
      const r = await window.printlayout.intake.publishCatalog([catalogRowForTemplate(updated, true)]);
      const msg = r?.ok ? ` Publicada al catálogo.${r.aviso ? ` ${r.aviso}` : ''}` : ` (catálogo: ${r?.error || 'no publicada'})`;
      setToast({ kind: 'success', text: `"${updated.name}" es oficial — id catálogo: ${catalogoId}.${msg}` });
    } catch (err) {
      setToast({ kind: 'error', text: `No se pudo marcar oficial: ${err.message}` });
    }
  };

  // Publica TODO el catálogo de planchas oficiales + el criterio del "A medida"
  // a config_fotos (botón "Publicar catálogo" del panel). Para poblar de una.
  const handlePublishCatalog = useCallback(async () => {
    const r = await window.printlayout.intake.publishCatalog(buildCatalogRows(templates));
    await window.printlayout.intake.publishConfig(CRITERIO_CUSTOM_KEY, buildCriterioCustomValue());
    return r;
  }, [templates]);

  // Click en plantilla del sidebar: adopt en la tab actual si esta vacia,
  // sino crea tab nueva con esa plantilla.
  const handleSelectTemplate = (tplId) => {
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    openInTab(tpl, { name: tpl.name });
  };

  // --- Editor de plantillas (modal "Plantillas") ---

  // Parámetros de grilla para re-editar medidas. Usa los guardados (gridParams)
  // y, si no están (plantillas viejas), los reconstruye desde las celdas lo mejor
  // posible para dar un punto de partida; el preview en vivo permite ajustar.
  const gridParamsForEdit = (t) => {
    const round = (n) => Math.round((Number(n) || 0) * 10) / 10;
    // El editor de medidas solo conoce Rect y Círculo: redondeado y contorno se
    // editan como Rect y al guardar conservan su forma (ver submitEditGeometry).
    const formaEditor = (f) => (f === 'circle' ? 'circle' : 'rect');
    if (t?.gridParams) {
      // Margen/forma ACTUALES de la plantilla (se pueden haber cambiado después
      // en una pestaña y guardado); los gridParams guardados quedaban viejos.
      return {
        ...t.gridParams,
        cutMargin: t.cutMarginMm ?? t.gridParams.cutMargin ?? 0,
        markMargin: t.markMarginMm ?? t.gridParams.markMargin ?? 10,
        cutShape: formaEditor(t.cutShape ?? t.gridParams.cutShape),
        linearCut: t.linearCut ?? t.gridParams.linearCut,
        serpentineCut: t.serpentineCut ?? t.gridParams.serpentineCut,
      };
    }
    const cells = Array.isArray(t?.celdas) ? t.celdas : [];
    if (cells.length === 0) {
      return {
        paperW: t?.pageWidthMm, paperH: t?.pageHeightMm,
        cellW: 50, cellH: 50, margin: 0, spacingX: 0, spacingY: 0,
        cutMargin: t?.cutMarginMm || 0, markMargin: t?.markMarginMm ?? 10,
        cutShape: formaEditor(t?.cutShape), diameter: 0, rotateMode: 'auto',
      };
    }
    const xs = cells.map((c) => Number(c.x));
    const ys = cells.map((c) => Number(c.y));
    const cellW = round(cells[0].w);
    const cellH = round(cells[0].h);
    const uniq = (arr) => Array.from(new Set(arr.map((n) => round(n)))).sort((a, b) => a - b);
    const colXs = uniq(xs);
    const rowYs = uniq(ys);
    const spacingX = colXs.length > 1 ? round(colXs[1] - colXs[0] - cellW) : 0;
    const spacingY = rowYs.length > 1 ? round(rowYs[1] - rowYs[0] - cellH) : 0;
    const isCircle = t?.cutShape === 'circle';
    return {
      paperW: t?.pageWidthMm, paperH: t?.pageHeightMm,
      cellW, cellH,
      margin: Math.max(0, Math.min(round(Math.min(...xs)), round(Math.min(...ys)))),
      spacingX: Math.max(0, spacingX), spacingY: Math.max(0, spacingY),
      cutMargin: t?.cutMarginMm || 0, markMargin: t?.markMarginMm ?? 10,
      cutShape: formaEditor(t?.cutShape),
      diameter: isCircle ? cellW : 0,
      rotateMode: 'auto',
    };
  };

  const handleSaveTemplateDetails = async (template, { name, categoria, catalogoId }) => {
    if (template.oficial && !isLaRecta) {
      setToast({ kind: 'error', text: 'Es una plancha oficial: solo La Recta puede editarla.' });
      return;
    }
    const trimmedName = (name || '').trim();
    // El id de catálogo solo se toca en oficiales y en modo La Recta.
    const idEditable = template.oficial && isLaRecta && catalogoId !== undefined;
    let nextCatId = template.catalogoId;
    if (idEditable) {
      const next = (catalogoId || '').trim();
      if (!next) {
        setToast({ kind: 'error', text: 'El id de catálogo no puede quedar vacío.' });
        return;
      }
      if (esCorteReservado(next) && next !== template.catalogoId) {
        setToast({ kind: 'error', text: avisoCorteReservado(next) });
        return;
      }
      const clash = templates.find((t) => t.id !== template.id && t.catalogoId === next);
      if (clash) {
        setToast({ kind: 'error', text: `El id "${next}" ya lo usa "${clash.name}". Elegí otro.` });
        return;
      }
      nextCatId = next;
    }
    const idChanged = idEditable && nextCatId !== template.catalogoId;
    try {
      const updated = await update({
        ...template,
        name: trimmedName,
        categoria: (categoria || '').trim() || undefined,
        ...(idEditable ? { catalogoId: nextCatId } : {}),
      });
      let msg = '';
      if (idChanged) {
        // Reacomodar el catálogo: baja la fila vieja (activo=false) y publica la
        // nueva. La fila vieja conserva su id (PK) pero queda inactiva.
        try {
          const oldId = template.catalogoId;
          if (oldId) {
            await window.printlayout.intake.publishCatalog([
              { ...catalogRowForTemplate(updated, false), id: oldId },
            ]);
          }
          const r = await window.printlayout.intake.publishCatalog([
            catalogRowForTemplate(updated, true),
          ]);
          msg = r?.ok ? ' Catálogo actualizado.' : ` (catálogo: ${r?.error || 'no actualizado'})`;
        } catch (e) {
          msg = ` (catálogo: ${e.message})`;
        }
      }
      setToast({ kind: 'success', text: `Plantilla "${updated.name}" actualizada.${msg}` });
    } catch (err) {
      setToast({ kind: 'error', text: `No se pudo guardar: ${err.message}` });
    }
  };

  const handleDuplicateTemplate = async (template) => {
    try {
      // Copia EDITABLE: id nuevo, sin estado de oficial/compartido.
      const {
        id: _i, oficial: _o, catalogoId: _c,
        sharedAt: _sa, sharedHash: _sh, createdAt: _ca, updatedAt: _ua,
        ...rest
      } = template;
      // Tampoco hereda el nombre de corte: la copia tiene el suyo (si no, cambiar
      // el corte de la copia pisaba el .plt de la original).
      let saved = await update({ ...stripCutIdentity(rest), name: `${template.name} (copia)` });
      saved = await sealCutId(saved);
      setToast({ kind: 'success', text: `Se creó "${saved.name}".` });
    } catch (err) {
      setToast({ kind: 'error', text: `No se pudo duplicar: ${err.message}` });
    }
  };

  const handleEditTemplateGeometry = (template) => {
    if (template.oficial && !isLaRecta) {
      setToast({ kind: 'error', text: 'Es una plancha oficial: solo La Recta puede editarla.' });
      return;
    }
    if (template.pdfBase64) {
      setToast({ kind: 'error', text: 'Las plantillas de PDF se editan subiendo el PDF de nuevo, no acá.' });
      return;
    }
    if (!geometryEditable(template)) {
      setToast({ kind: 'error', text: 'Esta plantilla no es una grilla: sus medidas no se editan desde acá.' });
      return;
    }
    // Cerramos "Administrar plantillas" ANTES de abrir el editor de medidas. Si
    // no, quedan dos modales encimados y el buscador (autoFocus) del de abajo le
    // roba el foco a los campos del editor → "no puedo escribir los números".
    // Regla: nunca encimar dos modales que ambos manejan foco/teclado.
    setTemplatesManagerOpen(false);
    setEditGeometryTemplate(template);
  };

  // Guarda nuevas medidas sobre la MISMA plantilla (conserva id/nombre/carpeta/
  // oficial). Regenera cortes y, si es doble faz, conserva espejo/rotación.
  const submitEditGeometry = async ({
    paperWidthMm, paperHeightMm, cells,
    cutMarginMm = 0, markMarginMm = 0, cutShape = 'rect', doubleSided = false,
    conQr = true, linearCut = false, serpentineCut = false, gridParams,
  }) => {
    const base = editGeometryTemplate;
    setEditGeometryTemplate(null);
    if (!base) return;
    // Rect elegido sobre una plantilla redondeada o de contorno: el editor no
    // conoce esas formas, se conservan (con su radio). Agujero, radio y forma
    // por celda se respetan al rehacer el corte (antes se perdían). Redondeada
    // con "Corte lineal" tildado queda Rect: el lineal es solo para Rect.
    const forma = editGeometryShape(base.cutShape, cutShape, linearCut);
    const nueva = {
      ...base,
      pageWidthMm: paperWidthMm,
      pageHeightMm: paperHeightMm,
      pageCount: 1,
      celdas: cells,
      celdasDorso: [],
      pages: undefined,
      cutMarginMm,
      markMarginMm,
      cutShape: forma,
      linearCut,
      serpentineCut,
    };
    const r = regenerateGridCuts({ ...nueva, cutShape: forma === 'contour' ? 'rect' : forma });
    try {
      await update({
        ...nueva,
        cortes: r.cortes,
        cortesPorPagina: undefined,
        cutMarginMm,
        markMarginMm,
        cutShape: forma,
        doubleSided,
        conQr,
        linearCut,
        // Si recién se le prende el corte lineal, la franja de color arranca prendida.
        linearBleedMm: linearCut ? (base.linearBleedMm ?? LINEAR_BLEED_DEFAULT_MM) : base.linearBleedMm,
        serpentineCut,
        backMirror: doubleSided ? (base.backMirror || 'x') : undefined,
        backRotate180: doubleSided ? !!base.backRotate180 : undefined,
        backFlip: undefined,
        singlePage: true,
        gridParams,
      });
      setToast({ kind: 'success', text: `Medidas de "${base.name}" actualizadas.` });
    } catch (err) {
      setToast({ kind: 'error', text: `No se pudo guardar: ${err.message}` });
    }
  };

  const handleOpenTemplateFromManager = (id) => {
    setTemplatesManagerOpen(false);
    handleSelectTemplate(id);
  };

  // Renombra una carpeta = mueve TODAS sus plantillas a la nueva categoría.
  // (La carpeta "General" = sin carpeta, no se renombra; para crear una nueva,
  // se asigna desde el editor de cada plantilla.)
  const handleRenameCategoria = async (oldId, newName) => {
    const target = (newName || '').trim();
    if (!oldId || oldId === 'General' || target === oldId) return;
    const affected = templates.filter((t) => (t.categoria || '').trim() === oldId);
    if (affected.length === 0) return;
    try {
      for (const t of affected) {
        await update({ ...t, categoria: target || undefined });
      }
      setToast({
        kind: 'success',
        text: target
          ? `Carpeta "${oldId}" → "${target}" (${affected.length} plantilla${affected.length === 1 ? '' : 's'}).`
          : `Carpeta "${oldId}" eliminada; sus plantillas quedaron sin carpeta.`,
      });
    } catch (err) {
      setToast({ kind: 'error', text: `No se pudo renombrar la carpeta: ${err.message}` });
    }
  };

  const handleCellClick = (cellIdx) => {
    if (cellIdx === null) {
      layout.setSelectedCell(null);
      return;
    }
    const hasImage = layout.assignments[cellIdx] !== null;
    if (hasImage) {
      layout.setSelectedCell(cellIdx);
    } else {
      pendingCellRef.current = cellIdx;
      cellPickerRef.current?.click();
    }
  };

  const handleCellPickerChange = async (e) => {
    const files = e.target.files;
    if (files && files.length > 0 && pendingCellRef.current !== null) {
      const tplId = selected?.id;
      const loaded = await readImageFiles(files);
      if (loaded.length > 0 && sigueEnPestana(tplId)) {
        layout.addImageToCell(pendingCellRef.current, withFrameFit(selected, loaded[0]));
        layout.setSelectedCell(pendingCellRef.current);
      }
    }
    pendingCellRef.current = null;
    e.target.value = '';
  };

  const handleDragStart = (event) => {
    setActiveDrag(event.active.data.current);
  };

  const handleDragEnd = (event) => {
    setActiveDrag(null);
    const { active, over } = event;
    if (!over) return;
    const src = active.data.current;
    const dst = over.data.current;
    if (!src || !dst || dst.target !== 'cell') return;

    if (src.source === 'sidebar') {
      layout.assignImageToCell(dst.cellIdx, src.imageId);
      layout.setSelectedCell(dst.cellIdx);
    } else if (src.source === 'cell') {
      if (src.cellIdx === dst.cellIdx) return;
      layout.swapCells(src.cellIdx, dst.cellIdx);
      layout.setSelectedCell(dst.cellIdx);
    }
  };

  const handleDragCancel = () => setActiveDrag(null);

  // Rota UNA imagen 90° CW si la plantilla tiene una orientación clara
  // (vertical/horizontal) y la imagen viene en la opuesta, para que entre
  // directo. Devuelve { img, rotated }. Si no corresponde rotar, la deja igual.
  // Con FRANJA ANCHA ABAJO (Polaroid) NUNCA gira: hay un "arriba" fijo (ver
  // lib/photoFrame.js); la foto entra derecha y el operario la gira si quiere.
  // En "medidas múltiples" (celdas verticales Y horizontales mezcladas) NO hay
  // una orientación única → no rota (la imagen entra tal cual). Se usa tanto al
  // agregar imágenes sueltas como al POSAR frente/dorso desde PDF (antes el
  // posado NO rotaba → la tarjeta entraba "al revés" respecto al import normal).
  // role 'back' (posar frente/dorso): el dorso gira al revés que el frente para
  // quedar derecho al dar vuelta la hoja (ver poseRotation.js, auditoría M7.7).
  // Gira una imagen (objeto completo) n cuartos de vuelta horarios.
  const rotateImageQuarters = async (img, vueltas) => {
    let actual = img;
    for (let k = 0; k < vueltas; k++) {
      // eslint-disable-next-line no-await-in-loop
      const r = await rotateImageDataUrl90CW(actual.dataUrl);
      actual = {
        ...actual,
        dataUrl: r.dataUrl,
        width: r.width,
        height: r.height,
        faces: rotateFaces90CW(actual.faces, actual.width, actual.height),
        focalPoint: rotateFocalPoint90CW(actual.focalPoint),
        physicalSizeMm: actual.physicalSizeMm
          ? { w: actual.physicalSizeMm.h, h: actual.physicalSizeMm.w }
          : null,
      };
    }
    return actual;
  };

  // "Posar frente y dorso" / "Juegos de cartas" con imágenes ya cargadas: un
  // dorso que se giró al cargarlo (como frente) quedaba cabeza abajo al dar
  // vuelta la hoja si su frente también se giró. Se posa una copia con la media
  // vuelta que falta (ver poseRotation.js). Si algo falla, posa como antes.
  const enderezarDorsos = async (cards) => {
    const aGirar = backsToTurn(cards);
    if (aGirar.length === 0) return cards;
    try {
      const fixed = new Map();
      for (const img of aGirar) {
        // eslint-disable-next-line no-await-in-loop
        const g = await rotateImageQuarters(img, BACK_EXTRA_TURNS);
        // Es un dorso: "aplicar a este PDF" de los frentes no lo toca.
        fixed.set(img.id, {
          ...g, id: turnedBackId(img.id), [AUTO_ROTATED_MARK]: false, ...(g.pdfRole ? { pdfRole: 'back' } : {}),
        });
      }
      return withTurnedBacks(cards, fixed);
    } catch (err) {
      console.warn('No se pudo enderezar el dorso, poso como está:', err);
      return cards;
    }
  };

  const autoRotateForTemplate = async (img, { role = 'front' } = {}) => {
    if (!selected || !img || !shouldAutoRotate(selected, img)) return { img, rotated: false };
    try {
      const actual = await rotateImageQuarters(img, quarterTurnsForPose(role, true));
      return {
        // Girada como FRENTE: queda marcada para que, si después se posa de
        // dorso, se enderece (ver poseRotation.js).
        img: role === 'front' ? { ...actual, [AUTO_ROTATED_MARK]: true } : actual,
        rotated: true,
      };
    } catch (err) {
      console.warn('Auto-rotate fallo, dejo la imagen como esta:', err);
      return { img, rotated: false };
    }
  };

  // Al cargar imagenes, si la plantilla tiene una orientacion clara
  // (vertical/horizontal) y la imagen viene en la opuesta, la rotamos 90 CW
  // para que entre directo (ej. fotos verticales en 10×15 o en la square 10×14, de
  // borde parejo). En la Polaroid no se gira. Con marco, entra en "Rellenar".
  // ---- Plancha de tags: logo + agujero -------------------------------------
  // El logo es UNA imagen que va en TODOS los recuadros del dorso, entera y
  // centrada (nunca recortada ni girada). Cargar otra la reemplaza.
  const handleSetTagLogo = (img) => {
    if (!selected || !isTagSheet(selected) || !img) return false;
    const porHoja = layout.cellsPerPage || 0;
    if (porHoja === 0) return false;
    const hojas = Math.max(1, layout.pageCount || 1);
    const logo = { ...img, fitOverride: 'contain' };
    const res = layout.applyFrontBackPairs(
      Array.from({ length: porHoja * hojas }, () => ({ front: null, back: logo })),
    );
    if (!res) return false;
    setViewingFace('back');
    layout.setSelectedCell(null);
    return true;
  };

  // Cómo está dibujado el dorso de la plancha (ver tagSheets.js): cambia dónde
  // se pinta el dorso de cada tag y dónde cae su logo. No toca el corte.
  const handleSetTagBackLayout = (backLayout) => {
    updateActiveTab((tab) => (tab.template && isTagSheet(tab.template)
      ? { template: withBackLayout(tab.template, backLayout), isDirty: true }
      : {}));
  };

  // Planchas de tags cargadas con la versión anterior (sin `backLayout`): se
  // corrigen solas al abrirlas si el dorso estaba dibujado como el frente.
  useEffect(() => {
    if (!selected || !isTagSheet(selected) || selected.tags.backLayout) return;
    updateActiveTab((tab) => (tab.template && isTagSheet(tab.template) && !tab.template.tags.backLayout
      ? { template: upgradeTagSheet(tab.template) }
      : {}));
  }, [selected, updateActiveTab]);

  // El agujero se decide por TRABAJO: cortarlo o no, lo traiga dibujado la
  // plancha o no. Cambia solo el corte (y el .plt del QR se actualiza solo).
  // ── Texto en la etiqueta (un texto distinto por hoja) ────────────────────
  // Vive en template.labelText: viaja con la pestaña, el trabajo y la plantilla.
  const [labelBoxEditing, setLabelBoxEditing] = useState(false);
  useEffect(() => { setLabelBoxEditing(false); }, [activeTabId]);
  const handleSetLabelText = (next) => {
    updateActiveTab((tab) => (tab.template
      ? { template: { ...tab.template, labelText: next }, isDirty: true }
      : {}));
  };
  const handleSetLabelBox = (box) => {
    updateActiveTab((tab) => (tab.template?.labelText
      ? { template: { ...tab.template, labelText: { ...tab.template.labelText, box } }, isDirty: true }
      : {}));
  };
  // Hoja nueva = las mismas etiquetas que la última, con el texto vacío.
  const handleAddLabelSheet = () => {
    const n = layout.pageCount;
    if (!layout.duplicatePage(n - 1)) return;
    // Si esa hoja ya tenía texto guardado (plantilla que vino con su lista, o
    // una hoja que se sacó con el control "Hojas"), vuelve a aparecer tal cual;
    // si no, arranca vacía con el tamaño de la anterior.
    updateActiveTab((tab) => {
      const lt = tab.template?.labelText;
      if (!lt || (lt.sheets?.length ?? 0) > n) return {};
      return { template: { ...tab.template, labelText: withNewSheet(lt, n) }, isDirty: true };
    });
    setCurrentPage(n);
  };
  const handleRemoveLabelSheet = (i) => {
    const n = layout.pageCount;
    if (n <= 1) return;
    const escrito = sheetOf(selected?.labelText, i).text.trim();
    if (!window.confirm(`¿Quitar la hoja ${i + 1}${escrito ? ` ("${escrito.replace(/\s+/g, ' ')}")` : ''}?`)) return;
    // El texto que se saca viaja con el paso del deshacer: Ctrl+Z devuelve la
    // hoja CON su texto (antes volvía vacía y los textos quedaban corridos).
    const guardada = selected?.labelText?.sheets?.[i] ?? null;
    if (!layout.removePage(i, { kind: 'labelSheetRemoved', idx: i, sheet: guardada })) return;
    updateActiveTab((tab) => (tab.template?.labelText
      ? { template: { ...tab.template, labelText: withoutSheet(tab.template.labelText, i) }, isDirty: true }
      : {}));
    if (currentPage >= n - 1) setCurrentPage(Math.max(0, n - 2));
    else if (currentPage > i) setCurrentPage(currentPage - 1);
  };
  // Ctrl+Z / Ctrl+Y de un "Quitar hoja": el texto de esa hoja vuelve a su lugar
  // (o se vuelve a sacar).
  historyTagRef.current = (tag, dir) => {
    if (tag?.kind !== 'labelSheetRemoved' || !tag.sheet) return;
    updateActiveTab((tab) => (tab.template?.labelText
      ? {
        template: {
          ...tab.template,
          labelText: dir === 'undo'
            ? withSheetAt(tab.template.labelText, tag.idx, tag.sheet)
            : withoutSheet(tab.template.labelText, tag.idx),
        },
        isDirty: true,
      }
      : {}));
  };
  // Solo en grillas (todas las hojas con los mismos casilleros). No en planchas
  // de tags, mazos, ni plantillas de PDF con hojas fijas.
  const labelTextPanel = selected
    && !(Array.isArray(selected.pages) && selected.pages.length > 0)
    && !selected.pdfBase64 && !selected.dobble && !isTagSheet(selected)
    && (selected.celdas?.length ?? 0) > 0
    ? {
      cell: selected.celdas[0],
      pageCount: layout.pageCount,
      currentPage,
      onPageChange: setCurrentPage,
      onChange: handleSetLabelText,
      onAddSheet: handleAddLabelSheet,
      onRemoveSheet: handleRemoveLabelSheet,
      editingBox: labelBoxEditing,
      onToggleEditBox: setLabelBoxEditing,
    }
    : null;

  // Troquelado (líneas de puntos): se guarda en la plantilla de la pestaña sin
  // tocar los cortes; se suma recién al mandar al plotter (plotterCutsForPage).
  const [perfSel, setPerfSel] = useState(null);
  const handleSetPerforations = (next) => {
    updateActiveTab((tab) => (tab.template
      ? { template: { ...tab.template, perforaciones: normPerforations(next) }, isDirty: true }
      : {}));
  };
  const puedeTroquelar = !!selected && hasCuts(selected) && !selected.rotulos && !selected.freeSheet;

  const handleSetTagHole = (patch) => {
    updateActiveTab((tab) => {
      if (!tab.template || !isTagSheet(tab.template)) return {};
      const hole = normTagHole({ ...tab.template.tags.hole, ...patch });
      const tags = { ...tab.template.tags, hole };
      return {
        template: { ...tab.template, tags, cortes: buildTagCuts(tags.cortesBase, hole) },
        isDirty: true,
      };
    });
  };

  // opts.tplId: plantilla de la pestaña que pidió las imágenes (se anota ANTES
  // de leer los archivos). Si mientras se leían/giraban se cambió de pestaña, no
  // se ponen en la que quedó en pantalla (ver lib/tabGuard.js).
  const handleAddImages = async (loadedImages, { tplId = selected?.id } = {}) => {
    if (!selected) {
      layout.addImages(loadedImages);
      return;
    }
    if (!sigueEnPestana(tplId)) return;
    if (isTagSheet(selected)) {
      const ok = handleSetTagLogo(loadedImages[0]);
      setToast(ok
        ? {
          kind: 'success',
          text: `Logo puesto en los ${selected.celdasDorso?.length ?? 0} tags del dorso.`
            + (loadedImages.length > 1 ? ' (Cargaste varias imágenes: usé la primera.)' : ''),
        }
        : { kind: 'error', text: 'No se pudo poner el logo en la plancha.' });
      return;
    }
    const processed = [];
    let rotatedCount = 0;
    for (const img of loadedImages) {
      const { img: out, rotated } = await autoRotateForTemplate(img);
      processed.push(withFrameFit(selected, out));
      if (rotated) rotatedCount++;
    }
    if (!sigueEnPestana(tplId)) return;
    layout.addImages(processed);
    if (rotatedCount > 0) {
      setToast({
        kind: 'success',
        text: `${rotatedCount} imagen${rotatedCount === 1 ? '' : 'es'} rotada${rotatedCount === 1 ? '' : 's'} para coincidir con la plantilla.`,
      });
    }
  };

  const handleRotate = async (imageId) => {
    const img = layout.imageMap.get(imageId);
    if (!img) return;
    try {
      const rotated = await rotateImageDataUrl90CW(img.dataUrl);
      layout.updateImage(imageId, {
        dataUrl: rotated.dataUrl,
        width: rotated.width,
        height: rotated.height,
        faces: rotateFaces90CW(img.faces, img.width, img.height),
        // El enfoque elegido a mano gira con la foto (si no, queda en otro lado).
        focalPoint: rotateFocalPoint90CW(img.focalPoint),
        physicalSizeMm: img.physicalSizeMm
          ? { w: img.physicalSizeMm.h, h: img.physicalSizeMm.w }
          : null,
        autoZoomed: false,
        // Girada a mano: la orientación ya la eligió el usuario, el posado de
        // frente/dorso no la corrige más.
        [AUTO_ROTATED_MARK]: false,
      });
    } catch (err) {
      console.error('Rotación falló:', err);
      setToast({ kind: 'error', text: `No se pudo rotar: ${err.message}` });
    }
  };

  // Reparar PDF (para Corel): elige uno o varios PDF (típico Canva "bloqueado")
  // y Ghostscript los re-destila → copia "<nombre>_reparado.pdf" al lado, editable.
  const handleRepairPdf = async () => {
    try {
      setToast({ kind: 'info', text: 'Reparando PDF… puede tardar unos segundos.' });
      const r = await window.printlayout.pdf.repair();
      if (r?.canceled) { setToast(null); return; }
      if (!r?.ok) {
        setToast({ kind: 'error', text: `No se pudo reparar: ${r?.error ?? 'error'}` });
        return;
      }
      const okOnes = (r.results || []).filter((x) => x.ok);
      const failed = (r.results || []).filter((x) => !x.ok);
      if (okOnes.length === 0) {
        setToast({ kind: 'error', text: `No se pudo reparar: ${failed[0]?.error ?? 'error'}` });
        return;
      }
      let text = okOnes.length === 1
        ? `PDF reparado: "${okOnes[0].name}_reparado.pdf". Ya lo podés abrir en Corel.`
        : `${okOnes.length} PDF reparados (copia "_reparado" al lado de cada original).`;
      if (failed.length) text += ` ${failed.length} no se pudo reparar.`;
      setToast({ kind: 'success', text, path: okOnes[0].path });
    } catch (err) {
      setToast({ kind: 'error', text: `No se pudo reparar: ${err.message}` });
    }
  };

  // Descargar una imagen (como quedó editada) a disco. Abre "Guardar como" y
  // escribe el PNG. El nombre sugerido = nombre original sin extensión + .png
  // (el dataUrl interno siempre es PNG, aunque el archivo original fuera JPG).
  const handleDownloadImage = async (imageId) => {
    const img = layout.imageMap.get(imageId);
    if (!img?.dataUrl) return;
    const base = String(img.name || 'imagen')
      .replace(/\.[^.]+$/, '')
      .replace(/[\\/:*?"<>|]/g, '_')
      .trim() || 'imagen';
    try {
      const result = await window.printlayout.pdf.saveImage(`${base}.png`, img.dataUrl);
      if (result?.canceled) {
        setToast(null);
      } else if (result?.error) {
        setToast({ kind: 'error', text: `No se pudo descargar: ${result.error}` });
      } else if (result?.path) {
        setToast({ kind: 'success', text: 'Imagen descargada', path: result.path });
      }
    } catch (err) {
      console.error('Descargar imagen falló:', err);
      setToast({ kind: 'error', text: `No se pudo descargar: ${err.message}` });
    }
  };

  const handleAutoZoom = async (imageId) => {
    const img = layout.imageMap.get(imageId);
    if (!img || !img.faces || img.faces.length === 0) return;
    const bbox = facesBoundingBox(img.faces, 0.25);
    if (!bbox) return;
    const x = Math.max(0, bbox.x);
    const y = Math.max(0, bbox.y);
    const w = Math.min(img.width - x, bbox.width);
    const h = Math.min(img.height - y, bbox.height);
    if (w < 4 || h < 4) return;
    try {
      const croppedDataUrl = await cropImageDataUrl(
        img.dataUrl,
        { x, y, w, h },
        img.width,
        img.height,
      );
      const newImg = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error('No se pudo leer la imagen recortada.'));
        i.src = croppedDataUrl;
      });
      const remappedFaces = img.faces.map((f) => ({
        ...f,
        x: f.x - x,
        y: f.y - y,
      }));
      layout.updateImage(imageId, {
        dataUrl: croppedDataUrl,
        width: newImg.naturalWidth,
        height: newImg.naturalHeight,
        faces: remappedFaces,
        autoZoomed: true,
      });
    } catch (err) {
      console.error('Auto-zoom falló:', err);
      setToast({ kind: 'error', text: `No se pudo recortar: ${err.message}` });
    }
  };

  // ¿La plantilla actual tiene marcas de corte GENERADAS por nosotros (grilla
  // rápida)? Solo en ese caso se puede elegir imprimir/exportar con o sin marcas;
  // las marcas embebidas en un PDF de fondo no se pueden quitar desde acá.
  const selectedHasGeneratedMarks =
    !!selected
    && !selected.pdfBase64
    && typeof selected.markMarginMm === 'number'
    && selected.markMarginMm > 0
    && Array.isArray(selected.cortes)
    && selected.cortes.length > 0;

  const handleExport = () => {
    if (!selected || exporting) return;
    // Si la plantilla tiene marcas generadas, preguntamos con/sin marcas.
    // Si no, exportamos directo (sin fricción).
    if (selectedHasGeneratedMarks) {
      setExportMarksPrompt({ tabId: activeTabId });
      return;
    }
    doExport(true);
  };

  const doExport = async (drawMarks) => {
    if (!selected || exporting) return;
    setExporting(true);
    setToast(null);
    try {
      // Hoja en blanco: un PDF de una hoja con cada imagen donde se la dejó.
      if (selected.freeSheet) {
        const bytes = await buildFreeSheetPdfBytes(
          { w: selected.pageWidthMm, h: selected.pageHeightMm },
          selected.freeSheet.items,
          layout.imageMap,
        );
        const safe = `${(activeTab?.name || selected.name || 'Hoja en blanco').replace(/[\\/:*?"<>|]+/g, '_')}.pdf`;
        const r = await window.printlayout.pdf.save(safe, bytes);
        if (r?.canceled) setToast(null);
        else if (r?.error) setToast({ kind: 'error', text: `Error al guardar: ${r.error}` });
        else if (r?.path) setToast({ kind: 'success', text: 'PDF guardado', path: r.path });
        return;
      }
      // Rótulos: el PDF lo genera el MOTOR PROBADO (marcas L + QR + corte fijo),
      // no el render normal. Mismo camino de guardado que el resto.
      if (selected.rotulos) {
        const bytes = await buildRotulosPdfBytes(selected.rotulos, { qr: selected.conQr === false ? null : undefined, drawMarks });
        const safe = `${(selected.name || 'Rotulos').replace(/[\\/:*?"<>|]+/g, '_')}.pdf`;
        const r = await window.printlayout.pdf.save(safe, bytes);
        if (r?.canceled) setToast(null);
        else if (r?.error) setToast({ kind: 'error', text: `Error al guardar: ${r.error}` });
        else if (r?.path) setToast({ kind: 'success', text: 'PDF guardado', path: r.path });
        return;
      }
      // QR en la EXPORTACIÓN: MISMA condición que al imprimir (drawMarks + conQr +
      // cortes + nombre de corte + config cargada). Antes NO se pasaba `qr` al
      // exportar → el archivo salía SIN QR (por eso "en Corel no aparece el QR":
      // directamente no estaba en el PDF exportado, solo salía al imprimir). El
      // QR va SOLO en el frente; drawQr ignora el dorso internamente.
      const exportQr = (drawMarks && (selected.conQr ?? true) && hasCuts(selected) && selected.cutId && qrConfig) ? {
        text: selected.cutId,
        sizeMm: qrConfig.qrSizeMm,
        bottomMm: qrConfig.qrBottomMm,
        centered: qrConfig.qrCentered,
        showText: true,
      } : undefined;
      // Doble faz: un solo PDF con pag 1 = frente (con marcas) y pag 2 = dorso
      // (sin marcas). Lo viewing no influye, siempre mandamos las dos caras.
      // 1-pagina: no se embebe nada del PDF original (las cajas son guias).
      const result = selected.doubleSided
        ? await exportDoubleSidedLayoutToPdf(
            selected,
            layout.assignmentsFront,
            layout.assignmentsBack,
            layout.imageMap,
            {
              layoutFitMode,
              paperWidthMm: customPaper?.widthMm,
              paperHeightMm: customPaper?.heightMm,
              drawMarks,
              qr: exportQr,
            },
          )
        : await exportLayoutToPdf(
            selected,
            layout.assignmentsFront,
            layout.imageMap,
            {
              layoutFitMode,
              embedBackground: !selected.singlePage,
              paperWidthMm: customPaper?.widthMm,
              paperHeightMm: customPaper?.heightMm,
              drawMarks,
              qr: exportQr,
            },
          );
      if (result?.canceled) {
        setToast(null);
      } else if (result?.error) {
        setToast({ kind: 'error', text: `Error al guardar: ${result.error}` });
      } else if (result?.path) {
        setToast({ kind: 'success', text: 'PDF guardado', path: result.path });
      }
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `No se pudo generar el PDF: ${err.message}` });
    } finally {
      setExporting(false);
    }
  };

  // Compone la carta de preview como una CARTA REDONDA visible sobre cualquier
  // fondo (la web muestra la imagen tal cual, sin recortarla ni darle sombra):
  // círculo blanco + borde fino gris + sombra suave, con las esquinas
  // transparentes. Así se ve como carta impresa aunque el recuadro de la web sea
  // blanco (antes el cuadrado blanco se "fundía" con el fondo). Los símbolos se
  // recortan al círculo; si la carta trae fondo propio, ese gana (va encima).
  const cardOnWhiteCircle = (dataUrl) => new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const src = Math.max(img.naturalWidth, img.naturalHeight) || 1024;
      const pad = Math.round(src * 0.06); // margen para que entre la sombra
      const size = src + pad * 2;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      const cx = size / 2;
      const cy = size / 2;
      const r = src / 2;
      // 1) Círculo blanco con sombra suave (la carta "flota" sobre la página).
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.20)';
      ctx.shadowBlur = pad * 0.9;
      ctx.shadowOffsetY = Math.round(pad * 0.25);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
      // 2) Símbolos, recortados al círculo (nada se escapa del canto).
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(img, cx - img.naturalWidth / 2, cy - img.naturalHeight / 2);
      ctx.restore();
      // 3) Borde fino gris claro para marcar el canto de la carta sobre blanco.
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.closePath();
      ctx.lineWidth = Math.max(2, Math.round(src * 0.004));
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.stroke();
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });

  // Primera carta ya renderizada del mazo posado (las images del job son cartas
  // rasterizadas, nombradas "Carta N"). Sirve de preview del catálogo.
  const firstCardPreview = () => {
    for (const img of layout.imageMap.values()) {
      if (typeof img?.name === 'string' && img.name.startsWith('Carta ') && img.dataUrl) {
        return img.dataUrl;
      }
    }
    return '';
  };

  // Abre el modal "Guardar y publicar mazo" (solo mazos Dobble posados).
  const handlePublishMazo = () => {
    if (!selected?.dobble) {
      setToast({ kind: 'error', text: 'Abrí un mazo Dobble para poder publicarlo.' });
      return;
    }
    const preview = firstCardPreview();
    if (!preview) {
      setToast({ kind: 'error', text: 'No hay cartas renderizadas todavía. Reimportá el mazo.' });
      return;
    }
    setPublishMazoPrompt({ previewUrl: preview });
  };

  // Confirma la publicación: arma el PDF del mazo (mismo camino que Exportar),
  // toma la carta de preview y manda TODO al main (busca2:publish-mazo), que
  // guarda el PDF, registra el mazo_id, sube la preview y hace upsert de la ficha.
  const submitPublishMazo = async ({ id, nombre, descripcion, orden }) => {
    if (!selected?.dobble || publishingMazo) return;
    setPublishingMazo(true);
    setToast(null);
    try {
      const rawPreview = publishMazoPrompt?.previewUrl || firstCardPreview();
      if (!rawPreview) throw new Error('No hay carta de preview.');
      // Círculo blanco detrás (como mundialista) para que se vea como carta impresa.
      const previewDataUrl = await cardOnWhiteCircle(rawPreview);
      // El mazo Dobble es doble faz; reusamos el mismo build que Exportar PDF.
      const bytes = selected.doubleSided
        ? await buildDoubleSidedPdf(selected, layout.assignmentsFront, layout.assignmentsBack, layout.imageMap)
        : await buildPdf(selected, layout.assignmentsFront, layout.imageMap);
      const res = await window.printlayout.busca2.publishMazo({
        id,
        nombre,
        descripcion,
        orden,
        pdfBytes: bytes,
        previewDataUrl,
      });
      if (res?.ok) {
        setPublishMazoPrompt(null);
        setToast({ kind: 'success', text: `Mazo "${nombre}" publicado en la web.${res.aviso ? ` Ojo: ${res.aviso}` : ''}` });
      } else {
        setToast({ kind: 'error', text: `No se pudo publicar: ${res?.error || 'error desconocido'}` });
      }
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `No se pudo publicar: ${err.message}` });
    } finally {
      setPublishingMazo(false);
    }
  };

  // La hoja que se manda a la impresora (con "Tamaño de hoja" si tiene): la ventana
  // de imprimir avisa si el papel del driver es más chico. Hoja en blanco y rótulos
  // se imprimen siempre a la medida de la plantilla (ver runPrint).
  const conHojaElegida = customPaper && !selected?.freeSheet && !selected?.rotulos;
  const hojaAImprimir = selected
    ? { w: (conHojaElegida && customPaper.widthMm) || selected.pageWidthMm, h: (conHojaElegida && customPaper.heightMm) || selected.pageHeightMm }
    : null;

  // Abre el PrintModal donde el usuario elige impresora + copias. La
  // impresion real ocurre en runPrint cuando el modal confirma.
  const handlePrint = (face = 'front') => {
    if (!selected || printing) return;
    const isBack = face === 'back';
    const assignments = isBack ? layout.assignmentsBack : layout.assignmentsFront;
    // Hoja en blanco: no tiene casilleros; alcanza con que haya algo en la hoja.
    if (selected.freeSheet) {
      if (!selected.freeSheet.items?.length) {
        setToast({ kind: 'error', text: 'La hoja está vacía: agregá alguna imagen.' });
        return;
      }
      setPrintPrompt({ face: 'front', tabId: activeTabId });
      return;
    }
    // Plancha de tags: el arte del frente y del dorso es fijo, así que siempre hay
    // algo para imprimir (el logo es opcional y va solo en el dorso).
    if (!isTagSheet(selected) && !isStickerSheet(selected) && !assignments?.some((id) => id !== null)) {
      setToast({
        kind: 'error',
        text: isBack ? 'No hay imágenes en el dorso.' : 'No hay imágenes para imprimir.',
      });
      return;
    }
    // Se anota la pestaña: imprimir es SIEMPRE de la que abrió la ventana.
    setPrintPrompt({ face, tabId: activeTabId });
  };

  // Si mientras está abierta la ventana de imprimir (o la pregunta de exportar)
  // la pantalla pasa a otra pestaña (ej. un pedido web que abre la suya), se
  // cierra con aviso: al confirmar se imprimía la pestaña que quedó adelante,
  // no la que la abrió (auditoría M9.7).
  useEffect(() => {
    const cambio = (p) => p && p.tabId && p.tabId !== activeTabId;
    if (cambio(printPrompt)) {
      setPrintPrompt(null);
      setToast({ kind: 'error', text: 'La pantalla pasó a otra pestaña: se cerró la ventana de imprimir para no imprimir otro trabajo. Volvé a abrirla desde la pestaña que querés imprimir.' });
    }
    if (cambio(exportMarksPrompt)) {
      setExportMarksPrompt(false);
      setToast({ kind: 'error', text: 'La pantalla pasó a otra pestaña: no se exportó. Volvé a exportar desde la pestaña que querés.' });
    }
  }, [activeTabId, printPrompt, exportMarksPrompt]);

  // IO puro para escribir <cutId>.plt en la carpeta del server QR, SIN tocar
  // estado de UI (toast/cutting). Lo usa el guardado automático al imprimir.
  // Mismo destino y payload que el botón manual "Guardar corte QR"
  // (handleExportCutToQr), que queda intacto. Devuelve {ok, error?}.
  // Guarda un .plt por HOJA en la carpeta del server QR. Si la plantilla tiene
  // cortes distintos por página (cortesPorPagina), guarda uno por hoja con su
  // nombre (base, base-h2, base-h3…) para que cada QR impreso pida el suyo. Si el
  // corte es único (una hoja o el mismo en todas), guarda un solo <cutId>.plt.
  // Ajusta el corte al PAPEL REAL cuando hay HOJA distinta (customPaper) — PERO
  // SOLO si las marcas de registro las DIBUJA LA APP (grilla rápida, sin PDF de
  // fondo). En ese caso las marcas van al borde del papel real, así que el corte
  // tiene que ir con ESE tamaño de papel y con los cortes trasladados por el
  // mismo centrado (si no, el plotter "espera la hoja grande" / corta corrido).
  //
  // Cuando el corte y las marcas VIENEN DENTRO DEL PDF (plantillas importadas,
  // ej. tarjetas doble faz que ya traen su corte): las marcas están pegadas al
  // diseño y se mueven CON él al centrarlo → el plotter las lee ópticamente y la
  // relación corte↔marcas NO cambia. Ahí el corte NO se toca (cambiar la Hoja
  // solo centra el diseño para el registro doble faz). Tocarlo desfasa el corte.
  // Sin customPaper = sin cambios en ambos casos.
  const cutForSheet = (cortes) => cutForPaper(selected, cortes, customPaper);

  const saveCutToQrFolder = async () => {
    try {
      const cfg = await window.printlayout.qrcut.getConfig();
      const dir = (cfg?.cortesDir || '').trim();
      if (!dir) return { ok: false, error: 'no hay carpeta de cortes configurada' };
      const sep = dir.includes('\\') || !dir.includes('/') ? '\\' : '/';
      const base = dir.replace(/[\\/]+$/, '');
      if (cutIdMustSplit(selected)) return { ok: false, error: 'el nombre de corte se está actualizando, probá de nuevo' };
      const nPages = cutPageCount(selected);
      let saved = 0;
      let bytes = 0;
      for (let p = 0; p < nPages; p++) {
        // Troquelado primero (si hay) y después los cortes de la hoja.
        const { cortes, primeros } = plotterCutsForPage(selected, p);
        if (!cortes || cortes.length === 0) continue;
        const id = cutIdForPage(selected, p);
        if (!id) continue;
        // Plancha fija (rótulos, tarjetas-web): su .plt es el MISMO para todos
        // los trabajos. Se asegura (sin correr por otro papel, y solo si cambió)
        // en vez de reescribirlo con lo de esta pestaña.
        if (esCorteReservado(id)) {
          // eslint-disable-next-line no-await-in-loop
          const rb = await window.printlayout.qrcut.ensureBaseCut({
            planchaId: id,
            cortes,
            pageWidthMm: selected.pageWidthMm,
            pageHeightMm: selected.pageHeightMm,
            markMarginMm: selected.markMarginMm ?? 10,
            markType: plotterMarkType(selected),
            bladeOffsetMm,
          });
          if (!rb?.ok) return { ok: false, error: rb?.error ?? 'desconocido', saved };
          saved++;
          continue;
        }
        const outPath = `${base}${sep}${id}.plt`;
        const sheet = cutForSheet(cortes);
        const result = await window.printlayout.plotter.exportCut({
          cortes: sheet.cortes,
          pageWidthMm: sheet.pageWidthMm,
          pageHeightMm: sheet.pageHeightMm,
          markMarginMm: selected.markMarginMm ?? 10,
          markType: plotterMarkType(selected),
          bladeOffsetMm,
          primeros,
          outPath,
        });
        if (!result?.ok) return { ok: false, error: result?.error ?? 'desconocido', saved };
        saved++;
        bytes += result.bytes || 0;
      }
      return saved > 0 ? { ok: true, saved, bytes } : { ok: false, error: 'no había cortes para guardar' };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  };

  // Mantener el <cutId>.plt de la carpeta QR SINCRONIZADO con el corte en
  // pantalla. Sin esto, cambiar el corte (ej. agregar un troquel interno) NO
  // reescribía el .plt, y al re-cortar por QR el plotter usaba el archivo VIEJO
  // (cortaba sin el agujero). Ahora, cuando el corte cambia por una acción del
  // usuario, se reescribe solo (debounce). Se saltea el PRIMER valor por cutId
  // (carga/restauración) para no escribir al abrir. Contorno queda fuera (su
  // corte se recalcula seguido y se guarda explícito con "Guardar corte QR").
  const cutSyncSeenRef = useRef({});
  const cutSyncTimerRef = useRef(null);
  useEffect(() => {
    if (!selected || selected.cutShape === 'contour') return;
    const id = selected.cutId;
    const conQr = selected.conQr ?? true;
    if (!id || !conQr || !qrConfig || !hasCuts(selected)) return;
    // Planchas fijas (rótulos, tarjetas-web): su .plt no se reescribe solo.
    if (esCorteReservado(id) || selected.rotulos) return;
    // El corte cambió y la pestaña está por pasar a su nombre propio: NO
    // escribir el corte nuevo con el nombre compartido.
    if (cutIdMustSplit(selected)) return;
    // Se miran también los cortes de cada hoja (stickers, medidas múltiples).
    const sig = JSON.stringify(selected.cortes || [])
      + JSON.stringify(selected.cortesPorPagina || null)
      + (selected.perforaciones ? JSON.stringify(selected.perforaciones) : '');
    // Recordado por PESTAÑA + nombre (ver lib/cutSync.js): cambiar entre dos
    // pestañas con el mismo nombre de corte ya no reescribe el .plt (M9.11).
    if (!cutSyncShouldWrite(cutSyncSeenRef.current, cutSyncKey(selected), sig)) return;
    if (cutSyncTimerRef.current) clearTimeout(cutSyncTimerRef.current);
    cutSyncTimerRef.current = setTimeout(() => {
      saveCutToQrFolder()
        .then((r) => { if (r?.ok) dbg(`[cutsync] .plt actualizado (${id})`); })
        .catch(() => {});
    }, 1000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.cutId, selected?.cortes, selected?.cortesPorPagina, selected?.perforaciones, selected?.conQr, selected?.cutShape, qrConfig]);

  const runPrint = async ({ deviceName, copies, pages, cutMarks, registrationCross, collate }) => {
    const prompt = printPrompt;
    setPrintPrompt(null);
    if (!prompt || !selected) return;
    if (prompt.tabId && prompt.tabId !== activeTabIdRef.current) {
      setToast({ kind: 'error', text: 'La pantalla pasó a otra pestaña: no se imprimió. Volvé a imprimir desde la pestaña que querés.' });
      return;
    }
    const face = prompt.face;
    const isBack = face === 'back';
    const assignments = isBack ? layout.assignmentsBack : layout.assignmentsFront;
    // Config del QR/impresión FRESCA (así toma el nombre de máquina y el ajuste
    // de tamaño apenas se guardan, sin reiniciar). Cae al state si falla.
    const qc = (await window.printlayout.qrcut?.getConfig?.().catch(() => null)) || qrConfig || {};
    // Nombre del trabajo en la cola de la impresora: "<máquina> - <solapa>".
    // La máquina la configura cada PC en Corte por QR; la solapa es la pestaña
    // activa. Si no hay nombre de máquina, va solo la solapa.
    const machineName = (qc.machineName || '').trim();
    const tabName = (activeTab?.name || selected?.name || 'PrintLayout').trim();
    const docName = machineName ? `${machineName} - ${tabName}` : tabName;
    // Calibración de tamaño de impresión (por PC, config del panel Corte QR).
    // Agranda/achica lo impreso para que el tamaño físico calce con el corte del
    // plotter (que va a mm exactos). 100% = sin ajuste.
    const printScalePct = Number(qc.printScalePct);
    const printScale = (Number.isFinite(printScalePct) && printScalePct >= 90 && printScalePct <= 110)
      ? printScalePct / 100
      : 1;
    setPrinting(face);
    setToast(null);
    try {
      // Impresion silent: el helper recibe DEVICE+COPIES y NO abre el
      // dialogo de Windows. Si el usuario eligio un subconjunto de paginas
      // en el modal, lo pasamos como `pages` (indices 0-based).
      let result;
      if (selected.freeSheet) {
        // Hoja en blanco: se arma el PDF de la hoja y va por el MISMO camino de
        // impresión que el resto (mismo papel que se eligió en la hoja).
        const bytes = await buildFreeSheetPdfBytes(
          { w: selected.pageWidthMm, h: selected.pageHeightMm },
          selected.freeSheet.items,
          layout.imageMap,
        );
        const images = await renderPdfBytesToImages(bytes, 240);
        result = await window.printlayout.pdf.print({
          defaultName: `${tabName.replace(/[\\/:*?"<>|]+/g, '_')}.pdf`,
          docName,
          images,
          pageWidthMm: selected.pageWidthMm * printScale,
          pageHeightMm: selected.pageHeightMm * printScale,
          paperWidthMm: selected.pageWidthMm,
          paperHeightMm: selected.pageHeightMm,
          deviceName,
          copies,
          collate,
          showDialog: false,
        });
      } else if (selected.rotulos) {
        // Rótulos: el PDF lo genera el MOTOR PROBADO; lo rasterizamos y lo
        // mandamos por el MISMO camino de impresión silent que el resto. Si
        // destildaron "marcas de corte", el motor no dibuja marcas ni QR.
        const bytes = await buildRotulosPdfBytes(selected.rotulos, { qr: selected.conQr === false ? null : undefined, drawMarks: cutMarks !== false });
        // Solo las hojas elegidas ("Actual" o un rango), no todas (auditoría M3.7).
        const images = await renderPdfBytesToImages(bytes, 240, {
          pageIndices: Array.isArray(pages) && pages.length > 0 ? pages : null,
        });
        result = await window.printlayout.pdf.print({
          defaultName: `${(selected.name || 'Rotulos').replace(/[\\/:*?"<>|]+/g, '_')}.pdf`,
          docName,
          images,
          pageWidthMm: selected.pageWidthMm * printScale,
          pageHeightMm: selected.pageHeightMm * printScale,
          paperWidthMm: selected.pageWidthMm,
          paperHeightMm: selected.pageHeightMm,
          deviceName,
          copies,
          collate,
          showDialog: false,
        });
      } else {
        result = await printLayoutPdf(selected, assignments, layout.imageMap, {
          layoutFitMode,
          embedBackground: !isBack && !selected.singlePage,
          // Cara explicita: sino buildPdf la infiere de embedBackground y, en una
          // grilla doble faz (singlePage), el frente se tomaria como dorso y no
          // dibujaria las marcas de corte.
          face,
          faceLabel: selected.doubleSided ? (isBack ? 'dorso' : 'frente') : undefined,
          paperWidthMm: customPaper?.widthMm,
          paperHeightMm: customPaper?.heightMm,
          // El QR es parte de la hoja con corte: se imprime SOLO en el frente, en
          // la misma posición que la vista previa. Solo si la hoja tiene cortes,
          // nombre, config cargada y el interruptor "QR" prendido (conQr). Va
          // atado a "imprimir marcas de corte": si destildás las marcas, tampoco
          // sale el QR (sin marcas no se puede cortar → el QR no tiene sentido).
          qr: (!isBack && cutMarks !== false && (selected.conQr ?? true) && hasCuts(selected) && selected.cutId && qrConfig) ? {
            text: selected.cutId,
            sizeMm: qrConfig.qrSizeMm,
            bottomMm: qrConfig.qrBottomMm,
            centered: qrConfig.qrCentered,
            showText: true,
          } : undefined,
          deviceName,
          copies,
          collate,
          pages,
          docName,
          drawMarks: cutMarks !== false,
          printScale,
          // Cruz de registro en AMBAS caras (misma posición física) para medir el
          // desfase del volteo y calibrar el "Ajuste de dorso". Solo doble faz.
          registrationCross: !!registrationCross,
          // Ajuste de dorso: corre el dorso para compensar el volteo manual.
          backOffsetXmm: isBack ? backOffsetXmm : 0,
          backOffsetYmm: isBack ? backOffsetYmm : 0,
          showDialog: false,
        });
      }
      if (result?.canceled) {
        setToast(null);
      } else if (result?.ok) {
        const base = selected.doubleSided
          ? `Enviado a la impresora (${isBack ? 'dorso' : 'frente'}).`
          : 'Enviado a la impresora.';
        // Guardado AUTOMÁTICO del corte al imprimir: así no hay que acordarse de
        // apretar "Guardar corte QR". Se hace solo en el frente que lleva el QR,
        // con la MISMA condición con que se dibuja el QR (línea ~2607) → el .plt
        // guardado siempre corresponde al QR impreso. Best-effort: si falla, avisa
        // pero NO tumba el "Enviado a la impresora". El botón manual sigue igual.
        let cutNote = '';
        if (!isBack && cutMarks !== false && (selected.conQr ?? true) && hasCuts(selected) && selected.cutId && qrConfig) {
          const cut = await saveCutToQrFolder();
          cutNote = cut.ok
            ? (cut.saved > 1
                ? ` ${cut.saved} cortes guardados en la carpeta QR (uno por hoja, cada QR pide el suyo).`
                : ` Corte "${selected.cutId}.plt" guardado en la carpeta QR.`)
            : ` ⚠ No se pudo guardar el corte automáticamente (${cut.error}). Usá "Guardar corte QR".`;
        }
        // Corrección de color: si la impresora tenía calibración activa pero la corrección
        // falló, se imprimió igual (sin corregir) → aviso visible.
        if (result?.color?.state === 'fallo') {
          setToast({ kind: 'error', text: `${base}${cutNote} ⚠️ Se imprimió SIN corrección de color: ${result.color.reason || 'error desconocido'}.` });
        } else {
          setToast({ kind: 'success', text: base + cutNote });
        }
      } else {
        setToast({ kind: 'error', text: `No se pudo imprimir: ${result?.error ?? 'desconocido'}` });
      }
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `No se pudo imprimir: ${err.message}` });
    } finally {
      setPrinting(false);
    }
  };

  // pasadas = 2 ("Cortar x2"): cada figura se corta dos veces seguidas antes de
  // pasar a la siguiente. Solo en el envío directo; el corte por QR no cambia.
  const handleCut = async (pasadas = 1) => {
    if (!selected || !hasCuts(selected) || cutting) return;
    const veces = pasadas === 2 ? 2 : 1;
    const margin = selected.markMarginMm ?? 10;
    // Envío directo: manda el corte de la HOJA ACTUAL (por-página si aplica).
    const { cortes: pageCortes, primeros } = plotterCutsForPage(selected, currentPage);
    if (!pageCortes || pageCortes.length === 0) {
      setToast({ kind: 'error', text: 'Esta hoja no tiene corte.' });
      return;
    }
    const nLineasTroquel = primeros > 0 ? normPerforations(selected.perforaciones).lineas.length : 0;
    const multi = cutPageCount(selected) > 1;
    if (!confirm(
      `Vas a enviar ${pageCortes.length - primeros} líneas de corte al plotter` +
      (multi ? ` (hoja ${currentPage + 1}).\n` : `.\n`) +
      (nLineasTroquel ? `Antes hace ${nLineasTroquel} ${nLineasTroquel === 1 ? 'línea' : 'líneas'} de troquelado (de a puntos).\n` : '') +
      (veces === 2 ? `CORTE x2: cada figura se corta DOS veces seguidas.\n` : '') +
      `Margen de marcas: ${margin} mm.\n` +
      `Asegurate de que la hoja ya esté impresa y posicionada en la máquina.`
    )) return;
    setCutting(true);
    setToast(null);
    try {
      const sheet = cutForSheet(pageCortes);
      const result = await window.printlayout.plotter.sendCut({
        cortes: sheet.cortes,
        pageWidthMm: sheet.pageWidthMm,
        pageHeightMm: sheet.pageHeightMm,
        markMarginMm: margin,
        markType: plotterMarkType(selected),
        bladeOffsetMm,
        pasadas: veces,
        primeros,
      });
      if (result?.ok) {
        setToast({
          kind: 'success',
          text: result.pasadas === 2
            ? `Corte x2 enviado al plotter (${result.figuras} figuras, cada una dos veces).`
            : `Corte enviado al plotter (${result.bytes} bytes, ${result.polilineas} polilíneas).`,
        });
      } else {
        setToast({ kind: 'error', text: `No se pudo enviar: ${result?.error ?? 'desconocido'}` });
      }
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `Error enviando al plotter: ${err.message}` });
    } finally {
      setCutting(false);
    }
  };

  // Guardar el corte: escribe SOLO <cutId>.plt en la carpeta del server QR
  // (mismo payload TB26 que va por socket). El cutId es el nombre editable de la
  // hoja, el MISMO que dibuja el QR → el .plt matchea el QR impreso. Sobrescribe
  // si ya existe (misma hoja): NO se renombra, así el QR sigue apuntando bien.
  // Imprimir es una acción separada; la impresión ya lleva el QR por ser parte
  // de la hoja.
  const handleExportCutToQr = async () => {
    if (!selected || !hasCuts(selected) || cutting) return;
    const cutId = selected.cutId;
    if (!cutId) {
      setToast({ kind: 'error', text: 'La hoja todavía no tiene nombre de corte.' });
      return;
    }
    setCutting(true);
    setToast(null);
    try {
      // Guarda un .plt por hoja (por-página si la plantilla lo trae).
      const cut = await saveCutToQrFolder();
      if (cut.ok) {
        setToast({
          kind: 'success',
          text: cut.saved > 1
            ? `${cut.saved} cortes guardados en la carpeta QR (uno por hoja). Imprimí y escaneá el QR de cada hoja.`
            : `Corte "${cutId}.plt" guardado en la carpeta QR. El QR de la hoja apunta a ese nombre — imprimí y escaneá.`,
        });
      } else {
        setToast({ kind: 'error', text: `No se pudo guardar: ${cut.error ?? 'desconocido'}` });
      }
    } catch (err) {
      console.error(err);
      setToast({ kind: 'error', text: `Error guardando el corte: ${err.message}` });
    } finally {
      setCutting(false);
    }
  };

  useEffect(() => {
    if (!toast) return;
    // Errores se quedan mas tiempo (12s) para que se alcancen a leer; los
    // success son menos criticos y bajan en 6s.
    const ms = toast.kind === 'error' ? 12000 : 6000;
    const id = setTimeout(() => setToast(null), ms);
    return () => clearTimeout(id);
  }, [toast]);

  // Reporta al proceso principal cuántas tabs tienen cambios sin guardar. El
  // main usa ese número para mostrar (o no) el aviso de cierre con un diálogo
  // NATIVO — así la decisión no depende de que el renderer responda. Antes el
  // main preguntaba al renderer (executeJavaScript) y, si el renderer estaba
  // colgado, la app no se cerraba y el instalador "no la podía cerrar".
  // El trabajo igual queda auto-guardado y se restaura al reabrir.
  useEffect(() => {
    const n = tabs.filter((t) => t.isDirty).length;
    window.printlayout?.app?.setDirtyCount?.(n);
  }, [tabs]);

  // Aviso de fotos que NO se pudieron importar (HEIC que no convirtió, formato
  // no soportado, archivo ilegible). Se registra una vez y cubre todos los
  // flujos de importación. Antes desaparecían en silencio sin decir cuáles.
  useEffect(() => {
    setImportSkipReporter((skipped) => {
      const names = skipped.map((s) => s.name).filter(Boolean);
      const shown = names.slice(0, 6).join(', ');
      const more = names.length > 6 ? ` y ${names.length - 6} más` : '';
      const heic = skipped.filter((s) => /heic/i.test(s.reason || '')).length;
      const motivo = heic === skipped.length
        ? 'son HEIC que no se pudieron convertir'
        : heic > 0
          ? 'la mayoría son HEIC que no se pudieron convertir'
          : (skipped[0]?.reason || 'no se pudieron leer');
      setToast({
        kind: 'error',
        text: `No se importaron ${skipped.length} foto${skipped.length === 1 ? '' : 's'}: ${shown}${more}. Motivo: ${motivo}.`,
      });
    });
    return () => setImportSkipReporter(null);
  }, []);

  // Auto-update: escuchar status del main y mostrar banner cuando este listo.
  const [updateInfo, setUpdateInfo] = useState(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  useEffect(() => {
    if (!window.printlayout?.updater?.onStatus) return undefined;
    return window.printlayout.updater.onStatus((s) => {
      if (s.kind === 'ready') {
        setUpdateInfo({ version: s.version });
        setUpdateChecking(false);
      } else if (s.kind === 'available') {
        // La descarga arranca sola (autoDownload). Avisamos y liberamos el botón.
        setUpdateChecking(false);
        setToast({ kind: 'info', text: `Descargando actualización${s.version ? ` v${s.version}` : ''}… te aviso cuando esté lista.` });
      } else if (s.kind === 'none') {
        setUpdateChecking(false);
        setToast({ kind: 'success', text: 'Ya tenés la última versión instalada.' });
      } else if (s.kind === 'error') {
        setUpdateChecking(false);
        console.warn('[updater]', s.error);
        setToast({ kind: 'error', text: `No se pudo buscar actualizaciones: ${s.error}` });
      }
    });
  }, []);

  // Botón "Actualizar": busca una versión nueva y la baja ahora (sin cerrar la
  // app). El resto del flujo (descargando → lista) llega por los eventos de
  // arriba; cuando queda lista aparece el banner "Reiniciar e instalar".
  const handleCheckUpdates = async () => {
    if (updateChecking || !window.printlayout?.updater?.checkNow) return;
    setUpdateChecking(true);
    setToast({ kind: 'info', text: 'Buscando actualizaciones…' });
    try {
      const r = await window.printlayout.updater.checkNow();
      if (!r?.ok) {
        setUpdateChecking(false);
        setToast({ kind: 'error', text: r?.error || 'No se pudo buscar actualizaciones.' });
      } else if (r.lista) {
        // El instalador YA estaba bajado y esperando (se instala al salir, y la
        // app vive en la bandeja, así que podía quedarse ahí para siempre).
        // Mostramos el cartel de "Reiniciar e instalar" en vez de decir que ya
        // está todo al día, que era lo que confundía.
        setUpdateChecking(false);
        setUpdateInfo({ version: r.version });
      } else if (r.hayNueva) {
        // Hay una nueva pero todavía se está bajando: el cartel de "Reiniciar e
        // instalar" aparece recién cuando termina (evento 'ready'). Antes salía
        // ya, y apretarlo a mitad de descarga dejaba la app sin ventana (M8.4).
        setUpdateChecking(false);
        setToast({ kind: 'info', text: `Descargando actualización${r.version ? ` v${r.version}` : ''}… te aviso cuando esté lista.` });
      }
      // Si ok: los eventos update-available / update-not-available / ready
      // continúan el flujo y liberan updateChecking.
    } catch (err) {
      setUpdateChecking(false);
      setToast({ kind: 'error', text: `Error buscando actualizaciones: ${err.message}` });
    }
  };

  // Botón "Revistas": abre RevistaMaker (programa aparte). Si esta PC no lo
  // tiene, el main lo baja e instala una sola vez; mientras tanto el botón
  // muestra el avance (revistaBusy = texto a mostrar, null = libre).
  const [revistaBusy, setRevistaBusy] = useState(null);
  useEffect(() => {
    if (!window.printlayout?.revistaMaker?.onStatus) return undefined;
    return window.printlayout.revistaMaker.onStatus((s) => {
      if (s?.fase === 'bajando') {
        setRevistaBusy(s.pct != null ? `Bajando ${s.pct}%` : 'Bajando…');
        if (s.mb === undefined) {
          setToast({ kind: 'info', text: 'RevistaMaker no está instalado en esta PC. Lo estoy bajando (unos 95 MB); es una sola vez.' });
        }
      } else if (s?.fase === 'instalando') {
        setRevistaBusy('Instalando…');
        setToast({ kind: 'info', text: 'Instalando RevistaMaker… en un momento se abre solo.' });
      }
    });
  }, []);
  const handleOpenRevistaMaker = async () => {
    if (revistaBusy || !window.printlayout?.revistaMaker?.open) return;
    setRevistaBusy('Abriendo…');
    try {
      const r = await window.printlayout.revistaMaker.open();
      if (r?.ok) {
        if (r.accion === 'instalada') {
          setToast({ kind: 'success', text: `RevistaMaker quedó instalado${r.version ? ` (v${r.version})` : ''} y se está abriendo.` });
        } else if (r.accion === 'al-frente') {
          setToast({ kind: 'info', text: 'RevistaMaker ya estaba abierto: lo traje al frente.' });
        } else {
          setToast({ kind: 'info', text: 'Abriendo RevistaMaker…' });
        }
      } else {
        const text = r?.instalador
          ? `No se pudo instalar RevistaMaker: ${r?.error ?? 'error'}. El instalador quedó bajado: abrilo a mano con doble clic.`
          : `No se pudo abrir RevistaMaker: ${r?.error ?? 'error'}`;
        setToast({ kind: 'error', text, path: r?.instalador });
      }
    } catch (err) {
      setToast({ kind: 'error', text: `No se pudo abrir RevistaMaker: ${err.message}` });
    } finally {
      setRevistaBusy(null);
    }
  };

  const overlayImage =
    activeDrag?.imageId ? layout.imageMap.get(activeDrag.imageId) : null;

  return (
    <DndContext
      sensors={sensors}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-ink-950 text-ink-100">
        {updateInfo && (
          // AMARILLO a propósito (pedido del taller): en azul se confundía con el
          // resto de la app y nadie actualizaba. Letra oscura y más grande.
          <div
            className="flex items-center justify-between gap-3 bg-amber-400 px-4 py-2 text-sm font-semibold text-black"
            data-cartel="actualizacion"
          >
            <span>
              ⚠ Hay una actualización lista
              {updateInfo.version ? ` (v${updateInfo.version})` : ''}.
              Reiniciá la app para aplicarla.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  // El main puede decir que no: todavía bajando, el usuario
                  // canceló porque había un corte/impresión en curso, o no
                  // pudo abrir el instalador. Se avisa en vez de quedar mudo.
                  const r = await window.printlayout.updater.installNow();
                  if (r?.noLista) setUpdateInfo(null);
                  if (r && !r.ok && !r.canceled) setToast({ kind: 'error', text: r.error || 'No se pudo reiniciar para instalar.' });
                }}
                className="rounded bg-black px-3 py-1 text-sm font-semibold text-amber-300 hover:bg-neutral-800"
              >
                Reiniciar e instalar
              </button>
              <button
                type="button"
                onClick={() => setUpdateInfo(null)}
                title="Ocultar (se aplica al cerrar la app igual)"
                className="rounded border border-black/40 px-2.5 py-1 text-xs font-medium text-black hover:bg-black/10"
              >
                Después
              </button>
            </div>
          </div>
        )}
        <TopBar
          canExport={!!selected}
          canCut={!!selected && hasCuts(selected)}
          doubleSided={!!selected?.doubleSided}
          viewingFace={viewingFace}
          onChangeFace={(f) => {
            setViewingFace(f);
            layout.setSelectedCell(null);
          }}
          backMirror={selected ? backMirrorAxis(selected) : 'y'}
          backRotate180={selected ? backRotate180(selected) : false}
          onChangeBackMirror={selected?.doubleSided && !isTagSheet(selected) ? (axis) => {
            // Resolvemos AMBOS campos y borramos el backFlip viejo, asi no queda
            // estado mixto en plantillas que venian del modo acoplado anterior.
            updateActiveTab((tab) => ({
              template: {
                ...tab.template,
                backMirror: axis,
                backRotate180: backRotate180(tab.template),
                backFlip: undefined,
              },
              isDirty: true,
            }));
          } : undefined}
          onChangeBackRotate180={selected?.doubleSided && !isTagSheet(selected) ? (val) => {
            updateActiveTab((tab) => ({
              template: {
                ...tab.template,
                backRotate180: !!val,
                backMirror: backMirrorAxis(tab.template),
                backFlip: undefined,
              },
              isDirty: true,
            }));
          } : undefined}
          exporting={exporting}
          printing={printing}
          cutting={cutting}
          onExport={handleExport}
          onPrintFront={() => handlePrint('front')}
          onPrintBack={() => handlePrint('back')}
          onCut={() => handleCut(1)}
          onCutTwice={() => handleCut(2)}
          onExportCutToQr={handleExportCutToQr}
          layoutFitMode={shownFitMode(layoutFitMode, layout.images)}
          onLayoutFitChange={selected && !selected.freeSheet ? setLayoutFitMode : undefined}
          showCuts={showCuts}
          onShowCutsChange={hasCuts(selected) ? setShowCuts : undefined}
          showSafety={showSafety}
          onShowSafetyChange={hasCuts(selected) ? setShowSafety : undefined}
          template={selected}
          customPaper={customPaper}
          onCustomPaperChange={selected && !selected.freeSheet ? setCustomPaper : undefined}
          onSavePaperToTemplate={selected?.sourceTemplateId ? saveCustomPaperToTemplate : undefined}
          templateHasSavedPaper={!!selected?.customPaper}
          bladeOffsetMm={bladeOffsetMm}
          onBladeOffsetChange={setBladeOffsetMm}
          cellsPerPage={(() => {
            if (!selected) return 0;
            if (fixedPageCount(selected) !== null) {
              return cellsCountOnPage(selected, currentPage, viewingFace);
            }
            return layout.cellsPerPage;
          })()}
          imagesLoaded={layout.images.length}
          hasOccupiedCells={(() => {
            if (!selected) return false;
            let start, count;
            if (fixedPageCount(selected) !== null) {
              start = pageStartOffset(selected, currentPage, viewingFace);
              count = cellsCountOnPage(selected, currentPage, viewingFace);
            } else {
              const cpp = layout.cellsPerPage;
              if (!cpp) return false;
              start = currentPage * cpp;
              count = cpp;
            }
            return layout.assignments.slice(start, start + count).some((id) => id !== null);
          })()}
          hasOccupiedCellsAllPages={
            !!selected && layout.assignments.some((id) => id !== null)
          }
          totalPages={layout.pageCount}
          onDistributeEvenly={(mode, scope) =>
            layout.distributeImagesEvenly(mode, currentPage, scope)
          }
          onOpenQuantities={() => setQuantitiesOpen(true)}
          onOpenFrontBackPose={() => setPoseFrontBackOpen(true)}
          onOpenDeckSets={canPoseFrontBack ? () => setDeckSetsOpen(true) : undefined}
          // La hoja en blanco lleva su propia historia (mover, agrandar, papel…).
          onUndo={selected?.freeSheet ? () => freeHistoryRef.current?.undo?.() : layout.undo}
          onRedo={selected?.freeSheet ? () => freeHistoryRef.current?.redo?.() : layout.redo}
          canUndo={selected?.freeSheet ? freeHistory.canUndo : layout.canUndo}
          canRedo={selected?.freeSheet ? freeHistory.canRedo : layout.canRedo}
          jobName={currentJobName}
          jobDirty={isDirty}
          canSaveJob={!!selected}
          onSaveJob={handleSaveJobShortcut}
          onSaveJobAs={() => handleSaveJobAs()}
          onOpenJob={handleOpenJobsList}
          onOpenTemplates={() => setTemplatesManagerOpen(true)}
          onOpenRotulos={() => setRotulosOpen(true)}
          onOpenSellos={() => setSellosOpen(true)}
          onEditStickerCuts={isStickerSheet(selected) ? handleEditStickerCuts : null}
          onEditRotulos={selected?.rotulos ? () => { setRotulosPlanchaInit({ ...selected.rotulos, editing: true }); setRotulosPlanchaOpen(true); } : null}
          onOpenPdfToImage={() => setPdfToImageOpen(true)}
          onOpenPdfEdit={() => setPdfEditOpen(true)}
          onOpenVectorize={() => setVectorizeOpen(true)}
          onOpenImageTool={(modo) => setImageToolOpen(modo)}
          onRepairPdf={handleRepairPdf}
          onOpenRevistaMaker={handleOpenRevistaMaker}
          revistaBusy={revistaBusy}
          onCheckUpdates={handleCheckUpdates}
          updateChecking={updateChecking}
          onOpenIntake={isLaRecta ? () => setIntakePanelOpen(true) : undefined}
          intakeErrores={isLaRecta ? intakeErrores : null}
          onOpenMazosPublicados={isLaRecta ? () => setMazosPublicadosOpen(true) : undefined}
          onOpenQrCut={() => setQrCutPanelOpen(true)}
          onOpenColorCal={() => setColorCalOpen(true)}
        />
        <TabsBar
          tabs={tabs}
          activeTabId={activeTabId}
          onSwitch={switchTab}
          onClose={requestCloseTab}
          onRename={(id, name) => updateTab(id, { name })}
          onNew={() => setNewTabModalOpen(true)}
          onReorder={reorderTab}
          onSaveAs={(id) => handleSaveJobAs(id)}
          onCloseOthers={(keepId) => {
            const ids = tabs.filter((t) => t.id !== keepId).map((t) => t.id);
            ids.forEach((id) => requestCloseTab(id));
          }}
          onCloseAll={() => {
            tabs.map((t) => t.id).forEach((id) => requestCloseTab(id));
          }}
        />
        <div className="flex flex-1 overflow-hidden">
          {selected?.freeSheet ? (
            <FreeSheet
              key={activeTabId}
              doc={{
                paper: { w: selected.pageWidthMm, h: selected.pageHeightMm },
                items: selected.freeSheet.items || [],
              }}
              images={layout.images}
              paperPresets={paperPresetList}
              onDocChange={handleFreeSheetChange}
              onAddFiles={handleFreeSheetAddFiles}
              onPasteImages={layout.addToPool}
              onNotify={(text, kind = 'success') => setToast({ kind, text })}
              onUpdateImage={layout.updateImage}
              historyRef={freeHistoryRef}
              historyKey={activeTabId}
              onHistoryChange={setFreeHistory}
            />
          ) : (<>
          <LayoutCanvas
            template={selected}
            assignments={layout.assignments}
            imageMap={layout.imageMap}
            selectedCell={layout.selectedCell}
            layoutFitMode={layoutFitMode}
            cellsPerPage={layout.cellsPerPage}
            pageCount={layout.pageCount}
            currentPage={currentPage}
            face={viewingFace}
            showBackground={viewingFace !== 'back'}
            showCuts={showCuts}
            showSafety={showSafety}
            paper={customPaper}
            qr={(selected?.conQr ?? true) && hasCuts(selected) && selected.cutId && qrConfig ? {
              text: cutIdForPage(selected, currentPage) || selected.cutId,
              sizeMm: qrConfig.qrSizeMm,
              bottomMm: qrConfig.qrBottomMm,
              centered: qrConfig.qrCentered,
            } : null}
            onPageChange={(p) => {
              setCurrentPage(p);
              layout.setSelectedCell(null);
            }}
            onCellClick={handleCellClick}
            onCellContextMenu={(cellIdx, img) => {
              if (img?.id) {
                setEditingCellIdx(Number.isInteger(cellIdx) ? cellIdx : null);
                setEditingImageId(img.id);
              }
            }}
            onSetFocalPoint={(imageId, fp) => layout.updateImage(imageId, { focalPoint: fp })}
            onUploadPdfClick={() => blankPdfInputRef.current?.click()}
            onCreateGridClick={() => setGridModalOpen(true)}
            onSetTagHolePos={(dxMm, fromTopMm) => handleSetTagHole({ dxMm, fromTopMm })}
            labelBoxEditing={labelBoxEditing && !!labelTextPanel}
            onSetLabelBox={handleSetLabelBox}
            perfSel={perfSel}
            onSelectPerf={setPerfSel}
            onSetPerforations={puedeTroquelar ? handleSetPerforations : undefined}
            onSetTroquelPos={(dxMm, fromTopMm) =>
              handleUpdateTemporalTemplate({ troquel: { ...(selected?.troquel || {}), dxMm, fromTopMm } })}
          />
          <PropertiesSidebar
            template={selected}
            images={layout.images}
            assignments={layout.assignments}
            imageMap={layout.imageMap}
            selectedCell={layout.selectedCell}
            viewingFace={viewingFace}
            canShare={canShare}
            sharing={sharing}
            minPages={layout.minPages}
            onChangeMinPages={layout.setMinPages}
            onShare={handleShare}
            onRenameTemplate={handleRenameTemplate}
            onAdaptSheet={canAdaptSheet(selected, { isSticker: isStickerSheet(selected), isTag: isTagSheet(selected) })
              ? () => setAdaptSheetOpen(true)
              : undefined}
            onSetCategoria={handleSetCategoria}
            categoriasList={categoriasList}
            onEditMargin={handleEditMargin}
            onSetCutId={(v) => (esCorteReservado(v)
              ? setToast({ kind: 'error', text: avisoCorteReservado(v) })
              : updateActiveTab((tab) => (tab.template
              // Editar el nombre a mano = override manual: ese valor gana y NO lo
              // pisa el slug del nombre. Vaciarlo vuelve a "derivado del nombre"
              // (el efecto de generación lo re-deriva).
              ? { template: { ...tab.template, cutId: v, cutIdManual: !!v }, isDirty: true }
              : {})))}
            onSetConQr={(v) => updateActiveTab((tab) => (tab.template
              ? { template: { ...tab.template, conQr: v }, isDirty: true }
              : {}))}
            dobbleBusy={dobbleBusy}
            onReposeDobble={handleReposeDobble}
            onChangeDobbleColor={handleDobbleColor}
            onSetDobbleImage={handleDobbleImage}
            onClearDobbleImage={handleDobbleClearImage}
            onSetDobbleCaja={handleDobbleCaja}
            onClearDobbleCaja={handleDobbleClearCaja}
            onPublishMazo={handlePublishMazo}
            onToggleDoubleSided={isTagSheet(selected) ? undefined : handleToggleDoubleSided}
            onSetTagHole={handleSetTagHole}
            perfSel={perfSel}
            onSelectPerf={setPerfSel}
            onSetPerforations={puedeTroquelar ? handleSetPerforations : undefined}
            onSetTagBackLayout={handleSetTagBackLayout}
            onChangeLinearBleed={(v) => handlePatchActiveTemplate({ linearBleedMm: v })}
            labelTextPanel={labelTextPanel}
            onChangeWhiteBorder={(v) => handlePatchActiveTemplate({ cellWhiteBorderMm: v })}
            onChangeBorderLine={(v) => handlePatchActiveTemplate({ cellBorderLineMm: v })}
            onChangeBorderColor={(v) => handlePatchActiveTemplate({ cellBorderColor: v })}
            onUpdateTemporal={handleUpdateTemporalTemplate}
            onRestorePdfCut={handleRestorePdfCut}
            currentPage={currentPage}
            onPasteImage={pasteFromButton}
            onEditStickerCuts={isStickerSheet(selected) ? handleEditStickerCuts : undefined}
            onApplyContour={computeContourNow}
            contourDirty={contourDirty}
            contourComputing={contourComputing}
            onSaveTemporal={(tpl) => setSaveTemplatePrompt(tpl)}
            onAddImages={handleAddImages}
            onImportPdfImages={handleImportPdfs}
            extractingPdf={extractingPdf}
            onRemoveImage={layout.removeImage}
            onClearCell={layout.clearCell}
            onClearAll={() => {
              layout.clearAll();
              // Hoja por contorno: el corte salía de las fotos que había → se va
              // con ellas (auditoría m2.9). Si vuelven (Ctrl+Z), se traza de nuevo.
              // Cuenta como el último pedido: un trazado que estaba en camino
              // (de las fotos que se sacaron) ya no escribe.
              if (selected?.cutShape === 'contour') {
                contourTurnsRef.current.start(activeTabIdRef.current).commit();
              }
              const limpiar = contourClearPatch(selected);
              if (limpiar) handlePatchActiveTemplate(limpiar);
            }}
            onAddImageToCell={(cellIdx, img, { tplId } = {}) => {
              if (sigueEnPestana(tplId)) layout.addImageToCell(cellIdx, img);
            }}
            onFillAll={(imageId) => {
              let start, count;
              if (fixedPageCount(selected) !== null) {
                start = pageStartOffset(selected, currentPage, viewingFace);
                count = cellsCountOnPage(selected, currentPage, viewingFace);
              } else {
                const cellsPP = layout.cellsPerPage;
                start = currentPage * cellsPP;
                count = cellsPP;
              }
              const pageSlice = layout.assignments.slice(start, start + count);
              const others = pageSlice.some(
                (id) => id !== null && id !== imageId,
              );
              if (others) {
                if (!confirm('¿Reemplazar todas las celdas de esta hoja con esta imagen?')) return;
              }
              layout.fillAllWith(imageId, currentPage);
            }}
            onAutoZoom={handleAutoZoom}
            onRotate={handleRotate}
            onEditImage={(imageId) => { setEditingCellIdx(null); setEditingImageId(imageId); }}
            onCropImage={(imageId) => setCroppingImageId(imageId)}
            onDownloadImage={handleDownloadImage}
            onCycleFit={(imageId, value) =>
              layout.updateImage(imageId, { fitOverride: value, fitAuto: undefined })
            }
            onSelectImage={(imageId) => {
              const idx = layout.assignments.findIndex((id) => id === imageId);
              if (idx >= 0) {
                const info = findCellPageInfo(selected, idx, viewingFace);
                if (info.page !== currentPage) setCurrentPage(info.page);
                layout.setSelectedCell(idx);
              }
            }}
            onResetWork={layout.resetCurrentTemplateWork}
            hasPersistedWork={selected ? layout.templatesWithWork.has(selected.id) : false}
            layoutFitMode={layoutFitMode}
            onFitWholeSheet={handleFitWholeSheet}
            onResetFocalPoint={(imageId) => layout.updateImage(imageId, { focalPoint: null })}
            onSetImageFrame={(imageId, frame) => layout.updateImage(imageId, { frame })}
          />
          </>)}
        </div>

        <input
          ref={cellPickerRef}
          type="file"
          accept="image/jpeg,image/png,image/jpg,image/heic,image/heif,.heic,.heif"
          className="hidden"
          onChange={handleCellPickerChange}
        />

        <PromptModal
          open={!!marginPrompt}
          title="Margen de marcas"
          message="Distancia en mm entre el borde de la hoja y las marcas L (típicamente 10)."
          defaultValue={marginPrompt?.defaultValue ?? '10'}
          placeholder="10"
          onConfirm={submitMarginPrompt}
          onCancel={() => setMarginPrompt(null)}
        />

        <PromptModal
          open={!!oficialPrompt}
          zClass="z-[60]"
          title="Marcar como plancha oficial"
          message="ID de catálogo (el enganche con la web y el CRM). Estable: no lo cambies después. Ej: polaroid, 10x15."
          defaultValue={oficialPrompt?.defaultValue ?? ''}
          placeholder="polaroid"
          confirmLabel="Marcar oficial"
          onConfirm={submitOficialPrompt}
          onCancel={() => setOficialPrompt(null)}
        />

        <PdfUploadModal
          open={!!pdfUpload}
          fileName={pdfUpload?.file?.name}
          existingCategories={categoriasList}
          onConfirm={submitPdfUpload}
          onCancel={() => setPdfUpload(null)}
        />

        {gridModalOpen && (
          <GridUploadModal
            open
            onConfirm={handleCreateGrid}
            onCancel={() => { setGridModalOpen(false); setGridForDobbleReceta(null); }}
            presets={paperPresetList}
            onOpenPresetsEditor={() => setPresetsModalOpen(true)}
            qrConfig={qrConfig}
            showQrReserve={!gridForDobbleReceta}
            defaultCutShape={gridForDobbleReceta ? 'circle' : 'rect'}
            {...(gridForDobbleReceta ? {
              title: 'Plantilla redonda para el mazo Dobble',
              description: 'Definí hoja, separación, diámetro de celda y corte circular. Las cartas se posan sobre estas celdas. El ⌀ de la carta = diámetro de celda − 2× margen de corte.',
              submitLabel: 'Crear y posar',
            } : {})}
          />
        )}

        <TemplatesManagerModal
          open={templatesManagerOpen}
          templates={templates}
          categorias={categoriasList}
          isLaRecta={isLaRecta}
          canShare={canShare}
          onSaveDetails={handleSaveTemplateDetails}
          onDuplicate={handleDuplicateTemplate}
          canEditGeometry={geometryEditable}
          onDelete={handleDelete}
          onDeleteShared={handleDeleteShared}
          onToggleOficial={handleToggleOficial}
          onEditGeometry={handleEditTemplateGeometry}
          onOpenInTab={handleOpenTemplateFromManager}
          onRenameCategoria={handleRenameCategoria}
          onShareAll={handleShareAll}
          sharingAll={sharingAll}
          onClose={() => setTemplatesManagerOpen(false)}
        />

        <AdaptSheetModal
          open={adaptSheetOpen}
          template={selected}
          onClose={() => setAdaptSheetOpen(false)}
          onSubmit={submitAdaptSheet}
        />

        <RotulosManagerModal
          open={rotulosOpen}
          onClose={() => setRotulosOpen(false)}
        />

        <SellosManagerModal open={sellosOpen} onClose={() => setSellosOpen(false)} />

        <RotulosPlanchaModal
          open={rotulosPlanchaOpen}
          init={rotulosPlanchaInit}
          onSubmit={handleRotulosSubmit}
          onClose={() => { setRotulosPlanchaOpen(false); setRotulosPlanchaInit(null); }}
        />

        {editGeometryTemplate && (
          <GridUploadModal
            open
            key={editGeometryTemplate.id}
            initial={{
              ...gridParamsForEdit(editGeometryTemplate),
              doubleSided: !!editGeometryTemplate.doubleSided,
              conQr: editGeometryTemplate.conQr !== false,
              linearCut: !!editGeometryTemplate.linearCut,
              serpentineCut: !!editGeometryTemplate.serpentineCut,
            }}
            title={`Editar medidas — ${editGeometryTemplate.name}`}
            description="Cambiá medidas, márgenes, separación y cortes. Se guarda sobre la misma plantilla."
            submitLabel="Guardar medidas"
            onConfirm={submitEditGeometry}
            onCancel={() => setEditGeometryTemplate(null)}
            presets={paperPresetList}
            onOpenPresetsEditor={() => setPresetsModalOpen(true)}
            qrConfig={qrConfig}
          />
        )}

        {quantitiesOpen && isMultiSizeQtyTemplate(selected) ? (
          // Plantilla de MEDIDAS MEZCLADAS: "cantidad por foto POR TAMAÑO"
          // (agrupado). Asigna las fotos a los casilleros fijos por tamaño +
          // "rellenar parejo" el resto, sobre la misma plantilla.
          <ImageSizeGroupsModal
            open
            images={layout.images}
            groups={getCellSizeGroups(selected)}
            onConfirm={(plan) => {
              setQuantitiesOpen(false);
              applySizeGroups(plan);
            }}
            onCancel={() => setQuantitiesOpen(false)}
          />
        ) : (
          <ImageQuantitiesModal
            open={quantitiesOpen}
            images={layout.images}
            cellsPerPage={layout.cellsPerPage}
            onConfirm={(counts) => {
              setQuantitiesOpen(false);
              // Plantilla "por tamaño" (multi-página): reacomoda respetando el
              // tamaño físico y pagina en hojas nuevas (applyImageQuantities no
              // aplica en multi-página). Si no, camino legacy (grilla que crece).
              if (isSizePackTemplate(selected)) {
                repackByQuantity(counts);
                return;
              }
              const res = layout.applyImageQuantities(counts);
              setCurrentPage(0);
              layout.setSelectedCell(null);
              if (res) {
                setToast({
                  kind: 'success',
                  text: `${res.totalCopies} copia${res.totalCopies === 1 ? '' : 's'} acomodada${res.totalCopies === 1 ? '' : 's'} en ${res.pages} hoja${res.pages === 1 ? '' : 's'}.`,
                });
              } else {
                // Multi-página que no es "por tamaño" (ej. grilla por cantidad):
                // "cantidad por foto" no aplica. Avisar en vez de quedar en silencio.
                setToast({
                  kind: 'info',
                  text: 'Para esta plantilla usá "Repartir parejo", o creá el acomodo desde "Acomodar por cantidad/por tamaño".',
                });
              }
            }}
            onCancel={() => setQuantitiesOpen(false)}
          />
        )}

        <ImageFrontBackPoseModal
          open={poseFrontBackOpen}
          cellsPerPage={layout.cellsPerPage}
          initialImages={layout.images}
          onConfirm={async (cardsIn) => {
            const tplId = selected?.id;
            setPoseFrontBackOpen(false);
            const cards = await enderezarDorsos(cardsIn);
            if (!sigueEnPestana(tplId)) return;
            const res = layout.applyFrontBackPairs(cards);
            setCurrentPage(0);
            layout.setSelectedCell(null);
            if (res) {
              setToast({
                kind: 'success',
                text: `${res.cards} tarjeta${res.cards === 1 ? '' : 's'} posada${res.cards === 1 ? '' : 's'} (frente y dorso) en ${res.pages} hoja${res.pages === 1 ? '' : 's'}.`,
              });
            }
          }}
          onCancel={() => setPoseFrontBackOpen(false)}
        />

        <DeckSetsModal
          open={deckSetsOpen}
          cellsPerPage={layout.cellsPerPage}
          initialImages={layout.images}
          onConfirm={async (cardsIn, info) => {
            const tplId = selected?.id;
            setDeckSetsOpen(false);
            const cards = await enderezarDorsos(cardsIn);
            if (!sigueEnPestana(tplId)) return;
            const res = layout.applyFrontBackPairs(cards);
            setCurrentPage(0);
            layout.setSelectedCell(null);
            if (res) {
              setToast({
                kind: 'success',
                text: `${info.sets} juego${info.sets === 1 ? '' : 's'} de ${info.perSet} carta${info.perSet === 1 ? '' : 's'} (${info.cards} cartas, frente y dorso) en ${res.pages} hoja${res.pages === 1 ? '' : 's'}.`,
              });
            } else {
              setToast({ kind: 'error', text: 'No se pudieron armar los juegos en esta plantilla (tiene que ser una grilla doble faz).' });
            }
          }}
          onCancel={() => setDeckSetsOpen(false)}
        />

        <PaperPresetsModal
          open={presetsModalOpen}
          builtinPresets={BUILTIN_PAPER_PRESETS}
          customPresets={customPaperPresets}
          canSync={canSyncPresets}
          onSave={savePaperPreset}
          onDelete={removePaperPreset}
          onSyncPull={syncPullPaperPresets}
          onSyncPush={syncPushPaperPresets}
          onClose={() => setPresetsModalOpen(false)}
        />

        <PdfToImageModal
          open={pdfToImageOpen}
          onClose={() => setPdfToImageOpen(false)}
        />

        <PdfEditModal
          open={pdfEditOpen}
          onClose={() => setPdfEditOpen(false)}
        />

        <VectorizeModal
          open={vectorizeOpen}
          onClose={() => setVectorizeOpen(false)}
          onUseInSheet={handleVectorToSheet}
          sheetLabel={selected?.freeSheet ? 'Usar en esta hoja' : 'Usar en una hoja en blanco'}
        />

        <ImageToolsModal
          open={!!imageToolOpen}
          modo={imageToolOpen || 'fondo'}
          onClose={() => setImageToolOpen(null)}
          onUseInSheet={(img) => handleVectorToSheet(img, 'imagen')}
          sheetLabel={selected?.freeSheet ? 'Usar en esta hoja' : 'Usar en una hoja en blanco'}
        />

        <IntakePanelModal
          open={intakePanelOpen}
          onClose={() => { setIntakePanelOpen(false); refreshLaRecta(); }}
          onPublishCatalog={handlePublishCatalog}
        />

        <QrCutPanelModal
          open={qrCutPanelOpen}
          onClose={() => {
            setQrCutPanelOpen(false);
            // La posición del QR / prefijo pudo cambiar: refrescar para el preview.
            window.printlayout?.qrcut?.getConfig?.().then((c) => setQrConfig(c || null)).catch(() => {});
          }}
        />

        <ColorCalModal open={colorCalOpen} onClose={() => setColorCalOpen(false)} />

        <ConfirmModal
          open={!!pendingRestore}
          title="¿Abrir lo que tenías la última vez?"
          message={
            pendingRestore
              ? `La vez anterior la app se cerró mientras abría tus trabajos, por eso pregunto antes de volver a abrirlos. Tenías ${pendingRestore.tabs.length} pestaña${
                  pendingRestore.tabs.length === 1 ? '' : 's'
                } abierta${pendingRestore.tabs.length === 1 ? '' : 's'} la última vez (${
                  pendingRestore.tabs
                    .slice(0, 3)
                    .map((t) => t.name || 'Sin titulo')
                    .join(', ')
                }${pendingRestore.tabs.length > 3 ? '…' : ''}).`
              : ''
          }
          cancelLabel={null}
          actions={[
            { label: 'Empezar nuevo', value: 'discard', variant: 'default' },
            { label: 'Restaurar', value: 'restore', variant: 'primary' },
          ]}
          onAction={(v) => {
            if (v === 'restore') {
              confirmRestore();
              // Que no quede "Nuevo trabajo" abierto encima de lo recién reabierto.
              setNewTabModalOpen(false);
            } else discardRestore();
          }}
          onCancel={() => {}}
        />

        <PdfImageExtractModal
          open={!!pdfExtract}
          fileName={pdfExtract?.fileName}
          images={pdfExtract?.images ?? []}
          mode={pdfExtract?.mode ?? 'embedded'}
          busy={extractingPdf}
          onConfirm={submitPdfExtract}
          onCancel={cancelPdfExtract}
          onSwitchToRasterized={handleSwitchToRasterized}
          onSwitchToRegions={handleSwitchToRegions}
          poseAvailable={canPoseFrontBack}
          onPose={submitPdfExtractPose}
        />

        <ImagePackModal
          open={!!autoPackFiles}
          files={autoPackFiles ?? []}
          onConfirm={submitAutoPack}
          onCancel={() => setAutoPackFiles(null)}
          onFilesChange={setAutoPackFiles}
          qrConfig={qrConfig}
          presets={paperPresetList}
          onOpenPresetsEditor={() => setPresetsModalOpen(true)}
        />

        <ImageCountPackModal
          open={!!countPackFiles}
          files={countPackFiles ?? []}
          onConfirm={submitCountPack}
          onCancel={() => setCountPackFiles(null)}
          onFilesChange={setCountPackFiles}
          qrConfig={qrConfig}
          presets={paperPresetList}
          onOpenPresetsEditor={() => setPresetsModalOpen(true)}
        />

        {multiSizeOpen && (
          <MultiSizeModal
            open
            onConfirm={submitMultiSize}
            onCancel={() => setMultiSizeOpen(false)}
            presets={paperPresetList}
            onOpenPresetsEditor={() => setPresetsModalOpen(true)}
            qrConfig={qrConfig}
          />
        )}

        <PhotoSizeModal
          open={!!photoSizeFiles}
          files={photoSizeFiles ?? []}
          onConfirm={submitPhotoSize}
          onCancel={() => setPhotoSizeFiles(null)}
          presets={paperPresetList}
        />

        <PublishMazoModal
          open={!!publishMazoPrompt}
          defaultName={selected?.name || ''}
          previewUrl={publishMazoPrompt?.previewUrl || ''}
          busy={publishingMazo}
          onConfirm={submitPublishMazo}
          onCancel={() => { if (!publishingMazo) setPublishMazoPrompt(null); }}
        />

        <MazosPublicadosModal
          open={mazosPublicadosOpen}
          onClose={() => setMazosPublicadosOpen(false)}
        />

        <SaveTemplateModal
          open={!!saveTemplatePrompt}
          defaultName={saveTemplatePrompt?.name || ''}
          defaultCategoria={saveTemplatePrompt?.categoria || ''}
          existingCategories={categoriasList}
          onConfirm={submitSaveTemplate}
          onCancel={() => setSaveTemplatePrompt(null)}
        />

        <PrintModal
          open={!!printPrompt}
          faceLabel={
            printPrompt && selected?.doubleSided
              ? (printPrompt.face === 'back' ? 'dorso' : 'frente')
              : undefined
          }
          totalPages={selected?.freeSheet ? 1 : layout.pageCount}
          currentPage={selected?.freeSheet ? 0 : currentPage}
          jobKey={activeTabId}
          sheetMm={hojaAImprimir}
          showCutMarksOption={selectedHasGeneratedMarks}
          colorRefreshTick={colorRefreshTick}
          showRegistrationCross={!!selected?.doubleSided}
          showBackOffset={!!printPrompt && printPrompt.face === 'back' && !!selected?.doubleSided}
          backOffsetXmm={backOffsetXmm}
          backOffsetYmm={backOffsetYmm}
          onBackOffsetChange={(axis, v) => (axis === 'x' ? setBackOffsetXmm(v) : setBackOffsetYmm(v))}
          onConfirm={runPrint}
          onCancel={() => setPrintPrompt(null)}
        />

        <ConfirmModal
          open={!!exportMarksPrompt}
          title="Exportar PDF"
          message="¿Querés incluir las marcas de corte (las L de las esquinas que usa el plotter)?"
          actions={[
            { label: 'Sin marcas', value: 'without', variant: 'default' },
            { label: 'Con marcas', value: 'with', variant: 'primary' },
          ]}
          onAction={(value) => {
            setExportMarksPrompt(false);
            doExport(value === 'with');
          }}
          onCancel={() => setExportMarksPrompt(false)}
        />

        <ConfirmModal
          open={!!piezasPregunta}
          title="Este PDF trae varias piezas"
          message={piezasPregunta ? `"${piezasPregunta.nombre}" tiene ${piezasPregunta.total} piezas${piezasPregunta.paginas.length > 1 ? ` en ${piezasPregunta.paginas.length} páginas` : ''}. ¿Las traigo separadas, cada una en su lugar y a su medida, o la página entera como una sola imagen?` : ''}
          cancelLabel="No traer"
          actions={[
            { label: 'Página entera', value: 'entera', variant: 'default' },
            { label: `Separadas (${piezasPregunta?.total ?? 0})`, value: 'separar', variant: 'primary' },
          ]}
          onAction={responderPiezas}
          onCancel={() => responderPiezas('cancelar')}
        >
          {piezasPregunta?.vista && (
            <div data-piezas-vista="" className="flex flex-col items-center gap-1">
              <div className="relative inline-block border border-ink-700 bg-white">
                <img src={piezasPregunta.vista.dataUrl} alt="" className="block max-h-72 max-w-full" draggable={false} />
                {piezasPregunta.vista.pagina.pieces.map((p, i) => (
                  <div
                    key={i}
                    className="pointer-events-none absolute border-2 border-red-500"
                    style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: `${p.w * 100}%`, height: `${p.h * 100}%` }}
                  />
                ))}
              </div>
              <p className="text-[11px] text-ink-400">
                En rojo, cada pieza{piezasPregunta.paginas.length > 1 ? ` (se ve la página ${piezasPregunta.vista.pagina.pageIndex})` : ''}.
              </p>
            </div>
          )}
        </ConfirmModal>

        <SaveJobModal
          open={!!saveJobModal}
          defaultName={
            saveJobModal?.saveAs
              ? (currentJobName ? `${currentJobName} (copia)` : '')
              : (currentJobName || '')
          }
          onConfirm={submitSaveJob}
          onCancel={() => setSaveJobModal(null)}
        />

        <JobsListModal
          open={jobsListOpen}
          jobs={jobs}
          loading={jobsLoading}
          onOpen={handleOpenJob}
          onDelete={handleDeleteJob}
          onClose={() => setJobsListOpen(false)}
        />

        <ConfirmModal
          open={!!closeTabConfirm}
          title="Cerrar trabajo con cambios sin guardar"
          message={`"${closeTabConfirm?.name ?? ''}" tiene cambios sin guardar. ¿Que querés hacer?`}
          actions={[
            { label: 'Descartar y cerrar', value: 'discard', variant: 'danger' },
            { label: 'Guardar y cerrar', value: 'save', variant: 'primary' },
          ]}
          onAction={handleCloseTabConfirm}
          onCancel={() => setCloseTabConfirm(null)}
        />

        <NewTabModal
          open={newTabModalOpen}
          templates={templates}
          syncing={syncing}
          onSync={() => runSyncWithToast()}
          onDeleteTemplate={handleDelete}
          onDeleteSharedTemplate={handleDeleteShared}
          canShare={canShare}
          isLaRecta={isLaRecta}
          onToggleOficial={handleToggleOficial}
          onClose={() => setNewTabModalOpen(false)}
          onPickTemplate={(id) => handleSelectTemplate(id)}
          onCreateGrid={() => { setNewTabModalOpen(false); setGridModalOpen(true); }}
          onBlankSheet={handleCreateBlankSheet}
          onVectorize={() => { setNewTabModalOpen(false); setVectorizeOpen(true); }}
          onImageTool={(modo) => { setNewTabModalOpen(false); setImageToolOpen(modo); }}
          onStickerPdf={() => stickerPdfInputRef.current?.click()}
          onAutoPack={() => newTabAutoPickerRef.current?.click()}
          onCountPack={() => newTabCountPickerRef.current?.click()}
          onMultiSize={() => { setNewTabModalOpen(false); setMultiSizeOpen(true); }}
          onPhotoSize={() => newTabPhotoSizePickerRef.current?.click()}
          onUploadPdf={() => blankPdfInputRef.current?.click()}
          onOpenJobsList={() => setJobsListOpen(true)}
          onImportDobble={() => { setNewTabModalOpen(false); handleImportDobble(); }}
          onCreateRotulos={(init) => { setNewTabModalOpen(false); setRotulosPlanchaInit(init); setRotulosPlanchaOpen(true); }}
        />

        <DobblePoseModal
          open={!!dobblePose}
          receta={dobblePose?.receta}
          templates={templates}
          busy={dobbleBusy}
          onPickTemplate={handlePosePickTemplate}
          onCreateTemplate={handlePoseCreateTemplate}
          onCreateCombo={handlePoseCreateCombo}
          onClose={() => setDobblePose(null)}
        />

        <DobbleComboModal
          open={dobbleComboOpen}
          templates={templates}
          busy={dobbleBusy}
          onConfirm={handleCreateCombo}
          onCancel={() => { setDobbleComboOpen(false); setComboForReceta(null); }}
        />

        <input
          ref={newTabAutoPickerRef}
          type="file"
          accept="image/jpeg,image/png,image/jpg,image/heic,image/heif,.heic,.heif,application/pdf,.pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            if (files.length > 0) handleStartAutoPack(files);
          }}
        />
        <input
          ref={newTabCountPickerRef}
          type="file"
          accept="image/jpeg,image/png,image/jpg,image/heic,image/heif,.heic,.heif,application/pdf,.pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            if (files.length > 0) handleStartCountPack(files);
          }}
        />
        <input
          ref={newTabPhotoSizePickerRef}
          type="file"
          accept="image/jpeg,image/png,image/jpg,image/heic,image/heif,.heic,.heif"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            if (files.length > 0) handleStartPhotoSize(files);
          }}
        />

        <input
          ref={stickerPdfInputRef}
          type="file"
          name="pdfStickers"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) handlePickStickerPdf(file);
          }}
        />
        <StickerPdfModal
          open={!!stickerPdf}
          source={stickerPdf}
          presets={paperPresetList}
          onConfirm={handleConfirmStickerPdf}
          onCancel={() => setStickerPdf(null)}
        />

        <input
          ref={blankPdfInputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) handleUploadPdf(file);
          }}
        />

        {(() => {
          const croppingImage = croppingImageId
            ? layout.imageMap.get(croppingImageId)
            : null;
          if (!croppingImage) return null;
          return (
            <ImageCropModal
              open
              image={croppingImage}
              sheetImages={layout.images}
              samePdfImages={croppingImage.pdfGroup
                ? layout.images.filter((i) => i.pdfGroup === croppingImage.pdfGroup && i.pdfRole === croppingImage.pdfRole)
                : []}
              // Dónde va cada imagen en la hoja (tamaño del casillero y encuadre):
              // el recorte por contorno mide con eso su borde en milímetros. Si la
              // imagen todavía no está puesta, se toma el primer casillero.
              getPlacement={(id) => {
                if (!selected) return null;
                let face = 'front';
                let idx = (layout.assignmentsFront || []).findIndex((x) => x === id);
                if (idx < 0) { idx = (layout.assignmentsBack || []).findIndex((x) => x === id); face = 'back'; }
                const cell = idx >= 0 ? cellForFlatIndex(selected, idx, face) : (selected.celdas?.[0] ?? null);
                if (!cell || !(cell.w > 0) || !(cell.h > 0)) return null;
                const img = layout.imageMap.get(id);
                const borde = Math.max(0, Number(img?.frame?.whiteBorderMm ?? selected.cellWhiteBorderMm) || 0);
                let wMm = Math.max(1, cell.w - 2 * borde);
                let hMm = Math.max(1, cell.h - 2 * borde);
                if (img && cellNeedsRotation(cell, img, hasMixedOrientations(selected))) [wMm, hMm] = [hMm, wMm];
                return { wMm, hMm, fit: img?.fitOverride ?? layoutFitMode };
              }}
              onApply={(updates) => layout.updateImage(croppingImageId, updates)}
              onApplyAll={(entries) => {
                layout.updateImages(entries);
                setToast({
                  kind: 'success',
                  text: `Recorte aplicado a ${entries.length} ${entries.length === 1 ? 'imagen' : 'imágenes'}. (Ctrl+Z para deshacer)`,
                });
              }}
              onClose={() => setCroppingImageId(null)}
            />
          );
        })()}

        {(() => {
          const editingImage = editingImageId
            ? layout.imageMap.get(editingImageId)
            : null;
          if (!editingImage) return null;
          // Casillero REAL donde cae la imagen (clave en medidas múltiples: cada
          // celda tiene tamaño distinto). Si se abrió desde una celda del canvas,
          // usamos ese índice (cara visible); si se abrió desde el panel, buscamos
          // la primera celda donde está asignada (frente y si no, dorso).
          let editingCell = null;
          if (selected) {
            let flatIdx = editingCellIdx;
            let faceUsed = viewingFace === 'back' ? 'back' : 'front';
            if (!Number.isInteger(flatIdx)) {
              const fIdx = (layout.assignmentsFront || []).findIndex((id) => id === editingImageId);
              if (fIdx >= 0) { flatIdx = fIdx; faceUsed = 'front'; }
              else {
                const bIdx = (layout.assignmentsBack || []).findIndex((id) => id === editingImageId);
                if (bIdx >= 0) { flatIdx = bIdx; faceUsed = 'back'; }
              }
            }
            if (Number.isInteger(flatIdx) && flatIdx >= 0) {
              editingCell = cellForFlatIndex(selected, flatIdx, faceUsed);
            }
          }
          return (
            <ImageEditorModal
              open
              image={editingImage}
              template={selected}
              cell={editingCell}
              sheetImages={layout.images}
              samePdfImages={editingImage.pdfGroup
                ? layout.images.filter((i) => i.pdfGroup === editingImage.pdfGroup && i.pdfRole === editingImage.pdfRole)
                : []}
              onSave={(updates) => layout.updateImage(editingImageId, updates)}
              onApplyAll={(entries) => {
                layout.updateImages(entries);
                setToast({
                  kind: 'success',
                  text: `Edición aplicada a ${entries.length} ${entries.length === 1 ? 'imagen' : 'imágenes'}. (Ctrl+Z para deshacer)`,
                });
              }}
              onClose={() => { setEditingImageId(null); setEditingCellIdx(null); }}
              onTemplateSafetyChange={(mm) => {
                // La zona segura se guarda en la plantilla de la PESTAÑA (viaja con
                // el trabajo y con "Guardar plantilla"). Antes solo se guardaba si
                // la plantilla no era de pestaña, y todas lo son: nunca se guardaba.
                if (!selected || !(mm >= 0)) return;
                if (Math.abs(safetyMm(selected) - mm) < 0.01) return;
                handlePatchActiveTemplate({ safetyMm: mm });
              }}
            />
          );
        })()}

        {toast && (
          <div
            role={toast.kind === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto fixed bottom-6 left-1/2 z-40 flex max-w-[80vw] -translate-x-1/2 items-start gap-3 rounded-lg border px-5 py-3 text-sm font-medium text-white shadow-2xl ring-1 ring-black/40 ${
              toast.kind === 'success'
                ? 'border-emerald-400 bg-emerald-700'
                : toast.kind === 'info'
                ? 'border-sky-400 bg-sky-700'
                : 'border-red-400 bg-red-700'
            }`}
          >
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                toast.kind === 'success'
                  ? 'bg-emerald-500'
                  : toast.kind === 'info'
                  ? 'bg-sky-500'
                  : 'bg-red-500'
              }`}
              aria-hidden
            >
              {toast.kind === 'success' ? '✓' : toast.kind === 'info' ? '…' : '!'}
            </span>
            <span className="whitespace-pre-wrap break-words">{toast.text}</span>
            {toast.path && (
              <button
                onClick={() => window.printlayout.shell.showItem(toast.path)}
                className="shrink-0 rounded border border-white/40 bg-white/10 px-2 py-0.5 text-xs hover:bg-white/20"
              >
                Mostrar en carpeta
              </button>
            )}
            <button
              onClick={() => setToast(null)}
              title="Cerrar"
              className="shrink-0 rounded p-0.5 text-white/70 hover:bg-white/20 hover:text-white"
            >
              ✕
            </button>
          </div>
        )}
      </div>

      <DragOverlay>
        {overlayImage ? (
          <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-md bg-white shadow-2xl ring-2 ring-accent-500">
            <img
              src={overlayImage.dataUrl}
              alt=""
              className="h-full w-full object-contain"
              draggable={false}
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
