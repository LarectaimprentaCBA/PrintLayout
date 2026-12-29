// Lo que ve el operador después de "Publicar a la web" en Rótulos
// (src/rotulos/resumenPublicacion.js). De la orden "Publicar sin romper la web"
// (28/12/2026):
//   CASO 2: "La pantalla lo dice con nombre: a qué modelo le falta qué tamaño,
//           en esta PC."
//   CASO 1: que se entienda que los archivos de antes quedan un día más.
// Correr: node src/lib/__tests__/rotulosResumenPublicacion.test.mjs

import fs from 'node:fs';
import { resumenPublicacion, resumenArchivos, lineaEnEspera, lineasFaltan, resumenQuitar } from '../../rotulos/resumenPublicacion.js';

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };

// Lo que devuelve el main cuando todo sale bien.
const base = (extra = {}) => ({
  ok: true, total: 91, publicados: 91, saltados: [], errores: [], fuentesTotal: 5, fuentesPublicadas: 5, fuentesErrores: [],
  archivosSubidos: 278, archivosSinCambios: 0, archivosBorrados: 0, archivosEnEspera: 29,
  cacheControl: 'max-age=31536000', sinCacheLargo: [], avisos: [], faltanArchivos: [], soloEnLaWeb: [], ...extra,
});

console.log('A. Publicación que salió bien (la primera con esta versión)');
{
  const r = resumenPublicacion(base());
  const lineas = r.text.split('\n');
  ok(r.kind === 'ok', 'se muestra como correcta');
  ok(lineas[0] === 'Publicación a la web: 91 modelo(s), 5 fuente(s).', `primera línea: "${lineas[0]}"`);
  ok(lineas[1] === 'Archivos: 278 subidos. La web los devuelve con caché de un año (max-age=31536000).', `archivos: "${lineas[1]}"`);
  ok(/^Quedan 29 archivos de antes un día más en la web/.test(lineas[2]) && /Se borran solos en la próxima publicación, pasado un día\.$/.test(lineas[2]), `CASO 1: dice que los de antes quedan un día: "${lineas[2]}"`);
  ok(lineas.length === 3 && r.sobran.length === 0, 'y nada más');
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

console.log('D. Errores, avisos y lo que sobra en la web');
{
  const r = resumenPublicacion(base({
    publicados: 90,
    errores: [{ nombre: '33', error: 'el archivo se subió pero su dirección no responde (400); en la web quedó todo como estaba' }],
    avisos: ['No se pudieron revisar los archivos viejos de rotulos-modelos (tiempo agotado): no se borró ninguno.'],
    soloEnLaWeb: [{ tipo: 'modelo', nombre: '86', id: 'rot_viejo' }, { tipo: 'tipografía', nombre: 'Pacifico', id: 'font_z' }],
  }));
  ok(r.kind === 'err' && /90 modelo\(s\), 1 con error/.test(r.text), 'un modelo con error: se muestra como falla');
  ok(r.text.includes('• 33: el archivo se subió pero su dirección no responde'), 'con el nombre del modelo y el motivo');
  ok(r.text.includes('• No se pudieron revisar los archivos viejos'), 'los avisos de la limpieza van en la lista');
  ok(JSON.stringify(r.sobran) === '[{"id":"rot_viejo","nombre":"86"}]', 'sobran = solo los MODELOS que están en la web y no acá (los que se pueden quitar)');
  ok(/el modelo «86» está en la web pero no en el catálogo de esta PC/.test(r.text) && /«Quitar de la web»/.test(r.text), 'y dice cómo quitarlo');
  ok(/la tipografía «Pacifico» está en la web pero no en el catálogo de esta PC/.test(r.text), 'la tipografía se avisa (no se quita desde acá)');
  const solo = resumenPublicacion(base({ soloEnLaWeb: [{ tipo: 'modelo', nombre: '86', id: 'rot_viejo' }] }));
  ok(solo.kind === 'ok' && solo.sobran.length === 1, 'que sobre un modelo en la web no es una falla de la publicación');
  const sinCache = resumenPublicacion(base({ sinCacheLargo: [{ archivo: '50 (grande)', cacheControl: 'no-cache' }] }));
  ok(sinCache.kind === 'err' && !/La web los devuelve con caché de un año/.test(sinCache.text) && /50 \(grande\): la web lo devuelve sin caché largo \(no-cache\)/.test(sinCache.text), 'si la web no respetó el caché, no dice que sí');
  ok(resumenArchivos({ archivosSubidos: 0, archivosSinCambios: 0, archivosBorrados: 0 }) === 'Archivos: ninguno.', 'sin archivos: lo dice');
}

console.log('E. Después de quitar de la web');
{
  ok(resumenQuitar({ nombre: '86', yaNoEstaba: false, archivosEnEspera: 3, aviso: '' }) === 'Se quitó de la web el modelo «86». Sus archivos quedan un día más y después se borran solos, en la próxima publicación.', 'dice qué se quitó y qué pasa con los archivos');
  ok(resumenQuitar({ nombre: '86', yaNoEstaba: true }) === 'El modelo «86» ya no estaba en la web.', 'si ya no estaba, lo dice');
  ok(/Se quitó de la web el modelo «86»\. No se pudieron revisar/.test(resumenQuitar({ nombre: '86', yaNoEstaba: false, aviso: 'No se pudieron revisar los archivos viejos…' })), 'si la limpieza no terminó, lo agrega');
}

console.log('F. La ventana usa estos textos');
{
  const fuente = fs.readFileSync(new URL('../../components/RotulosManagerModal.jsx', import.meta.url), 'utf8');
  ok(/const res = resumenPublicacion\(r\);/.test(fuente) && /setSobranWeb\(res\.sobran\)/.test(fuente), 'RotulosManagerModal arma el resultado con resumenPublicacion');
  ok(/data-aviso="rotulos-sobran-web"/.test(fuente) && /api\.webQuitarModelo\(item\.id\)/.test(fuente), 'y ofrece quitar de la web lo que sobra');
}

console.log(`\n${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
