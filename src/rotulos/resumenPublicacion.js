// Lo que se le muestra al operador después de "Publicar a la web" (rótulos).
// Los datos los arma el main (electron/intake/publicar-web.cjs); acá solo se
// pasan a palabras. Sin React, para poder probarlo con node.

const n = (c, uno, varios) => `${c} ${c === 1 ? uno : varios}`;
const enumerar = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);

// Resumen de los ARCHIVOS (arte + tipografías): cuántos se subieron, cuántos ya
// estaban iguales y con qué caché los devuelve la web.
export function resumenArchivos(r) {
  const partes = [];
  if (r.archivosSubidos > 0) partes.push(n(r.archivosSubidos, 'subido', 'subidos'));
  if (r.archivosSinCambios > 0) {
    partes.push(n(r.archivosSinCambios, 'ya estaba igual (no se volvió a subir)', 'ya estaban iguales (no se volvieron a subir)'));
  }
  if (r.archivosBorrados > 0) partes.push(n(r.archivosBorrados, 'viejo borrado', 'viejos borrados'));
  if (partes.length === 0) return 'Archivos: ninguno.';
  const cache = (r.cacheControl && !(r.sinCacheLargo || []).length)
    ? ` La web los devuelve con caché de un año (${r.cacheControl}).`
    : '';
  return `Archivos: ${partes.join(', ')}.${cache}`;
}

// Los archivos de antes que todavía no se borraron (se borran pasado un día,
// para no cortar a quien tiene la web abierta).
export function lineaEnEspera(cuantos) {
  if (!(cuantos > 0)) return '';
  return cuantos === 1
    ? 'Queda 1 archivo de antes un día más en la web, para no cortar a quien la tiene abierta. Se borra solo en la próxima publicación, pasado un día.'
    : `Quedan ${cuantos} archivos de antes un día más en la web, para no cortar a quien la tiene abierta. Se borran solos en la próxima publicación, pasado un día.`;
}

// A qué modelo le falta qué tamaño (o a qué tipografía el archivo), EN ESTA PC.
export function lineasFaltan(faltan) {
  const lista = faltan || [];
  if (lista.length === 0) return [];
  return [
    'Faltan archivos en esta PC. Lo que ya estaba publicado de eso quedó como estaba, sin tocar:',
    ...lista.map((f) => {
      if (f.tipo !== 'modelo') return `• Tipografía «${f.nombre}»: falta el archivo.`;
      const t = f.tamanos || [];
      return `• Modelo «${f.nombre}»: ${t.length === 1 ? 'falta' : 'faltan'} ${enumerar(t.map((x) => `el ${x}`))}.`;
    }),
  ];
}

// Por qué no se apagó lo que el operador había confirmado (r.sinApagarPorque).
const NO_SE_APAGO_PORQUE = {
  errores: 'esta vez hubo errores (están más abajo)',
  faltan: 'esta vez faltan archivos (está más abajo)',
  nada: 'esta vez no se publicó ninguno',
};

