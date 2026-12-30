import { useState } from 'react';

// Los controles del "fondo que tapa la franja pintada" (contrato §16.6) en el editor de
// un modelo: ponerlo o sacarlo, elegir si se mueve el nombre o el fondo, sus medidas en
// mm con − y +, y verlo en azul para descubrir si asoma blanco del dibujo.

const r2 = (n) => Math.round(n * 100) / 100;

function Medida({ rol, label, value, onChange, paso = 0.1 }) {
  const [texto, setTexto] = useState(null); // lo que se está escribiendo
  const cerrar = () => { if (texto !== null) { const n = parseFloat(texto.replace(',', '.')); if (Number.isFinite(n)) onChange(n); setTexto(null); } };
  const boton = (signo, t) => (
    <button type="button" data-paso={`${rol}${t}`} onClick={() => { setTexto(null); onChange(r2(value + signo * paso)); }}
      className="px-1.5 py-1 text-[11px] leading-none text-ink-200 hover:bg-ink-700">{t}</button>
  );
  return (
    <label className="flex flex-col items-center gap-0.5">
      <span className="text-ink-500">{label}</span>
      <span className="flex items-center overflow-hidden rounded border border-ink-700 bg-ink-800">
        {boton(-1, '−')}
        <input value={texto ?? String(r2(value)).replace('.', ',')} data-medida={rol}
          onChange={(e) => setTexto(e.target.value)} onBlur={cerrar} onKeyDown={(e) => { if (e.key === 'Enter') cerrar(); }}
          className="w-11 bg-transparent py-1 text-center text-[11px] text-ink-100 outline-none" />
        {boton(1, '+')}
      </span>
    </label>
  );
}

export default function FondoFijoEditor({ tamKey, cubre, limites, mueve, onMueve, enAzul, onEnAzul, onPoner, onCambiar, ocupado }) {
  // Cada medida cambia sola; el rectángulo no puede salirse del dibujo con su sangrado.
  const poner = (campo) => (n) => onCambiar(limites({ ...cubre, [campo]: n }));
  return (
    <div className="space-y-1.5 rounded border border-ink-800 bg-ink-950/40 px-2 py-1.5">
      <label className="flex cursor-pointer items-center justify-center gap-2 text-[11px] text-ink-200"
        title="Para dibujos que traen pintada la franja del nombre: el programa dibuja siempre su fondo encima, entero, y el cliente le elige el color. No se ajusta al largo del nombre.">
        <input type="checkbox" data-cubre={tamKey} checked={!!cubre} disabled={ocupado} onChange={(e) => onPoner(e.target.checked)} className="h-4 w-4 accent-emerald-500" />
        <span>Tapar la franja pintada con un fondo fijo</span>
      </label>
      {cubre && (
        <>
          <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-ink-300">
            <span className="flex overflow-hidden rounded border border-ink-700">
              {[['nombre', 'Mover el nombre'], ['fondo', 'Mover el fondo']].map(([v, t]) => (
                <button key={v} type="button" data-mueve={v} onClick={() => onMueve(v)}
                  className={`px-2 py-0.5 ${mueve === v ? (v === 'fondo' ? 'bg-emerald-600 text-white' : 'bg-accent-600 text-white') : 'bg-ink-800 text-ink-200 hover:bg-ink-700'}`}>{t}</button>
              ))}
            </span>
            <label className="flex cursor-pointer items-center gap-1.5" title="En azul se ve enseguida si queda blanco del dibujo a la vista">
              <input type="checkbox" data-en-azul={tamKey} checked={enAzul} onChange={(e) => onEnAzul(e.target.checked)} className="h-3.5 w-3.5 accent-accent-500" />
              Ver el fondo en azul
            </label>
          </div>
          {mueve === 'fondo' && (
            <div className="flex flex-wrap items-end justify-center gap-2 text-[10px] text-ink-400">
              <Medida rol="w" label="Ancho" value={cubre.w} onChange={poner('w')} />
              <Medida rol="h" label="Alto" value={cubre.h} onChange={poner('h')} />
              <Medida rol="x" label="X" value={cubre.x} onChange={poner('x')} />
              <Medida rol="y" label="Y" value={cubre.y} onChange={poner('y')} />
              <Medida rol="r" label="Puntas redondas" value={cubre.r || 0} onChange={poner('r')} />
              <span className="pb-1.5">mm</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
