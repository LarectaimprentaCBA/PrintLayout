// Ventana "Mazos publicados en la web": los mensajes (src/lib/mazosWebAvisos.js).
//
// CASO 4 de la orden "Publicar sin romper la web" (28/12/2026): el resultado de
// "Arreglar ahora" se ponía en pantalla y, acto seguido, la recarga de la lista
// lo borraba. Ahora queda hasta que se cierre o se vuelva a intentar.
//
// La ventana (MazosPublicadosModal.jsx) usa este mismo reductor con useReducer:
// acá se le mandan las acciones en el orden en que las manda la ventana.
// Correr: node src/lib/__tests__/mazosWebAvisos.test.mjs

import fs from 'node:fs';
import { AVISOS_VACIOS, avisosReducer, resultadoDeArreglar } from '../mazosWebAvisos.js';

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };
const correr = (acciones, desde = AVISOS_VACIOS) => acciones.reduce(avisosReducer, desde);

const conFalla = { ok: true, total: 3, renovadas: 1, yaEstaban: 1, ajenas: 0, sinCacheLargo: [], errores: [{ nombre: 'Toy Story', error: 'Storage upload 500' }], archivosEnEspera: 1, aviso: '' };
const todoBien = { ok: true, total: 3, renovadas: 2, yaEstaban: 1, ajenas: 0, sinCacheLargo: [], errores: [], archivosEnEspera: 2, aviso: '' };

console.log('A. CASO 4: el error de "Arreglar ahora" no lo borra la recarga de la lista');
{
  // Lo que hace la ventana: aprieta → vuelve el resultado → recarga la lista.
  let e = correr([{ tipo: 'abrir' }, { tipo: 'cargando' }, { tipo: 'arreglar-empieza' }, { tipo: 'arreglar-termina', res: conFalla }]);
  ok(/No quedó todo arreglado/.test(e.arreglo?.error || '') && /Toy Story: Storage upload 500/.test(e.arreglo.error), `el error se muestra con el nombre del mazo: "${(e.arreglo?.error || '').replace(/\n/g, ' ')}"`);
  e = avisosReducer(e, { tipo: 'cargando' });
  ok(/Toy Story/.test(e.arreglo?.error || ''), 'CASO 4: después de recargar la lista, el error SIGUE en pantalla');
  e = correr([{ tipo: 'cargando' }, { tipo: 'cargando' }, { tipo: 'error', texto: 'No se pudo guardar.' }, { tipo: 'cargando' }], e);
  ok(/Toy Story/.test(e.arreglo?.error || '') && e.error === '', 'ni lo borra editar/ocultar otro mazo y volver a recargar (eso solo limpia el error de la lista)');
  ok(/1 imagen quedó/.test(e.arreglo.aviso), 'y lo que sí se arregló también queda dicho');

  const cerrado = avisosReducer(e, { tipo: 'cerrar-arreglo' });
  ok(cerrado.arreglo === null, 'se va cuando el operador cierra el aviso');
  const reintento = avisosReducer(e, { tipo: 'arreglar-empieza' });
  ok(reintento.arreglo === null && reintento.error === '', 'o cuando vuelve a intentar');
  const reabierta = avisosReducer(e, { tipo: 'abrir' });
  ok(reabierta.arreglo === null, 'o cuando cierra la ventana y la abre de nuevo');
  ok(avisosReducer(e, { tipo: 'cualquier-otra-cosa' }) === e && avisosReducer(e, null) === e, 'una acción desconocida no cambia nada');
}

console.log('B. "Arreglar ahora" no pudo ni empezar');
{
  let e = correr([{ tipo: 'abrir' }, { tipo: 'arreglar-empieza' }, { tipo: 'arreglar-termina', res: { ok: false, error: 'Tiempo de espera agotado' } }]);
  ok(e.arreglo?.error === 'Tiempo de espera agotado' && e.arreglo.aviso === '', 'muestra el motivo');
  e = avisosReducer(e, { tipo: 'cargando' });
  ok(e.arreglo?.error === 'Tiempo de espera agotado', 'CASO 4: y tampoco lo borra una recarga');
  ok(resultadoDeArreglar({ ok: false }).error === 'No se pudo arreglar.' && resultadoDeArreglar(null).error === 'No se pudo arreglar.', 'sin motivo: un texto general');
}

console.log('C. Los dos mensajes no se pisan');
{
  let e = correr([{ tipo: 'abrir' }, { tipo: 'error', texto: 'No se pudieron cargar los mazos.' }]);
  ok(e.error === 'No se pudieron cargar los mazos.' && e.arreglo === null, 'el error de la lista va aparte');
  e = avisosReducer(e, { tipo: 'cargando' });
  ok(e.error === '', 'y ese sí se limpia al recargar la lista');
  e = correr([{ tipo: 'arreglar-empieza' }, { tipo: 'arreglar-termina', res: conFalla }, { tipo: 'error', texto: 'El nombre no puede quedar vacío.' }], e);
  ok(e.error === 'El nombre no puede quedar vacío.' && /Toy Story/.test(e.arreglo.error), 'pueden estar los dos a la vez');
}

