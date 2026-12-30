// Rótulos, la parte de disco de la orden del 29/12/2026 (entrega 2):
//   1) guardar un modelo conservando el tamaño que no cambia (punto 3) y
//      anotando la marca por tamaño (punto 4) y la detección (punto 5);
//   2) anotar datos en tamaños sin tocar los artes;
//   3) listar los respaldos y volver a poner uno (punto 6).
// Todo en una carpeta temporal, con archivos de mentira.
// Correr:  node electron/__tests__/rotulosModelo.test.cjs

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { limpiarDeteccion, limpiarCaja, escribirTamanos, anotarEnLista, artesConProblema, huellaDe } = require('../rotulos-modelo.cjs');
const { respaldarModelos, respaldarIndice, listarRespaldos, leerRespaldo, restaurarRespaldo, restaurarCopiaDeLista } = require('../rotulos-carpeta.cjs');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };
const igual = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), msg + (JSON.stringify(a) === JSON.stringify(b) ? '' : `  → ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`));
const tira = (fn) => { try { fn(); return null; } catch (e) { return e.message || 'error'; } };

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-rotulos-modelo-'));
const leer = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const escritos = [];
const escribir = async (ruta, buf) => { escritos.push(path.basename(ruta)); fs.writeFileSync(ruta, buf); };
const aBuffer = (dataUrl) => Buffer.from(String(dataUrl).replace(/^data:/, ''));
const caja = { x: 6, y: 26, w: 48, h: 10, rotation: 0 };
const corte = { w: 60, h: 40, radius: 3.15 };

