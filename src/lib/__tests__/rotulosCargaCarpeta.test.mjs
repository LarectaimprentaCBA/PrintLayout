// "Cargar carpeta" de rótulos: de la lista de archivos a los modelos guardados
// (src/rotulos/cargaCarpeta.js). La parte de lienzo (prepararArte) y el
// programa (api) son de mentira: acá se prueba qué se guarda, qué se borra y en
// qué orden.
// Correr: node src/lib/__tests__/rotulosCargaCarpeta.test.mjs

import fs from 'node:fs';
import {
  analizarCarpeta, guardarLote, materializarSlot, motivosDe, estadoDe, ordenParaRevisar, resumenLote,
  marcasDe, usaDetectado, faltaElegir, cambiaDeNombre, lineasDeLoQueCambia, sinParDe,
  elegirRecuadro, pedirElegir, separarDelCargado, deteccionDe,
  contestarSiEsElMismo, numerosRepetidos, preguntaSiEsElMismo,
} from '../../rotulos/cargaCarpeta.js';

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };

// ---- dobles de prueba ----
// Una "imagen" es un texto:  "<dibujo>|<confianza>|<tipo>|<notas>|<zona>"
//   dibujo = un número: la firma del arte son 480 valores iguales a ese número.
//   zona   = el color que hay donde va el nombre (si falta, el mismo número del
//            dibujo): dos artes con zona parecida "tienen lo mismo bajo el recuadro".
const img = (dibujo, confianza = 'alta', tipo = 'recuadro', notas = '', zona = '') => `${dibujo}|${confianza}|${tipo}|${notas}|${zona}`;
const firma = (n) => new Array(480).fill(Number(n));
// El mapa del arte (el de verdad lo arma mapaDeArte): todo de un color, sin dibujo.
const mapaLiso = (color) => ({ nx: 62, ny: 42, dibujo: new Uint8Array(62 * 42), color: new Uint8Array(62 * 42 * 3).fill(Number(color)) });
// El recuadro que "encuentra" el buscador en cada tamaño.
const CLAVES = ['grande', 'intermedio', 'chico'];
const cajas = { grande: { x: 6, y: 26, w: 48, h: 10, rotation: 0 }, intermedio: { x: 4, y: 12, w: 32, h: 5, rotation: 0 }, chico: { x: 9, y: 1.5, w: 28, h: 4, rotation: 0 } };
function crearPreparar() {
  const llamadas = [];
  const preparar = async (dataUrl, key, op = {}) => {
    llamadas.push({ dataUrl, key, ...op });
    const [dibujo, confianza, tipo, notas, zona] = String(dataUrl).split('|');
    if (dibujo === 'ROTA') throw new Error('imagen dañada');
    const girada = /girada/.test(notas || '');
    return {
      dataUrl: `arte(${dataUrl})`,
      ext: girada ? 'png' : (op.ext || 'png'),
      wPx: 734, hPx: 498,
      giro: op.giro === 'auto' ? (girada ? 270 : 0) : op.giro,
      vertical: girada ? 'izq' : null,
      textBox: { ...cajas[key], ...(girada ? { rotation: -90 } : {}) },
      tipo, confianza,
      incluyeRecuadro: tipo === 'recuadro',
      notas: { girada, sangrado: /sangrado/.test(notas || ''), rara: /rara/.test(notas || '') },
      thumb: `mini(${dibujo})`,
      firma: firma(dibujo),
      mapa: op.conMapa ? mapaLiso(zona || dibujo) : null,
    };
  };
  return { preparar, llamadas };
}

// La carpeta: { '12': { grande: img(...), intermedio: ..., chico: ... } }
function crearMundo({ carpeta = {}, catalogo = [], fallaGuardar = [], respaldoFalla = false } = {}) {
  const archivos = new Map();
  const modelos = Object.keys(carpeta).map((numero) => {
    const a = {};
    for (const [key, contenido] of Object.entries(carpeta[numero])) {
      const rel = `${numero}-${key}.png`;
      archivos.set(rel, contenido);
      a[key] = { rel, nombre: rel, bytes: 10, ext: 'png' };
    }
    return { numero, archivos: a };
  });
  const guardado = catalogo.map((m) => ({ ...m }));
  const hechos = [];
  let serie = 0;
  const api = {
    carpetaLeer: async (rel) => {
      if (!archivos.has(rel)) return { ok: false, error: 'no está' };
      return { ok: true, dataUrl: archivos.get(rel), ext: 'png' };
    },
    readImage: async ({ modelId, arteFile }) => {
      const m = catalogo.find((x) => x.id === modelId);
      const arte = m?.artes?.[arteFile] || m?.arte;
      return arte ? { ok: true, dataUrl: arte } : { ok: false };
    },
    modelsRespaldar: async () => {
      hechos.push('respaldo');
      return respaldoFalla ? { ok: false, error: 'disco lleno' } : { ok: true, carpeta: 'C:/respaldos/modelos-x', modelos: guardado.length };
    },
    modelSave: async (m) => {
      if (fallaGuardar.includes(m.nombre)) { hechos.push(`falla:${m.nombre}`); return { ok: false, error: 'sin lugar en el disco' }; }
      const id = m.id || `nuevo${++serie}`;
      const i = guardado.findIndex((x) => x.id === id);
      // (como el programa de verdad: el tamaño marcado "conservar" queda como estaba)
      const sizes = {};
      for (const [k, s] of Object.entries(m.sizes || {})) sizes[k] = s.conservar ? { ...(guardado[i]?.sizes?.[k] || {}), conservado: true } : s;
      const fila = { ...m, sizes, id };
      if (i >= 0) guardado[i] = fila; else guardado.push(fila);
      hechos.push(`guarda:${m.nombre}`);
      return { ok: true, model: fila };
    },
    modelRemove: async (id) => {
      const i = guardado.findIndex((x) => x.id === id);
      if (i >= 0) guardado.splice(i, 1);
      hechos.push(`borra:${id}`);
      return { ok: true };
    },
    modelsOrdenar: async (ids) => {
      hechos.push(`ordena:${ids.join(',')}`);
      const orden = new Map(ids.map((id, n) => [id, n]));
      guardado.sort((a, b) => (orden.has(a.id) ? orden.get(a.id) : 1e9) - (orden.has(b.id) ? orden.get(b.id) : 1e9));
      return { ok: true };
    },
  };
  return { api, listado: { carpeta: 'C:/modelos', modelos, ignorados: [] }, guardado, hechos, catalogo };
}
const viejo = (id, nombre, dibujo) => ({ id, nombre, arte: img(dibujo), sizes: { grande: { arteFile: 'grande.png', ext: 'png' } } });
const tres = (dibujo, confianza = 'alta', tipo = 'recuadro', notas = '') => ({ grande: img(dibujo, confianza, tipo, notas), intermedio: img(dibujo, confianza, tipo, notas), chico: img(dibujo, confianza, tipo, notas) });

