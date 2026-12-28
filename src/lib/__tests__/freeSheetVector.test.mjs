// Hoja en blanco: un dibujo de la herramienta VECTORIZAR sale EN VECTORES en el
// PDF (exportar / imprimir), en su lugar, a su medida y con su giro; si se editó
// (recorte) o es otra cosa (foto, página de PDF importada), sale de los píxeles.
// La posición se comprueba leyendo el PDF resultante con PyMuPDF (el mismo que
// usa la app), no con las cuentas de este lado.
// Correr: node src/lib/__tests__/freeSheetVector.test.mjs
import { PDFDocument, PDFName, PDFDict, PDFRawStream, PDFStream, rgb } from 'pdf-lib';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { buildFreeSheetPdfBytes, saleEnVectores } from '../freeSheetPdf.js';
import { adjuntarPaginaPdf } from '../pdfPaginaSuelta.js';

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); } else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PYTHON = path.join(REPO, 'python-runtime', 'python.exe');
const MM = 72 / 25.4;

// PNG de 1×1 (la "vista previa") y un PDF de una página 100×50 pt con un
// rectángulo ROJO chico arriba a la izquierda (para ver hacia dónde gira).
const PNG_1X1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG_OTRO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
async function pdfVector() {
  const d = await PDFDocument.create();
  const p = d.addPage([100, 50]);
  p.drawRectangle({ x: 0, y: 30, width: 40, height: 20, color: rgb(1, 0, 0) }); // arriba-izquierda
  return Buffer.from(await d.save()).toString('base64');
}
const vectorB64 = await pdfVector();
const imagen = (id, dataUrl = PNG_1X1) => ({ id, name: `${id}.png`, dataUrl, width: 1, height: 1, mime: 'image/png' });

// Qué hay en la página: fotos (Image) y páginas incrustadas (Form).
async function contenido(bytes) {
  const doc = await PDFDocument.load(bytes);
  const page = doc.getPage(0);
  const res = page.node.Resources();
  const xo = res?.lookupMaybe(PDFName.of('XObject'), PDFDict);
  let fotos = 0; let formas = 0;
  const vistos = new Set(); // cada dibujada suma un nombre; cuenta el objeto, una vez
  for (const [, ref] of xo?.entries?.() || []) {
    if (vistos.has(String(ref))) continue;
    vistos.add(String(ref));
    const obj = doc.context.lookup(ref);
    const dict = obj instanceof PDFRawStream || obj instanceof PDFStream ? obj.dict : obj;
    const sub = dict?.get?.(PDFName.of('Subtype'))?.toString?.();
    if (sub === '/Image') fotos++; else if (sub === '/Form') formas++;
  }
  return { fotos, formas, w: page.getWidth() / MM, h: page.getHeight() / MM };
}
// Dónde quedó dibujado el rectángulo rojo, en mm desde arriba-izquierda.
function rojoEn(bytes) {
  const tmp = path.join(os.tmpdir(), `pl-hoja-vector-${process.pid}-${Math.random().toString(36).slice(2)}.pdf`);
  fs.writeFileSync(tmp, bytes);
  try {
    const out = execFileSync(PYTHON, ['-I', '-c', [
      'import sys, json, fitz',
      'p = fitz.open(sys.argv[1])[0]',
      'r = [d["rect"] for d in p.get_drawings() if d.get("fill") and d["fill"][0] > 0.9 and d["fill"][1] < 0.1]',
      'k = 25.4 / 72',
      'print(json.dumps([[round(v * k, 2) for v in (x.x0, x.y0, x.x1, x.y1)] for x in r]))',
    ].join('\n'), tmp], { encoding: 'utf8' });
    return JSON.parse(out);
  } finally { fs.rmSync(tmp, { force: true }); }
}
const igual = (a, b) => a && a.length === 4 && a.every((v, i) => Math.abs(v - b[i]) < 0.05);

// ---- cuándo sale en vectores ----
{
  const v = adjuntarPaginaPdf(imagen('v'), vectorB64, 'vectorizar');
  check('dibujo de Vectorizar sin tocar → vectores', saleEnVectores(v) === true);
  check('queda anotado de dónde viene', v.pdfPage.origen === 'vectorizar' && !!v.pdfPage.huella);
  const editado = { ...v, dataUrl: PNG_OTRO };
  check('si se editó (otra vista) → píxeles', saleEnVectores(editado) === false);
  const importada = adjuntarPaginaPdf(imagen('p'), vectorB64);
  check('página de un PDF importado a mano → píxeles (como hasta ahora)', saleEnVectores(importada) === false && !('origen' in importada.pdfPage));
  check('foto común → píxeles', saleEnVectores(imagen('f')) === false);
  check('sin imagen no rompe', saleEnVectores(null) === false);
}

