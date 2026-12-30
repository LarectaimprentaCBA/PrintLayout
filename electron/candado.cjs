// CANDADO entre varias PC que comparten una carpeta: un archivo que sólo una puede crear.
//
//   const c = await tomar(dir, '.guardando', { esperaMs: 10000 });
//   try { ... c.pulso(); ... } finally { c.soltar(); }
//
// - Mientras se tiene, se renueva cada LATIDO_MS. Si la PC que lo tenía se apagó o se
//   cayó la red, a los VIEJO_MS sin renovarse otra lo puede tomar.
// - La edad se mide con la hora de la carpeta (un archivo recién escrito ahí), no con la
//   de cada PC: pueden no coincidir.
// - `pulso()` va antes de cada escritura importante: si otra PC lo tomó, corta (code
//   'PERDIDO'); si la carpeta no responde, lanza el error de la lectura.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const VIEJO_MS = 60000;
const LATIDO_MS = 10000;
const mios = new Set(); // los que tiene abiertos este programa
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const esperar = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const pasajero = (e) => ['EEXIST', 'EPERM', 'EBUSY', 'EACCES'].includes(e.code);

function leer(archivo) {
  try { return JSON.parse(fs.readFileSync(archivo, 'utf8')); } catch (_) { return null; }
}

const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

function edad(archivo) {
  const hora = `${archivo}.hora-${crypto.randomUUID()}`;
  fs.writeFileSync(hora, '');
  try { return fs.statSync(hora).mtimeMs - fs.statSync(archivo).mtimeMs; } finally { try { fs.unlinkSync(hora); } catch (_) { /* queda uno vacío */ } }
}

// Quita uno abandonado. Renombra primero: si dos PC lo intentan, una sola lo logra.
function quitar(archivo, token) {
  const aparte = `${archivo}.viejo-${crypto.randomUUID()}`;
  fs.renameSync(archivo, aparte);
  if ((leer(aparte)?.token ?? null) !== token && !fs.existsSync(archivo)) { fs.renameSync(aparte, archivo); return; } // no era ese: se devuelve
  try { fs.unlinkSync(aparte); } catch (_) { /* no molesta */ }
}

/** → { pulso, soltar }. Si otra PC lo tiene y no lo suelta a tiempo, Error con code 'OCUPADO' y `quien`. */
async function tomar(dir, nombre, { esperaMs = 10000, viejoMs = VIEJO_MS, latidoMs = LATIDO_MS, pc = os.hostname(), pid = process.pid } = {}) {
  const archivo = path.join(dir, nombre);
  const token = crypto.randomUUID();
  const cuerpo = JSON.stringify({ pc, pid, token, desde: new Date().toISOString() });
  const limite = Date.now() + esperaMs;
  for (;;) {
    try { fs.writeFileSync(archivo, cuerpo, { flag: 'wx' }); break; } catch (e) {
      if (!pasajero(e)) throw e;
      const otro = leer(archivo);
      let abandonado = !!otro && otro.pc === pc && !mios.has(otro.token) && (otro.pid === pid || !vivo(otro.pid));
      if (!abandonado) { try { abandonado = edad(archivo) > viejoMs; } catch (e2) { if (e2.code !== 'ENOENT' && !pasajero(e2)) throw e2; } }
      if (abandonado) { try { quitar(archivo, otro?.token ?? null); continue; } catch (_) { /* otra PC llegó antes */ } }
      if (Date.now() >= limite) throw Object.assign(new Error(`${otro?.pc || 'Otra PC'} lo está usando`), { code: 'OCUPADO', quien: otro?.pc || 'Otra PC' });
      await dormir(120);
    }
  }
  mios.add(token);
  let ultimo = Date.now();
  const esMio = () => leer(archivo)?.token === token;
  // ¿Sigue siendo mío? Si no se puede saber porque la carpeta no responde, lanza ese error:
  // no es que otra PC lo haya tomado.
  function comprobar() {
    for (let i = 0; ; i += 1) {
      let texto = null;
      try { texto = fs.readFileSync(archivo, 'utf8'); } catch (e) {
        if (e.code !== 'ENOENT' || !fs.existsSync(dir)) { if (i < 4) { esperar(60); continue; } throw e; }
      }
      let otro = null; try { otro = JSON.parse(texto); } catch (_) { /* a medio escribir por otra PC */ }
      return otro?.token === token;
    }
  }
  const renovar = () => { fs.writeFileSync(archivo, cuerpo); ultimo = Date.now(); };
  const reloj = setInterval(() => { try { if (esMio()) renovar(); } catch (_) { /* se verá en el próximo pulso */ } }, latidoMs);
  reloj.unref?.();
  return {
    pulso() {
      if (!comprobar()) throw Object.assign(new Error('se perdió el turno para guardar'), { code: 'PERDIDO' });
      if (Date.now() - ultimo > latidoMs / 2) renovar();
    },
    soltar() {
      clearInterval(reloj); mios.delete(token);
      try { if (esMio()) fs.unlinkSync(archivo); } catch (_) { /* vence solo */ }
    },
  };
}

module.exports = { tomar, VIEJO_MS };