console.log('A. Analizar la carpeta');
{
  const mundo = crearMundo({
    carpeta: {
      1: tres(10),
      2: { ...tres(60, 'alta', 'libre'), chico: img(60, 'baja', 'nada') },
      3: { grande: img(120), chico: img(120) },
      41: { ...tres(200), grande: img(200, 'alta', 'recuadro', 'girada'), intermedio: img(200, 'alta', 'recuadro', 'sangrado') },
    },
  });
  const { preparar, llamadas } = crearPreparar();
  const avances = [];
  const r = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, preparar, onProgreso: (h, t) => avances.push(`${h}/${t}`) });
  const it = (n) => r.items.find((i) => i.numero === String(n));
  ok(r.items.length === 4 && r.sinPar.length === 0, 'un item por modelo');
  ok(estadoDe(it(1)) === 'listo' && motivosDe(it(1)).length === 0, 'el 1 (todo claro) queda listo');
  ok(estadoDe(it(2)) === 'revisar' && /chico/.test(motivosDe(it(2)).join(' ')), `el 2 queda para revisar y dice por qué (${motivosDe(it(2)).join(' | ')})`);
  ok(estadoDe(it(3)) === 'revisar' && /falta el mediano/.test(motivosDe(it(3)).join(' ')) && it(3).slots.intermedio === null, 'el 3 (falta el mediano) queda para revisar');
  ok(JSON.stringify(marcasDe(it(1))) === '{"grande":true,"intermedio":true,"chico":true}' && JSON.stringify(marcasDe(it(2))) === '{"grande":false,"intermedio":false,"chico":false}', 'PUNTO 4: "el arte ya trae el recuadro" sale de lo que se encontró, tamaño por tamaño');
  ok(CLAVES.every((k) => usaDetectado(it(1).slots[k]) && it(1).slots[k].anterior === null && !it(1).slots[k].duda), 'en un modelo nuevo el recuadro es el que encontró el buscador');
  ok(it(41).slots.grande.giro === 270 && it(41).slots.grande.textBox.rotation === -90 && it(41).slots.grande.vertical === 'izq', 'el vertical llega girado, con la caja a -90°');
  ok(it(1).slots.grande.dataUrl === null && it(1).slots.grande.thumb === 'mini(10)' && it(1).slots.grande.rel === '1-grande.png', 'no guarda las imágenes enteras en memoria: la miniatura y de dónde sale');
  ok(llamadas.every((l) => l.giro === 'auto'), 'cada imagen se prepara con giro automático');
  ok(avances[0] === '0/4' && avances[avances.length - 1] === '4/4', `avisa el avance (${avances[0]} … ${avances[avances.length - 1]})`);
  const res = resumenLote(r.items);
  ok(res.total === 4 && res.listos === 2 && res.revisar === 2 && res.fuera === 0, `resumen: ${res.listos} listos, ${res.revisar} para revisar`);
  ok(res.girados.join(',') === '41' && res.conSangrado === 1 && res.yaCargados === 0, 'dice cuál giró y a cuántos les agregó sangrado');
  ok(ordenParaRevisar(r.items).map((i) => i.numero).join(',') === '2,3,1,41', 'la lista muestra primero los que hay que mirar');

  it(2).revisado = true;
  ok(estadoDe(it(2)) === 'listo', '"Está bien así" lo pasa a listo');
  it(3).incluir = false;
  ok(estadoDe(it(3)) === 'fuera' && resumenLote(r.items).fuera === 1, '"No cargar" lo deja afuera');
  ok(ordenParaRevisar(r.items).map((i) => i.numero).join(',') === '1,2,41,3', 'y lo manda al final');
}

console.log('B. Imagen que no se puede leer y cancelar');
{
  const mundo = crearMundo({ carpeta: { 5: { ...tres(30), intermedio: img('ROTA') }, 6: { grande: img('ROTA') } } });
  const { preparar } = crearPreparar();
  const r = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, preparar });
  const it5 = r.items.find((i) => i.numero === '5'); const it6 = r.items.find((i) => i.numero === '6');
  ok(it5.incluir && it5.slots.intermedio === null && it5.fallas.length === 1 && /5-intermedio\.png: imagen dañada/.test(it5.fallas[0]), 'la imagen dañada se nombra y el modelo sigue con las otras');
  ok(estadoDe(it5) === 'revisar', 'y queda para revisar');
  ok(it6.incluir === false && estadoDe(it6) === 'fuera', 'un modelo sin ninguna imagen sana queda afuera');

  let vueltas = 0;
  const cancelado = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, preparar, sigue: () => ++vueltas < 2 });
  ok(cancelado === null, 'cancelar a mitad de camino no devuelve nada a medias');
}

