import { useEffect, useRef, useState } from 'react';
import { rasterizePdfPagesAt } from '../lib/pdfPreview.js';
import { cutsForStickerPage } from '../lib/stickerPageCuts.js';
import { rememberStickerPdf, stickerPdfBytesById } from '../lib/stickerPdfStore.js';
import {
  STICKER_MODES, STICKER_MARK_MARGIN_MM, orientPaper, fitsOnPaper, artOffset,
  suggestPaper, stickerPaperOptions, savedStickerPaper, paperOptionFor, defaultModes, shiftCuts, checkStickerPage, buildStickerTemplate,
  BORDE_MIN_MM, BORDE_MAX_MM, BORDE_PASO_MM, clampBordeMm,
} from '../lib/stickerSheets.js';

// PDF DE STICKERS DEL CLIENTE → trabajo para imprimir y cortar.
// Se elige el papel (el diseño va a tamaño exacto, centrado) y cómo se corta
// cada hoja: con la línea que mandó el cliente, o con una que hacemos nosotros.
//
// Props:
//   open
//   source   { name, bytes?: Uint8Array, pdfId?, receta? }
//            archivo recién elegido → bytes; trabajo ya abierto → pdfId + receta (lo elegido antes)
//   onConfirm(template)   plantilla lista (sin id) para abrir en una pestaña
//   onCancel()

const fmt = (v) => (Math.round(v * 10) / 10).toLocaleString('es-AR', { maximumFractionDigits: 1 }).replace('-', '−');

