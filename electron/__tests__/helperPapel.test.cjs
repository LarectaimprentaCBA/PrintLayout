// Papel que se le pide al driver cuando la impresora NO tiene preferencias
// guardadas (auditoría M8.6 / m3.8), y que una falla a mitad de trabajo no se
// reintente por el otro camino (saldría dos veces).
//
// Antes el PrintHelper SIEMPRE pedía papel a medida "PrintLayout WxH", aun en A4
// a 100 %, y con el "Ajuste de tamaño de impresión (%)" la medida iba agrandada.
// Ahora la app le manda aparte la hoja REAL (PAPER_MM=) y el helper usa el papel
// del driver que calce (A4, A3, SRA3...); recién si ninguno calza, a medida. El
// ajuste % sigue agrandando el DIBUJO (WIDTH_MM/HEIGHT_MM), no el papel.
//
// Compila con el csc de .NET Framework (viene con Windows) el PrintHelper.cs
// junto con helper/tests/PrintHelperTests.cs y lo corre. NO imprime nada: la
// parte del driver real solo lee la lista de papeles.
//
// Corre con: node electron/__tests__/helperPapel.test.cjs
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};

const raiz = path.join(__dirname, '..', '..');
const win = process.env.WINDIR || 'C:\\Windows';
const csc = [
  path.join(win, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
  path.join(win, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
].find((p) => fs.existsSync(p));
if (!csc) { console.log('No está csc.exe (.NET Framework 4): no se puede probar el helper.'); process.exit(1); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-helper-papel-'));
const compilar = (out, fuentes, extra = []) => spawnSync(csc, [
  '/nologo', '/platform:anycpu', `/out:${out}`,
  '/reference:System.dll', '/reference:System.Drawing.dll', '/reference:System.Windows.Forms.dll',
  ...extra, ...fuentes,
], { encoding: 'utf-8' });

(async () => {
  console.log('\n== Pruebas del PrintHelper (C#) ==');
  const exe = path.join(tmp, 'PrintHelperTests.exe');
  const c = compilar(exe, [path.join(raiz, 'helper', 'PrintHelper.cs'), path.join(raiz, 'helper', 'tests', 'PrintHelperTests.cs')],
    ['/target:exe', '/main:PrintLayoutHelperTests.TestMain']);
  check('compila PrintHelper.cs con sus pruebas', c.status === 0, (c.stdout || '') + (c.stderr || ''));
  if (c.status === 0) {
    const r = spawnSync(exe, [], { encoding: 'utf-8', timeout: 60000 });
    process.stdout.write(r.stdout || '');
    const fallas = (r.stdout || '').split(/\r?\n/).filter((l) => /^\s+FALLA/.test(l));
    check('las pruebas de C# pasan', r.status === 0 && fallas.length === 0, `${r.status} ${fallas.join(' | ')} ${r.stderr || ''}`);
  }

  console.log('\n== Lo que print-core le dicta al helper ==');
  // Un "helper" de mentira que guarda lo que recibe y contesta OK=1.
  const fakeSrc = path.join(tmp, 'Fake.cs');
  fs.writeFileSync(fakeSrc, [
    'using System; using System.IO;',
    'static class F { static int Main() {',
    '  string all = Console.In.ReadToEnd();',
    '  File.AppendAllText(Environment.GetEnvironmentVariable("PL_FAKE_OUT"), all + "\\n----\\n");',
    '  Console.Out.WriteLine("OK=1"); Console.Out.Flush(); return 0; } }',
  ].join('\n'));
  const fake = path.join(tmp, 'fake-helper.exe');
  const cf = compilar(fake, [fakeSrc], ['/target:winexe']);
  check('compila el helper de mentira', cf.status === 0, (cf.stdout || '') + (cf.stderr || ''));
  const capt = path.join(tmp, 'pedido.txt');
  process.env.PL_FAKE_OUT = capt;
  const printCore = require('../print-core.cjs');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
  const base = {
    pages: [{ buffer: png }], deviceName: 'Impresora de prueba', copies: 1, showDialog: false,
    noColorCorrection: true, helperExe: fake, savedDevmodePath: null,
  };

  // A4 con ajuste 100,4 %: dibujo agrandado, papel real aparte.
  fs.writeFileSync(capt, '');
  let r = await printCore.runPrintJob({ ...base, pageWidthMm: 210 * 1.004, pageHeightMm: 297 * 1.004, paperWidthMm: 210, paperHeightMm: 297 });
  let lineas = fs.readFileSync(capt, 'utf-8').split(/\r?\n/);
  check('imprime (helper de mentira)', r && r.ok === true, JSON.stringify(r));
  check('el dibujo va con el ajuste (WIDTH_MM=210.84)', lineas.some((l) => /^WIDTH_MM=210\.84\d*$/.test(l)), lineas.join(' | '));
  check('la hoja real va sin ajuste (PAPER_MM=210,297)', lineas.includes('PAPER_MM=210,297'), lineas.join(' | '));
  check('PAPER_MM va antes de las hojas', lineas.indexOf('PAPER_MM=210,297') < lineas.findIndex((l) => l.startsWith('PAGE=')));

  // Llamador viejo (sin la hoja real): como antes, sin PAPER_MM.
  fs.writeFileSync(capt, '');
  r = await printCore.runPrintJob({ ...base, pageWidthMm: 320, pageHeightMm: 450 });
  lineas = fs.readFileSync(capt, 'utf-8').split(/\r?\n/);
  check('sin la hoja real no se inventa PAPER_MM', r.ok && !lineas.some((l) => l.startsWith('PAPER_MM=')), lineas.join(' | '));

  // Hoja por hoja (un trabajo por hoja): todos llevan la hoja real.
  fs.writeFileSync(capt, '');
  r = await printCore.runPrintJob({ ...base, pages: [{ buffer: png }, { buffer: png }], copies: 3, collate: false, pageWidthMm: 321.28, pageHeightMm: 451.8, paperWidthMm: 320, paperHeightMm: 450 });
  const trabajos = fs.readFileSync(capt, 'utf-8').split('----').filter((t) => /MODE=print/.test(t));
  check('hoja por hoja: 2 trabajos y los 2 con PAPER_MM=320,450', r.ok && trabajos.length === 2 && trabajos.every((t) => /PAPER_MM=320,450/.test(t)), `${trabajos.length} ${JSON.stringify(r)}`);

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* nada */ }
  console.log(`\nhelperPapel: ${pass} OK, ${fail} fallas`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
