// CATÁLOGO DE SELLOS EN DISCO: dibujos, tipografías y sugeridos. No depende de Electron: la carpeta llega
// por parámetro, así se prueba sin tocar el catálogo de verdad.
//
//   <base>/dibujos-index.json        [{ id, codigo, nombre, categoria, archivo, ancho, alto, activo, orden, ... }]
//   <base>/dibujos/<codigo>-<huella>.svg
//   <base>/tipografias-index.json    [{ id, familia, archivo, activo, orden, ... }]
//   <base>/tipografias/<id>-<huella>.ttf
//   <base>/sugeridos-index.json      [{ id, nombre, aparato, orientacion, tipografia_id,
//                                       mayusculas, datos, dibujo_id, activo, orden, borrado? }]
//   (tipografías y sugeridos arrancan con los de siempre: iniciar())
//
// - Quitar un dibujo lo apaga (activo: false); no borra ni la ficha ni el archivo.
// - Un dibujo que cambia estrena archivo: el de antes queda en la carpeta.
// - `origen` es la huella del archivo tal como vino del fabricante: con eso se sabe,
//   al volver a cargar la carpeta, si es el mismo.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { leerJson, escribirJson } = require('../json-safe.cjs');

const huella = (v) => crypto.createHash('sha256').update(v).digest('hex').slice(0, 12);
// Fin de línea o BOM distintos no son "otro dibujo".
const huellaDeOrigen = (texto) => huella(String(texto).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim());
const CODIGO = /^[A-Z0-9][A-Z0-9_-]{0,30}$/;
const codigoDe = (archivo) => path.basename(String(archivo)).replace(/\.svg$/i, '').trim().toUpperCase().replace(/\s+/g, '-');
const porCodigo = (a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true });

const DATOS_POR_APARATO = { 910: 1, 901: 3 }; // lo mismo que APARATOS de src/sellos/armadoSello.js (un test los compara)
const ORIENTACIONES = ['horizontal', 'vertical'];
const RELLENOS = ['puntos', 'blanco', 'ninguno'];
const porOrden = (a, b) => (a.orden - b.orden) || String(a.id).localeCompare(String(b.id));
const enUnRenglon = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

