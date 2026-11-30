// PNG de impresión con el color del borde por debajo de lo transparente.
// Corre con: npm run test:png-impresion
import zlib from 'node:zlib';
import { PDFDocument } from 'pdf-lib';
import { fillColorUnderAlpha, encodePngRgba } from '../pngEncode.js';

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
const px = (d, W, x, y) => { const i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; };

// Cuadrado blanco opaco (x,y de 10 a 19) sobre transparente con color NEGRO
// escondido, como sale de un canvas. Un píxel del borde va a medio transparente.
function cuadrado() {
  const W = 30, H = 30;
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 10; y < 20; y++) for (let x = 10; x < 20; x++) {
    const i = (y * W + x) * 4; d[i] = 250; d[i + 1] = 240; d[i + 2] = 230; d[i + 3] = 255;
  }
  const m = (15 * W + 20) * 4; d[m] = 9; d[m + 1] = 9; d[m + 2] = 9; d[m + 3] = 120; // filo a medias
  return { d, W, H };
}

console.log('\n1) Color por debajo de lo transparente');
{
  const { d, W, H } = cuadrado();
  const antes = new Uint8ClampedArray(d);
  fillColorUnderAlpha(d, W, H, 3);
  let alfaCambio = 0, opacoCambio = 0;
  for (let i = 0; i < W * H; i++) {
    if (d[i * 4 + 3] !== antes[i * 4 + 3]) alfaCambio++;
    if (antes[i * 4 + 3] === 255) for (let c = 0; c < 3; c++) if (d[i * 4 + c] !== antes[i * 4 + c]) opacoCambio++;
  }
  check('la transparencia no cambia en ningún píxel', alfaCambio === 0, String(alfaCambio));
  check('el dibujo (lo opaco) no cambia', opacoCambio === 0, String(opacoCambio));
  check('pegado al borde: toma el color del dibujo', px(d, W, 9, 15).join() === '250,240,230,0', px(d, W, 9, 15).join());
  check('a 3 píxeles: también', px(d, W, 7, 15).join() === '250,240,230,0' && px(d, W, 15, 22).join() === '250,240,230,0');
  check('en diagonal a la esquina: también', px(d, W, 9, 9).join() === '250,240,230,0', px(d, W, 9, 9).join());
  check('a 4 píxeles o más: queda como estaba', px(d, W, 6, 15).join() === '0,0,0,0' && px(d, W, 15, 24).join() === '0,0,0,0');
  check('el filo a medio transparente toma el color del dibujo y conserva su transparencia',
    px(d, W, 20, 15).join() === '250,240,230,120', px(d, W, 20, 15).join());
  const una = cuadrado(); fillColorUnderAlpha(una.d, una.W, una.H, 1);
  check('con 1 vuelta avanza solo 1 píxel', px(una.d, una.W, 9, 15)[0] === 250 && px(una.d, una.W, 8, 15)[0] === 0);
  const vacia = new Uint8ClampedArray(10 * 10 * 4);
  fillColorUnderAlpha(vacia, 10, 10, 3);
  check('imagen toda transparente: no hace nada (ni falla)', vacia.every((v) => v === 0));
}

console.log('\n2) El PNG');
{
  const { d, W, H } = cuadrado();
  fillColorUnderAlpha(d, W, H, 3);
  const png = await encodePngRgba(d, W, H);
  check('empieza como un PNG', [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => png[i] === v));
  // Recorrer los trozos y verificar cada suma de control.
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let pos = 8; const trozos = {}; let sumasOk = true;
  while (pos < png.length) {
    const len = dv.getUint32(pos);
    const tipo = String.fromCharCode(...png.subarray(pos + 4, pos + 8));
    trozos[tipo] = png.subarray(pos + 8, pos + 8 + len);
    if (typeof zlib.crc32 === 'function') {
      if ((zlib.crc32(png.subarray(pos + 4, pos + 8 + len)) >>> 0) !== dv.getUint32(pos + 8 + len)) sumasOk = false;
    }
    pos += 12 + len;
  }
  check('tiene cabecera, datos y final', !!trozos.IHDR && !!trozos.IDAT && 'IEND' in trozos, Object.keys(trozos).join());
  check('las sumas de control están bien', sumasOk);
  const ih = new DataView(trozos.IHDR.buffer, trozos.IHDR.byteOffset, 13);
  check('medidas y formato (8 bits con transparencia)', ih.getUint32(0) === W && ih.getUint32(4) === H && trozos.IHDR[8] === 8 && trozos.IHDR[9] === 6);
  // Descomprimir y deshacer el filtro: tienen que volver los MISMOS datos,
  // incluido el color de los píxeles transparentes.
  const crudo = zlib.inflateSync(Buffer.from(trozos.IDAT));
  const fila = W * 4; let distintos = 0;
  for (let y = 0; y < H; y++) {
    const o = y * (fila + 1);
    const tipo = crudo[o];
    const r = new Uint8Array(fila);
    for (let x = 0; x < fila; x++) r[x] = (crudo[o + 1 + x] + (tipo === 1 && x >= 4 ? r[x - 4] : 0)) & 0xff;
    for (let x = 0; x < fila; x++) if (r[x] !== d[y * fila + x]) distintos++;
  }
  check('al abrirlo vuelven exactamente los mismos píxeles', distintos === 0, String(distintos));
  const doc = await PDFDocument.create();
  const emb = await doc.embedPng(png);
  check('pdf-lib lo acepta para el PDF', emb.width === W && emb.height === H);
}

console.log(`\nRESULTADO: ${pass} OK, ${fail} FALLAS`);
process.exitCode = fail ? 1 : 0;
