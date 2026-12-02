import { useEffect, useMemo, useRef, useState } from 'react';
import {
  normLabelText, sheetOf, withSheet, clampSizePt, layoutLabel, layoutBox,
  explicitLines, lineSizeOf, withLineSize, stepSizePt,
} from '../lib/labelText.js';
import { listLabelFonts, defaultFont, fontKey } from '../lib/labelTextFonts.js';
import { useLabelFont } from './LabelTextLayer.jsx';

// Panel "Texto en la etiqueta": el mismo diseño repetido en la hoja y un texto
// distinto en cada hoja (misma etiqueta, distintos productos).
//
//   · Arriba, lo que es igual para todas las hojas: tipografía, color,
//     alineación y el recuadro donde va el texto.
//   · Abajo, la lista de hojas: cada una con SU texto y SU tamaño de letra.
export default function LabelTextPanel({
  template, cell, pageCount, currentPage, onPageChange,
  onChange, onAddSheet, onRemoveSheet, editingBox, onToggleEditBox, embedded = false,
}) {
  const lt = useMemo(() => normLabelText(template?.labelText, cell), [template?.labelText, cell]);
  const [fuentes, setFuentes] = useState(null); // { lib, windows, error? }
  const [subiendo, setSubiendo] = useState(false);
  const [aviso, setAviso] = useState(null);
  const { font, error: errorFuente } = useLabelFont(lt.on ? lt.font : null);
  const filaRef = useRef(null);

  // La lista de tipografías se pide recién cuando se prende el texto.
  useEffect(() => {
    if (!lt.on || fuentes) return undefined;
    let dead = false;
    listLabelFonts().then((l) => { if (!dead) setFuentes(l); });
    return () => { dead = true; };
  }, [lt.on, fuentes]);

  // Sin tipografía elegida todavía: arranca con Arial (o la primera que haya).
  useEffect(() => {
    if (!lt.on || lt.font || !fuentes) return;
    const d = defaultFont(fuentes);
    if (d) onChange({ ...lt, font: d });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lt.on, lt.font, fuentes]);

  // Al cambiar de hoja, que su renglón quede a la vista.
  useEffect(() => {
    try { filaRef.current?.scrollIntoView({ block: 'nearest' }); } catch { /* noop */ }
  }, [currentPage]);

  const set = (patch) => onChange({ ...lt, ...patch });
  const total = Math.max(1, pageCount || 1);
  const hojas = Array.from({ length: total }, (_, i) => sheetOf(lt, i));

  // Cómo entra cada texto (para avisar cuando la letra se achicó sola).
  const entra = useMemo(() => {
    if (!font) return [];
    const vb = layoutBox(lt.box, lt.rot);
    return hojas.map((h) => (h.text.trim()
      ? layoutLabel({ text: h.text, sizePt: h.sizePt, lineSizes: h.lineSizes, boxWmm: vb.w, boxHmm: vb.h, measurePt: font.measure })
      : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [font, lt.box.w, lt.box.h, lt.rot, lt.sheets, lt.sizePt, total]);

  const subirTipografia = async () => {
    setSubiendo(true);
    setAviso(null);
    try {
      const r = await window.printlayout.rotulos.fontAdd();
      if (r?.ok && r.font) {
        const l = await listLabelFonts({ refresh: true });
        setFuentes(l);
        set({ font: { src: 'lib', id: r.font.id, name: r.font.familia || r.font.id } });
      } else if (r && !r.canceled) {
        setAviso(r.error || 'No se pudo cargar la tipografía.');
      }
    } catch (err) {
      setAviso(err.message || 'No se pudo cargar la tipografía.');
    } finally {
      setSubiendo(false);
    }
  };

  const elegida = fontKey(lt.font);
  const todas = fuentes ? [...fuentes.lib, ...fuentes.windows] : [];
  const estaEnLista = !elegida || todas.some((f) => fontKey(f) === elegida);
  const fmtPt = (v) => String(Math.round(v * 10) / 10).replace('.', ',');

  return (
    <div className={embedded ? 'space-y-2 text-xs' : 'space-y-2 rounded border border-accent-500/30 bg-accent-500/5 p-2 text-xs'} data-panel="texto-etiqueta">
      <label className="flex cursor-pointer items-center justify-between gap-2">
        <span className={embedded ? 'text-ink-300' : 'font-semibold text-ink-100'}>{embedded ? 'Poner texto en cada etiqueta' : 'Texto en la etiqueta'}</span>
        <input
          type="checkbox"
          name="textoEtiquetaOn"
          checked={lt.on}
          onChange={(e) => {
            const on = e.target.checked;
            onChange({ ...lt, on });
            onToggleEditBox?.(on);
          }}
          className="h-3.5 w-3.5 accent-accent-500"
        />
      </label>
      {!lt.on ? (
        <p className="text-[10px] leading-snug text-ink-500">
          Para la misma etiqueta con distintos productos: escribís un texto distinto en cada hoja (por ejemplo el sabor) y sale en todas las etiquetas de esa hoja.
        </p>
      ) : (
        <>
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-ink-400">Tipografía</span>
              <button
                type="button"
                onClick={subirTipografia}
                disabled={subiendo}
                className="rounded border border-ink-700 bg-ink-800 px-1.5 py-0.5 text-[10px] text-ink-300 hover:border-accent-500 hover:text-white disabled:opacity-50"
                title="Cargar un archivo .ttf u .otf que no esté instalado en Windows"
              >
                {subiendo ? 'Cargando…' : 'Subir otra…'}
              </button>
            </div>
            <select
              name="textoEtiquetaFuente"
              value={elegida}
              onChange={(e) => {
                const f = todas.find((x) => fontKey(x) === e.target.value);
                if (f) set({ font: f });
              }}
              className="w-full rounded border border-ink-700 bg-ink-800 px-1.5 py-1 text-xs text-ink-100 outline-none focus:border-accent-500"
            >
              {!fuentes && <option value={elegida}>{lt.font?.name || 'Buscando tipografías…'}</option>}
              {fuentes && !estaEnLista && <option value={elegida}>{lt.font?.name || lt.font?.id} (no está en esta PC)</option>}
              {fuentes && fuentes.lib.length > 0 && (
                <optgroup label="Subidas">
                  {fuentes.lib.map((f) => <option key={fontKey(f)} value={fontKey(f)}>{f.name}</option>)}
                </optgroup>
              )}
              {fuentes && fuentes.windows.length > 0 && (
                <optgroup label="De Windows">
                  {fuentes.windows.map((f) => <option key={fontKey(f)} value={fontKey(f)}>{f.name}</option>)}
                </optgroup>
              )}
            </select>
            {(errorFuente || aviso) && (
              <p className="text-[10px] leading-snug text-red-300" data-aviso="fuente">
                {aviso || `No se puede usar esta tipografía: ${errorFuente} Elegí otra o subila.`}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-ink-400">Color</span>
            <span className="inline-flex items-center gap-2">
              <input
                type="color"
                name="textoEtiquetaColor"
                value={lt.color}
                onChange={(e) => set({ color: e.target.value })}
                className="h-6 w-8 cursor-pointer rounded border border-ink-700 bg-ink-800 p-0"
              />
              <span className="flex gap-0.5 rounded border border-ink-700 bg-ink-800 p-0.5">
                {[['left', 'Izq.'], ['center', 'Centro'], ['right', 'Der.']].map(([v, lbl]) => (
                  <button
                    key={v}
                    type="button"
                    data-alinear={v}
                    onClick={() => set({ align: v })}
                    className={`rounded px-1.5 py-0.5 text-[10px] ${lt.align === v ? 'bg-accent-600 text-white' : 'text-ink-300 hover:bg-ink-700'}`}
                  >
                    {lbl}
                  </button>
                ))}
              </span>
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-ink-400">Sentido</span>
            <button
              type="button"
              data-accion="girar-texto"
              data-giro={lt.rot}
              onClick={() => set({ rot: (lt.rot + 90) % 360 })}
              className="rounded border border-ink-700 bg-ink-800 px-2 py-0.5 text-[11px] text-ink-200 hover:border-accent-500"
              title="Gira el texto un cuarto de vuelta (para etiquetas puestas de costado)"
            >
              ⟳ {lt.rot === 0 ? 'Derecho' : lt.rot === 90 ? 'De arriba hacia abajo' : lt.rot === 180 ? 'Cabeza abajo' : 'De abajo hacia arriba'}
            </button>
          </div>

          <div className="space-y-1">
            <button
              type="button"
              data-accion="mover-recuadro"
              onClick={() => onToggleEditBox?.(!editingBox)}
              className={`w-full rounded border px-2 py-1 text-xs ${editingBox ? 'border-sky-400 bg-sky-500/20 text-white' : 'border-ink-700 bg-ink-800 text-ink-200 hover:border-accent-500'}`}
            >
              {editingBox ? 'Listo, dejar el recuadro ahí' : 'Mover / agrandar el recuadro'}
            </button>
            <p className="text-[10px] leading-snug text-ink-500">
              {editingBox
                ? 'Arrastralo sobre la etiqueta marcada en celeste. Tiradores como en Corel: lado = ese lado, esquina = proporcional, Alt = libre, Shift = desde el centro.'
                : `El texto va en un recuadro de ${fmtPt(lt.box.w)} × ${fmtPt(lt.box.h)} mm, en el mismo lugar de cada etiqueta.`}
            </p>
          </div>

          <div className="border-t border-ink-700 pt-2">
            <div className="mb-1 flex items-center justify-between">
              <span className="font-semibold uppercase tracking-wide text-[10px] text-ink-400">Un texto por hoja</span>
              <span className="text-[10px] text-ink-500">{total} {total === 1 ? 'hoja' : 'hojas'}</span>
            </div>
            <div className="space-y-1.5">
              {hojas.map((h, i) => {
                const actual = i === currentPage;
                const lay = entra[i];
                const renglones = explicitLines(h.text);
                return (
                  <div
                    key={i}
                    ref={actual ? filaRef : null}
                    data-hoja-texto={i}
                    className={`rounded border p-1.5 ${actual ? 'border-accent-500 bg-ink-800' : 'border-ink-700 bg-ink-900'}`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onPageChange?.(i)}
                        className={`text-[11px] font-semibold ${actual ? 'text-accent-300' : 'text-ink-300 hover:text-white'}`}
                        title="Ver esta hoja"
                      >
                        Hoja {i + 1}{actual ? ' · viéndola' : ''}
                      </button>
                      {total > 1 && (
                        <button
                          type="button"
                          data-accion="quitar-hoja"
                          onClick={() => onRemoveSheet?.(i)}
                          className="rounded px-1 text-[11px] text-ink-500 hover:bg-red-500/20 hover:text-red-300"
                          title="Quitar esta hoja"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                    <textarea
                      name={`textoHoja${i}`}
                      rows={2}
                      value={h.text}
                      placeholder="Lo que va escrito en esta hoja"
                      onFocus={() => { if (!actual) onPageChange?.(i); }}
                      onChange={(e) => onChange(withSheet(lt, i, { text: e.target.value }))}
                      className="w-full resize-y rounded border border-ink-700 bg-ink-950 px-1.5 py-1 text-xs text-ink-100 outline-none focus:border-accent-500"
                    />
                    {renglones.length > 1 ? (
                      // Texto partido con Enter: cada renglón con SU tamaño (título
                      // grande + detalle chico). El que no entra de ancho se achica
                      // él solo, sin arrastrar a los demás.
                      <div className="mt-1 space-y-1" data-campo="tamanoRenglones">
                        <span className="block text-ink-400">Tamaño de cada renglón</span>
                        {renglones.map((txt, k) => {
                          const v = lineSizeOf(h, k);
                          // Si el renglón está achicado, − / + parten del tamaño REAL.
                          const mover = (dir) => onChange(withLineSize(lt, i, k, stepSizePt(v, lay?.sizes?.[k], dir)));
                          return (
                            <div key={k} data-renglon={k}>
                              <div className="flex items-center justify-between gap-2">
                                <span className="min-w-0 flex-1 truncate text-[11px] text-ink-300" title={txt}>
                                  {k + 1}. {txt || <span className="text-ink-500">(renglón vacío)</span>}
                                </span>
                                <span className="inline-flex shrink-0 items-center gap-1">
                                  <PasoBtn label="−" title="Este renglón más chico" onStep={() => mover(-1)} />
                                  <PtNumber
                                    name={`tamanoHoja${i}Renglon${k}`}
                                    value={v}
                                    onCommit={(n) => onChange(withLineSize(lt, i, k, n))}
                                  />
                                  <PasoBtn label="+" title="Este renglón más grande" onStep={() => mover(1)} />
                                  <span className="text-[10px] text-ink-500">pt</span>
                                </span>
                              </div>
                              {lay?.shrunkLines?.[k] && txt && (
                                <p className="text-[10px] leading-snug text-amber-300" data-aviso="achicado">
                                  No entra a {fmtPt(lay.requested?.[k] ?? v)} pt: sale a {fmtPt(lay.sizes[k])} pt.
                                </p>
                              )}
                            </div>
                          );
                        })}
                        {lay?.shrunk && !h.lineSizes && (
                          <p className="text-[10px] leading-snug text-ink-500">
                            Hoy los renglones se achican juntos. Tocá el tamaño de uno y cada renglón se acomoda por separado.
                          </p>
                        )}
                      </div>
                    ) : (
                      <>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span className="text-ink-400">Tamaño</span>
                          <span className="inline-flex items-center gap-1">
                            <PasoBtn label="−" title="Letra más chica" onStep={() => onChange(withSheet(lt, i, { sizePt: stepSizePt(h.sizePt, lay?.fontSizePt, -1) }))} />
                            <PtNumber
                              name={`tamanoHoja${i}`}
                              value={h.sizePt}
                              onCommit={(v) => onChange(withSheet(lt, i, { sizePt: clampSizePt(v, h.sizePt) }))}
                            />
                            <PasoBtn label="+" title="Letra más grande" onStep={() => onChange(withSheet(lt, i, { sizePt: stepSizePt(h.sizePt, lay?.fontSizePt, 1) }))} />
                            <span className="text-[10px] text-ink-500">pt</span>
                          </span>
                        </div>
                        {lay?.shrunk && (
                          <p className="mt-1 text-[10px] leading-snug text-amber-300" data-aviso="achicado">
                            No entra a {fmtPt(h.sizePt)} pt: sale a {fmtPt(lay.fontSizePt)} pt. Agrandá el recuadro o cortá el texto con Enter.
                          </p>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              data-accion="agregar-hoja"
              onClick={() => onAddSheet?.()}
              className="mt-2 w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100 hover:border-accent-500"
              title="Agrega una hoja igual a la última, para escribirle otro texto"
            >
              + Agregar hoja con otro texto
            </button>
            <p className="mt-1 text-[10px] leading-snug text-ink-500">
              Cada hoja nueva repite las etiquetas de la última. El texto se parte solo en renglones si no entra; con Enter lo partís vos, y ahí cada renglón puede tener su tamaño.
            </p>
          </div>
        </>
      )}
    </div>
  );
}

// Botón de subir/bajar de a un paso (si se deja apretado, sigue).
function PasoBtn({ label, title, onStep }) {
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
      data-paso={label === '+' ? 'mas' : 'menos'}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        soltar();
        timers.current.t = setTimeout(() => { timers.current.i = setInterval(() => paso.current(), 80); }, 380);
      }}
      onPointerUp={soltar}
      onPointerLeave={soltar}
      onPointerCancel={soltar}
      onClick={() => paso.current()}
      className="h-5 w-5 rounded border border-ink-700 bg-ink-800 text-center text-xs leading-none text-ink-200 hover:border-accent-500 hover:text-white"
    >
      {label}
    </button>
  );
}

// Casillero del tamaño de letra en puntos (acepta coma o punto).
function PtNumber({ value, onCommit, name }) {
  const shown = String(value).replace('.', ',');
  const [text, setText] = useState(shown);
  useEffect(() => { setText(shown); }, [shown]);
  const commit = () => {
    const n = parseFloat(String(text).replace(',', '.'));
    if (Number.isFinite(n) && n > 0) onCommit(n);
    else setText(shown);
  };
  return (
    <input
      name={name}
      type="text"
      inputMode="decimal"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
      className="w-11 rounded border border-ink-700 bg-ink-950 px-1 py-0.5 text-right text-xs text-ink-100 outline-none focus:border-accent-500"
    />
  );
}
