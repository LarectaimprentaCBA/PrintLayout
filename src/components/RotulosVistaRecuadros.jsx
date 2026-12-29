import { SANGRADO_MM, TAMANOS } from '../rotulos/detectarRecuadro.js';

// El arte de UN tamaño de rótulo con uno o más recuadros del nombre dibujados
// encima (y la línea de corte). Lo usan "Cargar carpeta", "Para revisar" y
// "Traer recuadros de un respaldo": donde hay dos recuadros para elegir, el
// elegido va lleno y el otro en línea punteada.
//   cajas: [{ caja:{x,y,w,h,rotation}, color:'azul'|'verde'|'ambar', elegida?, rol? }]
//   vacio: texto a mostrar en lugar del arte (tamaño que no está)

const TONO = {
  azul: { linea: 'border-accent-500', fondo: 'bg-accent-500/20' },
  verde: { linea: 'border-emerald-400', fondo: 'bg-emerald-400/25' },
  ambar: { linea: 'border-amber-400', fondo: 'bg-amber-400/25' },
};

export default function RotulosVistaRecuadros({ tamKey, ancho, imagen, cajas = [], vacio = null, onClick, title }) {
  const t = TAMANOS[tamKey];
  const totalW = t.cutW + 2 * SANGRADO_MM;
  const totalH = t.cutH + 2 * SANGRADO_MM;
  const alto = (ancho * totalH) / totalW;
  const pct = (n, total) => `${(n / total) * 100}%`;
  if (vacio) {
    return (
      <div
        className="flex items-center justify-center rounded border border-dashed border-ink-700 px-1 text-center text-[10px] leading-tight text-ink-500"
        style={{ width: `${ancho}px`, height: `${alto}px` }}
      >
        {vacio}
      </div>
    );
  }
  return (
    <div
      onClick={onClick}
      title={title}
      className={`relative shrink-0 overflow-hidden rounded bg-white ${onClick ? 'cursor-pointer' : ''}`}
      style={{ width: `${ancho}px`, height: `${alto}px` }}
    >
      {imagen && <img src={imagen} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" />}
      {/* corte */}
      <div
        className="pointer-events-none absolute border border-red-500/70"
        style={{ left: pct(SANGRADO_MM, totalW), top: pct(SANGRADO_MM, totalH), right: pct(SANGRADO_MM, totalW), bottom: pct(SANGRADO_MM, totalH), borderRadius: `${(t.radius / totalW) * ancho}px` }}
      />
      {/* recuadros del nombre: el que no está elegido va abajo y punteado */}
      {[...cajas].filter((c) => c?.caja).sort((a, b) => (a.elegida === false ? 0 : 1) - (b.elegida === false ? 0 : 1)).map((c) => {
        const tono = TONO[c.color] || TONO.azul;
        const b = c.caja;
        return (
          <div
            key={c.rol || 'unico'}
            data-recuadro={tamKey}
            data-rol={c.rol || 'unico'}
            data-elegida={c.elegida === false ? 'no' : 'si'}
            className={`pointer-events-none absolute border-2 ${tono.linea} ${c.elegida === false ? 'border-dashed' : tono.fondo}`}
            style={{
              left: pct(SANGRADO_MM + b.x, totalW),
              top: pct(SANGRADO_MM + b.y, totalH),
              width: pct(b.w, totalW),
              height: pct(b.h, totalH),
              transform: `rotate(${b.rotation || 0}deg)`,
              transformOrigin: 'center',
            }}
          />
        );
      })}
    </div>
  );
}
