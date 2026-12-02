import { useEffect, useMemo, useRef, useState } from 'react';
import {
  hasLabelText, sheetOf, layoutLabel, placeLines, ptToMm, clampBox, layoutBox, normRot,
} from '../lib/labelText.js';
import { loadLabelFont, makeMeasure, fontKey } from '../lib/labelTextFonts.js';
import { resizeCropRect } from '../lib/cropResize.js';

// Tipografía cargada para el texto de las etiquetas. Devuelve
// { font: { family, bytes, ascent, descent, measure } | null, error: string | null }.
export function useLabelFont(fontRef) {
  const key = fontKey(fontRef);
  const [estado, setEstado] = useState({ key: '', font: null, error: null });
  useEffect(() => {
    if (!key) { setEstado({ key: '', font: null, error: null }); return undefined; }
    let dead = false;
    loadLabelFont(fontRef)
      .then((f) => { if (!dead) setEstado({ key, font: { ...f, measure: makeMeasure(f.family) }, error: null }); })
      .catch((err) => { if (!dead) setEstado({ key, font: null, error: err.message || 'No se pudo cargar la tipografía.' }); });
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return estado.key === key ? estado : { key, font: null, error: null };
}

// Renglones ya ubicados de UNA hoja (mismas cuentas que el PDF), o null.
export function labelLayoutFor(labelText, pageIdx, font) {
  if (!labelText || !font) return null;
  const hoja = sheetOf(labelText, pageIdx);
  if (!hoja.text.trim()) return null;
  // Texto girado 90°/270°: se acomoda en el recuadro "acostado" y después se
  // gira todo alrededor del centro (ver layoutBox).
  const rot = normRot(labelText.rot);
  const vb = layoutBox(labelText.box, rot);
  const lay = layoutLabel({
    text: hoja.text, sizePt: hoja.sizePt, lineSizes: hoja.lineSizes, boxWmm: vb.w, boxHmm: vb.h, measurePt: font.measure,
  });
  if (!lay.lines.length) return null;
  return {
    ...lay,
    rot,
    cx: labelText.box.x + labelText.box.w / 2,
    cy: labelText.box.y + labelText.box.h / 2,
    placed: placeLines({
      lines: lay.lines, fontSizePt: lay.fontSizePt, sizes: lay.sizes, box: vb, align: labelText.align,
      ascent: font.ascent, descent: font.descent,
    }).map((ln) => ({ ...ln, widthMm: ptToMm(font.measure(ln.text, ln.sizePt)) })),
  };
}

// El texto de la hoja, dibujado encima de cada etiqueta que tiene imagen. Va en
// un SVG con las medidas de la hoja en mm, así el tamaño de letra es el real y
// acompaña el zoom. Solo se ve en el frente.
export default function LabelTextLayer({ template, cells, assignments, pageOffset, pageIdx, face }) {
  const lt = template?.labelText;
  const activo = hasLabelText(template) && !(template.doubleSided && face === 'back');
  const { font } = useLabelFont(activo ? lt.font : null);
  const lay = useMemo(
    () => (activo ? labelLayoutFor(lt, pageIdx, font) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activo, font, pageIdx, lt?.box?.x, lt?.box?.y, lt?.box?.w, lt?.box?.h, lt?.align, lt?.rot, lt?.sheets, lt?.sizePt],
  );
  if (!activo || !lay || !font) return null;
  return (
    <svg
      viewBox={`0 0 ${template.pageWidthMm} ${template.pageHeightMm}`}
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full"
      style={{ zIndex: 6 }}
      data-capa="texto-etiqueta"
    >
      {cells.map((cell, i) => {
        if (!assignments?.[pageOffset + i]) return null; // casillero vacío: sin texto
        return (
          <g key={i} transform={lay.rot ? `rotate(${lay.rot} ${cell.x + lay.cx} ${cell.y + lay.cy})` : undefined}>
            {lay.placed.map((ln, k) => (
              <text
                key={k}
                x={cell.x + ln.x}
                y={cell.y + ln.y}
                textAnchor={ln.anchor}
                fontFamily={`"${font.family}"`}
                fontSize={ptToMm(ln.sizePt)}
                fill={lt.color}
                // Ancho EXACTO del renglón (el mismo con el que se decidió si entra
                // y el que sale en el PDF): a poco zoom el navegador redondea las
                // letras a píxeles y el texto se veía un 2-3 % más ancho que impreso.
                textLength={ln.widthMm > 0 && ln.text.length > 1 ? ln.widthMm : undefined}
                lengthAdjust="spacing"
                // geometricPrecision: sin esto, a tamaños chicos de pantalla las
                // letras se redondean a píxeles y el ancho no coincide con el PDF.
                style={{ whiteSpace: 'pre', textRendering: 'geometricPrecision' }}
              >
                {ln.text}
              </text>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

const TIRADORES = [
  ['nw', 0, 0, 'nwse-resize'], ['n', 0.5, 0, 'ns-resize'], ['ne', 1, 0, 'nesw-resize'],
  ['e', 1, 0.5, 'ew-resize'], ['se', 1, 1, 'nwse-resize'], ['s', 0.5, 1, 'ns-resize'],
  ['sw', 0, 1, 'nesw-resize'], ['w', 0, 0.5, 'ew-resize'],
];

// El recuadro del texto sobre UNA etiqueta de referencia: se arrastra para
// moverlo y se agranda con los tiradores, con las reglas de Corel (lado = ese
// lado; esquina = proporcional; Alt = esquina libre; Shift = desde el centro).
// Lo que se cambia vale para todas las etiquetas de todas las hojas.
export function LabelBoxEditor({ cell, box, pxPerMm, onChange }) {
  const drag = useRef(null);
  if (!cell || !box || !(pxPerMm > 0)) return null;

  const empezar = (e, handle) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
    drag.current = { handle, x: e.clientX, y: e.clientY, box: { ...box } };
  };
  const mover = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) / pxPerMm;
    const dy = (e.clientY - d.y) / pxPerMm;
    if (d.handle === 'move') {
      onChange(clampBox({ ...d.box, x: d.box.x + dx, y: d.box.y + dy }, cell));
      return;
    }
    // Punto del puntero en mm del casillero = el tirador de arranque + lo movido.
    const hx = d.handle.includes('w') ? d.box.x : d.handle.includes('e') ? d.box.x + d.box.w : d.box.x + d.box.w / 2;
    const hy = d.handle.includes('n') ? d.box.y : d.handle.includes('s') ? d.box.y + d.box.h : d.box.y + d.box.h / 2;
    const r = resizeCropRect(d.box, d.handle, { x: hx + dx, y: hy + dy }, {
      W: cell.w, H: cell.h, shift: e.shiftKey, alt: e.altKey, minSize: 2,
    });
    onChange(clampBox(r, cell));
  };
  const soltar = (e) => {
    drag.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* noop */ }
  };
  const comunes = { onPointerMove: mover, onPointerUp: soltar, onPointerCancel: soltar, onClick: (e) => e.stopPropagation() };

  const left = (cell.x + box.x) * pxPerMm;
  const top = (cell.y + box.y) * pxPerMm;
  const w = box.w * pxPerMm;
  const h = box.h * pxPerMm;
  return (
    <div
      className="absolute"
      style={{ left, top, width: w, height: h, zIndex: 31 }}
      data-editor="recuadro-texto"
    >
      <div
        className="absolute inset-0 cursor-move"
        style={{ outline: '1px dashed #0ea5e9', boxShadow: '0 0 0 1px rgba(255,255,255,0.9)', background: 'rgba(14,165,233,0.08)' }}
        title="Arrastrá para mover el recuadro del texto (vale para todas las etiquetas)"
        onPointerDown={(e) => empezar(e, 'move')}
        {...comunes}
      />
      {TIRADORES.map(([key, fx, fy, cursor]) => (
        <div
          key={key}
          data-tirador-texto={key}
          className="absolute bg-white"
          style={{
            left: fx * w - 4, top: fy * h - 4, width: 8, height: 8,
            border: '1px solid #0369a1', cursor,
          }}
          onPointerDown={(e) => empezar(e, key)}
          {...comunes}
        />
      ))}
    </div>
  );
}
