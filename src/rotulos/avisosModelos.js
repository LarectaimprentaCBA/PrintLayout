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
//
// Agregado del 29/12 (B): apagar muchos de una no puede ser un clic.
//   · siempre está la opción "Publicar sin apagar" (sube lo de esta PC y deja
//     esos modelos como están en la web);
//   · si son MUCHOS (`comparar.muchos`: más de 5, o más de la cuarta parte de
//     los activos), el botón de apagar pide una confirmación aparte que nombra
//     la cantidad (`confirmar`), y el cartel lo advierte (`alerta`).
export function avisoSeApagan(comparar) {
  const lista2 = (comparar?.seApagan || []).filter((x) => x && x.id);
  if (lista2.length === 0) return null;
  const uno = lista2.length === 1;
  const n = lista2.length;
  const activos = Number(comparar?.activosEnLaWeb) || 0;
  const muchos = !!comparar?.muchos;
  const deCuantos = activos > 0
    ? (uno ? `1 de los ${activos} modelos que la web tiene activos` : `${n} de los ${activos} modelos que la web tiene activos`)
    : (uno ? '1 modelo' : `${n} modelos`);
  return {
    sinApagar: 'Publicar sin apagar',
    detalleSinApagar: uno
      ? '«Publicar sin apagar» sube lo de esta PC y deja ese modelo como está en la web.'
      : '«Publicar sin apagar» sube lo de esta PC y deja esos modelos como están en la web.',
    muchos,
    alerta: muchos
      ? `${uno ? 'Es' : 'Son'} ${deCuantos}. Si a esta PC le falta parte del catálogo, NO ${uno ? 'lo' : 'los'} apagues: usá «Publicar sin apagar».`
      : '',
    confirmar: muchos
      ? [
        `Vas a APAGAR en la web ${deCuantos}.`,
        `Los clientes dejan de ${uno ? 'verlo' : 'verlos'} y no ${uno ? 'lo' : 'los'} pueden pedir hasta que se ${uno ? 'publique' : 'publiquen'} de nuevo desde una PC que ${uno ? 'lo' : 'los'} tenga.`,
        `¿Apagar ${uno ? 'ese modelo' : `los ${n}`}?`,
      ].join('\n\n')
      : '',
    ids: lista2.map((x) => String(x.id)),
    nombres: lista2.map((x) => String(x.nombre || x.id)),
    titulo: uno
      ? 'Hay 1 modelo activo en la web que ya no está en el catálogo de esta PC. Al publicar SE APAGA EN LA WEB:'
      : `Hay ${lista2.length} modelos activos en la web que ya no están en el catálogo de esta PC. Al publicar SE APAGAN EN LA WEB:`,
    detalle: uno
      ? 'El cliente deja de verlo y ya no lo puede pedir. En la web no se borra nada: se prende de nuevo si volvés a un respaldo que lo tenga y publicás. Si lo cargás otra vez entra como un modelo nuevo, y los pedidos sin armar que habían elegido este siguen sin poder armarse.'
      : 'El cliente deja de verlos y ya no los puede pedir. En la web no se borra nada: se prenden de nuevo si volvés a un respaldo que los tenga y publicás. Si los cargás otra vez entran como modelos nuevos, y los pedidos sin armar que habían elegido estos siguen sin poder armarse.',
    boton: uno ? 'Publicar y apagar ese modelo' : `Publicar y apagar esos ${lista2.length}`,
  };
}

// Una tipografía que se vuelve a cargar entra con otro identificador: los pedidos que
// guardaron el de antes no la encuentran.
const SI_VUELVE = 'En la web no se borra el archivo. Si después la volvés a cargar en la PC, entra como una letra nueva: sirve para los pedidos que lleguen desde entonces, pero los pedidos sin armar que ya la habían elegido siguen sin poder armarse.';
const SI_VUELVEN = 'En la web no se borran los archivos. Si después las volvés a cargar en la PC, entran como letras nuevas: sirven para los pedidos que lleguen desde entonces, pero los pedidos sin armar que ya las habían elegido siguen sin poder armarse.';

