// PUBLICAR SELLOS A LA WEB: dibujos, tipografías y sugeridos (contrato §17.2 y §17.8).
//
// Usa las piezas de publicar-web.cjs (rótulos): nombre con huella, caché de un año, nada
// se borra en la misma publicación, lo que se saca se apaga (activo = false).
//
// Acá la publicación es de TODO O NADA. Las tres tablas se nombran entre sí (un sugerido
// usa una tipografía y un dibujo), así que:
//   1. Se suben los archivos que cambiaron y se piden TODOS los que se van a nombrar. Si
//      uno solo falla no se escribe ninguna tabla.
//   2. Se vuelven a leer las tablas y se escribe sólo lo que cambió, en este orden:
//      tipografías y dibujos prendidos → sugeridos → lo que se apaga. En ningún momento
//      hay un sugerido activo que use algo apagado.
//   3. Si una escritura falla, lo ya escrito vuelve a como estaba.
//
// Qué se apaga en la web:
//   - lo apagado (o borrado) en esta PC;
//   - los sugeridos que usan un dibujo o una tipografía que queda apagado, o que ya no se
//     pueden armar (por ejemplo, porque cambió su dibujo);
//   - lo AJENO: activo en la web y desconocido en esta PC. Sólo si se confirmó.
// La web nunca queda sin tipografías.
//
// Con una lista leída de su copia anterior (.bak) no se publica NADA: puede faltarle lo
// último, y publicarla prendería lo que alguien había apagado. Se confirma en la pantalla.
const fs = require('node:fs');
const W = require('./publicar-web.cjs');
const { cargarMotor } = require('../sellos/motor.cjs');

const TABLA = { dibujos: 'dibujos_sellos', tipografias: 'tipografias_sellos', sugeridos: 'sugeridos_sellos' };
const TIPOS = Object.keys(TABLA);
const A_LA_VEZ = 6;

async function deATandas(lista, fn) {
  const res = [];
  for (let i = 0; i < lista.length; i += A_LA_VEZ) res.push(...await Promise.allSettled(lista.slice(i, i + A_LA_VEZ).map(fn)));
  return res;
}

async function leerWeb(supabase, cfg) {
  // Las palabras de búsqueda (contrato §16.8) van sólo si la tabla ya tiene esa columna.
  const mas = await supabase.columnasQueHay(cfg, TABLA.dibujos, ['palabras']);
  const filas = await Promise.all(TIPOS.map((t) => supabase.listSellos(cfg, TABLA[t], t === 'dibujos' ? mas : [])));
  if (mas.length) for (const f of filas[TIPOS.indexOf('dibujos')]) f.palabras ??= '';
  return Object.fromEntries(TIPOS.map((t, i) => [t, Object.assign(new Map(filas[i].map((f) => [String(f.id), f])), t === 'dibujos' ? { conPalabras: mas.length > 0 } : {})]));
}

const nombreDe = (tipo, f) => String((tipo === 'tipografias' ? f.familia : tipo === 'dibujos' && f.nombre && f.nombre !== f.codigo ? `${f.codigo} ${f.nombre}` : f.nombre || f.codigo) || f.id);
// Para comparar una fila con la publicada, sin importar el orden de las claves.
const estable = (v) => (Array.isArray(v) ? v.map(estable) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, estable(v[k])])) : v ?? null);
const esIgual = (fila, web) => !!web && Object.keys(fila).every((k) => JSON.stringify(estable(fila[k])) === JSON.stringify(estable(web[k])));

