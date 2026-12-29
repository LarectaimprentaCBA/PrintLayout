// Lo que ve el operador después de "Publicar a la web" en Rótulos
// (src/rotulos/resumenPublicacion.js). De la orden "Publicar sin romper la web"
// (28/12/2026):
//   CASO 2: "La pantalla lo dice con nombre: a qué modelo le falta qué tamaño,
//           en esta PC."
//   CASO 1: que se entienda que los archivos de antes quedan un día más.
// Y de la orden del 29/12/2026:
//   PUNTO 1b: si una dirección de la tabla no se entiende, "lo dice en pantalla".
//   PUNTO 2b: los modelos que se apagaron en la web, con nombre; y el que quedó
//             activo sin estar en esta PC no pasa desapercibido.
// Correr: node src/lib/__tests__/rotulosResumenPublicacion.test.mjs

import fs from 'node:fs';
import * as modulo from '../../rotulos/resumenPublicacion.js';

const { resumenPublicacion, resumenArchivos, lineaEnEspera, lineasFaltan, lineasApagados } = modulo;

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };

// Lo que devuelve el main cuando todo sale bien.
const base = (extra = {}) => ({
  ok: true, total: 91, publicados: 91, saltados: [], errores: [], fuentesTotal: 5, fuentesPublicadas: 5, fuentesErrores: [],
  archivosSubidos: 278, archivosSinCambios: 0, archivosBorrados: 0, archivosEnEspera: 29,
  cacheControl: 'max-age=31536000', sinCacheLargo: [], avisos: [], faltanArchivos: [],
  apagados: [], activosSinApagar: [], catalogoVacio: false, soloEnLaWeb: [], ...extra,
});

console.log('A. Publicación que salió bien');
{
  const r = resumenPublicacion(base());
  const lineas = r.text.split('\n');
  ok(r.kind === 'ok', 'se muestra como correcta');
  ok(lineas[0] === 'Publicación a la web: 91 modelo(s), 5 fuente(s).', `primera línea: "${lineas[0]}"`);
  ok(lineas[1] === 'Archivos: 278 subidos. La web los devuelve con caché de un año (max-age=31536000).', `archivos: "${lineas[1]}"`);
  ok(/^Quedan 29 archivos de antes un día más en la web/.test(lineas[2]) && /Se borran solos en la próxima publicación, pasado un día\.$/.test(lineas[2]), `CASO 1: dice que los de antes quedan un día: "${lineas[2]}"`);
  ok(lineas.length === 3 && JSON.stringify(Object.keys(r).sort()) === '["kind","text"]', 'y nada más');
}

console.log('B. La publicación siguiente, pasado el día');
{
  const r = resumenPublicacion(base({ archivosSubidos: 0, archivosSinCambios: 278, archivosBorrados: 29, archivosEnEspera: 0 }));
  ok(/278 ya estaban iguales \(no se volvieron a subir\), 29 viejos borrados\./.test(r.text), 'dice cuántos no hizo falta subir y cuántos viejos borró');
  ok(!/un día más/.test(r.text) && r.kind === 'ok', 'y ya no hay nada esperando');
  ok(lineaEnEspera(0) === '' && /^Queda 1 archivo de antes/.test(lineaEnEspera(1)), 'en singular cuando es uno');
}

