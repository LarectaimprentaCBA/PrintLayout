import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clampCenterRotated,
  sanitizeBox,
  resizeBox,
  moveBox,
  RESIZE_HANDLES,
  RESIZE_EDGES,
} from '../rotulos/boxEditing.js';
import { CLAVES_TAMANO } from '../rotulos/detectarRecuadro.js';
import { prepararArte } from '../rotulos/prepararArte.js';
import {
  analizarCarpeta, guardarLote, materializarSlot, resumenLote, elegirRecuadro, pedirElegir, separarDelCargado, sinParDe,
  contestarSiEsElMismo, numerosRepetidos,
} from '../rotulos/cargaCarpeta.js';
import { cubreDe, esObligatorio, esObligatorioSuelto, incluyeRecuadroDe, marcaDelModelo, marcasAlSubir } from '../rotulos/marcaRecuadro.js';
import {
  pendientes, sinMedir, estaPendiente, motivosDe as motivosDePendiente, marcarVisto, mismaCaja,
  diferenciasConRespaldo, cambiosDesdeRespaldo, avisosDeRestaurar, noPublicarPorRotos, faltaMedir, avisoDeMarcas, deshacerMarca,
} from '../rotulos/paraRevisar.js';
import { medirCatalogo, cambiosVigentes } from '../rotulos/medirCatalogo.js';
import RotulosCargaCarpeta from './RotulosCargaCarpeta.jsx';
import { RotulosParaRevisar, RotulosRespaldos, fechaDeRespaldo } from './RotulosRevisar.jsx';
import { resumenPublicacion } from '../rotulos/resumenPublicacion.js';
import { BORRAR_LOS_DEMAS_POR_DEFECTO, avisoPedidosSinArmar, avisoBorrarFuente, avisoListaDeCopia, cartelDePublicar, cartelListaDeCopia, decidirApagar } from '../rotulos/avisosModelos.js';
import { ponerImagen, preguntaPorLosSinImagen, slotDeArte, tamanoSinImagen } from '../rotulos/imagenQueVuelve.js';
import { cubreEnElArte, cubreSugerido } from '../rotulos/placa.js';
import { calcularLlenado, candidatos, cambiosDeLlenado, vieneTildada } from '../rotulos/llenarFranja.js';
import FondoFijoEditor from './FondoFijoEditor.jsx';
import RotulosLlenarFranja, { claveDe } from './RotulosLlenarFranja.jsx';
import NombresImportar from './NombresImportar.jsx';
import { TextoEditable } from './SellosPiezas.jsx';
import { avisosDelPlan, coincide, leerNombresCsv, limpiarCampo, planDeNombres } from '../lib/nombresCsv.js';

const MODELO = { uno: 'modelo', varios: 'modelos' };
// Lo que ve y busca el cliente de un modelo (el nombre va en `titulo`: `nombre` es el número).
const nombresDe = (m) => ({ nombre: m.titulo || '', categoria: m.categoria || '', palabras: m.palabras || '' });

