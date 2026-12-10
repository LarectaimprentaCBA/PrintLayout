import { useEffect, useMemo, useRef } from 'react';
import {
  normPerforations, lineDashes, orientLine, moveLine, moveLineEnd, snapTo, snapGuides, perfBounds,
} from '../lib/perforations.js';

// Líneas de troquelado sobre la hoja: se ven de a tramitos (como las corta el
// plotter) y se manejan a mano, al estilo Corel:
//   - arrastrar la línea = moverla (se imanta a bordes y centros de las piezas),
//   - arrastrar una punta = alargarla o acortarla (queda derecha; con Alt, libre),
//   - flechas = empujoncito de 0,5 mm (con Shift, 5 mm), Supr = borrarla.
// Va adentro del div de la hoja (coordenadas en px = mm × pxPerMm).
const COLOR = '#d946ef';

export default function PerforationLayer({
  template, cells, pxPerMm, selId, onSelect, onChange,
}) {
  const perf = useMemo(() => normPerforations(template?.perforaciones), [template?.perforaciones]);
  const W = template.pageWidthMm;
  const H = template.pageHeightMm;
  const guias = useMemo(() => snapGuides(cells, W, H), [cells, W, H]);
  const zona = useMemo(() => perfBounds(template), [W, H, template.markMarginMm]);
  const zonaRef = useRef(zona);
  zonaRef.current = zona;
  const dragRef = useRef(null);
  const editable = !!onChange;

  const perfRef = useRef(perf);
  perfRef.current = perf;
  const poner = (linea) => {
    const p = perfRef.current;
    onChange?.({ ...p, lineas: p.lineas.map((l) => (l.id === linea.id ? linea : l)) });
  };

  // Teclado sobre la línea elegida + soltarla al tocar fuera.
  useEffect(() => {
    if (!editable || !selId) return undefined;
    const enCampo = (t) => !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    const onKey = (e) => {
      if (enCampo(e.target) || document.querySelector('.fixed.inset-0.z-50')) return;
      const p = perfRef.current;
      const l = p.lineas.find((x) => x.id === selId);
      if (!l) return;
      const paso = e.shiftKey ? 5 : 0.5;
      const mov = { ArrowLeft: [-paso, 0], ArrowRight: [paso, 0], ArrowUp: [0, -paso], ArrowDown: [0, paso] }[e.key];
      if (mov) {
        e.preventDefault(); e.stopImmediatePropagation();
        poner(moveLine(l, mov[0], mov[1], zonaRef.current));
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault(); e.stopImmediatePropagation();
        onChange?.({ ...p, lineas: p.lineas.filter((x) => x.id !== selId) });
        onSelect?.(null);
      } else if (e.key === 'Escape') {
        onSelect?.(null);
      }
    };
    const onDown = (e) => {
      const t = e.target;
      if (t?.closest?.('[data-perf]') || t?.closest?.('[data-panel="troquelado"]')) return;
      onSelect?.(null);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editable, selId, W, H]);

  if (!perf.lineas.length || !(pxPerMm > 0)) return null;

  const start = (e, linea, modo) => {
    if (!editable || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
    dragRef.current = { x: e.clientX, y: e.clientY, linea, modo };
    onSelect?.(linea.id);
  };
  const move = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = (e.clientX - d.x) / pxPerMm;
    const dy = (e.clientY - d.y) / pxPerMm;
    const iman = !e.altKey;
    const l = d.linea;
    if (d.modo === 'mover') {
      let ddx = dx; let ddy = dy;
      if (iman) {
        // Vertical: se imanta de costado; horizontal: de arriba a abajo. Las
        // puntas también se imantan a lo largo (bordes de las piezas).
        const vertical = Math.abs(l.y2 - l.y1) >= Math.abs(l.x2 - l.x1);
        const o = orientLine(l);
        if (vertical) {
          ddx = snapTo(o.x1 + dx, guias.xs) - o.x1;
          ddy = snapTo(o.y1 + dy, guias.ys) - o.y1;
        } else {
          ddy = snapTo(o.y1 + dy, guias.ys) - o.y1;
          ddx = snapTo(o.x1 + dx, guias.xs) - o.x1;
        }
      }
      poner(moveLine(l, ddx, ddy, zona));
    } else {
      const which = d.modo === 'p1' ? 1 : 2;
      let x = (which === 1 ? l.x1 : l.x2) + dx;
      let y = (which === 1 ? l.y1 : l.y2) + dy;
      if (iman) { x = snapTo(x, guias.xs); y = snapTo(y, guias.ys); }
      poner(moveLineEnd(l, which, x, y, zona, { free: e.altKey }));
    }
  };
  const end = (e) => {
    dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* noop */ }
  };

  return (
    <>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="absolute inset-0 z-30 h-full w-full"
        style={{ pointerEvents: 'none' }}
        data-capa="troquelado"
      >
        {perf.lineas.map((l, i) => {
          const sel = l.id === selId;
          const d = lineDashes(orientLine(l), perf.corteMm, perf.puenteMm)
            .map(([a, b]) => `M${a[0]},${a[1]}L${b[0]},${b[1]}`).join('');
          return (
            <g key={l.id}>
              {/* borde blanco fino para que se lea sobre cualquier imagen */}
              <path d={d} fill="none" stroke="#ffffff" strokeWidth={sel ? 4 : 3} vectorEffect="non-scaling-stroke" opacity={0.85} />
              <path d={d} fill="none" stroke={COLOR} strokeWidth={sel ? 2 : 1.3} vectorEffect="non-scaling-stroke" />
              {editable && (
                <line
                  data-perf="linea"
                  data-perf-n={i + 1}
                  x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2}
                  stroke="transparent"
                  strokeWidth={12}
                  vectorEffect="non-scaling-stroke"
                  style={{ pointerEvents: 'stroke', cursor: 'move' }}
                  onPointerDown={(e) => start(e, l, 'mover')}
                  onPointerMove={move}
                  onPointerUp={end}
                  onPointerCancel={end}
                  onClick={(e) => e.stopPropagation()}
                >
                  <title>Arrastrá para mover la línea de troquelado</title>
                </line>
              )}
            </g>
          );
        })}
      </svg>
      {editable && perf.lineas.filter((l) => l.id === selId).map((l) => (
        [['p1', l.x1, l.y1], ['p2', l.x2, l.y2]].map(([modo, x, y]) => (
          <div
            key={`${l.id}-${modo}`}
            data-perf={modo}
            className="absolute z-30 h-[9px] w-[9px] border border-ink-900 bg-white"
            style={{ left: x * pxPerMm - 4.5, top: y * pxPerMm - 4.5, cursor: 'crosshair' }}
            onPointerDown={(e) => start(e, l, modo)}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            onClick={(e) => e.stopPropagation()}
            title="Arrastrá para alargar o acortar (con Alt queda inclinada)"
          />
        ))
      ))}
    </>
  );
}
