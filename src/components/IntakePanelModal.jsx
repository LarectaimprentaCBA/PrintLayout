import { useEffect, useRef, useState } from 'react';
import { CONFIG_VACIA, firmaCfg, tarjetasPrendidaEn } from '../intake/panelConfig.js';

// Panel "Pedidos de fotos": configura la conexión a Supabase y controla el
// servicio de entrada automática. Muestra estado en vivo + log, y permite
// "Probar conexión" y "Buscar ahora". El servicio sólo ARMA y deja la hoja
// abierta para revisar (nunca imprime/corta solo).

const EMPTY = CONFIG_VACIA;

const NOMBRE_COLA = { fotos: 'Fotos', dobble: 'Busca2', rotulos: 'Rótulos', tarjetas: 'Tarjetas' };

// Pasos para pasar los pedidos de tarjetas de TarjetasApp (Fase 2) a PrintLayout.
// Copia de docs/cambio-tarjetas.md (que es la versión completa).
const PASOS_CAMBIO_TARJETAS = [
  'Apagá la Fase 2 en TarjetasApp y esperá a que diga que está apagada.',
  'Corré en Supabase el update del final de la-recta-web-v2/supabase/pedidos-printlayout.sql (marca como procesados los que ya imprimió TarjetasApp).',
  'Acá: elegí la carpeta de salida, prendé "Procesar pedidos de tarjetas" y Guardar (al guardar revisa si quedan pedidos que ya imprimió TarjetasApp).',
  'Para rehacer un pedido (ej. PR-1954): "Volver a armar un pedido" acá abajo. Lo arma aunque TarjetasApp lo haya impreso; no hace falta tocar la base.',
];

