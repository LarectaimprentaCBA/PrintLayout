// PDF importado A MANO → la celda sale en VECTORES (como la cola de tarjetas),
// mientras la imagen siga siendo esa página tal cual.
//   - página suelta: un PDF de una página, recortado al CropBox (lo que muestra
//     la vista previa); una página girada queda en píxeles;
//   - regla usarPaginaPdf: huella, edición, "Rellenar" con foco corrido,
//     sangrado de color;
//   - la hoja exportada lleva la página incrustada (vectores) y no la foto.
// Correr: npm run test:pdf-vectores

import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, degrees, PDFArray, decodePDFRawStream } from 'pdf-lib';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
register(pathToFileURL(path.join(AQUI, 'helpers', 'stubUrlImports.mjs')));

const { crearExtractorPaginas, adjuntarPaginaPdf } = await import('../pdfPaginaSuelta.js');
const { usarPaginaPdf, esPaginaImportada } = await import('../pdfCell.js');
const { huella } = await import('../pdfRegion.js');
const { buildPdf } = await import('../exportPdf.js');
const { tarjetasWebTemplate } = await import('../../tarjetas/planchaTarjetas.js');

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };

// PNG de 1×1 (rojo y negro): dos "vistas previas" distintas.
const PNG_A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
const PNG_B = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

// PDF de prueba: 1) normal, 2) con CropBox más chico que el MediaBox, 3) girada.
async function pdfDePrueba() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage([100, 150]);
  p1.drawText('HOLA', { x: 10, y: 70, size: 20, font });
  const p2 = doc.addPage([300, 300]);
  p2.setCropBox(50, 50, 100, 150);
  p2.drawText('CROP', { x: 60, y: 100, size: 20, font });
  const p3 = doc.addPage([100, 150]);
  p3.setRotation(degrees(90));
  return doc.save();
}

console.log('\n1) Página suelta');
const fuente = await pdfDePrueba();
const sacar = crearExtractorPaginas(fuente);
const b1 = await sacar(1);
const d1 = b1 && await PDFDocument.load(Buffer.from(b1, 'base64'));
ok(d1 && d1.getPageCount() === 1 && Math.round(d1.getPage(0).getWidth()) === 100 && Math.round(d1.getPage(0).getHeight()) === 150, 'página 1: un PDF de UNA página, misma medida');
const b2 = await sacar(2);
const d2 = b2 && await PDFDocument.load(Buffer.from(b2, 'base64'));
const mb2 = d2 && d2.getPage(0).getMediaBox();
ok(mb2 && mb2.x === 50 && mb2.y === 50 && mb2.width === 100 && mb2.height === 150, `página con CropBox: queda recortada a lo que muestra la vista previa (${mb2 && `${mb2.x},${mb2.y} ${mb2.width}×${mb2.height}`})`);
ok((await sacar(3)) === null, 'página girada (/Rotate): queda en píxeles (pdf-lib no aplica el giro)');
ok((await sacar(9)) === null, 'página que no existe: nada');
const roto = crearExtractorPaginas(new Uint8Array([1, 2, 3, 4]));
ok((await roto(1)) === null && (await roto(2)) === null, 'PDF que no se puede abrir: en píxeles, sin romper la importación');

console.log('\n2) Imagen con su página en vectores');
const imgA = adjuntarPaginaPdf({ id: 'a', dataUrl: PNG_A, width: 100, height: 150 }, b1);
ok(imgA.pdfPage && imgA.pdfPage.base64 === b1 && imgA.pdfPage.huella === huella(PNG_A) && imgA.pdfPage.pageIndex === 0, 'se anota la página y la huella de la vista previa');
ok(adjuntarPaginaPdf({ id: 'z', dataUrl: PNG_A }, null).pdfPage === undefined, 'sin página (girada / rota): la imagen queda como siempre');