console.log('C. Los que ya estaban cargados');
{
  const mundo = crearMundo({
    carpeta: { 15: tres(40), 92: tres(80), 7: tres(160) },
    catalogo: [viejo('rot_15', '15', 44), viejo('rot_86', '86', 80), viejo('rot_99', '99', 250), { id: 'rot_sinarte', nombre: '3', sizes: {} }],
  });
  const { preparar } = crearPreparar();
  const r = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, modelosCargados: mundo.catalogo, preparar });
  const it = (n) => r.items.find((i) => i.numero === String(n));
  ok(it(15).idExistente === 'rot_15', 'mismo número y dibujo parecido: es el que ya estaba');
  ok(it(92).idExistente === 'rot_86', 'el "86" de antes es el "92" de la carpeta (mismo dibujo): conserva su identidad');
  ok(it(7).idExistente === null, 'uno nuevo no se confunde con ninguno');
  ok(r.sinPar.map((m) => m.nombre).sort().join(',') === '3,99', `dice cuáles de antes no vienen en la carpeta (${r.sinPar.map((m) => m.nombre).join(',')})`);
  ok(resumenLote(r.items).yaCargados === 2, 'y cuántos ya estaban');
}

console.log('D. Guardar: reemplaza el catálogo');
{
  const mundo = crearMundo({
    carpeta: { 15: tres(40), 92: tres(80), 7: tres(160, 'alta', 'libre'), 100: tres(220) },
    catalogo: [viejo('rot_15', '15', 44), viejo('rot_86', '86', 80), viejo('rot_99', '99', 250)],
  });
  const { preparar } = crearPreparar();
  const { items } = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, modelosCargados: mundo.catalogo, preparar });
  items.find((i) => i.numero === '100').incluir = false; // "No cargar"
  const r = await guardarLote({ api: mundo.api, items, modelosCargados: mundo.catalogo, borrarLosDemas: true, preparar });
  ok(r.guardados === 3 && r.errores.length === 0 && !r.error, `guardó los 3 marcados (${r.guardados})`);
  ok(mundo.hechos[0] === 'respaldo' && r.respaldo === 'C:/respaldos/modelos-x', 'lo primero: la copia de resguardo');
  ok(mundo.hechos.slice(1, 4).join(' ') === 'guarda:7 guarda:15 guarda:92', `guarda por número (${mundo.hechos.slice(1, 4).join(' ')})`);
  ok(r.borrados === 1 && mundo.hechos.includes('borra:rot_99'), 'borra el de antes que no viene en la carpeta');
  ok(!mundo.hechos.includes('borra:rot_86') && !mundo.hechos.includes('borra:rot_15'), 'no borra los que son el mismo dibujo');
  ok(mundo.hechos.indexOf('borra:rot_99') > mundo.hechos.indexOf('guarda:92'), 'y borra recién después de guardar todo');
  ok(mundo.guardado.map((m) => `${m.nombre}=${m.id}`).join(' ') === '7=nuevo1 15=rot_15 92=rot_86', `el catálogo queda por número, con las identidades de antes (${mundo.guardado.map((m) => `${m.nombre}=${m.id}`).join(' ')})`);
  const m92 = mundo.guardado.find((m) => m.nombre === '92');
  ok(Object.keys(m92.sizes).join(',') === 'grande,intermedio,chico', 'cada modelo con sus tres tamaños');
  ok(m92.sizes.grande.dataUrl === `arte(${img(80)})` && m92.sizes.grande.wPx === 734 && m92.sizes.grande.ext === 'png', 'el arte se vuelve a armar desde el archivo al guardar');
  ok(JSON.stringify(m92.sizes.grande.cutMm) === '{"w":60,"h":40,"radius":3.15}' && JSON.stringify(m92.sizes.chico.cutMm) === '{"w":40,"h":7,"radius":1.47}', 'con las medidas de corte de siempre');
  ok(JSON.stringify(m92.sizes.intermedio.textBox) === JSON.stringify(cajas.intermedio), 'y el recuadro del nombre que se encontró');
  ok(m92.thumb === 'mini(80)' && m92.arteIncluyeRecuadro === true && mundo.guardado.find((m) => m.nombre === '7').arteIncluyeRecuadro === false, 'miniatura y "el arte ya incluye el recuadro"');
}

