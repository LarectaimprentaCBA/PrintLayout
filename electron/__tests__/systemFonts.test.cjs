// Tipografías instaladas en Windows (para el texto en la etiqueta).
// Corre con: npm run test:tipografias-windows
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const fontkit = require('fontkit');
const { listSystemFonts, readSystemFont, fontDirs } = require('../system-fonts.cjs');

let pass = 0, fail = 0;
const check = (n, c, e = '') => {
  if (c) { pass++; console.log(`  ok   ${n}`); }
  else { fail++; console.log(`  FALLA ${n}  ${e}`); }
};

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fonts-'));
  const cacheFile = path.join(tmp, 'lista.json');

  console.log('\n1) Listar');
  const t0 = Date.now();
  const lista = await listSystemFonts({ fontkit, cacheFile });
  const t1 = Date.now() - t0;
  console.log(`     ${lista.length} tipografías en ${t1} ms`);
  check('encuentra tipografías', lista.length > 20, String(lista.length));
  const arial = lista.find((f) => f.id.toLowerCase() === 'arial.ttf');
  check('está Arial, con su nombre', !!arial && arial.familia === 'Arial' && arial.nombre === 'Arial', JSON.stringify(arial));
  const negrita = lista.find((f) => f.id.toLowerCase() === 'arialbd.ttf');
  check('la negrita se distingue', !!negrita && /bold|negrita/i.test(negrita.estilo), JSON.stringify(negrita));
  check('la normal va antes que la negrita', lista.indexOf(arial) < lista.indexOf(negrita));
  check('solo .ttf y .otf (sin colecciones)', lista.every((f) => /\.(ttf|otf)$/i.test(f.id)));
  check('todas con nombre', lista.every((f) => f.nombre && f.familia));
  const familias = lista.map((f) => f.familia.toLowerCase());
  check('ordenadas por familia', familias.every((f, i) => i === 0 || familias[i - 1].localeCompare(f, 'es', { sensitivity: 'base' }) <= 0));

  console.log('\n2) La segunda vez sale de la lista guardada');
  const t2 = Date.now();
  const otra = await listSystemFonts({ fontkit, cacheFile });
  const t3 = Date.now() - t2;
  console.log(`     ${t3} ms`);
  check('misma lista', JSON.stringify(otra) === JSON.stringify(lista));
  check('mucho más rápido', t3 < Math.max(300, t1 / 3), `${t3} vs ${t1}`);
  // Carpeta distinta → la lista guardada no vale.
  const vacia = await listSystemFonts({ fontkit, cacheFile, dirs: [tmp] });
  check('si cambian las carpetas, se arma de nuevo', vacia.length === 0);

  console.log('\n3) Leer una');
  const r = readSystemFont('arial.ttf');
  check('lee Arial', r.ok === true && r.bytes.length > 100000 && r.ext === 'ttf', r.error || '');
  check('…y es una fuente de verdad', r.ok && fontkit.create(r.bytes).familyName === 'Arial');
  check('rechaza rutas', readSystemFont('..\\..\\win.ini').ok === false && readSystemFont('C:\\Windows\\win.ini').ok === false && readSystemFont('sub/arial.ttf').ok === false);
  check('rechaza lo que no es fuente', readSystemFont('desktop.ini').ok === false);
  check('la que no existe: avisa', readSystemFont('no-existe-xyz.ttf').ok === false);
  check('vacío: avisa', readSystemFont('').ok === false && readSystemFont(null).ok === false);
  check('mira las carpetas de Windows', fontDirs().some((d) => /fonts$/i.test(d)));

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\nRESULTADO: ${pass} OK, ${fail} FALLAS`);
  process.exit(fail ? 1 : 0);
})();
