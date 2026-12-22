// PDF armado → piezas sueltas en la hoja en blanco: las cuentas (pdfPieces.js).
// node src/lib/__tests__/pdfPieces.test.mjs
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { piecesWorthAsking, placePieces, wholePages, pieceRegion, pieceName } from '../pdfPieces.js';

let fallas = 0;
let bien = 0;
const ok = (c, m) => { if (c) bien++; else { fallas++; console.error('FALLA:', m); } };
const cerca = (a, b, t = 0.01) => Math.abs(a - b) <= t;

const pieza = (x, y, w, h, W, H) => ({ x: x / W, y: y / H, w: w / W, h: h / H, mm: { x, y, w, h } });
const A4 = { w: 210, h: 297 };
const corel = {
  pageIndex: 1, widthMm: 210, heightMm: 297,
  pieces: [[12, 20], [108, 20], [12, 90], [108, 90]].map(([x, y]) => pieza(x, y, 90, 55, 210, 297)),
};

// 1. ¿Se pregunta?
ok(piecesWorthAsking([]) === null, 'sin páginas no se pregunta');
ok(piecesWorthAsking(null) === null, 'sin datos no se pregunta');
ok(piecesWorthAsking([{ pageIndex: 1, widthMm: 210, heightMm: 297, pieces: [pieza(0, 0, 210, 297, 210, 297)] }]) === null,
  'una sola pieza (un póster) no se pregunta: separar no cambia nada');
ok(piecesWorthAsking([{ pageIndex: 1, widthMm: 210, heightMm: 297, pieces: [] }]) === null, 'página vacía no se pregunta');
const v = piecesWorthAsking([corel, { pageIndex: 2, widthMm: 210, heightMm: 297, pieces: [] }]);
ok(v && v.total === 4 && v.paginas.length === 1 && v.paginas[0].pageIndex === 1, 'hoja de Corel con 4 tarjetas: se pregunta por 4 (la página vacía no cuenta)');
ok(piecesWorthAsking([{ ...corel, pieces: [corel.pieces[0], { x: 0.1, y: 0.1, w: 0, h: 0.1, mm: { x: 1, y: 1, w: 0, h: 5 } }] }]) === null,
  'piezas sin medida no se aceptan');
const v2 = piecesWorthAsking([corel, { pageIndex: 2, widthMm: 210, heightMm: 297, pieces: [pieza(10, 10, 100, 60, 210, 297)] }, { pageIndex: 3, unread: true, pieces: [] }]);
ok(v2 && v2.total === 5 && v2.paginas.map((p) => p.pageIndex).join() === '1,2',
  'al separar, una página con UNA sola pieza también trae esa pieza (no la página entera)');
ok(piecesWorthAsking([{ ...corel, unread: true }]) === null, 'una página que no se pudo mirar no cuenta');

// 2. Dónde caen: misma hoja = lugar exacto.
const exacto = placePieces(A4, [corel]);
ok(exacto.length === 4, '4 lugares');
ok(exacto.every((l, i) => cerca(l.x, corel.pieces[i].mm.x) && cerca(l.y, corel.pieces[i].mm.y) && l.w === 90 && l.h === 55),
  'hoja del mismo tamaño que el PDF: cada tarjeta en su lugar exacto y a su medida');
ok(placePieces({ w: 210.3, h: 296.8 }, [corel]).every((l, i) => cerca(l.x, corel.pieces[i].mm.x)), 'medio milímetro de diferencia cuenta como la misma hoja');

