// Armado por versión y publicación, con programas de mentira: no arma ni sube nada.
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const I = require('../../scripts/instalador.cjs');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n += 1; };
const frena = (f, re, m) => { assert.throws(f, (e) => re.test(e.message), m); n += 1; };
const V = '9.9.2';
const VIEJA = '9.9.1';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'instalador-'));
const sha = (b, a = 'sha512', c = 'base64') => crypto.createHash(a).update(b).digest(c);
const yml = (v, b) => `version: ${v}\nfiles:\n  - url: PrintLayout-Setup-${v}.exe\n    sha512: ${sha(b)}\n    size: ${b.length}\npath: PrintLayout-Setup-${v}.exe\nsha512: ${sha(b)}\nreleaseDate: '2026-12-29T18:44:43.696Z'\n`;
function llenar(dir, v, b, y = yml(v, b)) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `PrintLayout-Setup-${v}.exe`), b);
  fs.writeFileSync(path.join(dir, `PrintLayout-Setup-${v}.exe.blockmap`), 'mapa');
  if (y) fs.writeFileSync(path.join(dir, 'latest.yml'), y);
}
function foto(dir) {
  return fs.readdirSync(dir, { recursive: true }).map(String).sort()
    .map((f) => { const p = path.join(dir, f); const s = fs.statSync(p); return s.isFile() ? `${f}:${sha(fs.readFileSync(p))}:${s.mtimeMs}` : f; }).join('\n');
}
let k = 0;
function mundo(op = {}) {
  const raiz = path.join(tmp, String(k += 1));
  const rel = path.join(raiz, 'release');
  llenar(rel, VIEJA, Buffer.from('suelto viejo'));
  llenar(path.join(rel, VIEJA), VIEJA, Buffer.from('armado viejo'));
  fs.mkdirSync(path.join(rel, 'win-unpacked'));
  fs.writeFileSync(path.join(rel, 'win-unpacked', 'LICENSE.electron.txt'), 'x');
  fs.writeFileSync(path.join(raiz, 'package.json'), JSON.stringify({ version: V, build: { publish: { owner: 'o', repo: 'r' } } }));
  const m = { raiz, dir: path.join(rel, V), llamadas: [], commit: 'a'.repeat(40), main: 'a'.repeat(40), sucio: '', tags: 'v9.9.1', arriba: null, tokens: [] };
  const exe = Buffer.from('instalador nuevo');
  m.correr = (cmd, args, { env, capturar } = {}) => {
    const linea = `${path.basename(cmd)} ${args.join(' ')}`;
    m.llamadas.push(linea);
    const si = (salida = '') => ({ codigo: 0, salida, error: '' });
    if (cmd === 'git') return si(args[0] === 'status' ? m.sucio : args[0] === 'rev-parse' ? m.commit : /refs\/tags\//.test(linea) ? m.etiqueta || '' : `${m.main}\trefs/heads/main`);
    if (cmd === 'gh') {
      if (args[0] === 'api' && !linea.includes('/releases')) return op.sinRed ? { codigo: 1, salida: '', error: 'sin red' } : si(m.permiso ?? 'true');
      if (args[0] === 'api') return op.sinRed ? { codigo: 1, salida: '', error: 'sin red' } : si(m.tags);
      const archivos = args.filter((a) => a.startsWith(raiz));
      const sube = () => archivos.map((p) => { const b = fs.readFileSync(p); return { name: path.basename(p), size: b.length, digest: `sha256:${op.subeMal ? 'otro' : sha(b, 'sha256', 'hex')}` }; });
      if (args[1] === 'create') { m.arriba = sube(); return op.cortaSubida ? { codigo: 1 } : si(); }
      if (args[1] === 'upload') { m.arriba.push(...sube()); return si(); }
      return si(JSON.stringify({ isDraft: true, assets: m.arriba }));
    }
    m.tokens.push(Object.keys(env || {}).filter((x) => /^(GH|GITHUB)_TOKEN$/i.test(x)).length);
    if (/electron-builder/.test(linea)) {
      if (op.corte7z) { llenar(m.dir, V, exe, null); fs.writeFileSync(path.join(m.dir, `printlayout-${V}-x64.nsis.7z`), 'z'); return { codigo: 1 }; }
      llenar(m.dir, V, exe, op.yml === undefined ? undefined : op.yml);
      if (op.cambiaCodigo) m.commit = 'b'.repeat(40);
    }
    if (op.fallaPantallas && /vite/.test(linea)) return { codigo: 1 };
    void capturar;
    return si();
  };
  m.armar = () => I.armar({ raiz, correr: m.correr, log() {}, adentro() {} });
  m.apartar = (mas) => I.apartar({ raiz, correr: m.correr, log() {}, ...mas });
  m.publicar = () => I.publicar({ raiz, correr: m.correr, log() {} });
  m.viejas = () => ['PrintLayout-Setup-9.9.1.exe', 'latest.yml', 'win-unpacked/LICENSE.electron.txt'].map((f) => sha(fs.readFileSync(path.join(rel, f)))).join() + foto(path.join(rel, VIEJA));
  return m;
}

try {
  process.env.GH_TOKEN = process.env.GH_TOKEN || 'de-mentira';
  // La configuración real
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8'));
  ok(pkg.build.directories.output === 'release/${version}', 'sale en la carpeta de la versión');
  ok(!/electron-builder/.test(pkg.scripts.installer + pkg.scripts.release), 'los dos comandos pasan por las comprobaciones');

  // Armado normal
  let m = mundo(); const antes = m.viejas();
  const r = m.armar();
  ok(r.version === V && r.commit === m.commit, 'arma');
  ok(m.viejas() === antes, 'lo anterior queda intacto');
  ok(m.tokens.every((t) => t === 0) && m.tokens.length === 5, 'arma sin el permiso de subir');
  ok(m.llamadas.some((l) => /electron-builder.*--publish never/.test(l)) && !m.llamadas.some((l) => l.startsWith('gh')), 'al armar no sube');
  // Otra vez la misma versión: frena sin tocar
  const f1 = foto(m.dir); const c1 = m.llamadas.length;
  frena(m.armar, /Ya existe la carpeta/, 'frena si ya existe');
  ok(foto(m.dir) === f1 && m.llamadas.length === c1, 'no tocó ni corrió nada');
  // Publica lo mismo que se armó, con latest.yml último
  m.publicar();
  const gh = m.llamadas.filter((l) => /^gh release (create|upload)/.test(l));
  ok(gh.length === 2 && /--draft/.test(gh[0]) && !/latest\.yml/.test(gh[0]) && /latest\.yml/.test(gh[1]), 'borrador, y latest.yml al final');
  ok(!m.llamadas.some((l) => /draft=false/.test(l)), 'no lo publica solo');
  ok(m.arriba.length === 3 && gh.every((l) => l.includes(path.join('release', V))), 'sube los tres de su carpeta');

  // Carpeta vacía de un armado cortado
  m = mundo(); fs.mkdirSync(m.dir);
  frena(m.armar, /Ya existe la carpeta/, 'también si está vacía');

  // El corte del .nsis.7z
  m = mundo({ corte7z: true });
  frena(m.armar, /a medio hacer.*Avisar antes/, 'corte del 7z');
  ok(fs.existsSync(path.join(m.dir, `printlayout-${V}-x64.nsis.7z`)) && !fs.existsSync(path.join(m.dir, 'latest.yml')), 'no borra ni completa');
  frena(m.publicar, /No hay un armado terminado/, 'y no se puede publicar');
  fs.writeFileSync(path.join(m.dir, 'latest.yml'), yml(V, Buffer.from('instalador nuevo')));
  frena(m.publicar, /No hay un armado terminado/, 'ni completándolo a mano');
  m = mundo({ fallaPantallas: true });
  frena(m.armar, /Falló las pantallas \(código 1\)\.$/, 'falla antes de crear la carpeta');
  ok(!fs.existsSync(m.dir), 'se puede reintentar');

  // latest.yml que no corresponde
  const nuevo = Buffer.from('instalador nuevo');
  const bueno = yml(V, nuevo);
  for (const [y, re] of [
    [yml(VIEJA, nuevo), /versión 9\.9\.1/], [yml(V, Buffer.from('otro')), /tamaño.*sha512/],
    [bueno.replace(/size: \d+/, 'size: 1'), /tamaño 1/], [bueno.replace(/(\n {4}sha512: ).*/, '$1zzz'), /lista de archivos tiene otro/],
    [bueno.replace('- url: PrintLayout-Setup-9.9.2', '- url: PrintLayout-Setup-9.9.1'), /lista de archivos no es/], [null, /Falta latest\.yml/],
  ]) {
    m = mundo({ yml: y });
    frena(m.armar, re, `latest.yml: ${re}`);
    ok(!fs.existsSync(path.join(m.dir, 'armado.json')), 'sin constancia');
  }

  // Código
  m = mundo(); m.sucio = ' M a.js'; frena(m.armar, /cambios sin guardar/, 'sin commit');
  m = mundo({ cambiaCodigo: true }); frena(m.armar, /cambió mientras/, 'cambió mientras armaba');

  // Frenos al publicar: ninguno sube nada
  const casos = [
    [(x) => { fs.copyFileSync(path.join(x.raiz, 'release', 'latest.yml'), path.join(x.dir, 'latest.yml')); }, /versión 9\.9\.1/],
    [(x) => { fs.appendFileSync(path.join(x.dir, `PrintLayout-Setup-${V}.exe`), 'z'); }, /tamaño/],
    [(x) => { llenar(x.dir, V, Buffer.from('otro completo')); }, /cambió después de armarse/],
    [(x) => { x.commit = 'c'.repeat(40); x.main = x.commit; }, /se armó con el commit/],
    [(x) => { x.main = 'd'.repeat(40); }, /todavía no está subido/],
    [(x) => { x.tags = `v9.9.1\nv${V}`; }, /ya hay una v9\.9\.2/],
    [(x) => { x.sucio = '?? b'; }, /cambios sin guardar/],
  ];
  for (const [rompe, re] of casos) {
    m = mundo(); m.armar(); rompe(m);
    frena(m.publicar, re, `publicar: ${re}`);
    ok(m.arriba === null, 'no subió nada');
  }
  m = mundo({ sinRed: true }); m.armar(); frena(m.publicar, /No se pudieron consultar/, 'sin red'); ok(m.arriba === null, 'no subió');
  m = mundo({ cortaSubida: true }); m.armar(); frena(m.publicar, /No completarlo a mano/, 'subida cortada');
  m = mundo({ subeMal: true }); m.armar(); frena(m.publicar, /no es igual a lo armado/, 'subió distinto');
  ok(m.arriba.length === 2, 'no llegó a subir latest.yml');

  // Apartar un armado sin publicar
  ok(/instalador\.cjs apartar$/.test(pkg.scripts['installer:apartar']), 'el comando');
  const nuevoNombre = (x) => path.join(x.raiz, 'release', `${V}-sin-publicar-aaaaaaa`);
  const armado = (o) => { const x = mundo(o); x.armar(); x.commit = 'b'.repeat(40); return x; };
  m = armado(); const v0 = m.viejas(); const f0 = foto(m.dir);
  const ap = m.apartar();
  ok(ap.nombre === `${V}-sin-publicar-aaaaaaa` && !fs.existsSync(m.dir) && foto(nuevoNombre(m)) === f0 && m.viejas() === v0, 'sólo cambia el nombre: no se pierde ni cambia nada');
  ok(m.llamadas.every((l) => !/release (create|upload|delete|edit)|^git (push|tag)/.test(l)), 'no escribe en GitHub');
  m.armar(); ok(fs.existsSync(path.join(m.dir, 'armado.json')), 'y se puede armar de nuevo');
  frena(m.apartar, /con el código de ahora/, 'el recién armado no se aparta');
  m.commit = 'c'.repeat(40); m.tags = 'v9.9.1';
  fs.mkdirSync(path.join(m.raiz, 'release', `${V}-sin-publicar-bbbbbbb`));
  const frenos = [
    [(x) => fs.rmSync(path.join(x.dir, 'armado.json')), /no es un armado terminado/],
    [(x) => fs.writeFileSync(path.join(x.dir, 'armado.json'), '{roto'), /No se entiende/],
    [(x) => fs.writeFileSync(path.join(x.dir, 'armado.json'), JSON.stringify({ version: V, commit: 'x' })), /No se entiende/],
    [(x) => fs.rmSync(path.join(x.dir, 'latest.yml')), /Falta latest\.yml/],
    [(x) => llenar(x.dir, V, Buffer.from('otro completo')), /cambió después de armarse/],
    [(x) => { x.commit = 'a'.repeat(40); }, /con el código de ahora/],
    [(x) => { x.sucio = ' M a.js'; }, /cambios sin guardar/],
    [(x) => { x.tags = `v9.9.1\nv${V}`; }, /ya hay una v9\.9\.2/],
    [(x) => { x.etiqueta = `${'e'.repeat(40)}\trefs/tags/v${V}`; }, /ya existe la etiqueta/],
    [(x) => { x.permiso = 'false'; }, /no muestra los borradores/],
    [(x) => fs.mkdirSync(nuevoNombre(x)), /Ya existe release/],
  ];
  for (const [rompe, re] of frenos) {
    m = armado(); rompe(m); const f = foto(path.join(m.raiz, 'release'));
    frena(() => m.apartar({ renombrar: () => { throw new Error('no tenía que llegar'); } }), re, `apartar: ${re}`);
    ok(foto(path.join(m.raiz, 'release')) === f, 'no tocó nada');
  }
  m = armado({ sinRed: true }); frena(m.apartar, /No se pudo consultar GitHub: no se tocó nada/, 'apartar sin red'); ok(fs.existsSync(m.dir), 'sigue en su lugar');
  m = armado(); frena(() => m.apartar({ renombrar: () => { throw Object.assign(new Error('x'), { code: 'EPERM' }); } }), /Windows no dejó.*EPERM.*avisar/, 'Windows no deja'); ok(fs.existsSync(m.dir), 'y no insiste');
  m = mundo(); frena(m.apartar, /no hace falta apartar/, 'sin carpeta');
  console.log(`instalador: ${n} OK`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
