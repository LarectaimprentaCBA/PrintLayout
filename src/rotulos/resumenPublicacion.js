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

// → { kind: 'ok' | 'err', text, sobran: [{ id, nombre }] }
//   sobran = modelos que están en la web y no en el catálogo de esta PC (los que
//   se pueden quitar de la web con un botón).
export function resumenPublicacion(r) {
  const parts = [`${r.publicados} modelo(s)`];
  if (r.saltados?.length) parts.push(`${r.saltados.length} saltado(s) sin arte`);
  if (r.errores?.length) parts.push(`${r.errores.length} con error`);
  parts.push(`${r.fuentesPublicadas || 0} fuente(s)`);
  if (r.fuentesErrores?.length) parts.push(`${r.fuentesErrores.length} fuente(s) con error`);

  const sobran = (r.soloEnLaWeb || []).filter((x) => x.tipo === 'modelo' && x.id).map((x) => ({ id: x.id, nombre: x.nombre }));
  const lineas = [
    `Publicación a la web: ${parts.join(', ')}.`,
    resumenArchivos(r),
    lineaEnEspera(r.archivosEnEspera),
    ...lineasFaltan(r.faltanArchivos),
    ...(r.errores || []).map((e) => `• ${e.nombre}: ${e.error}`),
    ...(r.fuentesErrores || []).map((e) => `• fuente ${e.familia}: ${e.error}`),
    ...(r.sinCacheLargo || []).map((e) => `• ${e.archivo}: la web lo devuelve sin caché largo (${e.cacheControl})`),
    ...(r.avisos || []).map((a) => `• ${a}`),
    ...(r.soloEnLaWeb || []).map((x) => (x.tipo === 'modelo'
      ? `• Ojo: el modelo «${x.nombre}» está en la web pero no en el catálogo de esta PC (quedó publicado como estaba). Si sobra, tocá «Quitar de la web», acá arriba.`
      : `• Ojo: la tipografía «${x.nombre}» está en la web pero no en el catálogo de esta PC (quedó publicada como estaba).`)),
  ].filter(Boolean);
  const hayFalla = !!(r.errores?.length || r.fuentesErrores?.length || r.sinCacheLargo?.length || r.faltanArchivos?.length);
  return { kind: hayFalla ? 'err' : 'ok', text: lineas.join('\n'), sobran };
}

// Lo que se dice después de quitar de la web un modelo que sobraba.
export function resumenQuitar(q) {
  if (q.yaNoEstaba) return `El modelo «${q.nombre}» ya no estaba en la web.`;
  const resto = q.aviso ? ` ${q.aviso}` : ' Sus archivos quedan un día más y después se borran solos, en la próxima publicación.';
  return `Se quitó de la web el modelo «${q.nombre}».${resto}`;
}
