// Piezas sueltas que comparten las pantallas de "Sellos escolares".
import { useEffect, useRef, useState } from 'react';
import { mm } from '../sellos/vistaSello.js';

export const BOTON = 'rounded border border-ink-700 px-2.5 py-1 text-[11px] text-ink-200 hover:bg-ink-800 disabled:opacity-40';
export const BOTON_PRINCIPAL = 'rounded bg-accent-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-500 disabled:opacity-40';
export const CAMPO = 'w-full rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100 outline-none focus:border-accent-500';

/** El sello dibujado con los mismos trazos del PDF. `ancho` en píxeles de pantalla. */
export function SelloVista({ vista, ancho, alto }) {
  if (!vista) return null;
  const esc = Math.min((ancho || 1e9) / vista.ancho, (alto || 1e9) / vista.alto);
  const medida = { width: vista.ancho * esc, height: vista.alto * esc };
  if (!vista.ok) {
    return <div style={medida} className="flex items-center justify-center overflow-hidden border border-red-400 bg-white p-1 text-center text-[10px] leading-tight text-red-700">{vista.motivo}</div>;
  }
  return (
    <svg data-sello style={medida} viewBox={`0 0 ${vista.ancho} ${vista.alto}`} className="border border-ink-500 bg-white">
      {vista.caminos.map((c, i) => <path key={i} {...c} />)}
    </svg>
  );
}

/** Un dibujo de la galería (el SVG ya limpio) dentro de un recuadro blanco. */
export function Dibujo({ svg, className = 'h-20 w-20', apagado = false }) {
  return (
    <div className={`flex shrink-0 items-center justify-center rounded border border-ink-700 bg-white p-1 ${className} ${apagado ? 'opacity-40' : ''}`}>
      {svg ? <img alt="" draggable={false} src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`} className="h-full w-full object-contain" />
        : <span className="text-center text-[10px] text-red-700">falta el archivo</span>}
    </div>
  );
}

/** El dibujo en los tamaños en que puede quedar: medida real y agrandado cinco veces. */
export function TamanosDelDibujo({ svg, tamanos }) {
  const src = `data:image/svg+xml;utf8,${encodeURIComponent(svg || '')}`;
  return (
    <div data-tamanos className="flex flex-wrap items-end gap-6 rounded bg-white p-4 text-neutral-800">
      {tamanos.map((t) => (
        <div key={t.nombre} className="flex flex-col gap-2">
          <div className="flex items-end gap-4">
            <img alt="" src={src} style={{ width: `${t.ancho}mm`, height: `${t.alto}mm` }} />
            <img alt="" src={src} style={{ width: `${t.ancho * 5}mm`, height: `${t.alto * 5}mm` }} />
          </div>
          <div className="text-[11px] leading-tight">{t.nombre}<br />{mm(t.ancho)} × {mm(t.alto)} mm (al lado, 5 veces más grande)</div>
        </div>
      ))}
    </div>
  );
}

/** Sólo la medida real, para ver de un vistazo cómo queda. */
export function EnSuTamano({ svg, tamanos }) {
  return (
    <div data-en-su-tamano className="mt-1 flex w-fit items-end gap-3 rounded bg-white p-1.5" title="En su medida real: lo más grande en el 910 y lo más chico que puede quedar">
      {tamanos.map((t) => <img key={t.nombre} alt="" src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`} style={{ width: `${t.ancho}mm`, height: `${t.alto}mm` }} />)}
    </div>
  );
}

export function Interruptor({ prendido, onChange, disabled, titulo }) {
  return (
    <label title={titulo} className={`flex shrink-0 cursor-pointer items-center gap-1 text-[11px] ${prendido ? 'text-green-300' : 'text-ink-500'}`}>
      <input type="checkbox" checked={prendido} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {prendido ? 'Prendido' : 'Apagado'}
    </label>
  );
}

/**
 * Un campo de texto que ofrece opciones debajo mientras se escribe. No usa <datalist>: la
 * lista del navegador cierra la app entera si el campo o sus opciones cambian mientras
 * está abierta (visto con la categoría de los dibujos).
 */
export function CampoConLista({ valor, onChange, opciones = [], onElegir, onFocus, onBlur, ...props }) {
  const [abierta, setAbierta] = useState(false);
  const plano = (t) => String(t).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const exacta = opciones.includes(valor);
  const lista = abierta ? opciones.filter((o) => o !== valor && (exacta || plano(o).includes(plano(valor)))).slice(0, 8) : [];
  return (
    <div className="relative w-full">
      <input
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        onFocus={(e) => { setAbierta(true); onFocus?.(e); }}
        onBlur={(e) => { setAbierta(false); onBlur?.(e); }}
        className={CAMPO}
        {...props}
      />
      {lista.length > 0 && (
        <ul data-opciones className="absolute left-0 right-0 top-full z-10 mt-0.5 max-h-40 overflow-y-auto rounded border border-ink-600 bg-ink-800 py-1 text-xs text-ink-100 shadow-xl">
          {/* mousedown y no click: llega antes de que el campo pierda el foco */}
          {lista.map((o) => <li key={o} onMouseDown={(e) => { e.preventDefault(); setAbierta(false); (onElegir || onChange)(o); }} className="cursor-pointer px-2 py-1 hover:bg-accent-600">{o}</li>)}
        </ul>
      )}
    </div>
  );
}

/** Un texto que se guarda al salir del campo o con Enter (Escape lo deja como estaba). */
export function TextoEditable({ valor, onGuardar, opciones = [], ...props }) {
  const [texto, setTexto] = useState(valor);
  const guardado = useRef(valor); // lo último que se guardó o se mandó a guardar
  useEffect(() => { setTexto(valor); guardado.current = valor; }, [valor]);
  const guardar = async (v) => {
    const t = v.trim();
    if (t === guardado.current) { setTexto(guardado.current); return; }
    guardado.current = t;
    if (!(await onGuardar(t))) { guardado.current = valor; setTexto(valor); }
  };
  return (
    <CampoConLista
      valor={texto}
      onChange={setTexto}
      opciones={opciones}
      onElegir={(o) => { setTexto(o); guardar(o); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') { e.nativeEvent.stopImmediatePropagation(); setTexto(guardado.current); }
      }}
      onBlur={(e) => guardar(e.currentTarget.value)}
      {...props}
    />
  );
}
