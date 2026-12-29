// Modal propio de impresion. El usuario elige impresora + copias; el helper
// nativo (PrintHelper.exe) imprime silent (SHOW_DIALOG=0) usando los defaults
// del driver para esa impresora. Para configurar paper/calidad/duplex/etc.
// hay un boton aparte "Configurar impresora" que abre Preferencias del
// driver via rundll32 printui.dll — esos cambios SI quedan como default del
// sistema para esa impresora (es lo que el usuario quiere — configurar una
// sola vez por impresora).
import { useEffect, useMemo, useRef, useState } from 'react';

import {
  pagesToPrintFor, rememberedPageChoice, pageChoiceToSave, loadPageChoice, savePageChoice,
} from '../lib/printPages.js';
import { medida, papelMasChico, textoDelCorte } from '../lib/papelDriver.js';

const LS_LAST_PRINTER = 'printlayout.lastPrinter';
// Orden de las copias que se usó la última vez en esta PC ('juegos' | 'hoja').
const LS_COPY_ORDER = 'printlayout.print.ordenCopias';


export default function PrintModal({
  open,
  faceLabel,
  totalPages = 1,
  currentPage = 0,
  showCutMarksOption = false,
  colorRefreshTick = 0,
  showRegistrationCross = false,
  showBackOffset = false,
  backOffsetXmm = 0,
  backOffsetYmm = 0,
  onBackOffsetChange,
  // Impresora preseleccionada (la usa el asistente de calibración, que ya sabe
  // a cuál va cada carta). Si no viene, se usa la última / la predeterminada.
  initialPrinter = '',
  title,
  // La carta de calibración se manda SIN corregir: el cartel verde de
  // "corrección activa" sería mentira, así que se reemplaza por el aviso real.
  noColorCorrection = false,
  // Avisar en ámbar si el driver tiene la gestión de color encendida (calibración).
  warnDriverColor = false,
  // La calibración imprime a una impresora puntual: que eso no cambie cuál queda
  // elegida la próxima vez que se imprima un trabajo normal.
  rememberPrinter = true,
  // Identifica el trabajo (la pestaña): un "Rango" solo se recuerda para el
  // mismo trabajo. "Todas" / "Actual" se recuerdan para cualquiera.
  jobKey = null,
  // Hoja del trabajo en mm ({ w, h }): avisa si el papel del driver es más chico.
  sheetMm = null,
  onConfirm,
  onCancel,
}) {
  const [printers, setPrinters] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [deviceName, setDeviceName] = useState('');
  const [copies, setCopies] = useState(1);
  // true = juegos completos (1, 2, 3 … y otra vez); false = hoja por hoja.
  const [collate, setCollate] = useState(true);
  const [openingConfig, setOpeningConfig] = useState(false);
  const [hasCustomPrefs, setHasCustomPrefs] = useState(false);
  const [pageMode, setPageMode] = useState('all'); // 'all' | 'current' | 'range'
  const [rangeText, setRangeText] = useState('');
  // Marcas de corte: por default se imprimen (comportamiento histórico). El
  // checkbox solo se muestra cuando la plantilla tiene marcas generadas.
  const [cutMarks, setCutMarks] = useState(true);
  // Cruz de registro (doble faz): OFF por default. Se usa una sola vez para
  // calibrar el "Ajuste de dorso" midiendo el desfase del volteo a contraluz.
  const [registrationCross, setRegistrationCross] = useState(false);
  const [colorActive, setColorActive] = useState(null); // {referenceIp, paperName, updatedAt} | null
  const [pullTick, setPullTick] = useState(0);
  // Qué configuración tiene hoy la impresora, leída del driver: la de PrintLayout
  // y la de Windows (la que agarran Corel y los demás).
  const [cfgInfo, setCfgInfo] = useState(null); // {app, windows, difiere, tieneApp} | null
  const [cfgTick, setCfgTick] = useState(0);
  const conHoja = !!sheetMm;

  // Al abrir, bajar cambios de calibración en segundo plano (no bloquea: usa lo que ya
  // hay y actualiza el cartel para la próxima). Si la red falla, no pasa nada.
  useEffect(() => {
    if (!open) return;
    window.printlayout?.color?.syncPull?.()
      .then((r) => { if (r && (r.added || r.updated || r.removed)) setPullTick((t) => t + 1); })
      .catch(() => {});
  }, [open]);

  // Cartel "Corrección de color activa" según la impresora elegida (por IP). Se rearma
  // cuando cambia la impresora, cuando un pull trae cambios (local o de fondo).
  useEffect(() => {
    if (!open || !deviceName) { setColorActive(null); return undefined; }
    let cancelled = false;
    window.printlayout?.color?.resolveActive?.(deviceName)
      .then((r) => { if (!cancelled) setColorActive(r?.ok ? r.active : null); })
      .catch(() => { if (!cancelled) setColorActive(null); });
    return () => { cancelled = true; };
  }, [open, deviceName, colorRefreshTick, pullTick]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setCutMarks(true);
    setRegistrationCross(false);
    // Queda elegido lo que se usó la última vez ("Todas" / "Actual"). Un "Rango"
    // solo vuelve si es el MISMO trabajo y todavía entra en sus hojas: un "2-3"
    // de otro trabajo dejaba el botón Imprimir apagado o imprimía de menos.
    const recordado = rememberedPageChoice(loadPageChoice(localStorage), jobKey, totalPages);
    setPageMode(recordado.mode);
    setRangeText(recordado.rangeText);
    try { setCollate(localStorage.getItem(LS_COPY_ORDER) !== 'hoja'); } catch { setCollate(true); }
    (async () => {
      try {
        const r = await window.printlayout.pdf.listPrinters();
        if (cancelled) return;
        if (!r?.ok) {
          setError(r?.error ?? 'No se pudo listar impresoras.');
          setPrinters([]);
          return;
        }
        const list = r.printers ?? [];
        setPrinters(list);
        const last = localStorage.getItem(LS_LAST_PRINTER);
        const lastExists = last && list.some((p) => p.name === last);
        const pedida = initialPrinter && list.some((p) => p.name === initialPrinter)
          ? initialPrinter : '';
        const def = pedida || (lastExists
          ? last
          : list.find((p) => p.isDefault)?.name ?? list[0]?.name ?? '');
        setDeviceName(def);
        // Copias SIEMPRE arranca en 1 (no recordar la última): así no se imprime
        // de más por accidente. Se cambia a mano si hacen falta más.
        setCopies(1);
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, initialPrinter]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onCancel?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  // Cada vez que cambia la impresora seleccionada, chequear si hay
  // preferencias propias guardadas por PrintLayout para esa impresora.
  useEffect(() => {
    if (!open || !deviceName) {
      setHasCustomPrefs(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const r = await window.printlayout.pdf.hasPrinterConfig(deviceName);
        if (!cancelled) setHasCustomPrefs(!!r?.exists);
      } catch {
        if (!cancelled) setHasCustomPrefs(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, deviceName]);

  // Gestión de color del driver. Solo se lee cuando hace falta avisar (la
  // calibración): en una impresión normal no mostramos nada de esto, así que
  // tampoco gastamos el tiempo de abrir la impresora para preguntárselo.
  useEffect(() => {
    if (!open || !deviceName || !warnDriverColor) { setCfgInfo(null); return undefined; }
    let cancelled = false;
    setCfgInfo(null);

    (async () => {
      try {
        const r = await window.printlayout.pdf.printerConfigInfo?.(deviceName);
        if (!cancelled) setCfgInfo(r?.ok ? r : null);
      } catch {
        if (!cancelled) setCfgInfo(null);
      }
    })();
    return () => { cancelled = true; };
  }, [open, deviceName, cfgTick, warnDriverColor]);


  // Papel elegido en "Configurar impresora". Solo cuenta si hay preferencias
  // guardadas: sin ellas PrintLayout pide el papel que necesita la hoja. Se vuelve a
  // leer al cambiar de impresora y al configurarla. Si no se puede leer, no se avisa.
  const [papelDriver, setPapelDriver] = useState(null); // { w, h } | null
  const [esperandoPapel, setEsperandoPapel] = useState(false);
  const lecturaPapelRef = useRef(null);
  useEffect(() => {
    setPapelDriver(null);
    lecturaPapelRef.current = null;
    if (!open || !deviceName || !conHoja) return undefined;
    let cancelled = false;
    const lectura = (async () => {
      try {
        const prefs = await window.printlayout.pdf.hasPrinterConfig(deviceName);
        if (!prefs?.exists) return null;
        const r = await window.printlayout.quickprint.pageInfo(deviceName);
        return r?.ok && r.paperWmm > 0 && r.paperHmm > 0 ? { w: r.paperWmm, h: r.paperHmm } : null;
      } catch { return null; }
    })();
    lecturaPapelRef.current = lectura;
    lectura.then((p) => { if (!cancelled) setPapelDriver(p); });
    return () => { cancelled = true; };
  }, [open, deviceName, cfgTick, conHoja]);
  const faltaPapel = papelMasChico(sheetMm, papelDriver);

  // Indices 0-based de las paginas que se van a imprimir, segun el modo.
  // null = error de parseo del rango.
  const pagesToPrint = useMemo(
    () => pagesToPrintFor(pageMode, rangeText, totalPages, currentPage),
    [pageMode, rangeText, totalPages, currentPage],
  );

  const rangeInvalid = pageMode === 'range' && pagesToPrint === null;
  // Elegir el orden solo tiene sentido con más de una copia de más de una hoja.
  const showCopyOrder = copies > 1 && Array.isArray(pagesToPrint) && pagesToPrint.length > 1;

  const canPrint = useMemo(
    () =>
      !loading &&
      !error &&
      !!deviceName &&
      copies >= 1 &&
      copies <= 999 &&
      Array.isArray(pagesToPrint) &&
      pagesToPrint.length > 0,
    [loading, error, deviceName, copies, pagesToPrint],
  );

  const handleConfirm = async () => {
    if (!canPrint || esperandoPapel) return;
    // Si se aprieta Imprimir antes de saber qué papel tiene el driver, se espera esa
    // respuesta (4 s como mucho): si es más chico, primero se ve el cartel.
    if (!papelDriver && lecturaPapelRef.current) {
      const lectura = lecturaPapelRef.current;
      setEsperandoPapel(true);
      const p = await Promise.race([lectura, new Promise((r) => { setTimeout(() => r(null), 4000); })]);
      setEsperandoPapel(false);
      if (lecturaPapelRef.current !== lectura) return; // cambió la impresora o se cerró
      if (papelMasChico(sheetMm, p)) { setPapelDriver(p); return; }
    }
    try {
      if (rememberPrinter) localStorage.setItem(LS_LAST_PRINTER, deviceName);
    } catch {}
    savePageChoice(localStorage, pageChoiceToSave(pageMode, rangeText, jobKey, totalPages));
    // El orden solo se guarda cuando se pudo elegir (si no, quedaría pisado por
    // una impresión de 1 copia en la que ni se mostró).
    if (showCopyOrder) {
      try { localStorage.setItem(LS_COPY_ORDER, collate ? 'juegos' : 'hoja'); } catch {}
    }
    onConfirm?.({
      deviceName,
      copies,
      collate: showCopyOrder ? collate : true,
      pages: pagesToPrint,
      // Si la plantilla no ofrece la opción, mandamos true (no cambia nada).
      cutMarks: showCutMarksOption ? cutMarks : true,
      registrationCross: showRegistrationCross ? registrationCross : false,
    });
  };

  const handleOpenConfig = async () => {
    if (!deviceName || openingConfig) return;
    setOpeningConfig(true);
    setError(null);
    try {
      const r = await window.printlayout.pdf.openPrinterConfig(deviceName);
      if (r?.configured) {
        setHasCustomPrefs(true);
        setCfgTick((t) => t + 1);

      } else if (r?.canceled) {
        // Cancelo el dialog — no hacemos nada.
      } else if (!r?.ok) {
        setError(r?.error ?? 'No se pudo abrir la configuración.');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setOpeningConfig(false);
    }
  };

  const handleResetConfig = async () => {
    if (!deviceName) return;
    try {
      const r = await window.printlayout.pdf.resetPrinterConfig(deviceName);
      if (r?.ok) { setHasCustomPrefs(false); setCfgTick((t) => t + 1); }
    } catch (err) {
      setError(err.message);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel?.();
      }}
    >
      <div className="w-[420px] rounded-lg border border-ink-700 bg-ink-900 p-4 shadow-2xl">
        <h3 className="text-sm font-semibold text-ink-100">
          {title || `Imprimir${faceLabel ? ` — ${faceLabel}` : ''}`}
        </h3>
        <p className="mt-1 text-[11px] leading-relaxed text-ink-500">
          "Configurar impresora" guarda papel/calidad/color/bandeja/etc. solo
          para PrintLayout. Si querés que valga también en Corel y los demás
          programas, tildá la casilla de abajo.
        </p>

        {error && (
          <div className="mt-3 rounded border border-red-900 bg-red-950/40 px-2 py-1.5 text-xs text-red-300">
            {error}
          </div>
        )}

        <div className="mt-4 space-y-3 text-xs text-ink-200">
          <div className="block">
            <span className="mb-1 block text-ink-400">Impresora</span>
            <div className="flex gap-2">
              <select
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                disabled={loading || printers.length === 0}
                className="flex-1 rounded border border-ink-700 bg-ink-950 px-2 py-1 text-ink-100 disabled:opacity-40"
              >
                {loading && <option>Cargando…</option>}
                {!loading && printers.length === 0 && (
                  <option>(sin impresoras)</option>
                )}
                {!loading &&
                  printers.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.displayName || p.name}
                      {p.isDefault ? ' (predeterminada)' : ''}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={handleOpenConfig}
                disabled={!deviceName || openingConfig}
                title="Abre Preferencias del driver sobre una copia en memoria. Lo que elijas se guarda solo para PrintLayout."
                className="rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100 hover:bg-ink-700 disabled:opacity-40"
              >
                {openingConfig ? 'Configurando…' : 'Configurar impresora'}
              </button>
            </div>
            {hasCustomPrefs && (
              <div className="mt-1.5 flex items-center justify-between rounded border border-accent-500/30 bg-accent-500/5 px-2 py-1 text-[11px] text-accent-300">
                <span>Preferencias propias guardadas para esta impresora.</span>
                <button
                  type="button"
                  onClick={handleResetConfig}
                  title="Volver a usar los predeterminados de Windows para esta impresora."
                  className="rounded border border-ink-700 px-1.5 py-0.5 text-[10px] text-ink-300 hover:bg-ink-800"
                >
                  Resetear
                </button>
              </div>
            )}

            {faltaPapel && (
              <div data-aviso="papel-chico" className="mt-1.5 rounded border border-red-600 bg-red-950/50 px-2 py-1.5 text-[11px] leading-relaxed text-red-200">
                <b className="block text-xs">{faltaPapel.girada ? 'El papel de la impresora está girado' : 'El papel de la impresora es más chico que la hoja'}</b>
                La hoja del trabajo mide <b>{medida(sheetMm.w, sheetMm.h)}</b> y la impresora está
                configurada en <b>{medida(papelDriver.w, papelDriver.h)}</b>. Quedan
                afuera {textoDelCorte(faltaPapel)}: lo que haya impreso ahí sale cortado. Entrá a “Configurar impresora” y
                {faltaPapel.girada ? ' cambiá la orientación.' : ' elegí el papel correcto.'}
              </div>
            )}

            {warnDriverColor && cfgInfo?.app?.icmOn === true && (
              <div className="mt-1.5 rounded border border-amber-700/60 bg-amber-950/30 px-2 py-1 text-[11px] text-amber-200">
                Esta impresora tiene la <b>gestión de color del driver encendida</b>
                {cfgInfo.app.icm ? ` (${cfgInfo.app.icm})` : ''}. La carta tiene que
                salir <b>sin</b> gestión de color o la medición queda mal: entrá a
                “Configurar impresora” y apagala.
              </div>
            )}

            {colorActive && !noColorCorrection && (
              <div className="mt-1.5 rounded border border-green-700/40 bg-green-950/30 px-2 py-1 text-[11px] text-green-300">
                🎨 Corrección de color activa{colorActive.updatedAt ? ' — calibrada el ' + new Date(colorActive.updatedAt).toLocaleDateString() : ''}
                {colorActive.paperName ? ' (' + colorActive.paperName + ')' : ''}.
              </div>
            )}
            {noColorCorrection && (
              <div className="mt-1.5 rounded border border-ink-700 bg-ink-950/40 px-2 py-1 text-[11px] text-ink-400">
                Esta hoja se manda <b>sin corrección de color</b> y a tamaño real: es
                lo que hay que medir.
              </div>
            )}
          </div>

          <label className="block">
            <span className="mb-1 block text-ink-400">Copias</span>
            <input
              type="number"
              min={1}
              max={999}
              value={copies}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                setCopies(Number.isFinite(v) && v > 0 ? Math.min(v, 999) : 1);
              }}
              onFocus={(e) => e.target.select()}
              className="w-24 rounded border border-ink-700 bg-ink-950 px-2 py-1 text-ink-100"
            />
          </label>

          {totalPages > 1 && (
            <div className="block">
              <span className="mb-1 block text-ink-400">Páginas</span>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="pageMode"
                    value="all"
                    checked={pageMode === 'all'}
                    onChange={() => setPageMode('all')}
                    className="accent-accent-600"
                  />
                  <span>Todas ({totalPages})</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="pageMode"
                    value="current"
                    checked={pageMode === 'current'}
                    onChange={() => setPageMode('current')}
                    className="accent-accent-600"
                  />
                  <span>Actual ({currentPage + 1})</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="pageMode"
                    value="range"
                    checked={pageMode === 'range'}
                    onChange={() => setPageMode('range')}
                    className="accent-accent-600"
                  />
                  <span>Rango</span>
                </label>
                {pageMode === 'range' && (
                  <input
                    type="text"
                    value={rangeText}
                    onChange={(e) => setRangeText(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    placeholder="ej: 1-3,5"
                    className={`flex-1 min-w-[120px] rounded border bg-ink-950 px-2 py-1 text-ink-100 ${
                      rangeInvalid ? 'border-red-500' : 'border-ink-700'
                    }`}
                  />
                )}
              </div>
              {pageMode === 'range' && rangeInvalid && (
                <p className="mt-1 text-[10px] text-red-400">
                  Rango inválido. Usá números entre 1 y {totalPages}, ej: "1-3,5".
                </p>
              )}
              {Array.isArray(pagesToPrint) && pagesToPrint.length < totalPages && (
                <p className="mt-1 text-[10px] text-amber-300">
                  Se {pagesToPrint.length === 1 ? 'imprime' : 'imprimen'} {pagesToPrint.length} de {totalPages} hojas
                  {pagesToPrint.length <= 6 ? ` (${pagesToPrint.map((i) => i + 1).join(', ')})` : ''}.
                </p>
              )}
            </div>
          )}

          {showCopyOrder && (
            <div className="block" data-campo="ordenCopias">
              <span className="mb-1 block text-ink-400">Orden de las copias</span>
              <div className="space-y-1">
                <label className="flex cursor-pointer items-start gap-1.5">
                  <input
                    type="radio"
                    name="ordenCopias"
                    value="juegos"
                    checked={collate}
                    onChange={() => setCollate(true)}
                    className="mt-0.5 accent-accent-600"
                  />
                  <span>
                    Juegos completos
                    <span className="block text-[10px] text-ink-500">
                      {pagesToPrint.slice(0, 3).map((i) => i + 1).join(', ')}… y otra vez, {copies} veces
                    </span>
                  </span>
                </label>
                <label className="flex cursor-pointer items-start gap-1.5">
                  <input
                    type="radio"
                    name="ordenCopias"
                    value="hoja"
                    checked={!collate}
                    onChange={() => setCollate(false)}
                    className="mt-0.5 accent-accent-600"
                  />
                  <span>
                    Hoja por hoja
                    <span className="block text-[10px] text-ink-500">
                      {copies} veces la hoja {pagesToPrint[0] + 1}, después {copies} veces la {pagesToPrint[1] + 1}…
                    </span>
                  </span>
                </label>
              </div>
            </div>
          )}

          {showCutMarksOption && (
            <label className="flex cursor-pointer items-start gap-2 rounded border border-ink-700 bg-ink-950/40 px-2 py-1.5">
              <input
                type="checkbox"
                checked={cutMarks}
                onChange={(e) => setCutMarks(e.target.checked)}
                className="mt-0.5 accent-accent-600"
              />
              <span>
                <span className="block text-ink-200">Imprimir marcas de corte</span>
                <span className="block text-[10px] leading-snug text-ink-500">
                  Las marcas en L de las esquinas que usa el plotter para
                  alinear. Destildá si solo vas a posar las fotos sin cortar.
                </span>
              </span>
            </label>
          )}

          {showRegistrationCross && (
            <label className="flex cursor-pointer items-start gap-2 rounded border border-ink-700 bg-ink-950/40 px-2 py-1.5">
              <input
                type="checkbox"
                checked={registrationCross}
                onChange={(e) => setRegistrationCross(e.target.checked)}
                className="mt-0.5 accent-accent-600"
              />
              <span>
                <span className="block text-ink-200">Imprimir cruz de registro (calibrar dorso)</span>
                <span className="block text-[10px] leading-snug text-ink-500">
                  Dibuja cruces + en las dos caras, en el mismo lugar. Imprimí
                  frente y dorso, mirá a contraluz y medí cuánto se corrió el
                  dorso: ese valor es el que va en "Ajuste de dorso". Después
                  destildá para producir normal.
                </span>
              </span>
            </label>
          )}

          {showBackOffset && (
            <div className="rounded border border-ink-700 bg-ink-950/40 px-2 py-2">
              <span className="block text-ink-200">Ajuste de dorso (mm)</span>
              <span className="mb-2 block text-[10px] leading-snug text-ink-500">
                Corre el dorso para compensar el corrimiento que hace la impresora
                al dar vuelta la hoja. + X = derecha, + Y = abajo. Es de esta
                PC/impresora y queda guardado. 0 = sin ajuste.
              </span>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1">
                  <span className="text-ink-400">X</span>
                  <input
                    type="number" step="0.1"
                    value={backOffsetXmm}
                    onChange={(e) => {
                      const v = parseFloat(String(e.target.value).replace(',', '.'));
                      onBackOffsetChange?.('x', Number.isFinite(v) ? v : 0);
                    }}
                    className="w-20 rounded border border-ink-700 bg-ink-950 px-2 py-1 text-right text-ink-100"
                  />
                </label>
                <label className="flex items-center gap-1">
                  <span className="text-ink-400">Y</span>
                  <input
                    type="number" step="0.1"
                    value={backOffsetYmm}
                    onChange={(e) => {
                      const v = parseFloat(String(e.target.value).replace(',', '.'));
                      onBackOffsetChange?.('y', Number.isFinite(v) ? v : 0);
                    }}
                    className="w-20 rounded border border-ink-700 bg-ink-950 px-2 py-1 text-right text-ink-100"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => onCancel?.()}
            className="rounded border border-ink-700 px-3 py-1 text-xs text-ink-200 hover:bg-ink-800"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={!canPrint || esperandoPapel || openingConfig}
            className={`rounded px-3 py-1 text-xs font-medium text-white disabled:opacity-40 ${faltaPapel ? 'bg-red-700 hover:bg-red-600' : 'bg-accent-600 hover:bg-accent-500'}`}
          >
            {esperandoPapel ? 'Consultando la impresora…' : faltaPapel ? 'Imprimir igual (puede salir cortado)' : 'Imprimir'}
          </button>
        </div>
      </div>
    </div>
  );
}
