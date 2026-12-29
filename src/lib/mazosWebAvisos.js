// Los mensajes de la ventana "Mazos publicados en la web".
//
// Son DOS, separados, porque se borran en momentos distintos:
//   error   = lo de la lista y de editar / ocultar / borrar un mazo. Se limpia
//             cada vez que se vuelve a cargar la lista.
//   arreglo = el resultado de "Arreglar ahora" ({ error, aviso }). Queda en
//             pantalla hasta que se cierre (el mensaje o la ventana) o se vuelva
//             a intentar. Recargar la lista NO lo borra.
//
// (Antes había uno solo: "Arreglar ahora" ponía el error y, acto seguido, la
// recarga de la lista lo borraba. El operador no llegaba a leerlo.)
//
// Sin React, para poder probarlo con node. La ventana lo usa con useReducer.

export const AVISOS_VACIOS = { error: '', arreglo: null };

// Pasa a palabras lo que devolvió "Arreglar ahora" (busca2:renovar-cache).
// → { error, aviso } o null si no hay nada para decir.
export function resultadoDeArreglar(res) {
  if (!res?.ok) return { error: res?.error || 'No se pudo arreglar.', aviso: '' };
  const fallas = [
    ...(res.errores || []).map((e) => `${e.nombre}: ${e.error}`),
    ...(res.sinCacheLargo || []).map((e) => `${e.archivo}: la web la devuelve sin caché largo (${e.cacheControl})`),
  ];
  const partes = [];
  if (fallas.length) partes.push(`No quedó todo arreglado:\n• ${fallas.join('\n• ')}`);
  if (res.aviso) partes.push(res.aviso); // la limpieza de imágenes viejas no pudo terminar
  let aviso = '';
  if (res.renovadas > 0 && !(res.sinCacheLargo || []).length) {
    aviso = `Listo: ${res.renovadas === 1 ? '1 imagen quedó' : `${res.renovadas} imágenes quedaron`} con caché de un año.`;
    if (res.archivosEnEspera > 0) aviso += ' Las de antes quedan un día más en la web y después se borran solas.';
  }
  if (partes.length === 0 && !aviso) return null;
  return { error: partes.join('\n'), aviso };
}

// acciones:
//   { tipo: 'abrir' }                    se abre la ventana: todo limpio
//   { tipo: 'cargando' }                 se (re)carga la lista: limpia `error`, NO `arreglo`
//   { tipo: 'error', texto }             falló la lista o una edición
//   { tipo: 'arreglar-empieza' }         se apretó "Arreglar ahora" (o se reintenta)
//   { tipo: 'arreglar-termina', res }    volvió el resultado (o { ok: false, error })
//   { tipo: 'cerrar-arreglo' }           el operador cerró el mensaje
//   { tipo: 'aviso-limpieza', texto }    se borró un mazo pero la limpieza de
//                                        imágenes viejas no pudo borrar: queda
//                                        en pantalla como el resultado de arreglar
export function avisosReducer(estado, accion) {
  switch (accion?.tipo) {
    case 'abrir': return AVISOS_VACIOS;
    case 'cargando': return { ...estado, error: '' };
    case 'error': return { ...estado, error: String(accion.texto || '') };
    case 'arreglar-empieza': return { error: '', arreglo: null };
    case 'arreglar-termina': return { ...estado, arreglo: resultadoDeArreglar(accion.res) };
    case 'cerrar-arreglo': return { ...estado, arreglo: null };
    case 'aviso-limpieza': return accion.texto ? { ...estado, arreglo: { error: String(accion.texto), aviso: '' } } : estado;
    default: return estado;
  }
}
