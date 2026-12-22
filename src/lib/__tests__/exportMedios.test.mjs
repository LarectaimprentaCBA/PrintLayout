// Hallazgos medios de la auditoría v0.1.242, grupo Exportar/imprimir:
//   M3.3  corte lineal + "Color hacia afuera": sale también con la página PDF en
//         VECTORES (antes solo en píxeles), igual que en pantalla;
//   M3.4  medidas mezcladas + "Rellenar": la foto girada 90° se recorta con las
//         caras GIRADAS (igual que la pantalla);
//   M3.7  imprimir "Actual" / un rango rasteriza SOLO esas hojas;
//   m3.11 el dorso derivado (espejado) conserva la forma de cada celda;
//   m3.12 exportar una hoja de UNA cara sin fondo no la toma como dorso.
// Correr: node src/lib/__tests__/exportMedios.test.mjs

import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import { createRequire } from 'node:module';
import { PDFDocument, PDFArray, decodePDFRawStream } from 'pdf-lib';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
register(pathToFileURL(path.join(AQUI, 'helpers', 'stubUrlImports.mjs')));

const { buildPdf, printLayoutPdf } = await import('../exportPdf.js');
const { crearExtractorPaginas, adjuntarPaginaPdf } = await import('../pdfPaginaSuelta.js');
const { usarPaginaPdf } = await import('../pdfCell.js');
const { rotatedCellFraming } = await import('../imageRotate.js');
const { coverCropRect } = await import('../faceDetection.js');
const { mirrorCellsForBack, cellPositions } = await import('../templates.js');
const { pagesToRender } = await import('../pdfPreview.js');

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

// PNG 1×1 rojo.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

async function contenido(bytes, pagina = 0) {
  const doc = await PDFDocument.load(bytes);
  const page = doc.getPages()[pagina];
  const c = page.node.Contents();
  const ss = c instanceof PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
  return ss.map((s) => Buffer.from(decodePDFRawStream(s).decode()).toString('latin1')).join('\n');
}

// Cuenta rellenos de un color (operador "r g b rg" con esos valores).
function rellenosDe(src, hex) {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  let n = 0;
  const re = /([\d.]+) ([\d.]+) ([\d.]+) rg\b/g;
  let m;
  while ((m = re.exec(src))) {
    if (near(Number(m[1]), v[0], 1e-4) && near(Number(m[2]), v[1], 1e-4) && near(Number(m[3]), v[2], 1e-4)) n++;
  }
  return n;
}

// ---------------------------------------------------------------------------
console.log('\n1) M3.3 Color hacia afuera con la página PDF en vectores');
// Página cuadrada de 100×100 pt → PDF de una página (vectores).
const fuente = await PDFDocument.create();
fuente.addPage([100, 100]).drawRectangle({ x: 10, y: 10, width: 80, height: 80 });
const b64 = await crearExtractorPaginas(await fuente.save())(1);
const imgV = adjuntarPaginaPdf({ id: 'v', dataUrl: PNG, width: 100, height: 100 }, b64);
const imgP = { id: 'p', dataUrl: PNG, width: 100, height: 100 };
ok(usarPaginaPdf(imgV) && !usarPaginaPdf(imgP), 'una imagen va en vectores y la otra en píxeles');

const COLOR = '#12ab34';
// Grilla 2×1 de 20×20 pegadas, corte lineal con 1,5 mm de color hacia afuera.
const grilla = (extra = {}) => ({
  name: 'prueba', pageWidthMm: 100, pageHeightMm: 100, singlePage: true,
  celdas: [{ id: 1, x: 30, y: 40, w: 20, h: 20 }, { id: 2, x: 50, y: 40, w: 20, h: 20 }],
  cutShape: 'rect', linearCut: true, linearBleedMm: 1.5,
  ...extra,
});
const opts = { face: 'front', embedBackground: false, layoutFitMode: 'contain' };
const conLinea = grilla({ cellBorderLineMm: 0.5, cellBorderColor: COLOR });
const srcV = await contenido(await buildPdf(conLinea, ['v', 'v'], new Map([['v', imgV]]), opts));
const srcP = await contenido(await buildPdf(conLinea, ['p', 'p'], new Map([['p', imgP]]), opts));
// 2 celdas en fila: cada una 3 lados (izq/der + arriba + abajo) + 2 esquinas = 5 franjas.
ok(rellenosDe(srcP, COLOR) === 10, `en píxeles: 10 franjas del color de la línea (${rellenosDe(srcP, COLOR)})`);
ok(rellenosDe(srcV, COLOR) === 10, `en vectores: las MISMAS 10 franjas (${rellenosDe(srcV, COLOR)}; antes 0)`);
ok(/EmbeddedPdfPage-\d+ Do/.test(srcV), 'la celda sigue saliendo en vectores');

