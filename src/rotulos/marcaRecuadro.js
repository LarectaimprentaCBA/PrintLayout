// La marca "el arte ya trae el recuadro del nombre", POR TAMAÑO.
//
// Antes era una sola por modelo. Hay modelos donde un tamaño trae la placa
// pintada y otro no (el 34 mediano, el 47 grande): con una sola marca, en el
// tamaño sin placa el nombre quedaba escrito arriba del dibujo, sin recuadro.
//
//   model.sizes[k].arteIncluyeRecuadro   sí / no de ESE tamaño
//   model.arteIncluyeRecuadro            la del modelo: vale para el tamaño que
//                                        no tiene la suya (modelos de antes), y
//                                        es la que lee la web vieja.
//
// Sin React ni lienzo: lo usan la pantalla, el armado de la plancha y el PDF.

export const CLAVES_MARCA = ['grande', 'intermedio', 'chico'];

// ¿El arte de este tamaño ya trae el recuadro?
export function incluyeRecuadroDe(model, key) {
  const s = model?.sizes?.[key];
  return typeof s?.arteIncluyeRecuadro === 'boolean' ? s.arteIncluyeRecuadro : !!model?.arteIncluyeRecuadro;
}

// ¿El programa dibuja el recuadro en este tamaño? (noBox = "sin recuadro" de la plancha)
export function dibujaRecuadro(model, key, noBox = false) {
  return !incluyeRecuadroDe(model, key) && !noBox;
}

// "Fondo obligatorio" POR TAMAÑO (contrato §16.5): dibujos con una franja muy chica
// para el nombre, donde el recuadro del programa va SIEMPRE, aunque se elija "sin
// recuadro". El color sí se elige (blanco si no se dice).
//   model.sizes[k].recuadroObligatorio = true   (si no está, no)
// No puede estar junto con "el arte ya trae el recuadro": si aparecieran los dos,
// manda esa.
export function esObligatorio(model, key) {
  return model?.sizes?.[key]?.recuadroObligatorio === true && !incluyeRecuadroDe(model, key);
}

// Los marcados de un modelo, como van en la receta. → { grande?: true, ... } o null
export function obligatoriosDe(model) {
  return limpiarObligatorios(Object.fromEntries(CLAVES_MARCA.map((k) => [k, esObligatorio(model, k)])));
}

// Lo que trae una receta: solo los `true` de verdad. → { grande?: true, ... } o null
export function limpiarObligatorios(r) {
  const si = CLAVES_MARCA.filter((k) => r && typeof r === 'object' && r[k] === true);
  return si.length ? Object.fromEntries(si.map((k) => [k, true])) : null;
}

// Qué recuadro se dibuja en un tamaño. Manda la receta (`obligatorios`), no el
// catálogo de hoy: un pedido viejo no cambia si después se marca el modelo.
// → { drawBox, boxColor }
export function recuadroQueVa(model, key, { noBox = false, boxColor, obligatorios = null } = {}) {
  if (obligatorios?.[key] === true) return { drawBox: true, boxColor: boxColor || '#ffffff' };
  return { drawBox: dibujaRecuadro(model, key, noBox), boxColor };
}

// La marca del modelo entero a partir de las de sus tamaños: sí cuando la
// mayoría de los tamaños que tiene trae el recuadro. `marcas` = { grande: bool, ... }
// (los tamaños que el modelo no tiene, ausentes o null).
export function marcaDelModelo(marcas) {
  const vistas = CLAVES_MARCA.map((k) => marcas?.[k]).filter((v) => typeof v === 'boolean');
  if (vistas.length === 0) return false;
  return vistas.filter(Boolean).length * 2 > vistas.length;
}

// La marca que pone SOLO el programa a partir de lo que encontró el buscador en
// cada tamaño. `tipos` = { grande: 'recuadro' | 'libre' | 'suave' | 'nada', ... }
// (solo los tamaños que hay). → { <tamaño>: sí/no }
//
// "Sí" en un tamaño = ahí se encontró la placa pintada Y la mayoría de los
// tamaños del modelo la trae. Entonces:
//   - el tamaño donde no se encontró placa NO hereda el "sí" de los otros
//     (ahí el recuadro lo dibuja el programa);
//   - una placa encontrada en un solo tamaño no apaga el recuadro del programa
//     (la detección en un tamaño suelto no es firme, y un nombre sin recuadro
//     es peor que un recuadro de más). Eso lo tilda el operador si corresponde.
export function marcasSegunBuscador(tipos) {
  const claves = CLAVES_MARCA.filter((k) => tipos?.[k]);
  const conPlaca = claves.filter((k) => tipos[k] === 'recuadro');
  const mayoria = conPlaca.length * 2 > claves.length;
  return Object.fromEntries(claves.map((k) => [k, mayoria && tipos[k] === 'recuadro']));
}

// En el editor de un modelo, después de subir (o girar) la imagen de `sizeKey`:
// la marca de cada tamaño que el operador todavía no tocó.
//   slots = { <tamaño>: { tipo, incluye, incluyeTocada?, detectado: { textBox, incluye } } }
//           (ya con la imagen nueva puesta)
//   modeloNuevo: todavía no está en el catálogo ni viene de "Cargar carpeta"
//   yaEstaba:    ese tamaño ya tenía imagen (se le está cambiando el dibujo)
//
//   · modelo nuevo: se vuelven a poner todas con marcasSegunBuscador, menos las
//     que el operador tildó o destildó a mano;
//   · modelo que ya existe (o uno de la carpeta): el tamaño que ya estaba conserva
//     su marca; uno que se agrega queda en "sí" solo si ahí se encontró la placa
//     y la mayoría de los otros tamaños dice "sí".
// `detectado.incluye` queda con la marca que puso el programa: sirve para saber
// después si el operador cambió algo a mano.
export function marcasAlSubir(slots, sizeKey, { modeloNuevo = false, yaEstaba = false } = {}) {
  const hay = CLAVES_MARCA.filter((k) => slots?.[k]);
  const out = { ...(slots || {}) };
  if (modeloNuevo) {
    const marcas = marcasSegunBuscador(Object.fromEntries(hay.map((k) => [k, slots[k].tipo || 'nada'])));
    for (const k of hay) {
      const s = slots[k];
      out[k] = { ...s, incluye: s.incluyeTocada ? !!s.incluye : marcas[k], detectado: { ...(s.detectado || {}), incluye: marcas[k] } };
    }
    return out;
  }
  const s = slots?.[sizeKey];
  if (!s || yaEstaba || s.obligatorio) return out;
  const otros = hay.filter((k) => k !== sizeKey);
  const losOtros = otros.length === 0 || marcaDelModelo(Object.fromEntries(otros.map((k) => [k, !!slots[k].incluye])));
  const sola = s.tipo === 'recuadro' && losOtros;
  out[sizeKey] = { ...s, incluye: sola, detectado: { ...(s.detectado || {}), incluye: sola } };
  return out;
}

// Para decirlo en pantalla: en qué tamaños (de los que tiene) el arte trae el
// recuadro. → { todos, ninguno, si: [keys], no: [keys] }
export function repartoDeMarca(model, keys = CLAVES_MARCA) {
  const tiene = keys.filter((k) => model?.sizes?.[k]);
  const si = tiene.filter((k) => incluyeRecuadroDe(model, k));
  const no = tiene.filter((k) => !incluyeRecuadroDe(model, k));
  return { todos: tiene.length > 0 && no.length === 0, ninguno: si.length === 0, si, no };
}
