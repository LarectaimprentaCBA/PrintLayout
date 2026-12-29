import { useMemo } from 'react';
import { APARATOS } from '../sellos/armadoSello.js';
import { NOMBRE_COMUN, NOMBRE_CORTO, motivoDeSugerido } from '../sellos/comprobarSugerido.js';
import { vistaDeSugerido } from '../sellos/vistaSello.js';
import { BOTON, BOTON_PRINCIPAL, CAMPO, CampoConLista, Dibujo, Interruptor, SelloVista } from './SellosPiezas.jsx';

// Sugeridos: los sellos ya pensados que el cliente elige y completa. La vista previa
// usa las mismas reglas y los mismos trazos que el PDF.

const OPCIONES = ['Hoja N°', 'Grado', 'Mat.', 'Hoja'];
const RELLENOS = [['puntos', 'con puntos'], ['blanco', 'con espacio en blanco'], ['ninguno', 'solo el texto']];
export const SUGERIDO_NUEVO = { nombre: '', aparato: '910', orientacion: 'horizontal', tipografia_id: '', mayusculas: false, datos: [], dibujo_id: null, activo: true };

const usaApagado = (s, tipografias, dibujos) => {
  if (tipografias.find((t) => t.id === s.tipografia_id)?.activo === false) return 'Usa una tipografía apagada: no se publica.';
  if (s.dibujo_id && dibujos.find((d) => d.id === s.dibujo_id)?.activo === false) return 'Usa un dibujo apagado: no se publica.';
  return '';
};

function Opciones({ valor, opciones, onChange }) {
  return (
    <div className="flex overflow-hidden rounded border border-ink-700">
      {opciones.map(([v, t]) => (
        <button key={v} type="button" data-opcion={v} onClick={() => onChange(v)} className={`flex-1 px-2 py-1 text-[11px] ${valor === v ? 'bg-accent-600 text-white' : 'bg-ink-800 text-ink-200 hover:bg-ink-700'}`}>{t}</button>
      ))}
    </div>
  );
}

