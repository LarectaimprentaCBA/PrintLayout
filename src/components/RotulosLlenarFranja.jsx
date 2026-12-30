import { useEffect, useRef, useState } from 'react';
import { composeSizePng } from '../rotulos/planchaJob.js';
import { makeCanvasMeasure } from '../rotulos/drawOverlay.js';
import { ensureFamily } from '../rotulos/rotulosInputs.js';
import { recuadroQueVa } from '../rotulos/marcaRecuadro.js';
import { TAMANOS } from '../rotulos/medidasRotulo.js';

// "Llenar la franja": el antes y el después de cada tamaño cuyo dibujo trae pintado el
// recuadro del nombre, con un nombre de ejemplo, en blanco y en azul. Lo dibuja el
// mismo motor que arma la plancha. Nada se guarda hasta tocar "Guardar".
// Solo dibuja: el cálculo está en src/rotulos/llenarFranja.js y las acciones en
// RotulosManagerModal.

export const NOMBRE_DE_EJEMPLO = 'Valentina López';
const AZUL = '#1d4ed8';
const mm = (n) => (Number.isFinite(n) ? n.toFixed(1).replace('.', ',') : '?');
export const claveDe = (f) => `${f.id}/${f.key}`;

// Los cuatro dibujos de una fila: { antesBlanco, antesAzul, despuesBlanco, despuesAzul }
export async function dibujarFila(f, arteDataUrl, family, dpi = 150) {
  const measure = makeCanvasMeasure(family);
  const uno = async (como, boxColor) => {
    const modelo = { sizes: { [f.key]: { arteIncluyeRecuadro: como.incluye } } };
    const va = recuadroQueVa(modelo, f.key, {
      boxColor, obligatorios: como.obligatorio ? { [f.key]: true } : null, cubres: como.cubre ? { [f.key]: como.cubre } : null,
    });
    const color = boxColor === AZUL && va.drawBox ? '#ffffff' : '#000000';
    const si = { arteDataUrl, wPx: f.wPx, hPx: f.hPx, cutMm: f.cutMm || { w: TAMANOS[f.key].cutW, h: TAMANOS[f.key].cutH }, textBox: como.textBox, size: f.key, boxColor: va.boxColor, cubre: va.cubre };
    return (await composeSizePng(si, { text: NOMBRE_DE_EJEMPLO, color, motorTexto: 2 }, family, va.drawBox, measure, dpi)).dataUrl;
  };
  return {
    antesBlanco: await uno(f.antes, '#ffffff'), antesAzul: await uno(f.antes, AZUL),
    despuesBlanco: await uno(f.despues, '#ffffff'), despuesAzul: await uno(f.despues, AZUL),
  };
}

