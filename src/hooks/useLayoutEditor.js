import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  totalCells,
  cellsCountOnPage,
  fixedPageCount,
  backPairOrder,
} from '../lib/templates.js';
import { distributeEvenly } from '../lib/grid.js';
import { dbg } from '../lib/debugLog.js';
import { fitSheetsToMinPages } from '../lib/sheetPages.js';
import { registerPendingSave } from '../lib/pendingSaves.js';
import {
  decideAutosave,
  isValidDiskState,
  shouldRestoreFromMemory,
  workStateHasContent,
} from '../lib/workStateGuard.js';

// Limite del stack de undo/redo. 50 pasos cubre uso normal sin inflar memoria.
// Como las imagenes se referencian (no se copian), el costo extra real son
// unos KB por snapshot salvo edits de imagen (rotate/crop) que retienen
// el bitmap viejo mientras este en el historial.
const HISTORY_LIMIT = 50;

// Debounce del auto-save al disco. 800ms = el usuario termino su accion,
// ahora si vale la pena escribir. Mas corto = mas writes innecesarios.
const SAVE_DEBOUNCE_MS = 800;

// Soporta plantillas simple-faz (un assignments) y doble-faz (front/back).
// El estado interno SIEMPRE mantiene los dos arrays alineados (misma length);
// para simple-faz, assignmentsBack queda como espejo vacio que no se usa.
//
// Plantillas multi-page (template.pages presente): las celdas son distintas
// por hoja y el numero de hojas es FIJO. assignments tiene length = total
// celdas, sin paginacion automatica al pasarse.
//
// Plantillas legacy (template.celdas): las celdas son las mismas en todas
// las hojas, y las hojas crecen dinamicamente al cargar mas imagenes.
//
// La cara activa la decide quien consume el hook (App.jsx) via `face`.
//
// options.onHistoryTag(tag, 'undo' | 'redo'): algunas acciones dejan una "nota"
// en su paso del historial (ej. "Quitar hoja" anota el texto de la etiqueta que
// sacó). Al deshacer / rehacer ESE paso se avisa, para que quien lo hizo arregle
// lo que vive fuera del editor (el texto vive en la plantilla de la pestaña).
export function useLayoutEditor(template, face = 'front', options = {}) {
  const onHistoryTagRef = useRef(null);
  onHistoryTagRef.current = typeof options?.onHistoryTag === 'function' ? options.onHistoryTag : null;
  // Nota para el PRÓXIMO paso que entre al historial (la deja removePage).
  const pendingTagRef = useRef(null);
  const [images, setImages] = useState([]);
  const [assignmentsFront, setAssignmentsFront] = useState([]);
  const [assignmentsBack, setAssignmentsBack] = useState([]);
  const [selectedCell, setSelectedCell] = useState(null);
  // Piso de hojas para legacy: si el usuario pide N, hay al menos N hojas
  // (con celdas vacias rellenadas) aunque las imagenes carguen menos. Si
  // carga mas, el array sigue creciendo igual que antes.
  const [minPages, setMinPagesState] = useState(1);

  // Refs siempre al día con el estado del último render. applyMutation lee de
  // acá (no de closures) para no perder escrituras cuando corre en el mismo
  // batch que un loadFromJob/reset. Ver fix del dorso perdido al reabrir.
  const assignmentsFrontRef = useRef(assignmentsFront);
  const assignmentsBackRef = useRef(assignmentsBack);
  assignmentsFrontRef.current = assignmentsFront;
  assignmentsBackRef.current = assignmentsBack;

  const isMultiPage = fixedPageCount(template) !== null;
  // cellsPerPage tiene el significado legacy (cantidad por hoja, constante).
  // En multi-page no aplica directamente; usamos cellsCountOnPage(pageIdx).
  // Para legacy, equivale a totalCells.
  const cellsPerPage = isMultiPage ? 0 : (template ? totalCells(template) : 0);
  // Dorso propio de PDF con el posado espejado: qué casillero del dorso está
  // detrás de cada uno del frente (null = el mismo número). Ver backPairOrder.
  const backOrder = useMemo(() => backPairOrder(template), [template]);
  // Lugar del dorso de la tarjeta que ocupa el lugar `i` del frente.
  const backSlotFor = useCallback((i) => {
    if (!backOrder || cellsPerPage === 0) return i;
    const pagina = Math.floor(i / cellsPerPage);
    return pagina * cellsPerPage + (backOrder[i % cellsPerPage] ?? (i % cellsPerPage));
  }, [backOrder, cellsPerPage]);
  // total: en multi-page es la suma de celdas en todas las paginas; en legacy
  // es el largo del array que queremos inicializar (= celdas de 1 hoja).
  const totalCellsCount = template ? totalCells(template) : 0;

  // Persistencia en memoria: por cada plantilla guardamos su estado completo
  // (imagenes + asignaciones + minPages + historial de undo/redo). El Map
  // se mantiene live: cada accion actualiza la entrada de la plantilla
  // actual, asi al cambiar de plantilla simplemente leemos del Map. Sin
  // esto, cambiar de plantilla = perder el trabajo.
  const templateStatesRef = useRef(new Map());
  // Set de templateIds que tienen estado persistido en disco. Se carga al
  // mount y se mantiene sync con saves/deletes. Sirve para el indicador
  // de "tiene trabajo" en la sidebar de plantillas, incluso para plantillas
  // que todavia no abrimos en esta sesion.
  const diskTemplatesRef = useRef(new Set());
  // Lectura del disco por plantilla: templateId → { status, token }. status =
  // 'pending' (leyendo) | 'loaded' | 'failed' (ver lib/workStateGuard.js).
  // Mientras no esté 'loaded', lo que hay en memoria NO es el trabajo real y el
  // auto-guardado no puede borrarlo ni pisarlo (auditoría G4.3). token = qué
  // lectura es la vigente (una más nueva o un "Empezar de cero" la invalida).
  const diskLoadRef = useRef(new Map());
  const diskLoadSeqRef = useRef(0);
  // Sube cuando termina una lectura sin traer nada: re-dispara el auto-guardado
  // por si el usuario cargó trabajo mientras se leía (antes se salteó).
  const [diskLoadTick, setDiskLoadTick] = useState(0);
  // Timer del debounce de auto-save al disco.
  const saveTimerRef = useRef(null);
  // Guardado pendiente del debounce: { tplId, run }. Se ejecuta ya mismo si se
  // cambia a otra plantilla o se cierra la app antes de los 800 ms.
  const pendingSaveRef = useRef(null);

  // Undo/redo: stack de snapshots compartidos por referencia con el estado
  // actual. No copiamos las imagenes; cuando una imagen sale del historial
  // queda sin referencias y el GC la libera. Excluimos selectedCell de los
  // snapshots porque solo seleccionar una celda no es una accion "deshacible".
  const historyRef = useRef([]);
  const historyIndexRef = useRef(-1);
  const skipNextSnapshotRef = useRef(false);
  const lastTemplateIdRef = useRef(undefined);
  // historyTick fuerza re-render cuando cambia canUndo/canRedo o el set
  // de plantillas con trabajo persistido. El valor exacto no importa, solo
  // que cambie.
  const [historyTick, setHistoryTick] = useState(0);
  const bumpHistoryTick = useCallback(() => setHistoryTick((v) => v + 1), []);
  // mutationTick: incrementa SOLO cuando una accion real del usuario modifica
  // el estado (no incrementa en restore por cambio de plantilla, undo/redo,
  // ni en loadFromJob). App.jsx la usa para marcar el job como "dirty".
  const [mutationTick, setMutationTick] = useState(0);

  // Cambio de plantilla: restaura del Map o inicializa vacio. NO necesita
  // guardar la saliente porque el snapshot effect ya mantiene el Map al dia
  // en cada accion. Solo dispara cuando cambia el id.
  // useLayoutEffect (no useEffect) para que el state se aplique ANTES del
  // paint — sino al switchear de tab se ve un frame con el state viejo del
  // editor + el template nuevo, lo que provoca un "flash" feo.
  useLayoutEffect(() => {
    const newTplId = template?.id ?? null;
    if (lastTemplateIdRef.current === newTplId) return;

    dbg(`[layout] template change ${lastTemplateIdRef.current ?? 'null'} → ${newTplId ?? 'null'} | curImages=${images.length} mapHas=${!!templateStatesRef.current.get(newTplId)}`);
    lastTemplateIdRef.current = newTplId;
    // El proximo fire del snapshot effect no debe pushear al historial
    // (el cambio de state es restore, no accion del usuario). Pero igual
    // refrescara el Map.
    skipNextSnapshotRef.current = true;

    if (newTplId === null) {
      setImages([]);
      setAssignmentsFront([]);
      setAssignmentsBack([]);
      setMinPagesState(1);
      setSelectedCell(null);
      historyRef.current = [];
      historyIndexRef.current = -1;
      bumpHistoryTick();
      return;
    }

    const saved = templateStatesRef.current.get(newTplId);
    // Si la lectura del disco había fallado y en memoria quedó el vacío "de
    // paso", no se restaura ese vacío: se vuelve a intentar leer (abajo).
    if (shouldRestoreFromMemory({ inMemory: saved, loadStatus: diskLoadRef.current.get(newTplId)?.status })) {
      dbg(`[layout] RESTORE Map[${newTplId}] → images=${saved.images.length} front=${saved.assignmentsFront.length} (front!=null=${saved.assignmentsFront.filter((x) => x != null).length})`);
      setImages(saved.images);
      setAssignmentsFront(saved.assignmentsFront);
      setAssignmentsBack(saved.assignmentsBack);
      setMinPagesState(saved.minPages);
      setSelectedCell(null);
      historyRef.current = saved.history;
      historyIndexRef.current = saved.historyIndex;
      bumpHistoryTick();
      return undefined;
    }

    // No hay estado en memoria: init vacio SYNC y luego intentamos cargar
    // del disco ASYNC. Si la plantilla tiene work guardado, lo aplicamos.
    const emptyFront = totalCellsCount > 0 ? Array(totalCellsCount).fill(null) : [];
    const emptyBack = totalCellsCount > 0 ? Array(totalCellsCount).fill(null) : [];
    setImages([]);
    setAssignmentsFront(emptyFront);
    setAssignmentsBack(emptyBack);
    setMinPagesState(1);
    setSelectedCell(null);
    historyRef.current = [{
      images: [],
      assignmentsFront: emptyFront,
      assignmentsBack: emptyBack,
      minPages: 1,
    }];
    historyIndexRef.current = 0;
    bumpHistoryTick();

    // Async load del disco. Si encuentra estado lo aplicamos como nuevo
    // snapshot inicial: en pantalla si seguimos en esta plantilla, o en el Map
    // si ya se cambió a otra (antes se descartaba y al volver quedaba el vacío
    // de paso, que el auto-guardado tomaba por "lo vaciaron" y BORRABA el
    // trabajo del disco: auditoría G4.3).
    const api = typeof window !== 'undefined' ? window.printlayout?.workStates : null;
    if (api?.load) {
      // Mientras se lee del disco, el estado en pantalla está vacío "de paso":
      // el auto-guardado NO lo guarda ni borra el archivo hasta que termine.
      const token = ++diskLoadSeqRef.current;
      diskLoadRef.current.set(newTplId, { status: 'pending', token });
      const vigente = () => diskLoadRef.current.get(newTplId)?.token === token;
      const marcar = (status) => diskLoadRef.current.set(newTplId, { status, token });
      api.load(newTplId).then((disk) => {
        if (!vigente()) return; // otra lectura más nueva, o "Empezar de cero"
        // Algo que no tiene forma de trabajo NO es "no hay nada": se trata
        // como lectura fallida (no se borra ni se pisa sin apartarlo).
        if (disk && !isValidDiskState(disk)) {
          console.warn(`[work-states] ${newTplId}: lo guardado no tiene la forma esperada`);
          marcar('failed');
          if (lastTemplateIdRef.current === newTplId) setDiskLoadTick((t) => t + 1);
          return;
        }
        marcar('loaded');
        if (!disk) {
          // No había nada: si mientras tanto se cargó trabajo, guardarlo ahora.
          if (lastTemplateIdRef.current === newTplId) setDiskLoadTick((t) => t + 1);
          return;
        }
        const snap = {
          images: disk.images,
          assignmentsFront: disk.assignmentsFront,
          assignmentsBack: disk.assignmentsBack || [],
          minPages: disk.minPages ?? 1,
        };
        if (lastTemplateIdRef.current !== newTplId) {
          dbg(`[layout] disk-load → Map (pestaña no activa) tpl=${newTplId} images=${snap.images.length}`);
          templateStatesRef.current.set(newTplId, { ...snap, history: [snap], historyIndex: 0 });
          bumpHistoryTick();
          return;
        }
        dbg(`[layout] disk-load aplica → tpl=${newTplId} images=${disk.images.length} front=${disk.assignmentsFront.filter((x) => x != null).length}`);
        skipNextSnapshotRef.current = true;
        setImages(snap.images);
        setAssignmentsFront(snap.assignmentsFront);
        setAssignmentsBack(snap.assignmentsBack);
        setMinPagesState(snap.minPages);
        historyRef.current = [snap];
        historyIndexRef.current = 0;
        bumpHistoryTick();
      }).catch((err) => {
        if (!vigente()) return;
        marcar('failed');
        console.warn('[work-states] load fallo:', err);
        if (lastTemplateIdRef.current === newTplId) setDiskLoadTick((t) => t + 1);
      });
    }
    return undefined;
  }, [template?.id, totalCellsCount, bumpHistoryTick]);

  // Mount: cargar lista de plantillas con trabajo persistido en disco.
  // Asi la sidebar puede mostrar el indicador para plantillas que aun no
  // abrimos en esta sesion.
  useEffect(() => {
    const api = typeof window !== 'undefined' ? window.printlayout?.workStates : null;
    if (!api?.list) return undefined;
    let cancelled = false;
    api.list().then((ids) => {
      if (cancelled) return;
      diskTemplatesRef.current = new Set(ids || []);
      bumpHistoryTick();
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [bumpHistoryTick]);

  // Auto-save debounced al disco cuando cambia el estado de la plantilla
  // actual. Solo guardamos {images, assignments, minPages}, no el historial
  // (transient). Cancelamos el timer anterior en cada cambio: solo el
  // ultimo cambio dispara el write.
  useEffect(() => {
    if (!lastTemplateIdRef.current) return undefined;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const tplId = lastTemplateIdRef.current;
    // Si quedó pendiente el guardado de OTRA plantilla (se cambió de pestaña
    // antes de los 800 ms), se hace ya: antes el timer se pisaba y ese último
    // cambio quedaba solo en memoria.
    const anterior = pendingSaveRef.current;
    pendingSaveRef.current = null;
    if (anterior && anterior.tplId !== tplId) anterior.run();
    // Capturamos snapshot del state actual para el closure.
    const payload = {
      images,
      assignmentsFront,
      assignmentsBack,
      minPages,
    };
    const run = () => {
      const api = typeof window !== 'undefined' ? window.printlayout?.workStates : null;
      if (!api?.save) return;
      // Si el estado esta totalmente vacio, no creamos archivo (mantenemos
      // la sidebar limpia). resetCurrentTemplateWork hace el delete explicito.
      // Mientras la lectura del disco no terminó bien, NO se borra ni se pisa
      // (ver decideAutosave en lib/workStateGuard.js).
      const accion = decideAutosave({
        loadStatus: diskLoadRef.current.get(tplId)?.status,
        hasContent: workStateHasContent(payload),
        onDisk: diskTemplatesRef.current.has(tplId),
      });
      if (accion === 'skip') return;
      if (accion === 'delete') {
        dbg(`[ws] DELETE ${tplId} (estado vacío) ← ¡OJO borra trabajo en disco!`);
        api.delete(tplId).catch(() => {});
        diskTemplatesRef.current.delete(tplId);
        bumpHistoryTick();
        return;
      }
      dbg(`[ws] save ${tplId} images=${payload.images.length} front=${payload.assignmentsFront.filter((x) => x != null).length} minPages=${payload.minPages}`);
      return api.save(tplId, payload).then(() => {
        if (!diskTemplatesRef.current.has(tplId)) {
          diskTemplatesRef.current.add(tplId);
          bumpHistoryTick();
        }
      }).catch((err) => console.warn('[work-states] save fallo:', err));
    };
    const pendiente = { tplId, run };
    pendingSaveRef.current = pendiente;
    saveTimerRef.current = setTimeout(() => {
      if (pendingSaveRef.current === pendiente) pendingSaveRef.current = null;
      saveTimerRef.current = null;
      run();
    }, SAVE_DEBOUNCE_MS);
    return undefined; // intentionally NO cancel: dejar fire al desmontar
  }, [images, assignmentsFront, assignmentsBack, minPages, diskLoadTick, bumpHistoryTick]);

  // Al cerrar la app (Salir / instalar update) el renderer se descarga y el
  // timer de 800 ms no llega a correr: el último cambio se guarda en el
  // momento. NO se cancela el cierre (no se toca returnValue). También lo puede
  // pedir el proceso principal antes de cerrar (ver lib/pendingSaves.js).
  useEffect(() => {
    if (typeof window === 'undefined' || !window) return undefined;
    const alCerrar = () => {
      const p = pendingSaveRef.current;
      if (!p) return undefined;
      pendingSaveRef.current = null;
      if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
      return p.run();
    };
    const quitar = registerPendingSave(alCerrar);
    window.addEventListener?.('beforeunload', alCerrar);
    return () => { quitar(); window.removeEventListener?.('beforeunload', alCerrar); };
  }, []);

  // Snapshot effect: empuja al historial cuando cambia el estado por accion
  // del usuario, y SIEMPRE refresca el Map persistente con el estado actual
  // (incluso despues de undo/redo). Asi el Map nunca queda stale.
  useEffect(() => {
    const wasSkip = skipNextSnapshotRef.current;
    skipNextSnapshotRef.current = false;

    const tag = pendingTagRef.current;
    pendingTagRef.current = null;
    if (!wasSkip) {
      const snapshot = { images, assignmentsFront, assignmentsBack, minPages };
      if (tag) snapshot.tag = tag;
      const truncated = historyRef.current.slice(0, historyIndexRef.current + 1);
      truncated.push(snapshot);
      if (truncated.length > HISTORY_LIMIT) {
        truncated.shift();
      }
      historyRef.current = truncated;
      historyIndexRef.current = truncated.length - 1;
      setMutationTick((t) => t + 1);
    }

    // Actualizar Map persistente con estado actual.
    if (lastTemplateIdRef.current) {
      templateStatesRef.current.set(lastTemplateIdRef.current, {
        images,
        assignmentsFront,
        assignmentsBack,
        minPages,
        history: historyRef.current,
        historyIndex: historyIndexRef.current,
      });
    }

    bumpHistoryTick();
  }, [images, assignmentsFront, assignmentsBack, minPages, bumpHistoryTick]);

  const undo = useCallback(() => {
    if (historyIndexRef.current <= 0) return;
    const deshecho = historyRef.current[historyIndexRef.current];
    historyIndexRef.current -= 1;
    const snap = historyRef.current[historyIndexRef.current];
    skipNextSnapshotRef.current = true;
    setImages(snap.images);
    setAssignmentsFront(snap.assignmentsFront);
    setAssignmentsBack(snap.assignmentsBack);
    setMinPagesState(snap.minPages);
    setSelectedCell(null);
    bumpHistoryTick();
    if (deshecho?.tag) onHistoryTagRef.current?.(deshecho.tag, 'undo');
  }, [bumpHistoryTick]);

  const redo = useCallback(() => {
    if (historyIndexRef.current >= historyRef.current.length - 1) return;
    historyIndexRef.current += 1;
    const snap = historyRef.current[historyIndexRef.current];
    skipNextSnapshotRef.current = true;
    setImages(snap.images);
    setAssignmentsFront(snap.assignmentsFront);
    setAssignmentsBack(snap.assignmentsBack);
    setMinPagesState(snap.minPages);
    setSelectedCell(null);
    bumpHistoryTick();
    if (snap?.tag) onHistoryTagRef.current?.(snap.tag, 'redo');
  }, [bumpHistoryTick]);

  // Limpia el trabajo de la plantilla actual: vuelve a estado vacio, borra
  // historial, borra la entrada del Map en memoria y el archivo del disco.
  // La proxima vez que entres a esta plantilla arranca desde cero. Usado
  // por el boton "Empezar de cero".
  const resetCurrentTemplateWork = useCallback(() => {
    const tplId = lastTemplateIdRef.current;
    if (tplId) {
      templateStatesRef.current.delete(tplId);
      const api = typeof window !== 'undefined' ? window.printlayout?.workStates : null;
      if (api?.delete) {
        api.delete(tplId).catch(() => {});
      }
      diskTemplatesRef.current.delete(tplId);
      // Una lectura del disco en curso ya no vale (traería lo que se acaba de
      // borrar); desde acá la plantilla cuenta como leída y vacía.
      diskLoadRef.current.set(tplId, { status: 'loaded', token: ++diskLoadSeqRef.current });
    }
    // Cancelar cualquier save pendiente del debounce — sino podria re-crear
    // el archivo justo despues del delete.
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    pendingSaveRef.current = null;
    const emptyFront = totalCellsCount > 0 ? Array(totalCellsCount).fill(null) : [];
    const emptyBack = totalCellsCount > 0 ? Array(totalCellsCount).fill(null) : [];
    skipNextSnapshotRef.current = true;
    setImages([]);
    setAssignmentsFront(emptyFront);
    setAssignmentsBack(emptyBack);
    setMinPagesState(1);
    setSelectedCell(null);
    historyRef.current = [{
      images: [],
      assignmentsFront: emptyFront,
      assignmentsBack: emptyBack,
      minPages: 1,
    }];
    historyIndexRef.current = 0;
    bumpHistoryTick();
  }, [totalCellsCount, bumpHistoryTick]);

  // El trabajo de CUALQUIER plantilla abierta (la de la pantalla o la de otra
  // pestaña), para guardar una pestaña que no es la activa. null = esa
  // plantilla no se abrió en esta sesión (hay que leerla del disco).
  const workOf = useCallback((tplId) => {
    if (!tplId) return null;
    // Todavía se está leyendo del disco (o la lectura falló): lo que hay en
    // memoria está vacío "de paso", no es el trabajo → que lo lea del disco.
    const st = diskLoadRef.current.get(tplId)?.status;
    if (st === 'pending' || st === 'failed') return null;
    if (tplId === lastTemplateIdRef.current) {
      return { images, assignmentsFront, assignmentsBack, minPages };
    }
    const s = templateStatesRef.current.get(tplId);
    return s ? {
      images: s.images, assignmentsFront: s.assignmentsFront, assignmentsBack: s.assignmentsBack, minPages: s.minPages,
    } : null;
  }, [images, assignmentsFront, assignmentsBack, minPages]);

  const canUndo = historyIndexRef.current > 0;
  const canRedo = historyIndexRef.current < historyRef.current.length - 1;
  // Set de ids de plantillas con trabajo (in-memory + disco). historyTick
  // cambia en cada accion / cambio de plantilla / load del disco, asi que
  // se recomputa.
  const templatesWithWork = useMemo(() => {
    const ids = new Set(diskTemplatesRef.current);
    for (const [id, state] of templateStatesRef.current) {
      // Consideramos "con trabajo" si tiene imagenes cargadas o alguna celda
      // asignada. Estado vacio recien inicializado no cuenta.
      const hasImages = state.images?.length > 0;
      const hasAssignments =
        state.assignmentsFront?.some((x) => x !== null) ||
        state.assignmentsBack?.some((x) => x !== null);
      if (hasImages || hasAssignments) ids.add(id);
      else ids.delete(id); // por si tenia disco pero ahora la vaciaron
    }
    return ids;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyTick]);

  const isFront = face !== 'back';
  const assignments = isFront ? assignmentsFront : assignmentsBack;

  const pageCount = isMultiPage
    ? fixedPageCount(template)
    : (cellsPerPage > 0
      ? Math.max(minPages, Math.ceil(assignmentsFront.length / cellsPerPage))
      : 0);

  const imageMap = useMemo(() => {
    const m = new Map();
    for (const img of images) m.set(img.id, img);
    return m;
  }, [images]);

  // Piso de celdas en legacy: minPages hojas * cellsPerPage celdas por hoja.
  // En multi-page no aplica (total fijo).
  const minCellsFloor = isMultiPage
    ? 0
    : cellsPerPage * Math.max(1, minPages);

  // Garantiza que ambos arrays tengan la misma longitud. En modo multi-page,
  // la longitud es fija (totalCellsCount); en legacy se redondea a multiplo
  // de cellsPerPage y se respeta el piso de minPages.
  const matchLength = useCallback(
    (front, back, targetLen) => {
      let want;
      if (isMultiPage) {
        want = totalCellsCount;
      } else {
        want = Math.max(targetLen, cellsPerPage, minCellsFloor);
        // En legacy, la longitud debe ser multiplo de cellsPerPage: cada
        // "hoja" virtual ocupa cellsPerPage entradas. Si un caller pidio un
        // targetLen no alineado (p.ej. set en indice global > arr.length),
        // redondear arriba evita pageCount fraccional.
        if (cellsPerPage > 0 && want % cellsPerPage !== 0) {
          want = Math.ceil(want / cellsPerPage) * cellsPerPage;
        }
      }
      const padded = (arr) =>
        arr.length >= want
          ? arr.slice(0, Math.max(arr.length, want)) // multi-page: trunca extra
          : arr.concat(Array(want - arr.length).fill(null));
      return [padded(front), padded(back)];
    },
    [cellsPerPage, isMultiPage, totalCellsCount, minCellsFloor],
  );

  // Pure helpers que aplican una mutacion al array de la cara activa
  // y devuelven [front, back] compactados al final.
  const applyMutation = useCallback(
    (mutator) => {
      // Leemos AMBOS arrays de refs (al día con el último render) y seteamos los
      // dos DIRECTAMENTE. Antes el back se seteaba DENTRO del updater de
      // setAssignmentsFront: eso DIFERÍA la escritura del back al momento en que
      // React procesa la cola del front, que ocurre DESPUÉS de las escrituras
      // directas del mismo batch. Si un loadFromJob (reabrir un trabajo doble
      // faz) corría en ese batch, su setAssignmentsBack([cargado]) se pisaba con
      // el back diferido (stale/vacío) → el dorso se perdía al reabrir. El front
      // sobrevivía porque se leía en vivo desde el updater. Al setear ambos
      // directo, el orden de encolado respeta el orden de llamada y loadFromJob
      // (posterior) gana.
      const prevFront = assignmentsFrontRef.current;
      const prevBack = assignmentsBackRef.current;
      let nextFront = prevFront;
      let nextBack = prevBack;
      if (isFront) {
        nextFront = mutator([...prevFront]);
        [nextFront, nextBack] = matchLength(nextFront, prevBack, nextFront.length);
      } else {
        nextBack = mutator([...prevBack]);
        [nextFront, nextBack] = matchLength(prevFront, nextBack, nextBack.length);
      }
      // Compact trailing pages solo en modo legacy (las hojas son virtuales).
      // En multi-page la cantidad es fija — no se compacta. Nunca baja
      // del piso minCellsFloor (asegura las hojas pedidas a mano).
      if (!isMultiPage && cellsPerPage > 0) {
        const floor = Math.max(cellsPerPage, minCellsFloor);
        while (
          nextFront.length > floor &&
          nextFront.slice(-cellsPerPage).every((id) => id === null) &&
          nextBack.slice(-cellsPerPage).every((id) => id === null)
        ) {
          nextFront = nextFront.slice(0, nextFront.length - cellsPerPage);
          nextBack = nextBack.slice(0, nextBack.length - cellsPerPage);
        }
      }
      // Refs sincrónicos: si hay varias mutaciones en el mismo tick, la segunda
      // ve el resultado de la primera (encadenan sin render intermedio).
      assignmentsFrontRef.current = nextFront;
      assignmentsBackRef.current = nextBack;
      setAssignmentsFront(nextFront);
      setAssignmentsBack(nextBack);
    },
    [isFront, matchLength, cellsPerPage, isMultiPage, minCellsFloor],
  );

  // Reaccionar a cambios de minPages: dispara una pasada por matchLength +
  // compactacion para crecer/podar trailing pages segun el nuevo piso. Usamos
  // un ref a applyMutation para evitar que el effect se redispare por la
  // re-creacion del callback.
  const applyMutationRef = useRef(applyMutation);
  useEffect(() => { applyMutationRef.current = applyMutation; }, [applyMutation]);
  // Este effect existía para reaccionar cuando el USUARIO cambia "Hojas"
  // (minPages) en la MISMA pestaña. Ahora eso lo hace setMinPages en el mismo
  // paso (un solo paso de deshacer; ver lib/sheetPages.js): correrlo después
  // agregaba un SEGUNDO paso, cortaba el rehacer al deshacer un cambio de Hojas
  // y marcaba "sin guardar" un trabajo recién abierto con Hojas > 1 (M4.10b).
  // Queda solo para cuando cambian los casilleros por hoja en la MISMA pestaña.
  // Sus deps incluyen cellsPerPage, que
  // también cambia en un CAMBIO DE PESTAÑA. Si corría applyMutation en un
  // switch, leía `assignmentsFrontRef.current` — que va UN RENDER ATRÁS del
  // setAssignmentsFront que hizo el layoutEffect al montar el template nuevo, o
  // sea, todavía tiene las asignaciones de la pestaña SALIENTE — y las volcaba
  // (matchLength-eadas a múltiplo de cellsPerPage) en la pestaña ENTRANTE →
  // CONTAMINACIÓN CRUZADA de celdas entre pestañas (bug del posado que se
  // "borra" al abrir/cambiar de pestaña). Fix: correr applyMutation SOLO si el
  // template no cambió respecto de la última corrida (mismo tpl = fue un cambio
  // real de "Hojas", no un switch). En un switch, el layoutEffect ya dejó el
  // estado correcto — no hay que tocarlo.
  const minPagesEffectTplRef = useRef(null);
  useEffect(() => {
    const tpl = lastTemplateIdRef.current;
    const sameTemplate = minPagesEffectTplRef.current === tpl;
    minPagesEffectTplRef.current = tpl;
    if (isMultiPage || cellsPerPage === 0) return;
    if (!sameTemplate) return; // fue un switch de pestaña, no un cambio de casilleros
    applyMutationRef.current((arr) => arr);
  }, [isMultiPage, cellsPerPage]);

  // "Hojas": cambia el piso Y acomoda frente/dorso en el mismo paso (así queda
  // UN solo paso en el deshacer).
  const minPagesRef = useRef(minPages);
  minPagesRef.current = minPages;
  const setMinPages = useCallback((n) => {
    const v = Math.max(1, Math.floor(Number(n) || 1));
    if (v === minPagesRef.current) return;
    if (!isMultiPage && cellsPerPage > 0) {
      const [f, b] = fitSheetsToMinPages(assignmentsFrontRef.current, assignmentsBackRef.current, cellsPerPage, v);
      assignmentsFrontRef.current = f;
      assignmentsBackRef.current = b;
      setAssignmentsFront(f);
      setAssignmentsBack(b);
    }
    minPagesRef.current = v;
    setMinPagesState(v);
  }, [isMultiPage, cellsPerPage]);

  // Hojas enteras (solo grillas, donde todas las hojas tienen los mismos
  // casilleros). Las usa el "Texto en la etiqueta": cada hoja repite el mismo
  // posado y cambia solo lo escrito.
  //   duplicatePage(src) → agrega AL FINAL una copia del posado de la hoja `src`.
  //   removePage(idx)    → saca esa hoja; las siguientes suben un lugar.
  // Tocan frente y dorso juntos y dejan "Hojas" (minPages) en la cantidad nueva.
  const paginasParejas = useCallback(() => {
    const front = assignmentsFrontRef.current;
    const back = assignmentsBackRef.current;
    const pages = Math.max(1, minPages, Math.ceil(front.length / cellsPerPage), Math.ceil(back.length / cellsPerPage));
    const largo = pages * cellsPerPage;
    const pad = (arr) => (arr.length >= largo ? arr.slice(0, largo) : arr.concat(Array(largo - arr.length).fill(null)));
    return { pages, front: pad(front), back: pad(back) };
  }, [minPages, cellsPerPage]);

  const duplicatePage = useCallback((srcPage) => {
    if (isMultiPage || cellsPerPage === 0) return false;
    const { pages, front, back } = paginasParejas();
    const src = Math.max(0, Math.min(pages - 1, Math.floor(Number(srcPage) || 0)));
    const a = src * cellsPerPage;
    const nextFront = front.concat(front.slice(a, a + cellsPerPage));
    const nextBack = back.concat(back.slice(a, a + cellsPerPage));
    assignmentsFrontRef.current = nextFront;
    assignmentsBackRef.current = nextBack;
    setAssignmentsFront(nextFront);
    setAssignmentsBack(nextBack);
    setMinPagesState(pages + 1);
    return true;
  }, [isMultiPage, cellsPerPage, paginasParejas]);

  // `tag`: nota que viaja con este paso del historial (ver options.onHistoryTag).
  const removePage = useCallback((pageIdx, tag = null) => {
    if (isMultiPage || cellsPerPage === 0) return false;
    const { pages, front, back } = paginasParejas();
    const idx = Math.floor(Number(pageIdx));
    if (pages <= 1 || !(idx >= 0) || idx >= pages) return false;
    const a = idx * cellsPerPage;
    const nextFront = front.slice(0, a).concat(front.slice(a + cellsPerPage));
    const nextBack = back.slice(0, a).concat(back.slice(a + cellsPerPage));
    if (tag) pendingTagRef.current = tag;
    assignmentsFrontRef.current = nextFront;
    assignmentsBackRef.current = nextBack;
    setAssignmentsFront(nextFront);
    setAssignmentsBack(nextBack);
    setMinPagesState(pages - 1);
    return true;
  }, [isMultiPage, cellsPerPage, paginasParejas]);

  const addImages = useCallback(
    (newImages) => {
      if (newImages.length === 0) return;
      dbg(`[layout] addImages +${newImages.length} tpl=${lastTemplateIdRef.current ?? '-'} isMultiPage=${isMultiPage} cellsPerPage=${cellsPerPage} frontLen(antes)=${assignmentsFrontRef.current.length}`);
      // Modo multi-page: solo asigna en celdas vacias existentes, sin crecer.
      if (isMultiPage) {
        if (totalCellsCount === 0) return;
        setImages((prev) => [...prev, ...newImages]);
        applyMutation((arr) => {
          const next = arr.slice();
          for (const img of newImages) {
            const idx = next.findIndex((id) => id === null);
            if (idx === -1) break; // no hay mas celdas vacias
            next[idx] = img.id;
          }
          return next;
        });
        return;
      }
      if (cellsPerPage === 0) return;
      setImages((prev) => [...prev, ...newImages]);
      applyMutation((arr) => {
        let next = arr;
        for (const img of newImages) {
          let idx = next.findIndex((id) => id === null);
          if (idx === -1) {
            idx = next.length;
            next = next.concat(Array(cellsPerPage).fill(null));
          }
          next[idx] = img.id;
        }
        return next;
      });
    },
    [cellsPerPage, isMultiPage, totalCellsCount, applyMutation],
  );

  // Suma imagenes al "pool" SIN ponerlas en ningun casillero. Lo usa la HOJA EN
  // BLANCO: ahi no hay casilleros, cada imagen se ubica libremente (su lugar y
  // tamano viven en template.freeSheet.items).
  const addToPool = useCallback((newImages) => {
    if (!Array.isArray(newImages) || newImages.length === 0) return;
    setImages((prev) => [...prev, ...newImages]);
  }, []);

  // Carga imagenes y asigna celdas explicitamente segun un mapping
  // cellIndex -> imageIndex (indices dentro del array newImages).
  // Pensado para auto-pack: las celdas se computaron sabiendo que imagen
  // va en cada una, y queremos que ese orden se respete en una sola operacion.
  const loadImagesWithMapping = useCallback(
    (newImages, cellMapping) => {
      if (newImages.length === 0 || cellMapping.length === 0) return;
      if (totalCellsCount === 0) return;
      setImages((prev) => [...prev, ...newImages]);
      // Es el acomodo COMPLETO de una plantilla recién armada: los huecos quedan
      // VACÍOS. No se parte de lo que hay en memoria: en el render del cambio de
      // pestaña los refs todavía tienen las asignaciones de la pestaña anterior,
      // y sus fotos aparecían en los huecos (auditoría G4.2).
      let front = cellMapping.map((m) => newImages[m]?.id ?? null);
      let back = Array(front.length).fill(null);
      [front, back] = matchLength(front, back, front.length);
      assignmentsFrontRef.current = front;
      assignmentsBackRef.current = back;
      setAssignmentsFront(front);
      setAssignmentsBack(back);
    },
    [matchLength, totalCellsCount],
  );

  const addImageToCell = useCallback(
    (cellIdx, image) => {
      setImages((prev) => [...prev, image]);
      applyMutation((arr) => {
        arr[cellIdx] = image.id;
        return arr;
      });
    },
    [applyMutation],
  );

  const swapCells = useCallback(
    (a, b) => {
      if (a === b) return;
      applyMutation((arr) => {
        [arr[a], arr[b]] = [arr[b], arr[a]];
        return arr;
      });
    },
    [applyMutation],
  );

  const assignImageToCell = useCallback(
    (cellIdx, imageId) => {
      applyMutation((arr) => {
        arr[cellIdx] = imageId;
        return arr;
      });
    },
    [applyMutation],
  );

  // Llena las celdas de UNA hoja con la imagen indicada. pageIdx indica
  // que hoja (0 = primera). Si no se pasa, opera sobre la primera.
  const fillAllWith = useCallback(
    (imageId, pageIdx = 0) => {
      let start, count;
      if (isMultiPage) {
        if (!template) return;
        // Para multi-page, las celdas dependen de la cara activa.
        const cellFace = isFront ? 'front' : 'back';
        let offset = 0;
        for (let i = 0; i < pageIdx; i++) {
          offset += cellsCountOnPage(template, i, cellFace);
        }
        count = cellsCountOnPage(template, pageIdx, cellFace);
        start = offset;
        if (count === 0) return;
      } else {
        if (cellsPerPage === 0) return;
        start = pageIdx * cellsPerPage;
        count = cellsPerPage;
      }
      applyMutation((arr) => {
        const needed = start + count;
        let next = arr;
        // Solo en legacy se expanden mas paginas; en multi-page no aplica.
        while (!isMultiPage && next.length < needed) {
          next = next.concat(Array(cellsPerPage).fill(null));
        }
        for (let i = start; i < start + count && i < next.length; i++) {
          next[i] = imageId;
        }
        return next;
      });
    },
    [applyMutation, cellsPerPage, isMultiPage, template, isFront],
  );

  // Reparte equitativamente las imagenes cargadas entre las celdas de la pagina
  // indicada (default: primera) o de todas las hojas. Modos:
  //   'fill-empty'  -> solo asigna en celdas vacias del scope (preserva las ocupadas).
  //   'replace-all' -> sobreescribe todas las celdas del scope con el reparto.
  // scope:
  //   'page'        -> solo la pagina pageIdx.
  //   'all-pages'   -> todas las celdas de la cara actual (cruza hojas).
  // pageIdx fuera de rango con scope='page': no hace nada.
  const distributeImagesEvenly = useCallback(
    (mode = 'fill-empty', pageIdx = 0, scope = 'page') => {
      if (images.length === 0) return;
      const range = [];
      if (scope === 'all-pages') {
        for (let i = 0; i < assignments.length; i++) range.push(i);
      } else {
        let start, count;
        if (isMultiPage) {
          if (!template) return;
          const cellFace = isFront ? 'front' : 'back';
          let offset = 0;
          for (let i = 0; i < pageIdx; i++) {
            offset += cellsCountOnPage(template, i, cellFace);
          }
          count = cellsCountOnPage(template, pageIdx, cellFace);
          start = offset;
          if (count === 0) return;
        } else {
          if (cellsPerPage === 0) return;
          start = pageIdx * cellsPerPage;
          count = cellsPerPage;
        }
        const end = start + count;
        if (start >= assignments.length) return;
        for (let i = start; i < end && i < assignments.length; i++) range.push(i);
      }
      if (range.length === 0) return;

      const targetIndices =
        mode === 'replace-all'
          ? range
          : range.filter((i) => assignments[i] === null);
      if (targetIndices.length === 0) return;

      const imageIds = images.map((img) => img.id);
      const placement = distributeEvenly(targetIndices, imageIds);

      applyMutation((arr) => {
        for (const [cellIdx, imageId] of placement.entries()) {
          arr[cellIdx] = imageId;
        }
        return arr;
      });
    },
    [cellsPerPage, isMultiPage, template, isFront, images, assignments, applyMutation],
  );

  // Reparte por CANTIDAD por imagen: countsById es { imageId: cantidad }.
  // Arma una secuencia agrupada (imagen A repetida qA veces, luego B qB veces,
  // ...) en el orden de `images`, y la coloca desde la primera celda. En modo
  // legacy las hojas crecen solas para alojar todas las copias. Reemplaza el
  // contenido de la cara activa. Devuelve { totalCopies, pages } (estimado) o
  // null si no aplica.
  const applyImageQuantities = useCallback(
    (countsById) => {
      if (isMultiPage || cellsPerPage === 0 || images.length === 0) return null;
      const seq = [];
      for (const img of images) {
        const q = Math.max(0, Math.floor(Number(countsById?.[img.id]) || 0));
        for (let k = 0; k < q; k++) seq.push(img.id);
      }
      if (seq.length === 0) return null;
      applyMutation(() => seq.slice());
      return {
        totalCopies: seq.length,
        pages: Math.ceil(seq.length / cellsPerPage),
      };
    },
    [isMultiPage, cellsPerPage, images, applyMutation],
  );

  // Asigna imagenes YA cargadas a celdas segun un array flat
  // (cellFlatIdx -> imageId|null). Reemplaza el contenido de la cara ACTIVA sin
  // agregar imagenes ni cambiar la geometria. Pensado para plantillas de celdas
  // FIJAS (medidas multiples): "cantidad por foto por tamaño" arma el array y lo
  // aplica de una (1 solo snapshot → 1 Ctrl+Z revierte todo). Devuelve la
  // cantidad de celdas asignadas (no nulas), o null si no aplica.
  const assignCellsExplicit = useCallback(
    (flatArr) => {
      if (!Array.isArray(flatArr) || flatArr.length === 0) return null;
      applyMutation(() => flatArr.slice());
      setSelectedCell(null);
      return flatArr.filter((id) => id != null).length;
    },
    [applyMutation],
  );

  // Posa pares frente/dorso emparejados por indice. `cards` es una lista YA
  // expandida por cantidad: [{ front: imageObj|null, back: imageObj|null }, ...].
  // La tarjeta i ocupa la celda i del frente (front) y la celda i del dorso
  // (back). Como en una grilla doble faz celdasDorso[i] es el espejo de
  // celdas[i], el dorso de cada tarjeta cae detras de su frente al girar la
  // hoja. Reemplaza imagenes + ambas asignaciones (es un layout completo).
  // Permite pares incompletos (front o back en null => esa celda queda vacia).
  // Solo aplica en plantillas legacy doble faz. Devuelve { cards, pages } o null.
  const applyFrontBackPairs = useCallback(
    (cards) => {
      if (isMultiPage || cellsPerPage === 0) return null;
      if (!Array.isArray(cards) || cards.length === 0) return null;
      // Imagenes unicas usadas (frente + dorso), sin duplicar por id.
      const imgById = new Map();
      for (const c of cards) {
        if (c?.front) imgById.set(c.front.id, c.front);
        if (c?.back) imgById.set(c.back.id, c.back);
      }
      const newImages = [...imgById.values()];
      // Largo redondeado a multiplo de cellsPerPage (hojas completas).
      const want = Math.max(
        cellsPerPage,
        Math.ceil(cards.length / cellsPerPage) * cellsPerPage,
      );
      const front = Array(want).fill(null);
      const back = Array(want).fill(null);
      for (let i = 0; i < cards.length; i++) {
        front[i] = cards[i]?.front?.id ?? null;
        // El dorso va en el casillero que queda DETRÁS (con dorso propio de PDF
        // espejado no es el mismo número: auditoría M7.10).
        back[backSlotFor(i)] = cards[i]?.back?.id ?? null;
      }
      // Set directo de los 3 estados (React los batchea => un solo snapshot).
      // Sincronizamos los refs ANTES del setState para que un append/removeImage
      // en el mismo tick vea este resultado (no el estado un render atrás).
      assignmentsFrontRef.current = front;
      assignmentsBackRef.current = back;
      setImages(newImages);
      setAssignmentsFront(front);
      setAssignmentsBack(back);
      setSelectedCell(null);
      return { cards: cards.length, pages: Math.ceil(cards.length / cellsPerPage) };
    },
    [isMultiPage, cellsPerPage, backSlotFor],
  );

  // AGREGA al mazo ya posado (no reemplaza) APROVECHANDO EL ESPACIO LIBRE: toma
  // las tarjetas ya puestas (compactando los huecos) y les concatena las nuevas,
  // así el lote nuevo empieza a llenar las celdas que quedaron libres en la
  // última hoja (y recién después abre hojas nuevas). El editar/cortar por PDF
  // no depende de la hoja (se agrupa por pdfGroup de cada imagen). Con la hoja
  // vacía = igual que posar de cero. Devuelve dónde arrancó el lote (startPage).
  const appendFrontBackPairs = useCallback(
    (newCards) => {
      if (isMultiPage || cellsPerPage === 0) return null;
      if (!Array.isArray(newCards) || newCards.length === 0) return null;
      const imgMap = new Map(images.map((i) => [i.id, i]));
      const f = assignmentsFrontRef.current || [];
      const b = assignmentsBackRef.current || [];
      const len = Math.max(f.length, b.length);
      const existing = [];
      for (let i = 0; i < len; i++) {
        const fi = f[i] ?? null;
        const bi = b[backSlotFor(i)] ?? null;
        if (fi == null && bi == null) continue; // saca huecos (compacta)
        existing.push({ front: fi ? imgMap.get(fi) : null, back: bi ? imgMap.get(bi) : null });
      }
      const startIndex = existing.length; // 1ª celda del lote nuevo
      const res = applyFrontBackPairs([...existing, ...newCards]);
      if (!res) return null;
      return {
        cards: newCards.length,
        startPage: Math.floor(startIndex / cellsPerPage),
        totalPages: res.pages,
        totalCards: res.cards,
      };
    },
    [isMultiPage, cellsPerPage, images, applyFrontBackPairs, backSlotFor],
  );

  const clearCell = useCallback(
    (cellIdx) => {
      applyMutation((arr) => {
        arr[cellIdx] = null;
        return arr;
      });
    },
    [applyMutation],
  );

  const removeImage = useCallback(
    (imageId) => {
      setImages((prev) => prev.filter((i) => i.id !== imageId));
      // Limpiar la imagen en AMBAS caras y compactar (solo legacy). MISMO patrón
      // que applyMutation (evita el bug del "dorso perdido"): leemos de los refs
      // (estado en vivo) y seteamos frente Y dorso DIRECTO —no el dorso dentro del
      // updater del frente, que difería la escritura y podía pisar un loadFromJob
      // del mismo tick— sincronizando además los refs para encadenar mutaciones.
      const prevF = assignmentsFrontRef.current;
      const prevB = assignmentsBackRef.current;
      let nf = prevF.map((id) => (id === imageId ? null : id));
      let nb = prevB.map((id) => (id === imageId ? null : id));
      [nf, nb] = matchLength(nf, nb, nf.length);
      if (!isMultiPage && cellsPerPage > 0) {
        const floor = Math.max(cellsPerPage, minCellsFloor);
        while (
          nf.length > floor &&
          nf.slice(-cellsPerPage).every((id) => id === null) &&
          nb.slice(-cellsPerPage).every((id) => id === null)
        ) {
          nf = nf.slice(0, nf.length - cellsPerPage);
          nb = nb.slice(0, nb.length - cellsPerPage);
        }
      }
      assignmentsFrontRef.current = nf;
      assignmentsBackRef.current = nb;
      setAssignmentsFront(nf);
      setAssignmentsBack(nb);
    },
    [matchLength, cellsPerPage, isMultiPage, minCellsFloor],
  );

  const updateImage = useCallback((imageId, updates) => {
    setImages((prev) =>
      prev.map((img) => (img.id === imageId ? { ...img, ...updates } : img)),
    );
  }, []);

  // Aplica varios cambios de imagen en UNA sola operacion (un solo setState ->
  // un solo snapshot de historial, asi "deshacer" revierte todo el lote de una).
  // entries: [{ id, updates }]. Se usa para "aplicar la misma edicion a todas".
  const updateImages = useCallback((entries) => {
    if (!Array.isArray(entries) || entries.length === 0) return;
    const byId = new Map(entries.filter((e) => e && e.id).map((e) => [e.id, e.updates || {}]));
    if (byId.size === 0) return;
    setImages((prev) =>
      prev.map((img) => (byId.has(img.id) ? { ...img, ...byId.get(img.id) } : img)),
    );
  }, []);

  // Carga el estado completo desde un job guardado. Sobreescribe images +
  // assignments + minPages directamente, resetea el historial al snapshot
  // cargado, y marca skipNextSnapshot para que NO se cuente como accion
  // del usuario (no marca dirty). El template ya debe estar montado antes
  // de llamar este metodo — el caller espera al cambio de selectedId via
  // pendingJobLoad effect.
  const loadFromJob = useCallback(({
    images: jobImages,
    assignmentsFront: jobFront,
    assignmentsBack: jobBack,
    minPages: jobMinPages,
  } = {}) => {
    const safeImages = Array.isArray(jobImages) ? jobImages : [];
    let safeFront = Array.isArray(jobFront) ? jobFront : [];
    let safeBack = Array.isArray(jobBack) ? jobBack : [];
    const safeMin = Math.max(1, Math.floor(Number(jobMinPages) || 1));
    // Con "Hojas" > 1 las hojas pedidas entran ya armadas (vacías si hace falta).
    // Antes las completaba un paso aparte que contaba como cambio del usuario:
    // el trabajo quedaba "sin guardar" apenas se abría (M4.10b). Solo se agrega,
    // no se saca nada.
    if (safeMin > 1 && !isMultiPage && cellsPerPage > 0) {
      [safeFront, safeBack] = fitSheetsToMinPages(safeFront, safeBack, cellsPerPage, safeMin, { compact: false });
    }
    dbg(`[layout] loadFromJob → tpl=${lastTemplateIdRef.current ?? '-'} images=${safeImages.length} front=${safeFront.filter((x) => x != null).length}`);
    skipNextSnapshotRef.current = true;
    setImages(safeImages);
    setAssignmentsFront(safeFront);
    setAssignmentsBack(safeBack);
    setMinPagesState(safeMin);
    setSelectedCell(null);
    historyRef.current = [{
      images: safeImages,
      assignmentsFront: safeFront,
      assignmentsBack: safeBack,
      minPages: safeMin,
    }];
    historyIndexRef.current = 0;
    bumpHistoryTick();
  }, [bumpHistoryTick, isMultiPage, cellsPerPage]);

  // ¿La plantilla `tplId` es la que el editor tiene en pantalla AHORA? Lo que
  // tarda (leer archivos, girar fotos) pregunta esto antes de poner lo cargado:
  // si mientras tanto se cambió de pestaña, las imágenes caían en la otra
  // (auditoría M9.7 / M6.2 / M4.5).
  const isCurrentTemplate = useCallback((tplId) => !!tplId && tplId === lastTemplateIdRef.current, []);

  const clearAll = useCallback(() => {
    setImages([]);
    const size = isMultiPage
      ? totalCellsCount
      : Math.max(cellsPerPage, minCellsFloor);
    const empty = size > 0 ? Array(size).fill(null) : [];
    setAssignmentsFront(empty);
    setAssignmentsBack([...empty]);
    setSelectedCell(null);
  }, [cellsPerPage, isMultiPage, totalCellsCount, minCellsFloor]);

  return {
    images,
    imageMap,
    assignments,
    assignmentsFront,
    assignmentsBack,
    selectedCell,
    setSelectedCell,
    cellsPerPage,
    totalCellsCount,
    pageCount,
    minPages,
    setMinPages,
    duplicatePage,
    removePage,
    addImages,
    addToPool,
    loadImagesWithMapping,
    addImageToCell,
    assignImageToCell,
    fillAllWith,
    distributeImagesEvenly,
    applyImageQuantities,
    assignCellsExplicit,
    applyFrontBackPairs,
    appendFrontBackPairs,
    swapCells,
    clearCell,
    removeImage,
    updateImage,
    updateImages,
    clearAll,
    undo,
    redo,
    canUndo,
    canRedo,
    resetCurrentTemplateWork,
    templatesWithWork,
    workOf,
    isCurrentTemplate,
    mutationTick,
    loadFromJob,
  };
}