console.log('\n3) ¿Cuándo sale en vectores?');
ok(usarPaginaPdf(imgA), 'importada y sin tocar: vectores');
ok(esPaginaImportada(imgA) && !esPaginaImportada({ pdfPage: { bytes: new Uint8Array([1]) } }), 'se distingue la importada de la de la cola de tarjetas');
ok(usarPaginaPdf({ pdfPage: { bytes: new Uint8Array([1]) } }), 'cola de tarjetas (sin huella): siempre vectores');
ok(!usarPaginaPdf({ ...imgA, dataUrl: PNG_B }), 'editada (otra vista previa): píxeles');
ok(!usarPaginaPdf(imgA, { conSangradoColor: true }), 'con sangrado de color en la celda: píxeles');
ok(usarPaginaPdf(imgA, { fitMode: 'cover' }), '"Rellenar" centrado: vectores');
ok(!usarPaginaPdf({ ...imgA, focalPoint: { x: 0.2, y: 0.5 } }, { fitMode: 'cover' }), '"Rellenar" con la imagen corrida: píxeles (el vector se recorta al centro)');
ok(usarPaginaPdf({ ...imgA, focalPoint: { x: 0.5, y: 0.5 } }, { fitMode: 'cover' }), '"Rellenar" con el foco al centro: vectores');
ok(!usarPaginaPdf({ ...imgA, faces: [{ x: 0, y: 0, width: 1, height: 1 }] }, { fitMode: 'cover' }), '"Rellenar" con caras detectadas: píxeles');
ok(usarPaginaPdf({ ...imgA, faces: [{ x: 0, y: 0, width: 1, height: 1 }] }, { fitMode: 'contain' }), '"Enteras" con caras: vectores (entra entera igual)');
ok(!usarPaginaPdf({ dataUrl: PNG_A }), 'imagen común: píxeles');

console.log('\n4) La hoja exportada');
async function dibujosDeLaHoja(bytes) {
  const doc = await PDFDocument.load(bytes);
  const page = doc.getPages()[0];
  const c = page.node.Contents();
  const ss = c instanceof PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
  const src = ss.map((s) => Buffer.from(decodePDFRawStream(s).decode()).toString('latin1')).join('\n');
  return {
    vectores: (src.match(/\/EmbeddedPdfPage-\d+ Do/g) || []).length,
    fotos: (src.match(/\/Image-\d+-\d+ Do|\/Image-\d+ Do/g) || []).length,
  };
}
const t = tarjetasWebTemplate();
const asign = (ids) => Array.from({ length: t.celdas.length }, (_, i) => ids[i] ?? null);
const imgEditada = { ...imgA, id: 'b', dataUrl: PNG_B };
const hojaV = await buildPdf(t, asign(['a']), new Map([['a', imgA]]), { face: 'front', embedBackground: false, layoutFitMode: 'contain' });
const dV = await dibujosDeLaHoja(hojaV);
ok(dV.vectores === 1 && dV.fotos === 0, `PDF importado sin tocar: la celda lleva la PÁGINA (vectores ${dV.vectores}, fotos ${dV.fotos})`);
const hojaP = await buildPdf(t, asign(['b']), new Map([['b', imgEditada]]), { face: 'front', embedBackground: false, layoutFitMode: 'contain' });
const dP = await dibujosDeLaHoja(hojaP);
ok(dP.vectores === 0 && dP.fotos === 1, `editado: la celda lleva la foto, como antes (vectores ${dP.vectores}, fotos ${dP.fotos})`);
const hojaM = await buildPdf(t, asign(['a', 'b', 'a']), new Map([['a', imgA], ['b', imgEditada]]), { face: 'front', embedBackground: false, layoutFitMode: 'contain' });
const dM = await dibujosDeLaHoja(hojaM);
ok(dM.vectores === 2 && dM.fotos === 1, `mezclados en la misma hoja (vectores ${dM.vectores}, fotos ${dM.fotos})`);
const txtV = Buffer.from(hojaV).toString('latin1');
const txtP = Buffer.from(hojaP).toString('latin1');
ok(/Helvetica/.test(txtV) && !/Helvetica/.test(txtP), 'la letra de la página viaja con el PDF (vector, no foto); la hoja con foto no la tiene'); 

console.log('\n5) La importación lo usa');
const imgSrc = fs.readFileSync(path.join(AQUI, '..', 'images.js'), 'utf8');
ok((imgSrc.match(/adjuntarPaginaPdf\(/g) || []).length === 2, 'importar un PDF (una página o todas) anota la página en vectores');

console.log(`\nRESULTADO: ${pass} OK, ${fail} FALLAS`);
process.exit(fail ? 1 : 0);
