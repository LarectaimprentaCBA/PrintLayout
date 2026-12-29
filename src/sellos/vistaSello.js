// Para mostrar un sello en pantalla TAL CUAL sale en el PDF: los mismos trazos. Sin React.
import { APARATOS, armarSello, enMayusculas } from './armadoSello.js';
import { trazosDelSello } from './pdfSello.js';

const n = (v) => String(Math.round(v * 1000) / 1000);
export const mm = (v, dec = 1) => (Math.round(v * 10 ** dec) / 10 ** dec).toFixed(dec).replace('.', ',');

/** Trazos (mm) → lo que necesita un <path> de SVG. */
export function caminos(trazos) {
  return trazos.map((t) => ({
    d: t.pasos.map((p) => p[0] + p.slice(1).map(n).join(' ')).join(''),
    ...(t.pinta === 'linea'
      ? { fill: 'none', stroke: '#000', strokeWidth: t.grosor_mm, strokeLinecap: ['butt', 'round', 'square'][t.punta], strokeLinejoin: ['miter', 'round', 'bevel'][t.union], strokeMiterlimit: t.inglete }
      : { fill: '#000', fillRule: t.regla }),
  }));
}

const NO_ENTRA = {
  ancho: 'no entra a lo ancho', alto: 'no entra a lo alto', dibujo: 'no entra con ese dibujo',
};

/**
 * Un sugerido con un nombre de prueba, armado con las reglas.
 * → { ok:true, ancho, alto, caminos, detalle } | { ok:false, ancho, alto, motivo }
 * `tipografia` = lo de abrirTipografia; `dibujo` = lo de leerDibujoSvg (o null).
 */
export function vistaDeSugerido({ sugerido, nombre, tipografia, dibujo, medidas }) {
  const a = APARATOS[sugerido.aparato];
  const [ancho, alto] = sugerido.orientacion === 'vertical' ? [a.alto, a.ancho] : [a.ancho, a.alto];
  const base = { ancho, alto };
  if (!tipografia) return { ok: false, ...base, motivo: 'falta la tipografía' };
  if (sugerido.dibujo_id && !dibujo) return { ok: false, ...base, motivo: 'falta el dibujo' };
  const datos = (sugerido.datos || []).filter((d) => String(d.texto || '').trim());
  const r = armarSello({
    aparato: sugerido.aparato, orientacion: sugerido.orientacion, nombre: sugerido.mayusculas ? enMayusculas(nombre) : nombre,
    datos, dibujo: dibujo ? medidas : null, tipografia: tipografia.metricas,
  });
  if (!r.entra) {
    const motivo = r.motivo === 'sin_nombre' ? 'escribí un nombre de prueba'
      : r.motivo === 'letra_que_falta' ? `la tipografía no tiene ${r.faltan.join(' ')}`
        : `${NO_ENTRA[r.falla] || 'no entra'} con letra de 8 pt`;
    return { ok: false, ...base, motivo };
  }
  const nombres = r.renglones.filter((x) => x.tipo === 'nombre'); const dato = r.renglones.find((x) => x.tipo === 'dato');
  const detalle = [
    `Nombre: ${mm(nombres[0].cuerpo_pt)} pt${nombres.length > 1 ? `, en ${nombres.length} renglones` : ''}`,
    dato ? `Datos: ${mm(dato.cuerpo_pt)} pt` : '',
    r.dibujo ? `Dibujo: ${mm(r.dibujo.ancho)} × ${mm(r.dibujo.alto)} mm` : '',
  ].filter(Boolean).join(' · ');
  return { ok: true, ...base, caminos: caminos(trazosDelSello({ armado: r, tipografia, dibujo })), detalle };
}

/** En qué tamaños puede quedar un dibujo: lo más grande en cada aparato (horizontal) y el mínimo. */
export function tamanosDelDibujo({ ancho, alto }, metricas, minimoMm = 7) {
  const out = ['901', '910'].map((aparato) => {
    const r = armarSello({ aparato, orientacion: 'horizontal', nombre: 'Ana', datos: [], dibujo: { ancho, alto }, tipografia: metricas });
    return r.entra && r.dibujo ? { nombre: `En el ${aparato}, con un nombre corto`, ancho: r.dibujo.ancho, alto: r.dibujo.alto } : null;
  }).filter(Boolean);
  const e = minimoMm / Math.max(ancho, alto);
  return [...out, { nombre: 'Lo más chico que puede quedar', ancho: ancho * e, alto: alto * e }];
}

const LETRAS = 'ABCDEFGHIJKLMNÑOPQRSTUVWXYZabcdefghijklmnñopqrstuvwxyzáéíóúüÁÉÍÓÚÜ0123456789°.,-\'';
/** Letras de uso común que la tipografía no trae (el sello que las lleve no se puede armar). */
export const letrasQueFaltan = (metricas) => [...LETRAS].filter((c) => !metricas.glifo(c.codePointAt(0)));

/** "Comic Neue" + "Bold" → "Comic Neue negrita". */
export function nombreDeTipografia(font, alternativa) {
  const familia = String(font?.familyName || alternativa || '').trim();
  const estilo = String(font?.subfamilyName || '').replace(/bold/i, 'negrita').replace(/italic|oblique/i, 'cursiva').replace(/regular|normal/i, '').replace(/\s+/g, ' ').trim();
  return [familia, estilo].filter(Boolean).join(' ') || 'Tipografía';
}