console.log('D2. Una carpeta sin el grande, o con otro dibujo, no duplica el modelo');
{
  const tams = (o = {}) => Object.fromEntries(CLAVES.map((k) => [k, { arteFile: `${k}.png`, ext: 'png', textBox: { ...cajas[k] }, ...(o[k] || {}) }]));
  const cargado = (id, nombre, arte, o) => ({ id, nombre, arte, thumb: `mini-vieja-${nombre}`, arteIncluyeRecuadro: false, sizes: tams(o) });
  const catalogo = () => [
    cargado('rot_30', '30', img(40), { grande: { textBox: { x: 1, y: 2, w: 30, h: 9, rotation: 0 }, arteIncluyeRecuadro: true } }),
    cargado('rot_20', '20', img(90)), cargado('rot_24', '24', img(200)), cargado('rot_86', '86', img(150)),
  ];
  const mundo = crearMundo({
    carpeta: { 30: { intermedio: img(41) }, 20: { grande: img(130), intermedio: img(130), chico: img(130) }, 24: { grande: img(10), intermedio: img(10), chico: img(10) }, 92: { grande: img(150), intermedio: img(150), chico: img(150) }, 86: { grande: img(60), intermedio: img(60), chico: img(60) } },
    catalogo: catalogo(),
  });
  const { preparar } = crearPreparar();
  const { items, sinPar } = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, modelosCargados: catalogo(), preparar });
  const it = (n) => items.find((x) => x.numero === String(n));
  ok(it(30).idExistente === 'rot_30' && it(20).idExistente === 'rot_20' && it(24).idExistente === 'rot_24' && sinPar.length === 0, 'sin el grande, repintado o con otro dibujo: por defecto es el modelo que ya tiene ese número');
  ok(it(92).idExistente === 'rot_86' && !it(92).porNumero && !it(86).idExistente && !preguntaSiEsElMismo(it(86)), 'el dibujo manda: el 86 que pasó a ser el 92 no se le asigna al 86 nuevo');
  ok([30, 20, 24].every((n) => preguntaSiEsElMismo(it(n)) && estadoDe(it(n)) === 'revisar' && /¿es el mismo\?/.test(motivosDe(it(n))[0])) && !preguntaSiEsElMismo(it(92)), 'y la pantalla pregunta en esos (no en el que se reconoció por el dibujo)');
  ok(it(30).quedan.join() === 'grande,chico' && it(30).marcasQueQuedan.grande === true, 'del 30 se conservan el grande y el chico');
  ok(resumenLote(items).porNumero.join() === '20,24,30' || resumenLote(items).porNumero.slice().sort().join() === '20,24,30', 'el resumen los cuenta');
  ok(lineasDeLoQueCambia(resumenLote(items)).some((l) => /se toman como el modelo que ya está cargado con ese número/.test(l)), 'y lo dice arriba de la lista');
  ok(numerosRepetidos(items, mundo.guardado).length === 0, 'así no queda ningún número repetido');
  const r = await guardarLote({ api: mundo.api, items, modelosCargados: catalogo(), preparar });
  ok(r.errores.length === 0 && mundo.guardado.length === 5 && new Set(mundo.guardado.map((m) => m.nombre)).size === 5, `el catálogo pasa de 4 a 5 (solo el 86 nuevo), sin repetidos (${mundo.guardado.map((m) => m.nombre).join(' ')})`);
  const g30 = mundo.guardado.find((m) => m.id === 'rot_30');
  ok(g30.sizes.grande.conservado === true && g30.sizes.chico.conservado === true && g30.sizes.intermedio.dataUrl === `arte(${img(41)})` && g30.thumb === 'mini-vieja-30', 'del 30 cambia solo el mediano, y la miniatura sigue siendo la del grande');
  // "No, es otro" y vuelta atrás.
  const no = contestarSiEsElMismo(it(24), false);
  ok(no.idExistente === null && preguntaSiEsElMismo(no) && estadoDe(no) === 'listo' && CLAVES.every((k) => !no.slots[k].anterior), '«No, es otro»: entra como modelo nuevo y ya no queda para revisar');
  const con24 = items.map((x) => (x.numero === '24' ? no : x));
  ok(numerosRepetidos(con24, catalogo()).join() === '24' && sinParDe(con24, catalogo()).map((m) => m.id).join() === 'rot_24', 'y el 24 queda repetido: se nombra antes de guardar');
  ok(numerosRepetidos(con24, catalogo(), true).length === 0, 'salvo que se borren los que no vienen');
  ok(numerosRepetidos(con24.map((x) => (x.numero === '24' ? { ...x, incluir: false } : x)), catalogo()).length === 0, 'o que ese no se cargue');
  const si = contestarSiEsElMismo(no, true);
  ok(si.idExistente === 'rot_24' && si.respondido && preguntaSiEsElMismo(si) && JSON.stringify(si.slots.grande.anterior) === JSON.stringify(it(24).slots.grande.anterior), '«Sí» después del «No»: vuelve a ser el que ya estaba, con su recuadro');
  ok(contestarSiEsElMismo(it(30), true).idExistente === 'rot_30' && !motivosDe(contestarSiEsElMismo(it(30), true)).some((m) => /mismo/.test(m)), '«Sí» de una: queda contestado');
  // Renombrar por el dibujo encima de un número que ya usa otro.
  ok(numerosRepetidos([{ numero: '24', incluir: true, idExistente: 'rot_86', slots: { grande: {} } }], catalogo()).join() === '24', 'también se nombra si el que se renombra pisa el número de otro');
  const src = fs.readFileSync(new URL('../../components/RotulosManagerModal.jsx', import.meta.url), 'utf8');
  ok(/const repetidos = numerosRepetidos\(lote\.items, models, !!lote\.borrarLosDemas\);/.test(src) && /quedan REPETIDOS/.test(src), 'la confirmación final nombra los números repetidos');
}

console.log('E. Lo que corrigió el operador');
{
  const mundo = crearMundo({ carpeta: { 8: tres(50, 'baja', 'nada') } });
  const { preparar, llamadas } = crearPreparar();
  const { items } = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, preparar });
  const it = items[0];
  // En la revisión: movió la caja del grande, giró el mediano y tildó "el arte ya trae el recuadro" en dos tamaños.
  it.slots.grande = { ...it.slots.grande, textBox: { x: 1, y: 2, w: 30, h: 8, rotation: 0 }, aMano: true, incluye: true };
  it.slots.intermedio = { ...it.slots.intermedio, giro: 90, dataUrl: 'arte-girado-a-mano', wPx: 498, hPx: 262, ext: 'png', incluye: true };
  it.revisado = true;
  llamadas.length = 0;
  const r = await guardarLote({ api: mundo.api, items, preparar });
  const m = mundo.guardado[0];
  ok(r.guardados === 1 && !mundo.hechos.includes('respaldo'), 'catálogo vacío: guarda sin copia de resguardo (no hay nada que resguardar)');
  ok(JSON.stringify(m.sizes.grande.textBox) === '{"x":1,"y":2,"w":30,"h":8,"rotation":0}', 'guarda la caja que puso el operador');
  ok(m.sizes.intermedio.dataUrl === 'arte-girado-a-mano' && m.sizes.intermedio.wPx === 498, 'y la imagen como la dejó (no la vuelve a armar)');
  ok(llamadas.length === 2 && llamadas.every((l) => l.key !== 'intermedio'), 'solo vuelve a armar las que no tocó');
  ok(m.sizes.grande.arteIncluyeRecuadro === true && m.sizes.intermedio.arteIncluyeRecuadro === true && m.sizes.chico.arteIncluyeRecuadro === false, 'PUNTO 4: respeta el tilde de cada tamaño');
  ok(m.arteIncluyeRecuadro === true, 'y la marca del modelo (la que lee la web vieja) es la de la mayoría de sus tamaños');
  ok(JSON.stringify(m.sizes.grande.deteccion) === '{"tipo":"mano","confianza":"alta","visto":true}', 'PUNTO 5: el que acomodó a mano queda anotado como visto');
  ok(JSON.stringify(m.sizes.chico.deteccion) === '{"tipo":"nada","confianza":"baja","visto":true}' && r.paraRevisar === 0, 'PUNTO 5: el que no tenía lugar claro pero él dio por bueno ("Está bien así") queda visto: no va a la lista');

  const slot = { ...it.slots.chico, giro: 180 };
  llamadas.length = 0;
  const arte = await materializarSlot({ api: mundo.api, slot, key: 'chico', preparar });
  ok(llamadas[0].giro === 180 && arte.original.dataUrl === img(50, 'baja', 'nada') && arte.dataUrl.startsWith('arte('), 'al rearmar usa el giro guardado y trae también el original');
  let error = null;
  try { await materializarSlot({ api: mundo.api, slot: { rel: 'ya-no-esta.png', archivo: 'ya-no-esta.png', giro: 0 }, key: 'chico', preparar }); } catch (e) { error = e.message; }
  ok(error !== null, 'si el archivo ya no está, lo dice');
}

