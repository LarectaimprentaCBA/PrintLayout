// CATÁLOGO DE SELLOS EN DISCO: los dibujos. No depende de Electron: la carpeta llega
// por parámetro, así se prueba sin tocar el catálogo de verdad.
//
//   <base>/dibujos-index.json        [{ id, codigo, nombre, categoria, archivo, ancho, alto, activo, orden, ... }]
//   <base>/dibujos/<codigo>-<huella>.svg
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
    const actuales = new Map(listar().map((d) => [d.codigo, d]));
    const out = { nuevos: [], cambiados: [], iguales: [], ausentes: [], repetidos: [], malos: [] };
    const vistos = new Set();
    for (const a of archivos) {
      if (!CODIGO.test(a.codigo)) { out.malos.push(a); continue; }
      if (vistos.has(a.codigo)) { out.repetidos.push(a); continue; }
      vistos.add(a.codigo);
      const antes = actuales.get(a.codigo);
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
        lista.push({ id: `dib_${e.codigo.toLowerCase()}`, codigo: e.codigo, nombre: e.codigo, categoria: '', activo: true, orden, creado: ahora, ...datos });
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

  /** Cambia nombre, categoría, orden o prendido/apagado de un dibujo. Nada más. */
  function editar(id, cambios) {
    const lista = listar();
    const d = lista.find((x) => x.id === id);
    if (!d) throw new Error('ese dibujo ya no está en el catálogo');
    if (typeof cambios.nombre === 'string') d.nombre = cambios.nombre.trim() || d.codigo;
    if (typeof cambios.categoria === 'string') d.categoria = cambios.categoria.trim();
    if (Number.isFinite(cambios.orden)) d.orden = cambios.orden;
    if (typeof cambios.activo === 'boolean') d.activo = cambios.activo;
    d.actualizado = new Date().toISOString();
    guardar(lista);
    return d;
  }

  const leerSvg = (d) => fs.readFileSync(rutaDe(d), 'utf8');
  return { listar, leerCarpeta, comparar, aplicar, editar, leerSvg, rutaDe };
}

module.exports = { crearCatalogo, huellaDeOrigen, codigoDe };