console.log('D. Lo que dice según el resultado');
{
  let r = resultadoDeArreglar(todoBien);
  ok(r.error === '' && /^Listo: 2 imágenes quedaron con caché de un año\./.test(r.aviso), `todo bien: "${r.aviso}"`);
  ok(/quedan un día más en la web y después se borran solas/.test(r.aviso), 'avisa que las de antes quedan un día más');
  r = resultadoDeArreglar({ ...todoBien, renovadas: 1, archivosEnEspera: 0 });
  ok(r.aviso === 'Listo: 1 imagen quedó con caché de un año.', 'una sola, sin nada esperando');
  r = resultadoDeArreglar({ ...todoBien, sinCacheLargo: [{ archivo: 'Mundial', cacheControl: 'no-cache' }] });
  ok(/Mundial: la web la devuelve sin caché largo \(no-cache\)/.test(r.error) && r.aviso === '', 'la web no respetó el caché: es una falla, no dice "Listo"');
  r = resultadoDeArreglar({ ...todoBien, aviso: 'No se pudieron revisar los archivos viejos de mazos-busca2 (tiempo agotado): no se borró ninguno.' });
  ok(/^No se pudieron revisar/.test(r.error) && /^Listo/.test(r.aviso), 'la limpieza de imágenes viejas no terminó: lo dice, aparte de lo que sí se arregló');
  ok(resultadoDeArreglar({ ok: true, renovadas: 0, errores: [], sinCacheLargo: [] }) === null, 'nada para arreglar y nada que falló: sin mensaje');
}

console.log('D2. Borrar o publicar un mazo cuando la limpieza de imágenes viejas no pudo borrar');
{
  const texto = 'No se borró ningún archivo viejo: en la web, el mazo «Rota» tiene una dirección que no se entiende («…»). Hasta que se corrija no se borra nada.';
  let e = avisosReducer(AVISOS_VACIOS, { tipo: 'aviso-limpieza', texto });
  ok(e.arreglo?.error === texto && e.arreglo.aviso === '', 'el aviso de la limpieza queda en pantalla');
  e = avisosReducer(e, { tipo: 'cargando' });
  ok(e.arreglo?.error === texto, 'recargar la lista no lo borra');
  ok(avisosReducer(e, { tipo: 'cerrar-arreglo' }).arreglo === null, 'se cierra con su botón');
  ok(avisosReducer(AVISOS_VACIOS, { tipo: 'aviso-limpieza', texto: '' }) === AVISOS_VACIOS, 'sin aviso no cambia nada');
  const ventana = fs.readFileSync(new URL('../../components/MazosPublicadosModal.jsx', import.meta.url), 'utf8');
  ok(/if \(res\.aviso\) avisar\(\{ tipo: 'aviso-limpieza', texto: res\.aviso \}\);/.test(ventana), 'la ventana lo muestra después de borrar un mazo');
  const main = fs.readFileSync(new URL('../../../electron/main.cjs', import.meta.url), 'utf8');
  ok(/return \{ ok: true, aviso: limpieza\?\.aviso \|\| '' \};/.test(main) && /return \{ ok: true, previewUrl, pdfPath, id: mazoId, aviso: limpieza\?\.aviso \|\| '' \};/.test(main), 'el programa devuelve el aviso de la limpieza al borrar y al publicar un mazo');
  const app = fs.readFileSync(new URL('../../App.jsx', import.meta.url), 'utf8');
  ok(/publicado en la web\.\$\{res\.aviso \? ` Ojo: \$\{res\.aviso\}` : ''\}/.test(app), 'y al publicar un mazo el cartel lo agrega');
}

console.log('E. La ventana usa este reductor');
{
  const fuente = fs.readFileSync(new URL('../../components/MazosPublicadosModal.jsx', import.meta.url), 'utf8');
  ok(/useReducer\(avisosReducer, AVISOS_VACIOS\)/.test(fuente), 'MazosPublicadosModal guarda los mensajes con avisosReducer');
  ok(/avisar\(\{ tipo: 'arreglar-termina', res \}\)/.test(fuente) && /avisar\(\{ tipo: 'cargando' \}\)/.test(fuente), 'manda "arreglar-termina" con el resultado y "cargando" al recargar');
  ok(/data-aviso="mazos-arreglo-error"/.test(fuente) && /tipo: 'cerrar-arreglo'/.test(fuente), 'y muestra el aviso con su botón para cerrarlo');
  ok(!/setAviso\(|const \[error, setError\] = useState/.test(fuente), 'ya no queda el mensaje único de antes');
}

console.log(`\n${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
