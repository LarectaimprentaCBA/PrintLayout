// PDF con el DISEÑO de la hoja que no se puede abrir (protegido o dañado):
// la hoja NUNCA sale con marcas y QR pero sin el diseño.
//   - fondo de la plantilla, arte de la plancha de tags, PDF de stickers: el
//     armado falla con un mensaje claro (qué PDF, por qué, y "Reparar PDF");
//   - tarjeta en vectores con vista previa (PDF importado a mano): sale de los
//     píxeles; sin vista previa (cola de tarjetas): falla con mensaje claro;
//   - un PDF sano sigue saliendo igual que antes.
// El PDF protegido de fixtures/ es uno real (AES-256, solo contraseña de dueño:
// se abre sin clave pero con restricciones), hecho con PyMuPDF.
// Correr: node src/lib/__tests__/pdfIlegible.test.mjs

import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { PDFDocument, StandardFonts, PDFArray, decodePDFRawStream } from 'pdf-lib';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
register(pathToFileURL(path.join(AQUI, 'helpers', 'stubUrlImports.mjs')));

const { buildPdf, buildDoubleSidedPdf } = await import('../exportPdf.js');
const { tarjetasWebTemplate } = await import('../../tarjetas/planchaTarjetas.js');

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };

// Los avisos de consola del armado (esperados acá) no ensucian la salida.
console.error = () => {};
console.warn = () => {};

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
const b64 = (bytes) => Buffer.from(bytes).toString('base64');

async function pdfSano(paginas = 2) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < paginas; i++) {
    const p = doc.addPage([200, 300]);
    p.drawText(`ARTE ${i + 1}`, { x: 20, y: 150, size: 20, font });
  }
  return doc.save();
}
const SANO = await pdfSano();
const PROTEGIDO = new Uint8Array(fs.readFileSync(path.join(AQUI, 'fixtures', 'pdf-protegido.pdf')));
const DANADO = new Uint8Array(Buffer.from('%PDF-1.7\n1 0 obj\n<< esto no es un PDF >>\n%%EOF'));

// El fixture de verdad es uno que pdf-lib rechaza por protegido.
let rechazo = '';
try { await PDFDocument.load(PROTEGIDO); } catch (err) { rechazo = err.message; }
ok(/encrypt/i.test(rechazo), 'el PDF de prueba está protegido de verdad (pdf-lib no lo abre)');

// Qué dibuja la hoja: páginas PDF incrustadas y fotos.
async function dibujos(bytes, pagina = 0) {
  const doc = await PDFDocument.load(bytes);
  const page = doc.getPages()[pagina];
  const c = page.node.Contents();
  const ss = c instanceof PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
  const src = ss.map((s) => Buffer.from(decodePDFRawStream(s).decode()).toString('latin1')).join('\n');
  return {
    vectores: (src.match(/\/EmbeddedPdfPage-\d+ Do/g) || []).length,
    fotos: (src.match(/\/Image-\d+-\d+ Do|\/Image-\d+ Do/g) || []).length,
  };
}

// Corre el armado y devuelve { bytes } o { error }.
async function armar(fn) {
  try { return { bytes: await fn() }; } catch (error) { return { error }; }
}
const esMensajeClaro = (e, queEs, motivo) => !!e
  && e.code === 'PDF_ILEGIBLE'
  && e.message.includes(queEs)
  && e.message.includes(motivo)
  && e.message.includes('Reparar PDF');

const base = () => ({ ...tarjetasWebTemplate(), name: 'Prueba' });
const sinAsignar = (t) => Array.from({ length: t.celdas.length }, () => null);

console.log('\n1) Fondo de la plantilla');
{
  const t = { ...base(), singlePage: false, pdfBase64: b64(SANO) };
  const r = await armar(() => buildPdf(t, sinAsignar(t), new Map(), { face: 'front' }));
  const d = r.bytes && await dibujos(r.bytes);
  ok(d && d.vectores === 1, `PDF sano: la hoja lleva el fondo (${d ? d.vectores : r.error?.message})`);

  const tp = { ...base(), singlePage: false, pdfBase64: b64(PROTEGIDO) };
  const rp = await armar(() => buildPdf(tp, sinAsignar(tp), new Map(), { face: 'front' }));
  ok(!rp.bytes, 'PDF protegido: NO sale una hoja sin el diseño');
  ok(esMensajeClaro(rp.error, 'el PDF de fondo de la plantilla "Prueba"', 'protegido'), `mensaje claro: ${rp.error?.message}`);

  const td = { ...base(), singlePage: false, pdfBase64: b64(DANADO) };
  const rd = await armar(() => buildPdf(td, sinAsignar(td), new Map(), { face: 'front' }));
  ok(!rd.bytes && esMensajeClaro(rd.error, 'el PDF de fondo', 'dañado'), `PDF dañado: tampoco sale, con su mensaje (${rd.error?.message})`);

  // Doble faz: el frente lleva el fondo → tampoco sale.
  const rdf = await armar(() => buildDoubleSidedPdf({ ...tp, doubleSided: true }, sinAsignar(tp), [], new Map()));
  ok(!rdf.bytes && esMensajeClaro(rdf.error, 'el PDF de fondo', 'protegido'), 'doble faz con fondo protegido: tampoco sale');

  // Sin fondo pedido (dorso / hoja de una cara) no se toca el PDF: sale igual.
  const rsf = await armar(() => buildPdf(tp, sinAsignar(tp), new Map(), { face: 'front', embedBackground: false }));
  ok(!!rsf.bytes, 'sin embeber el fondo (embedBackground:false) la hoja sale como siempre');
}

