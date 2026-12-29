// Rótulos: la marca "el arte ya trae el recuadro" por tamaño y la lista
// "Para revisar" (src/rotulos/marcaRecuadro.js y paraRevisar.js).
// Orden del 29/12/2026, puntos 4, 5 y 6. Todo con datos armados acá.
// Correr: node src/lib/__tests__/rotulosParaRevisar.test.mjs

import fs from 'node:fs';
import rotulosModelo from '../../../electron/rotulos-modelo.cjs';
import { incluyeRecuadroDe, dibujaRecuadro, marcaDelModelo, repartoDeMarca, marcasSegunBuscador, marcasAlSubir } from '../../rotulos/marcaRecuadro.js';
import {
  estaPendiente, motivosDe, pendientes, sinMedir, mismaCaja, anotarMedida, marcarVisto,
  diferenciasConRespaldo, cambiosDesdeRespaldo, faltaMedir, avisoDeMarcas, deshacerMarca, avisosDeRestaurar, noPublicarPorRotos,
} from '../../rotulos/paraRevisar.js';
import { medirCatalogo, cambiosVigentes } from '../../rotulos/medirCatalogo.js';

const { anotarEnLista } = rotulosModelo;
let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };
const igual = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : `  → ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`}`);

const caja = { grande: { x: 6, y: 26, w: 48, h: 10, rotation: 0 }, intermedio: { x: 4, y: 12, w: 32, h: 5, rotation: 0 }, chico: { x: 9, y: 1.5, w: 28, h: 4, rotation: 0 } };
const tam = (k, extra = {}) => ({ arteFile: `${k}.png`, ext: 'png', textBox: caja[k], ...extra });
const modelo = (id, nombre, marca, porTamano = {}) => ({
  id, nombre, arteIncluyeRecuadro: marca,
  sizes: Object.fromEntries(['grande', 'intermedio', 'chico'].filter((k) => porTamano[k] !== null).map((k) => [k, tam(k, porTamano[k] || {})])),
});

console.log('A. PUNTO 4: la marca "el arte ya trae el recuadro" va por tamaño');
{
  const m = modelo('rot_34', '34', true, { intermedio: { arteIncluyeRecuadro: false } });
  igual([incluyeRecuadroDe(m, 'grande'), incluyeRecuadroDe(m, 'intermedio'), incluyeRecuadroDe(m, 'chico')], [true, false, true], 'el tamaño con marca propia usa la suya; el que no tiene, la del modelo');
  igual([dibujaRecuadro(m, 'grande'), dibujaRecuadro(m, 'intermedio'), dibujaRecuadro(m, 'intermedio', true)], [false, true, false], 'el programa dibuja el recuadro solo donde el arte no lo trae (y nunca con "sin recuadro")');
  const viejo = modelo('rot_v', '9', false);
  igual([incluyeRecuadroDe(viejo, 'grande'), incluyeRecuadroDe({ sizes: {} }, 'grande'), incluyeRecuadroDe(null, 'grande')], [false, false, false], 'un modelo de antes (sin marca por tamaño) anda como siempre');
  igual([marcaDelModelo({ grande: true, intermedio: false, chico: true }), marcaDelModelo({ grande: true, intermedio: false }), marcaDelModelo({ grande: true }), marcaDelModelo({})], [true, false, true, false], 'la marca del modelo entero (la que lee la web vieja): la mayoría de sus tamaños');
  igual(repartoDeMarca(m), { todos: false, ninguno: false, si: ['grande', 'chico'], no: ['intermedio'] }, 'para decirlo en pantalla: en cuáles sí y en cuáles no');
  ok(repartoDeMarca(modelo('a', '1', true)).todos && repartoDeMarca(modelo('b', '2', false)).ninguno, 'todos / ninguno');
  // La marca que pone SOLO el programa, según lo que encontró el buscador en cada tamaño.
  igual(marcasSegunBuscador({ grande: 'recuadro', intermedio: 'nada', chico: 'recuadro' }), { grande: true, intermedio: false, chico: true }, 'el tamaño donde no se encontró placa no hereda el "sí" de los otros');
  igual(marcasSegunBuscador({ grande: 'libre', intermedio: 'nada', chico: 'recuadro' }), { grande: false, intermedio: false, chico: false }, 'una placa en un solo tamaño no apaga el recuadro del programa (queda "no" en todos)');
  igual([marcasSegunBuscador({ grande: 'recuadro' }), marcasSegunBuscador({ grande: 'recuadro', chico: 'libre' }), marcasSegunBuscador({}), marcasSegunBuscador(null)], [{ grande: true }, { grande: false, chico: false }, {}, {}], 'un solo tamaño con placa: sí; empate: no; sin tamaños: nada');

  // En el editor: la marca que se pone sola al subir cada imagen.
  const sl = (tipo, extra = {}) => ({ tipo, incluye: false, detectado: { textBox: caja.grande, incluye: false }, ...extra });
  const ver = (slots) => Object.fromEntries(Object.entries(slots).map(([k, s]) => [k, [s.incluye, s.detectado.incluye]]));
  let ed = marcasAlSubir({ grande: sl('recuadro') }, 'grande', { modeloNuevo: true });
  igual(ver(ed), { grande: [true, true] }, 'modelo nuevo, primera imagen con placa: sí');
  ed = marcasAlSubir({ ...ed, intermedio: sl('nada') }, 'intermedio', { modeloNuevo: true });
  igual(ver(ed), { grande: [false, false], intermedio: [false, false] }, 'segunda imagen sin placa: empate → el recuadro lo dibuja el programa en los dos');
  ed = marcasAlSubir({ ...ed, chico: sl('recuadro') }, 'chico', { modeloNuevo: true });
  igual(ver(ed), { grande: [true, true], intermedio: [false, false], chico: [true, true] }, 'tercera con placa: sí en los dos que la traen; el mediano NO hereda el "sí"');
  ed = marcasAlSubir({ ...ed, intermedio: { ...ed.intermedio, incluye: true, incluyeTocada: true } }, 'chico', { modeloNuevo: true });
  igual(ver(ed).intermedio, [true, false], 'el tamaño que el operador tildó a mano no se vuelve a pisar (y queda distinto a lo que puso el programa)');
  // Modelo que ya existe: el tamaño que ya estaba conserva su marca; el que se agrega no hereda.
  const guardados = { grande: sl('recuadro', { incluye: true }), intermedio: sl('libre', { incluye: true }) };
  igual(ver(marcasAlSubir({ ...guardados, grande: sl('nada', { incluye: true, detectado: { textBox: caja.grande, incluye: true } }) }, 'grande', { yaEstaba: true })).grande, [true, true], 'modelo ya cargado, cambia el dibujo de un tamaño: su marca queda como estaba');
  igual([ver(marcasAlSubir({ ...guardados, chico: sl('nada') }, 'chico')).chico, ver(marcasAlSubir({ ...guardados, chico: sl('recuadro') }, 'chico')).chico], [[false, false], [true, true]], 'se le agrega un tamaño: "sí" solo si ahí se encontró la placa (no hereda el "sí" de los otros)');
  igual(ver(marcasAlSubir({ grande: sl('nada', { incluye: false }), intermedio: sl('nada', { incluye: false }), chico: sl('recuadro') }, 'chico')).chico, [false, false], 'y en un modelo que dice "no", una placa en el tamaño que se agrega no apaga el recuadro del programa');
  igual(marcasAlSubir({ grande: sl('recuadro', { incluye: true }) }, 'chico'), { grande: sl('recuadro', { incluye: true }) }, 'si el tamaño no está, no cambia nada');
}

console.log('A2. PUNTO 4: el armado de la plancha (y el de los pedidos de la web) la lee por tamaño');
{
  const { loadRotulosInputs } = await import('../../rotulos/rotulosInputs.js');
  const { planchaCeldas } = await import('../../rotulos/planchas.js');
  const usados = [...new Set(planchaCeldas('plancha1').celdas.map((c) => c.size))];
  const conArte = (m) => ({ ...m, sizes: Object.fromEntries(Object.entries(m.sizes).map(([k, s]) => [k, { ...s, artePath: `x/${k}.png`, wPx: 100, hPx: 100, cutMm: { w: 60, h: 40 } }])) });
  const m34 = conArte(modelo('rot_34', '34', true, { intermedio: { arteIncluyeRecuadro: false } }));
  const viejo = conArte(modelo('rot_v', '9', false));
  const api = {
    modelsList: async () => [m34, viejo],
    readFont: async () => ({ ok: false }),
    readImage: async () => ({ ok: true, dataUrl: 'data:image/png;base64,iVBORw0KGgo=' }),
  };
  const de = async (modeloId, extra = {}) => {
    const r = await loadRotulosInputs({ planchaId: 'plancha1', modeloId, fontId: null, text: '', ...extra }, { api });
    return Object.fromEntries(usados.map((k) => [k, r.sizesInput[k].drawBox]));
  };
  ok(usados.includes('grande') && usados.includes('intermedio'), `(la plancha de prueba usa ${usados.join(', ')})`);
  const a = await de('rot_34');
  igual([a.grande, a.intermedio], [false, true], 'modelo que dice "sí" con el mediano en "no": el recuadro se dibuja en el mediano y NO en el grande');
  const b = await de('rot_34', { noBox: true });
  igual([b.grande, b.intermedio], [false, false], '"Sin recuadro" sigue mandando: no se dibuja en ninguno');
  const c = await de('rot_v');
  ok(usados.every((k) => c[k] === true), 'un modelo de antes (sin marca por tamaño, modelo en "no"): se dibuja en todos, como siempre');
  const r = await loadRotulosInputs({ planchaId: 'plancha1', modeloId: 'rot_34', fontId: null, text: '' }, { api });
  igual([r.sizesInput.grande.arteIncluyeRecuadro, r.sizesInput.intermedio.arteIncluyeRecuadro, r.arteIncluyeRecuadro], [true, false, true], 'y el trabajo que se guarda en la pestaña lleva la marca de cada tamaño (el PDF la lee de ahí)');
}

console.log('B. PUNTO 5: qué tamaños quedan "para revisar"');
{
  igual([
    estaPendiente({ tipo: 'nada', confianza: 'baja', visto: false }),
    estaPendiente({ tipo: 'libre', confianza: 'baja', visto: false }),
    estaPendiente({ tipo: 'cambio', confianza: 'baja', visto: false }),
    estaPendiente({ tipo: 'recuadro', confianza: 'alta', visto: false, marcaCambiada: true }),
    estaPendiente({ tipo: 'recuadro', confianza: 'alta', visto: false }),
    estaPendiente({ tipo: 'libre', confianza: 'media', visto: false }),
    estaPendiente({ tipo: 'nada', confianza: 'baja', visto: true }),
    estaPendiente({ tipo: 'mano', confianza: 'alta', visto: true }),
    estaPendiente(null), estaPendiente(undefined),
  ], [true, true, true, true, false, false, false, false, false, false], 'confianza baja, recuadro por defecto, dibujo cambiado o marca cambiada; y sale cuando lo vio');
  igual([estaPendiente({ tipo: 'nada', confianza: 'media', visto: false }), estaPendiente({ tipo: 'cambio', confianza: 'alta', visto: false })], [true, true], 'el recuadro por defecto y el dibujo cambiado entran a la lista por sí solos, diga lo que diga la confianza');
  const lista = [
    modelo('rot_83', '83', false, { grande: { deteccion: { tipo: 'nada', confianza: 'baja', visto: false } }, intermedio: { deteccion: { tipo: 'nada', confianza: 'baja', visto: false } }, chico: { deteccion: { tipo: 'recuadro', confianza: 'alta', visto: false } } }),
    modelo('rot_9', '9', false, { chico: { deteccion: { tipo: 'libre', confianza: 'baja', visto: false } } }),
    modelo('rot_100', '100', true, { grande: { arteIncluyeRecuadro: false, deteccion: { tipo: 'libre', confianza: 'media', visto: false, marcaCambiada: true } }, intermedio: { deteccion: { tipo: 'nada', confianza: 'baja', visto: true } } }),
    modelo('rot_sin', '50', false),
  ];
  const p = pendientes(lista);
  igual(p.map((x) => `${x.nombre} ${x.tamano}`), ['9 chico', '83 grande', '83 mediano', '100 grande'], 'la lista: un renglón por tamaño, por número de modelo (9 antes que 83 y que 100)');
  igual(p[1].motivos, ['No encontré lugar para el nombre: quedó en la franja de siempre.'], 'dice por qué: recuadro por defecto');
  igual(p[0].motivos, ['El lugar que encontré para el nombre es chico.'], 'dice por qué: lugar chico');
  igual(p[3].motivos, ['En este tamaño el arte no trae recuadro (el modelo decía que sí): ahora lo dibuja el programa.'], 'dice por qué: la marca de ese tamaño cambió');
  ok(p[3].incluye === false && p[1].arteFile === 'grande.png' && JSON.stringify(p[1].textBox) === JSON.stringify(caja.grande), 'cada renglón trae el recuadro, el archivo y la marca, para dibujarlo');
  igual(motivosDe({ tipo: 'cambio', confianza: 'baja' }, false), ['El dibujo cambió donde iba el nombre y quedó el recuadro de antes.'], 'dice por qué: el dibujo cambió');
  igual(motivosDe({ tipo: 'recuadro', confianza: 'alta', marcaCambiada: true }, true), ['En este tamaño el arte sí trae el recuadro (el modelo decía que no): el programa ya no lo dibuja.'], 'y la marca cambiada al revés');
  igual(sinMedir(lista).map((x) => `${x.nombre} ${x.key}`), ['9 grande', '9 intermedio', '100 chico', '50 grande', '50 intermedio', '50 chico'], 'los tamaños de los que todavía no se sabe nada (modelos cargados antes)');
  igual(marcarVisto(lista[0], 'grande'), { id: 'rot_83', sizes: { grande: { deteccion: { tipo: 'nada', confianza: 'baja', visto: true } } } }, '"Está bien así": se anota visto, sin tocar nada más');
  igual(marcarVisto(lista[2], 'grande').sizes.grande.deteccion, { tipo: 'libre', confianza: 'media', marcaCambiada: true, visto: true }, 'y conserva lo que se sabía');
  const visto = [{ ...lista[0], sizes: { ...lista[0].sizes, grande: { ...lista[0].sizes.grande, deteccion: { tipo: 'nada', confianza: 'baja', visto: true } } } }];
  igual(pendientes(visto).map((x) => x.tamano), ['mediano'], 'el tamaño que ya miró sale de la lista');
}

console.log('C. PUNTO 5: la primera vez, medir los modelos ya cargados SIN mover ningún recuadro');
{
  ok(mismaCaja(caja.grande, { x: 6.2, y: 25.8, w: 48.3, h: 10, rotation: 0 }) && !mismaCaja(caja.grande, { ...caja.grande, y: 27 }) && !mismaCaja(caja.grande, { ...caja.grande, rotation: -90 }) && !mismaCaja(null, caja.grande), 'mismo recuadro: hasta 0,35 mm de diferencia y el mismo giro');
  // El 34: el modelo dice "sí" (dos de tres tamaños traen la placa); el mediano no la trae.
  const m34 = modelo('rot_34', '34', true);
  const medidas34 = { grande: { textBox: caja.grande, tipo: 'recuadro', confianza: 'alta' }, intermedio: { textBox: caja.intermedio, tipo: 'nada', confianza: 'baja' }, chico: { textBox: caja.chico, tipo: 'recuadro', confianza: 'media' } };
  const a34 = anotarMedida(m34, medidas34);
  igual(a34.sizes.grande, { deteccion: { tipo: 'recuadro', confianza: 'alta', visto: false } }, 'el recuadro guardado es el que encuentra el buscador: se anota con su confianza');
  igual(a34.sizes.intermedio, { deteccion: { tipo: 'nada', confianza: 'baja', visto: false, marcaCambiada: true }, arteIncluyeRecuadro: false }, 'PUNTO 4: el tamaño sin placa NO hereda el "sí" de los otros: pasa a "no" y queda para mirar');
  ok(!('textBox' in a34.sizes.grande) && !('textBox' in a34.sizes.intermedio), 'no manda ningún recuadro: no se mueve nada');
  ok(!('arteIncluyeRecuadro' in a34.sizes.grande) && !('arteIncluyeRecuadro' in a34.sizes.chico), 'los tamaños que coinciden con la marca del modelo no se tocan');

  // El operador le puso "sí" a mano y el buscador no ve placa en ningún tamaño: no se toca.
  const mMano = modelo('rot_m', '60', true);
  const sinPlaca = Object.fromEntries(['grande', 'intermedio', 'chico'].map((k) => [k, { textBox: caja[k], tipo: 'libre', confianza: 'media' }]));
  const aMano = anotarMedida(mMano, sinPlaca);
  ok(['grande', 'intermedio', 'chico'].every((k) => !('arteIncluyeRecuadro' in aMano.sizes[k]) && !aMano.sizes[k].deteccion.marcaCambiada), 'la marca que no es la del buscador (la puso el operador) no se reparte ni se cambia');

  // Modelo que dice "no" y el buscador ve una placa en un solo tamaño: NO se le saca el recuadro del programa.
  const m36 = modelo('rot_36', '36', false);
  const a36 = anotarMedida(m36, { grande: { textBox: caja.grande, tipo: 'nada', confianza: 'baja' }, intermedio: { textBox: caja.intermedio, tipo: 'nada', confianza: 'baja' }, chico: { textBox: caja.chico, tipo: 'recuadro', confianza: 'alta' } });
  ok(['grande', 'intermedio', 'chico'].every((k) => !('arteIncluyeRecuadro' in a36.sizes[k]) && !a36.sizes[k].deteccion.marcaCambiada), 'la marca nunca pasa sola de "no" a "sí": una placa encontrada en un solo tamaño no apaga el recuadro del programa');
  // "Es el del buscador" con medio milímetro de tolerancia (un paso de la grilla por lado).
  const corrida = { ...medidas34, grande: { ...medidas34.grande, textBox: { ...caja.grande, x: caja.grande.x + 0.2, w: caja.grande.w - 0.4 } } };
  igual(anotarMedida(m34, corrida).sizes.grande.deteccion.tipo, 'recuadro', 'el recuadro guardado corrido un paso de la grilla (0,2 mm por lado) sigue siendo el del buscador');
  igual(anotarMedida(m34, { ...medidas34, grande: { ...medidas34.grande, textBox: { ...caja.grande, w: caja.grande.w - 0.8 } } }).sizes.grande.deteccion.tipo, 'distinto', 'con casi un milímetro de diferencia ya no es el del buscador');

  // Un recuadro puesto a mano (distinto al que encontraría el buscador): ya está visto.
  const mCaja = modelo('rot_c', '48', false);
  const movida = { ...sinPlaca, grande: { textBox: { x: 15, y: 4, w: 18, h: 31, rotation: 0 }, tipo: 'nada', confianza: 'baja' } };
  igual(anotarMedida(mCaja, movida).sizes.grande, { deteccion: { tipo: 'distinto', confianza: 'baja', visto: false } }, 'recuadro distinto al del buscador: no se sabe quién lo puso, queda para mirarlo una vez (y no se toca)');
  igual([estaPendiente({ tipo: 'distinto', confianza: 'alta', visto: false }), estaPendiente({ tipo: 'distinto', confianza: 'alta', visto: true }), estaPendiente({ tipo: 'mano', confianza: 'alta', visto: true })], [true, false, false], 'entra aunque la confianza sea alta (el 41 chico), «Está bien así» lo saca para siempre, y lo acomodado a mano de ahora en más no entra');
  ok(/no coincide con lo que encuentra el buscador/.test(motivosDe({ tipo: 'distinto', confianza: 'alta' }, false).join()) && motivosDe({ tipo: 'distinto', confianza: 'baja' }, false).length === 1, 'dice por qué: no coincide con el buscador');
  igual(marcarVisto({ id: 'a', sizes: { chico: { deteccion: { tipo: 'distinto', confianza: 'alta', visto: false } } } }, 'chico').sizes.chico.deteccion, { tipo: 'distinto', confianza: 'alta', visto: true }, 'y queda visto');

  // Un tamaño que ya tiene su marca propia, o que ya estaba medido, no se vuelve a tocar.
  const mMedido = modelo('rot_x', '70', true, { grande: { deteccion: { tipo: 'mano', confianza: 'alta', visto: true } }, intermedio: { arteIncluyeRecuadro: true } });
  const aMedido = anotarMedida(mMedido, medidas34);
  ok(!('grande' in aMedido.sizes) && !('arteIncluyeRecuadro' in aMedido.sizes.intermedio) && !aMedido.sizes.intermedio.deteccion.marcaCambiada, 'lo ya medido no se vuelve a medir, y con una marca propia en algún tamaño no se reparte nada');
  ok(anotarMedida(mMedido, {}) === null && anotarMedida(modelo('rot_y', '71', false, { grande: { deteccion: { tipo: 'mano', confianza: 'alta', visto: true } }, intermedio: null, chico: null }), medidas34) === null, 'sin nada que medir: nada');
  // Falta medir un tamaño (no se pudo leer su arte): se anota lo que hay, sin repartir la marca.
  const parcial = anotarMedida(m34, { grande: medidas34.grande, intermedio: medidas34.intermedio });
  ok(parcial.sizes.intermedio.deteccion.tipo === 'nada' && !('arteIncluyeRecuadro' in parcial.sizes.intermedio) && !('chico' in parcial.sizes), 'si no se pudieron medir todos los tamaños, la marca no se reparte');
}

console.log('C2. PUNTO 5: la medición del catálogo entero (la primera vez que se abre)');
{
  // Artes de mentira: "id/tamaño" → lo que encontraría el buscador en ese arte.
  const hallado = {
    'rot_34/grande': { textBox: caja.grande, tipo: 'recuadro', confianza: 'alta' },
    'rot_34/intermedio': { textBox: caja.intermedio, tipo: 'nada', confianza: 'baja' },
    'rot_34/chico': { textBox: caja.chico, tipo: 'recuadro', confianza: 'media' },
    'rot_v/grande': { textBox: { x: 46, y: 4, w: 32, h: 8, rotation: -90 }, tipo: 'libre', confianza: 'baja' },
    'rot_48/grande': { textBox: caja.grande, tipo: 'libre', confianza: 'media' },
    'rot_48/intermedio': { textBox: caja.intermedio, tipo: 'libre', confianza: 'media' },
    'rot_48/chico': { textBox: caja.chico, tipo: 'libre', confianza: 'media' },
  };
  const yaMedido = modelo('rot_ok', '1', false, Object.fromEntries(['grande', 'intermedio', 'chico'].map((k) => [k, { deteccion: { tipo: 'libre', confianza: 'alta', visto: false } }])));
  const vertical = modelo('rot_v', '81', false, { grande: { textBox: { x: 46, y: 4, w: 32, h: 8, rotation: -90 } }, intermedio: null, chico: null });
  const m48 = modelo('rot_48', '48', false, { grande: { textBox: { x: 4.21, y: 4.91, w: 31.03, h: 29.99, rotation: 0 } } }); // el grande lo puso a mano
  const roto = modelo('rot_roto', '99', false, { intermedio: null, chico: null });
  const catalogo = [yaMedido, { ...modelo('rot_34', '34', true), updatedAt: 'T1' }, vertical, m48, roto];
  const pedidos = []; const opciones = [];
  const api = { readImage: async ({ modelId, arteFile }) => { pedidos.push(`${modelId}/${arteFile}`); return modelId === 'rot_roto' ? { ok: false, error: 'no está' } : { ok: true, dataUrl: `${modelId}/${arteFile.replace('.png', '')}` }; } };
  const preparar = async (dataUrl, key, op) => { opciones.push({ dataUrl, ...op }); return hallado[dataUrl]; };
  const avance = [];
  const r = await medirCatalogo({ api, models: catalogo, preparar, onProgreso: (h, t) => avance.push(`${h}/${t}`) });
  ok(!pedidos.some((p) => p.startsWith('rot_ok/')) && pedidos.length === 8, `no vuelve a leer los modelos ya medidos (leyó ${pedidos.length} artes: 3 + 1 + 3 + 1)`);
  ok(opciones.every((o) => o.giro === 0 && o.sangrado === false), 'mira cada arte TAL CUAL está guardado (sin girarlo ni agregarle sangrado)');
  igual([opciones.find((o) => o.dataUrl === 'rot_v/grande').vertical, opciones.find((o) => o.dataUrl === 'rot_34/grande').vertical], ['izq', null], 'el arte con el recuadro girado se busca parado');
  igual([r.medidos, r.sinLeer, avance[0], avance[avance.length - 1]], [7, ['rot_roto/grande'], '0/8', '8/8'], 'mide 7 tamaños, avisa el que no se pudo leer, y va diciendo por dónde va');
  const c34 = r.cambios.find((c) => c.id === 'rot_34');
  igual([c34.sizes.intermedio.arteIncluyeRecuadro, c34.sizes.intermedio.deteccion.marcaCambiada, c34.updatedAt], [false, true, 'T1'], 'PUNTO 4: el 34 mediano (sin placa) deja de heredar el "sí"');
  igual(r.marcasCambiadas, [{ nombre: '34', key: 'intermedio', incluye: false }], 'y dice cuáles marcas cambió, para el informe');
  igual(r.cambios.find((c) => c.id === 'rot_48').sizes.grande.deteccion, { tipo: 'distinto', confianza: 'media', visto: false }, 'el recuadro que no es el del buscador (48 grande) queda para mirar');
  ok(r.cambios.every((c) => Object.values(c.sizes).every((s) => !('textBox' in s))), 'en ningún cambio viaja un recuadro: no se mueve ninguno');
  // Lo que se anotaría, puesto en la lista: cuántos quedan para revisar.
  igual(pendientes(catalogo.map((m) => { const c = r.cambios.find((x) => x.id === m.id); return c ? { ...m, sizes: Object.fromEntries(Object.entries(m.sizes).map(([k, s]) => [k, { ...s, ...(c.sizes[k] || {}) }])) } : m; })).map((p) => `${p.nombre} ${p.tamano}`), ['34 mediano', '48 grande', '81 grande'], 'la lista se arma sola: el 34 mediano (sin lugar), el 48 grande (no coincide) y el 81 grande (lugar chico)');
  // Segunda pasada: lo que no se pudo leer no se reintenta sin fin.
  const r2 = await medirCatalogo({ api, models: [roto], preparar, saltear: new Set(r.sinLeer) });
  igual([r2.cambios, r2.medidos, r2.sinLeer], [[], 0, []], 'lo que no se pudo leer no se vuelve a intentar en la misma sesión (ni siquiera lo abre)');
  ok(await medirCatalogo({ api, models: catalogo, preparar, sigue: () => false }) === null, 'si se corta a la mitad no devuelve nada para anotar');
  // Mientras se medía, el catálogo cambió: lo medido sobre el arte viejo no se anota.
  const ahora = catalogo.map((m) => (m.id === 'rot_34' ? { ...m, updatedAt: 'T2' } : (m.id === 'rot_48' ? { ...m, sizes: { ...m.sizes, grande: { ...m.sizes.grande, deteccion: { tipo: 'mano', confianza: 'alta', visto: true } } } } : m))).filter((m) => m.id !== 'rot_v');
  const vig = cambiosVigentes(r.cambios, ahora);
  igual([vig.map((c) => c.id), Object.keys(vig[0].sizes).sort(), 'updatedAt' in vig[0]], [['rot_48'], ['chico', 'intermedio'], false], 'antes de anotar: se descarta el modelo que cambió o ya no está, y el tamaño que ya anotó otro');
}

console.log('C3. Mientras se mide no se carga carpeta; las marcas cambiadas se avisan y se deshacen');
{
  const m = modelo('rot_34', '34', true);
  const medido = (d) => ({ ...m, sizes: Object.fromEntries(Object.entries(m.sizes).map(([k, s]) => [k, { ...s, deteccion: d }])) });
  igual([faltaMedir([m]), faltaMedir([medido({ tipo: 'libre', confianza: 'alta', visto: false })]), faltaMedir([]), faltaMedir([m], new Set(['rot_34/grande'])), faltaMedir([m], new Set(['rot_34/grande', 'rot_34/intermedio', 'rot_34/chico']))], [true, false, false, true, false], 'falta medir hasta que cada tamaño esté anotado o se haya intentado');
  const con = (id, nombre, keys) => modelo(id, nombre, true, Object.fromEntries(keys.map((k) => [k, { arteIncluyeRecuadro: false, deteccion: { tipo: 'libre', confianza: 'alta', visto: false, marcaCambiada: true } }])));
  const lista = [con('b', '23', ['grande']), con('a', '15', ['grande', 'intermedio']), modelo('c', '9', false)];
  const av = avisoDeMarcas(lista);
  igual([av.renglones, av.claves.length], [['Grande: 15, 23', 'Mediano: 15'], 3], 'el aviso nombra cada modelo, por tamaño');
  ok(/Cambié 3 marcas/.test(av.titulo) && /Cambié 1 marca /.test(avisoDeMarcas([lista[0]]).titulo), 'y dice cuántas');
  igual([avisoDeMarcas(lista, av.claves), avisoDeMarcas(lista, ['b/grande']).renglones, avisoDeMarcas([])], [null, ['Grande: 15', 'Mediano: 15'], null], 'se avisa una sola vez cada una');
  ok(pendientes(lista).every((p) => p.marcaCambiada === true), 'la lista «Para revisar» sabe cuáles se pueden deshacer');
  const des = deshacerMarca(lista[1], 'grande');
  igual(des, { id: 'a', sizes: { grande: { arteIncluyeRecuadro: true, deteccion: { tipo: 'libre', confianza: 'alta', visto: false } } } }, 'deshacer: vuelve la marca de antes, solo en ese tamaño');
  igual(deshacerMarca(lista[2], 'grande'), null, 'sin marca cambiada no hay nada que deshacer');
  const { lista: tras } = anotarEnLista(lista, [des]);
  igual([incluyeRecuadroDe(tras[1], 'grande'), pendientes(tras).map((p) => `${p.nombre} ${p.key}`), avisoDeMarcas(tras).renglones], [true, ['15 intermedio', '23 grande'], ['Grande: 23', 'Mediano: 15']], 'ya anotado, sale de la lista y los demás quedan');
  ok(anotarMedida({ ...tras[1], sizes: Object.fromEntries(Object.entries(tras[1].sizes).map(([k, { deteccion: _d, ...s }]) => [k, s])) }, Object.fromEntries(['grande', 'intermedio', 'chico'].map((k) => [k, { textBox: caja[k], tipo: k === 'chico' ? 'nada' : 'recuadro', confianza: 'alta' }]))).sizes.chico.deteccion.marcaCambiada === undefined, 'y si se volviera a medir, no la cambia de nuevo');
  // Enchufado en la pantalla.
  const src = fs.readFileSync(new URL('../../components/RotulosManagerModal.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  ok(/const midiendo = !!medicion \|\| \(!!api\?\.modelsAnotar && faltaMedir\(models, medicionRef\.current\.intentados\)\);/.test(src) && /if \(midiendo\) return;/.test(src) && /disabled=\{midiendo\}\n\s+title=\{midiendo \? 'Todavía estoy mirando/.test(src) && /se habilita cuando termine\.\n/.test(src), '«Cargar carpeta» está apagado mientras mide, y dice por qué');
  ok(/catch \(e\) \{\n\s+for \(const x of faltan\) estado\.intentados\.add/.test(src), 'si la medición falla, el botón no queda trabado');
  ok(/onClick=\{\(\) => \{ cerrarAvisoMarcas\(\); setFeedback\(null\); setTab\('modelos'\); setVista\('revisar'\); \}\}/.test(src) && /modelsAnotar\(\[cambio\], \{ copia: !copiaDeLaTanda\.current \}\)/.test(src), 'el aviso lleva a «Para revisar», y deshacer guarda antes una copia de la lista');
}

console.log('C2. Artes rotos y avisos de restaurar');
{
  const m = modelo('rot_50', '50', true); const otro = modelo('rot_7', '7', true);
  m.sizes.chico.deteccion = { tipo: 'recuadro', confianza: 'alta', visto: true };
  otro.sizes.grande.deteccion = { tipo: 'nada', confianza: 'baja', visto: false };
  const l = pendientes([otro, m], [{ id: 'rot_50', key: 'chico', motivo: 'Falta el archivo del dibujo.' }]);
  igual(l.map((x) => [x.nombre, x.key, !!x.roto]), [['50', 'chico', true], ['7', 'grande', false]], 'el roto está en la lista (aunque estuviera visto) y va primero');
  ok(/^Falta el archivo del dibujo\./.test(l[0].motivos[0]) && /volver|vuelvas a cargar/.test(l[0].motivos[0]), 'con el motivo y qué hacer');
  igual(pendientes([m], [{ id: 'rot_borrado', key: 'chico', motivo: 'x' }]).length, 0, 'uno de un modelo que ya no está no figura');
  igual([noPublicarPorRotos([m, otro], []), noPublicarPorRotos([m, otro], [{ id: 'rot_50', key: 'chico', motivo: 'Falta el archivo del dibujo.' }])], ['', ''], 'publicar: sin rotos, o si sólo falta un archivo (en la web queda el de antes), se puede');
  ok(/^No se publicó nada: hay 1 dibujo dañado en esta PC \(50 chico\)/.test(noPublicarPorRotos([m, otro], [{ id: 'rot_50', key: 'chico', motivo: 'El archivo del dibujo está cortado.' }])), 'un dibujo dañado frena la publicación: taparía al bueno de la web');
  igual([avisosDeRestaurar(null), avisosDeRestaurar({ vistos: [], otroArte: [] })], [[], []], 'restaurar sin nada que avisar');
  const a = avisosDeRestaurar({ vistos: [{ nombre: '50', key: 'chico' }], otroArte: [{ nombre: '7', key: 'grande' }, { nombre: '8', key: 'intermedio' }] }).join(' ');
  ok(/«Está bien así».*se pierde: 50 \(chico\)/.test(a) && /2 tamaños no se tocan.*7 \(grande\), 8 \(mediano\)/.test(a), 'dice qué "Está bien así" se pierden y qué tamaños no se tocan');
}

console.log('D. Traer de un respaldo solo los recuadros');
{
  const hoy = [modelo('rot_50', '50', true), modelo('rot_86', '92', false), modelo('rot_nuevo', '7', false)];
  const antes50 = modelo('rot_50', '50', false);
  antes50.sizes.grande.textBox = { x: 5.54, y: 20.29, w: 49.04, h: 15.96, rotation: 0 }; // el que había puesto a mano
  const antes86 = modelo('rot_86', '86', false); // mismos recuadros y marca que hoy
  const respaldo = [antes50, antes86, modelo('rot_borrado', '99', false)];
  const d = diferenciasConRespaldo(hoy, respaldo);
  igual(d.map((x) => `${x.nombre} ${x.tamano}`), ['50 grande', '50 mediano', '50 chico'], 'solo los modelos que siguen estando y donde el recuadro o la marca de antes son distintos');
  // Un tamaño que hoy ya no está (o que en el respaldo no estaba) no se ofrece: no hay dónde ponerlo.
  const sinChico = modelo('rot_50', '50', true); delete sinChico.sizes.chico;
  const sinGrandeAntes = modelo('rot_50', '50', false); delete sinGrandeAntes.sizes.grande;
  igual([diferenciasConRespaldo([sinChico], respaldo).map((x) => x.key), diferenciasConRespaldo(hoy, [sinGrandeAntes]).map((x) => x.key)], [['grande', 'intermedio'], ['intermedio', 'chico']], 'el tamaño que falta hoy, o que faltaba en el respaldo, no aparece');
  ok(d[0].antes.textBox.h === 15.96 && d[0].ahora.textBox.h === 10 && d[0].antes.incluye === false && d[0].ahora.incluye === true, 'trae el de antes y el de hoy, con su marca');
  ok(mismaCaja(d[1].antes.textBox, d[1].ahora.textBox) && d[1].antes.incluye !== d[1].ahora.incluye, 'el mediano entra solo porque cambió la marca');
  ok(diferenciasConRespaldo(hoy, [antes86]).length === 0 && diferenciasConRespaldo(hoy, null).length === 0, 'el que está igual (aunque haya cambiado de nombre) no figura');
  igual(cambiosDesdeRespaldo([d[0], d[2]]), [{ id: 'rot_50', sizes: {
    grande: { textBox: antes50.sizes.grande.textBox, arteIncluyeRecuadro: false, deteccion: { tipo: 'mano', confianza: 'alta', visto: true } },
    chico: { textBox: caja.chico, arteIncluyeRecuadro: false, deteccion: { tipo: 'mano', confianza: 'alta', visto: true } },
  } }], 'lo elegido se anota: recuadro y marca de antes, y queda como visto');
  igual([cambiosDesdeRespaldo([d[0], d[2]], hoy)[0].arteIncluyeRecuadro, cambiosDesdeRespaldo([d[0]], hoy)[0].arteIncluyeRecuadro], [false, true], 'la marca del modelo entero (la de la web vieja) queda como la mayoría de sus tamaños después del cambio');
  igual(cambiosDesdeRespaldo([]), [], 'sin elegir nada: nada');
}

console.log(`\n${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