// Sin línea de marco, la franja sale de la orilla de la vista previa (canvas,
// solo en el navegador). Acá en node no hay canvas: alcanza con ver que lo
// INTENTA para la celda en vectores (antes ni lo intentaba).
const avisos = [];
const warnViejo = console.warn;
console.warn = (...a) => { avisos.push(String(a[0])); };
await buildPdf(grilla(), ['v', 'v'], new Map([['v', imgV]]), opts);
const intentosV = avisos.filter((a) => a.includes('Extender color en el borde')).length;
avisos.length = 0;
// Cola de tarjetas (sin vista previa) y sin línea: no hay de dónde sacar el color.
const imgCola = { id: 'c', width: 100, height: 100, pdfPage: { bytes: Buffer.from(b64, 'base64') } };
await buildPdf(grilla(), ['c', 'c'], new Map([['c', imgCola]]), opts);
const intentosCola = avisos.filter((a) => a.includes('Extender color en el borde')).length;
console.warn = warnViejo;
ok(intentosV === 2, `vectores sin línea: arma la franja con la orilla de la vista previa (${intentosV} de 2 celdas)`);
ok(intentosCola === 0, 'cola de tarjetas sin vista previa ni línea: no se intenta (como en pantalla)');

// ---------------------------------------------------------------------------
console.log('\n2) M3.4 foto girada 90°: recorte con las caras giradas');
// Foto apaisada 400×200 con una cara a la DERECHA (x 300..340).
const foto = { id: 'f', width: 400, height: 200, faces: [{ x: 300, y: 80, width: 40, height: 40 }], focalPoint: { x: 0.1, y: 0.5 } };
// La girada 90° horario mide 200×400 (en este caso en píxeles iguales).
const girada = { ...foto, width: 200, height: 400, ...rotatedCellFraming(foto, 200, 400) };
const cara = girada.faces[0];
ok(near(cara.x, 200 - (80 + 40)) && near(cara.y, 300) && near(cara.width, 40) && near(cara.height, 40),
  `la cara gira con la foto (${cara.x},${cara.y} ${cara.width}×${cara.height})`);
ok(girada.focalPoint === null, 'el reencuadre manual no se usa en el casillero girado (tampoco en pantalla)');
// Casillero vertical 30×40 mm: la pantalla muestra la foto SIN girar en una caja
// cruzada (40×30) con object-position, y la gira con CSS. El recorte de la
// impresión (sobre la girada) tiene que ser ese mismo recorte, girado.
const enPantalla = coverCropRect({ ...foto, focalPoint: null }, 40, 30); // en la foto sin girar
const impreso = coverCropRect(girada, 30, 40); // en la girada
// Girar 90° horario el rect de pantalla: x' = H - (y + h), y' = x.
const esperado = { x: 200 - (enPantalla.y + enPantalla.h), y: enPantalla.x, w: enPantalla.h, h: enPantalla.w };
ok(near(impreso.x, esperado.x) && near(impreso.y, esperado.y) && near(impreso.w, esperado.w) && near(impreso.h, esperado.h),
  `impreso = pantalla girada (${JSON.stringify(impreso)})`);
const tieneCara = (r) => r.y <= 300 && r.y + r.h >= 340;
ok(tieneCara(impreso), `el recorte incluye la cara (y ${impreso.y.toFixed(1)}..${(impreso.y + impreso.h).toFixed(1)}, cara 300..340)`);
const viejo = coverCropRect({ ...foto, width: 200, height: 400, focalPoint: null }, 30, 40); // caras sin girar
ok(!tieneCara(viejo), `antes (caras sin girar) la dejaba afuera (y ${viejo.y.toFixed(1)}..${(viejo.y + viejo.h).toFixed(1)})`);
const escalada = rotatedCellFraming(foto, 100, 200); // girada a la mitad de píxeles
ok(near(escalada.faces[0].x, 40) && near(escalada.faces[0].y, 150) && near(escalada.faces[0].width, 20),
  'si la girada tiene otra cantidad de píxeles, las caras se llevan a esa medida');
