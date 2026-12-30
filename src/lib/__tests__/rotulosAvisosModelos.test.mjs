// Avisos de la pantalla de modelos de rótulos (src/rotulos/avisosModelos.js).
// Orden del 29/12/2026, punto 2 ("Un modelo que la PC ya no tiene no puede
// quedar activo en la web"):
//   2a  "La casilla de borrar modelos que no coinciden arranca sin tildar."
//   2b  "todo modelo activo en la web que la PC no tiene se muestra con nombre
//        en la pantalla de publicar como «se apaga en la web» y, al confirmar,
//        queda con activo = false"
//   2c  "Antes de borrar o reemplazar un modelo (por carpeta o a mano), si hay
//        pedidos de rótulos sin armar que lo usan, avisar cuáles y no seguir sin
//        confirmación."
// (Lo que hace la publicación contra la web está en
//  electron/intake/__tests__/publicar-web.test.cjs, secciones L y M.)
// Correr: node src/lib/__tests__/rotulosAvisosModelos.test.mjs

import fs from 'node:fs';
import { BORRAR_LOS_DEMAS_POR_DEFECTO, avisoPedidosSinArmar, avisoSeApagan, avisoBorrarFuente, avisoListaDeCopia, cartelDePublicar, cartelListaDeCopia, decidirApagar } from '../../rotulos/avisosModelos.js';

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };
const leer = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
// El cuerpo de una función de la ventana: desde su declaración hasta la siguiente.
const tramo = (fuente, desde, hasta) => {
  const a = fuente.indexOf(desde);
  const b = fuente.indexOf(hasta, a + desde.length);
  return a >= 0 && b > a ? fuente.slice(a, b) : '';
};

const modal = leer('../../components/RotulosManagerModal.jsx');
const carga = leer('../../components/RotulosCargaCarpeta.jsx');

console.log('A. PUNTO 2a: la casilla de borrar los modelos que no vienen en la carpeta arranca sin tildar');
{
  ok(BORRAR_LOS_DEMAS_POR_DEFECTO === false, 'el valor de arranque es "sin tildar"');
  ok(/borrarLosDemas: BORRAR_LOS_DEMAS_POR_DEFECTO \}/.test(modal) && !/borrarLosDemas: true/.test(modal), 'la ventana arranca la carga de una carpeta con ese valor (y en ningún lado con "tildada")');
  ok(/checked=\{!!lote\.borrarLosDemas\}/.test(carga), 'la casilla muestra ese valor');
  const guardar = tramo(modal, 'const guardarCarpeta', 'const saveModel');
  ok(/lote\.borrarLosDemas \? lote\.sinPar/.test(guardar) && /borrarLosDemas: !!previo\.borrarLosDemas/.test(guardar), 'y sin tildar no se borra ningún modelo de antes');
  ok(/En la web siguen activos hasta que publiques/.test(carga), 'al lado de la casilla dice qué pasa con la web');
}

