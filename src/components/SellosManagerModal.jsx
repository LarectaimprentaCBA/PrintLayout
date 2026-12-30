import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { abrirTipografia } from '../sellos/pdfSello.js';
import { leerDibujoSvg } from '../sellos/svgDibujo.js';
import { motivoDeSugerido } from '../sellos/comprobarSugerido.js';
import { letrasQueFaltan, nombreDeTipografia, vistaDeSugerido } from '../sellos/vistaSello.js';
import { avisoDeCopia, planDePublicacion, resumenSellos } from '../sellos/textosPublicar.js';
import SellosDibujos, { prepararCarpeta } from './SellosDibujos.jsx';
import SellosSugeridos from './SellosSugeridos.jsx';
import NombresImportar from './NombresImportar.jsx';
import { avisosDelPlan, leerNombresCsv, planDeNombres } from '../lib/nombresCsv.js';
import { BOTON, BOTON_PRINCIPAL, Dibujo, Interruptor, SelloVista, TextoEditable } from './SellosPiezas.jsx';

// "Sellos escolares": galería de dibujos, tipografías y sugeridos, y publicarlos en la
// web. Los archivos y la web los toca el proceso principal (electron/sellos/ipc.cjs).

const SOLAPAS = [['dibujos', 'Dibujos'], ['tipografias', 'Tipografías'], ['sugeridos', 'Sugeridos']];
const fechaDe = (x) => new Date(x.fecha).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const DIBUJO = { uno: 'dibujo', varios: 'dibujos' };
const COLOR = { ok: 'text-green-300', aviso: 'text-amber-300', err: 'text-red-300' };