// Los modelos que la web tenía activos y esta PC no tiene: los que se apagaron
// y, si quedó alguno activo, el aviso (no estaba confirmado, o lo de esta PC no
// quedó publicado entero y por eso no se apagó nada).
// `sinApagar` = el operador eligió "Publicar sin apagar": que queden activos es
// lo que pidió (se dice igual, en una sola línea, sin tratarlo como una falla).
export function lineasApagados(r, { sinApagar = false } = {}) {
  const out = [];
  const apagados = r.apagados || [];
  if (apagados.length) {
    const nombres = enumerar(apagados.map((x) => `«${x.nombre}»`));
    out.push(apagados.length === 1
      ? `Se apagó en la web el modelo ${nombres}, que esta PC ya no tiene: el cliente deja de verlo. Su ficha y sus archivos quedan guardados.`
      : `Se apagaron en la web ${apagados.length} modelos que esta PC ya no tiene: ${nombres}. El cliente deja de verlos. Sus fichas y archivos quedan guardados.`);
  }
  const sin = r.activosSinApagar || [];
  if (sin.length && r.sinApagarPorque === 'muchos') {
    // Eran muchos y no llegó la confirmación aparte: no se apagó ninguno.
    const uno = sin.length === 1;
    const nombres = enumerar(sin.map((x) => `«${x.nombre}»`));
    out.push(`• Ojo: no se ${uno ? `apagó el modelo ${nombres}` : `apagó ninguno de los ${sin.length} modelos que esta PC no tiene (${nombres})`}: apagar tantos de una vez se confirma aparte y esa confirmación no llegó. ${uno ? 'Sigue ACTIVO' : 'Siguen ACTIVOS'} en la web. Tocá «Publicar a la web» de nuevo.`);
    return out;
  }
  const porque = NO_SE_APAGO_PORQUE[r.sinApagarPorque];
  if (sin.length && !porque && sinApagar) {
    const uno = sin.length === 1;
    const nombres = enumerar(sin.map((x) => `«${x.nombre}»`));
    out.push(uno
      ? `Publicaste sin apagar: el modelo ${nombres} sigue ACTIVO en la web y esta PC no lo tiene. Un cliente lo puede pedir y ese pedido no se va a poder armar en esta PC.`
      : `Publicaste sin apagar: siguen ACTIVOS en la web ${sin.length} modelos que esta PC no tiene: ${nombres}. Un cliente los puede pedir y esos pedidos no se van a poder armar en esta PC.`);
    return out;
  }
  if (sin.length && porque) {
    const uno = sin.length === 1;
    const nombres = enumerar(sin.map((x) => `«${x.nombre}»`));
    out.push(`• Ojo: no se ${uno ? `apagó en la web el modelo ${nombres}` : `apagaron en la web los modelos ${nombres}`}, que esta PC no tiene. Antes tienen que quedar publicados todos los modelos de esta PC, y ${porque}. ${uno ? 'Sigue ACTIVO: un cliente lo puede pedir' : 'Siguen ACTIVOS: un cliente los puede pedir'} y ese pedido no se va a poder armar. Cuando esté resuelto, tocá «Publicar a la web» de nuevo.`);
    return out;
  }
  for (const x of sin) {
    out.push(`• Ojo: el modelo «${x.nombre}» sigue ACTIVO en la web y esta PC no lo tiene: un cliente lo puede pedir y ese pedido no se va a poder armar. Tocá «Publicar a la web» de nuevo para apagarlo.`);
  }
  return out;
}

// → { kind: 'ok' | 'aviso' | 'err', text }
//   err   = algo no quedó publicado como se pidió (o quedó un modelo activo en
//           la web que esta PC no tiene, sin que el operador lo haya elegido)
//   aviso = se publicó bien, pero hay algo para mirar (la limpieza no terminó,
//           o se eligió "Publicar sin apagar" y quedaron modelos activos)
export function resumenPublicacion(r, { sinApagar = false } = {}) {
  const parts = [`${r.publicados} modelo(s)`];
  if (r.saltados?.length) parts.push(`${r.saltados.length} saltado(s) sin arte`);
  if (r.errores?.length) parts.push(`${r.errores.length} con error`);
  parts.push(`${r.fuentesPublicadas || 0} fuente(s)`);
  if (r.fuentesErrores?.length) parts.push(`${r.fuentesErrores.length} fuente(s) con error`);

  const lineas = [
    `Publicación a la web: ${parts.join(', ')}.`,
    resumenArchivos(r),
    lineaEnEspera(r.archivosEnEspera),
    ...lineasApagados(r, { sinApagar }),
    ...lineasFaltan(r.faltanArchivos),
    ...(r.errores || []).map((e) => `• ${e.nombre}: ${e.error}`),
    ...(r.fuentesErrores || []).map((e) => `• fuente ${e.familia}: ${e.error}`),
    ...(r.sinCacheLargo || []).map((e) => `• ${e.archivo}: la web lo devuelve sin caché largo (${e.cacheControl})`),
    ...(r.avisos || []).map((a) => `• ${a}`),
    ...(r.soloEnLaWeb || []).filter((x) => x.tipo !== 'modelo').map((x) => `• Ojo: la tipografía «${x.nombre}» está en la web pero no en el catálogo de esta PC (quedó publicada como estaba).`),
  ].filter(Boolean);
  const quedaronActivos = (r.activosSinApagar || []).length > 0;
  const loEligio = sinApagar && !r.sinApagarPorque; // quedaron activos porque lo pidió
  const hayFalla = !!(r.errores?.length || r.fuentesErrores?.length || r.sinCacheLargo?.length || r.faltanArchivos?.length || (quedaronActivos && !loEligio));
  const kind = hayFalla ? 'err' : (((r.avisos || []).length || quedaronActivos) ? 'aviso' : 'ok');
  return { kind, text: lineas.join('\n') };
}
