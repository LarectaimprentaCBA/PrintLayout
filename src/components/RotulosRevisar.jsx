import { useEffect, useRef, useState } from 'react';
import RotulosVistaRecuadros from './RotulosVistaRecuadros.jsx';
import { pendientes } from '../rotulos/paraRevisar.js';

// Dos vistas del administrador de modelos de rótulos:
//   · RotulosParaRevisar: los tamaños donde el programa no encontró un lugar
//     claro para el nombre (o cambió algo), cada uno con su recuadro dibujado
//     sobre el arte. Un clic lo acepta o abre el editor.
//   · RotulosRespaldos: las copias del catálogo que hay, para volver a una
//     entera o traer solo los recuadros que se quieran.
// Solo dibujan: las acciones viven en RotulosManagerModal.

const mm = (n) => (Number.isFinite(n) ? n.toFixed(1).replace('.', ',') : '?');

// '2026-12-29T11:07:30' → '29/12/2026 11:07'
export function fechaDeRespaldo(fecha) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(fecha || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : String(fecha || '');
}

// Una miniatura liviana del arte (para no tener cien imágenes enteras en memoria).
function achicar(dataUrl, maxPx = 420) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxPx / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      try { resolve(c.toDataURL('image/jpeg', 0.82)); } catch { resolve(dataUrl); }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

// Trae de a uno los artes que se piden y los recuerda. pedidos: [{ clave, modelId, arteFile }]
function useArtes(api, pedidos) {
  const [artes, setArtes] = useState({});
  const cache = useRef({});
  const firma = pedidos.map((p) => p.clave).join('|');
  useEffect(() => {
    let vivo = true;
    (async () => {
      for (const p of pedidos) {
        if (!vivo) return;
        if (p.clave in cache.current) continue;
        let img = null;
        try {
          const r = await api.readImage({ modelId: p.modelId, arteFile: p.arteFile });
          if (r?.ok) img = await achicar(r.dataUrl);
        } catch (_) { /* queda sin imagen: el recuadro se ve igual */ }
        cache.current[p.clave] = img;
        if (vivo) setArtes({ ...cache.current });
      }
    })();
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, firma]);
  return artes;
}

const ANCHO = { grande: 250, intermedio: 250, chico: 250 };

