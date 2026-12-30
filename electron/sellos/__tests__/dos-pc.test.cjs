// SELLOS: la galería compartida entre dos PC. Cada "PC" tiene su propia memoria, su nombre
// y su galería vieja sin compartir; la carpeta y la web (de mentira) son las mismas.
// Correr: node electron/sellos/__tests__/dos-pc.test.cjs
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const Module = require('node:module');
const origLoad = Module._load;
Module._load = function (request, ...resto) { return request === 'electron' ? { net: { fetch: (...a) => fetch(...a) } } : origLoad.call(this, request, ...resto); };
const supabase = require('../../intake/supabase.cjs');
const { crearSupabaseFalso } = require('../../intake/__tests__/supabase-falso.cjs');
const { crearAnotador } = require('../../intake/publicar-web.cjs');
const { registrar } = require('../ipc.cjs');
const { crearCarpeta, ubicar } = require('../carpeta.cjs');
const { crearCatalogo, LISTAS } = require('../catalogo.cjs');
const { tomar } = require('../../candado.cjs');
const { listarRespaldos } = require('../respaldos.cjs');

// Modo ayudante: otro programa de verdad, que edita muchas veces la misma galería.
if (process.argv[2] === 'editar') {
  const [, , , rotulos, local, memoria, pc, desde, cuantos] = process.argv;
  const c = crearCarpeta({ rotulosCompartida: () => rotulos, localBase: local, memoria, pc });
  (async () => { for (let i = 0; i < Number(cuantos); i += 1) await c.escribir((k) => k.editar(`dib_q${String(Number(desde) + i).padStart(2, '0')}`, { nombre: `${pc} ${i}` })); process.exit(0); })().catch((e) => { console.error(e); process.exit(1); });
  return;
}

let oks = 0; let fallas = 0;
const ok = (c, m) => { if (c) oks += 1; else { fallas += 1; console.log('  FALLA ' + m); } };
const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'sellos-2pc-'));
const svg = (n) => `<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm" viewBox="0 0 10 10">\n<path fill="#000" d="M0 0L${n} 0L9 9Z"/>\n</svg>\n`;
const entrada = (codigo, n = 5) => ({ codigo, origen: `o${codigo}${n}`, svg: svg(n), ancho: 8, alto: 7, avisos: [] });
const Q = (i) => `Q${String(i).padStart(2, '0')}`;
let escenas = 0;

async function escena({ web = true } = {}) {
  const dir = path.join(raiz, `e${escenas += 1}`); const red = path.join(dir, 'Clientes'); const rotulos = path.join(red, 'Rotulos'); fs.mkdirSync(rotulos, { recursive: true });
  const falso = web ? crearSupabaseFalso() : null; if (falso) await falso.abrir();
  const PC = (nombre) => {
    const ud = path.join(dir, nombre); fs.mkdirSync(ud, { recursive: true });
    const canales = {}; const est = { compartida: rotulos, elegir: null };
    registrar({
      ipcMain: { handle: (c, fn) => { canales[c] = (a) => fn(null, a); } }, dialog: {}, ventana: () => null, supabase,
      ultimasCarpetas: { abrir: async () => ({ canceled: false, filePaths: [est.elegir] }) },
      rotulosCompartida: () => est.compartida, localBase: path.join(ud, 'sellos'), memoria: path.join(ud, 'sellos-memoria.json'),
      config: () => (falso ? { supabaseUrl: falso.url, serviceKey: falso.clave } : {}), anotador: () => crearAnotador(path.join(ud, 'registro.json')),
    });
    return { est, ud, local: path.join(ud, 'sellos'), pide: (c, a) => canales[`sellos:${c}`](a) };
  };
  return { dir, red, rotulos, sellos: path.join(red, 'Sellos'), falso, A: PC('MOSTRADOR'), B: PC('MARIANO'), T: (t) => [...falso.tablas[`${t}_sellos`].values()], fin: async () => { if (falso) await falso.cerrar(); } };
}

