import { useMemo, useState } from 'react';
import { prepararDibujo } from '../sellos/prepararDibujo.js';
import { coincide } from '../lib/nombresCsv.js';
import { mm, tamanosDelDibujo } from '../sellos/vistaSello.js';
import { BOTON, BOTON_PRINCIPAL, CAMPO, Dibujo, EnSuTamano, Interruptor, TamanosDelDibujo, TextoEditable } from './SellosPiezas.jsx';

// Galería de dibujos de sellos: "Cargar carpeta" (con la revisión antes de guardar),
// código, nombre y categoría de cada uno, y prenderlos o apagarlos.

const siguienteCuadro = () => new Promise((r) => setTimeout(r));

// Prepara los nuevos y los cambiados de a uno, para que la pantalla no se trabe.
export async function prepararCarpeta(c, { onProgreso, sigue }) {
  const lista = [...c.nuevos.map((a) => ({ ahora: a, antes: null })), ...c.cambiados];
  const items = []; const rechazados = [];
  for (const [i, x] of lista.entries()) {
    if (!sigue()) return null;
    onProgreso(i, lista.length);
    await siguienteCuadro();
    try {
      const p = prepararDibujo(x.ahora.texto);
      items.push({ codigo: x.ahora.codigo, antes: x.antes, incluir: true, entrada: { codigo: x.ahora.codigo, origen: x.ahora.origen, ...p } });
    } catch (e) {
      if (!e.codigo) throw e;
      rechazados.push({ archivo: x.ahora.archivo, motivo: e.message });
    }
  }
  return { carpeta: c.carpeta, items, rechazados, iguales: c.iguales, ausentes: c.ausentes, repetidos: c.repetidos, malos: c.malos, grandes: c.grandes, apagar: [] };
}

function Revision({ rev, svgs, metricas, onCambiar }) {
  const [abierto, setAbierto] = useState(null);
  const nuevos = rev.items.filter((x) => !x.antes); const cambiados = rev.items.filter((x) => x.antes);
  const tildar = (codigo, incluir) => onCambiar({ items: rev.items.map((x) => (x.codigo === codigo ? { ...x, incluir } : x)) });
  const tarjeta = (x) => {
    const { entrada: e } = x;
    return (
      <li key={x.codigo} data-item={x.codigo} className={`rounded border p-2 ${e.avisos.length ? 'border-amber-500/60' : 'border-ink-800'} ${abierto === x.codigo ? 'col-span-full' : ''}`}>
        <div className="flex gap-2">
          {x.antes && (
            <div className="text-center text-[10px] text-ink-400"><Dibujo svg={svgs[x.antes.id]} />Antes<br />{mm(x.antes.ancho)} × {mm(x.antes.alto)}</div>
          )}
          <div className="text-center text-[10px] text-ink-400"><Dibujo svg={e.svg} />{x.antes ? 'Ahora' : ''}{x.antes && <br />}{x.antes ? `${mm(e.ancho)} × ${mm(e.alto)}` : ''}</div>
          <div className="min-w-0 flex-1 text-[11px] text-ink-300">
            <label className="flex items-center gap-1 text-sm text-ink-100"><input type="checkbox" checked={x.incluir} onChange={(ev) => tildar(x.codigo, ev.target.checked)} />{x.codigo}</label>
            {x.antes?.nombre && x.antes.nombre !== x.codigo && <div>{x.antes.nombre} (se conserva)</div>}
            {x.antes?.activo === false && <div className="text-ink-500">Está apagado: sigue apagado.</div>}
            {!x.antes && <div>{mm(e.ancho)} × {mm(e.alto)} mm</div>}
            {e.avisos.map((a) => <div key={a} className="mt-1 leading-tight text-amber-200">{a}</div>)}
            {e.avisos.length > 0 && abierto !== x.codigo && <EnSuTamano svg={e.svg} tamanos={tamanosDelDibujo(e, metricas).slice(1)} />}
            <button type="button" className={`${BOTON} mt-1`} onClick={() => setAbierto(abierto === x.codigo ? null : x.codigo)}>{abierto === x.codigo ? 'Cerrar' : 'Ver en su tamaño'}</button>
          </div>
        </div>
        {abierto === x.codigo && <div className="mt-2"><TamanosDelDibujo svg={e.svg} tamanos={tamanosDelDibujo(e, metricas)} /></div>}
      </li>
    );
  };
  const bloque = (titulo, lista) => lista.length > 0 && (
    <section className="mb-4"><h4 className="mb-2 text-xs font-medium text-ink-100">{titulo}</h4><ul className="grid grid-cols-3 gap-2">{lista.map(tarjeta)}</ul></section>
  );
  const sueltos = [
    ...rev.rechazados.map((r) => `${r.archivo}: ${r.motivo}`),
    ...rev.grandes.map((a) => `${a}: pesa más de 2 MB y la web no lo acepta`),
    ...rev.malos.map((a) => `${a.archivo}: el nombre del archivo tiene que ser el código (letras, números y guiones)`),
    ...rev.repetidos.map((a) => `${a.archivo}: ese código viene dos veces en la carpeta`),
  ];
  return (
    <div data-revision>
      <p className="mb-3 truncate text-[11px] text-ink-400" title={rev.carpeta}>{rev.carpeta}</p>
      {sueltos.length > 0 && (
        <div data-rechazados className="mb-4 rounded border border-red-500/50 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
          <div className="font-medium">No entran ({sueltos.length})</div>{sueltos.map((t) => <div key={t}>• {t}</div>)}
        </div>
      )}
      {rev.ausentes.length > 0 && (
        <div data-ausentes className="mb-4 rounded border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
          <div className="font-medium">Están en la galería y no vienen en esta carpeta ({rev.ausentes.length}). Siguen prendidos, salvo los que tildes para apagar:</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {rev.ausentes.map((d) => (
              <label key={d.codigo} className="flex items-center gap-1 rounded border border-amber-500/40 bg-ink-900/60 px-1.5 py-1">
                <input type="checkbox" checked={rev.apagar.includes(d.codigo)} onChange={(e) => onCambiar({ apagar: e.target.checked ? [...rev.apagar, d.codigo] : rev.apagar.filter((c) => c !== d.codigo) })} />
                <Dibujo svg={svgs[d.id]} className="h-8 w-8" />{d.codigo}
              </label>
            ))}
          </div>
        </div>
      )}
      {bloque(`Cambiados (${cambiados.length})`, cambiados)}
      {bloque(`Nuevos (${nuevos.length})`, nuevos)}
      <section data-iguales className="text-[11px] text-ink-400">
        <h4 className="text-xs font-medium text-ink-100">Iguales ({rev.iguales.length})</h4>
        {rev.iguales.length > 0 ? `No se tocan ni se vuelven a subir: ${rev.iguales.map((x) => x.antes.codigo).join(', ')}.` : 'Ninguno.'}
      </section>
    </div>
  );
}