export function RotulosParaRevisar({ api, models, rotos = [], ocupado, onCorregir, onAceptar, onDeshacerMarca, onVolver }) {
  const lista = pendientes(models, rotos);
  const fechaDe = new Map((models || []).map((m) => [m.id, m.updatedAt || '']));
  const clave = (p) => `${p.id}/${p.arteFile}/${fechaDe.get(p.id)}`;
  const artes = useArtes(api, lista.filter((p) => !p.roto).map((p) => ({ clave: clave(p), modelId: p.id, arteFile: p.arteFile })));
  return (
    <div data-vista="para-revisar">
      <div className="mb-3 rounded-lg border border-ink-700 bg-ink-950/40 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-ink-100">
            {lista.length === 0 ? 'No queda nada para revisar' : `${lista.length} ${lista.length === 1 ? 'tamaño' : 'tamaños'} para revisar`}
          </span>
          <button type="button" onClick={onVolver}
            className="ml-auto rounded border border-ink-700 px-2.5 py-1 text-[11px] text-ink-200 hover:bg-ink-800">
            Volver a los modelos
          </button>
        </div>
        <p className="mt-1.5 text-[11px] leading-snug text-ink-300">
          Son los tamaños donde el programa no encontró un lugar claro para el nombre, o donde cambió algo que conviene mirar.
          El recuadro ámbar es donde va el nombre hoy. Si está bien, tocá “Está bien así”; si no, “Corregir” abre el editor.
          En los dos casos sale de esta lista. Mientras tanto se imprime con el recuadro como está.
          {lista.some((p) => p.roto) && <b className="text-red-200"> En rojo, los dibujos que faltan o están dañados: hay que volver a cargarlos.</b>}
        </p>
      </div>
      {lista.length > 0 && (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {lista.map((p) => (
            <li key={`${p.id}/${p.key}`} data-pendiente={`${p.nombre}/${p.key}`} data-roto={p.roto ? 'si' : undefined} className={`flex flex-col gap-2 rounded-lg border p-2.5 ${p.roto ? 'border-red-500/50 bg-red-500/5' : 'border-amber-500/40 bg-amber-500/5'}`}>
              <div className="text-sm font-semibold text-ink-100">
                Modelo {p.nombre} <span className="font-normal text-ink-400">· {p.tamano}</span>
              </div>
              <RotulosVistaRecuadros
                tamKey={p.key}
                ancho={ANCHO[p.key]}
                imagen={artes[clave(p)] || null}
                cajas={p.textBox ? [{ caja: p.textBox, color: 'ambar' }] : []}
                onClick={() => onCorregir(p)}
                title={p.roto ? 'Abrir el editor para volver a cargar la imagen' : 'Abrir el editor para corregir el recuadro'}
              />
              <div className={`text-[10px] leading-snug ${p.roto ? 'text-red-200' : 'text-amber-200'}`}>{p.motivos.join(' ')}</div>
              {!p.roto && (
                <div className="text-[10px] leading-snug text-ink-500">
                  Recuadro de {mm(p.textBox.w)} × {mm(p.textBox.h)} mm · {p.incluye ? 'el arte ya trae el recuadro' : 'el recuadro lo dibuja el programa'}
                </div>
              )}
              {p.marcaCambiada && (
                <button type="button" data-accion="deshacer-marca" disabled={ocupado} onClick={() => onDeshacerMarca(p)}
                  title={p.incluye ? 'Volver a que el recuadro lo dibuje el programa' : 'Volver a marcar que el arte de este tamaño ya trae el recuadro: el programa no lo dibuja'}
                  className="self-start text-[11px] text-accent-200 underline-offset-2 hover:underline disabled:opacity-40">
                  Deshacer este cambio de marca
                </button>
              )}
              <div className="mt-auto flex gap-1.5">
                <button type="button" data-accion="corregir" disabled={ocupado} onClick={() => onCorregir(p)}
                  className="rounded border border-ink-700 px-2 py-1 text-[11px] text-ink-200 hover:bg-ink-800 disabled:opacity-40">
                  {p.roto ? 'Cargar la imagen' : 'Corregir'}
                </button>
                {!p.roto && (
                  <button type="button" data-accion="esta-bien" disabled={ocupado} onClick={() => onAceptar(p)}
                    className="rounded border border-emerald-600/60 px-2 py-1 text-[11px] text-emerald-200 hover:bg-emerald-500/10 disabled:opacity-40">
                    Está bien así
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const marcaEnPalabras = ({ incluye, obligatorio, cubre }) => (cubre ? 'con el fondo que tapa la franja' : incluye ? 'el arte ya trae el recuadro' : obligatorio ? 'fondo obligatorio' : 'lo dibuja el programa');

// Traer de un respaldo solo los recuadros: una tarjeta por tamaño distinto, con
// el recuadro de antes (azul) y el de hoy (verde) sobre el dibujo de HOY.
function TraerRecuadros({ api, models, traer, ocupado, onTildar, onTildarTodos, onTraer, onVolver }) {
  const fechaDe = new Map((models || []).map((m) => [m.id, m.updatedAt || '']));
  const clave = (d) => `${d.id}/${d.arteFile}/${fechaDe.get(d.id)}`;
  const artes = useArtes(api, traer.difs.map((d) => ({ clave: clave(d), modelId: d.id, arteFile: d.arteFile })));
  const elegidos = new Set(traer.elegidos);
  const todos = traer.difs.length > 0 && traer.difs.every((d) => elegidos.has(`${d.id}/${d.key}`));
  return (
    <div data-vista="traer-recuadros">
      <div className="mb-3 rounded-lg border border-ink-700 bg-ink-950/40 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-ink-100">
            Recuadros del {fechaDeRespaldo(traer.respaldo.fecha)} distintos a los de hoy: {traer.difs.length}
          </span>
          <button type="button" onClick={onVolver}
            className="ml-auto rounded border border-ink-700 px-2.5 py-1 text-[11px] text-ink-200 hover:bg-ink-800">
            Volver a los respaldos
          </button>
        </div>
        <p className="mt-1.5 text-[11px] leading-snug text-ink-300">
          El dibujo es el de hoy y no se toca. En azul, el recuadro que tenía ese día; en verde punteado, el de hoy.
          Tildá los que quieras volver a como estaban y tocá “Traer”. Antes se guarda una copia de la lista de modelos.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onTildarTodos(!todos)}
            className="rounded border border-ink-700 px-2.5 py-1 text-[11px] text-ink-200 hover:bg-ink-800">
            {todos ? 'Destildar todos' : 'Tildar todos'}
          </button>
          <button type="button" data-accion="traer-recuadros" disabled={ocupado || elegidos.size === 0} onClick={onTraer}
            className="rounded bg-accent-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-accent-500 disabled:opacity-40">
            {elegidos.size === 0 ? 'Traer' : `Traer ${elegidos.size} ${elegidos.size === 1 ? 'recuadro' : 'recuadros'}`}
          </button>
        </div>
      </div>
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        {traer.difs.map((d) => {
          const id = `${d.id}/${d.key}`;
          const tildado = elegidos.has(id);
          return (
            <li key={id} data-diferencia={`${d.nombre}/${d.key}`} className={`flex flex-col gap-2 rounded-lg border p-2.5 ${tildado ? 'border-accent-500/70 bg-accent-500/5' : 'border-ink-800 bg-ink-950/40'}`}>
              <div className="text-sm font-semibold text-ink-100">
                Modelo {d.nombre} <span className="font-normal text-ink-400">· {d.tamano}</span>
                {String(d.nombreAntes) !== String(d.nombre) && <span className="font-normal text-ink-500"> (ese día se llamaba «{d.nombreAntes}»)</span>}
              </div>
              <RotulosVistaRecuadros
                tamKey={d.key}
                ancho={250}
                imagen={artes[clave(d)] || null}
                cajas={[
                  { caja: d.antes.textBox, color: 'azul', elegida: true, rol: 'anterior' },
                  { caja: d.ahora.textBox, color: 'verde', elegida: false, rol: 'hoy' },
                ]}
                onClick={() => onTildar(id, !tildado)}
              />
              <div className="text-[10px] leading-snug text-ink-400">
                <div><span className="text-accent-200">Ese día:</span> {mm(d.antes.textBox.w)} × {mm(d.antes.textBox.h)} mm · {marcaEnPalabras(d.antes)}</div>
                <div><span className="text-emerald-300">Hoy:</span> {mm(d.ahora.textBox.w)} × {mm(d.ahora.textBox.h)} mm · {marcaEnPalabras(d.ahora)}</div>
              </div>
              <label className="mt-auto flex cursor-pointer items-center gap-2 text-[11px] text-ink-200">
                <input type="checkbox" checked={tildado} onChange={(e) => onTildar(id, e.target.checked)} className="h-4 w-4 accent-accent-500" />
                <span>Traer el de ese día</span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function RotulosRespaldos({ api, models, respaldos, traer, ocupado, onRestaurar, onAbrirTraer, onTildar, onTildarTodos, onTraer, onCerrarTraer, onVolver }) {
  if (traer) {
    return (
      <TraerRecuadros api={api} models={models} traer={traer} ocupado={ocupado}
        onTildar={onTildar} onTildarTodos={onTildarTodos} onTraer={onTraer} onVolver={onCerrarTraer} />
    );
  }
  const lista = respaldos || [];
  return (
    <div data-vista="respaldos">
      <div className="mb-3 rounded-lg border border-ink-700 bg-ink-950/40 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-ink-100">Respaldos del catálogo de modelos</span>
          <button type="button" onClick={onVolver}
            className="ml-auto rounded border border-ink-700 px-2.5 py-1 text-[11px] text-ink-200 hover:bg-ink-800">
            Volver a los modelos
          </button>
        </div>
        <p className="mt-1.5 text-[11px] leading-snug text-ink-300">
          Cada vez que “Cargar carpeta” cambia o borra modelos, antes guarda acá una copia de los que había. Las “copias de la lista” se guardan antes de que el programa cambie una marca o un recuadro: no tienen los dibujos.
          “Restaurar todo” deja el catálogo como estaba ese día (y antes guarda una copia del de hoy, así que se puede volver).
          “Traer solo los recuadros” deja los dibujos de hoy y vuelve a poner el recuadro del nombre de ese día en los tamaños que elijas.
        </p>
      </div>
      {lista.length === 0 ? (
        <p className="rounded border border-dashed border-ink-700 py-8 text-center text-xs text-ink-500">
          Todavía no hay ningún respaldo.
        </p>
      ) : (
        <ul className="divide-y divide-ink-800 rounded border border-ink-800">
          {lista.map((r) => (
            <li key={r.nombre} data-respaldo={r.nombre} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-sm text-ink-100">{fechaDeRespaldo(r.fecha)}</div>
                <div className="text-[11px] text-ink-400">
                  {r.modelos === null ? 'No se puede leer (le falta la lista de modelos)' : `${r.modelos} ${r.modelos === 1 ? 'modelo' : 'modelos'}`}
                  {r.soloLista && <span className="text-sky-300"> · {r.soloNombres ? 'nombres y categorías, antes de importar' : 'copia de la lista (sin dibujos)'}</span>}
                  <span className="text-ink-600"> · {r.nombre}</span>
                </div>
              </div>
              {!r.soloNombres && <button type="button" data-accion="traer-solo-recuadros" disabled={ocupado || r.modelos === null} onClick={() => onAbrirTraer(r)}
                className="rounded border border-ink-700 px-2.5 py-1 text-[11px] text-ink-200 hover:bg-ink-800 disabled:opacity-40">
                Traer solo los recuadros…
              </button>}
              <button type="button" data-accion="restaurar-todo" disabled={ocupado || !r.modelos} onClick={() => onRestaurar(r)}
                className="rounded border border-amber-600/60 px-2.5 py-1 text-[11px] text-amber-200 hover:bg-amber-500/10 disabled:opacity-40">
                {r.soloNombres ? 'Restaurar los nombres…' : r.soloLista ? 'Restaurar recuadros y marcas…' : 'Restaurar todo…'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
