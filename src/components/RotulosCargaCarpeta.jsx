import { CLAVES_TAMANO } from '../rotulos/detectarRecuadro.js';
import {
  estadoDe, motivosDe, ordenParaRevisar, resumenLote, lineasDeLoQueCambia, marcasDe, cambiaDeNombre,
  usaDetectado, preguntaSiEsElMismo, numerosRepetidos, NOMBRE_TAMANO,
} from '../rotulos/cargaCarpeta.js';
import RotulosVistaRecuadros from './RotulosVistaRecuadros.jsx';

// Pantalla de REVISIÓN de "Cargar carpeta" (Rótulos escolares → Modelos).
// Muestra todos los modelos que se leyeron de la carpeta con el recuadro del
// nombre ya puesto; los que hay que mirar van primero. El operador corrige los
// que hagan falta (abre el editor de siempre) y guarda todos de una.
//
// En un modelo que YA estaba cargado entra solo el dibujo: el recuadro, la marca
// y los tamaños que no vienen quedan como estaban. Donde el dibujo cambió justo
// bajo el recuadro se ven los dos (el de antes en azul, el nuevo en verde) y se
// elige con los dos botones de abajo de ese tamaño.
// Solo dibuja: el estado y las acciones viven en RotulosManagerModal.

// ¿En este tamaño hay dos recuadros para elegir?
const hayDos = (slot) => !!slot && !!slot.anterior && slot.duda && !slot.aMano;

function cajasDe(slot, dudoso) {
  if (!slot) return [];
  if (hayDos(slot)) {
    const nuevo = slot.eleccion === 'detectado';
    return [
      { caja: slot.anterior.textBox, color: 'azul', elegida: !nuevo, rol: 'anterior' },
      { caja: slot.detectado.textBox, color: 'verde', elegida: nuevo, rol: 'detectado' },
    ];
  }
  return [{ caja: slot.textBox, color: dudoso ? 'ambar' : 'azul' }];
}

// Un tamaño de la tarjeta, con sus botones para elegir si hay dos recuadros.
function Tamano({ item, tamKey, ancho, dudoso, onAbrir, onElegir }) {
  const slot = item.slots[tamKey];
  if (!slot) {
    const queda = (item.quedan || []).includes(tamKey);
    return (
      <RotulosVistaRecuadros
        tamKey={tamKey}
        ancho={ancho}
        vacio={queda ? `el ${NOMBRE_TAMANO[tamKey]} no viene: queda como estaba` : `falta el ${NOMBRE_TAMANO[tamKey]}`}
      />
    );
  }
  const dos = hayDos(slot);
  // Cada botón lleva debajo una raya del color de su recuadro (azul = el de antes, verde = el nuevo).
  const boton = (cual, texto, tono, raya) => {
    const puesto = cual === 'detectado' ? slot.eleccion === 'detectado' : slot.eleccion === 'anterior';
    return (
      <button
        type="button"
        data-elegir={`${tamKey}-${cual}`}
        data-puesto={puesto ? 'si' : 'no'}
        onClick={() => onElegir(item.numero, tamKey, cual)}
        className={`flex-1 whitespace-nowrap border-b-2 px-1 py-0.5 text-[10px] leading-tight ${raya} ${puesto ? tono : 'text-ink-200 hover:bg-ink-700'}`}
      >
        {texto}
      </button>
    );
  };
  return (
    <div className="flex flex-col gap-1" style={{ width: `${ancho}px` }}>
      <RotulosVistaRecuadros
        tamKey={tamKey}
        ancho={ancho}
        imagen={slot.thumb}
        cajas={cajasDe(slot, dudoso)}
        onClick={() => onAbrir(item.numero)}
        title="Abrir para corregir el recuadro"
      />
      {dos && (
        <div data-dos-recuadros={tamKey} className="flex overflow-hidden rounded border border-ink-700 bg-ink-800">
          {boton('anterior', 'El de antes', 'bg-accent-600 text-white', 'border-accent-500')}
          <span className="w-px bg-ink-700" />
          {boton('detectado', 'El nuevo', 'bg-emerald-600 text-white', 'border-emerald-400')}
        </div>
      )}
    </div>
  );
}

function Etiqueta({ color, children, title }) {
  const tono = {
    verde: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200',
    ambar: 'border-amber-500/50 bg-amber-500/15 text-amber-200',
    gris: 'border-ink-600 bg-ink-800 text-ink-300',
  }[color];
  return <span title={title} className={`rounded border px-1.5 py-0.5 text-[10px] leading-none ${tono}`}>{children}</span>;
}