ok(rotatedCellFraming({ id: 'x', width: 10, height: 20 }, 20, 10).faces.length === 0, 'sin caras: nada que girar');

// ---------------------------------------------------------------------------
console.log('\n3) m3.11 dorso derivado con la forma de cada celda');
const cels = [{ id: 1, x: 10, y: 10, w: 30, h: 30, shape: 'circle' }, { id: 2, x: 50, y: 10, w: 30, h: 40 }];
const dorso = mirrorCellsForBack(cels, 100, 100, 'x');
ok(dorso[0].shape === 'circle' && dorso[1].shape === undefined, 'el círculo sigue siendo círculo en el dorso; el rectángulo no gana forma');
ok(near(dorso[0].x, 60) && near(dorso[1].x, 20), 'y el espejado sigue igual');
const df = { name: 'df', pageWidthMm: 100, pageHeightMm: 100, singlePage: true, doubleSided: true, backMirror: 'x', celdas: cels, cutShape: 'rect' };
ok(cellPositions(df, 'back')[0].shape === 'circle', 'cellPositions del dorso (pantalla y PDF) trae la forma');
// La línea de marco del dorso sigue la forma: círculo = curvas (operador "c").
const dfLinea = { ...df, cellBorderLineMm: 0.5, cellBorderColor: COLOR };
const srcDorso = await contenido(await buildPdf(dfLinea, ['p', null], new Map([['p', imgP]]), { face: 'back', embedBackground: false, layoutFitMode: 'contain' }));
ok(/ c\n/.test(srcDorso), 'la línea de marco del círculo en el dorso es redonda (curvas)');

// ---------------------------------------------------------------------------
console.log('\n4) m3.12 hoja de una cara exportada sin fondo = frente');
// Plantilla de UNA cara que trae celdas de dorso guardadas (no se usan).
const una = { name: 'una', pageWidthMm: 100, pageHeightMm: 100, singlePage: true, doubleSided: false,
  celdas: [{ id: 1, x: 10, y: 10, w: 20, h: 20 }], celdasDorso: [{ id: 1, x: 60, y: 60, w: 20, h: 20 }] };
// Como "Exportar PDF" (sin face, embedBackground false).
const srcUna = await contenido(await buildPdf(una, ['p'], new Map([['p', imgP]]), { embedBackground: false, layoutFitMode: 'contain' }));
const MM = 72 / 25.4;
const m = /1 0 0 1 ([\d.]+) ([\d.]+) cm/.exec(srcUna);
ok(m && near(Number(m[1]), 10 * MM, 0.01), `la foto va en la celda del FRENTE (x=${m && Number(m[1]).toFixed(2)} pt; frente ${(10 * MM).toFixed(2)})`);
// Doble faz sin face y sin fondo sigue siendo el dorso, como antes.
const dfSin = await contenido(await buildPdf({ ...df, celdas: [{ id: 1, x: 10, y: 10, w: 20, h: 20 }] }, ['p'], new Map([['p', imgP]]), { embedBackground: false, layoutFitMode: 'contain' }));
const m2 = /1 0 0 1 ([\d.]+) ([\d.]+) cm/.exec(dfSin);
ok(m2 && near(Number(m2[1]), 70 * MM, 0.01), `doble faz sin cara: sigue siendo el dorso espejado (x=${m2 && Number(m2[1]).toFixed(2)} pt)`);

// ---------------------------------------------------------------------------
console.log('\n5) M3.7 imprimir "Actual": se rasteriza solo esa hoja');
ok(JSON.stringify(pagesToRender(null, 3)) === '[1,2,3]', 'sin elegir: todas');
ok(JSON.stringify(pagesToRender([1], 3)) === '[2]', '"Actual" = la hoja 2: solo esa');
ok(JSON.stringify(pagesToRender([2, 0, 9, -1, 1.5], 3)) === '[3,1]', 'en el orden pedido, sin las que no existen');
ok(pagesToRender([7], 3).length === 0, 'ninguna válida: nada');