// Marcas cambiadas solas que ya se avisaron en esta PC ("id/tamaño").
const MARCAS_AVISADAS_KEY = 'rotulos.marcasAvisadas';
function leerMarcasAvisadas() {
  try { const v = JSON.parse(localStorage.getItem(MARCAS_AVISADAS_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}

// Gestor de "Rótulos escolares" — Fase 1: CARGAR.
//   · Tipografías: subir/validar/listar/eliminar fuentes .ttf/.otf.
//   · Modelos: por cada tamaño (GRANDE/INTERMEDIO/CHICO) el usuario sube UNA
//     imagen del arte y dibuja a mano el rectángulo donde va el nombre. Son 3
//     imágenes sueltas (no PDF). Se guarda la caja en mm, relativa al rótulo.
//   · "Cargar carpeta": muchos modelos de una vez. El programa busca solo el
//     recuadro del nombre en cada imagen y el operador revisa antes de guardar
//     (RotulosCargaCarpeta.jsx + src/rotulos/cargaCarpeta.js).
//   · "Para revisar": los tamaños donde el recuadro no quedó claro, hasta que el
//     operador los mira (RotulosRevisar.jsx + src/rotulos/paraRevisar.js).
//   · "Respaldos": volver a una copia del catálogo, o traer solo sus recuadros.
//   La marca "el arte ya trae el recuadro" va POR TAMAÑO (marcaRecuadro.js).
// NO genera nada (sin texto, plancha, corte ni QR): eso va en otra orden.

const round2 = (n) => Math.round(n * 100) / 100;
const fmt = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : '?');

// Tamaños fijos del sistema (corte redondeado, en mm).
const SIZES = [
  { key: 'grande', label: 'Grande', cutW: 60, cutH: 40, radius: 3.15 },
  { key: 'intermedio', label: 'Intermedio', cutW: 40, cutH: 20, radius: 1.57 },
  { key: 'chico', label: 'Chico', cutW: 40, cutH: 7, radius: 1.47 },
];
const SIZE_KEYS = SIZES.map((s) => s.key);
const sizeDef = (key) => SIZES.find((s) => s.key === key);

const extFromFile = (file) => {
  const t = (file?.type || '').toLowerCase();
  if (t.includes('png')) return 'png';
  if (t.includes('jpeg') || t.includes('jpg')) return 'jpg';
  return (file?.name || '').toLowerCase().endsWith('.png') ? 'png' : 'jpg';
};

// La marca "el arte ya trae el recuadro" que el operador todavía no tocó se pone
// sola al subir (o girar) una imagen: marcaRecuadro.js → marcasAlSubir.
// `prev` = el borrador como estaba; `slots` = con la imagen nueva ya puesta.
// El fondo que tapa la franja pintada (§16.6) acompaña a la marca mientras el operador
// no lo toque.
function marcasSolas(prev, slots, sizeKey) {
  const modeloNuevo = !prev.id && !prev.lote;
  const yaEstaba = !!(prev.slots[sizeKey] || prev.sinImagen?.[sizeKey]);
  const out = marcasAlSubir(slots, sizeKey, { modeloNuevo, yaEstaba });
  for (const k of SIZE_KEYS) {
    const s = out[k];
    if (!s || s.cubreTocado || !(modeloNuevo || (k === sizeKey && !yaEstaba))) continue;
    out[k] = { ...s, cubre: s.incluye ? (s.cubreSug || null) : null };
  }
  return out;
}

// Cuando en un tamaño hay dos recuadros para elegir (el de antes y el que
// encuentra el programa), el que no está puesto se ve en línea verde punteada
// (`slot.alterna`) y un botón lo cambia por el otro.
const EL_DE_ANTES = 'el recuadro de antes';
const EL_NUEVO = 'el que encuentra el programa';
// ¿Mismo recuadro y misma marca?
const igualQue = (a, b) => !!a && !!b && mismaCaja(a.textBox, b.textBox, 0.001) && !!a.incluye === !!b.incluye;

// El cartel ámbar de un tamaño en el editor (null = nada que avisar).
function avisoDeTamano(draft, key) {
  const s = draft?.slots?.[key];
  if (!s) return null;
  if (draft.lote) {
    return s.anterior && s.duda ? 'El dibujo cambió justo donde iba el nombre: fijate cuál de los dos recuadros va.' : null;
  }
  if (!estaPendiente(s.deteccion)) return null;
  const motivos = motivosDePendiente(s.deteccion, s.guardado?.incluye).join(' ');
  return `${motivos} ${draft.revisar === key
    ? 'Si está bien así, guardá sin tocarlo: sale de la lista «Para revisar».'
    : 'Si lo corregís y guardás, sale de la lista «Para revisar».'}`;
}

// Caja por defecto en la parte baja del rótulo (el usuario la mueve).
function defaultBox(cutW, cutH) {
  const w = round2(cutW * 0.8);
  const h = round2(Math.min(cutH * 0.35, Math.max(2.5, cutH - 2)));
  const x = round2(Math.max(0, (cutW - w) / 2));
  const y = round2(Math.max(0, cutH - h - Math.min(cutH * 0.12, 2)));
  return { x, y, w, h, rotation: 0 };
}

// Miniatura chica para la lista (downscale por canvas).
function makeThumb(dataUrl, maxPx = 200) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxPx / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      try { resolve(canvas.toDataURL('image/jpeg', 0.82)); } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

// Editor de UNA imagen de un tamaño, con la caja de texto encima (mover /
// redimensionar por 8 tiradores / ROTAR con el punto verde). La caja guarda
// {x,y,w,h,rotation}; el resize opera en el marco LOCAL (rotado) de la caja.
function SizeSlotEditor({ size, slot, onPick, onChangeBox, onGirar, onBuscar, ocupado, onIncluye, onObligatorio, onCubre, onPonerCubre, onUsarAlterna, aviso, notaVacio }) {
  const dragRef = useRef(null);
  const inputRef = useRef(null);
  const frameRef = useRef(null);
  const DISP_W = 380;
  // Sangrado: el arte se imprime 1 mm MÁS GRANDE que el corte por cada lado
  // (igual que exportRotulos.js). El editor muestra el ARTE COMPLETO (corte +
  // sangrado) con la línea de corte 1 mm adentro, para que se vea si el dibujo
  // llega al borde o queda blanco (que SÍ saldría impreso).
  const BLEED_MM = 1;
  const arteW = size.cutW + 2 * BLEED_MM;
  const arteH = size.cutH + 2 * BLEED_MM;
  const scale = DISP_W / arteW; // px por mm (basado en el arte con sangrado)
  const dispH = arteH * scale;
  const bleedPx = BLEED_MM * scale;
  const radiusPx = size.radius * scale;
  const box = sanitizeBox(slot?.textBox);
  const rot = box?.rotation || 0;
  // El fondo que tapa la franja pintada: o se mueve el nombre, o se mueve el fondo.
  const cubre = slot?.cubre || null;
  const [mueveQue, setMueveQue] = useState('nombre');
  const [enAzul, setEnAzul] = useState(false);
  const mueveFondo = !!cubre && mueveQue === 'fondo';
  const otra = slot?.alterna?.textBox ? sanitizeBox(slot.alterna.textBox) : null;
  // Margen de la zona segura para escribir (mismo criterio que la hoja: 2mm),
  // acotado para que nunca tape un rótulo chico.
  const safeMm = Math.max(0, Math.min(2, Math.min(size.cutW, size.cutH) / 2 - 0.5));
  const safePx = safeMm * scale;

  // Edición numérica del recuadro (mm), acotada al rótulo.
  const setBoxField = (field, val) => {
    if (!slot?.textBox) return;
    const n = parseFloat(String(val).replace(',', '.'));
    if (!Number.isFinite(n)) return;
    const next = { rotation: 0, ...sanitizeBox(slot.textBox), [field]: n };
    next.w = Math.max(2, Math.min(next.w, size.cutW));
    next.h = Math.max(1, Math.min(next.h, size.cutH));
    const { cx, cy } = clampCenterRotated(next.x + next.w / 2, next.y + next.h / 2, next.w, next.h, next.rotation, size.cutW, size.cutH);
    onChangeBox({ x: round2(cx - next.w / 2), y: round2(cy - next.h / 2), w: round2(next.w), h: round2(next.h), rotation: next.rotation });
  };
  const useFullLabel = () => {
    if (!slot) return;
    const m = 0.5;
    onChangeBox({ x: m, y: m, w: round2(size.cutW - 2 * m), h: round2(size.cutH - 2 * m), rotation: 0 });
  };

  const startDrag = (kind) => (e) => {
    if (!slot) return;
    e.preventDefault();
    e.stopPropagation();
    const S = BLEED_MM;
    // El fondo se mueve en el marco del dibujo entero (corte + sangrado).
    const start = mueveFondo ? { rotation: 0, ...cubre, x: cubre.x + S, y: cubre.y + S } : { rotation: 0, ...sanitizeBox(slot.textBox) };
    const [marcoW, marcoH] = mueveFondo ? [arteW, arteH] : [size.cutW, size.cutH];
    const cambiar = mueveFondo
      ? (b) => onCubre(cubreEnElArte({ ...b, x: b.x - S, y: b.y - S, r: cubre.r || 0 }, size.key))
      : onChangeBox;
    dragRef.current = { kind, sx: e.clientX, sy: e.clientY, start };
    const onMove = (ev) => {
      const d = dragRef.current;
      if (!d) return;
      if (d.kind === 'rotate') {
        const rect = frameRef.current?.getBoundingClientRect();
        if (!rect) return;
        const cxS = rect.left + bleedPx + (d.start.x + d.start.w / 2) * scale;
        const cyS = rect.top + bleedPx + (d.start.y + d.start.h / 2) * scale;
        let deg = Math.atan2(ev.clientY - cyS, ev.clientX - cxS) * 180 / Math.PI + 90;
        deg = ((deg % 360) + 360) % 360;
        if (deg > 180) deg -= 360;
        onChangeBox({ ...d.start, rotation: Math.round(deg) });
        return;
      }
      const dxMm = (ev.clientX - d.sx) / scale;
      const dyMm = (ev.clientY - d.sy) / scale;
      if (d.kind === 'move') {
        cambiar(moveBox(d.start, dxMm, dyMm, marcoW, marcoH));
      } else {
        cambiar(resizeBox(RESIZE_EDGES[d.kind], dxMm, dyMm, d.start, marcoW, marcoH));
      }
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className="rounded-lg border border-ink-700 bg-ink-950/40 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-semibold text-ink-100">
          {size.label} <span className="text-ink-500">· {size.cutW} × {size.cutH} mm</span>
        </span>
        <span className="flex items-center gap-1.5">
          {slot && onBuscar && (
            <button
              type="button"
              onClick={onBuscar}
              disabled={ocupado}
              title="Que el programa busque solo dónde va el nombre en esta imagen"
              className="rounded border border-ink-700 px-2 py-1 text-[11px] text-ink-200 hover:bg-ink-800 disabled:opacity-40"
            >
              Buscar recuadro
            </button>
          )}
          {slot && onGirar && (
            <button
              type="button"
              onClick={onGirar}
              disabled={ocupado}
              title="Girar la imagen un cuarto de vuelta (para un arte que vino vertical). El recuadro se vuelve a buscar."
              className="rounded border border-ink-700 px-2 py-1 text-[11px] text-ink-200 hover:bg-ink-800 disabled:opacity-40"
            >
              Girar imagen
            </button>
          )}
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="rounded border border-ink-700 px-2 py-1 text-[11px] text-ink-200 hover:bg-ink-800"
          >
            {slot ? 'Cambiar imagen' : 'Subir imagen'}
          </button>
        </span>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg"
          className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = ''; }}
        />
      </div>
      {aviso && (
        <div data-aviso-tamano={size.key} className="mb-2 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] leading-snug text-amber-200">
          {aviso}
        </div>
      )}

      <div ref={frameRef} className="relative mx-auto" style={{ width: `${DISP_W}px`, height: `${dispH}px` }}>
        {/* Capa ARTE: la imagen llena TODO el marco = corte + 1 mm de sangrado por
            lado, RECTANGULAR (así sale impresa). Si el dibujo no llega al borde,
            acá se ve el blanco (que también saldría impreso). */}
        <div
          className="absolute inset-0 overflow-hidden bg-white"
          style={{ borderRadius: `${radiusPx + bleedPx}px` }}
          title="Arte con sangrado (llega 1 mm más allá del corte)"
        >
          {slot ? (
            <img src={slot.dataUrl} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-ink-400 hover:bg-black/5"
            >
              <span className="text-2xl leading-none text-ink-300">＋</span>
              <span className="text-[11px]">Subir imagen (PNG/JPG)</span>
            </button>
          )}
        </div>

        {/* El fondo fijo que tapa la franja pintada (puede llegar al sangrado). */}
        {slot && cubre && (
          <div
            data-fondo-fijo={size.key}
            onPointerDown={mueveFondo ? startDrag('move') : undefined}
            className={`absolute border ${mueveFondo ? 'z-10 cursor-move border-2 border-emerald-500' : 'pointer-events-none border-dashed border-emerald-500'}`}
            style={{
              left: `${bleedPx + cubre.x * scale}px`,
              top: `${bleedPx + cubre.y * scale}px`,
              width: `${cubre.w * scale}px`,
              height: `${cubre.h * scale}px`,
              borderRadius: `${(cubre.r || 0) * scale}px`,
              backgroundColor: enAzul ? '#1d4ed8' : '#ffffff',
              transform: `rotate(${cubre.rotation || 0}deg)`,
              transformOrigin: 'center',
            }}
            title="Fondo fijo: tapa entera la franja pintada del dibujo"
          >
            {mueveFondo && RESIZE_HANDLES.map((h) => (
              <div
                key={h.dir}
                onPointerDown={startDrag(h.dir)}
                className={`absolute h-2.5 w-2.5 rounded-sm border border-white bg-emerald-500 ${h.pos} ${h.cur}`}
              />
            ))}
          </div>
        )}

        {/* Línea de CORTE (roja, redondeada), 1 mm ADENTRO del arte: lo que queda
            por fuera es el sangrado. Mismo color que la hoja principal. */}
        {slot && (
          <div
            className="pointer-events-none absolute border border-red-500"
            style={{
              left: `${bleedPx}px`,
              top: `${bleedPx}px`,
              right: `${bleedPx}px`,
              bottom: `${bleedPx}px`,
              borderRadius: `${radiusPx}px`,
            }}
            title="Contorno del corte (redondeado) — afuera queda 1 mm de sangrado"
          />
        )}

        {/* Zona segura para escribir (corte − margen). Verde punteado, igual que
            en la hoja principal. Solo guía visual: no bloquea el arrastre. */}
        {slot && safePx > 0 && (
          <div
            className="pointer-events-none absolute border border-dashed border-green-400"
            style={{
              left: `${bleedPx + safePx}px`,
              top: `${bleedPx + safePx}px`,
              right: `${bleedPx + safePx}px`,
              bottom: `${bleedPx + safePx}px`,
              borderRadius: `${Math.max(0, radiusPx - safePx)}px`,
            }}
            title="Zona segura para escribir (dentro del corte)"
          />
        )}

        {/* El otro recuadro (el de antes o el que encuentra el programa): solo se
            ve, en verde punteado; se elige con el botón de abajo. */}
        {slot && otra && (
          <div
            data-recuadro-alterna={size.key}
            className="pointer-events-none absolute border-2 border-dashed border-emerald-400"
            style={{
              left: `${bleedPx + otra.x * scale}px`,
              top: `${bleedPx + otra.y * scale}px`,
              width: `${otra.w * scale}px`,
              height: `${otra.h * scale}px`,
              transform: `rotate(${otra.rotation || 0}deg)`,
              transformOrigin: 'center',
            }}
          />
        )}

        {/* Capa caja: sin recorte, encima, rotada. Coords del CORTE, desplazadas
            por el sangrado para caer dentro del corte. */}
        {slot && box && (
          <div
            onPointerDown={startDrag('move')}
            data-fondo-obligatorio={slot.obligatorio ? 'si' : undefined}
            className={`absolute border-2 border-accent-500 ${mueveFondo ? 'pointer-events-none z-20 border-dashed' : 'cursor-move'} ${slot.obligatorio && !cubre ? 'bg-white' : 'bg-accent-500/20'}`}
            style={{
              left: `${bleedPx + box.x * scale}px`,
              top: `${bleedPx + box.y * scale}px`,
              width: `${box.w * scale}px`,
              height: `${box.h * scale}px`,
              borderRadius: `${Math.min(box.w, box.h) * 0.2 * scale}px`,
              transform: `rotate(${rot}deg)`,
              transformOrigin: 'center',
            }}
            title="Recuadro del nombre: arrastrá para mover; los cuadraditos cambian el tamaño; el punto verde rota"
          >
            {!mueveFondo && RESIZE_HANDLES.map((h) => (
              <div
                key={h.dir}
                onPointerDown={startDrag(h.dir)}
                className={`absolute h-2.5 w-2.5 rounded-sm border border-white bg-accent-500 ${h.pos} ${h.cur}`}
              />
            ))}
            {!mueveFondo && (
              <div
                onPointerDown={startDrag('rotate')}
                title="Rotar la zona del nombre"
                className="absolute h-3 w-3 cursor-grab rounded-full border border-white bg-emerald-500"
                style={{ left: '50%', top: 0, transform: 'translate(-50%, -220%)' }}
              />
            )}
          </div>
        )}
      </div>

      {slot && box ? (
        <div className="mt-2 space-y-2">
          <div className="flex flex-wrap items-end justify-center gap-2 text-[10px] text-ink-400">
            <NumMm label="Ancho" value={box.w} onChange={(v) => setBoxField('w', v)} />
            <NumMm label="Alto" value={box.h} onChange={(v) => setBoxField('h', v)} />
            <NumMm label="X" value={box.x} onChange={(v) => setBoxField('x', v)} />
            <NumMm label="Y" value={box.y} onChange={(v) => setBoxField('y', v)} />
            <button
              type="button"
              onClick={useFullLabel}
              className="self-end rounded border border-ink-700 px-2 py-1 text-[10px] text-ink-200 hover:bg-ink-800"
              title="Poner el recuadro ocupando todo el rótulo"
            >
              Usar todo el rótulo
            </button>
          </div>
          <div className="text-center text-[10px] text-ink-500">
            Recuadro del nombre: {fmt(box.w)} × {fmt(box.h)} mm · {Math.round(rot)}° — el nombre se ajusta adentro
          </div>
          {otra && onUsarAlterna && (
            <div className="flex items-center justify-center gap-2 text-[11px] text-ink-300">
              <span>La línea verde punteada es {slot.alterna.nombre}.</span>
              <button
                type="button"
                data-accion="usar-el-otro"
                onClick={onUsarAlterna}
                className="rounded border border-emerald-600/60 px-2 py-0.5 text-emerald-200 hover:bg-emerald-500/10"
              >
                Usar ese
              </button>
            </div>
          )}
          {onIncluye && (
            <label
              className="flex cursor-pointer items-center justify-center gap-2 text-[11px] text-ink-200"
              title="Tildalo solo si el recuadro blanco ya viene pegado en la imagen de este tamaño. Destildado: el recuadro lo dibuja el programa, con el color que elijas al armar la plancha."
            >
              <input
                type="checkbox"
                data-incluye={size.key}
                checked={!!slot.incluye}
                onChange={(e) => onIncluye(e.target.checked)}
                className="h-4 w-4 accent-accent-500"
              />
              <span>En este tamaño el arte ya trae el recuadro del nombre</span>
            </label>
          )}
          {onPonerCubre && (
            <FondoFijoEditor
              tamKey={size.key}
              cubre={cubre}
              limites={(c) => cubreEnElArte(c, size.key)}
              mueve={mueveQue}
              onMueve={setMueveQue}
              enAzul={enAzul}
              onEnAzul={setEnAzul}
              onPoner={(si) => { setMueveQue('nombre'); onPonerCubre(si); }}
              onCambiar={onCubre}
              ocupado={ocupado}
            />
          )}
          {onObligatorio && !cubre && (
            <label
              className="flex cursor-pointer items-center justify-center gap-2 text-[11px] text-ink-200"
              title="Para dibujos con una franja muy chica para el nombre: el recuadro del programa va siempre, aunque el cliente elija “sin recuadro”. El color sí lo puede elegir. No va junto con “el arte ya trae el recuadro”: al tildar uno se destilda el otro."
            >
              <input
                type="checkbox"
                data-obligatorio={size.key}
                checked={!!slot.obligatorio}
                onChange={(e) => onObligatorio(e.target.checked)}
                className="h-4 w-4 accent-accent-500"
              />
              <span>Fondo obligatorio</span>
            </label>
          )}
        </div>
      ) : (
        <div className="mt-2 text-center text-[10px] text-ink-400">{notaVacio || 'Subí la imagen del arte de este tamaño.'}</div>
      )}
    </div>
  );
}

// Campo numérico chico en mm. Si el valor no es finito, muestra vacío (nunca '?').
function NumMm({ label, value, onChange }) {
  return (
    <label className="flex flex-col items-center gap-0.5">
      <span className="text-ink-500">{label}</span>
      <input
        type="number"
        step="0.5"
        value={Number.isFinite(value) ? round2(value) : ''}
        onChange={(e) => onChange(e.target.value)}
        onPointerDown={(e) => e.stopPropagation()}
        className="w-14 rounded border border-ink-700 bg-ink-800 px-1.5 py-1 text-center text-[11px] text-ink-100 outline-none focus:border-accent-500"
      />
    </label>
  );
}

export default function RotulosManagerModal({ open, onClose }) {
  const api = typeof window !== 'undefined' ? window.printlayout?.rotulos : null;

  const [tab, setTab] = useState('fuentes');
  const [fonts, setFonts] = useState([]);
  const [models, setModels] = useState([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null); // { kind:'ok'|'err', text }
  const [cfg, setCfg] = useState({ rotulosSharedDir: '' });
  const [sharedDraft, setSharedDraft] = useState('');
  const [publishing, setPublishing] = useState(false);
  // Antes de publicar: los modelos y las tipografías que la web tiene activos y esta PC no tiene.
  // Se muestran con nombre y la publicación los apaga recién al confirmar.
  const [seApagan, setSeApagan] = useState(null); // cartelDePublicar(...) | null

  // Modelo en edición (nuevo o re-editado): { id?, nombre, slots:{grande,intermedio,chico} }
  // Con `lote` = número del modelo: se está corrigiendo uno de "Cargar carpeta".
  // Con `revisar` = tamaño: se abrió desde "Para revisar" para mirar ese tamaño.
  // Cada slot lleva su marca `incluye` ("el arte ya trae el recuadro").
  const [draft, setDraft] = useState(null);
  // "Cargar carpeta": { fase, carpeta, items, sinPar, ignorados, filtro, borrarLosDemas, progreso }
  const [lote, setLote] = useState(null);
  const loteVivo = useRef(0); // cambia al cancelar: corta la lectura en curso
  // Guardar una carpeta o borrar un modelo: de a uno (antes le preguntan a la web)
  const ocupadoRef = useRef(false);
  const [slotOcupado, setSlotOcupado] = useState(null); // tamaño que se está girando / buscando
  // Qué se ve en la pestaña Modelos: 'lista' | 'revisar' (Para revisar) | 'respaldos'
  const [franja, setFranja] = useState(null); // "Llenar la franja": { fase, progreso } | { fase:'lista', filas, sinLeer, tildadas:Set }
  const franjaViva = useRef(0);
  const [vista, setVista] = useState('lista');
  // Medición de los modelos cargados antes de que existiera "Para revisar"
  const [medicion, setMedicion] = useState(null); // { hecho, total } mientras mide
  const medicionRef = useRef({ corriendo: false, intentados: new Set() });
  // Artes que faltan o están dañados: van a "Para revisar" con el motivo.
  const [artesMal, setArtesMal] = useState([]); // [{ id, key, motivo }] mirando el archivo
  const [noLeidos, setNoLeidos] = useState([]); // [{ id, key, motivo, updatedAt }] no se pudieron abrir al medir
  // "Deshacer" guarda UNA copia de la lista por vez que se entra a "Para revisar".
  const copiaDeLaTanda = useRef(false);
  const [marcasAvisadas, setMarcasAvisadas] = useState(leerMarcasAvisadas);
  const [listas, setListas] = useState({ deCopia: [], problemas: [] }); // cómo están las listas en disco
  const [importar, setImportar] = useState(null); // { archivo, plan, avisos }
  const [buscar, setBuscar] = useState('');
  const [respaldos, setRespaldos] = useState(null); // [{ nombre, fecha, modelos, soloLista? }]
  const [traer, setTraer] = useState(null); // { respaldo, difs, elegidos:["id/tamaño"] }
  const abiertoRef = useRef(false);
  const ocupadaRef = useRef(false); // hay una carpeta o un modelo abierto
  abiertoRef.current = !!open;
  ocupadaRef.current = !!lote || !!draft;

  const refresh = useCallback(async () => {
    if (!api) return;
    let r = null;
    try { r = await api.listas(); } catch (e) { r = { ok: false, error: e.message }; }
    setFonts(r?.tipografias || []);
    setModels(r?.modelos || []);
    setListas({ deCopia: r?.deCopia || [], problemas: r?.ok ? r.problemas : [r?.error || 'No se pudo leer el catálogo.'] });
  }, [api]);
  // Los modelos como están AHORA en la carpeta. Si no se pudieron leer, lanza el motivo.
  const modelosDeAhora = useCallback(async () => {
    const r = await api.listas();
    if (!r?.ok) throw new Error(r?.error || 'No se pudo leer el catálogo.');
    if (r.problemas.length) throw new Error(r.problemas.join(' '));
    return r.modelos;
  }, [api]);

  const loadCfg = useCallback(async () => {
    try {
      const c = await api?.getConfig?.();
      if (c) { setCfg(c); setSharedDraft(c.rotulosSharedDir || ''); }
    } catch { /* noop */ }
  }, [api]);

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    setVista('lista');
    setFranja(null);
    setImportar(null);
    setBuscar('');
    franjaViva.current += 1;
    setTraer(null);
    medicionRef.current.intentados = new Set();
    setNoLeidos([]);
    loadCfg();
    refresh();
  }, [open, refresh, loadCfg]);

  // El cartel de "se apagan en la web" vale para el catálogo con el que se armó:
  // si el catálogo cambia (o la ventana se cierra) hay que comparar de nuevo.
  useEffect(() => { setSeApagan(null); }, [open, models]);

  // La primera vez con un catálogo cargado antes de esta versión: se vuelve a
  // pasar el buscador por los artes guardados para armar sola la lista "Para
  // revisar". NO mueve ningún recuadro: solo anota (y antes guarda una copia de
  // la lista de modelos). Si se abre una carpeta o un modelo, se corta y arranca
  // de nuevo después.
  useEffect(() => {
    if (!open || !api?.modelsAnotar || lote || draft) return;
    const estado = medicionRef.current;
    if (estado.corriendo) return;
    const faltan = sinMedir(models).filter((x) => !estado.intentados.has(`${x.id}/${x.key}`));
    if (faltan.length === 0) return;
    estado.corriendo = true;
    (async () => {
      try {
        const r = await medirCatalogo({
          api,
          models,
          preparar: prepararArte,
          saltear: estado.intentados,
          sigue: () => abiertoRef.current && !ocupadaRef.current,
          onProgreso: (hecho, total) => setMedicion({ hecho, total }),
        });
        if (!r) return; // se cortó: no se anota nada
        // Lo que no se pudo leer no se reintenta mientras la ventana siga abierta.
        for (const clave of r.sinLeer) estado.intentados.add(clave);
        if (r.sinLeer.length > 0) {
          const fechaDe = new Map(models.map((m) => [m.id, m.updatedAt || '']));
          setNoLeidos((prev) => [...prev, ...r.sinLeer.map((clave) => {
            const corte = clave.lastIndexOf('/');
            const id = clave.slice(0, corte);
            return { id, key: clave.slice(corte + 1), motivo: 'El dibujo no se puede abrir: está dañado o falta.', updatedAt: fechaDe.get(id) || '' };
          })]);
        }
        if (r.cambios.length === 0) return;
        // Lo medido vale solo si el catálogo sigue como cuando se midió.
        const frescos = await modelosDeAhora();
        const cambios = cambiosVigentes(r.cambios, frescos);
        if (cambios.length === 0) { setModels(frescos); return; } // cambió desde otra PC: se mide de nuevo
        const w = await api.modelsAnotar(cambios, { copia: true });
        if (!w?.ok) {
          for (const x of faltan) estado.intentados.add(`${x.id}/${x.key}`); // no insistir
          setFeedback({ kind: 'err', text: `No se pudo anotar la revisión de los modelos ya cargados (${w?.error || 'sin detalle'}). No se cambió nada.` });
          return;
        }
        const lista = await modelosDeAhora();
        // Lo que siga sin anotar después de anotar no se vuelve a medir sin fin.
        for (const x of sinMedir(lista)) estado.intentados.add(`${x.id}/${x.key}`);
        setModels(lista);
        const quedan = pendientes(lista).length;
        const marcas = r.marcasCambiadas.length;
        setFeedback({
          kind: quedan > 0 ? 'aviso' : 'ok',
          text: [
            `Miré los modelos ya cargados (no moví ningún recuadro): ${quedan === 0 ? 'no quedó ningún tamaño para revisar.' : `${quedan === 1 ? 'quedó 1 tamaño' : `quedaron ${quedan} tamaños`} para revisar (botón “Para revisar”).`}`,
            marcas > 0 ? `En ${marcas === 1 ? '1 tamaño el modelo decía' : `${marcas} tamaños el modelo decía`} «el arte ya trae el recuadro» pero en ${marcas === 1 ? 'ese tamaño' : 'esos tamaños'} no lo encontré: ahí ahora lo dibuja el programa. ${marcas === 1 ? 'Está' : 'Están'} en esa lista para que ${marcas === 1 ? 'lo' : 'los'} mires.` : '',
          ].filter(Boolean).join('\n'),
        });
      } catch (e) {
        for (const x of faltan) estado.intentados.add(`${x.id}/${x.key}`); // no insistir (ni dejar "Cargar carpeta" trabado)
        setFeedback({ kind: 'err', text: `No se pudo revisar los modelos ya cargados (${e.message || 'sin detalle'}). No se cambió nada.` });
      } finally {
        estado.corriendo = false;
        setMedicion(null);
      }
    })();
  }, [open, api, models, lote, draft, modelosDeAhora]);

  // Se miran los archivos de arte cada vez que cambia algún modelo.
  const firmaArtes = models.map((m) => `${m.id}:${m.updatedAt || ''}`).join('|');
  useEffect(() => {
    if (!open || !api?.artesMal) return undefined;
    let vivo = true;
    api.artesMal().then((r) => { if (vivo && r?.ok) setArtesMal(r.artes || []); }).catch(() => {});
    return () => { vivo = false; };
  }, [open, api, firmaArtes]);

  // Cada vez que se entra a "Para revisar" arranca una tanda nueva de "Deshacer".
  useEffect(() => { if (open && vista === 'revisar') copiaDeLaTanda.current = false; }, [open, vista]);

  // Guardar la carpeta compartida → recargar el catálogo desde la base nueva.
  const saveSharedDir = useCallback(async () => {
    try {
      const r = await api.setConfig({ rotulosSharedDir: sharedDraft.trim() });
      const c = r?.config || r || { rotulosSharedDir: '' };
      setCfg(c);
      setSharedDraft(c.rotulosSharedDir || '');
      await refresh();
      setFeedback({ kind: 'ok', text: c.rotulosSharedDir ? `Catálogo compartido: ${c.rotulosSharedDir}` : 'Catálogo local (solo esta PC).' });
    } catch (e) {
      setFeedback({ kind: 'err', text: e.message || 'No se pudo guardar la carpeta.' });
    }
  }, [api, sharedDraft, refresh]);

  const chooseSharedDir = useCallback(async () => {
    try {
      const r = await api.chooseDir();
      if (r?.ok && r.path) setSharedDraft(r.path);
    } catch { /* noop */ }
  }, [api]);

  // Publicar el catálogo de modelos a la web (Supabase). Todo el trabajo con la
  // service key vive en el main; acá sólo disparamos y mostramos el resumen
  // (resumenPublicacion: qué se subió, qué no hizo falta, con qué caché quedó,
  // qué archivos faltan en esta PC y qué queda en la web que acá ya no está).
  // `apagar` = ids de los modelos que el operador confirmó apagar en la web.
  // `confirmaMuchos` = eran muchos y lo confirmó aparte (sin eso el programa no
  // los apaga). `sinApagar` = eligió "Publicar sin apagar".
  const publicarAhora = useCallback(async (apagar, { confirmaMuchos = false, sinApagar = false, apagarFuentes = [] } = {}) => {
    setSeApagan(null);
    setPublishing(true);
    setFeedback({ kind: 'ok', text: 'Publicando a la web…' });
    try {
      const r = await api.publishWeb({ apagar, confirmaMuchos, apagarFuentes });
      if (!r?.ok) { setFeedback({ kind: 'err', text: r?.error || 'No se pudo publicar.' }); return; }
      const res = resumenPublicacion(r, { sinApagar });
      setFeedback({ kind: res.kind, text: res.text });
    } catch (e) {
      setFeedback({ kind: 'err', text: e.message || 'No se pudo publicar.' });
    } finally {
      setPublishing(false);
    }
  }, [api]);

  // Primero se compara con la web. Si la web tiene activo algún modelo o tipografía que esta
  // PC ya no tiene, se muestra con nombre ("se apaga en la web") y se publica
  // recién cuando el operador lo confirma con el botón del cartel.
  const publishWeb = useCallback(async () => {
    if (models.length === 0) { setFeedback({ kind: 'err', text: 'No hay modelos para publicar.' }); return; }
    if (listas.deCopia.length || listas.problemas.length) { setFeedback({ kind: 'err', text: 'No se puede publicar: primero hay que resolver lo del cartel rojo.' }); return; }
    // Se vuelven a mirar los archivos: pudieron dañarse con la ventana abierta.
    const mirados = await api.artesMal?.().catch(() => null);
    if (mirados?.ok) setArtesMal(mirados.artes || []);
    const freno = noPublicarPorRotos(models, [...noLeidos.filter((x) => models.some((m) => m.id === x.id && (m.updatedAt || '') === x.updatedAt)), ...(mirados?.ok ? mirados.artes : artesMal)]);
    if (freno) { setFeedback({ kind: 'err', text: freno }); return; }
    setPublishing(true);
    setSeApagan(null);
    setFeedback({ kind: 'ok', text: 'Mirando qué tiene la web…' });
    let cartel = null;
    let deCopia = '';
    try {
      const c = await api.webComparar();
      if (!c?.ok) { setFeedback({ kind: 'err', text: c?.error || 'No se pudo leer lo que tiene la web: no se publicó nada.' }); return; }
      cartel = cartelDePublicar(c);
      deCopia = avisoListaDeCopia(c);
    } catch (e) {
      setFeedback({ kind: 'err', text: e.message || 'No se pudo leer lo que tiene la web: no se publicó nada.' });
      return;
    } finally {
      setPublishing(false);
    }
    setFeedback(null);
    if (deCopia) { await refresh(); setFeedback({ kind: 'err', text: deCopia }); return; }
    if (cartel) { setSeApagan(cartel); return; }
    if (!window.confirm(`Vas a subir ${models.length} modelo(s) al catálogo web. ¿Continuar?`)) return;
    await publicarAhora([]);
  }, [api, models, publicarAhora, noLeidos, artesMal, listas, refresh]);

  // Pregunta a la web si hay pedidos SIN ARMAR que usen esos modelos y arma el
  // aviso para confirmar ('' = nada que avisar). No frena si la web no contesta:
  // lo dice, y decide el operador.
  const avisoDePedidos = useCallback(async ({ borrar = [], reemplazar = [] }) => {
    const ids = [...borrar, ...reemplazar].map((m) => m.id).filter(Boolean);
    if (ids.length === 0 || !api?.pedidosSinArmar) return '';
    let chequeo;
    try { chequeo = await api.pedidosSinArmar(ids); } catch (e) { chequeo = { ok: false, error: e.message }; }
    return avisoPedidosSinArmar({ chequeo, borrar, reemplazar });
  }, [api]);

  // Copiar el catálogo LOCAL a la carpeta compartida (one-shot, explícito).
  const migrateToShared = useCallback(async () => {
    if (!cfg.rotulosSharedDir) {
      setFeedback({ kind: 'err', text: 'Primero elegí y GUARDÁ la carpeta compartida.' });
      return;
    }
    try {
      let r = await api.migrateToShared({});
      if (r?.needsOverwrite) {
        if (!window.confirm('La carpeta compartida ya tiene un catálogo.\n¿Pisarlo con tus modelos/fuentes locales?')) return;
        r = await api.migrateToShared({ overwrite: true });
      }
      if (r?.ok) {
        await refresh();
        setFeedback({ kind: 'ok', text: `Copiado a la carpeta compartida: ${r.models} modelo(s) y ${r.fonts} fuente(s).` });
      } else {
        setFeedback({ kind: 'err', text: r?.error || 'No se pudo copiar.' });
      }
    } catch (e) {
      setFeedback({ kind: 'err', text: e.message || 'No se pudo copiar.' });
    }
  }, [api, cfg, refresh]);

  const handleClose = useCallback(() => {
    if (lote && lote.fase !== 'analizando'
      && !window.confirm('Hay una carpeta de modelos sin guardar. ¿Cerrar igual? Se pierde lo que revisaste.')) return;
    loteVivo.current += 1;
    setLote(null);
    setDraft(null);
    onClose?.();
  }, [onClose, lote]);

  useEffect(() => {
    if (!open) return undefined;
    // Con una carpeta en revisión, Escape no cierra la ventana (se perdería lo
    // revisado): solo vuelve del editor a la lista.
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (draft) setDraft(null);
      else if (lote) return;
      else if (traer) setTraer(null);
      else if (vista === 'nombres') { if (!ocupadoRef.current) { setImportar(null); setVista('lista'); } }
      else if (vista === 'franja') { if (!ocupadoRef.current) { franjaViva.current += 1; setFranja(null); setVista('lista'); } } else if (vista !== 'lista') setVista('lista');
      else handleClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, draft, lote, traer, vista, handleClose]);

  if (!open) return null;

  // --- Tipografías ---
  const addFont = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const r = await api.fontAdd();
      if (r?.canceled) return;
      if (r?.ok) { setFeedback({ kind: 'ok', text: `Fuente agregada: ${r.font.familia}` }); await refresh(); }
      else setFeedback({ kind: 'err', text: r?.error || 'No se pudo agregar la fuente.' });
    } finally { setBusy(false); }
  };
  const removeFont = async (f) => {
    if (busy) return;
    setBusy(true);
    setFeedback({ kind: 'ok', text: 'Mirando si la web ofrece esta tipografía…' });
    try {
      let enWeb;
      try { enWeb = await api.fontEnLaWeb(f.id); } catch (e) { enWeb = { ok: false, error: e.message }; }
      setFeedback(null);
      const a = avisoBorrarFuente(f.familia, enWeb);
      if (!window.confirm(a.pregunta)) return;
      // La web se toca recién cuando se sabe que de la PC se borró de verdad.
      const b = await api.fontRemove(f.id);
      if (!b?.ok) {
        setFeedback({ kind: 'err', text: `NO se borró «${f.familia}» de esta PC: ${b?.error || 'sin detalle'}. En la web no se tocó nada.` });
        return;
      }
      await refresh();
      if (a.ofrecer && window.confirm(a.ofrecer)) {
        const r = await api.fontApagarWeb(f.id);
        setFeedback(r?.ok
          ? { kind: 'ok', text: `Listo: «${f.familia}» se borró de esta PC y se apagó en la web.` }
          : { kind: 'err', text: `«${f.familia}» se borró de esta PC pero NO se pudo apagar en la web (${r?.error || 'sin detalle'}). ${a.nota}` });
      } else if (a.nota) setFeedback({ kind: 'aviso', text: a.nota });
    } catch (e) {
      setFeedback({ kind: 'err', text: e.message || 'No se pudo eliminar la tipografía.' });
    } finally { setBusy(false); }
  };

  // --- Modelos ---
  const newModel = () => {
    setFeedback(null);
    setDraft({ nombre: '', slots: { grande: null, intermedio: null, chico: null } });
  };

  // `revisar` = el tamaño que se viene a mirar desde la lista "Para revisar".
  // `propuesta` = { key, textBox, cubre }: abre ese tamaño con lo calculado en "Llenar la franja".
  const editModel = async (m, { revisar = null, propuesta = null } = {}) => {
    setBusy(true);
    setFeedback(null);
    try {
      const slots = { grande: null, intermedio: null, chico: null };
      const sinImagen = {}; // tamaños cuyo archivo no se pudo leer: se guarda lo que tenían
      for (const key of SIZE_KEYS) {
        const s = m.sizes?.[key];
        if (s?.arteFile) {
          const r = await api.readImage({ modelId: m.id, arteFile: s.arteFile });
          if (!r?.ok) {
            sinImagen[key] = tamanoSinImagen(s, { incluye: incluyeRecuadroDe(m, key), obligatorio: esObligatorioSuelto(m, key), cubre: cubreDe(m, key), cajaPorDefecto: defaultBox(sizeDef(key).cutW, sizeDef(key).cutH) });
          } else {
            const incluye = incluyeRecuadroDe(m, key);
            slots[key] = {
              dataUrl: r.dataUrl,
              ext: s.ext || 'png',
              wPx: s.wPx || null,
              hPx: s.hPx || null,
              textBox: s.textBox || defaultBox(sizeDef(key).cutW, sizeDef(key).cutH),
              incluye,
              obligatorio: esObligatorioSuelto(m, key),
              cubre: cubreDe(m, key),
              deteccion: s.deteccion || null,
              // Como está guardado: para saber, al guardar, qué tocó el operador.
              guardado: s.textBox ? { textBox: s.textBox, incluye, wPx: s.wPx || null, hPx: s.hPx || null } : null,
            };
          }
        }
      }
      if (propuesta && slots[propuesta.key]) slots[propuesta.key] = { ...slots[propuesta.key], textBox: propuesta.textBox, cubre: propuesta.cubre };
      setDraft({ id: m.id, nombre: m.nombre, revisar, slots, sinImagen });
    } finally { setBusy(false); }
  };

  // Al subir una imagen pasa por prepararArte: si viene vertical se gira, si
  // viene sin sangrado se le agrega, y el programa busca solo dónde va el
  // nombre. Si ese tamaño ya tenía recuadro (se está cambiando la imagen), el
  // recuadro se conserva.
  const pickImage = (sizeKey, file) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const original = { dataUrl: String(reader.result), ext: extFromFile(file) };
      try {
        const habia = draft?.slots?.[sizeKey] || draft?.sinImagen?.[sizeKey] || null;
        const p = await prepararArte(original.dataUrl, sizeKey, { giro: 'auto', ext: original.ext, medirEn: habia?.textBox || null });
        const poner = (d) => ponerImagen({ key: sizeKey, antes: d.slots[sizeKey] || d.sinImagen?.[sizeKey] || null, p, original, nombreNuevo: EL_NUEVO });
        setDraft((prev) => {
          if (!prev) return prev;
          return { ...prev, slots: marcasSolas(prev, { ...prev.slots, [sizeKey]: poner(prev).slot }, sizeKey) };
        });
        const aviso = draft ? poner(draft).aviso : '';
        setFeedback(aviso ? { kind: 'aviso', text: aviso } : null);
      } catch (e) {
        setFeedback({ kind: 'err', text: e.message || 'No se pudo leer la imagen.' });
      }
    };
    reader.readAsDataURL(file);
  };

  // Girar / volver a buscar el recuadro de UN tamaño. De a uno por vez.
  const conTamano = async (sizeKey, fn) => {
    const s = draft?.slots?.[sizeKey];
    if (!s || slotOcupado) return;
    setSlotOcupado(sizeKey);
    setFeedback(null);
    try {
      await fn(s);
    } catch (e) {
      setFeedback({ kind: 'err', text: e.message || 'No se pudo procesar la imagen.' });
    } finally {
      setSlotOcupado(null);
    }
  };
  // Un cuarto de vuelta más (para el arte que vino vertical). Se gira siempre la
  // imagen ORIGINAL, y el recuadro se vuelve a buscar.
  const girarSlot = (sizeKey) => conTamano(sizeKey, async (s) => {
    const f = s.fuente || { dataUrl: s.dataUrl, ext: s.ext, giro: 0 };
    const p = await prepararArte(f.dataUrl, sizeKey, { giro: ((f.giro || 0) + 90) % 360, ext: f.ext });
    // (el recuadro se busca de nuevo; la marca del tamaño queda como estaba,
    // salvo en un modelo nuevo donde todavía la pone el programa)
    setDraft((prev) => {
      if (!prev?.slots?.[sizeKey]) return prev;
      const slots = { ...prev.slots, [sizeKey]: { ...prev.slots[sizeKey], ...slotDeArte(p, f, { incluye: !!prev.slots[sizeKey].incluye }), cubre: prev.slots[sizeKey].cubre ? cubreSugerido(p.placa) : null, alterna: null } };
      return { ...prev, slots: marcasSolas(prev, slots, sizeKey) };
    });
  });
  const buscarRecuadro = (sizeKey) => conTamano(sizeKey, async (s) => {
    let p;
    if (s.fuente) {
      p = await prepararArte(s.fuente.dataUrl, sizeKey, { giro: s.fuente.giro || 0, ext: s.fuente.ext });
    } else {
      // Arte ya guardado: se mira tal cual se imprime (sin tocarlo). Si su
      // recuadro estaba girado, es un arte vertical: se busca parado.
      const rot = Math.round(s.textBox?.rotation || 0);
      const vertical = rot === -90 ? 'izq' : (rot === 90 ? 'der' : null);
      p = await prepararArte(s.dataUrl, sizeKey, { giro: 0, ext: s.ext, vertical, sangrado: false });
    }
    // Se pone el que encontró y el que había queda a la vista, en verde
    // punteado, para poder volver a él. La marca del tamaño no se toca.
    setDraft((prev) => {
      const cur = prev?.slots?.[sizeKey];
      if (!cur) return prev;
      const cubre = cur.incluye || cur.cubre ? cubreSugerido(p.placa) : null;
      const hallado = { textBox: p.textBox, incluye: !!cur.incluye, cubre };
      const habia = { textBox: cur.textBox, incluye: !!cur.incluye, cubre: cur.cubre || null };
      return {
        ...prev,
        slots: {
          ...prev.slots,
          [sizeKey]: {
            ...cur, ...hallado, tipo: p.tipo, confianza: p.confianza, detectado: hallado,
            alterna: igualQue(hallado, habia) ? null : { ...habia, nombre: EL_DE_ANTES },
          },
        },
      };
    });
  });
  // Cambia el recuadro puesto por el otro (el de la línea verde punteada).
  const usarAlterna = (sizeKey) => setDraft((prev) => {
    const s = prev?.slots?.[sizeKey];
    if (!s?.alterna) return prev;
    const queda = { textBox: s.textBox, incluye: !!s.incluye, cubre: s.cubre || null, nombre: s.alterna.nombre === EL_DE_ANTES ? EL_NUEVO : EL_DE_ANTES };
    return { ...prev, slots: { ...prev.slots, [sizeKey]: { ...s, textBox: s.alterna.textBox, incluye: !!s.alterna.incluye && !s.obligatorio, cubre: s.alterna.cubre || null, alterna: queda } } };
  });
  // La marca "el arte ya trae el recuadro" de UN tamaño.
  const cambiarIncluye = (sizeKey, incluye) => setDraft((prev) => (prev?.slots?.[sizeKey]
    ? { ...prev, slots: { ...prev.slots, [sizeKey]: { ...prev.slots[sizeKey], incluye: !!incluye, incluyeTocada: true, ...(incluye ? { obligatorio: false } : {}) } } }
    : prev));
  // "Fondo obligatorio" de UN tamaño. No va junto con la marca de arriba.
  const cambiarObligatorio = (sizeKey, si) => setDraft((prev) => (prev?.slots?.[sizeKey]
    ? { ...prev, slots: { ...prev.slots, [sizeKey]: { ...prev.slots[sizeKey], obligatorio: !!si, ...(si ? { incluye: false, incluyeTocada: true } : {}) } } }
    : prev));

  // El fondo que tapa la franja pintada de UN tamaño: moverlo, o ponerlo y sacarlo. Al
  // ponerlo se mide la franja que hay debajo del nombre; si no se encuentra, arranca
  // alrededor del nombre para acomodarlo a mano.
  const cambiarCubre = (sizeKey, cubre) => setDraft((prev) => (prev?.slots?.[sizeKey]
    ? { ...prev, slots: { ...prev.slots, [sizeKey]: { ...prev.slots[sizeKey], cubre, cubreTocado: true } } }
    : prev));
  const ponerCubre = (sizeKey, si) => (si ? conTamano(sizeKey, async (s) => {
    const p = await prepararArte(s.dataUrl, sizeKey, { giro: 0, ext: s.ext, vertical: null, sangrado: false, medirEn: s.textBox });
    const b = s.textBox;
    const hallado = p.placaEn?.clase === 'placa' ? p.placaEn.cubre : null;
    cambiarCubre(sizeKey, hallado || cubreEnElArte({ x: b.x - 0.5, y: b.y - 0.5, w: b.w + 1, h: b.h + 1, rotation: b.rotation || 0 }, sizeKey));
    if (!hallado) setFeedback({ kind: 'aviso', text: 'No encontré una franja pintada debajo del nombre: puse el fondo alrededor del nombre. Acomodalo con “Mover el fondo”.' });
  }) : cambiarCubre(sizeKey, null));

  // ---------- Cargar carpeta: muchos modelos de una vez ----------
  const cargarCarpeta = async () => {
    if (midiendo) return; // todavía se están mirando los modelos ya cargados
    setFeedback(null);
    const listado = await api.carpetaElegir();
    if (!listado || listado.canceled) return;
    if (!listado.ok) { setFeedback({ kind: 'err', text: listado.error || 'No se pudo leer la carpeta.' }); return; }
    if (listado.modelos.length === 0) {
      setFeedback({ kind: 'err', text: 'En esa carpeta no encontré imágenes con nombre de rótulo. Tienen que llamarse con el número y el tamaño: "12 grande.png", "12 mediano.png", "12 chico.png".' });
      return;
    }
    const turno = ++loteVivo.current;
    const base = { carpeta: listado.carpeta, ignorados: listado.ignorados || [], items: [], sinPar: [], filtro: 'todos', borrarLosDemas: BORRAR_LOS_DEMAS_POR_DEFECTO };
    setLote({ ...base, fase: 'analizando', progreso: { hecho: 0, total: listado.modelos.length, texto: '' } });
    try {
      const r = await analizarCarpeta({
        api,
        listado,
        modelosCargados: models,
        preparar: prepararArte,
        sigue: () => loteVivo.current === turno,
        onProgreso: (hecho, total, texto) => {
          if (loteVivo.current === turno) setLote((l) => (l ? { ...l, progreso: { hecho, total, texto } } : l));
        },
      });
      if (!r || loteVivo.current !== turno) return;
      setLote({ ...base, fase: 'revision', items: r.items, sinPar: r.sinPar });
    } catch (e) {
      if (loteVivo.current === turno) {
        setLote(null);
        setFeedback({ kind: 'err', text: e.message || 'No se pudo leer la carpeta.' });
      }
    }
  };

  const descartarCarpeta = () => {
    if (lote?.fase === 'revision' && !window.confirm('¿Descartar la carpeta? No se guarda ningún modelo.')) return;
    loteVivo.current += 1;
    setLote(null);
    setDraft(null);
  };

  const cambiarItem = (numero, patch) => {
    setLote((l) => (l ? { ...l, items: l.items.map((it) => (it.numero === numero ? { ...it, ...patch } : it)) } : l));
  };
  // Lo mismo con una función (elegir recuadro, volver a detectar, "no es el
  // mismo modelo"). Los modelos de antes que no vienen en la carpeta se vuelven
  // a contar: al separar uno, el que ya estaba pasa a ser de esos.
  const cambiarItemCon = (numero, fn) => {
    setLote((l) => {
      if (!l) return l;
      const items = l.items.map((it) => (it.numero === numero ? fn(it) : it));
      return { ...l, items, sinPar: sinParDe(items, models) };
    });
  };

  // Abre un modelo de la carpeta en el editor de siempre, para corregirlo.
  const abrirItem = async (numero) => {
    const it = lote?.items.find((x) => x.numero === numero);
    if (!it || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const slots = { grande: null, intermedio: null, chico: null };
      for (const key of CLAVES_TAMANO) {
        const s = it.slots[key];
        if (!s) continue;
        let slot = { ...s };
        if (!s.dataUrl) {
          const a = await materializarSlot({ api, slot: s, key, preparar: prepararArte });
          slot = {
            ...s, dataUrl: a.dataUrl, ext: a.ext, wPx: a.wPx, hPx: a.hPx,
            fuente: { dataUrl: a.original.dataUrl, ext: a.original.ext, giro: s.giro },
          };
        }
        // Modelo que ya estaba: el otro recuadro (el de antes o el que encontró
        // el programa en el dibujo nuevo) queda a la vista para poder elegirlo.
        slot.alterna = null;
        if (s.anterior && !s.aMano) {
          const puesto = { textBox: slot.textBox, incluye: !!slot.incluye };
          if (!igualQue(puesto, s.anterior)) slot.alterna = { textBox: s.anterior.textBox, incluye: !!s.anterior.incluye, cubre: s.anterior.cubre || null, nombre: EL_DE_ANTES };
          else if (!igualQue(s.anterior, s.detectado)) slot.alterna = { textBox: s.detectado.textBox, incluye: !!s.detectado.incluye, cubre: s.detectado.cubre || null, nombre: EL_NUEVO };
        }
        slots[key] = slot;
      }
      setDraft({ lote: numero, nombre: it.numero, quedan: it.quedan || [], slots });
    } catch (e) {
      setFeedback({ kind: 'err', text: e.message || 'No se pudo abrir el modelo.' });
    } finally {
      setBusy(false);
    }
  };

  // "Listo" en el editor de un modelo de la carpeta: vuelve a la lista con lo
  // corregido y queda como revisado. Todavía no se guarda nada en el catálogo.
  const aplicarItem = () => {
    if (!draft?.lote) return;
    const slots = {};
    for (const key of CLAVES_TAMANO) {
      const s = draft.slots[key];
      if (!s) { slots[key] = null; continue; }
      const { alterna: _otra, ...resto } = s;
      // ¿Con cuál se quedó? El de antes, el que encontró el programa, o uno
      // acomodado a mano (ese ya no es ninguno de los dos).
      const puesto = { textBox: s.textBox, incluye: !!s.incluye };
      if (s.anterior && igualQue(puesto, s.anterior)) slots[key] = { ...resto, eleccion: 'anterior', aMano: false };
      else if (igualQue(puesto, s.detectado)) slots[key] = { ...resto, eleccion: s.anterior ? 'detectado' : null, aMano: false };
      else slots[key] = { ...resto, aMano: true };
    }
    if (!CLAVES_TAMANO.some((k) => slots[k])) { setFeedback({ kind: 'err', text: 'El modelo quedó sin ninguna imagen.' }); return; }
    cambiarItem(draft.lote, { slots, revisado: true, incluir: true, fallas: [] });
    setDraft(null);
    setFeedback(null);
  };

  // ¿Sigue la medición del primer arranque? (hasta que termine no se carga carpeta)
  const midiendo = !!medicion || (!!api?.modelsAnotar && faltaMedir(models, medicionRef.current.intentados));

  const guardarCarpetaYa = async () => {
    if (!lote || lote.fase !== 'revision') return;
    const r0 = resumenLote(lote.items);
    const aCargar = r0.total - r0.fuera;
    if (aCargar === 0) { setFeedback({ kind: 'err', text: 'No hay modelos marcados para cargar.' }); return; }
    const borra = lote.borrarLosDemas ? lote.sinPar.length : 0;
    // Pedidos de la web sin armar que usan un modelo que se borra o se cambia.
    const nombreDe = new Map(models.map((m) => [m.id, m.nombre]));
    setFeedback({ kind: 'ok', text: 'Mirando si hay pedidos de la web sin armar con estos modelos…' });
    const pedidos = await avisoDePedidos({
      borrar: lote.borrarLosDemas ? lote.sinPar : [],
      reemplazar: lote.items
        .filter((it) => it.incluir && it.idExistente && nombreDe.has(it.idExistente))
        .map((it) => ({ id: it.idExistente, nombre: nombreDe.get(it.idExistente) })),
    });
    setFeedback(null);
    const repetidos = numerosRepetidos(lote.items, models, !!lote.borrarLosDemas);
    const sinFranja = lote.items.filter((it) => it.incluir && Object.values(it.slots).some((s) => s?.sinFranja)).map((it) => `el «${it.numero}»`);
    const aviso = [
      `Vas a guardar ${aCargar} modelo(s) en el catálogo.`,
      r0.revisar > 0 ? `OJO: ${r0.revisar} siguen "para revisar": se guardan con el recuadro como está y quedan en la lista «Para revisar».` : '',
      r0.yaCargados > 0 ? `${r0.yaCargados} ya estaban cargados: se les cambia SOLO el dibujo. El recuadro del nombre, la marca «el arte ya trae el recuadro» y los tamaños que no vienen en la carpeta quedan como estaban.` : '',
      sinFranja.length > 0 ? `En ${sinFranja.join(', ')} el dibujo ya no trae pintada la franja del nombre: ahí se saca la marca y el fondo que la tapaba.` : '',
      r0.porElegir > 0 ? `En ${r0.porElegir} tamaño(s) el dibujo cambió donde iba el nombre y no elegiste recuadro: queda el de antes.` : '',
      r0.renombrados.length > 0 ? `Cambian de nombre: ${r0.renombrados.map((x) => `el «${x.de}» pasa a llamarse «${x.a}»`).join(', ')}.` : '',
      repetidos.length > 0 ? `OJO: ${repetidos.length === 1 ? `el número ${repetidos[0]} queda REPETIDO` : `los números ${repetidos.join(', ')} quedan REPETIDOS`} en el catálogo (dos modelos con el mismo número), y así saldrían en la web.` : '',
      borra > 0 ? `Se borran ${borra} modelo(s) de antes que no vienen en la carpeta. Siguen activos en la web hasta que publiques.` : '',
      models.length > 0 ? 'Antes se guarda una copia de los modelos de hoy.' : '',
      pedidos ? `\n${pedidos}\n` : '',
      '¿Continuar?',
    ].filter(Boolean).join('\n');
    if (!window.confirm(aviso)) return;
    const previo = lote;
    setFeedback(null);
    setLote({ ...previo, fase: 'guardando', progreso: { hecho: 0, total: aCargar, texto: '' } });
    try {
      const r = await guardarLote({
        api,
        items: previo.items,
        modelosCargados: models,
        borrarLosDemas: !!previo.borrarLosDemas,
        preparar: prepararArte,
        onProgreso: (hecho, total, texto) => setLote((l) => (l ? { ...l, progreso: { hecho, total, texto } } : l)),
      });
      await refresh();
      if (r.error) {
        setLote({ ...previo, fase: 'revision' });
        setFeedback({ kind: 'err', text: r.error });
        return;
      }
      if (r.errores.length > 0) {
        // Los que sí se guardaron ya tienen su lugar en el catálogo: al
        // reintentar se actualizan, no se duplican.
        const ids = new Map(r.ids.map((x) => [x.numero, x.id]));
        setLote({
          ...previo,
          fase: 'revision',
          items: previo.items.map((it) => (ids.has(it.numero) ? { ...it, idExistente: ids.get(it.numero) } : it)),
        });
        setFeedback({
          kind: 'err',
          text: `Se guardaron ${r.guardados} modelos, pero ${r.errores.length} no:\n${r.errores.map((e) => `• modelo ${e.numero}: ${e.error}`).join('\n')}\nNo se borró ninguno de los de antes. Tocá "Guardar" otra vez para reintentar.`,
        });
        return;
      }
      setLote(null);
      // Termina diciendo cuántos quedaron para revisar, y lleva a esa vista.
      if (r.paraRevisar > 0) { setTab('modelos'); setVista('revisar'); }
      setFeedback({
        kind: 'ok',
        text: [
          `Se guardaron ${r.guardados} modelos.`,
          r.borrados > 0 ? `Se borraron ${r.borrados} de antes.` : '',
          r.respaldo ? `\nCopia de los modelos de antes: ${r.respaldo}` : '',
          r.paraRevisar > 0
            ? `\n${r.paraRevisar === 1 ? 'Quedó 1 tamaño' : `Quedaron ${r.paraRevisar} tamaños`} para revisar: ${r.paraRevisar === 1 ? 'es el que está' : 'son los que están'} acá arriba.`
            : '\nNo quedó ningún tamaño para revisar.',
          '\nCuando quieras, “Publicar a la web”.',
        ].filter(Boolean).join(' '),
      });
    } catch (e) {
      setLote({ ...previo, fase: 'revision' });
      setFeedback({ kind: 'err', text: e.message || 'No se pudieron guardar los modelos.' });
    }
  };
  // Antes de guardar se le pregunta a la web por los pedidos sin armar, y eso
  // tarda: un segundo clic en "Guardar" no puede arrancar otro guardado (los
  // modelos nuevos quedarían repetidos).
  const guardarCarpeta = async () => {
    if (ocupadoRef.current) return;
    ocupadoRef.current = true;
    try { await guardarCarpetaYa(); } finally { ocupadoRef.current = false; }
  };

  const changeBox = (sizeKey, box) => {
    setDraft((prev) => (prev ? {
      ...prev,
      slots: { ...prev.slots, [sizeKey]: { ...prev.slots[sizeKey], textBox: box } },
    } : prev));
  };

  const saveModel = async () => {
    if (!draft) return;
    setBusy(true);
    setFeedback(null);
    try {
      // Cambiar un modelo que ya existe: si hay pedidos de la web sin armar que
      // lo usan, se avisa cuáles y no se sigue sin confirmación.
      if (draft.id) {
        const pedidos = await avisoDePedidos({ reemplazar: [{ id: draft.id, nombre: draft.nombre }] });
        if (pedidos && !window.confirm(`${pedidos}\n\n¿Guardar igual?`)) return;
      }
      const sizes = {};
      const marcas = {};
      let thumbSrc = null;
      for (const key of SIZE_KEYS) {
        const slot = draft.slots[key];
        if (!slot?.dataUrl) continue;
        const def = sizeDef(key);
        const puesto = { textBox: slot.textBox, incluye: !!slot.incluye };
        // Lo que se anota del recuadro (lista "Para revisar"): lo que el operador
        // movió o cambió acá queda como puesto a mano y visto. Lo que no tocó
        // sigue como estaba, salvo el tamaño que vino a mirar desde la lista.
        let deteccion;
        if (slot.guardado && igualQue(slot.guardado, puesto)) {
          deteccion = slot.deteccion ? { ...slot.deteccion, visto: !!slot.deteccion.visto || draft.revisar === key } : undefined;
        } else if (!slot.guardado && igualQue(slot.detectado, puesto)) {
          deteccion = { tipo: slot.tipo || 'nada', confianza: slot.confianza || 'baja', visto: true };
        } else {
          deteccion = { tipo: 'mano', confianza: 'alta', visto: true };
        }
        // Lo que se abre y se guarda desde acá ya se miró: el fondo deja de ser dudoso.
        if (deteccion?.fondoDudoso) { const { fondoDudoso: _ya, ...d } = deteccion; deteccion = d; }
        marcas[key] = puesto.incluye;
        sizes[key] = {
          dataUrl: slot.dataUrl,
          ext: slot.ext,
          wPx: slot.wPx,
          hPx: slot.hPx,
          cutMm: { w: def.cutW, h: def.cutH, radius: def.radius },
          textBox: slot.textBox,
          arteIncluyeRecuadro: puesto.incluye, // la marca de ESTE tamaño
          ...(slot.obligatorio && !puesto.incluye ? { recuadroObligatorio: true } : {}),
          ...(slot.cubre ? { recuadroCubre: slot.cubre } : {}),
          deteccion,
        };
        if (!thumbSrc) thumbSrc = slot.dataUrl;
      }
      // Los que siguen sin su imagen no se sacan del modelo sin preguntar.
      const sin = preguntaPorLosSinImagen(draft);
      if (sin.claves.length && !window.confirm(sin.pregunta)) {
        for (const key of sin.claves) { sizes[key] = { conservar: true, aunqueFalte: true }; marcas[key] = !!draft.sinImagen[key].incluye; }
      }
      if (Object.keys(sizes).length === 0) {
        setFeedback({ kind: 'err', text: 'Subí al menos una imagen antes de guardar.' });
        return;
      }
      const thumb = (thumbSrc && await makeThumb(thumbSrc)) || models.find((x) => x.id === draft.id)?.thumb || null;
      const r = await api.modelSave({
        id: draft.id,
        nombre: draft.nombre.trim() || 'Modelo',
        // La marca del modelo entero (la que lee la web vieja): la mayoría de sus tamaños.
        arteIncluyeRecuadro: marcaDelModelo(marcas),
        thumb,
        sizes,
      });
      if (r?.ok) {
        setDraft(null);
        setFeedback({ kind: 'ok', text: `Modelo guardado: ${r.model.nombre}` });
        await refresh();
        if (franja) await remedirFranja(r.model.id);
      } else {
        setFeedback({ kind: 'err', text: r?.error || 'No se pudo guardar el modelo.' });
      }
    } finally { setBusy(false); }
  };

  const removeModel = async (m) => {
    if (ocupadoRef.current) return; // ya hay una pregunta en curso
    ocupadoRef.current = true;
    try {
      // Si hay pedidos de la web sin armar que lo usan, se avisa cuáles antes.
      const pedidos = await avisoDePedidos({ borrar: [{ id: m.id, nombre: m.nombre }] });
      const pregunta = [
        `¿Eliminar el modelo "${m.nombre}"?`,
        'Si está publicado, sigue activo en la web hasta que toques «Publicar a la web» (ahí se apaga).',
        pedidos ? `\n${pedidos}` : '',
      ].filter(Boolean).join('\n');
      if (!window.confirm(pregunta)) return;
      const b = await api.modelRemove(m.id);
      if (!b?.ok) setFeedback({ kind: 'err', text: `NO se borró el modelo «${m.nombre}»: ${b?.error || 'sin detalle'}.` });
      await refresh();
    } finally { ocupadoRef.current = false; }
  };

  // ---------- Para revisar ----------
  // "Está bien así": el tamaño sale de la lista (no cambia cómo se imprime).
  const aceptarTamano = async (p) => {
    const m = models.find((x) => x.id === p.id);
    if (!m || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const r = await api.modelsAnotar([marcarVisto(m, p.key)], {});
      if (!r?.ok) setFeedback({ kind: 'err', text: r?.error || 'No se pudo anotar.' });
      await refresh();
    } finally { setBusy(false); }
  };
  const corregirTamano = (p) => {
    const m = models.find((x) => x.id === p.id);
    if (m && !busy) editModel(m, { revisar: p.key });
  };

  // Las marcas que el programa cambió solo: se avisan una vez, y cada una se
  // puede deshacer desde "Para revisar".
  const avisoMarcas = avisoDeMarcas(models, marcasAvisadas);
  const cerrarAvisoMarcas = () => {
    const todas = [...new Set([...marcasAvisadas, ...(avisoMarcas?.claves || [])])];
    setMarcasAvisadas(todas);
    try { localStorage.setItem(MARCAS_AVISADAS_KEY, JSON.stringify(todas)); } catch { /* noop */ }
  };
  const deshacerMarcaDe = async (p) => {
    const m = models.find((x) => x.id === p.id);
    const cambio = m && deshacerMarca(m, p.key);
    if (!cambio || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const r = await api.modelsAnotar([cambio], { copia: !copiaDeLaTanda.current });
      if (r?.ok) copiaDeLaTanda.current = true;
      setFeedback(r?.ok
        ? { kind: 'ok', text: `Listo: en el ${p.tamano} del modelo ${p.nombre} volvió la marca de antes.` }
        : { kind: 'err', text: r?.error || 'No se pudo deshacer.' });
      await refresh();
    } finally { setBusy(false); }
  };

  // ---------- Llenar la franja (los modelos ya cargados, una vez) ----------
  // Calcula y muestra; no guarda nada hasta que el operador lo pide.
  const paraLlenar = candidatos(models).length;
  const abrirFranja = async () => {
    if (busy || midiendo) return;
    setFeedback(null);
    setVista('franja');
    const turno = ++franjaViva.current;
    setFranja({ fase: 'midiendo', progreso: { hecho: 0, total: paraLlenar, texto: '' } });
    try {
      const r = await calcularLlenado({
        api, models, preparar: prepararArte,
        sigue: () => abiertoRef.current && franjaViva.current === turno,
        onProgreso: (hecho, total, texto) => { if (franjaViva.current === turno) setFranja((f) => (f?.fase === 'midiendo' ? { ...f, progreso: { hecho, total, texto } } : f)); },
      });
      if (!r || franjaViva.current !== turno) return;
      setFranja({ fase: 'lista', ...r, tildadas: new Set(r.filas.filter(vieneTildada).map(claveDe)) });
    } catch (e) {
      if (franjaViva.current !== turno) return;
      cerrarFranja();
      setFeedback({ kind: 'err', text: `No se pudieron medir los dibujos (${e.message || 'sin detalle'}). No se cambió nada.` });
    }
  };
  const cerrarFranja = () => { franjaViva.current += 1; setFranja(null); setVista('lista'); };
  // Después de acomodar un modelo a mano: se vuelve a medir sólo ese, lo demás queda como estaba.
  const remedirFranja = async (id) => {
    const m = (await modelosDeAhora()).filter((x) => x.id === id);
    const r = await calcularLlenado({ api, models: m, preparar: prepararArte });
    setFranja((f) => {
      if (f?.fase !== 'lista') return f;
      const suya = (x) => x.id === id;
      const claves = new Set(r.filas.filter((x) => x.estado === 'cambia').map(claveDe));
      const filas = f.filas.flatMap((x) => (suya(x) ? r.filas.filter((n) => claveDe(n) === claveDe(x)) : [x]));
      return { ...f, filas, tildadas: new Set([...f.tildadas].filter((k) => !k.startsWith(`${id}/`) || claves.has(k))) };
    });
  };
  const guardarFranjas = async (filas) => {
    if (ocupadoRef.current || filas.length === 0) return;
    ocupadoRef.current = true;
    try {
      const ids = new Map(filas.map((f) => [f.id, { id: f.id, nombre: f.nombre }]));
      const dudosos = filas.filter((f) => f.dudoso).length;
      setFeedback({ kind: 'ok', text: 'Mirando si hay pedidos de la web sin armar con estos modelos…' });
      const pedidos = await avisoDePedidos({ reemplazar: [...ids.values()] });
      setFeedback(null);
      const pregunta = [
        `Vas a cambiar ${filas.length === 1 ? '1 tamaño' : `${filas.length} tamaños`} de ${ids.size === 1 ? '1 modelo' : `${ids.size} modelos`}: el nombre ocupa la franja entera y el programa le pone su fondo encima.`,
        'Los dibujos no cambian. Antes se guarda una copia de la lista de modelos (en «Respaldos…», para volver).',
        dudosos > 0 ? `${dudosos === 1 ? '1 tiene' : `${dudosos} tienen`} algo para mirar: ${dudosos === 1 ? 'queda' : 'quedan'} en «Para revisar».` : '',
        pedidos ? `\n${pedidos}\n` : '',
        '¿Guardar?',
      ].filter(Boolean).join('\n');
      if (!window.confirm(pregunta)) return;
      setBusy(true);
      const { cambios, vencidos } = cambiosDeLlenado(filas, await modelosDeAhora());
      if (cambios.length === 0) { setFeedback({ kind: 'err', text: 'Esos modelos cambiaron mientras los mirabas (desde otra PC). No se guardó nada: volvé a entrar a “Llenar la franja”.' }); return; }
      const r = await api.modelsAnotar(cambios, { copia: true });
      if (!r?.ok) { setFeedback({ kind: 'err', text: `No se guardó: ${r?.error || 'sin detalle'}` }); return; }
      if (!r.tocados) { setFeedback({ kind: 'err', text: 'No se guardó nada: esos modelos ya no están en el catálogo o ya estaban así. Volvé a entrar a “Llenar la franja”.' }); return; }
      await refresh();
      cerrarFranja();
      setFeedback({
        kind: vencidos.length ? 'aviso' : 'ok',
        text: [
          `Listo: se ${r.tocados === 1 ? 'cambió 1 modelo' : `cambiaron ${r.tocados} modelos`}.`,
          r.copia ? `\nCopia de la lista de antes: ${r.copia}` : '',
          vencidos.length ? `\nNo toqué ${vencidos.join(', ')}: cambiaron desde otra PC mientras los mirabas.` : '',
          '\nCuando quieras, “Publicar a la web”.',
        ].filter(Boolean).join(' '),
      });
    } catch (e) {
      setFeedback({ kind: 'err', text: `No se guardó: ${e.message || 'sin detalle'}` });
    } finally { ocupadoRef.current = false; setBusy(false); }
  };

  // ---------- Listas dañadas ----------
  const confirmarListas = async () => {
    if (busy || !window.confirm('¿Ya miraste que esté todo como tiene que estar?\n\nEsta lista pasa a ser la buena para todas las PC. La web no cambia hasta que publiques.')) return;
    setBusy(true);
    try {
      const r = await api.listasConfirmar();
      setFeedback(r?.ok ? { kind: 'ok', text: 'Lista confirmada. En la web todavía no cambió nada.' } : { kind: 'err', text: r?.error || 'No se pudo confirmar.' });
      await refresh();
    } finally { setBusy(false); }
  };

  // ---------- Nombre, categoría y palabras (contrato web §16.8) ----------
  const importarNombres = async () => {
    if (busy) return;
    setFeedback(null);
    try {
      const r = await api.nombresElegir();
      if (r?.canceled) return;
      if (!r?.ok) throw new Error(r?.error || 'No se pudo leer el archivo.');
      const { filas, avisos } = leerNombresCsv(r.texto);
      const plan = planDeNombres(filas, (await modelosDeAhora()).map((m) => ({ id: m.id, codigo: m.nombre, ...nombresDe(m) })));
      setImportar({ archivo: r.archivo, plan, avisos: avisosDelPlan(plan, MODELO, avisos) });
      setVista('nombres');
    } catch (e) { setFeedback({ kind: 'err', text: e.message }); }
  };
  const guardarNombres = async () => {
    if (ocupadoRef.current) return;
    ocupadoRef.current = true; setBusy(true); setFeedback(null);
    try {
      const r = await api.nombresGuardar(importar.plan.cambian.map(({ id, antes, despues }) => ({ id, antes, despues })), { copia: true });
      if (!r?.ok) throw new Error(r?.error || 'sin detalle');
      setImportar(null); setVista('lista');
      await refresh();
      setFeedback({
        kind: r.vencidos.length ? 'aviso' : 'ok',
        text: [
          `Listo: se ${r.tocados === 1 ? 'cambió 1 modelo' : `cambiaron ${r.tocados} modelos`}.`,
          r.vencidos.length ? `No toqué ${r.vencidos.join(', ')}: cambiaron desde otra PC mientras mirabas la lista. Importala de nuevo.` : '',
          'La copia de antes está en “Respaldos…”. En la web todavía no cambió nada: falta “Publicar a la web”.',
        ].filter(Boolean).join('\n'),
      });
    } catch (e) { setFeedback({ kind: 'err', text: `No se guardó: ${e.message}` }); } finally { ocupadoRef.current = false; setBusy(false); }
  };
  // Uno a mano. → true si quedó guardado
  const editarNombre = async (m, campo, valor) => {
    setFeedback(null);
    const r = await api.nombresGuardar([{ id: m.id, despues: { [campo]: valor } }]).catch((e) => ({ ok: false, error: e.message }));
    if (!r?.ok) { setFeedback({ kind: 'err', text: `No se guardó: ${r?.error || 'sin detalle'}` }); return false; }
    const k = campo === 'nombre' ? 'titulo' : campo;
    setModels((l) => l.map((x) => (x.id === m.id ? { ...x, [k]: limpiarCampo(campo, valor) } : x)));
    return true;
  };

  // ---------- Respaldos ----------
  const listarRespaldos = async () => {
    const r = await api.respaldosListar();
    if (!r?.ok) { setFeedback({ kind: 'err', text: r?.error || 'No se pudieron leer los respaldos.' }); return false; }
    setRespaldos(r.respaldos || []);
    return true;
  };
  const abrirRespaldos = async () => {
    setFeedback(null);
    setTraer(null);
    if (await listarRespaldos()) setVista('respaldos');
  };

  // Volver a poner un respaldo entero: el catálogo queda como estaba ese día.
  // Antes se guarda una copia del de hoy. Lo que la web tenga de más se apaga
  // recién al publicar.
  const restaurarRespaldo = async (resp) => {
    if (ocupadoRef.current) return;
    ocupadoRef.current = true;
    try {
      setFeedback(null);
      const leido = await api.respaldoLeer(resp.nombre);
      if (!leido?.ok) { setFeedback({ kind: 'err', text: leido?.error || 'No se pudo leer ese respaldo.' }); return; }
      const delRespaldo = new Set(leido.modelos.map((m) => m.id));
      const soloLista = !!resp.soloLista;
      const seVan = soloLista ? [] : models.filter((m) => !delRespaldo.has(m.id));
      const cambian = models.filter((m) => delRespaldo.has(m.id));
      let antes = null;
      if (soloLista) {
        antes = await api.respaldoMirar(resp.nombre);
        if (!antes?.ok) { setFeedback({ kind: 'err', text: antes?.error || 'No se pudo leer ese respaldo.' }); return; }
      }
      if (!resp.soloNombres) setFeedback({ kind: 'ok', text: 'Mirando si hay pedidos de la web sin armar con estos modelos…' });
      const pedidos = resp.soloNombres ? '' : await avisoDePedidos({
        borrar: seVan.map((m) => ({ id: m.id, nombre: m.nombre })),
        reemplazar: cambian.map((m) => ({ id: m.id, nombre: m.nombre })),
      });
      setFeedback(null);
      if (resp.soloNombres) {
        if (antes.modelos === 0) { setFeedback({ kind: 'aviso', text: 'Los nombres, las categorías y las palabras ya están como en esa copia.' }); return; }
        if (!window.confirm(`Vas a volver el nombre, la categoría y las palabras de búsqueda de ${antes.modelos === 1 ? '1 modelo' : `${antes.modelos} modelos`} a como estaban el ${fechaDeRespaldo(resp.fecha)}.\n\nNo cambia nada más. Antes se guarda una copia de los de hoy.\n\n¿Restaurar?`)) return;
        setBusy(true);
        const v = await api.respaldoRestaurar(resp.nombre);
        if (!v?.ok) { setFeedback({ kind: 'err', text: v?.error || 'No se pudo restaurar.' }); return; }
        await refresh(); await listarRespaldos(); setVista('lista');
        setFeedback({ kind: 'ok', text: `Listo: volvieron los nombres de ${v.modelos === 1 ? '1 modelo' : `${v.modelos} modelos`}. Cuando quieras, “Publicar a la web”.` });
        return;
      }
      const nombres = seVan.slice(0, 12).map((m) => `«${m.nombre}»`).join(', ') + (seVan.length > 12 ? '…' : '');
      const pregunta = soloLista ? [
        `Vas a volver los recuadros del nombre y las marcas «el arte ya trae el recuadro» a como estaban el ${fechaDeRespaldo(resp.fecha)}, en ${cambian.length} modelo(s).`,
        'Los dibujos no cambian, y no se agrega ni se quita ningún modelo. Antes se guarda una copia de la lista de hoy (queda en esta misma pantalla, para volver).',
        ...avisosDeRestaurar(antes),
        pedidos ? `\n${pedidos}\n` : '',
        '¿Restaurar?',
      ].filter(Boolean).join('\n') : [
        `Vas a volver al catálogo del ${fechaDeRespaldo(resp.fecha)}: ${leido.modelos.length} modelo(s).`,
        `Hoy hay ${models.length}. Antes de cambiar nada se guarda una copia del catálogo de hoy (queda en esta misma lista, para volver).`,
        seVan.length > 0 ? `${seVan.length} modelo(s) de hoy no están en ese respaldo y dejan de estar en el catálogo: ${nombres}. En la web siguen activos hasta que toques «Publicar a la web» (ahí se apagan).` : '',
        pedidos ? `\n${pedidos}\n` : '',
        '¿Restaurar?',
      ].filter(Boolean).join('\n');
      if (!window.confirm(pregunta)) return;
      setBusy(true);
      const r = await api.respaldoRestaurar(resp.nombre);
      if (!r?.ok) { setFeedback({ kind: 'err', text: `${r?.error || 'No se pudo restaurar.'}` }); return; }
      medicionRef.current.intentados = new Set(); // el catálogo es otro: se vuelve a mirar
      await refresh();
      await listarRespaldos();
      setVista('lista');
      setFeedback({
        kind: 'ok',
        text: [
          r.soloLista
            ? (r.modelos === 0 ? 'Los recuadros y las marcas ya estaban igual que ese día: no cambió nada.' : `Listo: los recuadros y las marcas volvieron a como estaban el ${fechaDeRespaldo(resp.fecha)} (${r.modelos === 1 ? 'cambió 1 modelo' : `cambiaron ${r.modelos} modelos`}).`) + (r.otroArte?.length ? ` No toqué ${r.otroArte.length === 1 ? '1 tamaño' : `${r.otroArte.length} tamaños`}: su dibujo ya no es el de ese día.` : '')
            : `Listo: el catálogo volvió a como estaba el ${fechaDeRespaldo(resp.fecha)} (${r.modelos} modelos).`,
          `\nCopia de lo que había hoy: ${r.copiaDeHoy}`,
          `\nCuando quieras, “Publicar a la web”${r.quitados > 0 ? `: ahí se apagan ${r.quitados === 1 ? 'el modelo' : `los ${r.quitados} modelos`} que la web tiene de más` : ''}.`,
        ].join(' '),
      });
    } catch (e) {
      setFeedback({ kind: 'err', text: e.message || 'No se pudo restaurar.' });
    } finally {
      ocupadoRef.current = false;
      setBusy(false);
    }
  };

  // Traer de un respaldo solo los recuadros (los dibujos de hoy no se tocan).
  const abrirTraer = async (resp) => {
    setFeedback(null);
    const leido = await api.respaldoLeer(resp.nombre);
    if (!leido?.ok) { setFeedback({ kind: 'err', text: leido?.error || 'No se pudo leer ese respaldo.' }); return; }
    const difs = diferenciasConRespaldo(models, leido.modelos);
    if (difs.length === 0) {
      setFeedback({ kind: 'aviso', text: 'En ese respaldo no hay ningún recuadro distinto a los de hoy (de los modelos que siguen cargados).' });
      return;
    }
    setTraer({ respaldo: resp, difs, elegidos: [] });
  };
  const traerElegidos = async () => {
    if (!traer || ocupadoRef.current) return;
    const elegidos = traer.difs.filter((d) => traer.elegidos.includes(`${d.id}/${d.key}`));
    if (elegidos.length === 0) return;
    ocupadoRef.current = true;
    try {
      const porId = new Map(elegidos.map((d) => [d.id, { id: d.id, nombre: d.nombre }]));
      setFeedback({ kind: 'ok', text: 'Mirando si hay pedidos de la web sin armar con estos modelos…' });
      const pedidos = await avisoDePedidos({ reemplazar: [...porId.values()] });
      setFeedback(null);
      const pregunta = [
        `Vas a volver a poner en ${elegidos.length} tamaño(s) el recuadro del nombre que tenían el ${fechaDeRespaldo(traer.respaldo.fecha)}.`,
        'Los dibujos no cambian. Antes se guarda una copia de la lista de modelos.',
        pedidos ? `\n${pedidos}\n` : '',
        '¿Continuar?',
      ].filter(Boolean).join('\n');
      if (!window.confirm(pregunta)) return;
      setBusy(true);
      const r = await api.modelsAnotar(cambiosDesdeRespaldo(elegidos, models), { copia: true });
      if (!r?.ok) { setFeedback({ kind: 'err', text: r?.error || 'No se pudieron traer los recuadros.' }); return; }
      if (!r.tocados) { setFeedback({ kind: 'err', text: 'No cambió nada: esos modelos ya no están en el catálogo. Cerrá esta pantalla y volvé a entrar.' }); return; }
      await refresh();
      setTraer(null);
      setFeedback({
        kind: 'ok',
        text: `Listo: ${elegidos.length === 1 ? '1 recuadro volvió' : `${elegidos.length} recuadros volvieron`} a como ${elegidos.length === 1 ? 'estaba' : 'estaban'} el ${fechaDeRespaldo(traer.respaldo.fecha)}.${r.copia ? `\nCopia de la lista de modelos de antes: ${r.copia}` : ''}\nCuando quieras, “Publicar a la web”.`,
      });
    } catch (e) {
      setFeedback({ kind: 'err', text: e.message || 'No se pudieron traer los recuadros.' });
    } finally {
      ocupadoRef.current = false;
      setBusy(false);
    }
  };

  const fbColor = feedback?.kind === 'ok' ? 'text-green-300' : feedback?.kind === 'err' ? 'text-red-300' : feedback?.kind === 'aviso' ? 'text-amber-300' : 'text-sky-300';
  const slotsFilled = draft ? SIZE_KEYS.filter((k) => draft.slots[k]).length : 0;
  const fechaDeModelo = new Map(models.map((m) => [m.id, m.updatedAt || '']));
  const rotos = [...noLeidos.filter((x) => fechaDeModelo.get(x.id) === x.updatedAt), ...artesMal];
  const porRevisar = pendientes(models, rotos);
  const aLaVista = models.filter((m) => coincide(buscar, m.nombre, m.titulo, m.categoria, m.palabras));
  const categorias = [...new Set(models.map((m) => m.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  const enModelos = tab === 'modelos' && !draft && !lote;
  const vistaAncha = !!lote || (tab === 'modelos' && !draft && vista !== 'lista');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className={`flex max-h-[92vh] ${vistaAncha ? 'w-[76rem]' : 'w-[52rem]'} max-w-[96vw] flex-col rounded-lg border border-ink-700 bg-ink-900 shadow-2xl`}>
        <div className="flex items-center justify-between border-b border-ink-700 p-4">
          <div>
            <h3 className="text-sm font-semibold text-ink-100">Rótulos escolares</h3>
            <p className="mt-0.5 text-xs text-ink-400">
              Cargá las tipografías y los modelos de rótulo. La impresión de las planchas viene después.
            </p>
          </div>
          <div className="flex overflow-hidden rounded-md border border-ink-700 bg-ink-800">
            <button
              type="button"
              disabled={!!lote}
              onClick={() => setTab('fuentes')}
              className={`px-3 py-1.5 text-xs ${tab === 'fuentes' ? 'bg-accent-600 text-white' : 'text-ink-200 hover:bg-ink-700'}`}
            >
              Tipografías
            </button>
            <button
              type="button"
              onClick={() => setTab('modelos')}
              className={`border-l border-ink-700 px-3 py-1.5 text-xs ${tab === 'modelos' ? 'bg-accent-600 text-white' : 'text-ink-200 hover:bg-ink-700'}`}
            >
              Modelos
            </button>
          </div>
        </div>

        {(listas.deCopia.length > 0 || listas.problemas.length > 0) && (
          <div data-listas-mal className="flex items-center gap-4 border-b border-red-500/50 bg-red-500/10 px-4 py-3 text-[11px] text-red-100">
            <span className="flex-1">{listas.problemas.join(' ') || cartelListaDeCopia(listas.deCopia)}</span>
            {listas.problemas.length > 0
              ? <button type="button" data-accion="reintentar" disabled={busy} onClick={() => { setFeedback(null); refresh(); }} className="shrink-0 rounded border border-ink-700 px-2.5 py-1 text-ink-200 hover:bg-ink-800 disabled:opacity-40">Probar de nuevo</button>
              : <button type="button" data-accion="confirmar-listas" disabled={busy || !!lote || !!draft} onClick={confirmarListas} className="shrink-0 rounded border border-ink-700 px-2.5 py-1 text-ink-200 hover:bg-ink-800 disabled:opacity-40">Ya la revisé, está bien</button>}
          </div>
        )}
        <div className="flex-1 overflow-y-auto p-4">
          {/* ---------------- CARPETA COMPARTIDA ---------------- */}
          <div className={`mb-4 rounded border border-ink-700 bg-ink-950/40 p-3 ${vistaAncha ? 'hidden' : ''}`}>
            <span className="mb-1 block text-xs font-medium text-ink-200">Carpeta compartida del catálogo</span>
            <div className="flex gap-2">
              <input
                value={sharedDraft}
                onChange={(e) => setSharedDraft(e.target.value)}
                placeholder={'Vacío = solo esta PC.  Ej: \\\\MARIANO\\RotulosModelos'}
                className="w-full rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm text-ink-100 outline-none focus:border-accent-500"
              />
              <button type="button" onClick={chooseSharedDir}
                className="shrink-0 rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-xs text-ink-100 hover:bg-ink-700">
                Elegir…
              </button>
              <button type="button" onClick={saveSharedDir}
                className="shrink-0 rounded bg-accent-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-500">
                Guardar
              </button>
            </div>
            <span className="mt-1 block text-[10px] text-ink-500">
              Si apunta a una carpeta de red, varias PC comparten los mismos modelos y tipografías (lectura y escritura). Vacío = solo esta PC. Podés pegar la ruta de red directo. Los sellos escolares van en la carpeta de al lado, «Sellos».
            </span>
            <div className="mt-2 flex items-center gap-2">
              <button type="button" onClick={migrateToShared} disabled={!cfg.rotulosSharedDir}
                title={!cfg.rotulosSharedDir ? 'Guardá primero una carpeta compartida' : ''}
                className="rounded border border-ink-700 px-2.5 py-1 text-[11px] text-ink-200 hover:bg-ink-800 disabled:opacity-40">
                Copiar mis modelos locales a la carpeta compartida
              </button>
              <span className="text-[10px] text-ink-500">
                {cfg.rotulosSharedDir ? `Activo: ${cfg.rotulosSharedDir}` : 'Actualmente: local (esta PC).'}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2 border-t border-ink-800 pt-2">
              <button type="button" onClick={publishWeb} disabled={publishing || models.length === 0}
                title="Subir el catálogo de modelos a la web (catálogo online de rótulos)"
                className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-500 disabled:opacity-40">
                {publishing ? 'Publicando…' : 'Publicar a la web'}
              </button>
              <span className="text-[10px] text-ink-500">
                Sube los {models.length} modelo(s) al catálogo online para que los vean los clientes. Solo se suben los archivos que cambiaron.
              </span>
            </div>
            {seApagan && (
              <div data-aviso="rotulos-se-apagan" className="mt-2 rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
                {[seApagan, seApagan.fuentes].filter((x) => x?.ids?.length > 0).map((x) => (
                  <div key={x.titulo} className="mb-2">
                    <div className="font-medium">{x.titulo}</div>
                    <div className="mt-1.5 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                      {x.nombres.map((nombre, i) => (
                        <span key={x.ids[i]} data-se-apaga={x.ids[i]} className="rounded border border-amber-500/40 bg-ink-900/60 px-1.5 py-0.5 text-amber-100">{nombre}</span>
                      ))}
                    </div>
                    <div className="mt-1.5 text-amber-200/80">{x.detalle}</div>
                  </div>
                ))}
                <div className="text-amber-200/80">{seApagan.detalleSinApagar}</div>
                {seApagan.alerta && (
                  <div data-alerta="rotulos-muchos" className="mt-1.5 rounded border border-red-500/50 bg-red-500/10 px-2 py-1 font-medium text-red-200">{seApagan.alerta}</div>
                )}
                <div className="mt-2 flex flex-wrap gap-2">
                  {/* Siendo muchos, el botón de apagar deja de ser el principal y pregunta aparte. */}
                  <button type="button" data-accion="publicar-y-apagar" disabled={publishing}
                    onClick={() => { const d = decidirApagar(seApagan, (t) => window.confirm(t)); if (d.publicar) publicarAhora(d.apagar, { confirmaMuchos: d.confirmaMuchos, apagarFuentes: d.apagarFuentes }); }}
                    className={seApagan.muchos
                      ? 'rounded border border-red-500/60 px-2.5 py-1 text-[11px] font-medium text-red-200 hover:bg-red-500/10 disabled:opacity-40'
                      : 'rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-500 disabled:opacity-40'}>
                    {seApagan.boton}
                  </button>
                  <button type="button" data-accion="publicar-sin-apagar" disabled={publishing} onClick={() => publicarAhora([], { sinApagar: true })}
                    className={seApagan.muchos
                      ? 'rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-500 disabled:opacity-40'
                      : 'rounded border border-ink-700 px-2.5 py-1 text-[11px] text-ink-200 hover:bg-ink-800 disabled:opacity-40'}>
                    {seApagan.sinApagar}
                  </button>
                  <button type="button" disabled={publishing} onClick={() => { setSeApagan(null); setFeedback({ kind: 'aviso', text: 'No se publicó nada.' }); }}
                    className="rounded border border-ink-700 px-2.5 py-1 text-[11px] text-ink-200 hover:bg-ink-800 disabled:opacity-40">
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Marcas que el programa cambió solo en el primer arranque: se dicen una vez. */}
          {avisoMarcas && !lote && !draft && vista !== 'revisar' && (
            <div data-aviso="rotulos-marcas" className="mb-4 rounded border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
              <div className="font-medium">{avisoMarcas.titulo}</div>
              <ul className="mt-1 text-amber-200">{avisoMarcas.renglones.map((t) => <li key={t}>{t}</li>)}</ul>
              <div className="mt-1 text-amber-200/80">Están en “Para revisar”: miralas ahí, y si alguna no va, se deshace con un clic.</div>
              <div className="mt-2 flex gap-2">
                <button type="button" data-accion="ver-marcas" onClick={() => { cerrarAvisoMarcas(); setFeedback(null); setTab('modelos'); setVista('revisar'); }}
                  className="rounded bg-accent-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-accent-500">Ver en “Para revisar”</button>
                <button type="button" data-accion="cerrar-marcas" onClick={cerrarAvisoMarcas}
                  className="rounded border border-ink-700 px-2.5 py-1 text-[11px] text-ink-200 hover:bg-ink-800">Entendido</button>
              </div>
            </div>
          )}

          {/* ---------------- TIPOGRAFÍAS ---------------- */}
          {tab === 'fuentes' && (
            <div>
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs text-ink-400">
                  Fuentes para escribir el nombre (ej: COCON). Se validan al subirlas.
                </span>
                <button
                  type="button"
                  onClick={addFont}
                  disabled={busy}
                  className="rounded bg-accent-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-500 disabled:opacity-40"
                >
                  Subir fuente (.ttf/.otf)
                </button>
              </div>
              {fonts.length === 0 ? (
                <p className="rounded border border-dashed border-ink-700 py-8 text-center text-xs text-ink-500">
                  Todavía no hay tipografías. Subí una con el botón de arriba.
                </p>
              ) : (
                <ul className="divide-y divide-ink-800 rounded border border-ink-800">
                  {fonts.map((f) => (
                    <li key={f.id} className="flex items-center justify-between px-3 py-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm text-ink-100">{f.familia}</div>
                        <div className="text-[10px] uppercase text-ink-500">.{f.ext}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeFont(f)}
                        className="rounded border border-ink-700 px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/10"
                      >
                        Eliminar
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* ---------------- MODELOS: lista ---------------- */}
          {/* ---------------- MODELOS: cargar carpeta (revisión) ---------------- */}
          {lote && !draft && (
            <RotulosCargaCarpeta
              lote={lote}
              modelosCargados={models}
              onAbrir={abrirItem}
              onIncluir={(numero, incluir) => cambiarItem(numero, { incluir })}
              onListo={(numero, revisado) => cambiarItem(numero, { revisado })}
              onFiltro={(filtro) => setLote((l) => (l ? { ...l, filtro } : l))}
              onBorrarLosDemas={(v) => setLote((l) => (l ? { ...l, borrarLosDemas: v } : l))}
              onElegir={(numero, key, cual) => cambiarItemCon(numero, (it) => elegirRecuadro(it, key, cual))}
              onVolverADetectar={(numero) => cambiarItemCon(numero, pedirElegir)}
              onSeparar={(numero) => cambiarItemCon(numero, separarDelCargado)}
              onEsElMismo={(numero, si) => cambiarItemCon(numero, (it) => contestarSiEsElMismo(it, si))}
            />
          )}

          {/* ---------------- MODELOS: para revisar / respaldos ---------------- */}
          {enModelos && vista === 'revisar' && (
            <RotulosParaRevisar
              api={api}
              models={models}
              rotos={rotos}
              ocupado={busy}
              onCorregir={corregirTamano}
              onAceptar={aceptarTamano}
              onDeshacerMarca={deshacerMarcaDe}
              onVolver={() => setVista('lista')}
            />
          )}
          {enModelos && vista === 'franja' && franja && (
            <RotulosLlenarFranja
              api={api}
              estado={franja}
              ocupado={busy}
              onTildar={(clave, si) => setFranja((f) => { const t = new Set(f.tildadas); if (si) t.add(clave); else t.delete(clave); return { ...f, tildadas: t }; })}
              onTildarTodos={(claves, si) => setFranja((f) => ({ ...f, tildadas: new Set(si ? claves : []) }))}
              onCorregir={(f) => { const m = models.find((x) => x.id === f.id); if (m && !busy) editModel(m, { propuesta: { key: f.key, textBox: f.despues.textBox, cubre: f.despues.cubre } }); }}
              onGuardar={guardarFranjas}
              onVolver={() => { setFeedback(null); cerrarFranja(); }}
            />
          )}
          {enModelos && vista === 'nombres' && importar && (
            <NombresImportar {...importar} que={MODELO} ocupado={busy} onGuardar={guardarNombres} onCancelar={() => { setImportar(null); setFeedback(null); setVista('lista'); }}
              verDe={(id) => { const t = models.find((m) => m.id === id)?.thumb; return <span className="flex h-10 w-16 shrink-0 items-center justify-center overflow-hidden rounded border border-ink-700 bg-white">{t && <img src={t} alt="" className="h-full w-full object-contain" />}</span>; }} />
          )}
          {enModelos && vista === 'respaldos' && (
            <RotulosRespaldos
              api={api}
              models={models}
              respaldos={respaldos}
              traer={traer}
              ocupado={busy}
              onRestaurar={restaurarRespaldo}
              onAbrirTraer={abrirTraer}
              onTildar={(id, v) => setTraer((t) => (t ? { ...t, elegidos: v ? [...new Set([...t.elegidos, id])] : t.elegidos.filter((x) => x !== id) } : t))}
              onTildarTodos={(v) => setTraer((t) => (t ? { ...t, elegidos: v ? t.difs.map((d) => `${d.id}/${d.key}`) : [] } : t))}
              onTraer={traerElegidos}
              onCerrarTraer={() => setTraer(null)}
              onVolver={() => setVista('lista')}
            />
          )}

          {enModelos && vista === 'lista' && (
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-[14rem] flex-1 text-xs text-ink-400">
                  Un modelo = 3 imágenes (grande, intermedio, chico) con la zona del nombre marcada. Con “Cargar carpeta” entran muchos de una vez.
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-accion="para-revisar"
                    onClick={() => { setFeedback(null); setVista('revisar'); }}
                    title="Los tamaños donde el programa no encontró un lugar claro para el nombre, para mirarlos de a uno"
                    className={`rounded border px-3 py-1.5 text-xs font-medium ${porRevisar.length > 0 ? 'border-amber-500/70 text-amber-200 hover:bg-amber-500/10' : 'border-ink-700 text-ink-300 hover:bg-ink-800'}`}
                  >
                    Para revisar ({porRevisar.length})
                  </button>
                  {paraLlenar > 0 && (
                    <button
                      type="button"
                      data-accion="llenar-franja"
                      onClick={abrirFranja}
                      disabled={midiendo || busy}
                      title="En los modelos cuyo dibujo trae pintada la franja del nombre: que el nombre la ocupe entera y que el programa le ponga su fondo encima. Primero se ve el antes y el después; no se guarda nada hasta que lo pidas."
                      className="rounded border border-emerald-600/70 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/10 disabled:opacity-40"
                    >
                      Llenar la franja…
                    </button>
                  )}
                  <button
                    type="button"
                    data-accion="respaldos"
                    onClick={abrirRespaldos}
                    title="Las copias del catálogo que se guardaron antes de cada carga de carpeta: volver a una, o traer solo sus recuadros"
                    className="rounded border border-ink-700 px-3 py-1.5 text-xs text-ink-200 hover:bg-ink-800"
                  >
                    Respaldos…
                  </button>
                  <button
                    type="button"
                    data-accion="importar-nombres"
                    onClick={importarNombres}
                    disabled={busy || models.length === 0}
                    title="Poner de una el nombre, la categoría y las palabras de búsqueda de muchos modelos, desde una lista .csv. Primero se ve qué va a cambiar."
                    className="rounded border border-ink-700 px-3 py-1.5 text-xs text-ink-200 hover:bg-ink-800 disabled:opacity-40"
                  >
                    Importar nombres y categorías…
                  </button>
                  <button
                    type="button"
                    data-accion="cargar-carpeta"
                    onClick={cargarCarpeta}
                    disabled={midiendo}
                    title={midiendo ? 'Todavía estoy mirando los modelos ya cargados: se habilita cuando termine' : 'Cargar muchos modelos de una vez desde una carpeta. Las imágenes se llaman con el número y el tamaño: "12 grande.png", "12 mediano.png", "12 chico.png"'}
                    className="rounded border border-accent-500 px-3 py-1.5 text-xs font-medium text-accent-200 hover:bg-accent-500/10 disabled:opacity-40"
                  >
                    Cargar carpeta…
                  </button>
                  <button
                    type="button"
                    onClick={newModel}
                    className="rounded bg-accent-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-500"
                  >
                    Nuevo modelo
                  </button>
                </div>
              </div>
              {midiendo && (
                <div data-midiendo className="mb-3 rounded border border-ink-700 bg-ink-950/40 px-3 py-2 text-[11px] text-ink-300">
                  Mirando los modelos ya cargados para armar la lista “Para revisar” (no se mueve ningún recuadro)…{medicion ? ` ${medicion.hecho} de ${medicion.total}.` : ''} “Cargar carpeta” se habilita cuando termine.
                </div>
              )}
              {models.length > 0 && (
                <input
                  value={buscar}
                  data-buscar-modelo
                  onChange={(e) => setBuscar(e.target.value)}
                  placeholder="Buscar por número, nombre, categoría o palabra"
                  className="mb-3 w-80 rounded border border-ink-700 bg-ink-800 px-2 py-1 text-xs text-ink-100 outline-none focus:border-accent-500"
                />
              )}
              {models.length === 0 || aLaVista.length === 0 ? (
                <p className="rounded border border-dashed border-ink-700 py-8 text-center text-xs text-ink-500">
                  {models.length > 0 ? 'Ningún modelo coincide.' : listas.problemas.length > 0 ? 'No se pudo leer la lista de modelos.' : 'Todavía no hay modelos. Creá uno con “Nuevo modelo”.'}
                </p>
              ) : (
                <ul className="grid grid-cols-2 gap-3">
                  {aLaVista.map((m) => {
                    const keys = SIZE_KEYS.filter((k) => m.sizes?.[k]);
                    const suyos = porRevisar.filter((p) => p.id === m.id).length;
                    return (
                      <li key={m.id} className="flex gap-3 rounded-lg border border-ink-800 bg-ink-950/40 p-3">
                        <div className="h-16 w-24 shrink-0 overflow-hidden rounded border border-ink-700 bg-white">
                          {m.thumb ? (
                            <img src={m.thumb} alt="" className="h-full w-full object-contain" />
                          ) : (
                            <div className="flex h-full items-center justify-center text-[10px] text-ink-500">sin arte</div>
                          )}
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col">
                          <div className="truncate text-sm font-medium text-ink-100" title={m.nombre}>{m.nombre}</div>
                          <div className="mt-0.5 text-[11px] text-ink-400">
                            {keys.length} tamaño(s): {keys.join(' · ')}
                            {keys.some((k) => esObligatorio(m, k)) && <span className="text-ink-200"> · fondo obligatorio: {keys.filter((k) => esObligatorio(m, k)).join(' y ')}</span>}
                            {suyos > 0 && <span className="text-amber-300"> · {suyos} para revisar</span>}
                          </div>
                          <div data-nombres-de={m.nombre} className="mt-1.5 flex flex-col gap-1">
                            <TextoEditable valor={m.titulo || ''} placeholder="Nombre para la web" title="El nombre que ve el cliente. Si está vacío, ve el número." onGuardar={(v) => editarNombre(m, 'nombre', v)} />
                            <TextoEditable valor={m.categoria || ''} placeholder="Categoría" title="Categoría" opciones={categorias} onGuardar={(v) => editarNombre(m, 'categoria', v)} />
                            <TextoEditable valor={m.palabras || ''} placeholder="Palabras de búsqueda, separadas por coma" title="Otras palabras con las que el cliente puede buscarlo, separadas por coma" onGuardar={(v) => editarNombre(m, 'palabras', v)} />
                          </div>
                          <div className="mt-auto flex gap-2 pt-2">
                            <button
                              type="button"
                              onClick={() => editModel(m)}
                              className="rounded border border-ink-700 px-2 py-1 text-[11px] text-ink-200 hover:bg-ink-800"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => removeModel(m)}
                              className="rounded border border-ink-700 px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/10"
                            >
                              Eliminar
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {/* ---------------- MODELOS: editor ---------------- */}
          {tab === 'modelos' && draft && (
            <div>
              <div className="mb-3 flex flex-wrap items-end gap-3">
                <label className="text-xs text-ink-300">
                  <span className="mb-1 block">Número del modelo</span>
                  <input
                    value={draft.nombre}
                    disabled={!!draft.lote}
                    onChange={(e) => setDraft((p) => ({ ...p, nombre: e.target.value }))}
                    placeholder="ej: 125"
                    className="w-64 rounded border border-ink-700 bg-ink-800 px-3 py-1.5 text-sm text-ink-100 outline-none focus:border-accent-500"
                  />
                </label>
                <p className="flex-1 text-[11px] text-ink-400">
                  Subí la imagen de cada tamaño y arrastrá la caja azul a donde va el nombre.
                  Cambiá su tamaño desde cualquier lado o esquina (los cuadraditos).
                  La <span className="text-red-400">línea roja</span> es el corte y la{' '}
                  <span className="text-green-400">verde punteada</span> es la zona segura para escribir.
                  Lo que queda POR FUERA de la línea roja es el sangrado (1 mm): el arte
                  tiene que llegar hasta el borde. Si ahí ves blanco, ese blanco va a salir impreso.
                </p>
              </div>

              <div className="mb-3 rounded border border-ink-800 bg-ink-950/40 px-3 py-2 text-[11px] leading-snug text-ink-400">
                <span className="font-medium text-ink-200">“El arte ya trae el recuadro del nombre” se marca en cada tamaño</span> (abajo de cada imagen).
                Dejalo destildado si en ese tamaño el arte es solo el fondo: el programa dibuja el recuadro, con el color que elijas al armar la plancha.
                Tildalo solo si el recuadro blanco ya viene pegado en esa imagen.
                <span className="mt-1 block"><span className="font-medium text-ink-200">“Fondo obligatorio”</span> es para los dibujos con una franja muy chica para el nombre: ahí el recuadro va siempre, aunque el cliente elija “sin recuadro”. El color sí lo puede elegir.</span>
                <span className="mt-1 block"><span className="font-medium text-ink-200">“Tapar la franja pintada con un fondo fijo”</span> es para los dibujos que ya traen esa franja: el programa dibuja su fondo encima, entero, y el cliente le elige el color. En línea verde se ve lo que tapa.</span>
              </div>

              <div className="flex flex-col gap-4">
                {SIZES.map((s) => (
                  <SizeSlotEditor
                    key={s.key}
                    size={s}
                    slot={draft.slots[s.key]}
                    aviso={avisoDeTamano(draft, s.key)}
                    notaVacio={draft.lote && (draft.quedan || []).includes(s.key) ? 'Este tamaño no vino en la carpeta: queda como estaba. Si subís una imagen acá, lo reemplaza.' : null}
                    onPick={(file) => pickImage(s.key, file)}
                    onChangeBox={(box) => changeBox(s.key, box)}
                    onIncluye={(v) => cambiarIncluye(s.key, v)}
                    onObligatorio={(v) => cambiarObligatorio(s.key, v)}
                    onCubre={(c) => cambiarCubre(s.key, c)}
                    onPonerCubre={(si) => ponerCubre(s.key, si)}
                    onUsarAlterna={() => usarAlterna(s.key)}
                    onGirar={() => girarSlot(s.key)}
                    onBuscar={() => buscarRecuadro(s.key)}
                    ocupado={!!slotOcupado}
                  />
                ))}
              </div>
            </div>
          )}

        </div>

        {/* Barra fija: el feedback (guardado OK / error) va ACÁ, siempre visible,
            al lado del botón — antes estaba al final del área que scrollea y en el
            editor quedaba fuera de vista. */}
        <div className="flex items-center gap-2 border-t border-ink-700 p-4">
          {draft && draft.lote ? (
            <>
              <span className="min-w-0 flex-1 text-[11px] leading-tight">
                {feedback
                  ? <span className={fbColor}>{feedback.text}</span>
                  : <span className="text-ink-500">Modelo {draft.lote} de la carpeta · todavía no se guarda nada en el catálogo</span>}
              </span>
              <button
                type="button"
                onClick={() => { setDraft(null); setFeedback(null); }}
                className="shrink-0 rounded border border-ink-700 px-3 py-1 text-xs text-ink-200 hover:bg-ink-800"
              >
                Volver sin cambios
              </button>
              <button
                type="button"
                onClick={aplicarItem}
                disabled={!!slotOcupado || slotsFilled === 0}
                className="shrink-0 rounded bg-accent-600 px-3 py-1 text-xs font-medium text-white hover:bg-accent-500 disabled:opacity-40"
              >
                Listo, volver a la lista
              </button>
            </>
          ) : lote ? (
            <>
              <span data-aviso="rotulos-carpeta" className={`min-w-0 flex-1 whitespace-pre-line text-[11px] leading-tight ${feedback ? fbColor : 'text-ink-500'}`}>
                {feedback ? feedback.text : (lote.fase === 'revision' ? 'Todavía no se guardó nada: revisá y tocá “Guardar”.' : '')}
              </span>
              <button
                type="button"
                onClick={descartarCarpeta}
                disabled={lote.fase === 'guardando'}
                className="shrink-0 rounded border border-ink-700 px-3 py-1 text-xs text-ink-200 hover:bg-ink-800 disabled:opacity-40"
              >
                {lote.fase === 'analizando' ? 'Cancelar' : 'Descartar carpeta'}
              </button>
              {lote.fase !== 'analizando' && (
                <button
                  type="button"
                  onClick={guardarCarpeta}
                  disabled={lote.fase !== 'revision' || busy}
                  className="shrink-0 rounded bg-accent-600 px-3 py-1 text-xs font-medium text-white hover:bg-accent-500 disabled:opacity-40"
                >
                  {lote.fase === 'guardando' ? 'Guardando…' : `Guardar ${lote.items.filter((i) => i.incluir).length} modelos`}
                </button>
              )}
            </>
          ) : draft ? (
            <>
              <span className="min-w-0 flex-1 text-[11px] leading-tight">
                {feedback
                  ? <span className={fbColor}>{feedback.text}</span>
                  : <span className="text-ink-500">{slotsFilled}/3 imágenes cargadas</span>}
              </span>
              <button
                type="button"
                onClick={() => setDraft(null)}
                disabled={busy}
                className="shrink-0 rounded border border-ink-700 px-3 py-1 text-xs text-ink-200 hover:bg-ink-800 disabled:opacity-40"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={saveModel}
                disabled={busy || slotsFilled === 0}
                className="shrink-0 rounded bg-accent-600 px-3 py-1 text-xs font-medium text-white hover:bg-accent-500 disabled:opacity-40"
              >
                {busy ? 'Guardando…' : (draft.id ? 'Guardar cambios' : 'Guardar modelo')}
              </button>
            </>
          ) : (
            <>
              {feedback && <span data-aviso="rotulos-resultado" className={`max-h-44 min-w-0 flex-1 overflow-y-auto whitespace-pre-line text-[11px] leading-tight ${fbColor}`}>{feedback.text}</span>}
              <button
                type="button"
                onClick={handleClose}
                className="ml-auto shrink-0 rounded border border-ink-700 px-3 py-1 text-xs text-ink-200 hover:bg-ink-800"
              >
                Cerrar
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
