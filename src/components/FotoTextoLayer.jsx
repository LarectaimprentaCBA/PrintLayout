import { useEffect, useState } from 'react';
import { cutsForPage } from '../lib/templates.js';
import { trazosDeHoja, COLOR_TEXTO_FOTO } from '../lib/fotoTexto.js';

// Texto debajo de cada foto (Polaroid de un pedido web), solo para verlo: son los
// MISMOS trazos que salen en el PDF. Si no se puede dibujar se dice en la hoja
// (al imprimir o exportar, el PDF tampoco sale).
export default function FotoTextoLayer({ template, cells, assignments, imageMap, pageOffset, pageIdx, face }) {
  const [estado, setEstado] = useState({ trazos: [], error: null });
  const dorso = template.doubleSided && face === 'back';
  useEffect(() => {
    if (dorso) { setEstado({ trazos: [], error: null }); return undefined; }
    let vivo = true;
    trazosDeHoja({ template, cells, cortes: cutsForPage(template, pageIdx), assignments, offset: pageOffset, imageMap })
      .then((trazos) => { if (vivo) setEstado({ trazos, error: null }); })
      .catch((err) => { if (vivo) setEstado({ trazos: [], error: err.message }); });
    return () => { vivo = false; };
    // `cells` se recalcula en cada dibujo, pero sale de la plantilla y la hoja.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template, assignments, imageMap, pageOffset, pageIdx, dorso]);

  return (
    <>
      <svg
        viewBox={`0 0 ${template.pageWidthMm} ${template.pageHeightMm}`}
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
        style={{ zIndex: 6 }}
        data-capa="texto-foto"
      >
        {estado.trazos.map((t) => <path key={t.i} d={t.d} fill={COLOR_TEXTO_FOTO} />)}
      </svg>
      {estado.error && (
        <div className="absolute left-2 top-2 rounded bg-red-600 px-2 py-1 text-xs text-white" style={{ zIndex: 7 }}>
          No se puede dibujar el texto de las fotos: {estado.error}
        </div>
      )}
    </>
  );
}
