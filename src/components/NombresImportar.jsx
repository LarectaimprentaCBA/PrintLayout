import { useMemo } from 'react';
import { CAMPOS } from '../lib/nombresCsv.js';

// "Importar nombres y categorías" (contrato web §16.8): qué va a cambiar, antes de guardar.
// La usan Rótulos y Sellos. Sólo dibuja: leer el archivo y guardar es de cada ventana.
//   plan   = planDeNombres(...)   avisos = avisosDelPlan(...)
//   verDe(id) → la miniatura de esa ficha

const TITULO = { nombre: 'Nombre', categoria: 'Categoría', palabras: 'Palabras de búsqueda' };

export default function NombresImportar({ archivo, plan, avisos, que, verDe, ocupado, onGuardar, onCancelar }) {
  const categorias = useMemo(() => {
    const n = new Map();
    for (const c of plan.cambian) if (c.despues.categoria) n.set(c.despues.categoria, (n.get(c.despues.categoria) || 0) + 1);
    return [...n].sort((a, b) => a[0].localeCompare(b[0], 'es'));
  }, [plan]);
  const n = plan.cambian.length;
  return (
    <div data-vista="importar-nombres">
      <div className="mb-3 rounded-lg border border-ink-700 bg-ink-950/40 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-ink-100">
            {n === 0 ? 'No hay nada para cambiar' : `Van a cambiar ${n} ${n === 1 ? que.uno : que.varios}`}
          </span>
          <button type="button" data-accion="cancelar-nombres" onClick={onCancelar} disabled={ocupado}
            className="ml-auto rounded border border-ink-700 px-2.5 py-1 text-[11px] text-ink-200 hover:bg-ink-800 disabled:opacity-40">Volver sin guardar</button>
          {n > 0 && (
            <button type="button" data-accion="guardar-nombres" onClick={onGuardar} disabled={ocupado}
              className="rounded bg-accent-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-accent-500 disabled:opacity-40">Guardar {n} {n === 1 ? que.uno : que.varios}</button>
          )}
        </div>
        <p className="mt-1.5 text-[11px] leading-snug text-ink-300">
          Archivo: {archivo}. Todavía no se guardó nada. Lo que en el archivo está vacío queda como está.
          {plan.iguales > 0 && ` ${plan.iguales === 1 ? '1 ya está igual' : `${plan.iguales} ya están iguales`}.`}
        </p>
        {categorias.length > 0 && (
          <div data-categorias className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-300">
            Categorías: {categorias.map(([c, x]) => <span key={c} className="rounded border border-ink-700 px-1.5 py-0.5 text-ink-100">{c} ({x})</span>)}
          </div>
        )}
        {avisos.length > 0 && <ul data-avisos-nombres className="mt-2 space-y-0.5 text-[11px] text-amber-200">{avisos.map((a) => <li key={a}>• {a}</li>)}</ul>}
      </div>
      <ul className="divide-y divide-ink-800 rounded border border-ink-800">
        {plan.cambian.map((c) => (
          <li key={c.id} data-cambia={c.codigo} className="flex items-start gap-3 px-3 py-2">
            {verDe(c.id)}
            <span className="w-14 shrink-0 text-sm font-medium text-ink-100">{c.codigo}</span>
            <div className="grid min-w-0 flex-1 grid-cols-[8rem_1fr] gap-x-2 gap-y-0.5 text-[11px]">
              {CAMPOS.filter((k) => c.antes[k] !== c.despues[k]).flatMap((k) => [
                <span key={k} className="text-ink-500">{TITULO[k]}</span>,
                <span key={`${k}-v`} className="min-w-0 break-words text-ink-100">{c.antes[k] && <span className="text-ink-500 line-through">{c.antes[k]}</span>} {c.despues[k]}</span>,
              ])}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
