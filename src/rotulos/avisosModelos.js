// Avisos de la pantalla de modelos de rótulos que cuidan a la web y a los
// pedidos que todavía no se armaron (orden del 29/12/2026, punto 2). Sin React,
// para poder probarlo con node. La pantalla (RotulosManagerModal.jsx) solo
// muestra estos textos y pide la confirmación.

// "Cargar carpeta": la casilla de borrar del catálogo los modelos de antes que no
// vienen en la carpeta arranca SIN tildar. Borrarlos de la PC los deja activos en
// la web hasta la próxima publicación: que sea una decisión, no el descuido.
export const BORRAR_LOS_DEMAS_POR_DEFECTO = false;

const TOPE_LISTA = 12;
const cuantos = (c, uno, varios) => `${c} ${c === 1 ? uno : varios}`;

function lista(pedidos, nombreDe) {
  const lineas = pedidos.slice(0, TOPE_LISTA).map((p) => {
    const quien = p.nombre ? ` «${p.nombre}»` : '';
    return `• ${p.etiqueta}${quien} — modelo «${nombreDe.get(String(p.modeloId)) || p.modeloId}»`;
  });
  if (pedidos.length > TOPE_LISTA) lineas.push(`• … y ${pedidos.length - TOPE_LISTA} más`);
  return lineas;
}

// Antes de BORRAR o REEMPLAZAR modelos: ¿hay pedidos de la web sin armar que los
// usan? Devuelve el texto para pedir la confirmación, o '' si no hay nada que
// avisar.
//   chequeo    = lo que devuelve api.pedidosSinArmar(ids):
//                { ok, sinWeb, pedidos: [{ modeloId, etiqueta, nombre }], error }
//   borrar     = [{ id, nombre }] modelos que se van del catálogo
//   reemplazar = [{ id, nombre }] modelos que siguen, con dibujo o recuadro nuevo
export function avisoPedidosSinArmar({ chequeo, borrar = [], reemplazar = [] }) {
  const total = borrar.length + reemplazar.length;
  if (total === 0 || !chequeo || chequeo.sinWeb) return '';
  if (!chequeo.ok) {
    return `No se pudo comprobar si hay pedidos de la web sin armar que usen ${total === 1 ? 'este modelo' : 'estos modelos'} (${chequeo.error || 'sin respuesta'}). Si había alguno y seguís, puede salir distinto o no poder armarse.`;
  }
  const nombreDe = new Map([...borrar, ...reemplazar].map((m) => [String(m.id), m.nombre]));
  const idsBorrar = new Set(borrar.map((m) => String(m.id)));
  const idsReemplazar = new Set(reemplazar.map((m) => String(m.id)));
  const pedidos = chequeo.pedidos || [];
  const deBorrar = pedidos.filter((p) => idsBorrar.has(String(p.modeloId)));
  const deReemplazar = pedidos.filter((p) => idsReemplazar.has(String(p.modeloId)) && !idsBorrar.has(String(p.modeloId)));
  const partes = [];
  if (deBorrar.length) {
    partes.push([
      `Hay ${cuantos(deBorrar.length, 'pedido', 'pedidos')} de la web SIN ARMAR con ${idsBorrar.size === 1 ? 'el modelo' : 'modelos'} que vas a borrar:`,
      ...lista(deBorrar, nombreDe),
      deBorrar.length === 1 ? 'Si seguís, ese pedido no se va a poder armar.' : 'Si seguís, esos pedidos no se van a poder armar.',
    ].join('\n'));
  }
  if (deReemplazar.length) {
    partes.push([
      `Hay ${cuantos(deReemplazar.length, 'pedido', 'pedidos')} de la web SIN ARMAR con ${idsReemplazar.size === 1 ? 'el modelo' : 'modelos'} que vas a cambiar:`,
      ...lista(deReemplazar, nombreDe),
      deReemplazar.length === 1 ? 'Si seguís, ese pedido se arma con lo nuevo (dibujo y recuadro).' : 'Si seguís, esos pedidos se arman con lo nuevo (dibujo y recuadro).',
    ].join('\n'));
  }
  return partes.join('\n\n');
}

// Antes de PUBLICAR: los modelos que la web tiene activos y esta PC no tiene.
//   comparar = lo que devuelve api.webComparar(): { seApagan: [{ id, nombre }] }
// → null si no hay ninguno, o { ids, nombres, titulo, detalle, boton }.
export function avisoSeApagan(comparar) {
  const lista2 = (comparar?.seApagan || []).filter((x) => x && x.id);
  if (lista2.length === 0) return null;
  const uno = lista2.length === 1;
  return {
    ids: lista2.map((x) => String(x.id)),
    nombres: lista2.map((x) => String(x.nombre || x.id)),
    titulo: uno
      ? 'Hay 1 modelo activo en la web que ya no está en el catálogo de esta PC. Al publicar SE APAGA EN LA WEB:'
      : `Hay ${lista2.length} modelos activos en la web que ya no están en el catálogo de esta PC. Al publicar SE APAGAN EN LA WEB:`,
    detalle: uno
      ? 'El cliente deja de verlo y ya no lo puede pedir. No se borra nada: si lo volvés a cargar y publicás, se prende de nuevo.'
      : 'El cliente deja de verlos y ya no los puede pedir. No se borra nada: si los volvés a cargar y publicás, se prenden de nuevo.',
    boton: uno ? 'Publicar y apagar ese modelo' : `Publicar y apagar esos ${lista2.length}`,
  };
}