console.log('F. Si algo falla, no se borra nada');
{
  const mundo = crearMundo({
    carpeta: { 15: tres(40), 7: tres(160), 20: tres(210) },
    catalogo: [viejo('rot_15', '15', 44), viejo('rot_99', '99', 250)],
    fallaGuardar: ['7'],
  });
  const { preparar } = crearPreparar();
  const { items } = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, modelosCargados: mundo.catalogo, preparar });
  const r = await guardarLote({ api: mundo.api, items, modelosCargados: mundo.catalogo, borrarLosDemas: true, preparar });
  ok(r.guardados === 2 && r.errores.length === 1 && r.errores[0].numero === '7' && /sin lugar/.test(r.errores[0].error), 'dice cuál no se pudo guardar y por qué');
  ok(mundo.hechos.includes('guarda:20'), 'sigue con los demás');
  ok(r.borrados === 0 && !mundo.hechos.some((h) => h.startsWith('borra:')) && mundo.guardado.some((m) => m.id === 'rot_99'), 'y NO borra los de antes');
}
{
  const mundo = crearMundo({ carpeta: { 15: tres(40) }, catalogo: [viejo('rot_15', '15', 44), viejo('rot_99', '99', 250)], respaldoFalla: true });
  const { preparar } = crearPreparar();
  const { items } = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, modelosCargados: mundo.catalogo, preparar });
  const r = await guardarLote({ api: mundo.api, items, modelosCargados: mundo.catalogo, borrarLosDemas: true, preparar });
  ok(/copia de resguardo/.test(r.error || '') && /disco lleno/.test(r.error) && r.guardados === 0, `sin copia de resguardo no guarda nada (${r.error})`);
  ok(mundo.hechos.join(' ') === 'respaldo' && mundo.guardado.length === 2, 'no tocó el catálogo');
}
{
  const mundo = crearMundo({ carpeta: { 15: tres(40) }, catalogo: [viejo('rot_15', '15', 44), viejo('rot_99', '99', 250)] });
  const { preparar } = crearPreparar();
  const { items } = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, modelosCargados: mundo.catalogo, preparar });
  const r = await guardarLote({ api: mundo.api, items, modelosCargados: mundo.catalogo, borrarLosDemas: false, preparar });
  ok(r.guardados === 1 && r.borrados === 0 && mundo.guardado.some((m) => m.id === 'rot_99'), 'con "borrar los demás" apagado, los de antes quedan');
  ok(mundo.guardado[0].id === 'rot_15', 'y los de la carpeta pasan adelante');

  items[0].incluir = false;
  const nada = await guardarLote({ api: mundo.api, items, modelosCargados: mundo.catalogo, borrarLosDemas: true, preparar });
  ok(/No hay modelos/.test(nada.error || '') && mundo.guardado.length === 2, 'sin modelos marcados no guarda ni borra nada');
}
{
  // El modelo de la carpeta que es el mismo dibujo de uno cargado, pero el operador puso "No cargar":
  // el que ya estaba NO se borra (es ese mismo modelo).
  const mundo = crearMundo({ carpeta: { 15: tres(40), 7: tres(160) }, catalogo: [viejo('rot_15', '15', 44), viejo('rot_99', '99', 250)] });
  const { preparar } = crearPreparar();
  const { items } = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, modelosCargados: mundo.catalogo, preparar });
  items.find((i) => i.numero === '15').incluir = false;
  const r = await guardarLote({ api: mundo.api, items, modelosCargados: mundo.catalogo, borrarLosDemas: true, preparar });
  ok(r.guardados === 1 && r.borrados === 1 && mundo.guardado.some((m) => m.id === 'rot_15') && !mundo.guardado.some((m) => m.id === 'rot_99'), '"No cargar" sobre uno que ya estaba lo deja como estaba (no lo borra)');
}

// ---- ENTREGA 2: los que ya estaban conservan lo que se les ajustó a mano ----
// Un modelo cargado, con su recuadro puesto a mano en cada tamaño.
const aMano = { grande: { x: 5, y: 20, w: 49, h: 16, rotation: 0 }, intermedio: { x: 3, y: 6, w: 33, h: 10, rotation: 0 }, chico: { x: 3, y: 1, w: 35, h: 5, rotation: 0 } };
const cargado = (id, nombre, dibujo, extra = {}) => ({
  id, nombre, arteIncluyeRecuadro: false,
  arte: img(dibujo),
  sizes: Object.fromEntries(CLAVES.map((k) => [k, { arteFile: `${k}.png`, ext: 'png', textBox: aMano[k] }])),
  ...extra,
});

