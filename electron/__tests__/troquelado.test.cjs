// Troquelado (línea de puntos): los tramitos van ANTES que todos los cortes y
// en el orden en que llegan. Se arma el corte de verdad (mismo script que usa
// la app) pero a un archivo, sin conectarse al plotter.
// Corre con: npm run test:troquelado
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const REPO = path.join(__dirname, '..', '..');
const embebido = path.join(REPO, 'python-runtime', 'python.exe');
const PY = fs.existsSync(embebido) ? embebido : 'python';
const SCRIPT = path.join(REPO, 'python', 'send_to_plotter.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-troquelado-'));

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};
let n = 0;
function armar(extra) {
  const outPath = path.join(dir, `c${n++}.plt`);
  const r = spawnSync(PY, [SCRIPT], {
    input: JSON.stringify({ pageWidthMm: 320, pageHeightMm: 450, markMarginMm: 10, bladeOffsetMm: 0.25, outPath, ...extra }),
    encoding: 'utf8',
  });
  let res = null;
  try { res = JSON.parse(String(r.stdout).trim()); } catch { /* se informa abajo */ }
  const txt = res && res.ok ? fs.readFileSync(outPath, 'latin1') : '';
  return { res, txt, crudo: `${r.stdout}${r.stderr}` };
}
function figuras(txt) {
  const out = [];
  let actual = null;
  for (const t of txt.split(/\s+/)) {
    if (/^U-/.test(t) || /^D-/.test(t)) continue; // prueba de cuchilla
    if (/^U\d/.test(t)) {
      if (actual && actual.length > 1) { actual.push(t); out.push(actual.join(' ')); actual = null; }
      else actual = [t];
    } else if (/^D\d/.test(t) && actual) actual.push(t);
  }
  return out;
}
const puntos = (f) => f.split(' ').map((t) => t.slice(1).split(',').map(Number));
const largo = (f) => { const p = puntos(f); return Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]); };
const cuadrado = (x, y, l) => [[x, y], [x + l, y], [x + l, y + l], [x, y + l], [x, y]];

// Dos piezas y una línea de troquelado que cruza la SEGUNDA (la de más abajo en
// la hoja = la que el plotter cortaría primero). 5 tramitos de 2 mm.
const piezas = [cuadrado(30, 40, 100), cuadrado(30, 200, 100)];
const tramos = [0, 1, 2, 3, 4].map((i) => [[80, 60 + i * 4], [80, 62 + i * 4]]);

console.log('\n1) Sin troquelado nada cambia');
const base = armar({ cortes: piezas });
const cero = armar({ cortes: piezas, primeros: 0 });
check('se arma el corte', !!(base.res && base.res.ok), base.crudo);
check('"primeros: 0" sale idéntico a no mandarlo', base.txt.length > 0 && base.txt === cero.txt);

console.log('\n2) Con troquelado');
const con = armar({ cortes: [...tramos, ...piezas], primeros: tramos.length });
const f = figuras(con.txt);
const fBase = figuras(base.txt);
check('se arma el corte', !!(con.res && con.res.ok), con.crudo);
check('7 trazos: 5 tramitos + 2 piezas', f.length === 7 && con.res.polilineas === 7, String(f.length));
check('los 5 primeros son los tramitos', f.slice(0, 5).every((x) => puntos(x).length === 3 && largo(x) > 0));
const u = largo(f[0]);
check('todos los tramitos miden lo mismo (2 mm)', f.slice(0, 5).every((x) => Math.abs(largo(x) - u) < 1.5) && u > 0, JSON.stringify(f.slice(0, 5).map(largo)));
check('las piezas van después y en el mismo orden de siempre', f.slice(5).join('|') === fBase.join('|'));
// Los tramitos conservan el orden en que se mandaron: avanzan siempre para el mismo lado.
const xs = f.slice(0, 5).map((x) => puntos(x)[0][0]);
const mono = xs.every((x, i) => i === 0 || x < xs[i - 1]) || xs.every((x, i) => i === 0 || x > xs[i - 1]);
check('los tramitos van en orden a lo largo de la línea', mono, JSON.stringify(xs));
const alReves = armar({ cortes: [...tramos.slice().reverse(), ...piezas], primeros: tramos.length });
check('si llegan en otro orden, se respeta ese orden (no se reacomodan)', figuras(alReves.txt).slice(0, 5).join('|') === f.slice(0, 5).reverse().join('|'));
const cab = (t, first) => t.slice(0, t.indexOf(first));
check('el encabezado (hoja, marcas, cuchilla) es idéntico', cab(base.txt, fBase[0]) === cab(con.txt, f[0]) && cab(con.txt, f[0]).length > 20);

console.log('\n3) Con "Cortar x2" y valores raros');
const x2 = armar({ cortes: [...tramos, ...piezas], primeros: tramos.length, pasadas: 2 });
const f2 = figuras(x2.txt);
check('x2: cada tramito y cada pieza dos veces, troquelado primero', f2.length === 14 && f.every((x, i) => f2[2 * i] === x && f2[2 * i + 1] === x));
check('"primeros" inválido = corte normal', armar({ cortes: piezas, primeros: 'x' }).txt === base.txt && armar({ cortes: piezas, primeros: -4 }).txt === base.txt && armar({ cortes: piezas, primeros: null }).txt === base.txt);
const solo = armar({ cortes: tramos, primeros: 99 });
check('"primeros" más grande que la lista no rompe', !!(solo.res && solo.res.ok) && figuras(solo.txt).length === 5, solo.crudo);

try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* da igual */ }
console.log(`\nRESULTADO: ${pass} OK, ${fail} FALLAS`);
process.exitCode = fail ? 1 : 0;
