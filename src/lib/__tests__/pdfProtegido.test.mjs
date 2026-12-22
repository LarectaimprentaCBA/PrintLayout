// PDF protegido al IMPORTARLO (M7.9 + destrabar con MuPDF):
//   - "Editar PDF" de un PDF protegido que no se pudo destrabar: NO guarda un
//     archivo roto, avisa claro (antes copiaba las páginas cifradas → en blanco);
//   - contraseña de DUEÑO: python/unlock_pdf.py arma una copia sin la protección
//     y con esa copia se edita y se imprime normal (en vectores);
//   - contraseña para ABRIRLO: se avisa claro (PDF_CON_CLAVE), no se toca;
//   - PDF sin proteger: no se llama a nada, los bytes quedan iguales;
//   - el mismo archivo se destraba UNA vez aunque lo pidan varias partes;
//   - plantilla, hoja en blanco (piezas y páginas), Editar PDF y stickers usan
//     la copia destrabada.
// Correr: node src/lib/__tests__/pdfProtegido.test.mjs

import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(AQUI, '..', '..', '..');
register(pathToFileURL(path.join(AQUI, 'helpers', 'stubUrlImports.mjs')));

const { buildEditedPdf } = await import('../pdfEdit.js');
const { looksEncrypted, usablePdfBytes, pdfFileBytes } = await import('../pdfUnlock.js');
const { buildPdf } = await import('../exportPdf.js');
const { tarjetasWebTemplate } = await import('../../tarjetas/planchaTarjetas.js');