console.log('B. PUNTO 2b: "se apaga en la web", con nombre, antes de publicar');
{
  ok(avisoSeApagan({ seApagan: [] }) === null && avisoSeApagan(null) === null && avisoSeApagan({}) === null, 'si no hay ninguno, no hay cartel');
  const uno = avisoSeApagan({ seApagan: [{ id: 'rot_viejo', nombre: '86' }] });
  ok(JSON.stringify([uno.ids, uno.nombres]) === '[["rot_viejo"],["86"]]', 'uno: su id (para confirmar) y su nombre (para mostrar)');
  ok(/1 modelo activo en la web que ya no está en el catálogo de esta PC/.test(uno.titulo) && /SE APAGA EN LA WEB/.test(uno.titulo), `título: "${uno.titulo}"`);
  ok(/deja de verlo/.test(uno.detalle) && /no se borra nada/.test(uno.detalle) && /si volvés a un respaldo/.test(uno.detalle) && /entra como un modelo nuevo/.test(uno.detalle), 'explica qué significa y que se puede volver atrás');
  ok(uno.boton === 'Publicar y apagar ese modelo', `botón: "${uno.boton}"`);
  const tres = avisoSeApagan({ seApagan: [{ id: 'a', nombre: '9' }, { id: 'b', nombre: '86' }, { id: 'c', nombre: '' }, { nombre: 'sin id' }] });
  ok(JSON.stringify([tres.ids, tres.nombres]) === '[["a","b","c"],["9","86","c"]]', 'varios: todos con nombre (el que no tiene nombre, con su id); sin id no entra');
  ok(/Hay 3 modelos activos en la web/.test(tres.titulo) && /SE APAGAN EN LA WEB/.test(tres.titulo) && tres.boton === 'Publicar y apagar esos 3', 'en plural');
  // La ventana: primero compara, muestra el cartel y publica recién al confirmar.
  const publicar = tramo(modal, 'const publishWeb', 'const avisoDePedidos');
  ok(/await api\.webComparar\(\)/.test(publicar) && /cartelDePublicar\(c\)/.test(publicar), 'la ventana compara con la web ANTES de publicar');
  ok(/if \(cartel\) \{ setSeApagan\(cartel\); return; \}/.test(publicar), 'si hay modelos para apagar muestra el cartel y NO publica todavía');
  ok(/no se publicó nada/.test(publicar) && !/api\.publishWeb/.test(publicar), 'si no se puede leer la web, no publica (y esa función nunca publica por su cuenta)');
  ok(/const d = decidirApagar\(seApagan, \(t\) => window\.confirm\(t\)\); if \(d\.publicar\) publicarAhora\(d\.apagar, \{ confirmaMuchos: d\.confirmaMuchos, apagarFuentes: d\.apagarFuentes \}\);/.test(modal) && /api\.publishWeb\(\{ apagar, confirmaMuchos, apagarFuentes \}\)/.test(modal), 'el botón del cartel publica con la lista confirmada (y, si eran muchos, con la confirmación aparte)');
  ok(/data-aviso="rotulos-se-apagan"/.test(modal) && /\[seApagan, seApagan\.fuentes\]\.filter/.test(modal) && /x\.nombres\.map/.test(modal) && /\{x\.titulo\}/.test(modal), 'el cartel muestra el título y cada nombre');
  ok(/setSeApagan\(null\); setFeedback\(\{ kind: 'aviso', text: 'No se publicó nada\.' \}\)/.test(modal), '"Cancelar" cierra el cartel sin publicar');
}