console.log('G. PUNTO 3: el modelo que ya estaba conserva recuadro, marca y tamaños');
{
  const viejo50 = cargado('rot_50', '50', 44, { arteIncluyeRecuadro: true });
  viejo50.sizes.intermedio.arteIncluyeRecuadro = false; // en el mediano, la marca propia
  viejo50.sizes.grande.deteccion = { tipo: 'mano', confianza: 'alta', visto: true };
  const mundo = crearMundo({
    carpeta: { 50: { grande: img(40), intermedio: img(40) } }, // el chico NO viene
    catalogo: [viejo50],
  });
  const { preparar, llamadas } = crearPreparar();
  const r = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, modelosCargados: mundo.catalogo, preparar });
  const it = r.items[0];
  ok(it.idExistente === 'rot_50' && it.nombreAnterior === '50' && !cambiaDeNombre(it), 'es el que ya estaba (mismo número)');
  ok(JSON.stringify(it.slots.grande.textBox) === JSON.stringify(aMano.grande) && JSON.stringify(it.slots.intermedio.textBox) === JSON.stringify(aMano.intermedio), 'el recuadro que queda es el de antes, no el detectado');
  ok(JSON.stringify(it.slots.grande.detectado.textBox) === JSON.stringify(cajas.grande) && it.slots.grande.eleccion === 'anterior' && !it.slots.grande.duda && !usaDetectado(it.slots.grande), 'lo detectado queda guardado al costado, sin usarse');
  ok(it.slots.grande.incluye === true && it.slots.intermedio.incluye === false, 'la marca que queda es la de antes (la del modelo, o la propia del tamaño)');
  ok(JSON.stringify(it.quedan) === '["chico"]' && it.slots.chico === null && it.marcasQueQuedan.chico === true, 'el chico no vino en la carpeta: queda anotado como "se conserva"');
  ok(estadoDe(it) === 'listo' && motivosDe(it).length === 0, 'y NO queda para revisar por "falta el chico"');
  const viejas = llamadas.filter((l) => l.sangrado === false);
  ok(viejas.length === 2 && viejas.every((l) => l.giro === 0 && l.conMapa === true), 'el arte de antes se mira tal cual se imprimía (sin girarlo ni agregarle sangrado)');
  const res = resumenLote(r.items);
  ok(res.yaCargados === 1 && res.porElegir === 0 && res.quedan === 1 && res.renombrados.length === 0, 'resumen: 1 ya cargado, nada por elegir, 1 tamaño que queda');
  const lineas = lineasDeLoQueCambia(res);
  ok(lineas.length === 1 && lineas[0] === '1 modelo ya estaba cargado (mismo dibujo). Se le cambia SOLO el dibujo: el recuadro del nombre, la marca «el arte ya trae el recuadro» y los tamaños que no vienen en la carpeta quedan como estaban. Antes se guarda una copia.', `la pantalla dice exactamente qué se conserva y qué se cambia: "${lineas[0]}"`);

  const g = await guardarLote({ api: mundo.api, items: r.items, modelosCargados: mundo.catalogo, preparar });
  const m = mundo.guardado[0];
  ok(g.guardados === 1 && m.id === 'rot_50' && g.paraRevisar === 0, 'se guarda sobre el mismo modelo');
  ok(m.sizes.grande.dataUrl === `arte(${img(40)})` && JSON.stringify(m.sizes.grande.textBox) === JSON.stringify(aMano.grande), 'cambia el dibujo; el recuadro queda');
  ok(m.sizes.grande.arteIncluyeRecuadro === true && m.sizes.intermedio.arteIncluyeRecuadro === false, 'la marca de cada tamaño queda');
  ok(m.sizes.chico.conservado === true && JSON.stringify(m.sizes.chico.textBox) === JSON.stringify(aMano.chico) && m.sizes.chico.arteFile === 'chico.png', 'el chico (que no vino) queda como estaba: se manda "conservar", no se quita');
  ok(m.arteIncluyeRecuadro === true, 'la marca del modelo: la mayoría de sus tamaños (grande y chico sí, mediano no)');
  ok(JSON.stringify(m.sizes.grande.deteccion) === '{"tipo":"mano","confianza":"alta","visto":true}' && m.sizes.intermedio.deteccion === null, 'lo que se sabía de cada recuadro se conserva (y del que no se sabía nada, nada)');
}