export default function SellosDibujos({ dibujos, svgs, metricas, rev, progreso, ocupado, onCargar, onCambiarRev, onEditar, onNombrar, onImportar }) {
  const [buscar, setBuscar] = useState('');
  const [ver, setVer] = useState('todos');
  const [abierto, setAbierto] = useState(null);
  const categorias = useMemo(() => [...new Set(dibujos.map((d) => d.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [dibujos]);
  if (progreso) return <p data-progreso className="py-10 text-center text-xs text-ink-300">Leyendo los dibujos: {progreso.hecho} de {progreso.total}…</p>;
  if (rev) return <Revision rev={rev} svgs={svgs} metricas={metricas} onCambiar={onCambiarRev} />;
  const lista = dibujos.filter((d) => coincide(buscar, d.codigo, d.nombre, d.categoria, d.palabras)
    && (ver === 'todos' || (ver === 'finos' && d.avisos?.length > 0) || (ver === 'apagados' && d.activo === false) || (ver === 'sin' && !d.categoria)));
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar por código, nombre, categoría o palabra" className={`${CAMPO} !w-64`} />
        <select value={ver} onChange={(e) => setVer(e.target.value)} className={`${CAMPO} !w-44`}>
          <option value="todos">Todos ({dibujos.length})</option>
          <option value="finos">Con avisos ({dibujos.filter((d) => d.avisos?.length).length})</option>
          <option value="sin">Sin categoría ({dibujos.filter((d) => !d.categoria).length})</option>
          <option value="apagados">Apagados ({dibujos.filter((d) => d.activo === false).length})</option>
        </select>
        <button type="button" data-accion="importar-nombres" disabled={ocupado || !dibujos.length} onClick={onImportar} className={`${BOTON} ml-auto`} title="Poner de una el nombre, la categoría y las palabras de búsqueda de muchos dibujos, desde una lista .csv. Primero se ve qué va a cambiar.">Importar nombres y categorías…</button>
        <button type="button" data-accion="cargar-carpeta" disabled={ocupado} onClick={onCargar} className={BOTON_PRINCIPAL}>Cargar carpeta…</button>
      </div>
      {lista.length === 0 ? (
        <p className="rounded border border-dashed border-ink-700 py-8 text-center text-xs text-ink-500">{dibujos.length ? 'Ningún dibujo coincide.' : 'Todavía no hay dibujos. Traelos con “Cargar carpeta” (archivos .svg).'}</p>
      ) : (
        <ul className="grid grid-cols-3 gap-2">
          {lista.map((d) => (
            <li key={d.id} data-dibujo={d.codigo} className={`rounded border border-ink-800 bg-ink-950/40 p-2 ${abierto === d.id ? 'col-span-full' : ''}`}>
              <div className="flex gap-2">
                <Dibujo svg={svgs[d.id]} apagado={d.activo === false} />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <TextoEditable valor={d.codigo} title="Código" onGuardar={(codigo) => onEditar(d.id, { codigo })} />
                    <Interruptor prendido={d.activo !== false} disabled={ocupado} onChange={(activo) => onEditar(d.id, { activo })} titulo="Apagado no se ofrece en la web; no se borra" />
                  </div>
                  <TextoEditable valor={d.nombre === d.codigo ? '' : d.nombre} placeholder="Nombre" onGuardar={(nombre) => onEditar(d.id, { nombre })} />
                  <TextoEditable valor={d.categoria || ''} placeholder="Categoría" opciones={categorias} onGuardar={(categoria) => onEditar(d.id, { categoria })} />
                  <TextoEditable valor={d.palabras || ''} placeholder="Palabras de búsqueda, separadas por coma" title="Otras palabras con las que el cliente puede buscarlo, separadas por coma" onGuardar={(palabras) => onNombrar(d.id, { palabras })} />
                  <button type="button" onClick={() => setAbierto(abierto === d.id ? null : d.id)} className={`text-left text-[10px] hover:underline ${d.avisos?.length ? 'text-amber-300' : 'text-ink-400'}`}>
                    {abierto === d.id ? 'Cerrar' : `${d.avisos?.length ? 'Con aviso · ' : ''}Ver en su tamaño`}
                  </button>
                </div>
              </div>
              {abierto === d.id && (
                <div className="mt-2">
                  {(d.avisos || []).map((a) => <div key={a} className="mb-1 text-[11px] text-amber-200">{a}</div>)}
                  <TamanosDelDibujo svg={svgs[d.id]} tamanos={tamanosDelDibujo(d, metricas)} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