// "El arte ya trae el recuadro": en cuáles tamaños sí y en cuáles no.
function textoDeMarcas(item) {
  const marcas = marcasDe(item);
  const claves = CLAVES_TAMANO.filter((k) => k in marcas);
  const si = claves.filter((k) => marcas[k]);
  const no = claves.filter((k) => !marcas[k]);
  if (no.length === 0) return 'El arte ya trae el recuadro';
  if (si.length === 0) return 'El recuadro lo dibuja el programa';
  const lista = (ks) => ks.map((k) => NOMBRE_TAMANO[k]).join(' y ');
  return `El arte trae el recuadro en el ${lista(si)}; en el ${lista(no)} lo dibuja el programa`;
}

function Tarjeta({ item, repetido, onAbrir, onIncluir, onListo, onElegir, onVolverADetectar, onSeparar, onEsElMismo }) {
  const estado = estadoDe(item);
  const motivos = motivosDe(item);
  const slots = CLAVES_TAMANO.map((k) => item.slots[k]).filter(Boolean);
  const girado = slots.some((s) => s.notas?.girada);
  const sangrado = slots.some((s) => s.notas?.sangrado);
  const dudoso = (k) => estado === 'revisar' && usaDetectado(item.slots[k]) && item.slots[k]?.confianza === 'baja';
  const conAnterior = slots.some((s) => s.anterior);
  const tam = (k, ancho) => <Tamano item={item} tamKey={k} ancho={ancho} dudoso={dudoso(k)} onAbrir={onAbrir} onElegir={onElegir} />;
  return (
    <li
      data-modelo={item.numero}
      data-estado={estado}
      className={`flex flex-col gap-2 rounded-lg border p-2.5 ${estado === 'revisar' ? 'border-amber-500/50 bg-amber-500/5' : 'border-ink-800 bg-ink-950/40'} ${estado === 'fuera' ? 'opacity-45' : ''}`}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-sm font-semibold text-ink-100">Modelo {item.numero}</span>
        {estado === 'listo' && <Etiqueta color="verde">{item.revisado ? 'Revisado' : 'Listo'}</Etiqueta>}
        {estado === 'revisar' && <Etiqueta color="ambar">Para revisar</Etiqueta>}
        {estado === 'fuera' && <Etiqueta color="gris">No se carga</Etiqueta>}
        {item.idExistente && <Etiqueta color="gris" title="Es un modelo que ya estaba cargado: se le cambia solo el dibujo y conserva su recuadro, su marca y sus pedidos.">ya cargado</Etiqueta>}
        {girado && <Etiqueta color="gris" title="La imagen venía vertical: se giró para que entre en el rótulo.">girado</Etiqueta>}
        {sangrado && <Etiqueta color="gris" title="La imagen venía sin sangrado: se le agregó espejando el borde.">+ sangrado</Etiqueta>}
      </div>
      {cambiaDeNombre(item) && (
        <div data-cambia-nombre={item.numero} className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] leading-snug text-amber-200">
          Hoy está cargado como «{item.nombreAnterior}» (mismo dibujo): pasa a llamarse «{item.numero}».
        </div>
      )}
      {preguntaSiEsElMismo(item) && (
        <div data-es-el-mismo={item.numero} className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[11px] leading-snug text-amber-100">
          <div>Ya hay un modelo «{item.numero}» cargado. <b>¿Es el mismo modelo?</b></div>
          <div className="mt-1 flex gap-1.5">
            {[[true, 'Sí, es el mismo'], [false, 'No, es otro']].map(([si, texto]) => {
              const puesto = si === !!item.idExistente;
              return (
                <button key={texto} type="button" data-mismo={si ? 'si' : 'no'} data-puesto={puesto ? 'si' : 'no'} onClick={() => onEsElMismo(item.numero, si)}
                  className={`rounded border px-2 py-0.5 text-[11px] ${puesto ? 'border-accent-500 bg-accent-600 text-white' : 'border-ink-600 text-ink-200 hover:bg-ink-800'}`}>
                  {texto}
                </button>
              );
            })}
          </div>
          <div className="mt-1 text-[10px] text-amber-200/80">
            {item.idExistente ? 'Se cambian los tamaños que vinieron y se conservan los demás.' : 'Se carga como un modelo nuevo y el que ya estaba queda como está.'}
          </div>
        </div>
      )}
      {repetido && (
        <div className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] leading-snug text-amber-200">
          Ya hay cargado otro modelo «{item.numero}» con otro dibujo: van a quedar dos con ese número.
        </div>
      )}
      <div className="flex items-start gap-2">
        {tam('grande', 196)}
        <span className="flex flex-col gap-2">
          {tam('intermedio', 144)}
          {tam('chico', 144)}
        </span>
      </div>
      <div className="text-[10px] leading-snug text-ink-500">
        {textoDeMarcas(item)}
        {CLAVES_TAMANO.some((k) => item.slots[k]?.cubre) && ` · Fondo que tapa la franja: ${CLAVES_TAMANO.filter((k) => item.slots[k]?.cubre).map((k) => NOMBRE_TAMANO[k]).join(' y ')}`}
        {CLAVES_TAMANO.some((k) => item.slots[k]?.obligatorio || item.obligatoriosQueQuedan?.[k]) && ` · Fondo obligatorio: ${CLAVES_TAMANO.filter((k) => item.slots[k]?.obligatorio || (!item.slots[k] && item.obligatoriosQueQuedan?.[k])).map((k) => NOMBRE_TAMANO[k]).join(' y ')}`}
      </div>
      {CLAVES_TAMANO.some((k) => item.slots[k]?.sinFranja) && (
        <div data-sin-franja={item.numero} className="text-[10px] leading-snug text-emerald-200">
          Este dibujo ya no trae pintada la franja del nombre en el {CLAVES_TAMANO.filter((k) => item.slots[k]?.sinFranja).map((k) => NOMBRE_TAMANO[k]).join(' y ')}: ahí el recuadro lo dibuja el programa, como en los demás.
        </div>
      )}
      {estado === 'revisar' && motivos.length > 0 && (
        <div className="text-[10px] leading-snug text-amber-200">{motivos.join(' · ')}</div>
      )}
      <div className="mt-auto flex flex-wrap gap-1.5">
        <button type="button" onClick={() => onAbrir(item.numero)} disabled={estado === 'fuera'}
          className="rounded border border-ink-700 px-2 py-1 text-[11px] text-ink-200 hover:bg-ink-800 disabled:opacity-40">
          Corregir
        </button>
        {estado === 'revisar' && (
          <button type="button" onClick={() => onListo(item.numero, true)}
            className="rounded border border-emerald-600/60 px-2 py-1 text-[11px] text-emerald-200 hover:bg-emerald-500/10">
            Está bien así
          </button>
        )}
        <button type="button" onClick={() => onIncluir(item.numero, !item.incluir)}
          className="ml-auto rounded border border-ink-700 px-2 py-1 text-[11px] text-ink-300 hover:bg-ink-800">
          {item.incluir ? 'No cargar' : 'Cargar'}
        </button>
      </div>
      {item.idExistente && estado !== 'fuera' && (conAnterior || !preguntaSiEsElMismo(item)) && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-ink-800 pt-1.5 text-[10px]">
          {conAnterior && (
            <button type="button" data-accion="volver-a-detectar" onClick={() => onVolverADetectar(item.numero)}
              title="Mostrar en cada tamaño el recuadro de antes y el que encuentra el programa en el dibujo nuevo, para elegir"
              className="text-accent-200 underline-offset-2 hover:underline">
              Volver a detectar
            </button>
          )}
          {!preguntaSiEsElMismo(item) && (
            <button type="button" data-accion="no-es-el-mismo" onClick={() => onSeparar(item.numero)}
              title="Cargarlo como un modelo nuevo. El que ya estaba queda como está, con su nombre."
              className="text-ink-300 underline-offset-2 hover:underline">
              No es el mismo modelo
            </button>
          )}
        </div>
      )}
    </li>
  );
}

