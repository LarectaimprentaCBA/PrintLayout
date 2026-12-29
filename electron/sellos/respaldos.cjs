// RESPALDOS de la galería de sellos y volver a uno.
//
//   <Sellos>/respaldos/sellos-<fecha>-<hora>/   las tres listas
//   <Sellos>/respaldos/archivos/<dibujos|tipografias>/   los archivos, una vez cada uno
//     (el nombre lleva la huella del contenido: uno que cambia es otro archivo)
const fs = require('node:fs');
const path = require('node:path');
const { LISTAS } = require('./catalogo.cjs');
const { escribirJson } = require('../json-safe.cjs');

const FORMA = /^sellos-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-(\d+))?$/;
const CON_ARCHIVO = { 'dibujos-index.json': 'dibujos', 'tipografias-index.json': 'tipografias' };
const p2 = (n) => String(n).padStart(2, '0');
const dia = (d) => `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}`;
const nombres = (base) => { try { return fs.readdirSync(path.join(base, 'respaldos')).filter((n) => FORMA.test(n)); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } };
const hayDeHoy = (base, ahora = new Date()) => nombres(base).some((n) => n.startsWith(`sellos-${dia(ahora)}-`));

function copiarSiFalta(de, a) {
  if (fs.existsSync(a)) return;
  fs.copyFileSync(de, `${a}.tmp`); fs.renameSync(`${a}.tmp`, a);
}

/** Copia lo que hay ahora. Si falla lanza, y quien llama no sigue. → nombre del respaldo, o null si no hay listas */
function respaldar(base, pulso = () => {}, ahora = new Date()) {
  const hay = LISTAS.filter((f) => fs.existsSync(path.join(base, f)));
  if (!hay.length) return null;
  const raiz = path.join(base, 'respaldos');
  for (const sub of Object.values(CON_ARCHIVO)) {
    const de = path.join(base, sub); if (!fs.existsSync(de)) continue;
    const a = path.join(raiz, 'archivos', sub); fs.mkdirSync(a, { recursive: true });
    for (const f of fs.readdirSync(de)) { if (/\.tmp$/.test(f)) continue; pulso(); copiarSiFalta(path.join(de, f), path.join(a, f)); }
  }
  const sello = `sellos-${dia(ahora)}-${p2(ahora.getHours())}${p2(ahora.getMinutes())}${p2(ahora.getSeconds())}`;
  let nombre = sello;
  for (let i = 2; fs.existsSync(path.join(raiz, nombre)); i += 1) nombre = `${sello}-${i}`;
  // Se arma con otro nombre: uno a medias no aparece en la lista.
  const armando = path.join(raiz, `armando-${nombre}`); fs.mkdirSync(armando, { recursive: true });
  for (const f of hay) {
    fs.copyFileSync(path.join(base, f), path.join(armando, f));
    if (!fs.readFileSync(path.join(base, f)).equals(fs.readFileSync(path.join(armando, f)))) throw new Error('la copia de resguardo no quedó igual: no se cambió nada');
  }
  fs.renameSync(armando, path.join(raiz, nombre));
  return nombre;
}

function leerLista(dir, f) {
  try { const l = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); return Array.isArray(l) ? l : null; } catch (_) { return null; }
}

/** Del más nuevo al más viejo. `dibujos` = null: está dañado y no se puede volver a él. */
function listarRespaldos(base) {
  return nombres(base).map((nombre) => {
    const m = FORMA.exec(nombre); const L = LISTAS.map((f) => leerLista(path.join(base, 'respaldos', nombre), f));
    const sano = L.every(Boolean);
    return {
      nombre, fecha: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`, vuelta: Number(m[7] || 1),
      dibujos: sano ? L[0].length : null, tipografias: sano ? L[1].length : null, sugeridos: sano ? L[2].filter((s) => !s.borrado).length : null,
    };
  }).sort((a, b) => b.fecha.localeCompare(a.fecha) || b.vuelta - a.vuelta);
}

/** Vuelve a un respaldo; antes copia lo de ahora. → { copia, faltan: [archivos que no aparecen] } */
function restaurar(base, nombre, pulso = () => {}) {
  if (!FORMA.test(String(nombre))) throw new Error('ese no es un respaldo de sellos');
  const dir = path.join(base, 'respaldos', nombre);
  const nuevas = LISTAS.map((f) => leerLista(dir, f));
  if (!nuevas.every(Boolean)) throw new Error('ese respaldo está dañado: no se cambió nada');
  const copia = respaldar(base, pulso);
  const faltan = [];
  LISTAS.forEach((f, i) => {
    const sub = CON_ARCHIVO[f]; if (!sub) return;
    fs.mkdirSync(path.join(base, sub), { recursive: true });
    for (const x of nuevas[i]) {
      const arch = path.basename(String(x.archivo)); const a = path.join(base, sub, arch); const de = path.join(base, 'respaldos', 'archivos', sub, arch);
      if (fs.existsSync(a)) continue;
      pulso();
      if (fs.existsSync(de)) copiarSiFalta(de, a); else faltan.push(x.codigo || x.familia || arch);
    }
  });
  const poner = (listas) => LISTAS.forEach((f, i) => { if (listas[i]) { pulso(); escribirJson(path.join(base, f), listas[i], { espacios: 2, etiqueta: 'sellos-respaldo' }); } });
  const antes = copia ? LISTAS.map((f) => leerLista(path.join(base, 'respaldos', copia), f)) : [];
  try { poner(nuevas); } catch (e) { try { poner(antes); } catch (_) { /* queda la copia */ } throw e; }
  return { copia, faltan };
}

module.exports = { respaldar, hayDeHoy, listarRespaldos, restaurar };
