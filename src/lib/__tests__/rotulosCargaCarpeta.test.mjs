// "Cargar carpeta" de rótulos: de la lista de archivos a los modelos guardados
// (src/rotulos/cargaCarpeta.js). La parte de lienzo (prepararArte) y el
// programa (api) son de mentira: acá se prueba qué se guarda, qué se borra y en
// qué orden.
// Correr: node src/lib/__tests__/rotulosCargaCarpeta.test.mjs

import {
  analizarCarpeta, guardarLote, materializarSlot, motivosDe, estadoDe, ordenParaRevisar, resumenLote,
} from '../../rotulos/cargaCarpeta.js';

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };

// ---- dobles de prueba ----
// Una "imagen" es un texto:  "<dibujo>|<confianza>|<tipo>|<notas>"
//   dibujo = un número: la firma del arte son 480 valores iguales a ese número.
const img = (dibujo, confianza = 'alta', tipo = 'recuadro', notas = '') => `${dibujo}|${confianza}|${tipo}|${notas}`;
const firma = (n) => new Array(480).fill(Number(n));
const cajas = { grande: { x: 6, y: 26, w: 48, h: 10, rotation: 0 }, intermedio: { x: 4, y: 12, w: 32, h: 5, rotation: 0 }, chico: { x: 9, y: 1.5, w: 28, h: 4, rotation: 0 } };
function crearPreparar() {
  const llamadas = [];
  const preparar = async (dataUrl, key, op = {}) => {
    llamadas.push({ dataUrl, key, ...op });
    const [dibujo, confianza, tipo, notas] = String(dataUrl).split('|');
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
    readImage: async ({ modelId }) => {
      const m = guardado.find((x) => x.id === modelId);
      return m?.arte ? { ok: true, dataUrl: m.arte } : { ok: false };
    },
    modelsRespaldar: async () => {
      hechos.push('respaldo');
      return respaldoFalla ? { ok: false, error: 'disco lleno' } : { ok: true, carpeta: 'C:/respaldos/modelos-x', modelos: guardado.length };
    },
    modelSave: async (m) => {
      if (fallaGuardar.includes(m.nombre)) { hechos.push(`falla:${m.nombre}`); return { ok: false, error: 'sin lugar en el disco' }; }
      const id = m.id || `nuevo${++serie}`;
      const i = guardado.findIndex((x) => x.id === id);
      const fila = { ...m, id };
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
  ok(it(1).arteIncluyeRecuadro === true && it(2).arteIncluyeRecuadro === false, '"el arte ya incluye el recuadro" sale de lo que se encontró');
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

console.log('E. Lo que corrigió el operador');
{
  const mundo = crearMundo({ carpeta: { 8: tres(50, 'baja', 'nada') } });
  const { preparar, llamadas } = crearPreparar();
  const { items } = await analizarCarpeta({ api: mundo.api, listado: mundo.listado, preparar });
  const it = items[0];
  // En la revisión: movió la caja del grande, giró el mediano y tildó "el arte ya incluye el recuadro".
  it.slots.grande = { ...it.slots.grande, textBox: { x: 1, y: 2, w: 30, h: 8, rotation: 0 } };
  it.slots.intermedio = { ...it.slots.intermedio, giro: 90, dataUrl: 'arte-girado-a-mano', wPx: 498, hPx: 262, ext: 'png' };
  it.arteIncluyeRecuadro = true;
  it.revisado = true;
  llamadas.length = 0;
  const r = await guardarLote({ api: mundo.api, items, preparar });
  const m = mundo.guardado[0];
  ok(r.guardados === 1 && !mundo.hechos.includes('respaldo'), 'catálogo vacío: guarda sin copia de resguardo (no hay nada que resguardar)');
  ok(JSON.stringify(m.sizes.grande.textBox) === '{"x":1,"y":2,"w":30,"h":8,"rotation":0}', 'guarda la caja que puso el operador');
  ok(m.sizes.intermedio.dataUrl === 'arte-girado-a-mano' && m.sizes.intermedio.wPx === 498, 'y la imagen como la dejó (no la vuelve a armar)');
  ok(llamadas.length === 2 && llamadas.every((l) => l.key !== 'intermedio'), 'solo vuelve a armar las que no tocó');
  ok(m.arteIncluyeRecuadro === true, 'respeta el tilde');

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

console.log(`\n${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