export default function SellosSugeridos({ sugeridos, tipografias, dibujos, svgs, fuentes, leidos, prueba, onPrueba, draft, noSirve, onDraft, ocupado, onGuardar, onBorrar, onMover }) {
  const vistaDe = (s) => {
    const d = dibujos.find((x) => x.id === s.dibujo_id);
    try {
      return vistaDeSugerido({ sugerido: s, nombre: prueba, tipografia: fuentes[s.tipografia_id], dibujo: s.dibujo_id ? leidos(s.dibujo_id) : null, medidas: d && { ancho: d.ancho, alto: d.alto } });
    } catch (e) { return { ok: false, ancho: 25, alto: 12, motivo: e.message }; }
  };
  const vistas = useMemo(() => new Map(sugeridos.map((s) => [s.id, vistaDe(s)])), [sugeridos, tipografias, dibujos, fuentes, prueba, leidos]); // eslint-disable-line react-hooks/exhaustive-deps
  const noEntra = (s, nombre) => {
    const d = dibujos.find((x) => x.id === s.dibujo_id); const t = fuentes[s.tipografia_id];
    try { return t && (!s.dibujo_id || d) ? motivoDeSugerido({ sugerido: s, metricas: t.metricas, medidas: d, nombre }) : ''; } catch (e) { return e.message; }
  };
  const probar = (
    <label className="flex items-center gap-2 text-[11px] text-ink-300">Nombre de prueba
      <input data-prueba value={prueba} onChange={(e) => onPrueba(e.target.value)} className={`${CAMPO} !w-44`} />
    </label>
  );
  if (draft) {
    const tope = APARATOS[draft.aparato].datos;
    const cambiar = (c) => onDraft({ ...draft, ...c });
    const dato = (i, c) => cambiar({ datos: draft.datos.map((d, k) => (k === i ? { ...d, ...c } : d)) });
    const vista = vistaDe(draft);
    const ojo = usaApagado(draft, tipografias, dibujos);
    return (
      <div data-editor className="grid grid-cols-[20rem_1fr] gap-5">
        <div className="flex flex-col gap-3 text-[11px] text-ink-300">
          <label>Nombre del sugerido<input data-campo="nombre" value={draft.nombre} onChange={(e) => cambiar({ nombre: e.target.value })} placeholder="ej: Grande, con Grado y Hoja" className={CAMPO} /></label>
          <div>Aparato<Opciones valor={draft.aparato} opciones={[['910', '910 (chico)'], ['901', '901 (grande)']]} onChange={(aparato) => cambiar({ aparato, datos: draft.datos.slice(0, APARATOS[aparato].datos) })} /></div>
          <div>Orientación<Opciones valor={draft.orientacion} opciones={[['horizontal', 'Horizontal'], ['vertical', 'Vertical']]} onChange={(orientacion) => cambiar({ orientacion })} /></div>
          <label>Tipografía
            <select data-campo="tipografia" value={draft.tipografia_id} onChange={(e) => cambiar({ tipografia_id: e.target.value })} className={CAMPO}>
              <option value="">Elegir…</option>
              {tipografias.map((t) => <option key={t.id} value={t.id}>{t.familia}{t.activo === false ? ' (apagada)' : ''}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2"><input type="checkbox" data-campo="mayusculas" checked={draft.mayusculas} onChange={(e) => cambiar({ mayusculas: e.target.checked })} />El nombre va en mayúsculas</label>
          <div>
            <div className="mb-1 flex items-center justify-between">Datos además del nombre (hasta {tope})
              <button type="button" data-accion="sumar-dato" className={BOTON} disabled={draft.datos.length >= tope} onClick={() => cambiar({ datos: [...draft.datos, { texto: OPCIONES.find((o) => !draft.datos.some((d) => d.texto === o)) || '', relleno: 'puntos' }] })}>Sumar</button>
            </div>
            {draft.datos.map((d, i) => (
              <div key={i} data-dato={i} className="mb-1 flex gap-1">
                <CampoConLista valor={d.texto} opciones={OPCIONES} onChange={(texto) => dato(i, { texto })} />
                <select value={d.relleno} onChange={(e) => dato(i, { relleno: e.target.value })} className={CAMPO}>{RELLENOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
                <button type="button" className={BOTON} title="Sacar este dato" onClick={() => cambiar({ datos: draft.datos.filter((_, k) => k !== i) })}>×</button>
              </div>
            ))}
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          {probar}
          <div className="flex min-h-[15rem] flex-col items-center justify-center gap-2 rounded bg-ink-950/60 p-4">
            <SelloVista vista={vista} ancho={480} alto={260} />
            <div data-detalle className="text-[11px] text-ink-300">{vista.ok ? vista.detalle : `No se puede armar: ${vista.motivo}.`}</div>
            {noSirve && <div data-no-sirve className="text-[11px] text-red-300">No se puede guardar: ni con un nombre corto («{NOMBRE_CORTO}») se puede armar, {noSirve}. Acortá un dato, sacá el dibujo o pasalo al 901.</div>}
            {!noSirve && noEntra(draft, NOMBRE_COMUN) && <div data-solo-cortos className="text-[11px] text-amber-300">Sólo sirve para nombres cortos: «{NOMBRE_COMUN}» {noEntra(draft, NOMBRE_COMUN)}.</div>}
            {ojo && <div className="text-[11px] text-amber-300">{ojo}</div>}
          </div>
          <div className="text-[11px] text-ink-300">Dibujo (opcional)
            <div className="mt-1 flex max-h-48 flex-wrap gap-1 overflow-y-auto rounded border border-ink-800 p-1">
              <button type="button" onClick={() => cambiar({ dibujo_id: null })} className={`h-14 w-14 rounded border text-[10px] ${draft.dibujo_id ? 'border-ink-700 text-ink-300' : 'border-accent-500 text-accent-200'}`}>Sin dibujo</button>
              {dibujos.filter((d) => d.activo !== false || d.id === draft.dibujo_id).map((d) => (
                <button key={d.id} type="button" data-elegir={d.codigo} title={`${d.codigo} ${d.nombre === d.codigo ? '' : d.nombre}`} onClick={() => cambiar({ dibujo_id: d.id })} className={`rounded border-2 ${draft.dibujo_id === d.id ? 'border-accent-500' : 'border-transparent'}`}><Dibujo svg={svgs[d.id]} className="h-[3.25rem] w-[3.25rem]" /></button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div>
      <div className="mb-3 flex items-center justify-between">{probar}
        <button type="button" data-accion="nuevo-sugerido" className={BOTON_PRINCIPAL} onClick={() => onDraft({ ...SUGERIDO_NUEVO, tipografia_id: tipografias.find((t) => t.activo !== false)?.id || '' })}>Nuevo sugerido</button>
      </div>
      <ul className="grid grid-cols-2 gap-2">
        {sugeridos.map((s, i) => (
          <li key={s.id} data-sugerido={s.id} className="flex gap-3 rounded border border-ink-800 bg-ink-950/40 p-2">
            <div className={`flex w-44 shrink-0 items-center justify-center ${s.activo === false ? 'opacity-40' : ''}`}><SelloVista vista={vistas.get(s.id)} ancho={172} alto={120} /></div>
            <div className="flex min-w-0 flex-1 flex-col gap-1 text-[11px] text-ink-400">
              <div className="text-xs text-ink-100">{s.nombre}</div>
              <div>{s.aparato} {s.orientacion} · {tipografias.find((t) => t.id === s.tipografia_id)?.familia || 'sin tipografía'}</div>
              {noEntra(s) && <div className="text-red-300">No se puede armar: {noEntra(s)}. No se publica.</div>}
              {usaApagado(s, tipografias, dibujos) && <div className="text-amber-300">{usaApagado(s, tipografias, dibujos)}</div>}
              <div className="mt-auto flex flex-wrap items-center gap-1">
                <button type="button" className={BOTON} disabled={ocupado || i === 0} title="Mostrarlo antes" onClick={() => onMover(i, -1)}>↑</button>
                <button type="button" className={BOTON} disabled={ocupado || i === sugeridos.length - 1} title="Mostrarlo después" onClick={() => onMover(i, 1)}>↓</button>
                <button type="button" className={BOTON} onClick={() => onDraft({ ...s })}>Editar</button>
                <button type="button" className={`${BOTON} !text-red-300`} disabled={ocupado} onClick={() => onBorrar(s)}>Borrar</button>
                <Interruptor prendido={s.activo !== false} disabled={ocupado} onChange={(activo) => onGuardar({ id: s.id, activo })} />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
