// Ventanas de elegir archivo con carpeta inicial, lado pantalla
// (src/lib/ventanaArchivos.js). Pedido de Mariano 2026-12-23.
//   1) accept de las <input> → filtros de la ventana de Windows;
//   2) el File armado es IGUAL al original: mismo nombre, tipo, fecha y bytes
//      (de punta a punta: archivo en disco → ventana del main → File);
//   3) se entrega a la MISMA <input> y se dispara input + change (el manejador
//      de siempre); cancelar no dispara nada; un archivo ilegible se avisa y
//      los demás se entregan; data-carpeta elige la memoria;
//   4) el clic en una <input type="file"> se intercepta (no se abre la ventana
//      de siempre), dos clics seguidos abren UNA ventana, data-ventana-nativa y
//      otros elementos no se tocan; sin el puente de Electron no se instala.
//   5) 50 fotos se leen de a pocas (no todas en un solo mensaje), en orden.
// Corre con: node src/lib/__tests__/ventanaArchivos.test.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  filtrosDeAccept, armarFile, leerArchivos, elegirParaInput, instalarVentanasDeArchivos,
} from '../ventanaArchivos.js';

const require = createRequire(import.meta.url);
const { crearElegirArchivos } = require('../../../electron/elegir-archivos.cjs');
const { crearUltimasCarpetas } = require('../../../electron/ultimas-carpetas.cjs');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALLA ' + msg); } };
const iguales = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// <input type="file"> de mentira (lo justo que usa el módulo).
function inputFalso({ accept = '', multiple = false, carpeta, nativa = false } = {}) {
  const eventos = [];
  return {
    tagName: 'INPUT', type: 'file', accept, multiple, disabled: false,
    dataset: carpeta ? { carpeta } : {},
    files: null,
    eventos,
    hasAttribute: (n) => (n === 'data-ventana-nativa' ? nativa : false),
    dispatchEvent: (ev) => { eventos.push(ev.type); return true; },
  };
}
const ponerArchivos = (input, files) => { input.files = files; };
const crearEvento = (tipo) => ({ type: tipo });