// De punta a punta con pdf.js de verdad: se cuenta cuántas hojas se dibujan.
{
  const require = createRequire(import.meta.url);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href;
  let lienzos = 0;
  // Lienzo de mentira: cualquier método del contexto es un no-op.
  const ctxFalso = (lz) => new Proxy({ canvas: lz }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'getImageData') return (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h) * 4) });
      if (k === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse() { return this; }, invertSelf() { return this; } });
      if (k === 'measureText') return () => ({ width: 0 });
      if (k === 'createImageData') return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  const lienzo = () => {
    lienzos++;
    const c = { width: 0, height: 0, toDataURL: () => `data:image/png;base64,HOJA${lienzos}` };
    const ctx = ctxFalso(c);
    c.getContext = () => ctx;
    return c;
  };
  globalThis.document = { createElement: () => lienzo() };
  let enviadas = null;
  let pedido = null;
  globalThis.window = { requestAnimationFrame: (f) => setTimeout(f, 0), cancelAnimationFrame: (h) => clearTimeout(h), printlayout: { pdf: { print: async (o) => { enviadas = o.images; pedido = o; return { ok: true }; } } } };
  // Grilla de 3 hojas (3 celdas de 1 por hoja).
  const tres = { name: 'tres', pageWidthMm: 50, pageHeightMm: 50, singlePage: true, celdas: [{ id: 1, x: 5, y: 5, w: 10, h: 10 }] };
  const asign = [null, null, null]; // hojas vacías: alcanza para contar cuántas se dibujan
  let r;
  try {
    r = await printLayoutPdf(tres, asign, new Map([['p', imgP]]), { ...opts, pages: [1], printDpi: 10 });
  } catch (err) {
    r = { ok: false, error: err.message };
  }
  ok(r && r.ok, `se imprime (${r && (r.error || 'ok')})`);
  ok(lienzos === 1 && enviadas && enviadas.length === 1, `"Actual": se dibujó 1 hoja de 3 (antes 3) y se manda 1 (dibujadas ${lienzos}, mandadas ${enviadas && enviadas.length})`);
  lienzos = 0;
  await printLayoutPdf(tres, asign, new Map([['p', imgP]]), { ...opts, printDpi: 10 });
  ok(lienzos === 3 && enviadas.length === 3, `"Todas": las 3 (${lienzos})`);
  const malo = await printLayoutPdf(tres, asign, new Map([['p', imgP]]), { ...opts, pages: [8], printDpi: 10 });
  ok(malo && malo.ok === false && /válidas/.test(malo.error), 'hoja que no existe: el mismo aviso de siempre');
  // Ajuste de tamaño (%): agranda el DIBUJO, pero la hoja real viaja aparte y sin
  // agrandar, para que el helper pida el papel del driver (A4, SRA3...) y no uno
  // a medida (auditoría m3.8 / M8.6).
  await printLayoutPdf(tres, asign, new Map([['p', imgP]]), { ...opts, pages: [0], printDpi: 10, printScale: 1.004 });
  ok(Math.abs(pedido.pageWidthMm - 50.2) < 1e-9 && Math.abs(pedido.pageHeightMm - 50.2) < 1e-9, `dibujo con el ajuste: ${pedido.pageWidthMm}x${pedido.pageHeightMm}`);
  ok(pedido.paperWidthMm === 50 && pedido.paperHeightMm === 50, `hoja real sin el ajuste: ${pedido.paperWidthMm}x${pedido.paperHeightMm}`);
  await printLayoutPdf(tres, asign, new Map([['p', imgP]]), { ...opts, pages: [0], printDpi: 10, printScale: 1.004, paperWidthMm: 210, paperHeightMm: 297 });
  ok(pedido.paperWidthMm === 210 && pedido.paperHeightMm === 297 && Math.abs(pedido.pageWidthMm - 210.84) < 1e-9, `"Tamaño de hoja": la hoja real es la elegida (${pedido.paperWidthMm}x${pedido.paperHeightMm}, dibujo ${pedido.pageWidthMm})`);
  delete globalThis.document;
  delete globalThis.window;
}

console.log(`\nRESULTADO: ${pass} OK, ${fail} FALLAS`);
process.exit(fail ? 1 : 0);
