// Lo que se le dice al operador antes y después de publicar los sellos. Sin React.
const TIPO = { dibujos: ['dibujo', 'dibujos'], tipografias: ['tipografía', 'tipografías'], sugeridos: ['sugerido', 'sugeridos'] };
const enumerar = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);
const TOPE = 12;
const nombres = (l) => enumerar([...l.slice(0, TOPE).map((x) => `«${x.nombre}»`), ...(l.length > TOPE ? [`${l.length - TOPE} más`] : [])]);
const contar = (l) => enumerar(Object.keys(TIPO).map((t) => l.filter((x) => x.tipo === t).length && `${l.filter((x) => x.tipo === t).length} ${TIPO[t][l.filter((x) => x.tipo === t).length === 1 ? 0 : 1]}`).filter(Boolean));
const conTipo = (l) => l.map((x) => ({ nombre: `${TIPO[x.tipo][0]} ${x.nombre}` }));

/** Listas dañadas que se leyeron de su copia anterior. '' si están todas sanas. */
export function avisoDeCopia(deCopia) {
  const l = (deCopia || []).map((t) => TIPO[t][1]);
  if (!l.length) return '';
  const una = l.length === 1;
  return `${una ? `La lista de ${l[0]} está dañada` : `Las listas de ${enumerar(l)} están dañadas`} y se ve la copia anterior: puede faltar lo último que se cambió. Por ejemplo, algo que habías apagado puede figurar prendido. Hasta que lo revises no se puede cambiar ${una ? 'esa lista' : 'esas listas'} ni publicar. Si está bien, confirmalo; si no, volvé a un respaldo.`;
}

/** Antes: qué va a cambiar. → { nada, bloqueo, lineas, ajenos: { ids, texto, muchos } | null } */
export function planDePublicacion(c) {
  const lineas = [
    c.nuevos.length ? `Entran a la web: ${contar(c.nuevos)}.` : '',
    c.cambian.length ? `Cambian: ${nombres(conTipo(c.cambian))}.` : '',
    c.prenden.length ? `Se vuelven a prender (estaban apagados en la web): ${nombres(conTipo(c.prenden))}.` : '',
    c.apagan.length ? `Se apagan (el cliente deja de verlos; no se borra nada): ${nombres(conTipo(c.apagan))}.` : '',
    ...c.noSePublican.map((x) => `El sugerido «${x.nombre}» no se publica: ${x.porque}.`),
    c.soloCortos?.length ? `Ojo, sólo para nombres cortos: con «${c.nombreComun}» no ${c.soloCortos.length === 1 ? 'entra el sugerido' : 'entran los sugeridos'} ${nombres(c.soloCortos)}. ${c.soloCortos.length === 1 ? 'Se publica' : 'Se publican'} igual.` : '',
    c.faltan.length ? `Falta el archivo en esta PC de ${nombres(conTipo(c.faltan))}: en la web queda como está.` : '',
    c.sinPalabras || '',
    c.iguales ? `${c.iguales} ya ${c.iguales === 1 ? 'está igual' : 'están iguales'}: no se vuelven a subir.` : '',
  ].filter(Boolean);
  const n = c.ajenos.length;
  return {
    nada: !c.nuevos.length && !c.cambian.length && !c.prenden.length && !c.apagan.length,
    bloqueo: c.deCopia?.length ? 'No se puede publicar: primero hay que revisar la lista dañada (el cartel rojo de arriba).' : c.sinTipografias ? 'La web quedaría sin ninguna tipografía de sellos. Prendé al menos una para poder publicar.' : '',
    lineas,
    ajenos: n ? {
      ids: c.ajenos.map((a) => `${a.tipo}/${a.id}`), muchos: !!c.muchos,
      texto: `La web tiene ${n === 1 ? 'prendido 1 que esta PC no tiene' : `prendidos ${n} que esta PC no tiene`}: ${nombres(conTipo(c.ajenos))}. ${n === 1 ? 'Sigue prendido' : 'Siguen prendidos'} salvo que tildes la casilla.${c.arrastran.length ? ` Si la tildás se apagan también, porque los usan: ${nombres(conTipo(c.arrastran))}.` : ''}`,
      casilla: n === 1 ? 'Apagarlo también en la web' : `Apagar también esos ${n} en la web`,
      confirmar: `Vas a apagar ${n} de una vez en la web: ${contar(c.ajenos)}.\n\nSi se cargaron desde otra PC, no lo hagas.\n\n¿Apagarlos?`,
    } : null,
  };
}

/** Después. → { kind: 'ok' | 'aviso' | 'err', text } */
export function resumenSellos(r) {
  if (!r.publicado) return { kind: 'err', text: [r.motivo, ...r.errores.map((e) => `• ${e.nombre}: ${e.error}`), r.aMedias ? '' : 'La web quedó como estaba.'].filter(Boolean).join('\n') };
  const cambios = [
    r.nuevos.length ? `Entraron: ${contar(r.nuevos)}.` : '', r.cambian.length ? `Cambiaron: ${nombres(conTipo(r.cambian))}.` : '',
    r.prenden.length ? `Se volvieron a prender: ${nombres(conTipo(r.prenden))}.` : '',
    r.apagados.length ? `Se apagaron: ${nombres(conTipo(r.apagados))}.` : '',
  ].filter(Boolean);
  const ojo = [
    ...r.noSePublican.map((x) => `• El sugerido «${x.nombre}» no se publicó: ${x.porque}.`),
    r.faltan.length ? `• Falta el archivo en esta PC de ${nombres(conTipo(r.faltan))}: en la web quedó como estaba.` : '',
    r.sinApagarPorque === 'faltan' ? '• Lo que esta PC no tiene no se apagó: primero tienen que estar los archivos que faltan.' : '',
    r.sinApagarPorque === 'muchos' ? '• Lo que esta PC no tiene no se apagó: eran muchos y faltó confirmarlo.' : '',
    r.ajenosActivos.length ? `• Siguen prendidos en la web y esta PC no los tiene: ${nombres(conTipo(r.ajenosActivos))}.` : '',
    ...r.avisos.map((a) => `• ${a}`),
  ].filter(Boolean);
  return {
    kind: ojo.length ? 'aviso' : 'ok',
    text: [`Publicado. ${cambios.length ? cambios.join(' ') : 'No había nada para cambiar.'} Archivos subidos: ${r.archivosSubidos}; ya estaban: ${r.archivosSinCambios}.`, ...ojo].join('\n'),
  };
}