let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ok   ${m}`); } else { fail++; console.log(`  FALLA ${m}`); } };
console.warn = () => {};
console.error = () => {};

// El Python de la app (con MuPDF). Desde una copia de trabajo dentro del
// proyecto (.claude/worktrees/...) se usa el del proyecto, más arriba.
function pythonDeLaApp() {
  if (process.env.PRINTLAYOUT_PYTHON) return process.env.PRINTLAYOUT_PYTHON;
  for (let d = REPO; ; d = path.dirname(d)) {
    const exe = path.join(d, 'python-runtime', 'python.exe');
    if (fs.existsSync(exe)) return exe;
    if (path.dirname(d) === d) return 'python';
  }
}
const PY = pythonDeLaApp();
const SCRIPT = path.join(REPO, 'python', 'unlock_pdf.py');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-protegido-'));

const PROTEGIDO = new Uint8Array(fs.readFileSync(path.join(AQUI, 'fixtures', 'pdf-protegido.pdf')));
async function pdfSano() {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica);
  d.addPage([200, 300]).drawText('SANO', { x: 20, y: 150, size: 20, font: f });
  return d.save();
}
const SANO = await pdfSano();

// Lo mismo que hace 'pdf:unlock' en electron/main.cjs, sin Electron.
let llamadas = 0;
function destrabar(bytes) {
  llamadas++;
  const n = llamadas;
  const entrada = path.join(DIR, `in${n}.pdf`);
  const salida = path.join(DIR, `out${n}.pdf`);
  fs.writeFileSync(entrada, Buffer.from(bytes));
  const r = spawnSync(PY, ['-I', SCRIPT, entrada, salida], { encoding: 'utf8' });
  const res = JSON.parse(r.stdout.trim());
  if (res.ok && res.unlocked) return { ok: true, unlocked: true, bytes: fs.readFileSync(salida) };
  return res;
}
// Texto de la página 1 según MuPDF (si el contenido salió cifrado/roto, vacío).
function textoDe(bytes) {
  const p = path.join(DIR, `ver${Date.now()}${Math.random()}.pdf`);
  fs.writeFileSync(p, Buffer.from(bytes));
  const r = spawnSync(PY, ['-I', '-c', 'import sys,pymupdf as f; d=f.open(sys.argv[1]); sys.stdout.write(d[0].get_text().strip())', p], { encoding: 'utf8' });
  return r.stdout;
}

try {
  console.log('\n1) Editar PDF de un PDF protegido sin destrabar');
  {
    let err = null; let bytes = null;
    try { bytes = await buildEditedPdf(new Map([['a', PROTEGIDO]]), [{ key: 'a:0', docId: 'a', pageIndex: 0, origen: 'cliente.pdf' }]); } catch (e) { err = e; }
    ok(!bytes, 'no arma un PDF (antes salía uno con las páginas rotas)');
    ok(err?.code === 'PDF_PROTEGIDO' && /"cliente\.pdf" está protegido/.test(err.message) && /Reparar PDF/.test(err.message), `avisa claro: ${err?.message}`);
    const sano = await buildEditedPdf(new Map([['s', SANO]]), [{ key: 's:0', docId: 's', pageIndex: 0 }]);
    ok(textoDe(sano) === 'SANO', 'un PDF sano se sigue editando igual');
  }

  console.log('\n2) ¿Está protegido? (sin abrirlo)');
  ok(looksEncrypted(PROTEGIDO), 'el de prueba (contraseña de dueño) sí');
  ok(!looksEncrypted(SANO), 'uno común no');

  console.log('\n3) Contraseña de dueño: se destraba una copia');
  {
    const antes = Buffer.from(PROTEGIDO).toString('base64');
    const r = await usablePdfBytes(PROTEGIDO, { name: 'cliente.pdf', unlock: destrabar });
    ok(r.unlocked && r.bytes.length > 0, 'devuelve la copia destrabada');
    ok(Buffer.from(PROTEGIDO).toString('base64') === antes, 'los bytes del cliente no cambian');
    let abre = true;
    try { await PDFDocument.load(r.bytes); } catch { abre = false; }
    ok(abre, 'pdf-lib abre la copia (antes: "is encrypted")');
    ok(!looksEncrypted(r.bytes), 'la copia ya no trae la protección');
    const pp = await PDFDocument.load(r.bytes);
    const po = await PDFDocument.load(PROTEGIDO, { ignoreEncryption: true });
    ok(pp.getPageCount() === po.getPageCount(), `mismas páginas (${pp.getPageCount()})`);

    // Editar PDF con la copia: sale con el diseño (texto legible).
    const editado = await buildEditedPdf(new Map([['a', r.bytes]]), [{ key: 'a:1', docId: 'a', pageIndex: 1 }, { key: 'a:0', docId: 'a', pageIndex: 0 }]);
    // (la página 2 del de prueba dice DORSO: quedó primera y se lee)
    ok(textoDe(editado) === 'DORSO', `el PDF editado sale con el diseño y en el orden nuevo ("${textoDe(editado)}")`);

    // Plantilla con fondo: imprime en vectores (antes: PDF_ILEGIBLE).
    const t = { ...tarjetasWebTemplate(), name: 'Prueba', singlePage: false, pdfBase64: Buffer.from(r.bytes).toString('base64') };
    let hoja = null; let e2 = null;
    try { hoja = await buildPdf(t, t.celdas.map(() => null), new Map(), { face: 'front' }); } catch (e) { e2 = e; }
    ok(!!hoja && !e2, `la plantilla imprime normal con la copia (${e2?.message || 'ok'})`);
  }

  console.log('\n4) Contraseña para abrirlo: se avisa');
  {
    const conClave = path.join(DIR, 'con-clave.pdf');
    const hecho = spawnSync(PY, ['-I', '-c', [
      'import sys,pymupdf as f',
      'd=f.open(); p=d.new_page(); p.insert_text((50,72),"SECRETO")',
      'd.save(sys.argv[1], encryption=f.PDF_ENCRYPT_AES_256, owner_pw="duenio", user_pw="clave")',
    ].join('\n'), conClave], { encoding: 'utf8' });
    ok(hecho.status === 0, `PDF de prueba con clave de apertura armado ${hecho.stderr || ''}`);
    const bytes = new Uint8Array(fs.readFileSync(conClave));
    ok(destrabar(bytes).code === 'NEEDS_PASSWORD', 'el script dice que pide contraseña (no escribe nada)');
    let err = null;
    try { await usablePdfBytes(bytes, { name: 'privado.pdf', unlock: destrabar }); } catch (e) { err = e; }
    ok(err?.code === 'PDF_CON_CLAVE' && /"privado\.pdf" pide contraseña/.test(err.message), `mensaje claro: ${err?.message}`);
  }

  console.log('\n5) Sin proteger / sin Electron');
  {
    const n = llamadas;
    const r = await usablePdfBytes(SANO, { unlock: destrabar });
    ok(!r.unlocked && r.bytes.length === SANO.length && llamadas === n, 'PDF común: no se llama a nada');
    ok(destrabar(SANO).unlocked === false, 'el script con un PDF común: "no estaba protegido"');
    const sinApp = await usablePdfBytes(PROTEGIDO);
    ok(!sinApp.unlocked && sinApp.bytes.length === PROTEGIDO.length, 'sin la app (sin destrabador): quedan los bytes de siempre');
    const falla = await usablePdfBytes(PROTEGIDO, { unlock: async () => { throw new Error('sin python'); } });
    ok(!falla.unlocked && falla.bytes.length === PROTEGIDO.length, 'si destrabar falla: quedan los bytes de siempre (al imprimir avisa como antes)');
  }

  console.log('\n6) El mismo archivo se destraba una sola vez');
  {
    let lecturas = 0;
    const file = { name: 'cliente.pdf', arrayBuffer: async () => { lecturas++; return PROTEGIDO.slice().buffer; } };
    const n = llamadas;
    const a = await pdfFileBytes(file, { unlock: destrabar });
    const b = await pdfFileBytes(file, { unlock: destrabar });
    ok(a === b && lecturas === 1 && llamadas === n + 1, `una lectura y un destrabado (${lecturas}, ${llamadas - n})`);
    ok(!looksEncrypted(a), 'y es la copia destrabada');
  }

  console.log('\n7) Conectado en cada lugar donde se importa un PDF');
  {
    const leer = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');
    const images = leer('src/lib/images.js');
    ok((images.match(/await pdfFileBytes\(file\)/g) || []).length === 2 && !/new Uint8Array\(await file\.arrayBuffer\(\)\)/.test(images), 'imágenes / hoja en blanco (páginas de PDF)');
    const app = leer('src/App.jsx');
    ok(/bytes = await pdfFileBytes\(file\);[^\n]*\r?\n\s*const res = await window\.printlayout\.pdf\.splitPieces\(bytes\)/.test(app), 'hoja en blanco: piezas de un PDF armado');
    ok(/const bytes = await pdfFileBytes\(file\);[^\n]*\r?\n\s*setNewTabModalOpen\(false\);\r?\n\s*setStickerPdf/.test(app), 'PDF de stickers');
    ok(/const bytes = await pdfFileBytes\(file\);\r?\n\s*const parsed = await window\.printlayout\.templates\.parsePdf/.test(leer('src/hooks/useTemplates.js')), 'plantilla desde PDF');
    ok(/const bytes = await pdfFileBytes\(file\);/.test(leer('src/components/PdfEditModal.jsx')), 'Editar PDF');
    const main = leer('electron/main.cjs');
    ok(/ipcMain\.handle\('pdf:unlock'/.test(main) && /runPython\('unlock_pdf\.py'/.test(main), 'main: pdf:unlock con unlock_pdf.py');
    ok(/unlock: \(bytes\) => ipcRenderer\.invoke\('pdf:unlock'/.test(leer('electron/preload.cjs')), 'preload: window.printlayout.pdf.unlock');
  }
} finally {
  try { fs.rmSync(DIR, { recursive: true, force: true }); } catch { /* nada */ }
}

console.log(`\nRESULTADO: ${pass} OK, ${fail} FALLAS`);
process.exit(fail ? 1 : 0);