export default function StickerPdfModal({ open, source, presets, onConfirm, onCancel }) {
  const [estado, setEstado] = useState('leyendo'); // leyendo | listo | error
  const [error, setError] = useState(null);
  const [paginas, setPaginas] = useState([]);       // [{ widthMm, heightMm, cortes, miniatura }]
  const [paperId, setPaperId] = useState(null);
  const [modos, setModos] = useState([]);
  const [bordeMm, setBordeMm] = useState(2);
  const [tolerancia] = useState(32);
  const [resultado, setResultado] = useState({});   // índice → { clave, cortes, aviso } | { clave, calculando:true }
  const [grande, setGrande] = useState(null);       // índice de la hoja que se mira en grande
  const [armando, setArmando] = useState(false);
  const turno = useRef(0);

  const [bytes, setBytes] = useState(null);
  const [pdfId, setPdfId] = useState(null);
  const pdfKey = pdfId || '';

  // ---- Leer el PDF ----
  useEffect(() => {
    if (!open || !source) return undefined;
    let cancelado = false;
    setEstado('leyendo'); setError(null); setPaginas([]); setResultado({}); setGrande(null);
    setBytes(null); setPdfId(null);
    (async () => {
      try {
        // El archivo se guarda aparte (puede pesar decenas de MB) y se trabaja por id.
        let id = source.pdfId || null;
        let bytes = source.bytes || null; // eslint-disable-line no-shadow
        if (!id) {
          const g = await window.printlayout.stickers.storePdf(bytes);
          if (!g?.ok) throw new Error(g?.error || 'No se pudo guardar el PDF.');
          id = g.id;
          rememberStickerPdf(id, bytes);
        } else if (!bytes) {
          bytes = await stickerPdfBytesById(id);
        }
        if (cancelado) return;
        const r = await window.printlayout.stickers.parsePdf(id);
        if (cancelado) return;
        if (!r?.ok) throw new Error(r?.error || 'No se pudo leer el PDF.');
        const p0 = r.pages[0];
        const distintas = r.pages.some((p) => Math.abs(p.widthMm - p0.widthMm) > 0.5 || Math.abs(p.heightMm - p0.heightMm) > 0.5);
        if (distintas) throw new Error('Las hojas del PDF no son todas del mismo tamaño. Por ahora tienen que ser iguales.');
        const minis = await rasterizePdfPagesAt(bytes, { dpi: 55, format: 'image/jpeg', quality: 0.85, as: 'dataurl' });
        if (cancelado) return;
        const lista = r.pages.map((p, i) => ({ ...p, miniatura: minis[i]?.dataUrl || null }));
        const rec = source?.receta;
        setPaginas(lista);
        // Reabrir: el papel con que se armó (por medida). Nuevo: el más chico de los
        // tamaños de hoja de la app donde entra con lugar para las marcas.
        const opts = stickerPaperOptions(presets, savedStickerPaper(rec));
        setPaperId(paperOptionFor(opts, savedStickerPaper(rec)) || suggestPaper(p0.widthMm, p0.heightMm, opts));
        setModos(Array.isArray(rec?.modos) && rec.modos.length === lista.length ? rec.modos : defaultModes(lista));
        setBordeMm(Number.isFinite(rec?.bordeMm) ? clampBordeMm(rec.bordeMm) : 2);
        setBytes(bytes); setPdfId(id);
        setEstado('listo');
      } catch (e) {
        if (!cancelado) { setError(e.message || String(e)); setEstado('error'); }
      }
    })();
    return () => { cancelado = true; };
  }, [open, source]); // eslint-disable-line react-hooks/exhaustive-deps

  const artW = paginas[0]?.widthMm ?? 0;
  const artH = paginas[0]?.heightMm ?? 0;
  // Los tamaños de hoja de la app (los mismos que en grillas y "Tamaño de hoja").
  const papeles = stickerPaperOptions(presets, savedStickerPaper(source?.receta));
  const papelBase = papeles.find((p) => p.id === paperId) || papeles[0] || { id: null, nombre: '', w: 0, h: 0 };
  const paper = orientPaper(papelBase, artW, artH);
  const entra = artW > 0 && papelBase.w > 0 && fitsOnPaper(paper, artW, artH);
  const off = artOffset(paper, artW, artH);

  // ---- Calcular los cortes de cada hoja (de a una, sin trabar la ventana) ----
  const claveDe = (i) => {
    const m = modos[i];
    return m === 'contorno' || m === 'rectangulo' ? `${m}:${bordeMm}:${tolerancia}` : m;
  };
  useEffect(() => {
    if (estado !== 'listo' || !bytes) return undefined;
    const mio = ++turno.current;
    (async () => {
      for (let i = 0; i < paginas.length; i++) {
        if (turno.current !== mio) return;
        const clave = claveDe(i);
        const ya = resultadoRef.current[i];
        if (ya && ya.clave === clave && !ya.calculando) continue;
        setResultado((r) => ({ ...r, [i]: { clave, calculando: true, cortes: r[i]?.cortes || [] } }));
        let res;
        try {
          res = await cutsForStickerPage({
            bytes, pdfKey, pageIndex: i, artW, artH, modo: modos[i], bordeMm, tolerancia, lineasCliente: paginas[i].cortes,
          });
        } catch (e) {
          res = { cortes: [], aviso: `No se pudo calcular el corte: ${e.message || e}` };
        }
        if (turno.current !== mio) return;
        setResultado((r) => ({ ...r, [i]: { clave, cortes: res.cortes, aviso: res.aviso } }));
      }
    })();
    return undefined;
  }, [estado, modos, bordeMm, tolerancia, paginas]); // eslint-disable-line react-hooks/exhaustive-deps
  const resultadoRef = useRef(resultado);
  resultadoRef.current = resultado;

  if (!open) return null;

  const calculando = paginas.some((_, i) => !resultado[i] || resultado[i].calculando || resultado[i].clave !== claveDe(i));
  const totalCortes = paginas.reduce((s, _, i) => s + (resultado[i]?.cortes?.length || 0), 0);
  const avisoDe = (i) => {
    const r = resultado[i];
    if (!r || r.calculando) return null;
    if (r.aviso) return r.aviso;
    if (!entra) return null;
    return checkStickerPage(shiftCuts(r.cortes, off.x, off.y), paper, STICKER_MARK_MARGIN_MM)[0] || null;
  };
  const ponerModo = (i, m) => setModos((prev) => prev.map((x, k) => (k === i ? m : x)));
  const ponerATodas = (m, soloSinLinea) => setModos((prev) => prev.map((x, k) => {
    const tieneLinea = (paginas[k]?.cortes?.length ?? 0) > 0;
    if (soloSinLinea && tieneLinea) return x;
    if (m === 'cliente' && !tieneLinea) return x;
    return m;
  }));
  const hayConLinea = paginas.some((p) => p.cortes.length > 0);
  const haySinLinea = paginas.some((p) => p.cortes.length === 0);
  const usaBorde = modos.some((m) => m === 'contorno' || m === 'rectangulo');

  const crear = async () => {
    if (armando || calculando || !entra) return;
    setArmando(true);
    try {
      const nombre = (source?.name || 'Stickers').replace(/\.pdf$/i, '');
      const tpl = buildStickerTemplate({
        name: nombre,
        pdfId,
        paginas,
        paper,
        cortesArte: paginas.map((_, i) => resultado[i]?.cortes || []),
        receta: { paperId: papelBase.id, papel: { w: papelBase.w, h: papelBase.h, label: papelBase.nombre }, modos, bordeMm, tolerancia },
      });
      onConfirm?.(tpl);
    } finally {
      setArmando(false);
    }
  };

  // Una hoja dibujada: papel + arte en su lugar + cortes + marcas.
  const Hoja = ({ i, alto }) => {
    const r = resultado[i];
    const k = alto / paper.h;
    const m = STICKER_MARK_MARGIN_MM;
    const cortes = r?.cortes || [];
    return (
      <div className="relative shrink-0 bg-white shadow" style={{ width: paper.w * k, height: alto }}>
        {paginas[i].miniatura && (
          <img
            src={paginas[i].miniatura}
            alt=""
            draggable={false}
            className="absolute select-none"
            style={{ left: off.x * k, top: off.y * k, width: artW * k, height: artH * k, maxWidth: 'none' }}
          />
        )}
        <svg viewBox={`0 0 ${paper.w} ${paper.h}`} className="absolute inset-0 h-full w-full">
          {cortes.map((poly, n) => (
            <polyline
              key={n}
              points={poly.map(([x, y]) => `${x + off.x},${y + off.y}`).join(' ')}
              fill="none"
              stroke="#e11d8f"
              strokeWidth={Math.max(0.35, 1.4 / k)}
            />
          ))}
          {cortes.length > 0 && [[m, m], [paper.w - m, m], [m, paper.h - m], [paper.w - m, paper.h - m]].map(([x, y], n) => (
            <circle key={`m${n}`} cx={x} cy={y} r="2.5" fill="#000" />
          ))}
        </svg>
        {(!r || r.calculando) && modos[i] !== 'ninguno' && (
          <div className="absolute inset-0 flex items-center justify-center bg-white/60 text-[11px] font-medium text-slate-700">Calculando…</div>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" data-ventana="stickers-pdf">
      <div
        className="flex max-h-[94vh] w-[min(1180px,96vw)] flex-col rounded-lg border border-ink-700 bg-ink-900 shadow-2xl"
        onKeyDown={(e) => { if (e.key === 'Escape') { if (grande != null) setGrande(null); else onCancel?.(); } }}
      >
        <div className="flex items-center justify-between border-b border-ink-700 px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold text-ink-100">PDF del cliente para cortar</h3>
            <p className="text-[11px] text-ink-400">
              {source?.name || ''}{paginas.length ? ` · ${paginas.length} ${paginas.length === 1 ? 'hoja' : 'hojas'} de ${fmt(artW)} × ${fmt(artH)} mm` : ''}
            </p>
          </div>
          <button type="button" onClick={onCancel} className="text-ink-400 hover:text-ink-100" title="Cerrar (Esc)">✕</button>
        </div>

        {estado === 'leyendo' && <div className="p-10 text-center text-sm text-ink-300" data-estado="leyendo">Leyendo el PDF…</div>}
        {estado === 'error' && (
          <div className="p-8 text-center text-sm text-red-300" data-estado="error">
            {error}
            <div className="mt-4"><button type="button" onClick={onCancel} className="rounded border border-ink-700 px-3 py-1 text-xs text-ink-200 hover:bg-ink-800">Cerrar</button></div>
          </div>
        )}

        {estado === 'listo' && (
          <>
            {/* Opciones */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-ink-700 px-4 py-2.5 text-xs text-ink-200" data-barra="opciones">
              <label className="flex items-center gap-2" title="El diseño va a tamaño exacto, centrado en este papel. Las marcas del plotter y el QR van en el margen que sobra.">
                <span className="text-ink-400">Se imprime en</span>
                <select
                  name="papelStickers"
                  value={papelBase.id || ''}
                  onChange={(e) => setPaperId(e.target.value)}
                  className="rounded border border-ink-700 bg-ink-950 px-2 py-1 text-ink-100 outline-none focus:border-accent-500"
                >
                  {papeles.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                </select>
              </label>
              {usaBorde && (
                <span className="flex items-center gap-1.5" title="Aire entre el dibujo y la línea de corte, en las hojas donde el corte lo hacemos nosotros. En negativo el corte entra en el dibujo (no queda filete blanco).">
                  <span className="text-ink-400">{bordeMm < 0 ? 'Corte hacia adentro' : 'Borde alrededor'}</span>
                  <button type="button" data-borde="menos" disabled={bordeMm <= BORDE_MIN_MM} onClick={() => setBordeMm((v) => clampBordeMm(v - BORDE_PASO_MM))} className="h-6 w-6 rounded border border-ink-700 bg-ink-800 leading-none hover:border-accent-500 disabled:opacity-40">−</button>
                  <span className="w-14 rounded border border-ink-700 bg-ink-950 px-1.5 py-1 text-right tabular-nums" data-campo="borde">{fmt(bordeMm)} mm</span>
                  <button type="button" data-borde="mas" disabled={bordeMm >= BORDE_MAX_MM} onClick={() => setBordeMm((v) => clampBordeMm(v + BORDE_PASO_MM))} className="h-6 w-6 rounded border border-ink-700 bg-ink-800 leading-none hover:border-accent-500 disabled:opacity-40">+</button>
                </span>
              )}
              {haySinLinea && (
                <span className="flex items-center gap-1.5">
                  <span className="text-ink-400">Hojas sin línea del cliente:</span>
                  <button type="button" data-todas="contorno" onClick={() => ponerATodas('contorno', true)} className="rounded border border-ink-700 px-2 py-0.5 hover:border-accent-500">por el contorno</button>
                  <button type="button" data-todas="rectangulo" onClick={() => ponerATodas('rectangulo', true)} className="rounded border border-ink-700 px-2 py-0.5 hover:border-accent-500">rectángulo</button>
                </span>
              )}
              {hayConLinea && (
                <span className="text-ink-500">La línea del cliente se respeta tal cual (también sale impresa, como en su archivo).</span>
              )}
            </div>

            {!entra && (
              <div className="border-b border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-200" data-aviso="no-entra">
                El diseño ({fmt(artW)} × {fmt(artH)} mm) no entra en ese papel. Elegí uno más grande.
              </div>
            )}

            {/* Hojas */}
            <div className="min-h-0 flex-1 overflow-auto bg-ink-950 p-4">
              <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
                {paginas.map((p, i) => {
                  const r = resultado[i];
                  const aviso = avisoDe(i);
                  return (
                    <div key={i} className="flex flex-col items-center gap-2 rounded border border-ink-700 bg-ink-900 p-2.5" data-hoja={i}>
                      <button type="button" onClick={() => setGrande(i)} title="Ver en grande" className="cursor-zoom-in">
                        <Hoja i={i} alto={300} />
                      </button>
                      <div className="flex w-full items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-ink-100">Hoja {i + 1}</span>
                        <span className="text-ink-400" data-campo="cantidad">
                          {r && !r.calculando ? `${r.cortes.length} ${r.cortes.length === 1 ? 'corte' : 'cortes'}` : '…'}
                        </span>
                      </div>
                      <select
                        name={`modoHoja${i}`}
                        value={modos[i]}
                        onChange={(e) => ponerModo(i, e.target.value)}
                        className="w-full rounded border border-ink-700 bg-ink-950 px-2 py-1 text-xs text-ink-100 outline-none focus:border-accent-500"
                      >
                        {STICKER_MODES.filter((m) => m.id !== 'cliente' || p.cortes.length > 0).map((m) => (
                          <option key={m.id} value={m.id}>{m.id === 'cliente' ? `${m.nombre} (${p.cortes.length})` : m.nombre}</option>
                        ))}
                      </select>
                      {aviso && <div className="w-full rounded border border-amber-500/50 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200" data-aviso="hoja">{aviso}</div>}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-ink-700 px-4 py-3">
              <span className="text-[11px] text-ink-400" data-campo="resumen">
                {calculando ? 'Calculando los cortes…' : `${totalCortes} cortes en total · papel ${fmt(paper.w)} × ${fmt(paper.h)} mm · margen ${fmt(off.x)} mm a los costados y ${fmt(off.y)} mm arriba y abajo`}
              </span>
              <div className="flex gap-2">
                <button type="button" onClick={onCancel} className="rounded border border-ink-700 px-3 py-1.5 text-xs text-ink-200 hover:bg-ink-800">Cancelar</button>
                <button
                  type="button"
                  data-accion="crear-stickers"
                  onClick={crear}
                  disabled={calculando || armando || !entra}
                  className="rounded bg-accent-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-accent-500 disabled:opacity-40"
                >
                  {source?.receta ? 'Aplicar' : 'Abrir el trabajo'}
                </button>
              </div>
            </div>
          </>
        )}

        {grande != null && estado === 'listo' && (
          <div
            className="absolute inset-0 z-10 flex cursor-zoom-out items-center justify-center bg-black/85 p-6"
            onClick={() => setGrande(null)}
            data-vista="hoja-grande"
          >
            <Hoja i={grande} alto={Math.max(300, (typeof window !== 'undefined' ? window.innerHeight : 800) - 90)} />
          </div>
        )}
      </div>
    </div>
  );
}