function crearCatalogo(base) {
  const indice = path.join(base, 'dibujos-index.json');
  const carpeta = path.join(base, 'dibujos');

  // Un índice dañado y sin copia no es "catálogo vacío": se frena, para no pisarlo.
  function listar() {
    const r = leerJson(indice, { validar: Array.isArray, etiqueta: 'sellos-dibujos' });
    if (r.estado === 'roto') throw new Error('la lista de dibujos de sellos está dañada: no se cambió nada');
    return r.estado === 'nada' ? [] : r.datos;
  }
  const guardar = (lista) => escribirJson(indice, lista, { espacios: 2, etiqueta: 'sellos-dibujos' });
  const rutaDe = (d) => path.join(carpeta, path.basename(String(d.archivo)));

  /** Los .svg de una carpeta (sólo lee). → [{ codigo, archivo, texto, origen }] */
  function leerCarpeta(dir) {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && /\.svg$/i.test(e.name))
      .map((e) => {
        const texto = fs.readFileSync(path.join(dir, e.name), 'utf8');
        return { codigo: codigoDe(e.name), archivo: e.name, texto, origen: huellaDeOrigen(texto) };
      })
      .sort(porCodigo);
  }

  /**
   * Compara lo de la carpeta con el catálogo, por código y por contenido. No escribe.
   * → { nuevos, cambiados: [{ antes, ahora }], iguales, ausentes, repetidos, malos }
   *   ausentes = activos del catálogo que la carpeta no trae (se pregunta; no se apagan solos)
   */
  function comparar(archivos) {
    const lista = listar();
    const actuales = new Map(lista.map((d) => [d.codigo, d]));
    // Si a un dibujo se le cambió el código a mano, su archivo se reconoce por el contenido.
    const enCarpeta = new Set(archivos.map((a) => a.codigo));
    const mudados = new Map(lista.filter((d) => !enCarpeta.has(d.codigo)).map((d) => [d.origen, d]));
    const out = { nuevos: [], cambiados: [], iguales: [], ausentes: [], repetidos: [], malos: [] };
    const vistos = new Set();
    for (const a of archivos) {
      if (!CODIGO.test(a.codigo)) { out.malos.push(a); continue; }
      if (vistos.has(a.codigo)) { out.repetidos.push(a); continue; }
      vistos.add(a.codigo);
      const antes = actuales.get(a.codigo) || mudados.get(a.origen);
      if (antes && antes.codigo !== a.codigo) { mudados.delete(a.origen); vistos.add(antes.codigo); }
      if (!antes) out.nuevos.push(a);
      else if (antes.origen === a.origen) out.iguales.push({ antes, ahora: a });
      else out.cambiados.push({ antes, ahora: a });
    }
    out.ausentes = [...actuales.values()].filter((d) => d.activo !== false && !vistos.has(d.codigo)).sort(porCodigo);
    return out;
  }

  /**
   * Guarda los dibujos elegidos (nuevos o cambiados) y apaga los que se confirmaron.
   * `entradas`: [{ codigo, origen, svg, ancho, alto, avisos }] con el SVG ya preparado.
   * Nombre, categoría y orden puestos a mano se conservan. Los archivos se escriben
   * antes que la lista: si algo falla, el catálogo queda como estaba.
   */
  function aplicar({ entradas = [], apagar = [] }) {
    const lista = listar();
    const ahora = new Date().toISOString();
    const res = { nuevos: 0, cambiados: 0, iguales: 0, apagados: 0 };
    fs.mkdirSync(carpeta, { recursive: true });
    for (const e of entradas) {
      if (!CODIGO.test(e.codigo) || !(e.ancho > 0) || !(e.alto > 0) || !/^<svg /.test(e.svg) || !e.origen) throw new Error(`el dibujo ${e.codigo} llegó incompleto: no se cambió nada`);
      const i = lista.findIndex((d) => d.codigo === e.codigo);
      if (i >= 0 && lista[i].origen === e.origen) { res.iguales += 1; continue; }
      const archivo = `${e.codigo}-${huella(e.svg)}.svg`;
      const destino = path.join(carpeta, archivo);
      if (!fs.existsSync(destino)) {
        const tmp = `${destino}.tmp`;
        fs.writeFileSync(tmp, e.svg);
        fs.renameSync(tmp, destino);
      }
      const datos = { archivo, origen: e.origen, ancho: e.ancho, alto: e.alto, avisos: e.avisos || [], actualizado: ahora };
      if (i >= 0) { lista[i] = { ...lista[i], ...datos }; res.cambiados += 1; }
      else {
        const orden = lista.reduce((m, d) => Math.max(m, Number(d.orden) || 0), 0) + 1;
        lista.push({ id: idLibre(lista, `dib_${e.codigo.toLowerCase()}`), codigo: e.codigo, nombre: e.codigo, categoria: '', activo: true, orden, creado: ahora, ...datos });
        res.nuevos += 1;
      }
    }
    for (const c of new Set(apagar)) {
      const d = lista.find((x) => x.codigo === c);
      if (d && d.activo !== false) { d.activo = false; d.actualizado = ahora; res.apagados += 1; }
    }
    if (res.nuevos + res.cambiados + res.apagados > 0) guardar(lista);
    return res;
  }

  /** Cambia código, nombre, categoría, orden o prendido/apagado de un dibujo. Nada más. */
  function editar(id, cambios) {
    const lista = listar();
    const d = lista.find((x) => x.id === id);
    if (!d) throw new Error('ese dibujo ya no está en el catálogo');
    if (typeof cambios.codigo === 'string') {
      const c = cambios.codigo.trim().toUpperCase().replace(/\s+/g, '-');
      if (!CODIGO.test(c)) throw new Error('el código lleva sólo letras, números y guiones');
      if (lista.some((x) => x !== d && x.codigo === c)) throw new Error(`ya hay un dibujo con el código ${c}`);
      if (d.nombre === d.codigo && cambios.nombre === undefined) d.nombre = c;
      d.codigo = c;
    }
    if (typeof cambios.nombre === 'string') d.nombre = cambios.nombre.trim() || d.codigo;
    if (typeof cambios.categoria === 'string') d.categoria = cambios.categoria.trim();
    if (Number.isFinite(cambios.orden)) d.orden = cambios.orden;
    if (typeof cambios.activo === 'boolean') d.activo = cambios.activo;
    d.actualizado = new Date().toISOString();
    guardar(lista);
    return d;
  }

  const leerSvg = (d) => fs.readFileSync(rutaDe(d), 'utf8');

  // --- Tipografías y sugeridos -------------------------------------------------------
  const indiceT = path.join(base, 'tipografias-index.json');
  const carpetaT = path.join(base, 'tipografias');
  const indiceS = path.join(base, 'sugeridos-index.json');
  const leerLista = (archivo, que) => {
    const r = leerJson(archivo, { validar: Array.isArray, etiqueta: `sellos-${que}` });
    if (r.estado === 'roto') throw new Error(`la lista de ${que} de sellos está dañada: no se cambió nada`);
    return r.estado === 'nada' ? null : r.datos;
  };
  const guardarT = (l) => escribirJson(indiceT, l, { espacios: 2, etiqueta: 'sellos-tipografias' });
  const guardarS = (l) => escribirJson(indiceS, l, { espacios: 2, etiqueta: 'sellos-sugeridos' });
  const tipografias = () => (leerLista(indiceT, 'tipografias') || []).sort(porOrden);
  const todosLosSugeridos = () => (leerLista(indiceS, 'sugeridos') || []).sort(porOrden);
  const sugeridos = () => todosLosSugeridos().filter((s) => !s.borrado);
  const rutaDeTipografia = (t) => path.join(carpetaT, path.basename(String(t.archivo)));
  const siguiente = (l) => l.reduce((m, x) => Math.max(m, Number(x.orden) || 0), 0) + 1;

  function guardarFuente(id, bytes) {
    fs.mkdirSync(carpetaT, { recursive: true });
    const archivo = `${id}-${huella(bytes)}.ttf`;
    const destino = path.join(carpetaT, archivo);
    if (!fs.existsSync(destino)) { fs.writeFileSync(`${destino}.tmp`, bytes); fs.renameSync(`${destino}.tmp`, destino); }
    return archivo;
  }

  /** La primera vez deja las tipografías y los sugeridos de siempre. Después no toca nada. */
  function iniciar() {
    const ahora = new Date().toISOString();
    if (leerLista(indiceT, 'tipografias') === null) {
      const dir = path.join(__dirname, 'tipografias');
      const { tipografias: L } = JSON.parse(fs.readFileSync(path.join(dir, 'iniciales.json'), 'utf8'));
      guardarT(L.map((t, i) => ({ id: t.id, familia: t.familia, archivo: guardarFuente(t.id, fs.readFileSync(path.join(dir, t.archivo))), activo: true, orden: i + 1, creado: ahora })));
    }
    if (leerLista(indiceS, 'sugeridos') === null) {
      const { sugeridos: L } = JSON.parse(fs.readFileSync(path.join(__dirname, 'sugeridos-iniciales.json'), 'utf8'));
      guardarS(L.map((s, i) => ({ ...s, activo: true, orden: i + 1, creado: ahora })));
    }
  }

  /** Suma un .ttf (ya comprobado por la pantalla: abre y se puede medir). */
  function agregarTipografia({ familia, bytes }) {
    const nombre = enUnRenglon(familia);
    if (!nombre) throw new Error('falta el nombre de la tipografía');
    const buf = Buffer.from(bytes || []);
    if (buf.length < 100 || ![0x00010000, 0x74727565].includes(buf.readUInt32BE(0))) throw new Error('el archivo no es una tipografía .ttf');
    const l = tipografias();
    const h = huella(buf);
    const repetida = l.find((t) => t.archivo.endsWith(`-${h}.ttf`));
    if (repetida) throw new Error(`esa tipografía ya está: «${repetida.familia}»${repetida.activo === false ? ' (apagada: prendela)' : ''}`);
    const id = idLibre(l, `tip_${nombre.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'letra'}`);
    const t = { id, familia: nombre, archivo: guardarFuente(id, buf), activo: true, orden: siguiente(l), creado: new Date().toISOString() };
    guardarT([...l, t]);
    return t;
  }

  /** Cambia nombre, orden o prendida/apagada. No se puede apagar la última. */
  function editarTipografia(id, cambios) {
    const l = tipografias();
    const t = l.find((x) => x.id === id);
    if (!t) throw new Error('esa tipografía ya no está');
    if (cambios.activo === false && !l.some((x) => x !== t && x.activo !== false)) throw new Error('es la única prendida: sin tipografías no se puede armar ningún sello');
    if (typeof cambios.familia === 'string' && enUnRenglon(cambios.familia)) t.familia = enUnRenglon(cambios.familia);
    if (Number.isFinite(cambios.orden)) t.orden = cambios.orden;
    if (typeof cambios.activo === 'boolean') t.activo = cambios.activo;
    t.actualizado = new Date().toISOString();
    guardarT(l);
    return t;
  }

  /** Crea o cambia un sugerido (con `id`, cambia ese). Comprueba todo antes de guardar. */
  function guardarSugerido(s) {
    const l = todosLosSugeridos();
    const antes = s.id ? l.find((x) => x.id === s.id && !x.borrado) : null;
    if (s.id && !antes) throw new Error('ese sugerido ya no está');
    const n = { ...(antes || {}), ...s };
    const aparato = String(n.aparato);
    const nombre = enUnRenglon(n.nombre);
    if (!nombre) throw new Error('falta el nombre del sugerido');
    if (!(aparato in DATOS_POR_APARATO)) throw new Error('falta elegir el aparato');
    if (!ORIENTACIONES.includes(n.orientacion)) throw new Error('falta elegir horizontal o vertical');
    if (!tipografias().some((t) => t.id === n.tipografia_id)) throw new Error('falta elegir la tipografía');
    const dibujo = n.dibujo_id || null;
    if (dibujo && !listar().some((d) => d.id === dibujo)) throw new Error('ese dibujo ya no está en la galería');
    const datos = (Array.isArray(n.datos) ? n.datos : []).map((d) => ({ texto: enUnRenglon(d && d.texto), relleno: d && d.relleno }));
    if (datos.length > DATOS_POR_APARATO[aparato]) throw new Error(`el ${aparato} lleva hasta ${DATOS_POR_APARATO[aparato]} dato(s) además del nombre`);
    if (datos.some((d) => !d.texto || !RELLENOS.includes(d.relleno))) throw new Error('hay un dato sin completar');
    const ahora = new Date().toISOString();
    const out = {
      id: antes ? antes.id : idLibre(l, `sug_${Date.now().toString(36)}`), nombre, aparato, orientacion: n.orientacion,
      tipografia_id: n.tipografia_id, mayusculas: !!n.mayusculas, datos, dibujo_id: dibujo,
      activo: n.activo !== false, orden: Number.isFinite(n.orden) ? n.orden : siguiente(l),
      creado: antes ? antes.creado : ahora, actualizado: ahora,
    };
    guardarS(antes ? l.map((x) => (x === antes ? out : x)) : [...l, out]);
    return out;
  }

  /** Saca un sugerido de la lista. La ficha queda marcada, para apagarlo en la web al publicar. */
  function borrarSugerido(id) {
    const l = todosLosSugeridos();
    const s = l.find((x) => x.id === id);
    if (!s) throw new Error('ese sugerido ya no está');
    Object.assign(s, { activo: false, borrado: true, actualizado: new Date().toISOString() });
    guardarS(l);
  }

  return {
    listar, leerCarpeta, comparar, aplicar, editar, leerSvg, rutaDe,
    iniciar, tipografias, rutaDeTipografia, agregarTipografia, editarTipografia,
    sugeridos, todosLosSugeridos, guardarSugerido, borrarSugerido,
  };
}

// `id` si está libre; si no, con un número detrás.
function idLibre(lista, id) {
  let x = id;
  for (let n = 2; lista.some((e) => e.id === x); n += 1) x = `${id}-${n}`;
  return x;
}

module.exports = { crearCatalogo, huellaDeOrigen, codigoDe, DATOS_POR_APARATO };