console.log('H. PUNTO 3: el dibujo cambió donde iba el nombre → se muestran los dos y elige');
{
  const mundo = crearMundo({
    // mismo número y dibujo parecido (firma 40 contra 44), pero bajo el recuadro ahora hay otra cosa
    carpeta: { 50: { grande: img(40, 'alta', 'recuadro', '', 200), intermedio: img(40, 'alta', 'recuadro', '', 44), chico: img(40, 'baja', 'nada', '', 120) } },
    catalogo: [cargado('rot_50', '50', 44)],
  });
  const { preparar } = crearPreparar();
  const r = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, modelosCargados: mundo.catalogo, preparar });
  let it = r.items[0];
  ok(it.slots.grande.duda && faltaElegir(it.slots.grande) && it.slots.grande.cambio.color > 100, `en el grande el color bajo el recuadro cambió (${it.slots.grande.cambio.color}): hay que elegir`);
  ok(!it.slots.intermedio.duda && it.slots.intermedio.cambio.color === 0, 'en el mediano no cambió: queda el de antes sin preguntar');
  ok(it.slots.chico.duda, 'en el chico también cambió');
  ok(JSON.stringify(it.slots.grande.textBox) === JSON.stringify(aMano.grande), 'mientras no elija, queda el de antes');
  ok(estadoDe(it) === 'revisar' && motivosDe(it).join(' | ') === 'grande: el dibujo cambió donde iba el nombre, elegí qué recuadro queda | chico: el dibujo cambió donde iba el nombre, elegí qué recuadro queda', `queda para revisar y dice por qué (${motivosDe(it).join(' | ')})`);
  const res = resumenLote(r.items);
  ok(res.porElegir === 2 && /En 2 tamaños el dibujo cambió justo donde iba el nombre/.test(lineasDeLoQueCambia(res)[1]) && /Si no elegís, queda el de antes/.test(lineasDeLoQueCambia(res)[1]), 'la pantalla dice cuántos hay que elegir y qué pasa si no elige');

  // Sin elegir nada y guardando igual: queda el de antes, anotado para mirarlo.
  let g = await guardarLote({ api: mundo.api, items: r.items, modelosCargados: mundo.catalogo, preparar });
  let m = mundo.guardado[0];
  ok(JSON.stringify(m.sizes.grande.textBox) === JSON.stringify(aMano.grande) && JSON.stringify(m.sizes.grande.deteccion) === '{"tipo":"cambio","confianza":"baja","visto":false}', 'sin elegir: se guarda el de antes y queda anotado "cambió el dibujo"');
  ok(g.paraRevisar === 2, `PUNTO 5: el resultado dice cuántos tamaños quedaron para revisar (${g.paraRevisar})`);

  // Elige el detectado en el grande y el de antes en el chico.
  it = elegirRecuadro(it, 'grande', 'detectado');
  ok(JSON.stringify(it.slots.grande.textBox) === JSON.stringify(cajas.grande) && it.slots.grande.incluye === true && usaDetectado(it.slots.grande) && !faltaElegir(it.slots.grande), 'eligió el detectado: va ese recuadro, con su marca (encontró una placa → "trae el recuadro")');
  it = elegirRecuadro(it, 'chico', 'anterior');
  ok(JSON.stringify(it.slots.chico.textBox) === JSON.stringify(aMano.chico) && it.slots.chico.incluye === false && !usaDetectado(it.slots.chico), 'eligió el de antes: queda ese, con la marca de antes');
  ok(estadoDe(it) === 'listo', 'con todo elegido queda listo (el chico no avisa "sin lugar claro": no se usa lo detectado)');
  ok(elegirRecuadro(it, 'grande', 'otro') === it && elegirRecuadro(it, 'nada', 'anterior') === it, 'una elección que no existe no cambia nada');
  g = await guardarLote({ api: mundo.api, items: [it], modelosCargados: mundo.catalogo, preparar });
  m = mundo.guardado[0];
  ok(JSON.stringify(m.sizes.grande.deteccion) === '{"tipo":"recuadro","confianza":"alta","visto":false}' && JSON.stringify(m.sizes.chico.deteccion) === '{"tipo":"mano","confianza":"alta","visto":true}' && g.paraRevisar === 0, 'lo elegido queda anotado: el detectado con su confianza, el de antes como visto');

  // "Volver a detectar": muestra los dos en todos los tamaños.
  const otra = pedirElegir(it);
  ok(CLAVES.every((k) => faltaElegir(otra.slots[k]) && JSON.stringify(otra.slots[k].textBox) === JSON.stringify(aMano[k])) && estadoDe(otra) === 'revisar', '"Volver a detectar": en los tres tamaños se muestran los dos y hay que elegir (mientras, queda el de antes)');
  // El mediano no había cambiado de dibujo: se pidió mirarlo, nada más. No se cuenta ni se dice como cambio de dibujo.
  ok(resumenLote([otra]).porElegir === 2 && motivosDe(otra).join(' | ') === 'grande: el dibujo cambió donde iba el nombre, elegí qué recuadro queda | mediano: elegí qué recuadro queda (el de antes o el nuevo) | chico: el dibujo cambió donde iba el nombre, elegí qué recuadro queda', `"Volver a detectar" no se cuenta como cambio de dibujo: lo dice con otras palabras (${motivosDe(otra).join(' | ')})`);
}

console.log('I. PUNTO 3: cuando no se puede comparar, se pregunta');
{
  const sinArte = cargado('rot_7', '7', 60);
  sinArte.artes = { 'grande.png': img(60) }; delete sinArte.arte; // el mediano y el chico de antes no se pueden leer
  const girado = cargado('rot_41', '41', 200);
  girado.sizes.grande.textBox = { x: 20, y: 5, w: 30, h: 6, rotation: -90 }; // el arte de antes era vertical
  const mundo = crearMundo({ carpeta: { 7: tres(60), 41: tres(200) }, catalogo: [sinArte, girado] });
  const { preparar } = crearPreparar();
  const r = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, modelosCargados: mundo.catalogo, preparar });
  const it = (n) => r.items.find((i) => i.numero === String(n));
  ok(!it(7).slots.grande.duda && it(7).slots.intermedio.duda && it(7).slots.intermedio.cambio === null, 'el arte de antes no se puede leer: no se da por bueno, se pregunta');
  ok(it(41).slots.grande.duda && !it(41).slots.intermedio.duda, 'recuadro girado (arte vertical) sobre un arte que ahora viene apaisado: se pregunta');
}

console.log('J. PUNTO 3: el modelo que cambia de nombre se muestra antes de aplicar');
{
  const mundo = crearMundo({ carpeta: { 92: tres(80), 15: tres(40) }, catalogo: [cargado('rot_86', '86', 80), cargado('rot_15', '15', 44), cargado('rot_99', '99', 250)] });
  const { preparar } = crearPreparar();
  const r = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, modelosCargados: mundo.catalogo, preparar });
  const it92 = r.items.find((i) => i.numero === '92');
  ok(it92.idExistente === 'rot_86' && it92.nombreAnterior === '86' && cambiaDeNombre(it92) && !cambiaDeNombre(r.items.find((i) => i.numero === '15')), 'el «86» de antes es el 92 de la carpeta: cambia de nombre');
  const res = resumenLote(r.items);
  ok(JSON.stringify(res.renombrados) === '[{"de":"86","a":"92"}]', 'el resumen lo trae');
  ok(lineasDeLoQueCambia(res).some((l) => l === 'Un modelo cambia de nombre porque es el mismo dibujo con otro número: el «86» pasa a llamarse «92». Si no es el mismo, tocá “No es el mismo modelo” en su tarjeta.'), 'y la pantalla lo dice con los dos nombres');
  ok(r.sinPar.map((m) => m.nombre).join(',') === '99', 'el «86» no figura entre los que no vienen');

  // "No es el mismo modelo": se carga como nuevo y el de antes queda como estaba.
  const suelto = separarDelCargado(it92);
  ok(suelto.idExistente === null && !cambiaDeNombre(suelto) && CLAVES.every((k) => suelto.slots[k].anterior === null && JSON.stringify(suelto.slots[k].textBox) === JSON.stringify(cajas[k]) && usaDetectado(suelto.slots[k])), '"No es el mismo modelo": pasa a ser un modelo nuevo, con lo que encontró el buscador');
  const items = r.items.map((i) => (i.numero === '92' ? suelto : i));
  ok(sinParDe(items, mundo.catalogo).map((m) => m.nombre).join(',') === '86,99' && resumenLote(items).renombrados.length === 0, 'y el «86» pasa a ser uno de los de antes que no vienen en la carpeta');
  const g = await guardarLote({ api: mundo.api, items, modelosCargados: mundo.catalogo, preparar });
  ok(g.guardados === 2 && mundo.guardado.some((m) => m.id === 'rot_86' && m.nombre === '86') && mundo.guardado.some((m) => m.nombre === '92' && m.id !== 'rot_86'), 'al guardar, el «86» sigue con su nombre y el 92 entra aparte');
  ok(separarDelCargado(suelto) === suelto, 'separar uno que ya es nuevo no cambia nada');
}