console.log('B1. Tipografías: el cartel y el borrado');
{
  const f = (n) => Array.from({ length: n }, (_, i) => ({ id: `font_${i}`, nombre: `Letra ${i}` }));
  const si = () => true;
  ok(cartelDePublicar({}) === null && cartelDePublicar({ seApagan: [], fuentesSeApagan: [] }) === null, 'nada que apagar: sin cartel');
  const m = cartelDePublicar({ seApagan: [{ id: 'a', nombre: '9' }], activosEnLaWeb: 91 });
  ok(JSON.stringify(m) === JSON.stringify(avisoSeApagan({ seApagan: [{ id: 'a', nombre: '9' }], activosEnLaWeb: 91 })), 'sólo modelos: el cartel de siempre');
  const una = cartelDePublicar({ fuentesSeApagan: f(1), fuentesActivas: 9 });
  ok(una.ids.length === 0 && /1 tipografía que ya no está en esta PC/.test(una.fuentes.titulo) && una.boton === 'Publicar y apagar esa tipografía' && !una.muchos, 'una tipografía: con nombre y su botón');
  ok(JSON.stringify(decidirApagar(una, () => false)) === '{"publicar":true,"apagar":[],"confirmaMuchos":false,"apagarFuentes":["font_0"]}', 'y se manda a apagar');
  const todo = cartelDePublicar({ seApagan: [{ id: 'a', nombre: '9' }], activosEnLaWeb: 91, fuentesSeApagan: f(3), fuentesActivas: 5, fuentesMuchas: true });
  ok(todo.muchos && /Son 3 de las 5 tipografías que la web ofrece/.test(todo.alerta) && /1 modelo \(9\) y 3 de las 5 tipografías/.test(todo.confirmar) && /\(4\)/.test(todo.boton), 'modelos y tipografías juntos, y siendo muchas pide la confirmación aparte');
  ok([una.fuentes.detalle, todo.fuentes.detalle, avisoBorrarFuente('Birds', { ok: true, publicada: true, otras: 4 }).ofrecer].every((t) => /como (una )?letras? nuevas?/.test(t) && /siguen sin poder armarse/.test(t) && !/se prenden? de nuevo/.test(t)), 'dice la verdad: vuelve con otro identificador y los pedidos sin armar no la encuentran');
  ok(avisoListaDeCopia({ listasDeCopia: [] }) === '' && avisoListaDeCopia(null) === '' && /lista de tipografías .*dañada/.test(avisoListaDeCopia({ listasDeCopia: ['tipografías'] })) && /^No se publicó nada/.test(avisoListaDeCopia({ listasDeCopia: ['tipografías'] })), 'lista leída de la copia: no se publica y dice qué hacer');
  ok(cartelListaDeCopia([]) === '' && /Las listas de modelos y tipografías están dañadas/.test(cartelListaDeCopia(['modelos', 'tipografías'])), 'el cartel rojo las nombra');
  ok(decidirApagar(todo, () => false).publicar === false && decidirApagar(todo, si).apagarFuentes.length === 3, 'si dice que no, no publica');

  const p = avisoBorrarFuente('Birds', { ok: true, publicada: true, otras: 4, pedidos: [{ etiqueta: 'PR-9', nombre: 'Ana' }] });
  ok(/está publicada/.test(p.pregunta) && /PR-9 «Ana»/.test(p.pregunta) && /¿Apagar también «Birds» en la web\?/.test(p.ofrecer), 'borrar una publicada: avisa, nombra los pedidos sin armar y ofrece apagarla');
  const ultima = avisoBorrarFuente('Birds', { ok: true, publicada: true, otras: 0 });
  ok(/ÚNICA/.test(ultima.pregunta) && ultima.ofrecer === '' && /sigue ACTIVA/.test(ultima.nota), 'si es la única de la web, no ofrece apagarla y lo dice');
  ok(/No se pudo comprobar/.test(avisoBorrarFuente('Birds', { ok: false, error: 'x' }).pregunta) && avisoBorrarFuente('Birds', { ok: true, publicada: false }).ofrecer === '' && avisoBorrarFuente('Birds', { ok: true, sinWeb: true }).pregunta === '¿Eliminar la tipografía «Birds» de esta PC?', 'sin respuesta lo dice; si no está publicada o no hay web, la pregunta simple');
}

