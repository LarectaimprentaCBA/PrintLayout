// Herramientas "Mejorar imagen" (agrandar con IA) y "Quitar fondo".
//
// El trabajo lo hace un proceso de Python (python/imagen_worker.py +
// imagen_engine.py) que queda abierto mientras la ventana está abierta: guarda
// la imagen agrandada y el recorte del modelo, así probar otra opción no repite
// lo que ya se calculó. El proceso en sí lo maneja electron/motorPython.cjs.
//
// Quitar el fondo de una FOTO usa un modelo de 223 MB que no viene en el
// instalador: se baja una sola vez (electron/descargas.cjs) a `modeloFondo`.
// Los logos sobre fondo liso no lo necesitan.
//
// No depende de electron: lo que necesita se recibe de afuera (se prueba con
// node solo, contra el motor real).

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { crearMotorPython } = require('./motorPython.cjs');
const descargas = require('./descargas.cjs');

const MSG_SIN_MOTOR = 'A esta instalación le falta el motor de imágenes. Actualizá PrintLayout y probá de nuevo.';

/**
 * @param {object} op
 * @param {string} op.pythonBin    python.exe embebido
 * @param {string} op.pythonDir    carpeta con imagen_worker.py
 * @param {string} op.toolsDir     carpeta vectorizar-tools (realesrgan)
 * @param {string} op.modeloFondo  dónde vive (o va a vivir) el modelo de recorte
 * @param {Function} [op.fetch]    para bajar el modelo
 * @param {object} [op.pieza]      qué bajar (por defecto, descargas.MODELO_FONDO)
 */
function crearImagenIA({
  pythonBin, pythonDir, toolsDir, modeloFondo, fetch, pieza = descargas.MODELO_FONDO,
  tmpBase = os.tmpdir(), spawn,
} = {}) {
  function disponible() {
    const ok = fs.existsSync(path.join(pythonDir, 'imagen_worker.py'));
    const esr = path.join(toolsDir, 'realesrgan');
    const mejorar = fs.existsSync(path.join(esr, 'realesrgan-ncnn-vulkan.exe'))
      && fs.existsSync(path.join(esr, 'models', 'realesrgan-x4plus.bin'));
    return {
      ok,
      mejorar,
      modelo: descargas.estaBajada(modeloFondo, pieza),
      modeloMb: Math.round(pieza.bytes / 1e6),
      error: ok ? undefined : MSG_SIN_MOTOR,
    };
  }

  const motor = crearMotorPython({
    pythonBin,
    script: path.join(pythonDir, 'imagen_worker.py'),
    argumentos: (tmp) => [toolsDir, tmp],
    prefijo: 'pl-imagen-',
    disponible,
    etiqueta: 'imagen',
    tmpBase,
    ...(spawn ? { spawn } : {}),
    textos: {
      sinMotor: MSG_SIN_MOTOR,
      noArranco: 'El motor de imágenes no arrancó.',
      noAbrio: 'No se pudo abrir el motor de imágenes',
      seCerro: 'El motor de imágenes se cerró de golpe. Probá de nuevo; si la imagen es muy grande, achicala.',
      cerrado: 'El motor de imágenes se cerró.',
    },
  });
  const { arrancar, pedir } = motor;

  // Carga una imagen (bytes PNG/JPG que manda la pantalla).
  async function cargar({ bytes } = {}) {
    const a = await arrancar();
    if (!a.ok) return a;
    try {
      const entrada = path.join(motor.tmp(), 'entrada.png');
      fs.writeFileSync(entrada, Buffer.from(bytes));
      return await pedir('cargar', { entrada });
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  // Aplica las opciones y devuelve la vista para la pantalla (PNG achicado a
  // `lado`). Si hace falta el modelo de recorte y no está, lo baja antes.
  async function procesar({ op = {}, lado = 2600 } = {}, onProgreso = null) {
    if (op.fondo === 'ia') {
      const b = await descargas.asegurar(pieza, modeloFondo, {
        fetch,
        onProgreso: onProgreso ? (p) => onProgreso({ etapa: 'bajar', ...p }) : null,
      });
      if (!b.ok) return { ...b, codigo: b.cancelado ? 'cancelado' : 'sin-internet' };
    }
    if (!motor.tmp() && !(await arrancar()).ok) return { ok: false, error: MSG_SIN_MOTOR };
    const vista = path.join(motor.tmp(), 'vista.png');
    let r = await pedir('procesar', { op, modelo: modeloFondo, vista, lado }, onProgreso);
    if (!r.ok && r.codigo === 'modelo-roto') {
      // La pieza está dañada (disco, antivirus): se baja de nuevo, una sola vez.
      try { fs.unlinkSync(modeloFondo); } catch (_) { /* ya no está */ }
      const b = await descargas.asegurar(pieza, modeloFondo, {
        fetch,
        onProgreso: onProgreso ? (p) => onProgreso({ etapa: 'bajar', ...p }) : null,
      });
      if (!b.ok) return { ...b, codigo: 'sin-internet' };
      r = await pedir('procesar', { op, modelo: modeloFondo, vista, lado }, onProgreso);
    }
    if (!r.ok) return r;
    try {
      const png = fs.readFileSync(vista);
      try { fs.unlinkSync(vista); } catch (_) { /* se borra con la carpeta */ }
      return { ...r, png };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  // Escribe el resultado a tamaño completo en `destino` (.jpg = JPG sobre
  // blanco; cualquier otra cosa = PNG con su transparencia).
  async function guardar({ destino } = {}) {
    if (!motor.tmp()) return { ok: false, error: 'No hay ninguna imagen cargada: elegila de nuevo.' };
    const tipo = /\.jpe?g$/i.test(destino || '') ? 'jpg' : 'png';
    const salida = path.join(motor.tmp(), `salida.${tipo}`);
    const r = await pedir('guardar', { tipo, salida });
    if (!r.ok) return r;
    try {
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.copyFileSync(salida, destino);
      try { fs.unlinkSync(salida); } catch (_) { /* se borra con la carpeta */ }
      return { ok: true, path: destino, tipo, w: r.w, h: r.h };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  // El resultado a tamaño completo, en memoria (para ponerlo en una hoja).
  async function completa() {
    if (!motor.tmp()) return { ok: false, error: 'No hay ninguna imagen cargada: elegila de nuevo.' };
    const salida = path.join(motor.tmp(), 'completa.png');
    const r = await pedir('guardar', { tipo: 'png', salida });
    if (!r.ok) return r;
    try {
      const png = fs.readFileSync(salida);
      try { fs.unlinkSync(salida); } catch (_) { /* se borra con la carpeta */ }
      return { ok: true, png, w: r.w, h: r.h };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  // Cierra el motor y corta la bajada del modelo si estaba a mitad de camino.
  function cerrar() {
    descargas.cancelar(modeloFondo);
    motor.cerrar();
  }

  return { disponible, cargar, procesar, guardar, completa, cerrar, abierto: motor.abierto };
}

module.exports = { crearImagenIA, MSG_SIN_MOTOR };