(async () => {
try {
  console.log('1. Guardar un modelo');
  {
    const dir = path.join(TMP, 'cat', 'models', 'rot_a');
    // Primera vez: los tres tamaños.
    let r = await escribirTamanos({
      dir, escribir, aBuffer,
      sizes: {
        grande: { dataUrl: 'data:G1', ext: 'PNG', wPx: 734, hPx: 497, cutMm: corte, textBox: caja, arteIncluyeRecuadro: true, deteccion: { tipo: 'recuadro', confianza: 'alta', visto: false } },
        intermedio: { dataUrl: 'data:M1', ext: 'jpg', textBox: caja, arteIncluyeRecuadro: false, deteccion: { tipo: 'nada', confianza: 'baja', visto: false, marcaCambiada: true, otraCosa: 'x' } },
        chico: { dataUrl: 'data:C1', ext: 'png', textBox: caja },
      },
    });
    const previo = { id: 'rot_a', sizes: r.savedSizes };
    igual(fs.readdirSync(dir).sort(), ['chico.png', 'grande.png', 'intermedio.jpg'], 'escribe un archivo por tamaño');
    igual([r.savedSizes.grande.arteFile, r.savedSizes.grande.ext, r.savedSizes.grande.wPx, r.savedSizes.grande.artePath === path.join(dir, 'grande.png')], ['grande.png', 'png', 734, true], 'con sus datos de siempre');
    igual([r.savedSizes.grande.arteIncluyeRecuadro, r.savedSizes.intermedio.arteIncluyeRecuadro, 'arteIncluyeRecuadro' in r.savedSizes.chico], [true, false, false], 'PUNTO 4: guarda la marca de cada tamaño (y si no vino, no inventa una)');
    igual(r.savedSizes.intermedio.deteccion, { tipo: 'nada', confianza: 'baja', visto: false, marcaCambiada: true }, 'PUNTO 5: guarda la confianza y el motivo de la detección (y nada más que eso)');
    ok(!('deteccion' in r.savedSizes.chico), 'sin dato de detección no guarda nada');

    // Segunda vez: cambia el dibujo del grande, el mediano pasa a png y el chico NO viene (se conserva).
    escritos.length = 0;
    r = await escribirTamanos({
      dir, escribir, aBuffer, previo,
      sizes: {
        grande: { dataUrl: 'data:G2', ext: 'png', textBox: caja, arteIncluyeRecuadro: true },
        intermedio: { dataUrl: 'data:M2', ext: 'png', textBox: caja },
        chico: { conservar: true },
      },
    });
    igual(escritos.sort(), ['grande.png', 'intermedio.png'], 'PUNTO 3: el tamaño que se conserva no se vuelve a escribir');
    igual([leer(dir, 'grande.png'), leer(dir, 'chico.png')], ['G2', 'C1'], 'el grande cambia; el chico queda con su archivo de antes');
    igual(fs.readdirSync(dir).sort(), ['chico.png', 'grande.png', 'intermedio.png'], 'el archivo viejo del mediano (jpg) se quita; el del chico NO');
    igual([r.savedSizes.chico.arteFile, JSON.stringify(r.savedSizes.chico.textBox) === JSON.stringify(caja)], ['chico.png', true], 'y el chico sigue en el modelo con su recuadro');

    // Conservar un tamaño que el modelo no tenía, o cuyo archivo ya no está: no inventa nada.
    fs.rmSync(path.join(dir, 'chico.png'));
    r = await escribirTamanos({ dir, escribir, aBuffer, previo, sizes: { grande: { dataUrl: 'data:G3', ext: 'png', textBox: caja }, chico: { conservar: true } } });
    ok(!('chico' in r.savedSizes) && Object.keys(r.savedSizes).join() === 'grande', 'conservar un tamaño sin archivo: no queda un tamaño fantasma');
    r = await escribirTamanos({ dir: path.join(TMP, 'cat', 'models', 'rot_nuevo'), escribir, aBuffer, previo: null, sizes: { grande: { conservar: true } } });
    igual(r.savedSizes, {}, 'conservar en un modelo nuevo: nada');
    igual([limpiarDeteccion(null), limpiarDeteccion('x'), limpiarDeteccion({ tipo: 'raro', confianza: '??' })], [null, null, { tipo: 'mano', confianza: 'baja', visto: false }], 'la detección que llega mal no se copia tal cual');
    igual([limpiarCaja({ x: '1', y: 2, w: 3, h: 4 }), limpiarCaja({ x: 1, y: 2, w: 0, h: 4 }), limpiarCaja({ x: 'a', y: 2, w: 3, h: 4 }), limpiarCaja(null)], [{ x: 1, y: 2, w: 3, h: 4, rotation: 0 }, null, null, null], 'un recuadro que no es un recuadro no se guarda');
  }

  console.log('2. Anotar sin tocar los artes');
  {
    const lista = [
      { id: 'a', nombre: '1', arteIncluyeRecuadro: true, updatedAt: 'antes', sizes: { grande: { arteFile: 'grande.png', textBox: caja }, chico: { arteFile: 'chico.png', textBox: caja } } },
      { id: 'b', nombre: '2', updatedAt: 'antes', sizes: { grande: { arteFile: 'grande.png', textBox: caja } } },
    ];
    const copia = JSON.stringify(lista);
    let r = anotarEnLista(lista, [{ id: 'a', sizes: { grande: { deteccion: { tipo: 'nada', confianza: 'baja', visto: true } } } }], 'AHORA');
    igual([r.tocados, r.lista[0].sizes.grande.deteccion, r.lista[0].updatedAt], [1, { tipo: 'nada', confianza: 'baja', visto: true }, 'antes'], 'anotar "ya lo miré" no cambia la fecha del modelo (no cambió cómo se imprime)');
    ok(JSON.stringify(lista) === copia && r.lista[1] === lista[1], 'no toca la lista original ni los otros modelos');
    r = anotarEnLista(lista, [{ id: 'a', sizes: { chico: { arteIncluyeRecuadro: false, textBox: { x: 1, y: 1, w: 30, h: 4 } }, intermedio: { arteIncluyeRecuadro: true } } }, { id: 'zz', sizes: { grande: { arteIncluyeRecuadro: true } } }], 'AHORA');
    const soloMarca = anotarEnLista(lista, [{ id: 'a', sizes: { chico: { arteIncluyeRecuadro: false } } }], 'AHORA');
    igual([soloMarca.lista[0].sizes.chico.arteIncluyeRecuadro, soloMarca.lista[0].updatedAt], [false, 'AHORA'], 'cambiar solo la marca de un tamaño mueve la fecha del modelo (cambia cómo se imprime: hay que volver a publicarlo)');
    igual([r.tocados, r.lista[0].sizes.chico.arteIncluyeRecuadro, r.lista[0].sizes.chico.textBox, r.lista[0].updatedAt, 'intermedio' in r.lista[0].sizes], [1, false, { x: 1, y: 1, w: 30, h: 4, rotation: 0 }, 'AHORA', false], 'la marca y el recuadro sí mueven la fecha; un tamaño o un modelo que no existe se saltea');
    igual(r.lista[0].sizes.chico.arteFile, 'chico.png', 'lo demás del tamaño queda');
    r = anotarEnLista(lista, [{ id: 'a', sizes: { grande: { textBox: { x: 1 } } } }, { id: 'b', sizes: {} }], 'AHORA');
    igual([r.tocados, JSON.stringify(r.lista) === copia], [0, true], 'un recuadro que no sirve, o nada para anotar: no cambia nada');
    igual(anotarEnLista(null, [{ id: 'a' }]).tocados, 0, 'lista vacía: nada');
  }

  console.log('3. Los respaldos: listar y volver a poner uno');
  {
    const CAT = path.join(TMP, 'catalogo');
    const poner = (rel, contenido) => { const f = path.join(CAT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, contenido); };
    const indice = (lista) => poner('models-index.json', JSON.stringify(lista, null, 2));
    const mod = (id, nombre, tams) => ({ id, nombre, sizes: Object.fromEntries(tams.map((k) => [k, { arteFile: `${k}.png`, artePath: path.join(CAT, 'models', id, `${k}.png`), textBox: caja }])) });
    // El catálogo "de antes": 2 modelos.
    indice([mod('rot_50', '50', ['grande', 'chico']), mod('rot_86', '86', ['grande'])]);
    poner('models/rot_50/grande.png', '50-grande-ANTES'); poner('models/rot_50/chico.png', '50-chico-ANTES'); poner('models/rot_86/grande.png', '86-grande-ANTES');
    const r1 = respaldarModelos(CAT, new Date(2026, 11, 29, 11, 7, 30));
    // El catálogo "de hoy": el 50 cambió, el 86 pasó a llamarse 92 con otro archivo, y hay uno nuevo.
    indice([{ ...mod('rot_50', '50', ['grande', 'intermedio']), arteIncluyeRecuadro: true }, mod('rot_86', '92', ['grande']), mod('rot_nuevo', '7', ['grande'])]);
    poner('models/rot_50/grande.png', '50-grande-HOY'); poner('models/rot_50/intermedio.png', '50-mediano-HOY'); fs.rmSync(path.join(CAT, 'models', 'rot_50', 'chico.png'));
    poner('models/rot_86/grande.png', '86-grande-HOY'); poner('models/rot_nuevo/grande.png', 'nuevo-HOY');
    fs.mkdirSync(path.join(CAT, 'respaldos', 'otra-cosa'), { recursive: true });
    fs.mkdirSync(path.join(CAT, 'respaldos', 'modelos-20261201-090000'), { recursive: true }); // sin lista: dañado
    fs.writeFileSync(path.join(CAT, 'respaldos', 'indice-20261229-120000.json'), '[]');

    const lista = listarRespaldos(CAT);
    igual(lista[0], { nombre: 'indice-20261229-120000.json', fecha: '2026-12-29T12:00:00', modelos: 0, soloLista: true }, 'las copias de la lista también figuran, marcadas');
    fs.rmSync(path.join(CAT, 'respaldos', 'indice-20261229-120000.json'));
    igual(lista.slice(1), [{ nombre: 'modelos-20261229-110730', fecha: '2026-12-29T11:07:30', modelos: 2 }, { nombre: 'modelos-20261201-090000', fecha: '2026-12-01T09:00:00', modelos: null }], 'PUNTO 6: lista con fecha y cantidad de modelos, del más nuevo al más viejo (lo que no es un respaldo no figura)');
    igual(listarRespaldos(path.join(TMP, 'no-existe')), [], 'sin carpeta de respaldos: lista vacía');
    igual(leerRespaldo(CAT, 'modelos-20261229-110730').map((m) => m.nombre), ['50', '86'], 'se pueden leer los modelos de un respaldo');
    ok(/no es un respaldo/.test(tira(() => leerRespaldo(CAT, '../../otra')) || '') && /no es un respaldo/.test(tira(() => leerRespaldo(CAT, 'otra-cosa')) || '') && /no es un respaldo/.test(tira(() => restaurarRespaldo(CAT, 'modelos-20261229-110730/..', {})) || ''), 'un nombre que no es de un respaldo (o que sale de la carpeta) se rechaza');
    ok(/dañado/.test(tira(() => leerRespaldo(CAT, 'modelos-20261201-090000')) || ''), 'un respaldo sin lista de modelos: dañado, lo dice');

    // El respaldo viene de otra PC (o de otra carpeta): sus rutas no son las de acá.
    {
      const f = path.join(r1.carpeta, 'models-index.json');
      const deOtraPc = JSON.parse(fs.readFileSync(f, 'utf8')).map((m) => ({ ...m, sizes: Object.fromEntries(Object.entries(m.sizes).map(([k, s]) => [k, { ...s, artePath: `D:\\OtraPC\\Rotulos\\models\\${m.id}\\${s.arteFile}` }])) }));
      fs.writeFileSync(f, JSON.stringify(deOtraPc, null, 2));
    }

    // Un respaldo al que le falta un archivo NO se restaura (y no toca nada).
    const hoyAntes = leer(CAT, 'models-index.json');
    const copiaRota = path.join(CAT, 'respaldos', 'modelos-20261229-110731');
    fs.cpSync(r1.carpeta, copiaRota, { recursive: true });
    fs.rmSync(path.join(copiaRota, 'models', 'rot_86', 'grande.png'));
    let escrito = null;
    const err = tira(() => restaurarRespaldo(CAT, 'modelos-20261229-110731', { escribirIndice: (l) => { escrito = l; }, ahora: new Date(2026, 11, 30, 9, 0, 0) }));
    ok(/le falta un archivo \(modelo «86», grande\.png\)\. No se cambió nada\./.test(err || '') && escrito === null && leer(CAT, 'models-index.json') === hoyAntes && leer(CAT, 'models', 'rot_50', 'grande.png') === '50-grande-HOY', `al respaldo le falta un archivo: no restaura y no cambia nada ("${err}")`);
    ok(!fs.existsSync(path.join(CAT, 'respaldos', 'modelos-20261230-090000')), 'ni siquiera hace la copia de hoy');
    fs.rmSync(copiaRota, { recursive: true, force: true });

    // Restaurar de verdad.
    const r = restaurarRespaldo(CAT, 'modelos-20261229-110730', {
      escribirIndice: (l) => { escrito = l; fs.writeFileSync(path.join(CAT, 'models-index.json'), JSON.stringify(l, null, 2)); },
      ahora: new Date(2026, 11, 30, 9, 0, 0),
    });
    igual([r.modelos, r.quitados, path.basename(r.copiaDeHoy)], [2, 1, 'modelos-20261230-090000'], 'PUNTO 6: restaura los 2 modelos, quita el que no estaba y dice dónde quedó la copia de hoy');
    igual([leer(r.copiaDeHoy, 'models', 'rot_50', 'grande.png'), JSON.parse(leer(r.copiaDeHoy, 'models-index.json')).map((m) => m.nombre)], ['50-grande-HOY', ['50', '92', '7']], 'antes de tocar nada guardó el catálogo de hoy');
    igual([leer(CAT, 'models', 'rot_50', 'grande.png'), leer(CAT, 'models', 'rot_50', 'chico.png'), leer(CAT, 'models', 'rot_86', 'grande.png')], ['50-grande-ANTES', '50-chico-ANTES', '86-grande-ANTES'], 'los artes vuelven a ser los del respaldo');
    igual([fs.readdirSync(path.join(CAT, 'models', 'rot_50')).sort(), fs.readdirSync(path.join(CAT, 'models')).sort()], [['chico.png', 'grande.png'], ['rot_50', 'rot_86']], 'sin archivos ni carpetas de más (el mediano de hoy y el modelo nuevo se fueron)');
    igual([escrito.map((m) => m.nombre), escrito[0].sizes.chico.artePath === path.join(CAT, 'models', 'rot_50', 'chico.png'), 'arteIncluyeRecuadro' in escrito[0]], [['50', '86'], true, false], 'la lista vuelve a ser la del respaldo (el «86» recupera su nombre), con las rutas de esta PC');
    igual(listarRespaldos(CAT).map((x) => x.nombre).slice(0, 2), ['modelos-20261230-090000', 'modelos-20261229-110730'], 'y la copia de hoy queda en la lista, para volver atrás');

    // Un respaldo sin modelos no deja el catálogo vacío.
    {
      const vacio = path.join(CAT, 'respaldos', 'modelos-20261101-080000');
      fs.mkdirSync(vacio, { recursive: true }); fs.writeFileSync(path.join(vacio, 'models-index.json'), '[]');
      const antes = leer(CAT, 'models-index.json');
      ok(/quedaría vacío/.test(tira(() => restaurarRespaldo(CAT, 'modelos-20261101-080000', { escribirIndice: () => { throw new Error('no debía'); } })) || '') && leer(CAT, 'models-index.json') === antes, 'un respaldo con la lista vacía no se restaura');
      fs.rmSync(vacio, { recursive: true, force: true });
    }
    // Volver a poner una copia de la lista: recuadros y marcas, sin tocar dibujos ni modelos.
    {
      // Fechas lejanas a propósito: la copia tiene que ser posterior a los dibujos recién creados.
      const escribirIndice = (l) => fs.writeFileSync(path.join(CAT, 'models-index.json'), JSON.stringify(l, null, 2));
      const original = leer(CAT, 'models-index.json');
      const antes = JSON.parse(original).map((m) => (m.id === 'rot_50' ? { ...m, arteIncluyeRecuadro: true } : m));
      escribirIndice(antes);
      const copia = path.basename(respaldarIndice(CAT, new Date(2099, 11, 30, 9, 30, 0)));
      // Después el programa cambió una marca y un recuadro; llegó un modelo y se fue otro.
      const caja2 = { x: 9, y: 9, w: 9, h: 9, rotation: 0 };
      const hoy = antes.filter((m) => m.id !== 'rot_86').map((m) => ({ ...m, nombre: '50 bis', sizes: { ...m.sizes, grande: { ...m.sizes.grande, dpi: 777, textBox: caja2, arteIncluyeRecuadro: false, deteccion: { tipo: 'libre', confianza: 'alta', visto: false, marcaCambiada: true } } } }));
      hoy.push({ id: 'rot_z', nombre: '99', sizes: { grande: { arteFile: 'grande.png', textBox: caja2 } } });
      escribirIndice(hoy);
      const r2 = restaurarCopiaDeLista(CAT, copia, { escribirIndice, ahora: new Date(2099, 11, 30, 9, 40, 0) });
      const queda = JSON.parse(leer(CAT, 'models-index.json'));
      igual([r2.modelos, r2.quitados, r2.soloLista, path.basename(r2.copiaDeHoy)], [1, 0, true, 'indice-20991230-094000.json'], 'copia de la lista: cambia 1 modelo y antes copia la de hoy');
      igual([queda.map((m) => m.nombre), queda[0].sizes.grande.textBox, queda[0].sizes.grande.dpi], [['50 bis', '99'], caja, 777], 'vuelve el recuadro; no toca nombres ni dibujos, ni agrega ni quita modelos');
      igual([queda[0].sizes.grande.arteIncluyeRecuadro, queda[0].sizes.chico.arteIncluyeRecuadro, 'deteccion' in queda[0].sizes.grande, JSON.stringify(queda[1]) === JSON.stringify(hoy[1])], [true, true, false, true], 'vuelve la marca, escrita en cada tamaño para que la medición no la cambie sola otra vez');
      igual(JSON.parse(leer(r2.copiaDeHoy))[0].nombre, '50 bis', 'y la lista de hoy quedó copiada');
      const otra = restaurarCopiaDeLista(CAT, copia, { escribirIndice: () => { throw new Error('no debía escribir'); }, ahora: new Date(2099, 11, 30, 9, 41, 0) });
      igual(otra.modelos, 0, 'si ya está igual, no escribe nada');
      igual(leerRespaldo(CAT, copia).length, 2, 'y se puede leer, para traer solo algunos recuadros');
      ok(/no es una copia/.test(tira(() => restaurarCopiaDeLista(CAT, '../models-index.json', {})) || '') && /no es un respaldo/.test(tira(() => leerRespaldo(CAT, '../indice-20991230-093000.json')) || ''), 'no se puede pedir un archivo de otro lado');
      fs.writeFileSync(path.join(CAT, 'respaldos', 'indice-20991230-080000.json'), '[]');
      ok(/ningún modelo/.test(tira(() => restaurarCopiaDeLista(CAT, 'indice-20991230-080000.json', { escribirIndice })) || ''), 'una copia vacía no se restaura');
      const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8');
      ok(/esCopiaDeLista\(nombre\) \? rotulosCarpeta\.restaurarCopiaDeLista : rotulosCarpeta\.restaurarRespaldo/.test(main), 'el main elige según qué respaldo sea');
      escribirIndice(JSON.parse(original));
    }

    // Dibujos que cambiaron después de la copia, y "Está bien así" posteriores.
    {
      const C = path.join(TMP, 'cat-arte'); const dir = path.join(C, 'models', 'rot_a');
      fs.mkdirSync(dir, { recursive: true });
      const idx = path.join(C, 'models-index.json');
      const leerIdx = () => JSON.parse(leer(idx));
      const guardar = (l) => fs.writeFileSync(idx, JSON.stringify(l));
      const con = async (previo, textos) => (await escribirTamanos({ dir, escribir, aBuffer, previo, sizes: Object.fromEntries(Object.entries(textos).map(([k, t]) => [k, { dataUrl: `data:${t}`, ext: 'png', textBox: caja }])) })).savedSizes;
      const m0 = { id: 'rot_a', nombre: '50', arteIncluyeRecuadro: true, sizes: await con(null, { grande: 'G1', intermedio: 'M1', chico: 'C1' }) };
      igual(m0.sizes.grande.arteHuella, huellaDe(Buffer.from('G1')), 'cada arte guardado lleva su huella');
      guardar([m0]);
      const copia = path.basename(respaldarIndice(C, new Date()));
      const caja2 = { x: 1, y: 1, w: 20, h: 9, rotation: 0 };
      const s2 = await con(m0, { grande: 'G2', intermedio: 'M1', chico: 'C1' });
      for (const k of Object.keys(s2)) { s2[k].textBox = caja2; s2[k].deteccion = { tipo: 'recuadro', confianza: 'alta', visto: k === 'chico' }; }
      guardar([{ ...m0, arteIncluyeRecuadro: false, sizes: s2 }]);
      const antes = leer(idx);
      const mira = restaurarCopiaDeLista(C, copia, { simular: true, escribirIndice: () => { throw new Error('no debía escribir'); } });
      igual([mira.modelos, mira.otroArte, mira.vistos, mira.copiaDeHoy, leer(idx) === antes, fs.readdirSync(path.join(C, 'respaldos')).length], [1, [{ nombre: '50', key: 'grande' }], [{ nombre: '50', key: 'chico' }], null, true, 1], 'antes de restaurar dice qué dibujo cambió y qué "Está bien así" se pierde, sin escribir');
      restaurarCopiaDeLista(C, copia, { escribirIndice: guardar });
      const q = leerIdx()[0].sizes;
      igual([q.grande.textBox, q.intermedio.textBox, q.chico.textBox], [caja2, caja, caja], 'el tamaño con otro dibujo NO se toca; los demás vuelven');
      igual([q.grande.arteIncluyeRecuadro, q.grande.deteccion.visto], [false, false], 'y conserva la marca que tenía');
      // Copias de antes (sin huella): vale la fecha del archivo.
      const sin = JSON.parse(JSON.stringify([m0])); for (const s of Object.values(sin[0].sizes)) delete s.arteHuella;
      const hace = (min) => new Date(Date.now() - min * 60000);
      for (const k of ['grande', 'intermedio', 'chico']) fs.utimesSync(path.join(dir, `${k}.png`), hace(60), hace(60));
      guardar(sin);
      const vieja = path.basename(respaldarIndice(C, hace(30)));
      fs.utimesSync(path.join(dir, 'grande.png'), hace(5), hace(5));
      igual(restaurarCopiaDeLista(C, vieja, { simular: true }).otroArte.map((x) => x.key), ['grande'], 'copia de antes, sin huella: el dibujo escrito después de la copia no es el mismo');
      const f0 = fs.statSync(path.join(dir, 'chico.png')).mtimeMs;
      const s3 = await con(sin[0], { chico: 'C1' });
      ok(fs.statSync(path.join(dir, 'chico.png')).mtimeMs === f0 && !s3.chico.arteHuella, 'volver a cargar el mismo dibujo no lo reescribe ni lo hace pasar por otro');

      // Varias del mismo segundo: la última primero, contando como número.
      const seg = new Date(2026, 11, 29, 8, 0, 0);
      for (let i = 0; i < 11; i++) respaldarIndice(C, seg);
      igual(listarRespaldos(C).map((x) => x.nombre).filter((n) => /-080000/.test(n)).map((n) => Number(/-080000-(\d+)/.exec(n)?.[1] || 1)), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1], 'las copias del mismo segundo salen en orden');

      // Artes con problema.
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from([0, 0, 0, 28]), Buffer.alloc(36), Buffer.from([0, 0, 0, 0]), Buffer.from('IEND'), Buffer.from([1, 2, 3, 4])]);
      const D = path.join(TMP, 'artes'); fs.mkdirSync(D);
      const M = [['bien.png', png], ['bien.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xd9])], ['vacio.png', Buffer.alloc(0)], ['cortado.png', png.subarray(0, 30)], ['texto.png', Buffer.from('hola, no soy una imagen')], ['falta.png', null]].map(([n, b]) => { if (b) fs.writeFileSync(path.join(D, n), b); return { id: n, sizes: { grande: { arteFile: n } } }; });
      igual((await artesConProblema(M, () => D)).map((x) => [x.id, x.motivo]), [
        ['vacio.png', 'El archivo del dibujo está vacío.'], ['cortado.png', 'El archivo del dibujo está cortado.'],
        ['texto.png', 'El archivo del dibujo está dañado: no es una imagen.'], ['falta.png', 'Falta el archivo del dibujo.'],
      ], 'artes vacíos, cortados, dañados o que faltan: cada uno con su motivo; los buenos no figuran');
    }

    // Copia solo de la lista (antes de anotarle algo).
    const ci = respaldarIndice(CAT, new Date(2026, 11, 30, 10, 0, 0));
    igual([path.basename(ci), leer(ci) === leer(CAT, 'models-index.json'), path.basename(respaldarIndice(CAT, new Date(2026, 11, 30, 10, 0, 0)))], ['indice-20261230-100000.json', true, 'indice-20261230-100000-2.json'], 'copia de la lista de modelos, sin pisar una anterior');
    ok(respaldarIndice(path.join(TMP, 'sin-catalogo')) === null, 'sin catálogo: nada que copiar');
  }
} finally {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* temporal */ }
}
console.log(`\n${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
})();