// La lista de modelos o de tipografías de esta PC estaba dañada y se leyó la copia
// anterior: puede faltarle lo último. No se ofrece apagar nada de eso. '' si está sana.
//   comparar.listasDeCopia = ['modelos', 'tipografías']
export function avisoListaDeCopia(comparar) {
  const l = comparar?.listasDeCopia || [];
  if (!l.length) return '';
  return `No se publicó nada: la lista de ${l.join(' y la de ')} está dañada y se está viendo la copia anterior. Primero revisala y confirmala en el cartel rojo de arriba, o volvé a un respaldo.`;
}
// El cartel rojo de la ventana, mientras nadie la revise.
export function cartelListaDeCopia(deCopia) {
  const l = deCopia || [];
  if (!l.length) return '';
  const una = l.length === 1;
  return `${una ? `La lista de ${l[0]} está dañada` : `Las listas de ${l.join(' y ')} están dañadas`} y se ve la copia anterior: puede faltar lo último que se cambió. Hasta que la revises no se puede cambiar ni publicar. Si está bien, confirmala; si no, volvé a un respaldo.`;
}

// Lo mismo con las TIPOGRAFÍAS que la web ofrece y esta PC ya no tiene.
//   comparar = { fuentesSeApagan: [{ id, nombre }], fuentesActivas, fuentesMuchas }
export function avisoFuentesSeApagan(comparar) {
  const lista2 = (comparar?.fuentesSeApagan || []).filter((x) => x && x.id);
  if (lista2.length === 0) return null;
  const uno = lista2.length === 1;
  const activas = Number(comparar?.fuentesActivas) || 0;
  const cuantas = `${lista2.length}${activas > 0 ? ` de las ${activas}` : ''} ${uno && !activas ? 'tipografía' : 'tipografías'}${activas > 0 ? ' que la web ofrece' : ''}`;
  return {
    ids: lista2.map((x) => String(x.id)),
    nombres: lista2.map((x) => String(x.nombre || x.id)),
    muchos: !!comparar?.fuentesMuchas,
    cuantas,
    titulo: uno
      ? 'La web ofrece 1 tipografía que ya no está en esta PC. Al publicar SE APAGA EN LA WEB:'
      : `La web ofrece ${lista2.length} tipografías que ya no están en esta PC. Al publicar SE APAGAN EN LA WEB:`,
    detalle: uno
      ? `El cliente deja de verla y ya no la puede elegir. ${SI_VUELVE}`
      : `El cliente deja de verlas y ya no las puede elegir. ${SI_VUELVEN}`,
  };
}

// El cartel de antes de publicar, con los modelos y las tipografías juntos.
// → null, o { ids, nombres, titulo, detalle (modelos; vacío si no hay), fuentes, ... }
export function cartelDePublicar(comparar) {
  const modelos = avisoSeApagan(comparar);
  const fuentes = avisoFuentesSeApagan(comparar);
  if (!fuentes) return modelos;
  const n = (modelos?.ids.length || 0) + fuentes.ids.length;
  const muchos = !!modelos?.muchos || fuentes.muchos;
  const alertaFuentes = fuentes.muchos
    ? `${fuentes.ids.length === 1 ? 'Es' : 'Son'} ${fuentes.cuantas}. Si a esta PC le faltan letras, NO ${fuentes.ids.length === 1 ? 'la' : 'las'} apagues: usá «Publicar sin apagar».`
    : '';
  return {
    ids: [], nombres: [], titulo: '', detalle: '',
    ...(modelos || {}),
    fuentes,
    muchos,
    alerta: [modelos?.alerta, alertaFuentes].filter(Boolean).join(' '),
    sinApagar: 'Publicar sin apagar',
    detalleSinApagar: '«Publicar sin apagar» sube lo de esta PC y deja eso como está en la web.',
    confirmar: muchos
      ? [
        `Vas a APAGAR en la web: ${[modelos && `${modelos.ids.length} ${modelos.ids.length === 1 ? 'modelo' : 'modelos'} (${modelos.nombres.join(', ')})`, `${fuentes.cuantas} (${fuentes.nombres.join(', ')})`].filter(Boolean).join(' y ')}.`,
        'Los clientes no lo van a poder pedir hasta que se publique de nuevo desde una PC que lo tenga.',
        '¿Apagar?',
      ].join('\n\n')
      : '',
    boton: modelos ? `Publicar y apagar todo eso (${n})` : (n === 1 ? 'Publicar y apagar esa tipografía' : `Publicar y apagar esas ${n}`),
  };
}