// ---- el PDF de la hoja ----
if (!fs.existsSync(PYTHON)) {
  console.log('  (sin python-runtime: no se puede leer el PDF resultante)');
  process.exit(1);
}
{
  const v = adjuntarPaginaPdf(imagen('v'), vectorB64, 'vectorizar');
  const mapa = new Map([['v', v], ['f', imagen('f', PNG_OTRO)]]);
  const papel = { w: 210, h: 297 };

  // derecho: caja 20,30 de 50×25 mm → el rojo ocupa el 40 % × 40 % de arriba-izquierda
  let bytes = await buildFreeSheetPdfBytes(papel, [{ id: 'a', imageId: 'v', x: 20, y: 30, w: 50, h: 25, rot: 0 }], mapa);
  let c = await contenido(bytes);
  check('derecho: es una página incrustada, sin ninguna foto', c.formas === 1 && c.fotos === 0, JSON.stringify(c));
  check('derecho: la hoja mide lo del papel', Math.abs(c.w - 210) < 0.01 && Math.abs(c.h - 297) < 0.01);
  let r = rojoEn(bytes);
  check('derecho: el dibujo cae en su lugar y a su medida', r.length === 1 && igual(r[0], [20, 30, 40, 40]), JSON.stringify(r));

  // girado 90° horario: la caja pasa a 25×50; lo de arriba-izquierda va arriba-derecha
  bytes = await buildFreeSheetPdfBytes(papel, [{ id: 'a', imageId: 'v', x: 20, y: 30, w: 25, h: 50, rot: 90 }], mapa);
  r = rojoEn(bytes);
  check('girado 90°: gira igual que en pantalla (arriba-izquierda → arriba-derecha)', r.length === 1 && igual(r[0], [35, 30, 45, 50]), JSON.stringify(r));

  // 180° y 270°
  bytes = await buildFreeSheetPdfBytes(papel, [{ id: 'a', imageId: 'v', x: 20, y: 30, w: 50, h: 25, rot: 180 }], mapa);
  r = rojoEn(bytes);
  check('girado 180°: abajo-derecha', r.length === 1 && igual(r[0], [50, 45, 70, 55]), JSON.stringify(r));
  bytes = await buildFreeSheetPdfBytes(papel, [{ id: 'a', imageId: 'v', x: 20, y: 30, w: 25, h: 50, rot: 270 }], mapa);
  r = rojoEn(bytes);
  check('girado 270°: abajo-izquierda', r.length === 1 && igual(r[0], [20, 60, 30, 80]), JSON.stringify(r));

  // estirado (deformado a mano): el vector se estira igual que la foto
  bytes = await buildFreeSheetPdfBytes(papel, [{ id: 'a', imageId: 'v', x: 10, y: 10, w: 100, h: 20, rot: 0 }], mapa);
  r = rojoEn(bytes);
  check('estirado: ocupa la caja que se le dio', r.length === 1 && igual(r[0], [10, 10, 50, 18]), JSON.stringify(r));

  // el mismo dibujo tres veces: una sola página incrustada
  bytes = await buildFreeSheetPdfBytes(papel, [
    { id: 'a', imageId: 'v', x: 10, y: 10, w: 50, h: 25, rot: 0 },
    { id: 'b', imageId: 'v', x: 70, y: 10, w: 50, h: 25, rot: 0 },
    { id: 'c', imageId: 'v', x: 10, y: 60, w: 100, h: 50, rot: 0 },
  ], mapa);
  c = await contenido(bytes);
  check('repetido 3 veces: se guarda una sola vez', c.formas === 1 && c.fotos === 0 && rojoEn(bytes).length === 3, JSON.stringify(c));

  // mezclado con una foto
  bytes = await buildFreeSheetPdfBytes(papel, [
    { id: 'a', imageId: 'f', x: 10, y: 10, w: 50, h: 50, rot: 0 },
    { id: 'b', imageId: 'v', x: 70, y: 10, w: 50, h: 25, rot: 0 },
  ], mapa);
  c = await contenido(bytes);
  check('con una foto al lado: la foto en píxeles y el dibujo en vectores', c.formas === 1 && c.fotos === 1, JSON.stringify(c));

  // editado → píxeles
  const mapaEditado = new Map([['v', { ...v, dataUrl: PNG_OTRO }]]);
  bytes = await buildFreeSheetPdfBytes(papel, [{ id: 'a', imageId: 'v', x: 20, y: 30, w: 50, h: 25, rot: 0 }], mapaEditado);
  c = await contenido(bytes);
  check('dibujo recortado/editado: sale de los píxeles', c.formas === 0 && c.fotos === 1, JSON.stringify(c));

  // PDF roto → no rompe la hoja: sale de la vista previa
  const roto = { ...imagen('r'), pdfPage: { base64: Buffer.from('no soy un pdf').toString('base64'), pageIndex: 0, origen: 'vectorizar', huella: v.pdfPage.huella } };
  const avisos = console.warn; console.warn = () => {};
  bytes = await buildFreeSheetPdfBytes(papel, [
    { id: 'a', imageId: 'r', x: 20, y: 30, w: 50, h: 25, rot: 0 },
    { id: 'b', imageId: 'r', x: 80, y: 30, w: 50, h: 25, rot: 0 },
  ], new Map([['r', roto]]));
  console.warn = avisos;
  c = await contenido(bytes);
  check('vector ilegible: la hoja sale igual, con la vista previa', c.formas === 0 && c.fotos === 1, JSON.stringify(c));
}

console.log(`\n${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
