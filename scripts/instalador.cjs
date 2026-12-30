// Armar y publicar el instalador, en dos pasos separados.
//
//   npm run installer   → ARMA en release/<versión>, sin subir nada
//   npm run release     → SUBE a GitHub, como borrador, ese mismo archivo ya armado
//
// Y uno para cuando la versión ya armada no se publicó y hay que armarla de nuevo:
//
//   npm run installer:apartar → le cambia el nombre a release/<versión>
//
// Reglas:
//   · Cada versión sale en su carpeta nueva. Nunca se vacía ni se borra otra. Si
//     la carpeta de esta versión ya existe (armado anterior o cortado), se frena.
//   · latest.yml (lo que leen las PC para actualizarse solas) se comprueba contra
//     el .exe: versión, nombre, tamaño y sha512. Al armar y otra vez al subir.
//   · Si algo falla se frena y se avisa. Nada se completa a mano sin avisar antes.
//   · Las carpetas viejas las borra Mariano, no este programa.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { parsearLatestYml } = require('../electron/revistamaker.cjs');

const RAIZ = path.join(__dirname, '..');
const ADENTRO = ['package.json', 'electron/main.cjs', 'src/sellos/armadoSello.js', 'src/sellos/comprobarSugerido.js', 'src/lib/nombresCsv.js'];

function leerPaquete(raiz) {
  const pkg = JSON.parse(fs.readFileSync(path.join(raiz, 'package.json'), 'utf8'));
  if (!/^\d+\.\d+\.\d+$/.test(pkg.version || '')) throw new Error(`La versión de package.json no es válida: ${pkg.version}`);
  return pkg;
}

function rutas(raiz, version) {
  const dir = path.join(raiz, 'release', version);
  const exe = `PrintLayout-Setup-${version}.exe`;
  return { dir, exe, blockmap: `${exe}.blockmap`, yml: 'latest.yml', constancia: 'armado.json' };
}

function resumir(archivo, algoritmo, codificacion) {
  const h = crypto.createHash(algoritmo);
  const fd = fs.openSync(archivo, 'r');
  try {
    const buf = Buffer.alloc(4 * 1024 * 1024);
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  } finally { fs.closeSync(fd); }
  return h.digest(codificacion);
}