function Tarjeta({ fila, api, family, tildada, onTildar, onCorregir, ocupado }) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);
  const [dib, setDib] = useState(null);
  // Se dibuja recién cuando la tarjeta aparece en la pantalla: son más de cien.
  useEffect(() => {
    const ob = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setVisible(true); ob.disconnect(); } }, { rootMargin: '300px' });
    if (ref.current) ob.observe(ref.current);
    return () => ob.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || !family) return undefined;
    let vivo = true;
    (async () => {
      const r = await api.readImage({ modelId: fila.id, arteFile: fila.arteFile }).catch(() => null);
      const d = r?.ok ? await dibujarFila(fila, r.dataUrl, family).catch(() => null) : null;
      if (vivo) setDib(d || 'error');
    })();
    return () => { vivo = false; };
  }, [visible, family, fila, api]);
  const t = TAMANOS[fila.key];
  const ancho = 250;
  const cuadro = (img, titulo) => (
    <div className="flex flex-col items-center gap-0.5">
      <span className="text-[10px] text-ink-500">{titulo}</span>
      <div className="overflow-hidden bg-ink-800" style={{ width: ancho, height: (ancho * t.cutH) / t.cutW, borderRadius: (t.radius / t.cutW) * ancho }}>
        {img && <img src={img} alt="" draggable={false} className="h-full w-full" />}
      </div>
    </div>
  );
  const h = (c) => c.textBox.h;
  return (
    <li ref={ref} data-franja={`${fila.nombre}/${fila.key}`} data-tildada={tildada ? 'si' : 'no'} data-dibujada={dib && dib !== 'error' ? 'si' : 'no'}
      className={`flex flex-col gap-2 rounded-lg border p-2.5 ${fila.motivos.length ? 'border-amber-500/50 bg-amber-500/5' : 'border-ink-800 bg-ink-950/40'} ${tildada ? '' : 'opacity-60'}`}>
      <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink-100">
        <input type="checkbox" checked={tildada} onChange={(e) => onTildar(claveDe(fila), e.target.checked)} className="h-4 w-4 accent-accent-500" />
        Modelo {fila.nombre} <span className="font-normal text-ink-400">· {fila.tamano}</span>
      </label>
      {dib === 'error' ? <div className="text-[11px] text-red-300">No se pudo dibujar la muestra.</div> : (
        <div className="grid grid-cols-2 justify-items-center gap-1.5">
          {cuadro(dib?.antesBlanco, 'Antes')}
          {cuadro(dib?.despuesBlanco, 'Después')}
          {cuadro(dib?.antesAzul, 'Antes, pidiendo azul')}
          {cuadro(dib?.despuesAzul, fila.despues.cubre ? 'Después, en azul' : 'Después, pidiendo azul')}
        </div>
      )}
      <div className="text-[10px] leading-snug text-ink-400">
        {fila.despues.textBox === fila.antes.textBox
          ? `Lugar del nombre: ${mm(fila.antes.textBox.w)} × ${mm(h(fila.antes))} mm, no se toca${fila.aMano ? ' (lo acomodaste vos)' : ''}.`
          : `Lugar del nombre: de ${mm(fila.antes.textBox.w)} × ${mm(h(fila.antes))} a ${mm(fila.despues.textBox.w)} × ${mm(h(fila.despues))} mm.`}
        {fila.despues.cubre ? ' El fondo tapa la franja entera.' : ' La franja es de color: no se le pone fondo.'}
      </div>
      {fila.motivos.map((m) => <div key={m} className="text-[10px] leading-snug text-amber-200">{m}</div>)}
      <button type="button" data-accion="corregir-franja" disabled={ocupado} onClick={() => onCorregir(fila)}
        title="Abrir el modelo en el editor para acomodarlo a mano (se sale de esta pantalla)"
        className="mt-auto self-start rounded border border-ink-700 px-2 py-1 text-[11px] text-ink-200 hover:bg-ink-800 disabled:opacity-40">
        Acomodar a mano
      </button>
    </li>
  );
}