export default function RotulosCargaCarpeta({ lote, modelosCargados = [], onAbrir, onIncluir, onListo, onFiltro, onBorrarLosDemas, onElegir, onVolverADetectar, onSeparar, onEsElMismo }) {
  if (!lote) return null;

  if (lote.fase === 'analizando' || lote.fase === 'guardando') {
    const p = lote.progreso || { hecho: 0, total: 1, texto: '' };
    const pct = p.total > 0 ? Math.round((p.hecho / p.total) * 100) : 0;
    return (
      <div data-carga-carpeta={lote.fase} className="rounded-lg border border-ink-700 bg-ink-950/40 p-6">
        <div className="text-sm font-medium text-ink-100">
          {lote.fase === 'analizando' ? 'Leyendo la carpeta y buscando el recuadro del nombre…' : 'Guardando los modelos…'}
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded bg-ink-800">
          <div className="h-full bg-accent-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-2 text-xs text-ink-400">{p.hecho} de {p.total} · {p.texto || ''}</div>
      </div>
    );
  }

  const r = resumenLote(lote.items);
  const visibles = ordenParaRevisar(lote.items).filter((it) => lote.filtro !== 'revisar' || estadoDe(it) === 'revisar');
  const sinPar = lote.sinPar || [];
  // Números que quedarían dos veces en el catálogo.
  const repetidos = new Set(numerosRepetidos(lote.items, modelosCargados, !!lote.borrarLosDemas));
  return (
    <div data-carga-carpeta="revision">
      <div className="mb-3 rounded-lg border border-ink-700 bg-ink-950/40 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-ink-100">{r.total} modelos en la carpeta</span>
          <Etiqueta color="verde">{r.listos} listos</Etiqueta>
          {r.revisar > 0 && <Etiqueta color="ambar">{r.revisar} para revisar</Etiqueta>}
          {r.fuera > 0 && <Etiqueta color="gris">{r.fuera} sin cargar</Etiqueta>}
          <div className="ml-auto flex overflow-hidden rounded-md border border-ink-700 bg-ink-800">
            <button type="button" onClick={() => onFiltro('todos')}
              className={`px-2.5 py-1 text-[11px] ${lote.filtro !== 'revisar' ? 'bg-accent-600 text-white' : 'text-ink-200 hover:bg-ink-700'}`}>
              Todos
            </button>
            <button type="button" onClick={() => onFiltro('revisar')}
              className={`border-l border-ink-700 px-2.5 py-1 text-[11px] ${lote.filtro === 'revisar' ? 'bg-accent-600 text-white' : 'text-ink-200 hover:bg-ink-700'}`}>
              Solo para revisar
            </button>
          </div>
        </div>
        <div className="mt-1 truncate text-[11px] text-ink-500" title={lote.carpeta}>{lote.carpeta}</div>
        <ul className="mt-2 space-y-0.5 text-[11px] text-ink-300">
          <li>El recuadro azul es donde va el nombre. Los que están en ámbar no tienen un lugar claro: tocá “Corregir” y acomodalo, o “Está bien así”.</li>
          {lineasDeLoQueCambia(r).map((linea) => (
            <li key={linea} data-lo-que-cambia>{linea}</li>
          ))}
          {r.conSangrado > 0 && (
            <li>{r.conSangrado} {r.conSangrado === 1 ? 'modelo vino' : 'modelos vinieron'} sin sangrado: se lo agregué espejando el borde (antes la app los agrandaba y recortaba).</li>
          )}
          {r.girados.length > 0 && (
            <li>Vino vertical y lo giré: {r.girados.map((n) => `modelo ${n}`).join(', ')}. El nombre queda girado igual.</li>
          )}
          {(lote.ignorados || []).length > 0 && (
            <li className="text-amber-200">
              No entendí {lote.ignorados.length === 1 ? 'el nombre de 1 archivo' : `el nombre de ${lote.ignorados.length} archivos`}: {lote.ignorados.slice(0, 6).map((x) => x.nombre).join(', ')}{lote.ignorados.length > 6 ? '…' : ''}
            </li>
          )}
        </ul>
        {sinPar.length > 0 && (
          <label className="mt-2 flex cursor-pointer items-start gap-2 rounded border border-ink-800 bg-ink-900/60 px-2.5 py-2 text-[11px] text-ink-200">
            <input type="checkbox" checked={!!lote.borrarLosDemas} onChange={(e) => onBorrarLosDemas(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-accent-500" />
            <span>
              <span className="font-medium text-ink-100">
                Borrar del catálogo {sinPar.length === 1 ? 'el modelo de antes que no viene' : `los ${sinPar.length} modelos de antes que no vienen`} en esta carpeta
              </span>
              <span className="block text-ink-400">({sinPar.map((m) => m.nombre).join(', ')}). Se guarda una copia antes. En la web siguen activos hasta que publiques: ahí se apagan.</span>
            </span>
          </label>
        )}
      </div>

      {visibles.length === 0 ? (
        <p className="rounded border border-dashed border-ink-700 py-8 text-center text-xs text-ink-500">
          No queda ninguno para revisar.
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {visibles.map((it) => (
            <Tarjeta
              key={it.numero}
              item={it}
              repetido={it.incluir && repetidos.has(String(it.numero).trim())}
              onAbrir={onAbrir}
              onIncluir={onIncluir}
              onListo={onListo}
              onElegir={onElegir}
              onVolverADetectar={onVolverADetectar}
              onSeparar={onSeparar}
              onEsElMismo={onEsElMismo}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