export default function SellosManagerModal({ open, onClose }) {
  const api = typeof window !== 'undefined' ? window.printlayout?.sellos : null;
  const [solapa, setSolapa] = useState('dibujos');
  const [datos, setDatos] = useState(null); // { dibujos, tipografias, sugeridos }
  const [svgs, setSvgs] = useState({});
  const [fuentes, setFuentes] = useState({}); // id → abrirTipografia
  const [rev, setRev] = useState(null);
  const [progreso, setProgreso] = useState(null);
  const [draft, setDraft] = useState(null);
  const [importar, setImportar] = useState(null); // { archivo, plan, avisos }
  const [prueba, setPrueba] = useState('Valentina');
  const [plan, setPlan] = useState(null);
  const [respaldos, setRespaldos] = useState(null);
  const [lugar, setLugar] = useState(null); // { base, compartida }
  const [vuelta, setVuelta] = useState(0);
  const [apagarAjenos, setApagarAjenos] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState(null);
  const turno = useRef(0);

  const error = (e) => setMensaje({ kind: 'err', text: (e && (e.error || e.message)) || 'No se pudo.' });
  // Pide algo al proceso principal; si falla lo muestra. → la respuesta o null
  const pedir = useCallback(async (fn) => {
    setOcupado(true);
    try {
      const r = await fn();
      if (r?.canceled) return null;
      if (!r?.ok) { error(r); return null; }
      return r;
    } catch (e) { error(e); return null; } finally { setOcupado(false); }
  }, []);
  const poner = (r) => setDatos({ dibujos: r.dibujos, tipografias: r.tipografias, sugeridos: r.sugeridos, deCopia: r.deCopia || [] });
  const traerSvgs = useCallback(async () => { const r = await pedir(() => api.svgs()); if (r) setSvgs(r.svgs); }, [api, pedir]);

  useEffect(() => {
    if (!open || !api) return undefined;
    const mio = ++turno.current;
    setMensaje(null); setPlan(null); setRev(null); setProgreso(null); setDraft(null); setImportar(null); setRespaldos(null); setDatos(null);
    (async () => {
      const r = await pedir(() => api.estado());
      if (!r || turno.current !== mio) return;
      poner(r); setLugar({ base: r.base, compartida: r.compartida });
      if (r.traido) setMensaje({ kind: 'ok', text: `La galería ahora es compartida (${r.base}). De esta PC entraron: ${r.traido.dibujos} dibujos, ${r.traido.tipografias} tipografías y ${r.traido.sugeridos} sugeridos. Lo que ya estaba quedó como estaba.` });
      await traerSvgs();
    })();
    return () => { turno.current += 1; };
  }, [open, api, pedir, traerSvgs, vuelta]);

  // Las tipografías se abren una vez cada una.
  useEffect(() => {
    if (!open || !datos) return undefined;
    let vivo = true;
    (async () => {
      const nuevas = {};
      for (const t of datos.tipografias) {
        if (fuentes[t.id]) continue;
        try {
          const r = await api.tipografiaLeer(t.id);
          if (r?.ok) nuevas[t.id] = await abrirTipografia(r.bytes);
        } catch { /* se ve como "falta la tipografía" */ }
      }
      if (vivo && Object.keys(nuevas).length) setFuentes((f) => ({ ...f, ...nuevas }));
    })();
    return () => { vivo = false; };
  }, [open, datos, api]); // eslint-disable-line react-hooks/exhaustive-deps

  const leidos = useMemo(() => {
    const memoria = new Map();
    return (id) => {
      if (!memoria.has(id)) { let d = null; try { d = svgs[id] ? leerDibujoSvg(svgs[id]) : null; } catch { /* roto */ } memoria.set(id, d); }
      return memoria.get(id);
    };
  }, [svgs]);
  const metricas = Object.values(fuentes)[0]?.metricas;

  const cerrar = useCallback(() => {
    if (rev && !window.confirm('Hay una carpeta sin guardar. ¿Cerrar igual?')) return;
    if (draft && !window.confirm('Hay un sugerido sin guardar. ¿Cerrar igual?')) return;
    onClose?.();
  }, [rev, draft, onClose]);
  useEffect(() => {
    if (!open) return undefined;
    const tecla = (e) => { if (e.key !== 'Escape' || ocupado) return; if (respaldos) setRespaldos(null); else if (plan) setPlan(null); else if (importar) setImportar(null); else cerrar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [open, ocupado, plan, respaldos, importar, cerrar]);

  if (!open) return null;

  // Un sugerido que no se puede armar no se guarda (el proceso principal lo comprueba igual).
  const dibujoDelDraft = draft?.dibujo_id ? datos?.dibujos.find((d) => d.id === draft.dibujo_id) : null;
  const letraDelDraft = draft && fuentes[draft.tipografia_id];
  let noSirve = '';
  if (letraDelDraft) { try { noSirve = motivoDeSugerido({ sugerido: draft, metricas: letraDelDraft.metricas, medidas: dibujoDelDraft }); } catch (e) { noSirve = e.message; } }

  const cargarCarpeta = async () => {
    setMensaje(null);
    const c = await pedir(() => api.carpetaElegir());
    if (!c) return;
    const mio = turno.current;
    setOcupado(true);
    try {
      const r = await prepararCarpeta(c, { sigue: () => turno.current === mio, onProgreso: (hecho, total) => setProgreso({ hecho, total }) });
      if (r && turno.current === mio) setRev(r);
    } catch (e) { error(e); } finally { setProgreso(null); setOcupado(false); }
  };
  const elegidos = rev ? rev.items.filter((x) => x.incluir) : [];
  const guardarCarpeta = async () => {
    const r = await pedir(() => api.dibujosAplicar({ entradas: elegidos.map((x) => x.entrada), apagar: rev.apagar }));
    if (!r) return;
    poner(r.estado); setRev(null); await traerSvgs();
    setMensaje({ kind: 'ok', text: `Guardado. Nuevos: ${r.nuevos}. Cambiados: ${r.cambiados}. Apagados: ${r.apagados}. En la web todavía no cambió nada: falta “Publicar a la web”.` });
  };
  const editarDibujo = async (id, cambios) => {
    setMensaje(null);
    const r = await pedir(() => api.dibujoEditar(id, cambios));
    if (r) poner(r);
    return !!r;
  };
  // Nombre, categoría y palabras de búsqueda (contrato web §16.8).
  const nombrar = async (id, despues) => {
    setMensaje(null);
    const r = await pedir(() => api.nombresGuardar([{ id, despues }]));
    if (r) poner(r);
    return !!r;
  };
  const importarNombres = async () => {
    setMensaje(null);
    const r = await pedir(() => api.nombresElegir());
    if (!r) return;
    try {
      const { filas, avisos } = leerNombresCsv(r.texto);
      const p = planDeNombres(filas, datos.dibujos.map((d) => ({ id: d.id, codigo: d.codigo, nombre: d.nombre === d.codigo ? '' : d.nombre, categoria: d.categoria, palabras: d.palabras })));
      setImportar({ archivo: r.archivo, plan: p, avisos: avisosDelPlan(p, DIBUJO, avisos) });
    } catch (e) { error(e); }
  };
  const guardarNombres = async () => {
    const r = await pedir(() => api.nombresGuardar(importar.plan.cambian.map(({ id, antes, despues }) => ({ id, antes, despues }))));
    if (!r) return;
    poner(r); setImportar(null);
    setMensaje({
      kind: r.vencidos.length ? 'aviso' : 'ok',
      text: `Listo: se ${r.tocados === 1 ? 'cambió 1 dibujo' : `cambiaron ${r.tocados} dibujos`}.${r.vencidos.length ? ` No toqué ${r.vencidos.join(', ')}: cambiaron desde otra PC mientras mirabas la lista. Importala de nuevo.` : ''} En la web todavía no cambió nada: falta “Publicar a la web”.`,
    });
  };
  const sumarTipografia = async () => {
    setMensaje(null);
    const a = await pedir(() => api.tipografiaElegir());
    if (!a) return;
    let t;
    try { t = await abrirTipografia(a.bytes); } catch (e) { setMensaje({ kind: 'err', text: `No sirve para sellos: ${e.message}.` }); return; }
    const faltan = letrasQueFaltan(t.metricas);
    if (faltan.length && !window.confirm(`A esta tipografía le faltan: ${faltan.join(' ')}\n\nLos sellos que lleven esas letras no se van a poder armar.\n\n¿Agregarla igual?`)) return;
    const familia = nombreDeTipografia(t.font, a.nombre);
    const av = await pedir(() => api.tipografiaAviso({ familia, bytes: a.bytes }));
    if (!av || !window.confirm(av.aviso)) return;
    const r = await pedir(() => api.tipografiaAgregar({ familia, bytes: a.bytes }));
    if (r) { poner(r); setMensaje({ kind: 'ok', text: `Agregada: ${r.tipografia.familia}.` }); }
  };
  const editarTipografia = async (t, cambios) => {
    setMensaje(null);
    const usan = datos.sugeridos.filter((s) => s.activo !== false && s.tipografia_id === t.id);
    if (cambios.activo === false && usan.length && !window.confirm(`«${t.familia}» la usan ${usan.length === 1 ? '1 sugerido' : `${usan.length} sugeridos`}: ${usan.map((s) => s.nombre).join(', ')}.\n\nApagada, no se publican. ¿Apagarla?`)) return false;
    const r = await pedir(() => api.tipografiaEditar(t.id, cambios));
    if (r) poner(r);
    return !!r;
  };
  const guardarSugerido = async (s) => {
    setMensaje(null);
    const r = await pedir(() => api.sugeridoGuardar(s));
    if (r) { poner(r); setDraft(null); }
  };
  const borrarSugerido = async (s) => {
    if (!window.confirm(`¿Borrar el sugerido «${s.nombre}»?`)) return;
    const r = await pedir(() => api.sugeridoBorrar(s.id));
    if (r) poner(r);
  };
  const moverSugerido = async (i, paso) => {
    const [a, b] = [datos.sugeridos[i], datos.sugeridos[i + paso]];
    const r1 = await pedir(() => api.sugeridoGuardar({ id: a.id, orden: b.orden }));
    const r2 = r1 && await pedir(() => api.sugeridoGuardar({ id: b.id, orden: a.orden }));
    if (r2 || r1) poner(r2 || r1);
  };

  const mirarWeb = async () => {
    setMensaje(null); setApagarAjenos(false);
    const c = await pedir(() => api.webComparar());
    if (c) { poner(c.estado); setPlan(planDePublicacion(c)); }
  };
  const publicar = async () => {
    const apagar = plan.ajenos && apagarAjenos ? plan.ajenos.ids : [];
    if (apagar.length && plan.ajenos.muchos && !window.confirm(plan.ajenos.confirmar)) return;
    const muchos = !!(apagar.length && plan.ajenos.muchos);
    setPlan(null); setMensaje({ kind: 'aviso', text: 'Publicando a la web…' });
    const r = await pedir(() => api.publicar({ apagar, confirmaMuchos: muchos }));
    if (r) setMensaje(resumenSellos(r.resultado));
  };

  const confirmarListas = async () => {
    if (!window.confirm('¿Ya miraste que esté todo como tiene que estar, sobre todo lo que habías apagado?\n\nEsta lista pasa a ser la buena para todas las PC. La web no cambia hasta que publiques.')) return;
    const r = await pedir(() => api.listasConfirmar());
    if (r) { poner(r); setPlan(null); setMensaje({ kind: 'ok', text: 'Lista confirmada. En la web todavía no cambió nada.' }); }
  };
  const verRespaldos = async () => { setMensaje(null); const r = await pedir(() => api.respaldos()); if (r) setRespaldos(r.respaldos); };
  const volverA = async (x) => {
    if (!window.confirm(`¿Volver a la galería de sellos del ${fechaDe(x)}?\n\nVuelven los dibujos, las tipografías y los sugeridos tal como estaban, para todas las PC. Antes se guarda una copia de lo de ahora. La web no cambia hasta que publiques.`)) return;
    const r = await pedir(() => api.respaldoVolver(x.nombre));
    if (!r) return;
    setRespaldos(null); poner(r.estado); await traerSvgs();
    setMensaje(r.faltan.length ? { kind: 'aviso', text: `Se volvió al ${fechaDe(x)}, pero falta el archivo de: ${r.faltan.join(', ')}.` } : { kind: 'ok', text: `Se volvió al ${fechaDe(x)}. En la web todavía no cambió nada.` });
  };

  const trabajando = !!(rev || progreso || draft || importar);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div data-ventana="sellos" className="flex h-[92vh] w-[70rem] max-w-[96vw] flex-col rounded-lg border border-ink-700 bg-ink-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-ink-700 p-4">
          <div>
            <h3 className="text-sm font-semibold text-ink-100">Sellos escolares</h3>
            <p className="mt-0.5 text-xs text-ink-400">Los dibujos, las tipografías y los sellos sugeridos que el cliente ve en la web.</p>
            {lugar && <p data-lugar className="mt-0.5 text-[10px] text-ink-500">{lugar.compartida ? 'Galería compartida entre las PC' : 'Galería sólo de esta PC'}: {lugar.base}</p>}
          </div>
          <div className="flex overflow-hidden rounded-md border border-ink-700 bg-ink-800">
            {SOLAPAS.map(([id, t]) => (
              <button key={id} type="button" data-solapa={id} disabled={trabajando} onClick={() => { setSolapa(id); setMensaje(null); }} className={`px-3 py-1.5 text-xs disabled:opacity-60 ${solapa === id ? 'bg-accent-600 text-white' : 'text-ink-200 hover:bg-ink-700'}`}>{t}</button>
            ))}
          </div>
        </div>
        {datos?.deCopia.length > 0 && (
          <div data-de-copia className="flex items-center gap-4 border-b border-red-500/50 bg-red-500/10 px-4 py-3 text-[11px] text-red-100">
            <span className="flex-1">{avisoDeCopia(datos.deCopia)}</span>
            <button type="button" data-accion="confirmar-listas" className={BOTON} disabled={ocupado || trabajando} onClick={confirmarListas}>Ya la revisé, está bien</button>
          </div>
        )}
        <div className="flex-1 overflow-y-auto p-4">
          {!datos && (
            <div data-sin-galeria className="py-16 text-center text-xs text-ink-300">
              {mensaje?.kind === 'err' ? (<><p className="mx-auto max-w-xl text-red-300">{mensaje.text}</p><button type="button" data-accion="reintentar" className={`${BOTON} mt-4`} disabled={ocupado} onClick={() => setVuelta((v) => v + 1)}>Probar de nuevo</button></>) : 'Abriendo la galería…'}
            </div>
          )}
          {datos && solapa === 'dibujos' && importar && (
            <NombresImportar {...importar} que={DIBUJO} ocupado={ocupado} onGuardar={guardarNombres} onCancelar={() => setImportar(null)} verDe={(id) => <Dibujo svg={svgs[id]} className="h-12 w-12" />} />
          )}
          {datos && solapa === 'dibujos' && !importar && (
            <SellosDibujos dibujos={datos.dibujos} svgs={svgs} metricas={metricas} rev={rev} progreso={progreso} ocupado={ocupado || !metricas}
              onCargar={cargarCarpeta} onCambiarRev={(c) => setRev((r) => ({ ...r, ...c }))} onEditar={editarDibujo} onNombrar={nombrar} onImportar={importarNombres} />
          )}
          {datos && solapa === 'tipografias' && (
            <div>
              <div className="mb-3 flex items-center justify-between text-xs text-ink-400">Son sólo para sellos: no se mezclan con las de rótulos. Tienen que ser .ttf.
                <button type="button" data-accion="sumar-tipografia" disabled={ocupado} onClick={sumarTipografia} className={BOTON_PRINCIPAL}>Agregar tipografía…</button>
              </div>
              <ul className="divide-y divide-ink-800 rounded border border-ink-800">
                {datos.tipografias.map((t) => (
                  <li key={t.id} data-tipografia={t.id} className="flex items-center gap-4 p-2">
                    <div className={t.activo === false ? 'opacity-40' : ''}>
                      <SelloVista ancho={210} vista={vistaDeSugerido({ sugerido: { aparato: '901', orientacion: 'horizontal', datos: [{ texto: 'Hoja N°', relleno: 'puntos' }] }, nombre: 'Íñigo Peña', tipografia: fuentes[t.id] })} />
                    </div>
                    <div className="w-64"><TextoEditable valor={t.familia} onGuardar={(familia) => editarTipografia(t, { familia })} /></div>
                    <Interruptor prendido={t.activo !== false} disabled={ocupado} onChange={(activo) => editarTipografia(t, { activo })} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {datos && solapa === 'sugeridos' && (
            <SellosSugeridos sugeridos={datos.sugeridos} tipografias={datos.tipografias} dibujos={datos.dibujos} svgs={svgs} fuentes={fuentes} leidos={leidos} prueba={prueba} onPrueba={setPrueba}
              draft={draft} noSirve={noSirve} onDraft={(d) => { setMensaje(null); setDraft(d); }} ocupado={ocupado} onGuardar={guardarSugerido} onBorrar={borrarSugerido} onMover={moverSugerido} />
          )}
        </div>
        {respaldos && (
          <div data-respaldos className="border-t border-ink-700 bg-ink-950/60 p-4 text-[11px] text-ink-200">
            <div className="mb-2 flex items-center justify-between"><span className="font-medium">Respaldos de la galería. Se guarda uno por día al primer cambio, y otro antes de cada carga de carpeta y de cada lista de nombres.</span><button type="button" className={BOTON} onClick={() => setRespaldos(null)}>Cerrar respaldos</button></div>
            {respaldos.length === 0 ? <p className="text-ink-400">Todavía no hay ninguno.</p> : (
              <ul className="max-h-44 divide-y divide-ink-800 overflow-y-auto">
                {respaldos.map((x) => (
                  <li key={x.nombre} data-respaldo={x.nombre} className="flex items-center gap-3 py-1"><span className="w-36">{fechaDe(x)}</span>
                    <span className="flex-1 text-ink-400">{x.dibujos === null ? 'Dañado: no se puede usar' : `${x.dibujos} dibujos, ${x.tipografias} tipografías, ${x.sugeridos} sugeridos`}</span>
                    <button type="button" className={BOTON} disabled={ocupado || x.dibujos === null} onClick={() => volverA(x)}>Volver a este</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {plan && (
          <div data-plan className="border-t border-amber-500/40 bg-amber-500/10 p-4 text-[11px] text-amber-100">
            <div className="mb-1 font-medium">{plan.bloqueo || (plan.nada && !plan.ajenos ? 'La web ya está igual que esta PC.' : 'Esto va a cambiar en la web:')}</div>
            {plan.lineas.map((l) => <div key={l}>• {l}</div>)}
            {plan.ajenos && !plan.bloqueo && (
              <div className="mt-2 rounded border border-amber-500/40 p-2">{plan.ajenos.texto} Puede ser de otra PC.
                <label className="mt-1 flex items-center gap-1 font-medium"><input type="checkbox" data-apagar-ajenos checked={apagarAjenos} onChange={(e) => setApagarAjenos(e.target.checked)} />{plan.ajenos.casilla}</label>
              </div>
            )}
            <div className="mt-2 flex gap-2">
              {!plan.bloqueo && <button type="button" data-accion="confirmar-publicar" disabled={ocupado} onClick={publicar} className="rounded bg-emerald-600 px-3 py-1 text-[11px] font-medium text-white hover:bg-emerald-500 disabled:opacity-40">Publicar</button>}
              <button type="button" onClick={() => setPlan(null)} className={BOTON}>Cancelar</button>
            </div>
          </div>
        )}
        <div className="flex items-center gap-2 border-t border-ink-700 p-4">
          <span data-aviso="sellos" className={`max-h-40 min-w-0 flex-1 overflow-y-auto whitespace-pre-line text-[11px] leading-tight ${COLOR[mensaje?.kind] || ''}`}>{mensaje?.text}</span>
          {rev ? (
            <>
              <button type="button" className={BOTON} disabled={ocupado} onClick={() => setRev(null)}>Descartar</button>
              <button type="button" data-accion="guardar-carpeta" className={BOTON_PRINCIPAL} disabled={ocupado || (!elegidos.length && !rev.apagar.length)} onClick={guardarCarpeta}>Guardar {elegidos.length} dibujos{rev.apagar.length ? ` y apagar ${rev.apagar.length}` : ''}</button>
            </>
          ) : draft ? (
            <>
              <button type="button" className={BOTON} disabled={ocupado} onClick={() => setDraft(null)}>Cancelar</button>
              <button type="button" data-accion="guardar-sugerido" className={BOTON_PRINCIPAL} disabled={ocupado || !!noSirve} title={noSirve || undefined} onClick={() => guardarSugerido(draft)}>Guardar sugerido</button>
            </>
          ) : (
            <>
              <button type="button" data-accion="respaldos" className={BOTON} disabled={ocupado || !!progreso || !!plan || !!importar} onClick={verRespaldos}>Respaldos…</button>
              <button type="button" data-accion="publicar" disabled={ocupado || !!respaldos || !datos || !!progreso || !!plan || !!importar} onClick={mirarWeb} className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-40">Publicar a la web…</button>
              <button type="button" className={BOTON} disabled={ocupado} onClick={cerrar}>Cerrar</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
