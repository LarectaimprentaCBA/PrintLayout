import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import ImageCropModal from './ImageCropModal.jsx';
import { cropBest } from '../lib/cropBest.js';
import {
  autoTrimFile, croppedFile, fileToImage, formatSizeMm, originalOf, resolveFileSizeMm,
} from '../lib/packFiles.js';

// Las imágenes que se van a acomodar, a la vista, para poder RECORTARLAS antes
// de armar la hoja (el cliente manda una A4 con el diseño de 5 cm en el medio).
//
//   · Tocar una imagen abre la ventana de recortar de siempre.
//   · "Quitar el borde vacío" saca solo el blanco de alrededor de todas.
//   · Las recortadas quedan marcadas y se pueden volver a como estaban.
//
// `files` siguen siendo File; al recortar se reemplaza el archivo y se avisa con
// onFilesChange(nuevaLista). `dims` son las medidas en px que ya leyó el modal.
export default function PackFilesStrip({
  files = [], dims = null, onFilesChange, fixedDim = null, onUseSizeMm,
}) {
  const [urls, setUrls] = useState([]);
  const [sizes, setSizes] = useState([]);      // mm reales por archivo (o null)
  const [opening, setOpening] = useState(-1);  // índice que se está abriendo
  const [crop, setCrop] = useState(null);      // { idx, image }
  const [trim, setTrim] = useState(null);      // { done, total } mientras corre
  const [msg, setMsg] = useState(null);        // { kind, text }

  // Miniaturas.
  useEffect(() => {
    const u = files.map((f) => URL.createObjectURL(f));
    setUrls(u);
    return () => { for (const x of u) URL.revokeObjectURL(x); };
  }, [files]);

  // Tamaño real de cada una, cuando el archivo lo dice.
  useEffect(() => {
    let vivo = true;
    if (!Array.isArray(dims) || dims.length !== files.length) { setSizes([]); return undefined; }
    (async () => {
      const out = [];
      for (let i = 0; i < files.length; i++) {
        out.push(await resolveFileSizeMm(files[i], dims[i]?.naturalWidth, dims[i]?.naturalHeight));
      }
      if (vivo) setSizes(out);
    })();
    return () => { vivo = false; };
  }, [files, dims]);

  // Con la ventana de recortar abierta, Escape cierra SOLO esa ventana (no el
  // acomodar que está abajo).
  useEffect(() => {
    if (!crop) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      e.preventDefault();
      setCrop(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [crop]);

  const busy = opening >= 0 || !!trim;
  const recortadas = useMemo(() => files.filter((f) => !!originalOf(f)).length, [files]);

  // ¿Todas declaran la misma medida en el lado que se fija? → se ofrece usarla.
  const medidaComun = useMemo(() => {
    if (!onUseSizeMm || !fixedDim || !files.length || sizes.length !== files.length) return null;
    if (sizes.some((s) => !s)) return null;
    const v = sizes.map((s) => Math.round((fixedDim === 'ancho' ? s.w : s.h) * 10) / 10);
    return v.every((x) => Math.abs(x - v[0]) <= 0.2) ? v[0] : null;
  }, [onUseSizeMm, fixedDim, files, sizes]);

  const abrir = async (idx) => {
    if (busy) return;
    setMsg(null);
    setOpening(idx);
    try {
      const image = await fileToImage(files[idx]);
      setCrop({ idx, image: { ...image, id: `pf_${idx}` } });
    } catch (err) {
      setMsg({ kind: 'error', text: err?.message || 'No se pudo abrir la imagen.' });
    } finally {
      setOpening(-1);
    }
  };

  const reemplazar = (cambios) => {
    // cambios: Map(índice → File nuevo)
    if (!cambios.size) return;
    onFilesChange?.(files.map((f, i) => (cambios.has(i) ? cambios.get(i) : f)));
  };

  const alRecortar = async (idx, updates) => {
    try {
      const nuevo = await croppedFile(files[idx], updates);
      reemplazar(new Map([[idx, nuevo]]));
      setMsg(null);
    } catch (err) {
      setMsg({ kind: 'error', text: err?.message || 'No se pudo guardar el recorte.' });
    }
  };

  const alRecortarTodas = async (entries) => {
    const cambios = new Map();
    for (const en of entries || []) {
      const idx = Number(String(en?.id || '').replace('pf_', ''));
      if (!Number.isInteger(idx) || !files[idx] || !en?.updates?.dataUrl) continue;
      try { cambios.set(idx, await croppedFile(files[idx], en.updates)); } catch { /* esa queda como estaba */ }
    }
    reemplazar(cambios);
    setMsg(cambios.size
      ? { kind: 'ok', text: `Mismo recorte aplicado a ${cambios.size} ${cambios.size === 1 ? 'imagen' : 'imágenes'}.` }
      : null);
  };

  const deshacer = (idx) => {
    const orig = originalOf(files[idx]);
    if (!orig || busy) return;
    reemplazar(new Map([[idx, orig]]));
    setMsg(null);
  };

  const quitarBordes = async () => {
    if (busy) return;
    const pendientes = files.map((f, i) => i).filter((i) => !originalOf(files[i]));
    if (!pendientes.length) return;
    setMsg(null);
    setTrim({ done: 0, total: pendientes.length });
    const cambios = new Map();
    let sinBorde = 0;
    try {
      for (let k = 0; k < pendientes.length; k++) {
        const i = pendientes[k];
        try {
          const nuevo = await autoTrimFile(files[i], cropBest);
          if (nuevo) cambios.set(i, nuevo); else sinBorde++;
        } catch { sinBorde++; }
        setTrim({ done: k + 1, total: pendientes.length });
      }
    } finally {
      setTrim(null);
    }
    reemplazar(cambios);
    const n = cambios.size;
    if (n && !sinBorde) {
      setMsg({ kind: 'ok', text: n === 1 ? 'Listo: se le sacó el borde vacío.' : `Listo: se les sacó el borde vacío a las ${n}.` });
    } else if (n) {
      setMsg({ kind: 'ok', text: `Se recortaron ${n}. En ${sinBorde} no se encontró un borde liso: tocalas para recortarlas a mano.` });
    } else {
      setMsg({ kind: 'aviso', text: 'No se encontró un borde liso para sacar. Tocá la imagen para recortarla a mano.' });
    }
  };

  // Las demás imágenes, para "Aplicar a todas": se abren recién si hace falta.
  const paraTodas = useMemo(() => {
    if (!crop) return [];
    return files.map((f, i) => (i === crop.idx
      ? crop.image
      : { id: `pf_${i}`, name: f.name, cargar: async () => ({ ...(await fileToImage(f)), id: `pf_${i}` }) }));
  }, [crop, files]);

  if (!files.length) return null;

  return (
    <div data-panel="imagenes-acomodar" className="w-full rounded border border-ink-700 bg-ink-800/50 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-ink-200">
          Imágenes ({files.length})
          {recortadas > 0 && (
            <span className="ml-1.5 font-normal text-accent-300">
              · {recortadas} recortada{recortadas === 1 ? '' : 's'}
            </span>
          )}
        </span>
        <button
          type="button"
          data-accion="quitar-borde"
          onClick={quitarBordes}
          disabled={busy || recortadas === files.length}
          title="Saca solo el blanco (o el color liso) que rodea al diseño, en todas las imágenes que todavía no están recortadas."
          className="rounded border border-ink-600 px-2 py-1 text-[11px] text-ink-100 hover:bg-ink-700 disabled:opacity-40"
        >
          {trim ? `Recortando ${trim.done}/${trim.total}…` : 'Quitar el borde vacío'}
        </button>
      </div>
      <p className="mt-1 text-[10px] leading-snug text-ink-400">
        Si el diseño viene chico en el medio de una hoja, recortalo antes de acomodar:
        tocá la imagen, o usá el botón para sacarle el blanco de alrededor.
      </p>

      <div className="mt-2 grid max-h-64 grid-cols-3 gap-2 overflow-y-auto pr-0.5">
        {files.map((f, i) => {
          const recortada = !!originalOf(f);
          const mm = sizes[i] || null;
          return (
            <div key={`${i}-${f.name}-${f.size}`} data-imagen={i} data-recortada={recortada ? '1' : '0'} className="min-w-0">
              <div
                className={`group relative aspect-square overflow-hidden rounded border bg-white ${
                  recortada ? 'border-accent-500' : 'border-ink-600'
                }`}
              >
                <button
                  type="button"
                  data-accion="recortar"
                  onClick={() => abrir(i)}
                  disabled={busy}
                  title={`${f.name} — tocá para recortarla`}
                  className="absolute inset-0 flex items-center justify-center disabled:cursor-wait"
                >
                  {urls[i] && (
                    <img
                      src={urls[i]}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                      className="max-h-full max-w-full object-contain"
                    />
                  )}
                  <span className="absolute inset-x-0 bottom-0 bg-ink-900/80 py-0.5 text-center text-[10px] font-medium text-white">
                    {opening === i ? 'Abriendo…' : recortada ? 'Recortada · cambiar' : 'Recortar'}
                  </span>
                </button>
                {recortada && (
                  <button
                    type="button"
                    data-accion="deshacer-recorte"
                    onClick={() => deshacer(i)}
                    disabled={busy}
                    title="Volver a la imagen entera, como se subió"
                    className="absolute right-0.5 top-0.5 rounded bg-ink-900/85 px-1 text-[11px] leading-4 text-white hover:bg-red-600"
                  >
                    ↺
                  </button>
                )}
              </div>
              <div className="mt-0.5 truncate text-center text-[10px] text-ink-400" title={f.name}>
                {mm ? <span data-campo="medida-real" className="text-ink-200">{formatSizeMm(mm)}</span> : f.name}
              </div>
            </div>
          );
        })}
      </div>

      {medidaComun != null && (
        <div data-campo="medida-comun" className="mt-2 flex items-center justify-between gap-2 border-t border-ink-700 pt-2 text-[11px] text-ink-300">
          <span>
            Según el archivo {files.length === 1 ? 'mide' : 'miden'}{' '}
            <span className="font-semibold text-ink-100">{String(medidaComun).replace('.', ',')} mm</span>{' '}
            de {fixedDim === 'ancho' ? 'ancho' : 'alto'}.
          </span>
          <button
            type="button"
            data-accion="usar-medida"
            onClick={() => onUseSizeMm(medidaComun)}
            className="shrink-0 rounded border border-accent-500 px-2 py-0.5 text-accent-200 hover:bg-accent-500/15"
          >
            Usar esa medida
          </button>
        </div>
      )}

      {msg && (
        <p
          data-aviso="imagenes"
          className={`mt-2 text-[11px] leading-snug ${
            msg.kind === 'error' ? 'text-red-300' : msg.kind === 'aviso' ? 'text-amber-300' : 'text-accent-300'
          }`}
        >
          {msg.text}
        </p>
      )}

      {crop && createPortal(
        <ImageCropModal
          open
          image={crop.image}
          sheetImages={paraTodas}
          applyAllHint={`Aplica este mismo recorte (el mismo lugar de la hoja) a las ${files.length} imágenes que vas a acomodar.`}
          onApply={(updates) => alRecortar(crop.idx, updates)}
          onApplyAll={alRecortarTodas}
          onClose={() => setCrop(null)}
        />,
        document.body,
      )}
    </div>
  );
}
