import { CLAVES_TAMANO, SANGRADO_MM, TAMANOS } from '../rotulos/detectarRecuadro.js';
import { estadoDe, motivosDe, ordenParaRevisar, resumenLote, NOMBRE_TAMANO } from '../rotulos/cargaCarpeta.js';

// Pantalla de REVISIÓN de "Cargar carpeta" (Rótulos escolares → Modelos).
// Muestra todos los modelos que se leyeron de la carpeta con el recuadro del
// nombre ya puesto; los que hay que mirar van primero. El operador corrige los
// que hagan falta (abre el editor de siempre) y guarda todos de una.
// Solo dibuja: el estado y las acciones viven en RotulosManagerModal.

// Un tamaño con su recuadro dibujado encima. `ancho` en px.
function VistaTamano({ slot, tamKey, ancho, dudoso }) {
  const t = TAMANOS[tamKey];
  const totalW = t.cutW + 2 * SANGRADO_MM;
  const totalH = t.cutH + 2 * SANGRADO_MM;
  const alto = (ancho * totalH) / totalW;
  const pct = (n, total) => `${(n / total) * 100}%`;
  if (!slot) {
    return (
      <div
        className="flex items-center justify-center rounded border border-dashed border-ink-700 text-[10px] text-ink-500"
        style={{ width: `${ancho}px`, height: `${alto}px` }}
      >
        falta el {NOMBRE_TAMANO[tamKey]}
      </div>
    );
  }
  const b = slot.textBox;
  return (
    <div className="relative overflow-hidden rounded bg-white" style={{ width: `${ancho}px`, height: `${alto}px` }}>
      {slot.thumb && <img src={slot.thumb} alt="" draggable={false} className="absolute inset-0 h-full w-full" />}
      {/* corte */}
      <div
        className="pointer-events-none absolute border border-red-500/70"
        style={{ left: pct(SANGRADO_MM, totalW), top: pct(SANGRADO_MM, totalH), right: pct(SANGRADO_MM, totalW), bottom: pct(SANGRADO_MM, totalH), borderRadius: `${(t.radius / totalW) * ancho}px` }}
      />
      {/* recuadro del nombre */}
      {b && (
        <div
          data-recuadro={tamKey}
          className={`pointer-events-none absolute border-2 ${dudoso ? 'border-amber-400 bg-amber-400/25' : 'border-accent-500 bg-accent-500/20'}`}
          style={{
            left: pct(SANGRADO_MM + b.x, totalW),
            top: pct(SANGRADO_MM + b.y, totalH),
            width: pct(b.w, totalW),
            height: pct(b.h, totalH),
            transform: `rotate(${b.rotation || 0}deg)`,
            transformOrigin: 'center',
          }}
        />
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

function Tarjeta({ item, onAbrir, onIncluir, onListo }) {
  const estado = estadoDe(item);
  const motivos = motivosDe(item);
  const slots = CLAVES_TAMANO.map((k) => item.slots[k]).filter(Boolean);
  const girado = slots.some((s) => s.notas?.girada);
  const sangrado = slots.some((s) => s.notas?.sangrado);
  const dudoso = (k) => estado === 'revisar' && item.slots[k]?.confianza === 'baja';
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
        {item.idExistente && <Etiqueta color="gris" title="Es el mismo dibujo de un modelo que ya estaba cargado: se actualiza y conserva sus pedidos.">ya cargado</Etiqueta>}
        {girado && <Etiqueta color="gris" title="La imagen venía vertical: se giró para que entre en el rótulo.">girado</Etiqueta>}
        {sangrado && <Etiqueta color="gris" title="La imagen venía sin sangrado: se le agregó espejando el borde.">+ sangrado</Etiqueta>}
      </div>
      <button
        type="button"
        onClick={() => onAbrir(item.numero)}
        title="Abrir para corregir el recuadro"
        className="flex items-start gap-2 rounded text-left hover:bg-ink-800/40"
      >
        <VistaTamano slot={item.slots.grande} tamKey="grande" ancho={196} dudoso={dudoso('grande')} />
        <span className="flex flex-col gap-2">
          <VistaTamano slot={item.slots.intermedio} tamKey="intermedio" ancho={144} dudoso={dudoso('intermedio')} />
          <VistaTamano slot={item.slots.chico} tamKey="chico" ancho={144} dudoso={dudoso('chico')} />
          <span className="text-[10px] text-ink-500">
            {item.arteIncluyeRecuadro ? 'El arte ya trae el recuadro' : 'El recuadro lo dibuja el programa'}
          </span>
        </span>
      </button>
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
    </li>
  );
}

export default function RotulosCargaCarpeta({ lote, onAbrir, onIncluir, onListo, onFiltro, onBorrarLosDemas }) {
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
          {r.yaCargados > 0 && (
            <li>{r.yaCargados} {r.yaCargados === 1 ? 'modelo ya estaba cargado (mismo dibujo): se actualiza' : 'modelos ya estaban cargados (mismo dibujo): se actualizan'} con las imágenes y el recuadro nuevos. Antes se guarda una copia.</li>
          )}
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
            <Tarjeta key={it.numero} item={it} onAbrir={onAbrir} onIncluir={onIncluir} onListo={onListo} />
          ))}
        </ul>
      )}
    </div>
  );
}