// Antes de BORRAR una tipografía de esta PC.
//   enWeb = lo que devuelve api.fontEnLaWeb(id): { ok, sinWeb, publicada, otras, pedidos, error }
// → { pregunta, ofrecer: texto de la segunda pregunta ('' = no hay nada que apagar), nota }
export function avisoBorrarFuente(familia, enWeb) {
  const base = `¿Eliminar la tipografía «${familia}» de esta PC?`;
  if (!enWeb || enWeb.sinWeb) return { pregunta: base, ofrecer: '', nota: '' };
  if (!enWeb.ok) {
    return { pregunta: `${base}\n\nNo se pudo comprobar si la web la ofrece (${enWeb.error || 'sin respuesta'}). Si está publicada, los clientes la siguen pudiendo elegir hasta que toques «Publicar a la web» y confirmes que se apague.`, ofrecer: '', nota: '' };
  }
  const pedidos = enWeb.pedidos || [];
  const dePedidos = pedidos.length ? [
    `Hay ${cuantos(pedidos.length, 'pedido', 'pedidos')} de la web SIN ARMAR con esta letra:`,
    ...pedidos.slice(0, TOPE_LISTA).map((p) => `• ${p.etiqueta}${p.nombre ? ` «${p.nombre}»` : ''}`),
    ...(pedidos.length > TOPE_LISTA ? [`• … y ${pedidos.length - TOPE_LISTA} más`] : []),
    pedidos.length === 1 ? 'Si seguís, ese pedido no se va a poder armar.' : 'Si seguís, esos pedidos no se van a poder armar.',
  ].join('\n') : '';
  const unir = (...xs) => xs.filter(Boolean).join('\n\n');
  if (!enWeb.publicada) return { pregunta: unir(base, dePedidos), ofrecer: '', nota: '' };
  if (!(enWeb.otras > 0)) {
    return {
      pregunta: unir(base, 'OJO: es la ÚNICA tipografía que la web ofrece, así que no se puede apagar. Los clientes la van a seguir eligiendo y esos pedidos no se van a poder armar en esta PC. Antes de borrarla, cargá otra y publicá.', dePedidos),
      ofrecer: '',
      nota: `«${familia}» sigue ACTIVA en la web: es la única que tiene. Cargá otra tipografía y tocá «Publicar a la web».`,
    };
  }
  return {
    pregunta: unir(base, 'OJO: está publicada, los clientes la pueden elegir en la web. Si la borrás, después te pregunto si también la apago ahí.', dePedidos),
    ofrecer: `¿Apagar también «${familia}» en la web?\n\nEl cliente deja de verla. ${SI_VUELVE}\n\nSi la dejás prendida, los pedidos que la elijan no se van a poder armar en esta PC.`,
    nota: `«${familia}» sigue ACTIVA en la web: los pedidos que la elijan no se van a poder armar en esta PC. Se apaga al «Publicar a la web».`,
  };
}

// Lo que hace el botón "Publicar y apagar" del cartel. Si son muchos, antes
// pregunta aparte (`preguntar(texto)` → sí/no; en la pantalla es window.confirm).
// → { publicar: false } | { publicar: true, apagar: [ids], confirmaMuchos, apagarFuentes? }
export function decidirApagar(cartel, preguntar) {
  const fuentes = cartel?.fuentes?.ids || [];
  if (!cartel || !Array.isArray(cartel.ids) || cartel.ids.length + fuentes.length === 0) return { publicar: false };
  if (cartel.muchos && !preguntar(cartel.confirmar)) return { publicar: false };
  return { publicar: true, apagar: cartel.ids, confirmaMuchos: !!cartel.muchos, ...(fuentes.length ? { apagarFuentes: fuentes } : {}) };
}
