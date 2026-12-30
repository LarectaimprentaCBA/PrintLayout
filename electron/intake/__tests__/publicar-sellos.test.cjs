// SELLOS, entrega 2, punto 6: publicar dibujos, tipografías y sugeridos (web de mentira).
// Correr: node electron/intake/__tests__/publicar-sellos.test.cjs
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const origLoad = Module._load;
Module._load = function (request, ...resto) { return request === 'electron' ? { net: { fetch: (...a) => fetch(...a) } } : origLoad.call(this, request, ...resto); };
const supabase = require('../supabase.cjs');
const { crearSupabaseFalso } = require('./supabase-falso.cjs');
const { compararSellos, publicarSellos } = require('../publicar-sellos.cjs');
const { crearAnotador, UN_DIA_MS } = require('../publicar-web.cjs');
const { crearCatalogo } = require('../../sellos/catalogo.cjs');

let oks = 0; let fallas = 0;
const ok = (c, m) => { if (c) oks += 1; else { fallas += 1; console.log('  FALLA ' + m); } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sellos-pub-'));
let cuantos = 0;
const svg = (n) => `<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm" viewBox="0 0 10 10">\n<path fill="#000" d="M0 0L${n} 0L9 9Z"/>\n</svg>\n`;
const entrada = (codigo, n = 5) => ({ codigo, origen: `o${codigo}${n}`, svg: svg(n), ancho: 8.065, alto: 7.426, avisos: [] });

const ajeno2 = (e) => ({ ...e.T('dibujos')[0], id: 'x1', codigo: 'X1' });
async function escena(dibujos = ['Q01', 'Q02', 'Q03']) {
  const web = crearSupabaseFalso(); await web.abrir();
  web.estado.ahora = Date.parse('2027-01-04T12:00:00Z');
  const base = path.join(dir, `cat${cuantos += 1}`);
  const catalogo = crearCatalogo(base); catalogo.iniciar();
  if (dibujos.length) catalogo.aplicar({ entradas: dibujos.map((c) => entrada(c)) });
  const cfg = { supabaseUrl: web.url, serviceKey: web.clave };
  const anotador = crearAnotador(path.join(base, 'registro.json'));
  const T = (t) => [...web.tablas[`${t}_sellos`].values()];
  const activos = (t) => T(t).filter((f) => f.activo !== false).map((f) => f.id).sort();
  return {
    web, catalogo, base, T, activos, cfg,
    foto: () => JSON.stringify([T('dibujos'), T('tipografias'), T('sugeridos')]),
    escrituras: () => web.registro.filter((r) => r.op === 'tabla').length,
    comparar: () => compararSellos({ supabase, cfg, catalogo }),
    publicar: (o = {}) => publicarSellos({ supabase, cfg, catalogo, anotador, ...o }),
    fin: async () => { ok(web.roturas.length === 0, `la web nunca queda rota (${web.roturas[0]})`); await web.cerrar(); },
  };
}

let motor;
(async () => {
  motor = await require('../../sellos/motor.cjs').cargarMotor();
  console.log('A. Primera publicación, y otra sin cambios');
  let e = await escena();
  e.catalogo.guardarSugerido({ nombre: 'Con dibujo', aparato: '910', orientacion: 'horizontal', tipografia_id: 'arimo', datos: [], dibujo_id: 'dib_q02' }, motor);
  let c = await e.comparar();
  ok(c.nuevos.length === 3 + 5 + 8 && e.escrituras() === 0 && e.web.archivosDe('sellos-dibujos').length === 0, 'comparar dice qué es nuevo y no escribe nada');
  let r = await e.publicar();
  ok(r.publicado && r.archivosSubidos === 8 && !r.avisos.length, `publica 3 dibujos y 5 tipografías ${JSON.stringify(r.avisos)}`);
  const d = e.T('dibujos')[0];
  ok(d.ancho === 8.065 && d.alto === 7.426 && d.codigo === 'Q01' && d.activo === true && /\/sellos-dibujos\/dib_q01-[0-9a-f]{12}\.svg$/.test(d.svg_url), 'la fila del dibujo: medidas en mm con 3 decimales y nombre con huella');
  ok(Object.keys(e.T('sugeridos')[0]).sort().join() === 'activo,aparato,datos,dibujo_id,id,mayusculas,nombre,orden,orientacion,tipografia_id', 'las columnas de los sugeridos son las del contrato');
  ok(e.web.registro.filter((x) => x.op === 'subir').every((x) => x.cacheControl === 'max-age=31536000' && ['image/svg+xml', 'font/ttf'].includes(x.contentType)), 'caché de un año y el tipo que acepta el depósito');
  const ops = e.web.registro.map((x) => x.op);
  ok(ops.lastIndexOf('subir') < ops.indexOf('tabla'), 'primero todos los archivos, después las tablas');
  e.web.limpiarRegistro(); r = await e.publicar();
  ok(r.publicado && r.archivosSubidos === 0 && r.iguales === 16 && e.escrituras() === 0 && !e.web.registro.some((x) => x.op === 'subir'), 'sin cambios: no sube ni escribe nada');
  // Un archivo publicado que desapareció se repone.
  e.web.objetos.delete(`sellos-dibujos/${e.web.archivosDe('sellos-dibujos')[0]}`); e.web.roturas.length = 0;
  r = await e.publicar(); ok(r.publicado && r.archivosSubidos === 1 && e.web.archivosDe('sellos-dibujos').length === 3, 'si falta un archivo en la web, lo repone');

  console.log('B. Cambiar, apagar y limpiar');
  e.catalogo.aplicar({ entradas: [entrada('Q01', 7)] });
  const viejo = e.web.archivosDe('sellos-dibujos').find((x) => x.startsWith('dib_q01'));
  c = await e.comparar(); ok(c.cambian.length === 1 && c.cambian[0].id === 'dib_q01' && !c.nuevos.length, 'comparar muestra el cambiado');
  r = await e.publicar();
  ok(r.cambian.length === 1 && r.archivosSubidos === 1 && e.web.archivosDe('sellos-dibujos').includes(viejo), 'cambiado: archivo nuevo, y el de antes no se borra en la misma publicación');
  e.web.avanzar(UN_DIA_MS / 2); await e.publicar(); ok(e.web.archivosDe('sellos-dibujos').includes(viejo), 'a la mitad del día sigue');
  e.web.avanzar(UN_DIA_MS); r = await e.publicar(); ok(r.archivosBorrados === 1 && !e.web.archivosDe('sellos-dibujos').includes(viejo), 'pasado un día se borra');
  e.catalogo.editar('dib_q02', { activo: false });
  c = await e.comparar();
  ok(c.apagan.map((x) => x.tipo).sort().join() === 'dibujos,sugeridos' && c.noSePublican[0]?.nombre === 'Con dibujo' && /dibujo/.test(c.noSePublican[0].porque), 'apagar un dibujo también saca el sugerido que lo usa, y se dice');
  r = await e.publicar();
  const q2 = e.T('dibujos').find((x) => x.id === 'dib_q02');
  ok(r.apagados.length === 2 && q2.activo === false && e.web.objetos.has(`sellos-dibujos/${q2.svg_url.split('/').pop()}`) && !e.activos('sugeridos').some((x) => /^sug_[a-z0-9]{8}/.test(x)), 'queda apagado, con su ficha y su archivo');
  e.catalogo.editar('dib_q02', { activo: true }); c = await e.comparar();
  ok(c.prenden.map((x) => x.tipo).sort().join() === 'dibujos,sugeridos' && !c.cambian.length && !c.nuevos.length && !c.apagan.length, 'lo que se vuelve a prender va aparte de lo que cambia');
  r = await e.publicar(); ok(r.prenden.length === 2 && !r.cambian.length, 'y en el resumen también');
  ok(e.activos('dibujos').length === 3 && e.activos('sugeridos').length === 8, 'prenderlo lo devuelve, con su sugerido');
  e.catalogo.editarTipografia('chewy', { activo: false }); r = await e.publicar();
  ok(e.activos('tipografias').length === 4 && e.activos('sugeridos').length === 6 && r.noSePublican.length === 2, 'apagar una tipografía saca los sugeridos que la usan');
  e.catalogo.borrarSugerido('sug_910-arimo-hoja'); r = await e.publicar();
  ok(e.activos('sugeridos').length === 5 && e.T('sugeridos').length === 8, 'un sugerido borrado se apaga; la ficha queda');
  await e.fin();

  console.log('C. Si falla a la mitad, la web queda como estaba');
  for (const [que, falla] of [
    ['un archivo no sube', { metodo: 'POST', ruta: /object\/sellos-dibujos\/dib_q03/ }],
    ['un archivo no responde', { metodo: 'GET', ruta: /public\/sellos-fuentes\/chewy/, veces: 3 }],
    ['la tabla de tipografías', { metodo: 'POST', ruta: /rest\/v1\/tipografias_sellos/ }],
    ['la tabla de dibujos', { metodo: 'POST', ruta: /rest\/v1\/dibujos_sellos/ }],
    ['la tabla de sugeridos', { metodo: 'POST', ruta: /rest\/v1\/sugeridos_sellos/ }],
    ['al apagar', { metodo: 'POST', ruta: /rest\/v1\/dibujos_sellos/, saltear: 1 }],
  ]) {
    e = await escena(); await e.publicar();
    const activosAntes = ['dibujos', 'tipografias', 'sugeridos'].map((t) => e.activos(t).join()).join('|');
    const antes = JSON.parse(e.foto());
    e.catalogo.aplicar({ entradas: [entrada('Q03', 8), entrada('Q04')] }); e.catalogo.editar('dib_q01', { activo: false });
    e.catalogo.editarTipografia('chewy', { familia: 'Chewy 2' });
    e.catalogo.guardarSugerido({ nombre: 'Nuevo', aparato: '901', orientacion: 'vertical', tipografia_id: 'arimo', datos: [], dibujo_id: 'dib_q04' }, motor);
    e.web.fallar({ status: 500, ...falla }); r = await e.publicar();
    ok(r.publicado === false && !r.aMedias && r.errores.length > 0 && r.motivo, `${que}: lo dice`);
    ok(['dibujos', 'tipografias', 'sugeridos'].map((t) => e.activos(t).join()).join('|') === activosAntes
      && antes.flat().every((f) => [e.T('dibujos'), e.T('tipografias'), e.T('sugeridos')].flat().some((x) => JSON.stringify(x) === JSON.stringify(f))), `${que}: lo publicado quedó como estaba`);
    e.web.sinFallas(); r = await e.publicar();
    ok(r.publicado && e.activos('dibujos').join() === 'dib_q02,dib_q03,dib_q04' && e.activos('sugeridos').length === 8, `${que}: la próxima sale entera`);
    await e.fin();
  }
  e = await escena(); e.web.fallar({ metodo: 'POST', ruta: /sugeridos_sellos/ }); e.web.fallar({ metodo: 'POST', ruta: /rest\/v1\/tipografias_sellos/, saltear: 1 });
  r = await e.publicar(); ok(!r.publicado && r.aMedias && r.errores.length === 2, 'si tampoco se puede volver atrás, lo dice'); await e.web.cerrar();

  console.log('D. Lo que está en la web y no en esta PC');
  e = await escena(); await e.publicar();
  const ajeno = (id) => ({ ...e.T('dibujos')[0], id, codigo: id.toUpperCase() });
  for (const x of ['x1', 'x2']) e.web.ponerFila('dibujos_sellos', ajeno(x));
  e.web.ponerFila('sugeridos_sellos', { ...e.T('sugeridos')[0], id: 'sx', nombre: 'Ajeno', dibujo_id: 'x1' });
  c = await e.comparar(); ok(c.ajenos.map((x) => x.id).join() === 'x1,x2,sx' && c.muchos === true, 'se muestran (2 de 5 es más de la cuarta parte: muchos)');
  r = await e.publicar(); ok(e.activos('dibujos').length === 5 && r.ajenosActivos.length === 3 && e.activos('sugeridos').includes('sx'), 'sin confirmar no se apagan');
  r = await e.publicar({ apagar: ['dibujos/x1', 'dibujos/x2'] }); ok(r.sinApagarPorque === 'muchos' && e.activos('dibujos').length === 5, 'muchos sin la confirmación aparte: tampoco');
  r = await e.publicar({ apagar: ['dibujos/x1'], confirmaMuchos: true });
  ok(e.activos('dibujos').join() === 'dib_q01,dib_q02,dib_q03,x2' && !e.activos('sugeridos').includes('sx') && e.T('dibujos').length === 5, 'confirmado: se apaga ese y el sugerido que lo usaba; nada se borra');
  await e.fin();
  e = await escena([]); for (const x of ['x1', 'x2']) { e.web.ponerFila('dibujos_sellos', { id: x, codigo: x, nombre: x, categoria: '', svg_url: 'https://otro/x.svg', ancho: 1, alto: 1, activo: true, orden: 1 }); }
  r = await e.publicar({ apagar: ['dibujos/x1', 'dibujos/x2'], confirmaMuchos: true });
  ok(r.publicado && e.activos('dibujos').length === 2 && (await e.comparar()).ajenos.length === 0, 'una PC sin dibujos no apaga los de la web'); await e.fin();

  e = await escena(); await e.publicar();
  e.web.ponerFila('dibujos_sellos', ajeno2(e)); e.web.ponerFila('sugeridos_sellos', { ...e.T('sugeridos')[0], id: 'sx', nombre: 'Ajeno', dibujo_id: 'x1' });
  c = await e.comparar();
  ok(!c.apagan.length && c.ajenos.map((x) => x.id).join() === 'x1,sx' && !c.arrastran.length, 'lo que sólo se apaga con la casilla no figura en "se apagan"');
  r = await e.publicar(); ok(!r.apagados.length && e.activos('sugeridos').includes('sx'), 'y sin tildarla no se apaga nada'); await e.fin();

  console.log('D2. Sugeridos que no se pueden armar');
  e = await escena();
  e.catalogo.aplicar({ entradas: [{ ...entrada('Q02', 2), ancho: 6, alto: 200 }] });
  e.catalogo.guardarSugerido({ nombre: 'Justo', aparato: '910', orientacion: 'horizontal', tipografia_id: 'arimo', datos: [{ texto: 'Escuela Normal', relleno: 'puntos' }], dibujo_id: 'dib_q02' }, motor);
  await e.publicar(); ok(e.activos('sugeridos').length === 8, 'entra y se publica');
  e.catalogo.aplicar({ entradas: [entrada('Q02', 3)] });
  c = await e.comparar();
  ok(c.noSePublican.length === 1 && c.noSePublican[0].nombre === 'Justo' && /no se puede armar, no entra/.test(c.noSePublican[0].porque) && c.apagan.length === 1, `cambió su dibujo y ya no entra: se nombra (${JSON.stringify(c.noSePublican)})`);
  r = await e.publicar(); ok(r.publicado && e.activos('sugeridos').length === 7 && e.activos('dibujos').length === 3, 'no se publica; lo demás sí');
  { const f = path.join(e.base, 'sugeridos-index.json'); const l = JSON.parse(fs.readFileSync(f, 'utf8')); l[0].datos = [{ texto: '漢', relleno: 'ninguno' }]; fs.writeFileSync(f, JSON.stringify(l)); }
  r = await e.publicar(); ok(r.noSePublican.some((x) => /no tiene 漢/.test(x.porque)) && e.activos('sugeridos').length === 6, 'una letra que la tipografía no tiene: tampoco');
  { const t = e.catalogo.tipografias().find((x) => x.id === 'chewy'); fs.rmSync(e.catalogo.rutaDeTipografia(t)); }
  const usanChewy = e.catalogo.sugeridos().filter((x) => x.tipografia_id === 'chewy'); const f0 = JSON.stringify(e.T('sugeridos'));
  { const f = path.join(e.base, 'sugeridos-index.json'); const l = JSON.parse(fs.readFileSync(f, 'utf8')); l.find((x) => x.id === usanChewy[0].id).nombre = 'Otro nombre'; fs.writeFileSync(f, JSON.stringify(l)); }
  r = await e.publicar({ catalogo: crearCatalogo(e.base) }); ok(r.noSePublican.some((x) => x.nombre === 'Otro nombre' && /como está/.test(x.porque)) && JSON.stringify(e.T('sugeridos')) === f0, 'si no se puede comprobar, lo publicado queda como está'); await e.fin();

  console.log('D4. Sólo para nombres cortos');
  { const { planDePublicacion, avisoDeCopia } = await import('../../../src/sellos/textosPublicar.js');
    e = await escena([]); ok(!(await e.comparar()).soloCortos.length, 'los de siempre entran con un nombre común');
    e.catalogo.guardarSugerido({ nombre: 'Vertical', aparato: '910', orientacion: 'vertical', tipografia_id: 'arimo', datos: [{ texto: 'Grado', relleno: 'puntos' }], dibujo_id: null }, motor);
    c = await e.comparar(); const p = planDePublicacion(c); const l = p.lineas.find((x) => /nombres cortos/.test(x));
    ok(c.soloCortos.length === 1 && /«Valentina» no entra el sugerido «Vertical»\. Se publica igual/.test(l) && !p.bloqueo, `lo nombra y no bloquea (${l})`);
    r = await e.publicar(); ok(r.publicado && e.T('sugeridos').some((x) => x.nombre === 'Vertical'), 'y se publica');
    c = await e.comparar(); ok(c.soloCortos.length === 1 && planDePublicacion(c).nada, 'avisa aunque ya esté publicado');
    e.catalogo.guardarSugerido({ id: e.catalogo.sugeridos().find((x) => x.nombre === 'Vertical').id, activo: false }, motor); ok(!(await e.comparar()).soloCortos.length, 'apagado no se nombra');
    ok(/bloq|No se puede publicar/.test(planDePublicacion({ ...c, deCopia: ['dibujos'] }).bloqueo) && /lista de dibujos está dañada/.test(avisoDeCopia(['dibujos'])) && /listas de dibujos y sugeridos están/.test(avisoDeCopia(['dibujos', 'sugeridos'])) && avisoDeCopia([]) === '', 'los textos de la lista dañada'); await e.fin(); }

  console.log('D3. Sin internet');
  e = await escena(); await e.web.cerrar();
  { let m = ''; try { await e.comparar(); } catch (x) { m = x.message; } ok(/no hay conexión con la web/.test(m) && !/fetch/i.test(m), `en castellano (${m})`); }

  console.log('E. Archivos que faltan y tipografías');
  e = await escena(); await e.publicar(); e.web.ponerFila('dibujos_sellos', { ...e.T('dibujos')[0], id: 'x1' });
  fs.rmSync(e.catalogo.rutaDe(e.catalogo.listar()[0])); const q1 = JSON.stringify(e.T('dibujos')[0]);
  r = await e.publicar({ apagar: ['dibujos/x1'], confirmaMuchos: true });
  ok(r.publicado && r.faltan[0]?.id === 'dib_q01' && JSON.stringify(e.T('dibujos')[0]) === q1 && r.sinApagarPorque === 'faltan' && e.activos('dibujos').includes('x1'), 'falta un archivo: lo publicado de eso no se toca, y no se apaga nada ajeno');
  await e.fin();
  e = await escena(); const antes = e.foto();
  for (const t of e.catalogo.tipografias()) fs.rmSync(e.catalogo.rutaDeTipografia(t));
  r = await e.publicar(); ok(!r.publicado && /tipografía/.test(r.motivo) && e.foto() === antes && e.web.archivosDe('sellos-dibujos').length === 0, 'sin ninguna tipografía para publicar no se publica nada'); await e.fin();
  let err = null; e = await escena(); e.web.estado.sinTabla = ['dibujos_sellos'];
  try { await e.publicar(); } catch (x) { err = x; }
  ok(err && e.web.archivosDe('sellos-fuentes').length === 0, 'si la web no contesta las tablas, no se sube nada'); await e.fin();

  console.log('F. Otra PC en el medio');
  e = await escena(); await e.publicar(); e.catalogo.editar('dib_q01', { nombre: 'Huellas' });
  e.web.cuando({ metodo: 'GET', ruta: /rest\/v1\/sugeridos_sellos/, saltear: 1 }, () => { e.web.ponerFila('sugeridos_sellos', { ...e.T('sugeridos')[0], id: 'otra', nombre: 'De otra PC' }); });
  r = await e.publicar(); ok(r.publicado && e.activos('sugeridos').includes('otra') && r.ajenosActivos.length === 1 && e.T('dibujos')[0].nombre === 'Huellas', 'lo que publicó otra PC mientras tanto no se pisa y se informa'); await e.fin();

  console.log('G. Palabras de búsqueda');
  const reglas = await require('../../nombres-csv.cjs').cargarReglas();
  e = await escena(); e.catalogo.nombrar([{ id: 'dib_q01', despues: { nombre: 'Huellas', categoria: 'Animales', palabras: 'Perro,GATO' } }], reglas);
  c = await e.comparar(); r = await e.publicar();
  ok(/palabras de búsqueda/.test(c.sinPalabras) && r.publicado && r.avisos.some((a) => /palabras de búsqueda/.test(a)) && !('palabras' in e.T('dibujos')[0]) && e.T('dibujos')[0].categoria === 'Animales', 'sin la columna: publica lo demás, lo dice y no falla');
  e.web.estado.sinColumna = {}; for (const f of e.T('dibujos')) e.web.ponerFila('dibujos_sellos', { ...f, palabras: null });
  c = await e.comparar(); r = await e.publicar();
  ok(!c.sinPalabras && r.publicado && !r.avisos.length && r.cambian.length === 1 && e.T('dibujos')[0].palabras === 'perro, gato', 'con la columna: van, y sólo se escribe el que tiene');
  e.catalogo.nombrar([{ id: 'dib_q01', despues: { palabras: 'perro' } }], reglas); const foto2 = e.foto();
  e.web.fallar({ metodo: 'POST', ruta: /rest\/v1\/dibujos_sellos/ }); r = await e.publicar();
  ok(!r.publicado && !r.aMedias && e.foto() === foto2, 'si falla la escritura, vuelve como estaba también con las palabras'); await e.fin();

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${oks} OK, ${fallas} fallas`);
  process.exit(fallas ? 1 : 0);
})().catch((x) => { console.error(x); process.exit(1); });