console.log('C. CASO 2: faltan archivos en esta PC');
{
  const faltanArchivos = [
    { tipo: 'modelo', nombre: '51', tamanos: ['chico'] },
    { tipo: 'modelo', nombre: '7', tamanos: ['grande', 'mediano'] },
    { tipo: 'modelo', nombre: '12', tamanos: ['grande', 'mediano', 'chico'] },
    { tipo: 'tipografía', nombre: 'Cookie' },
  ];
  const r = resumenPublicacion(base({ publicados: 89, faltanArchivos }));
  ok(r.kind === 'err', 'se muestra como algo para mirar (no pasa desapercibido)');
  ok(/Faltan archivos en esta PC\. Lo que ya estaba publicado de eso quedó como estaba, sin tocar:/.test(r.text), 'dice que es en esta PC y que lo publicado no se tocó');
  ok(r.text.includes('• Modelo «51»: falta el chico.'), 'un tamaño: "Modelo «51»: falta el chico."');
  ok(r.text.includes('• Modelo «7»: faltan el grande y el mediano.'), 'dos tamaños, con nombre');
  ok(r.text.includes('• Modelo «12»: faltan el grande, el mediano y el chico.'), 'los tres');
  ok(r.text.includes('• Tipografía «Cookie»: falta el archivo.'), 'y la tipografía');
  ok(lineasFaltan([]).length === 0 && lineasFaltan(undefined).length === 0, 'si no falta nada, no dice nada');
}

console.log('D. Errores y avisos');
{
  const aviso = 'No se borró ningún archivo viejo: en la web, el modelo «33» (grande) tiene una dirección que no se entiende («https://…/storage/v1/object/public/rotulos-modelos»). Hasta que se corrija no se borra nada.';
  const r = resumenPublicacion(base({
    publicados: 90,
    errores: [{ nombre: '33', error: 'el archivo se subió pero su dirección no responde (400); en la web quedó todo como estaba' }],
    avisos: [aviso],
    soloEnLaWeb: [{ tipo: 'tipografía', nombre: 'Pacifico', id: 'font_z' }],
  }));
  ok(r.kind === 'err' && /90 modelo\(s\), 1 con error/.test(r.text), 'un modelo con error: se muestra como falla');
  ok(r.text.includes('• 33: el archivo se subió pero su dirección no responde'), 'con el nombre del modelo y el motivo');
  ok(r.text.includes(`• ${aviso}`), 'PUNTO 1b: el aviso de que no se borró nada por una dirección que no se entiende va en la lista, entero');
  ok(/la tipografía «Pacifico» sigue ACTIVA en la web y esta PC no la tiene: los pedidos que la elijan no se van a poder armar/.test(r.text), 'la tipografía que está en la web y no acá se avisa');
  const letra = [{ tipo: 'tipografía', nombre: 'Birds', id: 'b' }];
  const elegido = resumenPublicacion(base({ soloEnLaWeb: letra }), { sinApagar: true });
  ok(elegido.kind === 'aviso' && /Publicaste sin apagar: la tipografía «Birds» sigue ACTIVA/.test(elegido.text), 'si eligió no apagarla: aviso, no falla');
  const apagada = resumenPublicacion(base({ fuentesApagadas: [{ id: 'b', nombre: 'Birds' }] }));
  ok(apagada.kind === 'ok' && /Se apagó en la web la tipografía «Birds»/.test(apagada.text), 'la que se apagó se dice');
  const noPudo = resumenPublicacion(base({ soloEnLaWeb: letra, fuentesSinApagarPorque: 'errores' }));
  ok(noPudo.kind === 'err' && /No se apagó porque antes tienen que quedar publicadas todas las de esta PC, y esta vez hubo errores/.test(noPudo.text), 'si no se pudo apagar: falla, con el motivo');
  const soloAviso = resumenPublicacion(base({ avisos: [aviso] }));
  ok(soloAviso.kind === 'aviso' && soloAviso.text.includes('no se entiende'), 'PUNTO 1b: publicación correcta pero la limpieza no pudo borrar: se muestra como aviso (ni "todo bien" ni "falló")');
  const sinCache = resumenPublicacion(base({ sinCacheLargo: [{ archivo: '50 (grande)', cacheControl: 'no-cache' }] }));
  ok(sinCache.kind === 'err' && !/La web los devuelve con caché de un año/.test(sinCache.text) && /50 \(grande\): la web lo devuelve sin caché largo \(no-cache\)/.test(sinCache.text), 'si la web no respetó el caché, no dice que sí');
  ok(resumenArchivos({ archivosSubidos: 0, archivosSinCambios: 0, archivosBorrados: 0 }) === 'Archivos: ninguno.', 'sin archivos: lo dice');
}