console.log('\n1) accept → filtros');
{
  const fotosPdf = filtrosDeAccept('image/jpeg,image/png,image/jpg,image/heic,image/heif,.heic,.heif,application/pdf,.pdf');
  ok(fotosPdf.length === 1 && fotosPdf[0].name === 'Imágenes y PDF', 'fotos + PDF → "Imágenes y PDF"');
  ok(iguales(fotosPdf[0].extensions, ['jpg', 'jpeg', 'jpe', 'jfif', 'png', 'heic', 'heif', 'pdf']), 'extensiones sin repetir: ' + fotosPdf[0].extensions.join(','));
  const pdf = filtrosDeAccept('application/pdf,.pdf');
  ok(pdf[0].name === 'PDF' && iguales(pdf[0].extensions, ['pdf']), 'solo PDF');
  const todas = filtrosDeAccept('image/*');
  ok(todas[0].name === 'Imágenes' && todas[0].extensions.includes('tif') && todas[0].extensions.includes('heic'), 'image/* → todas las imágenes');
  ok(filtrosDeAccept('.cube')[0].name === 'Archivos .cube', '.cube');
  ok(filtrosDeAccept('').length === 0 && filtrosDeAccept(undefined).length === 0, 'sin accept → sin filtro (todos)');
  ok(filtrosDeAccept('video/raro').length === 0, 'tipo desconocido → todos (no deja la ventana vacía)');
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-ventana-archivos-'));
try {
  console.log('\n2) El File armado es igual al original');
  {
    const ruta = path.join(TMP, 'Foto de Juan.jpg');
    const contenido = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 37) % 256));
    fs.writeFileSync(ruta, contenido);
    const fecha = new Date('2026-12-20T10:11:12.345Z');
    fs.utimesSync(ruta, fecha, fecha);
    // Lo que daba la <input> de siempre (Chromium): nombre del archivo, tipo
    // por extensión, fecha de modificación en ms enteros, bytes del disco.
    const original = new File([contenido], 'Foto de Juan.jpg', { type: 'image/jpeg', lastModified: Math.floor(fs.statSync(ruta).mtimeMs) });

    const dialog = { showOpenDialog: async () => ({ canceled: false, filePaths: [ruta] }) };
    const carpetas = crearUltimasCarpetas({ archivo: () => path.join(TMP, 'u', 'ultimas-carpetas.json') });
    const main = crearElegirArchivos({ carpetas, dialog });
    // Puente como el de preload: Buffer → Uint8Array (structured clone).
    const api = {
      pick: (opts) => main.elegir(null, opts),
      read: async (p) => new Uint8Array(await main.leer(p)),
    };
    const input = inputFalso({ accept: 'image/jpeg,.heic', multiple: true });
    const res = await elegirParaInput(input, { api, ponerArchivos, crearEvento });
    ok(res === 'entregado', 'entregado');
    const f = input.files[0];
    ok(f instanceof File, 'es un File de verdad');
    ok(f.name === original.name, `mismo nombre (${f.name})`);
    ok(f.type === original.type, `mismo tipo (${f.type})`);
    ok(f.size === original.size, `mismo tamaño (${f.size})`);
    ok(f.lastModified === original.lastModified, `misma fecha (${new Date(f.lastModified).toISOString()})`);
    const [b1, b2] = [Buffer.from(await f.arrayBuffer()), Buffer.from(await original.arrayBuffer())];
    ok(Buffer.compare(b1, b2) === 0, 'mismos bytes');
    ok(iguales(input.eventos, ['input', 'change']), 'dispara input y change, como la ventana de siempre');
    ok(carpetas.ultima('cargar') === TMP, 'y quedó recordada la carpeta de cargar');

    const f2 = armarFile({ name: 'raro.cube', type: '', lastModified: 123 }, new Uint8Array([1, 2]));
    ok(f2.type === '' && f2.lastModified === 123 && f2.size === 2, 'sin tipo conocido → tipo vacío (como Chromium)');
  }

  console.log('\n3) Entrega a la misma <input>');
  {
    let pedido = null;
    const api = {
      pick: async (opts) => { pedido = opts; return { canceled: true }; },
      read: async () => { throw new Error('no debería leer'); },
    };
    const input = inputFalso({ accept: 'application/pdf', carpeta: 'color-archivos' });
    const r = await elegirParaInput(input, { api, ponerArchivos, crearEvento });
    ok(r === 'cancelado' && input.eventos.length === 0 && input.files === null, 'cancelar: no dispara nada ni toca la <input>');
    ok(pedido.kind === 'color-archivos' && pedido.multiple === false && pedido.filtros[0].name === 'PDF', 'pide con data-carpeta, multiple y filtros de la <input>');

    const input2 = inputFalso({ multiple: true });
    let pedido2 = null;
    const avisos = [];
    const api2 = {
      pick: async (opts) => {
        pedido2 = opts;
        return { ok: true, archivos: [
          { path: 'a', name: 'a.jpg', type: 'image/jpeg', lastModified: 1 },
          { path: 'b', name: 'b.jpg', type: 'image/jpeg', lastModified: 2 },
          { path: 'c', name: 'c.jpg', type: 'image/jpeg', lastModified: 3 },
        ] };
      },
      read: async (p) => { if (p === 'b') throw new Error('archivo tomado'); return new Uint8Array([p.charCodeAt(0)]); },
    };
    const r2 = await elegirParaInput(input2, { api: api2, ponerArchivos, crearEvento, avisar: (m) => avisos.push(m) });
    ok(pedido2.kind === 'cargar', 'sin data-carpeta → memoria "cargar"');
    ok(r2 === 'entregado' && input2.files.map((f) => f.name).join() === 'a.jpg,c.jpg', 'se entregan los que se pudieron leer, en orden');
    ok(avisos.length === 1 && avisos[0].includes('b.jpg') && avisos[0].includes('archivo tomado'), 'el que no se pudo leer se AVISA (no se pierde callado)');

    const input3 = inputFalso();
    const avisos3 = [];
    const r3 = await elegirParaInput(input3, {
      api: { pick: async () => ({ ok: false, error: 'se cayó' }), read: async () => null },
      ponerArchivos, crearEvento, avisar: (m) => avisos3.push(m),
    });
    ok(r3 === 'error' && input3.eventos.length === 0 && avisos3[0].includes('se cayó'), 'si la ventana falla: aviso y nada más');
  }

  console.log('\n4) Intercepción del clic');
  {
    instalarVentanasDeArchivos({ doc: null, api: null }); // no rompe
    let escuchas = 0;
    ok(typeof instalarVentanasDeArchivos({ doc: { addEventListener: () => { escuchas++; } }, api: undefined }) === 'function' && escuchas === 0, 'sin el puente de Electron no se instala (ventana de siempre)');

    let oyente = null, captura = null;
    const doc = {
      documentElement: { style: { cursor: '' } },
      addEventListener: (tipo, fn, cap) => { if (tipo === 'click') { oyente = fn; captura = cap; } },
      removeEventListener: (tipo, fn) => { if (fn === oyente) oyente = null; },
    };
    let picks = 0;
    let soltar;
    const api = {
      pick: () => { picks++; return new Promise((res) => { soltar = res; }); },
      read: async () => new Uint8Array([9]),
    };
    const sacar = instalarVentanasDeArchivos({ doc, api, ponerArchivos, crearEvento, avisar: () => {} });
    ok(typeof oyente === 'function' && captura === true, 'escucha clics en captura (antes que React)');

    const clic = (target) => { const ev = { target, prevenido: false, preventDefault() { this.prevenido = true; } }; oyente(ev); return ev; };
    const boton = { tagName: 'BUTTON', type: 'button' };
    ok(clic(boton).prevenido === false && picks === 0, 'un botón cualquiera no se toca');
    const texto = { tagName: 'INPUT', type: 'text' };
    ok(clic(texto).prevenido === false && picks === 0, 'una <input> de texto no se toca');
    const nativa = inputFalso({ nativa: true });
    ok(clic(nativa).prevenido === false && picks === 0, 'data-ventana-nativa deja la ventana de siempre');

    const input = inputFalso({ accept: 'image/png' });
    const e1 = clic(input);
    ok(e1.prevenido === true && picks === 1, 'clic en <input type="file"> → no abre la de siempre, abre la del main');
    const e2 = clic(input);
    ok(e2.prevenido === true && picks === 1, 'segundo clic con la ventana abierta: no abre otra');
    soltar({ ok: true, archivos: [{ path: 'x', name: 'x.png', type: 'image/png', lastModified: 5 }] });
    await new Promise((r) => setTimeout(r, 20));
    ok(input.files?.[0]?.name === 'x.png' && iguales(input.eventos, ['input', 'change']), 'al elegir, la <input> recibe el archivo y su change');
    ok(doc.documentElement.style.cursor === '', 'el cursor de espera vuelve a la normalidad');
    clic(input);
    ok(picks === 2, 'cerrada la ventana, otro clic abre otra');
    soltar({ canceled: true });
    await new Promise((r) => setTimeout(r, 10));
    sacar();
    ok(oyente === null, 'se puede sacar');
  }

  console.log('\n5) 50 fotos: de a pocas, en orden');
  {
    let enVuelo = 0, maxEnVuelo = 0, lecturas = 0;
    const archivos = Array.from({ length: 50 }, (_, i) => ({ path: `p${i}`, name: `foto${String(i).padStart(2, '0')}.jpg`, type: 'image/jpeg', lastModified: i }));
    const leer = async () => {
      enVuelo++; lecturas++; maxEnVuelo = Math.max(maxEnVuelo, enVuelo);
      await new Promise((r) => setTimeout(r, 1));
      enVuelo--;
      return new Uint8Array(10);
    };
    const { files, fallidos } = await leerArchivos(archivos, leer);
    ok(lecturas === 50 && files.length === 50 && fallidos.length === 0, '50 leídas');
    ok(maxEnVuelo <= 2, `nunca más de 2 a la vez (máx ${maxEnVuelo})`);
    ok(files.every((f, i) => f.name === archivos[i].name), 'mismo orden que se eligieron');
  }
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}

console.log(`\n${pass} ok, ${fail} fallas`);
process.exit(fail ? 1 : 0);