console.log('\n2) Plancha de tags');
{
  const t = { ...base(), tags: { pdfBase64: b64(SANO) } };
  const r = await armar(() => buildPdf(t, sinAsignar(t), new Map(), { face: 'front', embedBackground: false }));
  const d = r.bytes && await dibujos(r.bytes);
  ok(d && d.vectores === 1, `PDF sano: la plancha lleva el arte (${d ? d.vectores : r.error?.message})`);

  const tp = { ...base(), tags: { pdfBase64: b64(PROTEGIDO) } };
  const rp = await armar(() => buildPdf(tp, sinAsignar(tp), new Map(), { face: 'front', embedBackground: false }));
  ok(!rp.bytes && esMensajeClaro(rp.error, 'el PDF de la plancha de tags', 'protegido'), `PDF protegido: no sale (${rp.error?.message})`);

  const td = { ...base(), tags: { pdfBase64: b64(DANADO) } };
  const rd = await armar(() => buildPdf(td, sinAsignar(td), new Map(), { face: 'front', embedBackground: false }));
  ok(!rd.bytes && esMensajeClaro(rd.error, 'el PDF de la plancha de tags', 'dañado'), 'PDF dañado: no sale');
}

console.log('\n3) PDF de stickers');
{
  const st = (bytes) => ({ pdfBase64: b64(bytes), offsetXmm: 10, offsetYmm: 10, artWmm: 200, artHmm: 300 });
  const t = { ...base(), stickers: st(SANO) };
  const r = await armar(() => buildPdf(t, sinAsignar(t), new Map(), { face: 'front', embedBackground: false }));
  const d = r.bytes && await dibujos(r.bytes);
  ok(d && d.vectores === 1, `PDF sano: la hoja lleva los stickers (${d ? d.vectores : r.error?.message})`);

  const tp = { ...base(), stickers: st(PROTEGIDO) };
  const rp = await armar(() => buildPdf(tp, sinAsignar(tp), new Map(), { face: 'front', embedBackground: false }));
  ok(!rp.bytes && esMensajeClaro(rp.error, 'el PDF de stickers', 'protegido'), `PDF protegido: no sale (${rp.error?.message})`);

  const td = { ...base(), stickers: st(DANADO) };
  const rd = await armar(() => buildPdf(td, sinAsignar(td), new Map(), { face: 'front', embedBackground: false }));
  ok(!rd.bytes && esMensajeClaro(rd.error, 'el PDF de stickers', 'dañado'), 'PDF dañado: no sale');

  // Falta el archivo (trabajo con el PDF guardado aparte que ya no está): el
  // mensaje de siempre ("No se encuentra…") llega tal cual, sin hoja en blanco.
  const tf = { ...base(), stickers: { pdfId: 'f'.repeat(40), offsetXmm: 0, offsetYmm: 0, artWmm: 200, artHmm: 300 } };
  globalThis.window = { printlayout: { stickers: { loadPdf: async () => null } } };
  const rf = await armar(() => buildPdf(tf, sinAsignar(tf), new Map(), { face: 'front', embedBackground: false }));
  delete globalThis.window;
  ok(!rf.bytes && /No se encuentra el PDF de stickers/.test(rf.error?.message || ''), `falta el archivo: no sale (${rf.error?.message})`);
}

console.log('\n4) Tarjeta en vectores (celda con página PDF)');
{
  const t = base();
  const asign = (id, n = 3) => Array.from({ length: t.celdas.length }, (_, i) => (i < n ? id : null));
  const opts = { face: 'front', embedBackground: false, layoutFitMode: 'contain' };

  const sana = { id: 's', name: 'Sana', width: 200, height: 300, pdfPage: { bytes: SANO, pageIndex: 0, key: 's' } };
  const r = await armar(() => buildPdf(t, asign('s'), new Map([['s', sana]]), opts));
  const d = r.bytes && await dibujos(r.bytes);
  ok(d && d.vectores === 3 && d.fotos === 0, `PDF sano: las 3 celdas en vectores (${d ? `${d.vectores}/${d.fotos}` : r.error?.message})`);

  // Importada a mano (con vista previa): sale de los píxeles, no queda vacía.
  const conVista = { id: 'v', name: 'Importada', dataUrl: PNG, width: 1, height: 1, pdfPage: { base64: b64(PROTEGIDO), pageIndex: 0, key: 'v' } };
  const rv = await armar(() => buildPdf(t, asign('v'), new Map([['v', conVista]]), opts));
  const dv = rv.bytes && await dibujos(rv.bytes);
  ok(dv && dv.vectores === 0 && dv.fotos === 3, `PDF protegido con vista previa: las 3 celdas salen de la foto (${dv ? `${dv.vectores}/${dv.fotos}` : rv.error?.message})`);

  // Cola de tarjetas (sin vista previa): no hay qué dibujar → falla con mensaje.
  const sinVista = { id: 'c', name: 'Tarjeta 123', width: 85, height: 50, pdfPage: { bytes: DANADO, pageIndex: 0, key: 'c' } };
  const rc = await armar(() => buildPdf(t, asign('c'), new Map([['c', sinVista]]), opts));
  ok(!rc.bytes && esMensajeClaro(rc.error, 'el PDF de la tarjeta "Tarjeta 123"', 'dañado'), `sin vista previa: no sale (${rc.error?.message})`);
}

console.log(`\nRESULTADO: ${pass} OK, ${fail} FALLAS`);
process.exit(fail ? 1 : 0);