console.log('E. PUNTO 2b: modelos que la web tenía activos y esta PC no tiene');
{
  const uno = resumenPublicacion(base({ apagados: [{ id: 'rot_viejo', nombre: '86' }] }));
  ok(uno.kind === 'ok' && uno.text.includes('Se apagó en la web el modelo «86», que esta PC ya no tiene: el cliente deja de verlo. Su ficha y sus archivos quedan guardados.'), 'uno apagado: lo dice con nombre, y que su ficha y sus archivos quedan');
  const varios = resumenPublicacion(base({ apagados: [{ id: 'a', nombre: '9' }, { id: 'b', nombre: '86' }, { id: 'c', nombre: '100' }] }));
  ok(varios.text.includes('Se apagaron en la web 3 modelos que esta PC ya no tiene: «9», «86» y «100». El cliente deja de verlos. Sus fichas y archivos quedan guardados.'), 'varios: todos con nombre');
  const queda = resumenPublicacion(base({ activosSinApagar: [{ id: 'rot_viejo', nombre: '86' }] }));
  ok(queda.kind === 'err', 'un modelo que quedó ACTIVO en la web sin estar en esta PC se muestra como falla (no pasa desapercibido)');
  ok(/el modelo «86» sigue ACTIVO en la web y esta PC no lo tiene/.test(queda.text) && /ese pedido no se va a poder armar/.test(queda.text) && /«Publicar a la web» de nuevo para apagarlo/.test(queda.text), 'dice por qué importa y cómo se arregla');
  ok(!/Quitar de la web/.test(queda.text + uno.text), 'ya no se ofrece borrar la fila de la web');
  // Lo de esta PC no quedó publicado entero: lo confirmado NO se apagó (una sola línea, con los nombres y el porqué).
  const tres = [{ id: 'a', nombre: '12' }, { id: 'b', nombre: '201' }, { id: 'c', nombre: '202' }];
  const frenado = resumenPublicacion(base({ activosSinApagar: tres, sinApagarPorque: 'errores', errores: [{ nombre: '12', error: 'no subió' }] }));
  ok(frenado.kind === 'err' && frenado.text.includes('• Ojo: no se apagaron en la web los modelos «12», «201» y «202», que esta PC no tiene. Antes tienen que quedar publicados todos los modelos de esta PC, y esta vez hubo errores (están más abajo). Siguen ACTIVOS: un cliente los puede pedir y ese pedido no se va a poder armar. Cuando esté resuelto, tocá «Publicar a la web» de nuevo.'), 'no se apagó porque hubo errores: lo dice en una línea, con los nombres');
  ok((frenado.text.match(/Ojo:/g) || []).length === 1 && frenado.text.indexOf('Ojo: no se apagaron') < frenado.text.indexOf('• 12: no subió'), 'una sola línea (no una por modelo), y el error queda más abajo como dice');
  const faltan = resumenPublicacion(base({ activosSinApagar: [tres[0]], sinApagarPorque: 'faltan', faltanArchivos: [{ tipo: 'modelo', nombre: '5', tamanos: ['chico'] }] }));
  ok(faltan.text.includes('• Ojo: no se apagó en la web el modelo «12», que esta PC no tiene. Antes tienen que quedar publicados todos los modelos de esta PC, y esta vez faltan archivos (está más abajo). Sigue ACTIVO: un cliente lo puede pedir y ese pedido no se va a poder armar.'), 'no se apagó porque faltan archivos (uno solo, en singular)');
  ok(lineasApagados(base({ activosSinApagar: [tres[0]], sinApagarPorque: 'nada' }))[0].includes('y esta vez no se publicó ninguno. Sigue ACTIVO'), 'no se apagó porque no se publicó ningún modelo');
  ok(lineasApagados(base({ sinApagarPorque: 'errores' })).length === 0, 'si al final no quedó ninguno activo, no dice nada');
  // AGREGADO B. Eligió "Publicar sin apagar": que queden activos es lo que pidió.
  const elegido = resumenPublicacion(base({ activosSinApagar: tres }), { sinApagar: true });
  ok(elegido.kind === 'aviso' && elegido.text.includes('Publicaste sin apagar: siguen ACTIVOS en la web 3 modelos que esta PC no tiene: «12», «201» y «202». Un cliente los puede pedir y esos pedidos no se van a poder armar en esta PC.'), '"Publicar sin apagar": lo dice en una sola línea, con los nombres, y no como una falla');
  ok(!/Ojo:/.test(elegido.text) && (elegido.text.match(/ACTIVOS/g) || []).length === 1, 'sin una línea por modelo');
  const elegidoUno = resumenPublicacion(base({ activosSinApagar: [tres[0]] }), { sinApagar: true });
  ok(elegidoUno.kind === 'aviso' && elegidoUno.text.includes('Publicaste sin apagar: el modelo «12» sigue ACTIVO en la web y esta PC no lo tiene.'), 'en singular');
  ok(resumenPublicacion(base({ activosSinApagar: tres, errores: [{ nombre: '12', error: 'no subió' }] }), { sinApagar: true }).kind === 'err', 'si además hubo un error, sigue siendo una falla');
  ok(resumenPublicacion(base(), { sinApagar: true }).kind === 'ok', 'y si no quedó ninguno activo, todo bien');
  const frenadoIgual = resumenPublicacion(base({ activosSinApagar: tres, sinApagarPorque: 'nada' }), { sinApagar: true });
  ok(frenadoIgual.kind === 'err' && !/Publicaste sin apagar/.test(frenadoIgual.text), 'si el programa dice que algo lo frenó, vale eso y no "lo elegiste vos"');
  ok(resumenPublicacion(base({ activosSinApagar: tres })).kind === 'err', 'sin haberlo elegido, que queden activos sigue siendo una falla');
  // Eran muchos y no llegó la confirmación aparte: no se apagó ninguno.
  const muchos = resumenPublicacion(base({ activosSinApagar: tres, sinApagarPorque: 'muchos' }));
  ok(muchos.kind === 'err' && muchos.text.includes('• Ojo: no se apagó ninguno de los 3 modelos que esta PC no tiene («12», «201» y «202»): apagar tantos de una vez se confirma aparte y esa confirmación no llegó. Siguen ACTIVOS en la web.'), 'muchos sin la confirmación aparte: dice que no se apagó ninguno y por qué');
  ok((muchos.text.match(/Ojo:/g) || []).length === 1, 'en una sola línea');
  ok(lineasApagados(base()).length === 0, 'si no hay ninguno, no dice nada');
  ok(typeof modulo.resumenQuitar === 'undefined', 'se fue el texto de "quitar de la web" (ahora se apaga)');
}

console.log('F. La ventana usa estos textos');
{
  const fuente = fs.readFileSync(new URL('../../components/RotulosManagerModal.jsx', import.meta.url), 'utf8');
  ok(/const res = resumenPublicacion\(r, \{ sinApagar \}\);/.test(fuente) && /setFeedback\(\{ kind: res\.kind, text: res\.text \}\)/.test(fuente), 'RotulosManagerModal arma el resultado con resumenPublicacion');
  ok(/feedback\?\.kind === 'aviso' \? 'text-amber-300'/.test(fuente), 'y el aviso tiene su color (ámbar), distinto del error y del "todo bien"');
  ok(!/webQuitarModelo|rotulos-sobran-web|resumenQuitar/.test(fuente), 'ya no ofrece quitar (borrar) un modelo de la web');
}

console.log(`\n${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