export default function RotulosLlenarFranja({ api, estado, ocupado, onTildar, onTildarTodos, onCorregir, onGuardar, onVolver }) {
  const [family, setFamily] = useState(null);
  const [sinLetra, setSinLetra] = useState(false);
  useEffect(() => {
    let vivo = true;
    (async () => {
      const fuentes = await api.fontsList().catch(() => []);
      for (const f of fuentes || []) {
        const fam = await ensureFamily(api, f.id).catch(() => null);
        if (fam) { if (vivo) setFamily(fam); return; }
      }
      if (vivo) setSinLetra(true);
    })();
    return () => { vivo = false; };
  }, [api]);
  const volver = (
    <button type="button" onClick={onVolver} disabled={ocupado} className="ml-auto rounded border border-ink-700 px-2.5 py-1 text-[11px] text-ink-200 hover:bg-ink-800 disabled:opacity-40">
      Volver sin guardar
    </button>
  );
  if (estado.fase === 'midiendo') {
    const { hecho, total, texto } = estado.progreso;
    return (
      <div data-vista="llenar-franja" data-fase="midiendo" className="rounded-lg border border-ink-700 bg-ink-950/40 p-6">
        <div className="flex items-center text-sm font-medium text-ink-100">Midiendo las franjas pintadas de los dibujos…{volver}</div>
        <div className="mt-3 h-2 overflow-hidden rounded bg-ink-800">
          <div className="h-full bg-accent-500 transition-all" style={{ width: `${total > 0 ? Math.round((hecho / total) * 100) : 0}%` }} />
        </div>
        <div className="mt-2 text-xs text-ink-400">{hecho} de {total} · {texto}</div>
      </div>
    );
  }
  const cambian = estado.filas.filter((f) => f.estado === 'cambia');
  const quedan = estado.filas.filter((f) => f.estado === 'queda');
  const tildadas = cambian.filter((f) => estado.tildadas.has(claveDe(f)));
  const grupos = [
    { id: 'revisar', titulo: 'Para revisar', texto: 'Mirá sobre todo el dibujo en azul: si queda blanco a la vista o si el fondo tapa algo que no debería, destildalo o acomodalo a mano.', filas: cambian.filter((f) => f.motivos.length) },
    { id: 'claros', titulo: 'Sin dudas', texto: 'La franja es un rectángulo limpio y el fondo la tapa justa.', filas: cambian.filter((f) => !f.motivos.length) },
  ].filter((g) => g.filas.length);
  return (
    <div data-vista="llenar-franja" data-fase="lista">
      <div className="mb-3 rounded-lg border border-ink-700 bg-ink-950/40 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-ink-100">
            {cambian.length === 0 ? 'No hay ninguna franja para llenar' : `${cambian.length} tamaños con la franja pintada en el dibujo`}
          </span>
          {volver}
        </div>
        <p className="mt-1.5 text-[11px] leading-snug text-ink-300">
          En estos tamaños el dibujo trae pintada la franja del nombre. El lugar del nombre pasa a ocuparla entera (la letra sale más grande) y el programa le pone siempre su fondo encima, del color que elija el cliente.
          Todavía no se guardó nada. Lo que habías acomodado a mano no se mueve.
        </p>
        {sinLetra && <p className="mt-1 text-[11px] text-amber-200">No hay ninguna tipografía cargada: no se pueden dibujar las muestras.</p>}
        {cambian.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" data-accion="tildar-todos" onClick={() => onTildarTodos(cambian.map(claveDe), tildadas.length < cambian.length)}
              className="rounded border border-ink-700 px-2.5 py-1 text-[11px] text-ink-200 hover:bg-ink-800">
              {tildadas.length === cambian.length ? 'Destildar todos' : 'Tildar todos'}
            </button>
            <button type="button" data-accion="guardar-franjas" disabled={ocupado || tildadas.length === 0} onClick={() => onGuardar(tildadas)}
              className="rounded bg-accent-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-accent-500 disabled:opacity-40">
              {tildadas.length === 0 ? 'Guardar' : `Guardar ${tildadas.length} ${tildadas.length === 1 ? 'tamaño' : 'tamaños'}`}
            </button>
          </div>
        )}
      </div>
      {grupos.map((g) => (
        <section key={g.id} data-grupo={g.id} className="mb-4">
          <div className="mb-2">
            <span className={`text-sm font-semibold ${g.id === 'revisar' ? 'text-amber-200' : 'text-ink-100'}`}>{g.titulo} ({g.filas.length})</span>
            <span className="ml-2 text-[11px] text-ink-400">{g.texto}</span>
          </div>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {g.filas.map((f) => (
              <Tarjeta key={claveDe(f)} fila={f} api={api} family={family} ocupado={ocupado} tildada={estado.tildadas.has(claveDe(f))} onTildar={onTildar} onCorregir={onCorregir} />
            ))}
          </ul>
        </section>
      ))}
      {(quedan.length > 0 || estado.sinLeer.length > 0) && (
        <details data-grupo="quedan" className="rounded-lg border border-ink-800 bg-ink-950/40 p-3 text-[11px] text-ink-300">
          <summary className="cursor-pointer font-medium text-ink-200">Quedan como están ({quedan.length + estado.sinLeer.length})</summary>
          <ul className="mt-1.5 space-y-0.5">
            {quedan.map((f) => <li key={claveDe(f)}><b>{f.nombre}</b> {f.tamano}: {f.porque}</li>)}
            {estado.sinLeer.map((f) => <li key={claveDe(f)} className="text-red-200"><b>{f.nombre}</b> {f.tamano}: no se pudo leer el dibujo.</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}