// Compara latest.yml con el .exe de la misma carpeta. Tira error si algo no coincide.
function comprobarCarpeta(raiz, version) {
  const r = rutas(raiz, version);
  for (const n of [r.exe, r.blockmap, r.yml]) {
    const p = path.join(r.dir, n);
    if (!fs.existsSync(p) || fs.statSync(p).size === 0) throw new Error(`Falta ${n} en release/${version}: el armado no terminó.`);
  }
  const texto = fs.readFileSync(path.join(r.dir, r.yml), 'utf8');
  const y = parsearLatestYml(texto);
  const size = fs.statSync(path.join(r.dir, r.exe)).size;
  const sha512 = resumir(path.join(r.dir, r.exe), 'sha512', 'base64');
  const mal = [];
  if (y.version !== version) mal.push(`versión ${y.version}, tenía que ser ${version}`);
  if (y.archivo !== r.exe) mal.push(`apunta a ${y.archivo}, tenía que ser ${r.exe}`);
  if (y.size !== size) mal.push(`tamaño ${y.size}, el .exe mide ${size}`);
  if (y.sha512 !== sha512) mal.push('sha512 distinto al del .exe');
  // La lista "files" es la que usa la actualización automática.
  const urls = [...texto.matchAll(/^\s+-?\s*url:\s*(.+?)\s*$/gm)].map((m) => m[1].replace(/^['"]|['"]$/g, ''));
  const shas = [...texto.matchAll(/^\s+-?\s*sha512:\s*(\S+)\s*$/gm)].map((m) => m[1].replace(/^['"]|['"]$/g, ''));
  if (urls.length !== 1 || urls[0] !== r.exe) mal.push('la lista de archivos no es sólo el .exe de esta versión');
  if (shas.length !== 1 || shas[0] !== sha512) mal.push('la lista de archivos tiene otro sha512');
  if (mal.length) throw new Error(`latest.yml no corresponde al instalador: ${mal.join('; ')}.`);
  return { version, exe: r.exe, size, sha512 };
}

// Mira el paquete armado: la versión de adentro y los archivos que no pueden faltar.
function comprobarAdentro(raiz, version) {
  const asar = require('@electron/asar');
  const paquete = path.join(rutas(raiz, version).dir, 'win-unpacked', 'resources', 'app.asar');
  const lista = new Set(asar.listPackage(paquete).map((f) => f.replace(/\\/g, '/').replace(/^\//, '')));
  const faltan = ADENTRO.filter((f) => !lista.has(f));
  if (faltan.length) throw new Error(`Al instalador le faltan archivos adentro: ${faltan.join(', ')}.`);
  const v = JSON.parse(asar.extractFile(paquete, 'package.json').toString('utf8')).version;
  if (v !== version) throw new Error(`Adentro del instalador dice versión ${v}, tenía que ser ${version}.`);
}

function correrDeVerdad(cmd, args, { env, capturar } = {}) {
  const r = spawnSync(cmd, args, {
    cwd: RAIZ, env: env || process.env, encoding: 'utf8',
    stdio: capturar ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'],
  });
  return { codigo: r.error ? -1 : r.status, salida: String(r.stdout || '').trim(), error: r.error ? r.error.message : String(r.stderr || '').trim() };
}

function pedir(correr, cmd, args, queEra) {
  const r = correr(cmd, args, { capturar: true });
  if (r.codigo !== 0) throw new Error(`${queEra}: ${r.error || `código ${r.codigo}`}`);
  return r.salida;
}

function commitLimpio(correr) {
  if (pedir(correr, 'git', ['status', '--porcelain'], 'No se pudo mirar el estado del código')) {
    throw new Error('Hay cambios sin guardar en el código: primero el commit.');
  }
  return pedir(correr, 'git', ['rev-parse', 'HEAD'], 'No se pudo leer el commit');
}

function armar({ raiz = RAIZ, correr = correrDeVerdad, log = console.log, adentro = comprobarAdentro } = {}) {
  const { version } = leerPaquete(raiz);
  const r = rutas(raiz, version);
  if (fs.existsSync(r.dir)) {
    throw new Error(`Ya existe la carpeta release/${version}, de un armado anterior o cortado. No se toca ni se vacía: hay que decidir qué hacer con ella antes de armar de nuevo.`);
  }
  const commit = commitLimpio(correr);
  // Al armar no hace falta permiso para subir: se saca para que no pueda pasar.
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(GH_TOKEN|GITHUB_TOKEN)$/i.test(k)) delete env[k];
  const pasos = [
    ['las piezas', process.execPath, ['scripts/check-bundle.cjs']],
    ['la configuración de plantillas', process.execPath, ['scripts/write-templates-config.cjs']],
    ['la copia del PrintHelper', process.execPath, ['scripts/copy-helper.cjs']],
    ['las pantallas', process.execPath, ['node_modules/vite/bin/vite.js', 'build']],
    ['el instalador', process.execPath, ['node_modules/electron-builder/cli.js', '--win', 'nsis', '--publish', 'never']],
  ];
  for (const [que, cmd, args] of pasos) {
    log(`\n== ${que}`);
    const res = correr(cmd, args, { env });
    if (res.codigo !== 0) {
      const quedo = fs.existsSync(r.dir) ? ` Quedó la carpeta release/${version} a medio hacer: no se borra ni se completa a mano. Avisar antes de seguir.` : '';
      throw new Error(`Falló ${que} (código ${res.codigo}).${quedo}`);
    }
  }
  const ok = comprobarCarpeta(raiz, version);
  adentro(raiz, version);
  if (commitLimpio(correr) !== commit) throw new Error('El código cambió mientras se armaba: este instalador no sirve.');
  fs.writeFileSync(path.join(r.dir, r.constancia), JSON.stringify({ ...ok, commit }, null, 2), { flag: 'wx' });
  log(`\nLISTO, sin subir: release/${version}/${ok.exe}\n  ${ok.size} bytes, latest.yml comprobado, commit ${commit.slice(0, 7)}`);
  return { ...ok, commit };
}

function publicar({ raiz = RAIZ, correr = correrDeVerdad, log = console.log } = {}) {
  const pkg = leerPaquete(raiz);
  const { version } = pkg;
  const r = rutas(raiz, version);
  const tag = `v${version}`;
  const repo = `${pkg.build.publish.owner}/${pkg.build.publish.repo}`;
  const constancia = path.join(r.dir, r.constancia);
  if (!fs.existsSync(constancia)) throw new Error(`No hay un armado terminado y comprobado en release/${version}. Primero: npm run installer.`);
  const hecho = JSON.parse(fs.readFileSync(constancia, 'utf8'));
  const ok = comprobarCarpeta(raiz, version);
  if (hecho.version !== version || hecho.sha512 !== ok.sha512 || hecho.size !== ok.size) throw new Error('El instalador cambió después de armarse: no se sube.');
  const commit = commitLimpio(correr);
  if (hecho.commit !== commit) throw new Error(`El instalador se armó con el commit ${String(hecho.commit).slice(0, 7)} y el código está en ${commit.slice(0, 7)}: no se sube.`);
  const arriba = pedir(correr, 'git', ['ls-remote', 'origin', 'refs/heads/main'], 'No se pudo consultar GitHub').split(/\s/)[0];
  if (arriba !== commit) throw new Error('El código de este instalador todavía no está subido a main: no se publica.');
  // Incluye los borradores: uno a medio subir también frena.
  const ya = pedir(correr, 'gh', ['api', '--paginate', `repos/${repo}/releases`, '--jq', '.[].tag_name'], 'No se pudieron consultar las versiones publicadas');
  if (ya.split(/\r?\n/).includes(tag)) throw new Error(`En GitHub ya hay una ${tag} (publicada o en borrador): no se pisa. Avisar antes de seguir.`);

  const local = [r.exe, r.blockmap, r.yml].map((nombre) => {
    const p = path.join(r.dir, nombre);
    return { nombre, p, size: fs.statSync(p).size, digest: `sha256:${resumir(p, 'sha256', 'hex')}` };
  });
  const cortado = `Puede haber quedado un borrador ${tag} incompleto en GitHub. No completarlo a mano: avisar antes.`;
  const subir = (args, que) => {
    const res = correr('gh', args, {});
    if (res.codigo !== 0) throw new Error(`Falló ${que}. ${cortado}`);
  };
  const comparar = (esperados) => {
    const arribaTxt = pedir(correr, 'gh', ['release', 'view', tag, '-R', repo, '--json', 'isDraft,assets'], `No se pudo revisar lo subido. ${cortado}`);
    const { isDraft, assets } = JSON.parse(arribaTxt);
    const igual = isDraft && assets.length === esperados.length
      && esperados.every((e) => assets.some((a) => a.name === e.nombre && a.size === e.size && a.digest === e.digest));
    if (!igual) throw new Error(`Lo subido no es igual a lo armado. ${cortado}`);
  };
  // latest.yml va último, cuando el .exe de arriba ya se comparó con el de acá.
  log(`Subiendo ${tag} como borrador…`);
  subir(['release', 'create', tag, local[0].p, local[1].p, '-R', repo, '--draft', '--target', commit, '--title', version, '--notes', ''], 'la subida del instalador');
  comparar(local.slice(0, 2));
  subir(['release', 'upload', tag, local[2].p, '-R', repo], 'la subida de latest.yml');
  comparar(local);
  log(`LISTO: borrador ${tag} subido e igual a lo armado. Las PC todavía no lo ven.\nPara publicarlo: gh release edit ${tag} -R ${repo} --draft=false --latest`);
  return { ...ok, commit, tag };
}

// Aparta un armado que no se publicó, para poder armar la misma versión con otro código:
// release/<versión> pasa a llamarse release/<versión>-sin-publicar-<commit>. Sólo cambia
// el nombre. Ante cualquier duda frena y no toca nada.
function apartar({ raiz = RAIZ, correr = correrDeVerdad, log = console.log, renombrar = fs.renameSync } = {}) {
  const pkg = leerPaquete(raiz);
  const { version } = pkg;
  const r = rutas(raiz, version);
  const tag = `v${version}`;
  const repo = `${pkg.build.publish.owner}/${pkg.build.publish.repo}`;
  if (!fs.existsSync(r.dir)) throw new Error(`No hay ninguna carpeta release/${version}: no hace falta apartar nada.`);
  // 1) Tiene que ser un armado terminado y comprobado.
  const constancia = path.join(r.dir, r.constancia);
  if (!fs.existsSync(constancia)) throw new Error(`release/${version} no es un armado terminado (falta ${r.constancia}): no se toca. Avisar antes de seguir.`);
  let hecho = null;
  try { hecho = JSON.parse(fs.readFileSync(constancia, 'utf8')); } catch (_) { /* frena abajo */ }
  if (!hecho || !/^[0-9a-f]{40}$/.test(hecho.commit || '')) throw new Error(`No se entiende ${r.constancia} de release/${version}: no se toca. Avisar antes de seguir.`);
  const ok = comprobarCarpeta(raiz, version);
  if (hecho.version !== version || hecho.sha512 !== ok.sha512 || hecho.size !== ok.size) throw new Error(`El instalador de release/${version} cambió después de armarse: no se toca. Avisar antes de seguir.`);
  // 2) De otro código que el de ahora.
  const commit = commitLimpio(correr);
  if (hecho.commit === commit) throw new Error(`release/${version} ya está armada con el código de ahora (${commit.slice(0, 7)}): no hay nada que apartar.`);
  // 3) Que no haya salido a GitHub. Los borradores sólo se ven con permiso para escribir.
  const queEra = 'No se pudo consultar GitHub: no se tocó nada';
  if (pedir(correr, 'gh', ['api', `repos/${repo}`, '--jq', '.permissions.push'], queEra) !== 'true') throw new Error('Con este permiso GitHub no muestra los borradores: no se puede saber si esta versión ya se subió. No se tocó nada.');
  const ya = pedir(correr, 'gh', ['api', '--paginate', `repos/${repo}/releases`, '--jq', '.[].tag_name'], queEra);
  if (ya.split(/\r?\n/).includes(tag)) throw new Error(`En GitHub ya hay una ${tag} (publicada o en borrador): esa carpeta no se aparta. Avisar antes de seguir.`);
  if (pedir(correr, 'git', ['ls-remote', 'origin', `refs/tags/${tag}`], queEra)) throw new Error(`En GitHub ya existe la etiqueta ${tag}: esa carpeta no se aparta. Avisar antes de seguir.`);
  // 4) Que el nombre nuevo esté libre.
  const nombre = `${version}-sin-publicar-${hecho.commit.slice(0, 7)}`;
  const destino = path.join(raiz, 'release', nombre);
  if (fs.existsSync(destino)) throw new Error(`Ya existe release/${nombre}: no se pisa. No se tocó nada.`);
  try { renombrar(r.dir, destino); } catch (e) {
    throw new Error(`Windows no dejó cambiarle el nombre a release/${version} (${e.code || e.message}). No insistir ni buscarle la vuelta: avisar.`);
  }
  log(`LISTO: release/${version} ahora es release/${nombre}. No se borró nada. Ya se puede armar de nuevo.`);
  return { version, commit: hecho.commit, nombre };
}

module.exports = { armar, publicar, apartar, comprobarCarpeta, comprobarAdentro, rutas };

if (require.main === module) {
  const paso = { armar, publicar, apartar }[process.argv[2]];
  try {
    if (!paso) throw new Error('Uso: node scripts/instalador.cjs armar | publicar | apartar');
    paso();
  } catch (err) {
    console.error(`\nFRENADO: ${err.message}`);
    process.exit(1);
  }
}