console.log('K. PUNTO 5: qué se anota de cada recuadro al guardar');
{
  // "Volver a detectar" sin elegir no es un cambio de dibujo: no se anota como tal.
  const pedido = { tipo: 'libre', confianza: 'media', anterior: { textBox: {}, deteccion: { tipo: 'mano', confianza: 'alta', visto: true } }, duda: true, eleccion: null, cambioDeDibujo: false };
  ok(JSON.stringify(deteccionDe({ revisado: false }, pedido)) === '{"tipo":"mano","confianza":"alta","visto":true}' && deteccionDe({ revisado: false }, { ...pedido, anterior: { textBox: {}, deteccion: null } }) === null, 'pidió "volver a detectar" y no eligió: el recuadro sigue como estaba, sin anotarle un cambio de dibujo');
  ok(deteccionDe({ revisado: false }, { ...pedido, cambioDeDibujo: true }).tipo === 'cambio', 'en cambio, si el dibujo cambió y no eligió, sí queda anotado');
}
{
  const it = { revisado: false };
  const nuevo = { tipo: 'libre', confianza: 'baja', anterior: null };
  ok(JSON.stringify(deteccionDe(it, nuevo)) === '{"tipo":"libre","confianza":"baja","visto":false}', 'recuadro del buscador con poca confianza: queda para revisar');
  ok(deteccionDe({ revisado: true }, nuevo).visto === true, 'si el operador dio el modelo por bueno, queda visto');
  ok(deteccionDe(it, { ...nuevo, aMano: true }).tipo === 'mano', 'acomodado a mano: visto');
  const conAntes = { tipo: 'nada', confianza: 'baja', anterior: { textBox: {}, deteccion: { tipo: 'libre', confianza: 'baja', visto: false } }, eleccion: 'anterior', duda: false };
  ok(JSON.stringify(deteccionDe(it, conAntes)) === '{"tipo":"libre","confianza":"baja","visto":false}', 'el de antes que se conserva sigue como estaba: si estaba para revisar, sigue para revisar');
}

console.log('L. PUNTO 4: la marca "el arte ya trae el recuadro" que pone SOLO el programa, por tamaño');
{
  const mundo = crearMundo({
    carpeta: {
      34: { grande: img(34, 'alta', 'recuadro'), intermedio: img(34, 'baja', 'nada'), chico: img(34, 'media', 'recuadro') }, // el mediano no trae la placa
      36: { grande: img(36, 'baja', 'nada'), intermedio: img(36, 'baja', 'nada'), chico: img(36, 'alta', 'recuadro') }, // la placa solo en el chico
      60: { grande: img(60, 'alta', 'recuadro'), intermedio: img(60, 'alta', 'recuadro'), chico: img(60, 'alta', 'recuadro') },
      61: { grande: img(61, 'alta', 'recuadro'), intermedio: img(61, 'media', 'libre') }, // dos tamaños, uno y uno
    },
  });
  const { preparar } = crearPreparar();
  const r = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, modelosCargados: [], preparar });
  const de = (n) => r.items.find((i) => i.numero === String(n));
  const marcas = (n) => CLAVES.filter((k) => de(n).slots[k]).map((k) => (de(n).slots[k].incluye ? 'sí' : 'no')).join(' ');
  ok(marcas(34) === 'sí no sí', `el tamaño donde no se encontró placa NO hereda el "sí" de los otros (34: ${marcas(34)})`);
  ok(marcas(36) === 'no no no', `una placa encontrada en un solo tamaño no apaga el recuadro del programa (36: ${marcas(36)})`);
  ok(marcas(60) === 'sí sí sí' && marcas(61) === 'no no', `todos con placa: sí en todos; empate: no (60: ${marcas(60)} · 61: ${marcas(61)})`);
  ok(CLAVES.every((k) => de(34).slots[k].detectado.incluye === de(34).slots[k].incluye), 'y esa es la marca del recuadro "detectado" (la que va si el operador elige el nuevo)');
  await guardarLote({ api: mundo.api, items: r.items, modelosCargados: [], preparar });
  const g = (n) => mundo.guardado.find((m) => m.nombre === String(n));
  ok(JSON.stringify(CLAVES.map((k) => g(34).sizes[k].arteIncluyeRecuadro)) === '[true,false,true]' && g(34).arteIncluyeRecuadro === true, 'se guarda por tamaño, y la del modelo entero (web vieja) es la mayoría: 34 → sí');
  ok(CLAVES.every((k) => g(36).sizes[k].arteIncluyeRecuadro === false) && g(36).arteIncluyeRecuadro === false, 'el 36 queda "no" en todos y en el modelo');
}

console.log(`\n${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