// Hoja distinta: el grupo queda centrado, sin cambiar las distancias.
const sra3 = { pageIndex: 1, widthMm: 320, heightMm: 450, pieces: [] };
for (let f = 0; f < 5; f++) for (let c = 0; c < 2; c++) sra3.pieces.push(pieza(75 + c * 85, 50 + f * 55, 85, 55, 320, 450));
const cent = placePieces(A4, [sra3]);
const x0 = Math.min(...cent.map((l) => l.x)); const x1 = Math.max(...cent.map((l) => l.x + l.w));
const y0 = Math.min(...cent.map((l) => l.y)); const y1 = Math.max(...cent.map((l) => l.y + l.h));
ok(cerca(x0, A4.w - x1) && cerca(y0, A4.h - y1), 'PDF SRA3 en hoja A4: el bloque de tarjetas queda centrado');
ok(cerca(cent[1].x - cent[0].x, 85) && cerca(cent[2].y - cent[0].y, 55), 'y las tarjetas siguen pegadas como estaban');
ok(cent.every((l) => l.w === 85 && l.h === 55), 'a su medida real (no se achican)');

// Varias páginas: cada una un poco corrida.
const dos = placePieces(A4, [corel, { ...corel, pageIndex: 2 }]);
ok(dos.length === 8 && dos.slice(0, 4).every((l) => l.pageIndex === 1) && dos.slice(4).every((l) => l.pageIndex === 2), 'dos páginas: en orden, página por página');
ok(cerca(dos[4].x - dos[0].x, 6) && cerca(dos[4].y - dos[0].y, 6), 'la 2da página va corrida 6 mm para no quedar justo encima');
ok(dos.every((l, k) => l.index === k % 4), 'cada lugar dice qué pieza es');

// 3. Páginas que entran enteras.
const leidas = [{ pageIndex: 1, pieces: [1, 2] }, { pageIndex: 2, pieces: [] }, { pageIndex: 3, pieces: [1] }, { pageIndex: 4, unread: true, pieces: [] }];
ok(JSON.stringify(wholePages(5, leidas)) === '[4,5]',
  'entran enteras solo la que no se pudo mirar (4) y las que el lector no llegó a ver (5); el dorso liso (2) no entra');
ok(wholePages(1, [{ pageIndex: 1 }]).length === 0, 'una página separada: no queda ninguna entera');
ok(wholePages(undefined, []).length === 0, 'sin cantidad de páginas: ninguna');

// 4. Región y nombre.
const r = pieceRegion({ x: 0.9, y: -0.01, w: 0.2, h: 0.5 });
ok(cerca(r.x, 0.9) && r.y === 0 && cerca(r.w, 0.1) && r.h === 0.5, 'la región no se sale de la página');
ok(pieceName('tarjetas', 1, 2, false) === 'tarjetas #3' && pieceName('t', 2, 0, true) === 't p2 #1', 'nombres "archivo #n" (con página si hay varias)');

// 5. El cableado: la app pregunta y las piezas caen en su lugar.
const aqui = path.dirname(fileURLToPath(import.meta.url));
const app = fs.readFileSync(path.join(aqui, '..', '..', 'App.jsx'), 'utf8');
const hoja = fs.readFileSync(path.join(aqui, '..', '..', 'components', 'FreeSheet.jsx'), 'utf8');
const main = fs.readFileSync(path.join(aqui, '..', '..', '..', 'electron', 'main.cjs'), 'utf8');
ok(/splitPieces\(bytes\)/.test(app) && /piecesWorthAsking\(res\.pages\)/.test(app), 'al soltar un PDF en la hoja se buscan sus piezas');
ok(/value: 'separar'/.test(app) && /value: 'entera'/.test(app) && /cancelLabel="No traer"/.test(app), 'pregunta: separadas / página entera / no traer');
ok(/wholePages\(piezas\.pageCount, piezas\.leidas\)/.test(app), 'las páginas que no se pudieron mirar entran enteras');
ok(/nuevas\.lugares\(hoja\.paper\)/.test(hoja), 'la hoja pone cada pieza en su lugar');
ok(/'pdf:split-pieces'/.test(main) && /split_pdf_pieces\.py/.test(main), 'el lector de piezas está conectado');

console.log(`pdfPieces: ${bien} OK, ${fallas} fallas`);
process.exit(fallas ? 1 : 0);