console.log('B2. AGREGADO B: apagar muchos de una no puede ser un clic');
{
  const lista = (n) => Array.from({ length: n }, (_, i) => ({ id: `rot_${i}`, nombre: String(i + 1) }));
  // Pocos: como antes, más la opción de no apagar.
  const pocos = avisoSeApagan({ seApagan: lista(2), activosEnLaWeb: 91, muchos: false });
  ok(pocos.sinApagar === 'Publicar sin apagar' && /sube lo de esta PC y deja esos modelos como están en la web/.test(pocos.detalleSinApagar), 'siempre existe "Publicar sin apagar", y dice qué hace');
  ok(pocos.muchos === false && pocos.alerta === '' && pocos.confirmar === '', 'pocos: sin alerta ni confirmación aparte');
  const uno = avisoSeApagan({ seApagan: lista(1), activosEnLaWeb: 91, muchos: false });
  ok(uno.sinApagar === 'Publicar sin apagar' && /deja ese modelo como está en la web/.test(uno.detalleSinApagar), 'también con uno solo');
  // Muchos: los 91 (una PC con otro catálogo).
  const todos = avisoSeApagan({ seApagan: lista(91), activosEnLaWeb: 91, muchos: true });
  ok(todos.muchos === true && /Son 91 de los 91 modelos que la web tiene activos/.test(todos.alerta) && /NO los apagues: usá «Publicar sin apagar»/.test(todos.alerta), `muchos: el cartel lo advierte ("${todos.alerta}")`);
  ok(/Vas a APAGAR en la web 91 de los 91 modelos que la web tiene activos\./.test(todos.confirmar) && /¿Apagar los 91\?$/.test(todos.confirmar) && /hasta que se publiquen de nuevo desde una PC que los tenga/.test(todos.confirmar), 'la confirmación aparte NOMBRA LA CANTIDAD y dice qué pasa');
  const unoDeTres = avisoSeApagan({ seApagan: lista(1), activosEnLaWeb: 3, muchos: true });
  ok(/Es 1 de los 3 modelos que la web tiene activos/.test(unoDeTres.alerta) && /¿Apagar ese modelo\?$/.test(unoDeTres.confirmar), 'uno solo que es más de la cuarta parte: en singular');
  // El botón de apagar: si son muchos pregunta aparte; si dicen que no, no publica.
  const preguntas = [];
  const dice = (respuesta) => (t) => { preguntas.push(t); return respuesta; };
  ok(JSON.stringify(decidirApagar(pocos, dice(false))) === JSON.stringify({ publicar: true, apagar: ['rot_0', 'rot_1'], confirmaMuchos: false }) && preguntas.length === 0, 'pocos: publica y apaga sin preguntar de nuevo');
  ok(JSON.stringify(decidirApagar(todos, dice(false))) === '{"publicar":false}' && preguntas.length === 1 && preguntas[0] === todos.confirmar, 'muchos y contesta que NO: no publica nada');
  const si = decidirApagar(todos, dice(true));
  ok(si.publicar === true && si.apagar.length === 91 && si.confirmaMuchos === true && preguntas.length === 2, 'muchos y contesta que SÍ: publica, apaga y manda la confirmación aparte');
  ok(decidirApagar(null, dice(true)).publicar === false && decidirApagar({ ids: [] }, dice(true)).publicar === false, 'sin cartel no hay nada que apagar');
  // La ventana.
  ok(/data-accion="publicar-sin-apagar"/.test(modal) && /onClick=\{\(\) => publicarAhora\(\[\], \{ sinApagar: true \}\)\}/.test(modal) && /\{seApagan\.sinApagar\}/.test(modal), 'el cartel tiene el botón "Publicar sin apagar", que publica con la lista vacía');
  ok(/\{seApagan\.alerta && \(/.test(modal) && /data-alerta="rotulos-muchos"/.test(modal), 'y muestra la alerta cuando son muchos');
  ok(/const confirmaMuchos = opts\?\.confirmaMuchos === true;/.test(leer('../../../electron/main.cjs')), 'el programa solo toma la confirmación aparte si es un sí de verdad');
}

console.log('C. PUNTO 2c: pedidos sin armar que usan un modelo que se borra o se cambia');
{
  const m50 = { id: 'rot_a', nombre: '50' };
  const m51 = { id: 'rot_b', nombre: '51' };
  const pedidos = [
    { id: 1, modeloId: 'rot_a', etiqueta: 'PR-1001', nombre: 'Ana' },
    { id: 2, modeloId: 'rot_b', etiqueta: 'sin número todavía', nombre: '' },
    { id: 3, modeloId: 'rot_otro', etiqueta: 'PR-1003', nombre: 'Otro' },
  ];
  ok(avisoPedidosSinArmar({ chequeo: { ok: true, pedidos: [] }, borrar: [m50] }) === '', 'sin pedidos: no hay nada que avisar');
  ok(avisoPedidosSinArmar({ chequeo: { ok: true, sinWeb: true, pedidos: [] }, borrar: [m50] }) === '', 'PC sin la web configurada: nada que avisar');
  ok(avisoPedidosSinArmar({ chequeo: { ok: true, pedidos }, borrar: [], reemplazar: [] }) === '', 'sin modelos que se toquen: nada');
  const borra = avisoPedidosSinArmar({ chequeo: { ok: true, pedidos }, borrar: [m50] });
  ok(/Hay 1 pedido de la web SIN ARMAR con el modelo que vas a borrar:/.test(borra), `borrar: "${borra.split('\n')[0]}"`);
  ok(borra.includes('• PR-1001 «Ana» — modelo «50»') && !/PR-1003|51/.test(borra), 'dice cuál pedido y de qué modelo (y no los de otros modelos)');
  ok(/ese pedido no se va a poder armar/.test(borra), 'y qué pasa si se sigue');
  const cambia = avisoPedidosSinArmar({ chequeo: { ok: true, pedidos }, reemplazar: [m51] });
  ok(/con el modelo que vas a cambiar:/.test(cambia) && cambia.includes('• sin número todavía — modelo «51»') && /se arma con lo nuevo \(dibujo y recuadro\)/.test(cambia), 'reemplazar: lo mismo, y avisa que se arma con lo nuevo (un pedido sin número y sin nombre también figura)');
  const los2 = avisoPedidosSinArmar({ chequeo: { ok: true, pedidos }, borrar: [m50], reemplazar: [m51] });
  ok(los2.indexOf('que vas a borrar') >= 0 && los2.indexOf('que vas a cambiar') > los2.indexOf('que vas a borrar'), 'por carpeta: primero los que se borran, después los que se cambian');
  const repetido = avisoPedidosSinArmar({ chequeo: { ok: true, pedidos }, borrar: [m50], reemplazar: [m50] });
  ok(!/que vas a cambiar/.test(repetido), 'un modelo que está en las dos listas cuenta como borrado (lo más grave)');
  const muchos = avisoPedidosSinArmar({ chequeo: { ok: true, pedidos: Array.from({ length: 30 }, (_, i) => ({ id: i, modeloId: 'rot_a', etiqueta: `PR-${i}`, nombre: '' })) }, borrar: [m50] });
  ok(/Hay 30 pedidos de la web SIN ARMAR/.test(muchos) && muchos.includes('• PR-11 ') && !muchos.includes('• PR-12 ') && muchos.includes('• … y 18 más') && /esos pedidos no se van a poder armar/.test(muchos), 'con muchos: muestra los primeros 12 y dice cuántos más');
  const falla = avisoPedidosSinArmar({ chequeo: { ok: false, error: 'tiempo agotado', pedidos: [] }, borrar: [m50] });
  ok(/No se pudo comprobar si hay pedidos de la web sin armar que usen este modelo \(tiempo agotado\)/.test(falla), 'si la web no contesta NO da por hecho que no hay: lo dice, para que se confirme igual');
  ok(/estos modelos/.test(avisoPedidosSinArmar({ chequeo: { ok: false }, borrar: [m50], reemplazar: [m51] })), 'en plural cuando son varios');
  // La ventana pregunta en los tres lugares, antes de tocar nada.
  ok(/chequeo = await api\.pedidosSinArmar\(ids\)/.test(modal) && /catch \(e\) \{ chequeo = \{ ok: false, error: e\.message \}; \}/.test(modal) && /return avisoPedidosSinArmar\(\{ chequeo, borrar, reemplazar \}\)/.test(modal), 'la ventana le pregunta a la web por esos modelos (y si la pregunta falla, lo trata como "no se pudo comprobar")');
  const quitar = tramo(modal, 'const removeModel', 'const fbColor');
  ok(/avisoDePedidos\(\{ borrar: \[\{ id: m\.id, nombre: m\.nombre \}\] \}\)/.test(quitar) && quitar.indexOf('avisoDePedidos') < quitar.indexOf('window.confirm') && quitar.indexOf('window.confirm') < quitar.indexOf('api.modelRemove'), 'borrar a mano: pregunta por los pedidos → pide confirmación → recién ahí borra');
  const guardarUno = tramo(modal, 'const saveModel', 'const removeModel');
  ok(/if \(draft\.id\) \{/.test(guardarUno) && /avisoDePedidos\(\{ reemplazar: \[\{ id: draft\.id, nombre: draft\.nombre \}\] \}\)/.test(guardarUno) && /if \(pedidos && !window\.confirm\(/.test(guardarUno) && guardarUno.indexOf('avisoDePedidos') < guardarUno.indexOf('api.modelSave'), 'cambiar a mano un modelo que ya existe: pregunta y no guarda sin confirmación');
  const guardar = tramo(modal, 'const guardarCarpeta', 'const saveModel');
  ok(/borrar: lote\.borrarLosDemas \? lote\.sinPar : \[\]/.test(guardar) && /reemplazar: lote\.items/.test(guardar) && /pedidos \? `\\n\$\{pedidos\}\\n` : ''/.test(guardar) && guardar.indexOf('avisoDePedidos') < guardar.indexOf('window.confirm') && guardar.indexOf('window.confirm') < guardar.indexOf('guardarLote('), 'por carpeta: pregunta por los que se borran y los que se cambian, lo pone en la confirmación, y recién ahí guarda');
}

console.log('C2. Un segundo clic no arranca otro guardado (la pregunta a la web tarda)');
{
  const guardar = tramo(modal, 'const guardarCarpetaYa', 'const changeBox');
  ok(/const guardarCarpeta = async \(\) => \{\s+if \(ocupadoRef\.current\) return;\s+ocupadoRef\.current = true;\s+try \{ await guardarCarpetaYa\(\); \} finally \{ ocupadoRef\.current = false; \}/.test(guardar), 'guardar la carpeta: mientras hay un guardado (o su pregunta) en curso, el segundo clic no hace nada');
  ok(/Mirando si hay pedidos de la web sin armar con estos modelos…/.test(guardar), 'y mientras pregunta a la web lo dice en pantalla');
  const quitar = tramo(modal, 'const removeModel', 'const fbColor');
  ok(/if \(ocupadoRef\.current\) return;/.test(quitar) && /finally \{ ocupadoRef\.current = false; \}/.test(quitar), 'borrar un modelo: igual');
  ok(/useEffect\(\(\) => \{ setSeApagan\(null\); \}, \[open, models\]\);/.test(modal), 'el cartel de "se apagan" se descarta si cambia el catálogo o se cierra la ventana (hay que comparar de nuevo)');
}

console.log('D. El puente con el programa (main / preload)');
{
  const main = leer('../../../electron/main.cjs');
  const preload = leer('../../../electron/preload.cjs');
  ok(/webComparar: \(\) => ipcRenderer\.invoke\('rotulos:web-comparar'\)/.test(preload) && /ipcMain\.handle\('rotulos:web-comparar'/.test(main), 'comparar con la web');
  ok(/pedidosSinArmar: \(ids\) => ipcRenderer\.invoke\('rotulos:pedidos-sin-armar', ids\)/.test(preload) && /ipcMain\.handle\('rotulos:pedidos-sin-armar'/.test(main), 'pedidos sin armar');
  ok(/publishWeb: \(opts\) => ipcRenderer\.invoke\('rotulos:publish-web', opts\)/.test(preload) && /publicarRotulos\(\{ supabase, cfg, store: rotulosStore, anotador: anotadorWeb\(\), apagar, apagarFuentes, confirmaMuchos \}\)/.test(main), 'publicar pasa la lista confirmada y la confirmación aparte');
  ok(!/web-quitar-modelo|webQuitarModelo|deleteModeloRotulo|quitarModeloDeLaWeb/.test(main + preload + leer('../../../electron/intake/supabase.cjs') + leer('../../../electron/intake/publicar-web.cjs')), 'ya no existe el camino que BORRABA la fila de un modelo en la web');
}

console.log(`\n${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
