// Un proceso de Python que queda abierto mientras una ventana lo necesita y al
// que se le habla por líneas de JSON. Lo usan Vectorizar (vectorizar.cjs) y
// Mejorar imagen / Quitar fondo (imagenIA.cjs): el motor guarda la imagen en
// memoria, así cambiar una opción no repite todo el trabajo.
//
// Este módulo:
//  - arranca el proceso cuando hace falta y lo cierra cuando se le pide (o al
//    salir de la app), con todo lo que haya lanzado (Real-ESRGAN a mitad de camino);
//  - manda los pedidos de a uno y reparte las respuestas y el avance (%);
//  - le da una carpeta temporal propia (nombres simples: potrace y Real-ESRGAN
//    no se llevan bien con acentos en las rutas) y la borra al cerrar.
//
// No depende de electron (se prueba con node solo, contra los motores reales).

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const readline = require('node:readline');
const { spawn: spawnReal } = require('node:child_process');

const TOPE_ARRANQUE_MS = 30000;

/**
 * @param {object} op
 * @param {string} op.pythonBin    python.exe embebido
 * @param {string} op.script       el .py del proceso
 * @param {(tmp:string)=>string[]} op.argumentos  lo que recibe el script
 * @param {string} op.prefijo      nombre de la carpeta temporal ('pl-vectorizar-')
 * @param {()=>{ok:boolean,error?:string}} op.disponible
 * @param {object} op.textos       { sinMotor, noArranco, noAbrio, seCerro, cerrado }
 * @param {string} op.etiqueta     para el registro de errores
 */
function crearMotorPython({
  pythonBin, script, argumentos, prefijo, disponible, textos, etiqueta = 'motor',
  tmpBase = os.tmpdir(), spawn = spawnReal,
} = {}) {
  let proc = null;
  let tmp = null;
  let listo = null; // promesa del arranque en curso
  let nid = 0;
  // Los pedidos sin contestar van anotados EN cada proceso (p.pend): si un motor
  // viejo termina de cerrarse cuando ya hay uno nuevo, no le pisa los pedidos.
  let cola = Promise.resolve();

  function fallarTodo(p, error) {
    if (!p || !p.pend) return;
    for (const [, e] of p.pend) e.resolve({ ok: false, error });
    p.pend.clear();
  }

  function matar(p) {
    if (!p || p.exitCode !== null) return;
    // /T: también lo que haya lanzado (Real-ESRGAN puede estar a mitad de camino).
    try {
      spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
        .on('error', () => { try { p.kill(); } catch (_) { /* ya no está */ } });
    } catch (_) {
      try { p.kill(); } catch (__) { /* ya no está */ }
    }
  }

  function borrarTmp(dir) {
    if (!dir) return;
    // El proceso puede tardar un instante en soltar sus archivos.
    setTimeout(() => {
      fs.rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 }, () => {});
    }, 400);
  }

  function arrancar() {
    if (listo) return listo;
    const d = disponible();
    if (!d.ok) return Promise.resolve({ ok: false, error: d.error });
    listo = new Promise((resolve) => {
      let resuelto = false;
      const fin = (v) => { if (!resuelto) { resuelto = true; clearTimeout(reloj); resolve(v); } };
      let p;
      try {
        tmp = fs.mkdtempSync(path.join(tmpBase, prefijo));
        p = spawn(pythonBin, [script, ...argumentos(tmp)], { cwd: path.dirname(script), windowsHide: true });
      } catch (err) {
        listo = null;
        fin({ ok: false, error: `${textos.noAbrio}: ${err.message}` });
        return;
      }
      proc = p;
      p.pend = new Map(); // id -> { resolve, onProgreso }
      const esperando = p.pend;
      const miTmp = tmp;
      const reloj = setTimeout(() => {
        fin({ ok: false, error: textos.noArranco });
        matar(p);
      }, TOPE_ARRANQUE_MS);
      let errores = '';
      p.stderr.on('data', (b) => { errores = (errores + b.toString('utf8')).slice(-4000); });
      readline.createInterface({ input: p.stdout }).on('line', (linea) => {
        let m;
        try { m = JSON.parse(linea); } catch (_) { return; }
        if (m.ev === 'listo') { fin({ ok: true }); return; }
        if (m.ev === 'fatal') { fin({ ok: false, error: textos.sinMotor, detalle: m.error }); return; }
        if (m.ev === 'progreso') {
          const e = esperando.get(m.id);
          if (e && e.onProgreso) { try { e.onProgreso({ etapa: m.etapa, pct: m.pct }); } catch (_) { /* pantalla cerrada */ } }
          return;
        }
        const e = esperando.get(m.id);
        if (e) { esperando.delete(m.id); e.resolve(m); }
      });
      const alCerrar = (err) => {
        if (proc === p) { proc = null; listo = null; tmp = null; }
        borrarTmp(miTmp);
        fin({ ok: false, error: `${textos.noAbrio}${err ? `: ${err.message}` : '.'}` });
        fallarTodo(p, p.cancelado ? 'Cancelado.' : textos.seCerro);
        if (errores && !p.cancelado) console.warn(`[${etiqueta}]`, errores.slice(-800));
      };
      p.on('error', alCerrar);
      p.on('close', () => alCerrar());
    });
    return listo;
  }

  // Un pedido al motor. Van de a uno (el motor atiende en orden).
  function pedir(cmd, datos = {}, onProgreso = null) {
    const turno = cola.then(async () => {
      const a = await arrancar();
      if (!a.ok) return a;
      const p = proc;
      if (!p) return { ok: false, error: textos.cerrado };
      return new Promise((resolve) => {
        const id = ++nid;
        p.pend.set(id, { resolve, onProgreso });
        try {
          p.stdin.write(`${JSON.stringify({ id, cmd, ...datos })}\n`);
        } catch (err) {
          p.pend.delete(id);
          resolve({ ok: false, error: err.message });
        }
      });
    });
    cola = turno.catch(() => {});
    return turno;
  }

  // Cierra el motor (al cerrar la ventana o al salir de la app). Si estaba a
  // mitad de algo, lo corta.
  function cerrar() {
    const p = proc;
    if (!p) return;
    p.cancelado = true;
    proc = null; listo = null;
    const miTmp = tmp; tmp = null;
    cola = Promise.resolve();
    matar(p);
    fallarTodo(p, 'Cancelado.');
    borrarTmp(miTmp);
  }

  return { arrancar, pedir, cerrar, abierto: () => !!proc, tmp: () => tmp };
}

module.exports = { crearMotorPython };
