import { cubreSugerido } from './placa.js';

// Poner (o volver a poner) la imagen de un tamaño en el editor de un modelo, sin perder
// lo que ese tamaño ya tenía: el recuadro acomodado a mano, la marca "el arte ya trae el
// recuadro" y "Fondo obligatorio". Sin React ni lienzo.

const NOMBRE = { grande: 'grande', intermedio: 'mediano', chico: 'chico' };
const TOLERANCIA = 0.02; // 2 %: la misma imagen guardada en otra medida

// Lo que queda de un tamaño cuyo archivo de imagen no se puede leer.
export function tamanoSinImagen(s, { incluye, obligatorio, cubre = null, cajaPorDefecto }) {
  return {
    wPx: s.wPx || null, hPx: s.hPx || null, ext: s.ext || 'png',
    textBox: s.textBox || cajaPorDefecto, incluye: !!incluye, obligatorio: !!obligatorio,
    ...(cubre ? { cubre } : {}),
    deteccion: s.deteccion || null,
    guardado: s.textBox ? { textBox: s.textBox, incluye: !!incluye, wPx: s.wPx || null, hPx: s.hPx || null } : null,
  };
}

// ¿Tienen la misma proporción? null = no se sabe (de una falta la medida)
export function mismaProporcion(a, b) {
  if (!(a?.wPx > 0) || !(a?.hPx > 0) || !(b?.wPx > 0) || !(b?.hPx > 0)) return null;
  return Math.abs((a.wPx / a.hPx) / (b.wPx / b.hPx) - 1) <= TOLERANCIA;
}

// El tamaño con la imagen nueva. `p` = prepararArte · `original` = { dataUrl, ext }
// `previo` = lo que ese tamaño tenía (o null)
export function slotDeArte(p, original, previo) {
  const incluye = typeof previo?.incluye === 'boolean' ? previo.incluye : false;
  return {
    dataUrl: p.dataUrl,
    ext: p.ext,
    wPx: p.wPx,
    hPx: p.hPx,
    textBox: previo?.textBox || p.textBox,
    incluye,
    cubre: null,
    cubreSug: cubreSugerido(p.placa), // el fondo que tapa la franja de ESTE dibujo (§16.6)
    thumb: p.thumb,
    tipo: p.tipo,
    confianza: p.confianza,
    notas: p.notas,
    vertical: p.vertical,
    detectado: { textBox: p.textBox, incluye },
    fuente: { dataUrl: original.dataUrl, ext: original.ext, giro: p.giro },
  };
}

// Al elegir una imagen para `key`. `antes` = lo que ese tamaño tenía, o null.
// El recuadro y las marcas de antes se conservan SIEMPRE; si la proporción no es la
// misma se avisa, y el recuadro que encontró el programa queda a la vista para elegirlo.
// → { slot, aviso }
export function ponerImagen({ key, antes, p, original, nombreNuevo }) {
  const slot = { ...(antes || {}), ...slotDeArte(p, original, antes), alterna: null };
  // El fondo que tapaba la franja sigue sólo si el dibujo nuevo también la trae.
  let sinFranja = '';
  if (antes?.cubre) {
    slot.cubre = cubreSugerido(p.placaEn);
    if (!slot.cubre) {
      slot.incluye = false; slot.incluyeTocada = true;
      slot.detectado = { ...slot.detectado, incluye: false };
      sinFranja = `La imagen nueva del ${NOMBRE[key]} ya no trae pintada la franja blanca: saqué el fondo que la tapaba y destildé «el arte ya trae el recuadro». El recuadro lo dibuja el programa, como en los demás.`;
    }
  }
  // Se compara con la guardada, no con otra que se haya probado recién.
  const igual = antes?.guardado ? mismaProporcion(antes.guardado, p) : true;
  if (igual === true) return { slot, aviso: sinFranja };
  slot.alterna = { textBox: p.textBox, incluye: slot.incluye, nombre: nombreNuevo };
  const queda = ['el recuadro del nombre', antes.incluye && !sinFranja && '«el arte ya trae el recuadro»', antes.obligatorio && '«Fondo obligatorio»'].filter(Boolean);
  return {
    slot,
    aviso: `${sinFranja ? `${sinFranja} ` : ''}La imagen nueva del ${NOMBRE[key]} ${igual === null ? 'no se pudo comparar con la de antes' : 'no tiene la misma proporción que la de antes'}. Dejé ${queda.length > 1 ? `${queda.slice(0, -1).join(', ')} y ${queda[queda.length - 1]}` : queda[0]} como ${queda.length > 1 ? 'estaban' : 'estaba'}: fijate si siguen cayendo bien. En línea verde punteada está el lugar que encuentra el programa.`,
  };
}

// Al guardar: los tamaños que el modelo tiene y siguen sin su imagen.
// → { claves, pregunta } ('' si no hay ninguno). Aceptar = sacarlos; Cancelar = dejarlos.
export function preguntaPorLosSinImagen(draft) {
  const claves = Object.keys(NOMBRE).filter((k) => draft?.sinImagen?.[k] && !draft?.slots?.[k]);
  if (!claves.length) return { claves, pregunta: '' };
  const cuales = claves.map((k) => `al ${NOMBRE[k]}`).join(' y ');
  return {
    claves,
    pregunta: `A${cuales.slice(1)} ${claves.length === 1 ? 'le' : 'les'} sigue faltando la imagen.\n\n¿${claves.length === 1 ? 'Sacar ese tamaño' : 'Sacar esos tamaños'} del modelo?\n\nAceptar: se ${claves.length === 1 ? 'saca' : 'sacan'}, con su recuadro.\nCancelar: ${claves.length === 1 ? 'queda como está' : 'quedan como están'}, en «Para revisar», hasta que cargues la imagen.`,
  };
}