(async () => {
  console.log('A. Cargar en una y verlo en la otra');
  let e = await escena(); const { A, B } = e;
  let r = await A.pide('estado');
  ok(r.ok && r.compartida && r.base === e.sellos && r.dibujos.length === 0 && r.tipografias.length === 5 && r.sugeridos.length === 7, `se crea al lado de la de rótulos (${r.error || r.base})`);
  ok(!fs.existsSync(A.local) && fs.readdirSync(e.rotulos).length === 0, 'nada queda suelto en la PC ni en la carpeta de rótulos');
  r = await A.pide('dibujos-aplicar', { entradas: [1, 2, 3, 4, 5, 6].map((i) => entrada(Q(i))) }); ok(r.ok && r.nuevos === 6, 'la PC A carga seis');
  await A.pide('dibujo-editar', { id: 'dib_q01', cambios: { nombre: 'Huellas', categoria: 'Animales' } });
  r = await B.pide('estado'); ok(r.dibujos.length === 6 && r.dibujos[0].nombre === 'Huellas' && r.dibujos[0].categoria === 'Animales', 'la PC B los ve, con el nombre y la categoría puestos a mano');
  const cf = path.join(e.dir, 'fabricante'); fs.mkdirSync(cf); fs.writeFileSync(path.join(cf, 'Q90.svg'), svg(4)); B.est.elegir = cf;
  r = await B.pide('carpeta-elegir'); ok(r.nuevos.length === 1 && r.ausentes.length === 6, 'la PC B compara su carpeta contra lo que cargó la A');

  console.log('B. Editar y apagar desde las dos, y publicar');
  r = await A.pide('publicar', {}); ok(r.ok && r.resultado.publicado && r.resultado.nuevos.length === 18, `publica la A ${r.error || ''}`);
  await B.pide('dibujo-editar', { id: 'dib_q02', cambios: { activo: false } }); await B.pide('tipografia-editar', { id: 'chewy', cambios: { activo: false } });
  await A.pide('dibujo-editar', { id: 'dib_q03', cambios: { nombre: 'Flor' } });
  r = await B.pide('web-comparar'); ok(r.ok && !r.nuevos.length && !r.ajenos.length && r.cambian.length === 1 && r.estado.dibujos[2].nombre === 'Flor', 'la B no ve nada "nuevo" ni "ajeno": sólo lo que cambió');
  r = await B.pide('publicar', {}); ok(r.resultado.publicado && r.resultado.archivosSubidos === 0, 'publica la B sin volver a subir nada');
  r = await A.pide('publicar', {}); const q2 = e.T('dibujos').find((x) => x.id === 'dib_q02');
  ok(r.resultado.publicado && r.resultado.iguales > 0 && !r.resultado.prenden.length && !r.resultado.cambian.length && q2.activo === false && e.T('tipografias').find((x) => x.id === 'chewy').activo === false && e.T('dibujos')[0].nombre === 'Huellas', 'la A publica de nuevo y NO prende lo que apagó la B');
  const S = (await A.pide('estado')).sugeridos.find((s) => s.tipografia_id === 'arimo');
  await B.pide('sugerido-guardar', { ...S, nombre: 'De la B' }); r = await A.pide('sugerido-guardar', { ...S, nombre: 'De la A' }); r = await A.pide('sugerido-guardar', { ...(await A.pide('estado')).sugeridos.find((s) => s.id === S.id), nombre: 'De la A' });
  ok(r.ok, 'un sugerido se edita desde las dos');
  const v = r.sugeridos.find((s) => s.id === S.id); await new Promise((q) => setTimeout(q, 5)); await B.pide('sugerido-guardar', { ...v, nombre: 'B otra vez' }); r = await A.pide('sugerido-guardar', { ...v, nombre: 'A pisa' });
  ok(!r.ok && /otra PC/.test(r.error), 'con una copia vieja abierta no se pisa lo de la otra');
  r = await A.pide('sugerido-guardar', { nombre: 'No entra', aparato: '910', orientacion: 'horizontal', tipografia_id: 'arimo', datos: [{ texto: 'Escuela Normal Superior Carbó de Córdoba', relleno: 'ninguno' }], dibujo_id: 'dib_q01' });
  ok(!r.ok && /no se puede armar/.test(r.error), `el proceso principal rechaza uno que no entra (${r.error})`);

  console.log('C. A la vez');
  const cada = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => (i % 2 ? A : B).pide('dibujo-editar', { id: `dib_${Q(i).toLowerCase()}`, cambios: { categoria: `c${i}` } })));
  r = await A.pide('estado'); ok(cada.every((x) => x.ok) && r.dibujos.every((d, i) => d.categoria === `c${i + 1}`), 'seis cambios cruzados: no se pierde ninguno');
  await A.pide('dibujos-aplicar', { entradas: Array.from({ length: 34 }, (_, i) => entrada(Q(i + 7))) });
  const otro = (pc, desde) => new Promise((fin) => { let s = ''; const h = spawn(process.execPath, [__filename, 'editar', e.rotulos, path.join(e.dir, pc, 'l'), path.join(e.dir, pc, 'm.json'), pc, desde, 20], { stdio: ['ignore', 'ignore', 'pipe'] }); h.stderr.on('data', (d) => { s += d; }); h.on('exit', (c) => fin([c, s])); });
  const dos = await Promise.all([otro('P1', 1), otro('P2', 21)]); r = await A.pide('estado');
  ok(dos.every(([c]) => c === 0) && r.dibujos.length === 40 && r.dibujos.every((d, i) => d.nombre === `${i < 20 ? 'P1' : 'P2'} ${i % 20}`), `dos programas escribiendo juntos, 20 cambios cada uno: están los 40 ${dos.map((x) => x[1]).join('').slice(0, 300)}`);
  let c1 = await tomar(e.sellos, '.publicando', { pc: 'OTRA', pid: 1 }); r = await A.pide('publicar', {}); ok(!r.ok && /OTRA está publicando/.test(r.error), 'si otra publica, espera y dice cuál');
  ok((await B.pide('dibujo-editar', { id: 'dib_q01', cambios: { nombre: 'Mientras' } })).ok, 'mientras se publica se puede editar'); c1.soltar();
  ok(!fs.readdirSync(e.sellos).some((f) => /^\.(guardando|publicando)/.test(f)), 'no quedan candados');

  console.log('D. Red caída');
  const lejos = `${e.red}-sin-red`; fs.renameSync(e.red, lejos); const web0 = JSON.stringify([e.T('dibujos'), e.T('sugeridos')]);
  for (const [canal, arg] of [['estado'], ['svgs'], ['web-comparar'], ['publicar', {}], ['dibujo-editar', { id: 'dib_q01', cambios: { nombre: 'X' } }], ['respaldos']]) {
    r = await A.pide(canal, arg); ok(!r.ok && /no responde/.test(r.error) && !r.dibujos, `${canal}: lo dice y no muestra una galería vacía`);
  }
  ok(!fs.existsSync(e.red) && JSON.stringify([e.T('dibujos'), e.T('sugeridos')]) === web0, 'no crea la carpeta ni cambia la web');
  fs.renameSync(lejos, e.red); r = await A.pide('estado'); ok(r.dibujos.length === 40 && r.dibujos[0].nombre === 'Mientras', 'vuelve la red: está todo');
  fs.renameSync(e.sellos, `${e.sellos}-x`); r = await A.pide('estado'); ok(!r.ok && /antes estaba/.test(r.error) && !fs.existsSync(e.sellos), 'si falta sólo la carpeta Sellos, no crea otra vacía'); fs.renameSync(`${e.sellos}-x`, e.sellos);
  // A mitad de una escritura: se corta al tercer archivo, y entre los archivos y la lista.
  const orig = { w: fs.writeFileSync, r: fs.renameSync, rd: fs.readFileSync };
  const cortar = async (cuando, fn) => { let n = 0; fs.writeFileSync = (f, ...a) => { if (String(f).startsWith(e.sellos) && cuando(String(f)) && ++n >= 1) throw Object.assign(new Error('red'), { code: 'UNKNOWN', syscall: 'open' }); return orig.w(f, ...a); }; try { return await fn(); } finally { fs.writeFileSync = orig.w; } };
  const antes = () => LISTAS.map((f) => fs.readFileSync(path.join(e.sellos, f), 'utf8')).join();
  let foto = antes();
  for (const [que, cuando] of [['en el tercer dibujo', (f) => /Q52-/.test(f)], ['al escribir la lista', (f) => /dibujos-index\.json\.tmp$/.test(f)]]) {
    r = await cortar(cuando, () => A.pide('dibujos-aplicar', { entradas: [50, 51, 52, 53].map((i) => entrada(Q(i))) }));
    ok(!r.ok && /dejó de responder/.test(r.error) && antes() === foto, `se corta ${que}: lo dice y la lista queda igual (${r.error})`);
    r = await B.pide('estado'); ok(r.ok && r.dibujos.length === 40, 'y la otra PC la lee bien');
  }
  r = await B.pide('dibujos-aplicar', { entradas: [50, 51, 52, 53].map((i) => entrada(Q(i))) }); ok(r.ok && r.nuevos === 4, 'después se carga entera');
  // Publicando: la red se va mientras lee los archivos.
  await A.pide('dibujo-editar', { id: 'dib_q05', cambios: { nombre: 'Nuevo nombre' } }); const w1 = JSON.stringify(e.T('dibujos'));
  let leidos = 0; fs.readFileSync = (f, ...a) => { if (String(f).startsWith(e.sellos) && /\.svg$/.test(String(f)) && ++leidos > 5) { throw Object.assign(new Error('red'), { code: 'ENOENT', syscall: 'open' }); } if (leidos > 5 && String(f).startsWith(e.sellos)) throw Object.assign(new Error('red'), { code: 'ENOENT', syscall: 'open' }); return orig.rd(f, ...a); };
  const existe = fs.existsSync; fs.existsSync = (f) => (leidos > 5 && String(f).startsWith(e.sellos) ? false : existe(f));
  r = await A.pide('publicar', {}); fs.readFileSync = orig.rd; fs.existsSync = existe;
  ok(!r.ok && JSON.stringify(e.T('dibujos')) === w1, `la red se va a mitad de publicar: no publica nada (${r.error})`);
  r = await A.pide('publicar', {}); ok(r.ok && r.resultado.publicado, `y la próxima sale (${r.error || ''})`);

  console.log('E. Candado abandonado');
  fs.writeFileSync(path.join(e.sellos, '.guardando'), JSON.stringify({ pc: 'APAGADA', pid: 1, token: 'z' }));
  const corta = crearCarpeta({ rotulosCompartida: () => e.rotulos, localBase: A.local, memoria: path.join(A.ud, 'sellos-memoria.json'), candado: { esperaMs: 300 } });
  let m = ''; try { await corta.escribir(() => 1); } catch (x) { m = x.message; } ok(/APAGADA está guardando/.test(m), 'uno reciente de otra PC se respeta');
  const hace2min = new Date(Date.now() - 120000); fs.utimesSync(path.join(e.sellos, '.guardando'), hace2min, hace2min);
  ok(await corta.escribir(() => 'pasó') === 'pasó', 'uno sin renovar hace dos minutos se retira');
  fs.writeFileSync(path.join(e.sellos, '.guardando'), JSON.stringify({ pc: os.hostname(), pid: process.pid, token: 'mio-de-antes' })); ok(await corta.escribir(() => 'pasó') === 'pasó', 'uno que quedó de este mismo programa, también');
  const t1 = await tomar(e.sellos, '.guardando', { latidoMs: 60, viejoMs: 400 }); await new Promise((q) => setTimeout(q, 900)); m = ''; try { await tomar(e.sellos, '.guardando', { pc: 'B', viejoMs: 400, esperaMs: 100 }); } catch (x) { m = x.code; } ok(m === 'OCUPADO', 'mientras se renueva no vence, aunque tarde'); t1.soltar();
  const t2 = await tomar(e.sellos, '.guardando'); fs.writeFileSync(path.join(e.sellos, '.guardando'), JSON.stringify({ pc: 'B', token: 'b' })); m = ''; try { t2.pulso(); } catch (x) { m = x.code; } t2.soltar(); ok(m === 'PERDIDO' && fs.existsSync(path.join(e.sellos, '.guardando')), 'si otra lo tomó, no escribe ni le borra el candado'); fs.rmSync(path.join(e.sellos, '.guardando'));

  console.log('E2. La red se cae justo al revisar el candado');
  { const abre = fs.readFileSync; const existe = fs.existsSync; const lk = path.join(e.sellos, '.guardando');
    for (const [code, dirCaido] of [['ENOENT', true], ['UNKNOWN', false], ['ENETUNREACH', true]]) {
      let caida = false;
      fs.readFileSync = (f, ...a) => { if (caida && String(f) === lk) throw Object.assign(new Error(`${code}: open`), { code, syscall: 'open' }); return abre(f, ...a); };
      fs.existsSync = (f) => (caida && dirCaido && path.resolve(String(f)) === path.resolve(e.sellos) ? false : existe(f));
      const c0 = abre(path.join(e.sellos, 'dibujos-index.json'), 'utf8'); m = '';
      try { await corta.escribir((c) => { caida = true; c.editar('dib_q01', { nombre: 'No va' }); }); } catch (x) { m = x.message; } finally { fs.readFileSync = abre; fs.existsSync = existe; }
      ok(/dejó de responder/.test(m) && !/Otra PC/.test(m) && abre(path.join(e.sellos, 'dibujos-index.json'), 'utf8') === c0, `${code}: dice que no se llega a la carpeta, y no escribe (${m})`); fs.rmSync(lk, { force: true });
    }
    let veces = 0; fs.readFileSync = (f, ...a) => { if (String(f) === lk && (veces += 1) <= 2) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY', syscall: 'open' }); return abre(f, ...a); };
    try { r = await corta.escribir((c) => c.editar('dib_q01', { nombre: 'Huellas' })); } finally { fs.readFileSync = abre; } ok(r.nombre === 'Huellas' && veces > 2, 'un tropiezo de un instante no frena');
    m = ''; try { await corta.escribir((c) => { fs.rmSync(lk); c.editar('dib_q01', { nombre: 'No va' }); }); } catch (x) { m = x.message; } ok(/Otra PC tomó/.test(m), 'si la carpeta está y el candado no es el nuestro, sí fue otra PC'); }

  console.log('E3. Una lista dañada: se lee la copia, y no prende ni apaga nada hasta confirmarla');
  { await A.pide('dibujo-editar', { id: 'dib_q05', cambios: { activo: true } }); await A.pide('publicar', {}); await A.pide('dibujo-editar', { id: 'dib_q05', cambios: { activo: false } }); await A.pide('publicar', {});
    const web0 = JSON.stringify([e.T('dibujos'), e.T('tipografias'), e.T('sugeridos')]); const f = path.join(e.sellos, 'dibujos-index.json'); const q5 = () => e.T('dibujos').find((x) => x.id === 'dib_q05').activo;
    ok(q5() === false && !(await A.pide('estado')).deCopia.length, 'Q05 apagado en la web, listas sanas');
    fs.writeFileSync(f, '[{"id":"dib_q0'); const sub0 = e.falso.registro.length;
    r = await B.pide('estado'); ok(r.ok && r.deCopia.join() === 'dibujos' && r.dibujos.find((d) => d.id === 'dib_q05').activo === true, 'avisa cuál, y la copia la trae prendida');
    r = await B.pide('web-comparar'); ok(r.ok && r.deCopia.join() === 'dibujos', 'también al comparar');
    r = await B.pide('publicar', { apagar: ['dibujos/x'], confirmaMuchos: true }); ok(r.ok && !r.resultado.publicado && /copia anterior/.test(r.resultado.motivo) && JSON.stringify([e.T('dibujos'), e.T('tipografias'), e.T('sugeridos')]) === web0 && !e.falso.registro.slice(sub0).some((x) => ['subir', 'tabla'].includes(x.op)), 'publicar no toca nada en la web');
    r = await A.pide('dibujo-editar', { id: 'dib_q01', cambios: { nombre: 'X' } }); ok(!r.ok && /confirmala/.test(r.error) && fs.readFileSync(f, 'utf8').startsWith('[{"id":"dib_q0'), 'editar esa lista tampoco: taparía el daño');
    ok((await A.pide('estado')).deCopia.length === 1, 'el aviso sigue');
    r = await A.pide('listas-confirmar'); ok(r.ok && !r.deCopia.length && fs.readdirSync(e.sellos).some((x) => x.startsWith('dibujos-index.json.roto-')), `se confirma, y la dañada queda aparte (${r.error || ''})`);
    ok(!(await B.pide('estado')).deCopia.length && q5() === false, 'la otra PC ya la ve sana, y la web no cambió');
    r = await B.pide('web-comparar'); ok(r.prenden.some((x) => x.id === 'dib_q05'), 'antes de publicar dice que lo volvería a prender');
    r = await B.pide('dibujo-editar', { id: 'dib_q05', cambios: { activo: false } }); r = await B.pide('publicar', {}); ok(r.resultado.publicado && q5() === false, 'corregido, publica y sigue apagado');
    // Otra PC guardando: por un instante sólo está la copia.
    const abre = fs.readFileSync; let n = 0; const bueno = abre(f, 'utf8'); fs.renameSync(f, `${f}.x`); fs.readFileSync = (p, ...a) => { if (String(p) === `${f}.bak` && (n += 1) === 2) fs.writeFileSync(f, bueno); return abre(p, ...a); };
    try { r = await A.pide('estado'); } finally { fs.readFileSync = abre; } fs.rmSync(`${f}.x`); ok(r.ok && !r.deCopia.length, 'un guardado de otra PC a mitad de camino no se toma por daño'); }

  console.log('F. Respaldos');
  const d0 = (await A.pide('estado')).dibujos; ok((await A.pide('respaldos')).respaldos.length >= 2, 'hay copias de hoy');
  r = await A.pide('dibujos-aplicar', { entradas: [entrada('Q01', 9)], apagar: ['Q04'] }); const R = (await B.pide('respaldos')).respaldos; ok(R[0].dibujos === d0.length, 'antes de cada carga se guarda una');
  const d1 = d0.find((d) => d.codigo === 'Q01'); fs.rmSync(path.join(e.sellos, 'dibujos', d1.archivo)); const ahora = antes();
  r = await B.pide('respaldo-volver', R[0].nombre);
  ok(r.ok && !r.faltan.length && JSON.stringify(r.estado.dibujos) === JSON.stringify(d0) && fs.existsSync(path.join(e.sellos, 'dibujos', d1.archivo)), `la otra PC vuelve a la copia, y repone el archivo borrado (${r.error || ''})`);
  r = await A.pide('respaldo-volver', (await A.pide('respaldos')).respaldos[0].nombre); ok(r.ok && LISTAS.every((f) => JSON.stringify(JSON.parse(fs.readFileSync(path.join(e.sellos, f)))) === JSON.stringify(JSON.parse(ahora.split('],[').length ? fs.readFileSync(path.join(e.sellos, f)) : '[]'))) && r.estado.dibujos.find((d) => d.codigo === 'Q04').activo === false, 'y se puede deshacer');
  for (const f of ['dibujos-index.json', 'dibujos-index.json.bak']) fs.writeFileSync(path.join(e.sellos, f), '{roto');
  r = await A.pide('estado'); ok(!r.ok && /dañada/.test(r.error), 'lista dañada: lo dice'); r = await A.pide('respaldos'); const sana = r.respaldos.find((x) => x.dibujos);
  r = await A.pide('respaldo-volver', sana.nombre); ok(r.ok && r.estado.dibujos.length === sana.dibujos, `y un respaldo la arregla (${r.error || ''})`);
  for (const f of LISTAS) for (const x of [f, `${f}.bak`]) fs.rmSync(path.join(e.sellos, x), { force: true });
  r = await A.pide('estado'); ok(!r.ok && /no se pudo leer/.test(r.error), 'si faltan las listas no se toma como vacía'); r = await A.pide('respaldo-volver', sana.nombre); ok(r.ok, `se recupera (${r.error || ''})`);
  ok(!(await A.pide('respaldo-volver', '../x')).ok, 'no acepta otra carpeta'); ok(listarRespaldos(path.join(raiz, 'nada')).length === 0, 'sin respaldos: vacío');
  await e.fin();

  console.log('G. Lo que cada PC ya tenía sin compartir');
  e = await escena({ web: false });
  for (const [P, cod, nom] of [[e.A, ['Q01', 'Q02'], 'De A'], [e.B, ['Q02', 'Q03'], 'De B']]) {
    P.est.compartida = ''; r = await P.pide('estado'); ok(r.ok && !r.compartida && r.base === P.local, 'sin carpeta compartida, la de la PC');
    await P.pide('dibujos-aplicar', { entradas: cod.map((c) => entrada(c)) }); await P.pide('dibujo-editar', { id: 'dib_q02', cambios: { nombre: nom } }); await P.pide('tipografia-editar', { id: 'chewy', cambios: { activo: nom === 'De B' } });
    await P.pide('sugerido-guardar', { nombre: `Sug ${nom}`, aparato: '901', orientacion: 'horizontal', tipografia_id: 'arimo', datos: [], dibujo_id: 'dib_q02' });
    P.est.compartida = e.rotulos;
  }
  const localA = JSON.stringify(crearCatalogo(e.A.local).listar());
  r = await e.A.pide('estado'); ok(r.traido?.dibujos === 2 && r.dibujos[1].nombre === 'De A' && r.tipografias.find((t) => t.id === 'chewy').activo === false, 'la primera lleva todo tal cual, también lo apagado');
  r = await e.B.pide('estado');
  ok(r.traido?.dibujos === 1 && r.traido.sugeridos === 1 && r.dibujos.map((d) => d.codigo).join() === 'Q01,Q02,Q03' && r.dibujos[1].nombre === 'De A' && r.tipografias.length === 5 && r.tipografias.find((t) => t.id === 'chewy').activo === false && r.sugeridos.length === 9, 'la segunda sólo suma lo que falta, sin pisar ni prender nada');
  r = await e.B.pide('svgs'); ok(Object.keys(r.svgs).length === 3 && Object.values(r.svgs).every(Boolean), 'con sus archivos');
  r = await e.B.pide('estado'); ok(!r.traido && r.dibujos.length === 3 && JSON.stringify(crearCatalogo(e.A.local).listar()) === localA, 'una sola vez, y lo de la PC queda donde estaba');
  await e.fin();
  ok(ubicar('\\\\MARIANO\\Clientes\\Rotulos', 'x').base === '\\\\MARIANO\\Clientes\\Sellos', 'por la red también es la hermana');
  m = ''; try { ubicar('\\\\MARIANO\\Rotulos', 'x'); } catch (x) { m = x.message; } ok(/raíz del recurso/.test(m), 'si comparten sólo Rotulos, lo dice');

  fs.rmSync(raiz, { recursive: true, force: true });
  console.log(`\n${oks} OK, ${fallas} fallas`);
  process.exit(fallas ? 1 : 0);
})().catch((x) => { console.error(x); process.exit(1); });