/** Lo que tiene la galería, con sus archivos leídos. Si la carpeta deja de responder, lanza. */
async function leerLocal(catalogo) {
  const motor = await cargarMotor();
  const conArchivo = (x, ruta, bucket, ext, contentType) => {
    if (x.activo === false) return { x };
    let buf = null;
    try { buf = fs.readFileSync(ruta); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (!buf || !buf.length) return { x, falta: true };
    return { x, archivo: { bucket, ruta: `${x.id}-${W.huella(buf)}.${ext}`, buf, contentType } };
  };
  const dibujos = catalogo.listar(); const letras = catalogo.tipografias();
  const local = {
    dibujos: dibujos.map((d) => conArchivo(d, catalogo.rutaDe(d), W.BUCKET_SELLOS_DIBUJOS, 'svg', 'image/svg+xml')),
    tipografias: letras.map((t) => conArchivo(t, catalogo.rutaDeTipografia(t), W.BUCKET_SELLOS_FUENTES, 'ttf', 'font/ttf')),
    sugeridos: catalogo.todosLosSugeridos().map((x) => ({ x })),
    // '' se puede armar · un motivo · null no se puede saber
    motivo: (s) => catalogo.motivoNoEntra(s, motor, { letras, dibujos }),
    motivoComun: (s) => catalogo.motivoNoEntra(s, motor, { letras, dibujos, nombre: motor.NOMBRE_COMUN }),
    nombreComun: motor.NOMBRE_COMUN,
  };
  // Un archivo que no aparece puede ser la red que se cortó: si las listas tampoco están, lanza.
  if ([...local.dibujos, ...local.tipografias].some((l) => l.falta)) { catalogo.listar(); catalogo.tipografias(); catalogo.todosLosSugeridos(); }
  local.deCopia = catalogo.listasDeCopia();
  return local;
}

/**
 * Qué hay que hacer para que la web quede como esta PC. No escribe ni lee nada.
 * `apagar` = null → todo lo ajeno (para mostrarlo); si no, los ids que se confirmaron.
 */
function planear({ local, web, urlDe, apagar = null }) {
  const plan = { escribir: {}, apagan: [], ajenos: [], iguales: 0, nuevos: [], cambian: [], prenden: [], noSePublican: [], faltan: [], archivos: [] };
  const quedaActivo = { dibujos: new Set(), tipografias: new Set() };
  const confirmado = (tipo, id) => apagar === null || apagar.has(`${tipo}/${id}`);
  const poner = (tipo, fila) => {
    const w = web[tipo].get(String(fila.id));
    if (esIgual(fila, w)) { plan.iguales += 1; return; }
    (plan.escribir[tipo] ||= []).push(fila);
    (!w ? plan.nuevos : w.activo === false ? plan.prenden : plan.cambian).push({ tipo, id: fila.id, nombre: nombreDe(tipo, fila) });
  };
  const apaga = (tipo, w, porque) => plan.apagan.push({ tipo, id: String(w.id), nombre: nombreDe(tipo, w), porque });

  for (const tipo of ['tipografias', 'dibujos']) {
    const conocidos = new Set();
    for (const { x, archivo, falta } of local[tipo]) {
      conocidos.add(String(x.id));
      const w = web[tipo].get(String(x.id));
      if (x.activo === false) { if (w && w.activo !== false) apaga(tipo, w, 'apagado'); continue; }
      if (falta) {
        // Lo publicado de eso queda como está.
        plan.faltan.push({ tipo, id: x.id, nombre: nombreDe(tipo, x) });
        if (w && w.activo !== false) quedaActivo[tipo].add(String(x.id));
        continue;
      }
      quedaActivo[tipo].add(String(x.id));
      plan.archivos.push({ ...archivo, nombre: nombreDe(tipo, x), urlActual: w && (tipo === 'dibujos' ? w.svg_url : w.archivo_url) });
      const url = urlDe(archivo.bucket, archivo.ruta);
      const orden = Math.round(Number(x.orden) || 0);
      poner(tipo, tipo === 'dibujos'
        ? { id: x.id, codigo: x.codigo, nombre: x.nombre || x.codigo, categoria: x.categoria || '', ...(web.dibujos.conPalabras ? { palabras: x.palabras || '' } : {}), svg_url: url, ancho: x.ancho, alto: x.alto, activo: true, orden }
        : { id: x.id, familia: x.familia, archivo_url: url, activo: true, orden });
    }
    // Una lista vacía en esta PC no apaga nada (un catálogo que no cargó).
    for (const [id, w] of web[tipo]) {
      if (conocidos.has(id) || w.activo === false) continue;
      const seApaga = local[tipo].length > 0 && confirmado(tipo, id);
      if (local[tipo].length > 0) plan.ajenos.push({ tipo, id, nombre: nombreDe(tipo, w) });
      if (seApaga) apaga(tipo, w, 'ajeno'); else quedaActivo[tipo].add(id);
    }
  }

  const problema = (s) => {
    if (!quedaActivo.tipografias.has(String(s.tipografia_id))) return 'usa una tipografía apagada o sin su archivo';
    if (s.dibujo_id && !quedaActivo.dibujos.has(String(s.dibujo_id))) return 'usa un dibujo apagado o sin su archivo';
    return '';
  };
  const filaDe = (x) => ({
    id: x.id, nombre: x.nombre, aparato: String(x.aparato), orientacion: x.orientacion, tipografia_id: x.tipografia_id,
    mayusculas: !!x.mayusculas, datos: x.datos || [], dibujo_id: x.dibujo_id || null, activo: true, orden: Math.round(Number(x.orden) || 0),
  });
  const conocidos = new Set();
  for (const { x } of local.sugeridos) {
    conocidos.add(String(x.id));
    const w = web.sugeridos.get(String(x.id));
    let mal = x.activo === false ? '' : problema(x);
    if (!mal && x.activo !== false) {
      const m = local.motivo(x);
      if (m) mal = `no se puede armar, ${m}`;
      else if (m === null && !(w && w.activo !== false && esIgual(filaDe(x), w))) {
        plan.noSePublican.push({ id: x.id, nombre: x.nombre, porque: `falta el archivo de su tipografía y no se puede comprobar si entra${w && w.activo !== false ? '; en la web queda como está' : ''}` });
        continue;
      }
    }
    if (mal) plan.noSePublican.push({ id: x.id, nombre: x.nombre, porque: mal });
    if (x.activo === false || mal) { if (w && w.activo !== false) apaga('sugeridos', w, mal || 'apagado'); continue; }
    poner('sugeridos', filaDe(x));
  }
  for (const [id, w] of web.sugeridos) {
    if (conocidos.has(id) || w.activo === false) continue;
    const m = problema(w) ? '' : local.motivo(w);
    const mal = problema(w) || (m ? `no se puede armar, ${m}` : '');
    if (local.sugeridos.length > 0) plan.ajenos.push({ tipo: 'sugeridos', id, nombre: nombreDe('sugeridos', w) });
    if (mal) apaga('sugeridos', w, mal);
    else if (local.sugeridos.length > 0 && confirmado('sugeridos', id)) apaga('sugeridos', w, 'ajeno');
  }
  plan.sinPalabras = !web.dibujos.conPalabras && local.dibujos.some(({ x }) => x.activo !== false && x.palabras);
  plan.sinTipografias = quedaActivo.tipografias.size === 0;
  // Apagar muchos ajenos de una vez se confirma aparte (como los modelos de rótulos).
  plan.muchos = TIPOS.some((t) => W.sonMuchos(plan.ajenos.filter((a) => a.tipo === t).length, [...web[t].values()].filter((f) => f.activo !== false).length));
  return plan;
}

const SIN_PALABRAS = 'La web todavía no tiene lugar para las palabras de búsqueda de los dibujos: se publica todo lo demás.';
const SIN_TIPOGRAFIAS = 'La web quedaría sin ninguna tipografía de sellos: no se publicó nada. Prendé al menos una.';
const urlCon = (supabase, cfg) => (bucket, ruta) => supabase.publicObjectUrl(cfg, bucket, ruta);

/**
 * Antes de publicar: qué cambiaría. Sólo lee. `apagan` es lo que se apaga sin tildar nada;
 * `ajenos`, lo que se apagaría sólo si se confirma, y `arrastran`, lo demás que se iría con eso.
 */
async function compararSellos({ supabase, cfg, catalogo }) {
  const datos = { local: await leerLocal(catalogo), web: await leerWeb(supabase, cfg), urlDe: urlCon(supabase, cfg) };
  const p = planear({ ...datos, apagar: new Set() });
  const clave = (a) => `${a.tipo}/${a.id}`; const ya = new Set([...p.apagan, ...p.ajenos].map(clave));
  const arrastran = planear(datos).apagan.filter((a) => !ya.has(clave(a)));
  const seVan = new Set(p.apagan.map(clave));
  // Los que se publican pero son sólo para nombres cortos: se avisa, no se frena.
  const no = new Set(p.noSePublican.map((x) => x.id));
  const soloCortos = datos.local.sugeridos.map(({ x }) => x).filter((x) => x.activo !== false && !no.has(x.id) && datos.local.motivoComun(x)).map((x) => ({ id: x.id, nombre: x.nombre }));
  return {
    deCopia: datos.local.deCopia, soloCortos, nombreComun: datos.local.nombreComun,
    nuevos: p.nuevos, cambian: p.cambian, prenden: p.prenden, arrastran, iguales: p.iguales, apagan: p.apagan, ajenos: p.ajenos.filter((a) => !seVan.has(clave(a))), muchos: p.muchos,
    noSePublican: p.noSePublican, faltan: p.faltan, sinTipografias: p.sinTipografias,
    ...(p.sinPalabras ? { sinPalabras: SIN_PALABRAS } : {}),
  };
}

/**
 * Publica. `apagar` = ["dibujos/<id>", ...] ajenos que se confirmó apagar.
 * → { publicado: true, ... } | { publicado: false, motivo, errores }  (la web quedó como estaba)
 *   | { publicado: false, aMedias: true, ... }  (falló y además no se pudo volver atrás)
 */
async function publicarSellos({ supabase, cfg, catalogo, anotador = W.crearAnotador(null), apagar = [], confirmaMuchos = false }) {
  const local = await leerLocal(catalogo);
  const urlDe = urlCon(supabase, cfg);
  const pedidos = new Set(apagar.map(String));
  const res = {
    publicado: false, motivo: '', errores: [], nuevos: [], cambian: [], prenden: [], iguales: 0, apagados: [], ajenosActivos: [], sinApagarPorque: null,
    noSePublican: [], faltan: [], archivosSubidos: 0, archivosSinCambios: 0, archivosBorrados: 0, archivosEnEspera: 0, avisos: [],
  };
  const planCon = (web) => {
    let p = planear({ local, web, urlDe, apagar: pedidos });
    if (p.ajenos.some((a) => pedidos.has(`${a.tipo}/${a.id}`)) && (p.faltan.length || (p.muchos && !confirmaMuchos))) {
      // Con archivos que faltan, o siendo muchos sin confirmarlo aparte, lo ajeno no se apaga.
      res.sinApagarPorque = p.faltan.length ? 'faltan' : 'muchos';
      p = planear({ local, web, urlDe, apagar: new Set() });
    }
    return p;
  };
  const frenar = (motivo, errores = []) => ({ ...res, motivo, errores });

  if (local.deCopia.length) return frenar(`Hay una lista dañada en la galería (${local.deCopia.map((q) => (q === 'tipografias' ? 'tipografías' : q)).join(', ')}) y se está usando la copia anterior: no se publicó nada. Revisala y confirmala, o volvé a un respaldo.`);
  const antes = await leerWeb(supabase, cfg);
  let plan = planCon(antes);
  if (plan.sinTipografias) return frenar(SIN_TIPOGRAFIAS);

  // 1) Archivos: todos arriba y respondiendo, o no se escribe nada.
  const errores = [];
  const archivos = [];
  const juntar = (lista, rs) => rs.forEach((r, i) => { if (r.status === 'rejected') errores.push({ nombre: lista[i].nombre, error: r.reason.message }); });
  juntar(plan.archivos, await deATandas(plan.archivos, async (a) => { archivos.push(await W.subirSiCambio(supabase, cfg, a).then((r) => ({ ...r, nombre: a.nombre }))); }));
  const anotarSubidos = (bucket) => archivos.filter((a) => a.bucket === bucket).map((a) => a.ruta);
  // Lo subido queda anotado aunque después se frene: si nadie lo nombra, se limpia solo.
  const anotar = () => { for (const b of [W.BUCKET_SELLOS_DIBUJOS, W.BUCKET_SELLOS_FUENTES]) { try { anotador.registrar(cfg, b, anotarSubidos(b)); } catch (_) { /* sin anotar no se borra nunca */ } } };
  if (!errores.length) juntar(archivos, await deATandas(archivos, (a) => W.comprobarArchivos(supabase, cfg, [a])));
  if (errores.length) { anotar(); return frenar('No se pudieron subir todos los archivos.', errores); }

  // 2) Las tablas como están AHORA (otra PC pudo publicar mientras tanto).
  const web = await leerWeb(supabase, cfg);
  plan = planCon(web);
  if (plan.sinTipografias) { anotar(); return frenar(SIN_TIPOGRAFIAS); }
  const seApaga = (tipo) => plan.apagan.filter((a) => a.tipo === tipo).map((a) => ({ ...web[tipo].get(a.id), activo: false }));
  const pasos = [
    ['tipografias', plan.escribir.tipografias || []],
    ['dibujos', plan.escribir.dibujos || []],
    ['sugeridos', [...(plan.escribir.sugeridos || []), ...seApaga('sugeridos')]],
    ['dibujos', seApaga('dibujos')],
    ['tipografias', seApaga('tipografias')],
  ].filter(([, filas]) => filas.length);
  const hechos = [];
  for (const [tipo, filas] of pasos) {
    hechos.push([tipo, filas]); // antes de escribir: un corte pudo dejarlo escrito igual
    try {
      await supabase.upsertSellos(cfg, TABLA[tipo], filas);
    } catch (e) {
      // 3) Volver atrás, del último al primero. Lo que no existía queda apagado.
      let vuelta = '';
      for (const [t, fs2] of hechos.reverse()) {
        try { await supabase.upsertSellos(cfg, TABLA[t], fs2.map((f) => web[t].get(String(f.id)) || { ...f, activo: false })); } catch (e2) { vuelta ||= e2.message; }
      }
      anotar();
      const err = [{ nombre: `tabla de ${tipo}`, error: e.message }];
      if (!vuelta) return frenar('No se pudo escribir en la web: lo que se había cambiado volvió a como estaba.', err);
      return { ...frenar('No se pudo escribir en la web y tampoco volver atrás: puede haber quedado una parte publicada. Tocá «Publicar a la web» de nuevo.', [...err, { nombre: 'al volver atrás', error: vuelta }]), aMedias: true };
    }
  }

  // 4) Limpieza: lo que subió esta app y las tablas no nombran hace más de un día.
  const usados = (m, campo) => [...m.values()].map((f) => f[campo]);
  for (const [bucket, tipo, campo] of [[W.BUCKET_SELLOS_DIBUJOS, 'dibujos', 'svg_url'], [W.BUCKET_SELLOS_FUENTES, 'tipografias', 'archivo_url']]) {
    if (!anotarSubidos(bucket).length && !web[tipo].size) continue; // de esto nunca se publicó nada
    const recien = [...usados(antes[tipo], campo), ...usados(web[tipo], campo)].map((u) => W.rutaEnBucket(bucket, u));
    const l = await W.limpiarBucket({
      supabase, cfg, anotador, bucket, subidos: anotarSubidos(bucket), recien: new Set([...recien, ...anotarSubidos(bucket)].filter(Boolean)),
      nombradas: async () => W.usoDeSellos(bucket, await supabase.listSellos(cfg, TABLA[tipo])),
    });
    res.archivosBorrados += l.borrados; res.archivosEnEspera += l.enEspera;
    if (l.aviso) res.avisos.push(l.aviso);
  }
  for (const a of archivos) {
    if (a.subido) res.archivosSubidos += 1; else res.archivosSinCambios += 1;
    if (!a.cacheLargo) res.avisos.push(`${a.nombre}: la web lo devuelve sin caché largo (${a.cacheControl || 'sin cabecera'})`);
  }
  if (plan.sinPalabras) res.avisos.push(`${SIN_PALABRAS} Cuando esté, publicá de nuevo.`);
  const apagadosIds = new Set(plan.apagan.map((a) => `${a.tipo}/${a.id}`));
  return {
    ...res, publicado: true, nuevos: plan.nuevos, cambian: plan.cambian, prenden: plan.prenden, iguales: plan.iguales, apagados: plan.apagan,
    ajenosActivos: plan.ajenos.filter((a) => !apagadosIds.has(`${a.tipo}/${a.id}`)), noSePublican: plan.noSePublican, faltan: plan.faltan,
  };
}

module.exports = { compararSellos, publicarSellos };
