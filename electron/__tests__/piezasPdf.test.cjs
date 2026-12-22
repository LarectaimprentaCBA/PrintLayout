// Lector de PIEZAS de un PDF armado (python/split_pdf_pieces.py) con PDFs de
// prueba hechos de cero (fixtures/make_piezas_pdfs.py): Corel con PowerClip,
// tarjetas pegadas, recuadro blanco más chico que la hoja, Canva con fondo de
// color, póster, página girada, vacía y de dos páginas.
// node electron/__tests__/piezasPdf.test.cjs
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const REPO = path.join(__dirname, '..', '..');
const embebido = path.join(REPO, 'python-runtime', 'python.exe');
const PY = fs.existsSync(embebido) ? embebido : 'python';
const SCRIPT = path.join(REPO, 'python', 'split_pdf_pieces.py');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'piezas-pdf-'));

let fallas = 0;
let bien = 0;
const ok = (c, m) => { if (c) bien++; else { fallas++; console.error('FALLA:', m); } };

try {
  const hecho = spawnSync(PY, [path.join(__dirname, 'fixtures', 'make_piezas_pdfs.py'), DIR], { encoding: 'utf8' });
  if (hecho.status !== 0) throw new Error(`no se pudieron armar los PDF de prueba: ${hecho.stderr}`);

  const leer = (nombre) => {
    const t = Date.now();
    const r = spawnSync(PY, [SCRIPT, path.join(DIR, nombre)], { encoding: 'utf8' });
    const ms = Date.now() - t;
    const d = JSON.parse(r.stdout.trim());
    if (!d.ok) throw new Error(`${nombre}: ${d.error}\n${d.trace || ''}`);
    return { ...d, ms };
  };
  // [x, y, w, h] en mm, redondeado a 0,1.
  const mm = (pg) => pg.pieces.map((p) => [p.mm.x, p.mm.y, p.mm.w, p.mm.h].map((v) => Math.round(v * 10) / 10));
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // A. Corel: 4 tarjetas 90x55 con la foto en PowerClip (más grande que la
  // tarjeta), texto encima, leyenda abajo, marcas de corte afuera.
  const a = leer('a_corel.pdf');
  ok(igual(mm(a.pages[0]), [[12, 20, 90, 55], [108, 20, 90, 55], [12, 90, 90, 55], [108, 90, 90, 55]]),
    `Corel: 4 tarjetas exactas 90x55, la foto recortada no se mete en la vecina y las marcas no cuentan → ${JSON.stringify(mm(a.pages[0]))}`);
  ok(a.pageCount === 1 && a.pages[0].widthMm === 210 && a.pages[0].heightMm === 297, 'Corel: medida de la página');
  const p0 = a.pages[0].pieces[0];
  ok(Math.abs(p0.x - 12 / 210) < 1e-4 && Math.abs(p0.w - 90 / 210) < 1e-4, 'las fracciones coinciden con los mm');

  // B. Pegadas borde con borde: siguen siendo 10.
  const b = leer('b_pegadas.pdf');
  ok(b.pages[0].pieces.length === 10 && mm(b.pages[0]).every((r) => r[2] === 85 && r[3] === 55),
    `tarjetas pegadas sin separación: 10 de 85x55 → ${JSON.stringify(mm(b.pages[0]))}`);
  ok(igual(mm(b.pages[0]).slice(0, 3), [[75, 50, 85, 55], [160, 50, 85, 55], [75, 105, 85, 55]]), 'en orden de lectura: por filas, de izquierda a derecha');

  // C. Recuadro blanco (con borde) más chico que la hoja: se saca y quedan las 4.
  const c = leer('c_recuadro.pdf');
  ok(igual(mm(c.pages[0]), [[65, 90, 90, 55], [165, 90, 90, 55], [65, 160, 90, 55], [165, 160, 90, 55]]),
    `recuadro blanco más chico que la hoja: no las junta → ${JSON.stringify(mm(c.pages[0]))}`);

  // D. Canva: fondo de color en toda la página, tarjetas con forma + foto en círculo + texto.
  const d = leer('d_canva.pdf');
  ok(igual(mm(d.pages[0]), [[10, 10, 90, 120], [110, 10, 90, 120], [10, 160, 90, 120], [110, 160, 90, 120]]),
    `Canva: cada tarjeta entera (con su texto y su foto) → ${JSON.stringify(mm(d.pages[0]))}`);

  // E. Póster: una sola pieza (no hay nada que separar).
  const e = leer('e_poster.pdf');
  ok(e.pages[0].pieces.length === 1, `póster: una sola pieza → ${e.pages[0].pieces.length}`);

  // F. Página girada: en la página tal como se ve (apaisada).
  const f = leer('f_girada.pdf');
  ok(f.pages[0].widthMm === 297 && f.pages[0].heightMm === 210, 'girada: la página se mide como se ve');
  ok(igual(mm(f.pages[0]), [[97, 20, 50, 80], [217, 20, 50, 80]]), `girada: las piezas también → ${JSON.stringify(mm(f.pages[0]))}`);

  // G. Vacía.
  ok(leer('g_vacia.pdf').pages[0].pieces.length === 0, 'página vacía: ninguna pieza');

  // H. Dos páginas.
  const h = leer('h_dos_paginas.pdf');
  ok(h.pageCount === 2 && h.pages[0].pieces.length === 2 && h.pages[1].pieces.length === 3, 'dos páginas: 2 y 3 piezas');

  // I. Marcas en L dibujadas todas juntas (una sola forma, como Corel) + tarjetas
  // con un marco fino alrededor de la foto.
  const i = leer('i_marcas_y_marco.pdf');
  ok(igual(mm(i.pages[0]).map((r) => r.map((v) => Math.round(v))), [[30, 40, 100, 60], [30, 120, 100, 60]]),
    `las marcas en L juntas no cuentan y el marco queda con su tarjeta → ${JSON.stringify(mm(i.pages[0]))}`);

  // Rápido: menos de 3 s cada uno (en la práctica ~0,25 s).
  const lentos = [a, b, c, d, e, f, h].filter((x) => x.ms > 3000);
  ok(!lentos.length, `rápido (${[a, b, c, d, e, f, h].map((x) => x.ms).join(' / ')} ms)`);

  // Un archivo que no es PDF: error prolijo, no se cae.
  fs.writeFileSync(path.join(DIR, 'roto.pdf'), 'esto no es un pdf');
  const roto = spawnSync(PY, [SCRIPT, path.join(DIR, 'roto.pdf')], { encoding: 'utf8' });
  const jr = JSON.parse(roto.stdout.trim());
  ok(jr.ok === false && /abrir/i.test(jr.error), 'PDF roto: avisa que no se pudo abrir');
} catch (err) {
  fallas++;
  console.error('FALLA:', err.message);
} finally {
  fs.rmSync(DIR, { recursive: true, force: true });
}

console.log(`piezasPdf: ${bien} OK, ${fallas} fallas`);
process.exit(fallas ? 1 : 0);