export default function IntakePanelModal({ open, onClose, onPublishCatalog }) {
  const [cfg, setCfg] = useState(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [polling, setPolling] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [feedback, setFeedback] = useState(null); // { kind, text }
  const [status, setStatus] = useState(null); // { activo, busy, pollSeconds, lastRun }
  const [logs, setLogs] = useState([]);
  const [revisandoTarjetas, setRevisandoTarjetas] = useState(false);
  const [guardada, setGuardada] = useState(null); // firma de la config guardada
  const [rearmarNumero, setRearmarNumero] = useState('');
  const [armadas, setArmadas] = useState(null); // { pedidos } | { error }
  const [buscandoArmadas, setBuscandoArmadas] = useState(false);
  const [comboTemplates, setComboTemplates] = useState([]); // combos (pages=[A,A,B])
  const [mazoRows, setMazoRows] = useState([]); // catálogo: [{ mazoId, pdfPath }]
  const logBoxRef = useRef(null);

  const api = typeof window !== 'undefined' ? window.printlayout?.intake : null;

  // Cargar config al abrir.
  useEffect(() => {
    if (!open || !api) return;
    setLoaded(false);
    setFeedback(null);
    setArmadas(null);
    api.getConfig().then((c) => {
      setCfg({ ...EMPTY, ...(c || {}) });
      const filas = Object.entries((c && c.dobbleMazoPdfMap) || {}).map(([mazoId, pdfPath]) => ({ mazoId, pdfPath }));
      setMazoRows(filas);
      setGuardada(firmaCfg({ ...EMPTY, ...(c || {}) }, filas));
      setStatus({ activo: !!c?.activo, pollSeconds: c?.pollSeconds ?? 60, busy: false });
      setLoaded(true);
      // Los pedidos con error de antes de abrir el panel.
      api.getErrored?.().then((g) => {
        if (g) setStatus((prev) => ({ ...prev, errored: g.errored, avisos: g.avisos }));
      }).catch(() => {});
    });
    // Plantillas combo Dobble guardadas (multi-hoja pages=[A,A,B]) para el selector.
    window.printlayout?.templates?.list?.().then((list) => {
      const combos = (Array.isArray(list) ? list : []).filter(
        (t) => Array.isArray(t?.pages) && t.pages.length > 1,
      );
      setComboTemplates(combos);
    }).catch(() => setComboTemplates([]));
  }, [open, api]);

  // Suscripción a estado + log mientras el panel está abierto.
  useEffect(() => {
    if (!open || !api) return undefined;
    const offStatus = api.onStatus?.((s) => setStatus((prev) => ({ ...prev, ...s })));
    const offLog = api.onLog?.((l) => setLogs((prev) => [...prev.slice(-80), l]));
    return () => { offStatus?.(); offLog?.(); };
  }, [open, api]);

  useEffect(() => {
    if (logBoxRef.current) logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
  }, [logs]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const patch = (p) => setCfg((c) => ({ ...c, ...p }));

  // Filas del mapa mazo_id → PDF (catálogo).
  const rowsToMap = (rows) => Object.fromEntries(
    rows
      .map((r) => [String(r.mazoId || '').trim(), String(r.pdfPath || '').trim()])
      .filter(([k, v]) => k && v),
  );
  // Config que se persiste: incluye el mapa armado desde las filas.
  const buildCfg = () => ({ ...cfg, dobbleMazoPdfMap: rowsToMap(mazoRows) });
  const setMazoRow = (i, p) => setMazoRows((rows) => rows.map((r, idx) => (idx === i ? { ...r, ...p } : r)));
  const addMazoRow = () => setMazoRows((rows) => [...rows, { mazoId: '', pdfPath: '' }]);
  const removeMazoRow = (i) => setMazoRows((rows) => rows.filter((_, idx) => idx !== i));
  const chooseMazoPdf = async (i) => {
    const r = await window.printlayout?.dobble?.choosePdf?.();
    if (r?.ok && r.path) setMazoRow(i, { pdfPath: r.path });
  };

  const save = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      let aGuardar = buildCfg();
      let nota = '';
      // Se PRENDE la cola de tarjetas: antes de guardar, la revisión de los
      // pedidos que TarjetasApp ya imprimió (antes corría al tildar la casilla).
      const estabaPrendida = !!(await api.getConfig().catch(() => null))?.tarjetasActive;
      if (aGuardar.tarjetasActive && !estabaPrendida) {
        const rev = await revisarTarjetasYaImpresas();
        if (!rev.ok) {
          setFeedback({ kind: 'err', text: rev.text });
          return;
        }
        nota = rev.text ? ` ${rev.text}` : '';
      }
      const r = await api.setConfig(aGuardar);
      if (r?.ok) {
        setCfg({ ...EMPTY, ...r.config });
        const filas = Object.entries(r.config?.dobbleMazoPdfMap || {}).map(([mazoId, pdfPath]) => ({ mazoId, pdfPath }));
        setMazoRows(filas);
        setGuardada(firmaCfg({ ...EMPTY, ...r.config }, filas));
        setFeedback({ kind: 'ok', text: `Configuración guardada.${nota}` });
      } else {
        setFeedback({ kind: 'err', text: r?.error || 'No se pudo guardar.' });
      }
    } finally {
      setSaving(false);
    }
  };

  const chooseDir = async () => {
    const r = await api.chooseDir?.();
    if (r?.ok && r.path) patch({ outputDir: r.path });
  };

  const chooseDobbleDir = async () => {
    const r = await api.chooseDir?.();
    if (r?.ok && r.path) patch({ dobbleOutputDir: r.path });
  };

  const chooseRotulosDir = async () => {
    const r = await api.chooseDir?.();
    if (r?.ok && r.path) patch({ rotulosOutputDir: r.path });
  };

  const chooseTarjetasDir = async () => {
    const r = await api.chooseDir?.();
    if (r?.ok && r.path) patch({ tarjetasOutputDir: r.path });
  };

  // Prender la cola de tarjetas: solo con carpeta. La revisión de los pedidos
  // que TarjetasApp ya imprimió corre al GUARDAR (no al tildar).
  const toggleTarjetas = (on) => {
    if (on && !String(cfg.tarjetasOutputDir || '').trim()) {
      setFeedback({ kind: 'err', text: 'Elegí primero la carpeta de salida de tarjetas.' });
      return;
    }
    patch({ tarjetasActive: !!on });
  };

  // Antes de guardar la cola prendida: ¿quedan pendientes que TarjetasApp ya
  // imprimió? Se ofrece marcarlos (EXACTAMENTE los que se muestran).
  // → { ok, text }   ok=false: no se guarda (no se pudo revisar).
  const revisarTarjetasYaImpresas = async () => {
    setRevisandoTarjetas(true);
    try {
      const r = await api.tarjetasYaImpresas?.();
      if (r && r.ok === false) {
        return { ok: false, text: `No se pudo revisar si TarjetasApp ya imprimió pedidos (${r.error}). No se guardó: probá de nuevo.` };
      }
      if (!(r?.count > 0)) return { ok: true, text: '' };
      const lista = r.pedidos.slice(0, 20).map((p) => `PR-${p.numero || p.id}`).join(', ') + (r.count > 20 ? '…' : '');
      const si = window.confirm(
        `Hay ${r.count} pedidos que ya imprimió TarjetasApp. ¿Los marco como procesados?\n\n${lista}\n\n`
        + 'Si decís que no, PrintLayout igual NO los arma: quedan en la lista de pedidos con error (con "Volver a armar" si hay que hacerlos).',
      );
      if (!si) return { ok: true, text: '' };
      const m = await api.marcarTarjetasYaImpresas(r.pedidos);
      return m?.ok
        ? { ok: true, text: `${m.marcados} pedido(s) ya impresos por TarjetasApp marcados como procesados.` }
        : { ok: true, text: `Marcados ${m?.marcados ?? 0}; ${m?.fallidos?.length ?? '?'} no se pudieron marcar (mirá el log).` };
    } finally {
      setRevisandoTarjetas(false);
    }
  };

  // "Volver a armar" (tarjetas): lista de los ya armados (o el número pedido).
  const buscarArmadas = async () => {
    setBuscandoArmadas(true);
    try {
      const r = await api.tarjetasArmadas?.(rearmarNumero.trim() || null);
      setArmadas(r?.ok ? { pedidos: r.pedidos } : { error: r?.error || 'sin respuesta' });
    } finally {
      setBuscandoArmadas(false);
    }
  };

  const volverAArmar = async (p) => {
    const quien = `PR-${p.numero || p.id}`;
    const ok = window.confirm(
      `¿Volver a armar ${quien} (tarjetas)?\n\n`
      + 'PrintLayout lo desmarca en la web y lo arma de nuevo en la próxima vuelta: deja OTRO PDF en la carpeta. '
      + 'Lo arma aunque figure impreso por TarjetasApp.',
    );
    if (!ok) return;
    const r = await api.volverAArmar?.('tarjetas', p.id, p.numero || null);
    setFeedback(r?.ok
      ? { kind: 'ok', text: `${quien}: se vuelve a armar.${r.nota ? ` ${r.nota}` : ''}` }
      : { kind: 'err', text: `${quien}: no se pudo (${r?.error || 'sin respuesta'}).` });
    if (r?.ok) setArmadas(null);
    const g = await api.getErrored?.();
    if (g) setStatus((prev) => ({ ...prev, errored: g.errored, avisos: g.avisos }));
  };

  const resolverAMano = async (e) => {
    const quien = `PR-${e.numero || e.id} (${NOMBRE_COLA[e.cola] || e.cola})`;
    const ok = window.confirm(
      `¿Marcar ${quien} como PROCESADO en la web?\n\n`
      + 'Usalo solo si ya lo armaste a mano (o lo descartaste): PrintLayout no lo va a armar más. Queda anotado en el log.',
    );
    if (!ok) return;
    const r = await api.resolverAMano?.(e.cola, e.id);
    setFeedback(r?.ok
      ? { kind: 'ok', text: `${quien}: marcado como resuelto a mano.` }
      : { kind: 'err', text: `${quien}: no se pudo marcar (${r?.error || 'sin respuesta'}).` });
    const g = await api.getErrored?.();
    if (g) setStatus((prev) => ({ ...prev, errored: g.errored, avisos: g.avisos }));
  };

  // "Probar conexión" y "Buscar ahora" usan la config GUARDADA (antes la
  // guardaban: tildar una cola y apretar "Buscar ahora" la dejaba prendida sin
  // pasar por Guardar). Si hay cambios sin guardar, se avisa.
  const sinGuardar = () => loaded && guardada != null && firmaCfg(cfg, mazoRows) !== guardada;
  const AVISO_SIN_GUARDAR = 'Ojo: hay cambios sin guardar; se usó la configuración guardada. Apretá Guardar para usar los cambios.';

  const testConnection = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const pendiente = sinGuardar();
      const r = await api.testConnection();
      const extra = pendiente ? ` ${AVISO_SIN_GUARDAR}` : '';
      setFeedback(
        r?.ok
          ? { kind: pendiente ? 'warn' : 'ok', text: `Conexión OK. ${r.pending ?? 0} pedido(s) pendiente(s).${extra}` }
          : { kind: 'err', text: `Falló: ${r?.error || 'sin detalle'}${extra}` },
      );
    } finally {
      setTesting(false);
    }
  };

  const pollNow = async () => {
    setPolling(true);
    setFeedback(null);
    try {
      const pendiente = sinGuardar();
      const r = await api.pollNow();
      const extra = pendiente ? ` ${AVISO_SIN_GUARDAR}` : '';
      setFeedback(
        r?.ok
          ? { kind: pendiente ? 'warn' : 'ok', text: `Búsqueda OK. ${r.found ?? 0} pedido(s) nuevo(s) en proceso.${extra}` }
          : { kind: 'err', text: `Falló: ${r?.error || 'sin detalle'}${extra}` },
      );
    } finally {
      setPolling(false);
    }
  };

  const publishCatalog = async () => {
    if (!onPublishCatalog) return;
    setPublishing(true);
    setFeedback(null);
    try {
      const r = await onPublishCatalog();
      setFeedback(
        r?.ok
          ? { kind: r.aviso ? 'warn' : 'ok', text: `Catálogo publicado (${r.count ?? 0} fila/s).${r.aviso ? ` ${r.aviso}` : ''}` }
          : { kind: 'err', text: `Falló: ${r?.error || 'sin detalle'}` },
      );
    } finally {
      setPublishing(false);
    }
  };

  const fbColor = feedback?.kind === 'ok'
    ? 'text-green-300'
    : feedback?.kind === 'err'
      ? 'text-red-300'
      : feedback?.kind === 'warn'
        ? 'text-amber-300'
        : 'text-ink-300';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-[42rem] max-w-[95vw] flex-col rounded-lg border border-ink-700 bg-ink-900 shadow-2xl">
        <div className="border-b border-ink-700 p-4">
          <h3 className="text-sm font-semibold text-ink-100">Pedidos de fotos (entrada automática)</h3>
          <p className="mt-1 text-xs text-ink-400">
            Baja los pedidos cargados en la web cada cierto tiempo y arma una hoja
            por tamaño, lista para que la revises. Nunca imprime ni corta solo.
          </p>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {!loaded ? (
            <p className="text-xs text-ink-400">Cargando…</p>
          ) : (
            <>
              <label className="mb-3 flex cursor-pointer items-center gap-2 rounded border border-ink-700 bg-ink-950/40 px-3 py-2 text-xs text-ink-200">
                <input
                  type="checkbox"
                  checked={!!cfg.laRecta}
                  onChange={(e) => patch({ laRecta: e.target.checked })}
                  className="h-4 w-4 accent-accent-500"
                />
                <span>
                  <span className="font-medium text-ink-100">Esta PC es de La Recta</span>
                  <span className="block text-[11px] text-ink-400">
                    Habilita bajar pedidos y administrar/publicar las planchas oficiales. En las demás PCs dejalo destildado.
                  </span>
                </span>
              </label>

              <label className="block text-xs text-ink-300">
                <span className="mb-1 block">URL de Supabase</span>
                <input
                  value={cfg.supabaseUrl}
                  onChange={(e) => patch({ supabaseUrl: e.target.value })}
                  placeholder="https://xxxx.supabase.co"
                  className="w-full rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm text-ink-100 outline-none focus:border-accent-500"
                />
              </label>

              <label className="mt-3 block text-xs text-ink-300">
                <span className="mb-1 block">Clave de servicio (service key)</span>
                <input
                  type="password"
                  value={cfg.serviceKey}
                  onChange={(e) => patch({ serviceKey: e.target.value })}
                  placeholder="se guarda solo en esta PC"
                  autoComplete="off"
                  className="w-full rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm text-ink-100 outline-none focus:border-accent-500"
                />
              </label>

              <label className="mt-3 block text-xs text-ink-300">
                <span className="mb-1 block">Carpeta de salida (temporal de descargas)</span>
                <div className="flex gap-2">
                  <input
                    value={cfg.outputDir}
                    onChange={(e) => patch({ outputDir: e.target.value })}
                    placeholder="Vacío = carpeta por defecto de la app"
                    className="w-full rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm text-ink-100 outline-none focus:border-accent-500"
                  />
                  <button
                    type="button"
                    onClick={chooseDir}
                    className="shrink-0 rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-xs text-ink-100 hover:bg-ink-700"
                  >
                    Elegir…
                  </button>
                </div>
              </label>

              {/* Modo de entrega */}
              <div className="mt-3 rounded border border-ink-700 bg-ink-950/40 px-3 py-2 text-xs text-ink-300">
                <span className="mb-1 block font-medium text-ink-200">Cuando llega un pedido</span>
                <label className="flex cursor-pointer items-center gap-2 py-0.5">
                  <input
                    type="radio"
                    name="modoEntrega"
                    checked={cfg.modoEntrega !== 'carpeta'}
                    onChange={() => patch({ modoEntrega: 'abrir' })}
                    className="h-3.5 w-3.5 accent-accent-500"
                  />
                  <span>Abrir para revisar</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 py-0.5">
                  <input
                    type="radio"
                    name="modoEntrega"
                    checked={cfg.modoEntrega === 'carpeta'}
                    onChange={() => patch({ modoEntrega: 'carpeta' })}
                    className="h-3.5 w-3.5 accent-accent-500"
                  />
                  <span>Guardar como .pljob en la carpeta</span>
                </label>
                <span className="mt-1 block text-[10px] text-ink-500">
                  "Guardar" deja un archivo por hoja en la subcarpeta <b>Pedidos</b> de la carpeta de salida, sin abrir pestañas. Cada .pljob ya lleva las fotos adentro: lo abrís cuando quieras.
                </span>
              </div>

              {/* Pedidos busca2 (exportador TOTALMENTE automático) */}
              <div className="mt-3 rounded border border-accent-500/30 bg-accent-500/5 px-3 py-2 text-xs text-ink-300">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!!cfg.dobbleActive}
                    onChange={(e) => patch({ dobbleActive: e.target.checked })}
                    className="h-4 w-4 accent-accent-500"
                  />
                  <span>
                    <span className="font-medium text-ink-100">Procesar pedidos busca2</span>
                    <span className="block text-[11px] text-ink-400">
                      De los mazos del cliente arma el combo de 3 hojas y exporta el PDF; de los mazos del catálogo copia el PDF ya hecho. Todo a la carpeta y marca procesado, sin intervención.
                    </span>
                  </span>
                </label>

                <label className="mt-3 block">
                  <span className="mb-1 block text-ink-300">Plantilla combo por defecto (mazos del cliente)</span>
                  <select
                    value={cfg.dobbleComboTemplateId || ''}
                    onChange={(e) => patch({ dobbleComboTemplateId: e.target.value })}
                    className="w-full rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm text-ink-100 outline-none focus:border-accent-500"
                  >
                    <option value="">— Elegí un combo guardado —</option>
                    {comboTemplates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name || t.id} ({t.pages.length} hojas)
                      </option>
                    ))}
                  </select>
                  {comboTemplates.length === 0 && (
                    <span className="mt-1 block text-[10px] text-amber-300">
                      No hay combos de 3 hojas guardados todavía.
                    </span>
                  )}
                </label>

                {/* Ubicación del dorso (doble faz) — cómo se voltea la hoja */}
                <div className="mt-3 rounded border border-ink-700/60 bg-ink-950/30 px-3 py-2">
                  <span className="mb-1 block font-medium text-ink-200">Ubicación del dorso (doble faz)</span>
                  <span className="mb-2 block text-[10px] text-ink-500">
                    Cómo se voltea la hoja para imprimir el reverso. Si el dorso no cae detrás de su carta, cambiá al otro espejo.
                  </span>
                  <label className="block text-ink-300">
                    <span className="mb-1 block">Espejo del dorso</span>
                    <select
                      value={cfg.dobbleBackMirror === 'y' ? 'y' : 'x'}
                      onChange={(e) => patch({ dobbleBackMirror: e.target.value })}
                      className="w-full rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm text-ink-100 outline-none focus:border-accent-500"
                    >
                      <option value="x">Izquierda ↔ derecha (voltea por el lado largo · recomendado)</option>
                      <option value="y">Arriba ↕ abajo (voltea por el lado corto)</option>
                    </select>
                  </label>
                  <label className="mt-2 flex cursor-pointer items-center gap-2 text-ink-200">
                    <input
                      type="checkbox"
                      checked={!!cfg.dobbleBackRotate180}
                      onChange={(e) => patch({ dobbleBackRotate180: e.target.checked })}
                      className="h-4 w-4 accent-accent-500"
                    />
                    <span>Rotar el dorso 180°</span>
                  </label>
                </div>

                <label className="mt-3 block">
                  <span className="mb-1 block text-ink-300">Carpeta de salida de los PDF busca2</span>
                  <div className="flex gap-2">
                    <input
                      value={cfg.dobbleOutputDir || ''}
                      onChange={(e) => patch({ dobbleOutputDir: e.target.value })}
                      placeholder="Ej: D:\Pedidos busca2"
                      className="w-full rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm text-ink-100 outline-none focus:border-accent-500"
                    />
                    <button
                      type="button"
                      onClick={chooseDobbleDir}
                      className="shrink-0 rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-xs text-ink-100 hover:bg-ink-700"
                    >
                      Elegir…
                    </button>
                  </div>
                  <span className="mt-1 block text-[10px] text-ink-500">
                    El PDF se guarda como <b>PR-&lt;presupuesto&gt; - &lt;nombre del mazo&gt;.pdf</b>, sin abrir ni preguntar nada.
                  </span>
                </label>

                {/* Mazos del catálogo (PDF ya armado) → mapa mazo_id → PDF */}
                <div className="mt-3 border-t border-ink-700/60 pt-3">
                  <span className="mb-1 block font-medium text-ink-200">Mazos del catálogo (PDF ya armado)</span>
                  <span className="mb-2 block text-[10px] text-ink-500">
                    Para los mazos nuestros (ej. el mundialista): en vez de generar, se copia este PDF a la carpeta. Asociá cada <b>mazo_id</b> con su archivo PDF.
                  </span>
                  {mazoRows.map((row, i) => (
                    <div key={i} className="mb-1.5 flex items-center gap-2">
                      <input
                        value={row.mazoId}
                        onChange={(e) => setMazoRow(i, { mazoId: e.target.value })}
                        placeholder="mazo_id"
                        className="w-28 shrink-0 rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100 outline-none focus:border-accent-500"
                      />
                      <input
                        value={row.pdfPath}
                        onChange={(e) => setMazoRow(i, { pdfPath: e.target.value })}
                        placeholder="Ruta del PDF…"
                        className="w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100 outline-none focus:border-accent-500"
                      />
                      <button
                        type="button"
                        onClick={() => chooseMazoPdf(i)}
                        className="shrink-0 rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100 hover:bg-ink-700"
                      >
                        PDF…
                      </button>
                      <button
                        type="button"
                        onClick={() => removeMazoRow(i)}
                        title="Quitar"
                        className="shrink-0 rounded border border-ink-700 px-2 py-1 text-xs text-ink-300 hover:bg-ink-700"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={addMazoRow}
                    className="mt-1 rounded border border-ink-700 bg-ink-800 px-2 py-1 text-[11px] text-ink-200 hover:bg-ink-700"
                  >
                    + Agregar mazo
                  </button>
                </div>
              </div>

              {/* Pedidos de rótulos (exportador automático, receta inline) */}
              <div className="mt-3 rounded border border-accent-500/30 bg-accent-500/5 px-3 py-2 text-xs text-ink-300">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!!cfg.rotulosActive}
                    onChange={(e) => patch({ rotulosActive: e.target.checked })}
                    className="h-4 w-4 accent-accent-500"
                  />
                  <span>
                    <span className="font-medium text-ink-100">Procesar pedidos de rótulos</span>
                    <span className="block text-[11px] text-ink-400">
                      Toma la receta del pedido (modelo, nombre, tipografía, colores) y genera el PDF de la plancha con el modelo y la fuente ya cargados en esta PC. Lo deja en la carpeta y marca procesado, sin intervención.
                    </span>
                  </span>
                </label>

                <label className="mt-3 block">
                  <span className="mb-1 block text-ink-300">Carpeta de salida de los PDF de rótulos</span>
                  <div className="flex gap-2">
                    <input
                      value={cfg.rotulosOutputDir || ''}
                      onChange={(e) => patch({ rotulosOutputDir: e.target.value })}
                      placeholder="Ej: D:\Pedidos rótulos"
                      className="w-full rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm text-ink-100 outline-none focus:border-accent-500"
                    />
                    <button
                      type="button"
                      onClick={chooseRotulosDir}
                      className="shrink-0 rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-xs text-ink-100 hover:bg-ink-700"
                    >
                      Elegir…
                    </button>
                  </div>
                  <span className="mt-1 block text-[10px] text-ink-500">
                    El PDF se guarda como <b>PR-&lt;presupuesto&gt; - &lt;nombre&gt;.pdf</b>, sin abrir ni preguntar nada. El modelo y la tipografía tienen que estar cargados/publicados en esta PC.
                  </span>
                </label>
              </div>

              {/* Pedidos de tarjetas (tabla pedidos de la web, contrato §12) */}
              <div className="mt-3 rounded border border-accent-500/30 bg-accent-500/5 px-3 py-2 text-xs text-ink-300">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!!cfg.tarjetasActive}
                    disabled={revisandoTarjetas || (!cfg.tarjetasActive && !String(cfg.tarjetasOutputDir || '').trim())}
                    onChange={(e) => toggleTarjetas(e.target.checked)}
                    className="h-4 w-4 accent-accent-500"
                  />
                  <span>
                    <span className="font-medium text-ink-100">Procesar pedidos de tarjetas</span>
                    {!String(cfg.tarjetasOutputDir || '').trim() && (
                      <span className="ml-2 text-[11px] text-amber-300">(elegí primero la carpeta de salida)</span>
                    )}
                    {revisandoTarjetas && <span className="ml-2 text-[11px] text-accent-400">revisando pedidos de TarjetasApp…</span>}
                    {!revisandoTarjetas && cfg.tarjetasActive && guardada != null && !tarjetasPrendidaEn(guardada) && (
                      <span className="ml-2 text-[11px] text-amber-300">(se prende al Guardar)</span>
                    )}
                    <span className="block text-[11px] text-ink-400">
                      Dibuja la tarjeta del pedido de la web (plantilla, colores, logo, o el diseño propio del cliente) con las mismas fuentes y fondos que vio el cliente, la pone en la plancha "Tarjetas web" (25 por hoja) y deja el PDF en la carpeta. Marca el pedido como procesado, sin intervención.
                    </span>
                  </span>
                </label>

                <label className="mt-3 block">
                  <span className="mb-1 block text-ink-300">Carpeta de salida de los PDF de tarjetas</span>
                  <div className="flex gap-2">
                    <input
                      value={cfg.tarjetasOutputDir || ''}
                      onChange={(e) => patch({ tarjetasOutputDir: e.target.value })}
                      placeholder="Ej: D:\Pedidos tarjetas"
                      className="w-full rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm text-ink-100 outline-none focus:border-accent-500"
                    />
                    <button
                      type="button"
                      onClick={chooseTarjetasDir}
                      className="shrink-0 rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-xs text-ink-100 hover:bg-ink-700"
                    >
                      Elegir…
                    </button>
                  </div>
                  <span className="mt-1 block text-[10px] text-ink-500">
                    El PDF se guarda como <b>PR-&lt;presupuesto&gt; - Tarjetas &lt;cantidad&gt;u &lt;papel&gt;.pdf</b> (con <b>- LAMINAR</b> al final si el papel va laminado). La última hoja sale completa (25 tarjetas).
                  </span>
                </label>

                <details className="mt-2 text-[11px] text-ink-400">
                  <summary className="cursor-pointer text-ink-300">Volver a armar un pedido</summary>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      value={rearmarNumero}
                      onChange={(e) => setRearmarNumero(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') buscarArmadas(); }}
                      placeholder="N° de presupuesto (vacío = los últimos)"
                      className="w-56 rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100 outline-none focus:border-accent-500"
                    />
                    <button
                      type="button"
                      onClick={buscarArmadas}
                      disabled={buscandoArmadas}
                      className="rounded border border-ink-700 bg-ink-800 px-2 py-1 text-[11px] text-ink-100 hover:bg-ink-700 disabled:opacity-40"
                    >
                      {buscandoArmadas ? 'Buscando…' : 'Buscar armados'}
                    </button>
                  </div>
                  {armadas?.error && <div className="mt-1 text-red-300">No se pudo buscar: {armadas.error}</div>}
                  {armadas?.pedidos && armadas.pedidos.length === 0 && <div className="mt-1">No hay pedidos armados con ese número.</div>}
                  {armadas?.pedidos && armadas.pedidos.length > 0 && (
                    <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto">
                      {armadas.pedidos.map((p) => (
                        <li key={p.id} className="flex items-center gap-2 rounded bg-black/20 px-2 py-1">
                          <span className="min-w-0 flex-1">
                            <b className="text-ink-100">PR-{p.numero || p.id}</b>
                            {p.cantidad != null && <span className="ml-1">· {p.cantidad} u.</span>}
                            {p.created_at && <span className="ml-1">· {new Date(p.created_at).toLocaleDateString()}</span>}
                            {p.impreso && <span className="ml-1 text-ink-500">· impreso por TarjetasApp</span>}
                          </span>
                          <button
                            type="button"
                            onClick={() => volverAArmar(p)}
                            className="shrink-0 rounded border border-ink-700 bg-ink-800 px-2 py-0.5 text-[10px] text-ink-100 hover:bg-ink-700"
                          >
                            Volver a armar
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </details>

                <details className="mt-2 text-[11px] text-ink-400">
                  <summary className="cursor-pointer text-ink-300">Pasos para el cambio desde TarjetasApp</summary>
                  <ol className="mt-1 list-decimal space-y-0.5 pl-5">
                    {PASOS_CAMBIO_TARJETAS.map((p) => <li key={p}>{p}</li>)}
                  </ol>
                </details>
              </div>

              <div className="mt-3 flex items-center gap-4">
                <label className="flex items-center gap-2 text-xs text-ink-300">
                  <span>Revisar cada</span>
                  <input
                    type="number"
                    min="15"
                    value={cfg.pollSeconds}
                    onChange={(e) => patch({ pollSeconds: e.target.value })}
                    className="w-20 rounded border border-ink-700 bg-ink-800 px-2 py-1 text-center text-sm text-ink-100 outline-none focus:border-accent-500"
                  />
                  <span>segundos (mín. 15)</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-ink-300" title="Días que se guardan las fotos/recetas originales en el bucket después de procesar un pedido, antes de borrarlas. Da tiempo a detectar un pedido que salió mal. Apuntes (PDFs pesados) se borran igual al toque.">
                  <span>Guardar originales</span>
                  <input
                    type="number"
                    min="0"
                    max="90"
                    value={cfg.retentionDays}
                    onChange={(e) => patch({ retentionDays: e.target.value })}
                    className="w-16 rounded border border-ink-700 bg-ink-800 px-2 py-1 text-center text-sm text-ink-100 outline-none focus:border-accent-500"
                  />
                  <span>días</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-200">
                  <input
                    type="checkbox"
                    checked={!!cfg.activo}
                    onChange={(e) => patch({ activo: e.target.checked })}
                    className="h-4 w-4 accent-accent-500"
                  />
                  <span>Servicio activo</span>
                </label>
              </div>

              {/* Estado en vivo */}
              <div className="mt-4 rounded border border-ink-700 bg-ink-950/40 p-2 text-[11px] text-ink-300">
                <span className={status?.activo ? 'text-green-400' : 'text-ink-500'}>
                  ● {status?.activo ? 'Activo' : 'En pausa'}
                </span>
                {status?.busy && <span className="ml-3 text-accent-400">buscando…</span>}
                <span className="ml-3 text-ink-500">cada {status?.pollSeconds ?? cfg.pollSeconds}s</span>
                {status?.lastRun && (
                  <span className="ml-3 text-ink-500">
                    último: {new Date(status.lastRun).toLocaleTimeString()}
                  </span>
                )}
                {Array.isArray(status?.avisos) && status.avisos.map((a) => (
                  <div key={a} className="mt-1 text-red-400">⚠ {a}</div>
                ))}
                {Array.isArray(status?.errored) && status.errored.length > 0 && (
                  <div className="mt-1 text-amber-300">
                    ⚠ {status.errored.length} pedido(s) con error. Los que fallaron se reintentan solos cada hora.
                    Corregí lo que falte y apretá “Buscar ahora”, o si ya lo armaste a mano, “Ya lo resolví a mano”.
                    <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto">
                      {status.errored.map((e) => (
                        <li key={`${e.cola}:${e.id}`} className="flex items-start gap-2 rounded bg-black/20 px-2 py-1">
                          <span className="min-w-0 flex-1">
                            <b className="text-ink-100">PR-{e.numero || e.id}</b>
                            <span className="ml-1 text-ink-400">· {NOMBRE_COLA[e.cola] || e.cola}</span>
                            {e.tipo === 'sinMarcar'
                              ? <span className="ml-1 text-ink-400">(armado; falta marcarlo en la web)</span>
                              : (status?.activo === false && <span className="ml-1 text-ink-400">(de la última búsqueda a mano)</span>)}
                            <span className="block break-words text-amber-200/90">{e.error}</span>
                          </span>
                          {e.cola === 'tarjetas' && /\[FASE2_(IMPRESO|ACTIVA)\]/.test(e.error || '') && (
                            <button
                              type="button"
                              onClick={() => volverAArmar(e)}
                              className="shrink-0 rounded border border-ink-700 bg-ink-800 px-2 py-0.5 text-[10px] text-ink-100 hover:bg-ink-700"
                            >
                              Volver a armar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => resolverAMano(e)}
                            className="shrink-0 rounded border border-ink-700 bg-ink-800 px-2 py-0.5 text-[10px] text-ink-100 hover:bg-ink-700"
                          >
                            Ya lo resolví a mano
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Log */}
              <div
                ref={logBoxRef}
                className="mt-2 h-32 overflow-y-auto rounded border border-ink-800 bg-black/40 p-2 font-mono text-[10px] leading-relaxed text-ink-400"
              >
                {logs.length === 0 ? (
                  <span className="text-ink-600">Sin actividad todavía.</span>
                ) : (
                  logs.map((l, i) => (
                    <div
                      key={i}
                      className={l.level === 'error' ? 'text-red-400' : l.level === 'warn' ? 'text-amber-300' : ''}
                    >
                      {new Date(l.ts).toLocaleTimeString()} · {l.message}
                    </div>
                  ))
                )}
              </div>

              {feedback && <p className={`mt-2 text-xs ${fbColor}`}>{feedback.text}</p>}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-ink-700 p-4">
          <button
            type="button"
            onClick={testConnection}
            disabled={testing || !loaded}
            className="mr-auto rounded border border-ink-700 px-3 py-1 text-xs text-ink-200 hover:bg-ink-800 disabled:opacity-40"
          >
            {testing ? 'Probando…' : 'Probar conexión'}
          </button>
          <button
            type="button"
            onClick={pollNow}
            disabled={polling || !loaded}
            title={status?.activo === false
              ? 'Con el servicio en pausa, busca y procesa UNA vez (no se reanuda). Los pedidos con error de esta búsqueda se ven arriba.'
              : 'Busca pedidos ya y reintenta los que estaban esperando o en error.'}
            className="rounded border border-ink-700 px-3 py-1 text-xs text-ink-200 hover:bg-ink-800 disabled:opacity-40"
          >
            {polling ? 'Buscando…' : 'Buscar ahora'}
          </button>
          {onPublishCatalog && (
            <button
              type="button"
              onClick={publishCatalog}
              disabled={publishing || !loaded}
              title="Publica todas las planchas oficiales al catálogo (Supabase)"
              className="rounded border border-ink-700 px-3 py-1 text-xs text-ink-200 hover:bg-ink-800 disabled:opacity-40"
            >
              {publishing ? 'Publicando…' : 'Publicar catálogo'}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-ink-700 px-3 py-1 text-xs text-ink-200 hover:bg-ink-800"
          >
            Cerrar
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving || !loaded}
            className="rounded bg-accent-600 px-3 py-1 text-xs font-medium text-white hover:bg-accent-500 disabled:opacity-40"
          >
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    </div>
  );
}
