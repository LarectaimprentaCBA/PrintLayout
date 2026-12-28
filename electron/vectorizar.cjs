// Herramienta "Vectorizar" (imagen -> vector de colores planos).
//
// El trabajo pesado lo hace un proceso de Python (python/vectorize_worker.py +
// vectorize_engine.py) que queda abierto mientras la ventana de Vectorizar esta
// abierta: guarda la imagen analizada en memoria, asi unir o quitar colores solo
// vuelve a trazar (1-2 s) en vez de analizar todo de nuevo (10-40 s).
//
// Este modulo arma los pedidos (cargar, trazar, guardar...). El proceso en si
// (arrancarlo, hablarle de a un pedido, cerrarlo con lo que haya lanzado, su
// carpeta temporal) lo maneja electron/motorPython.cjs.
//
// No depende de electron: lo que necesita se recibe de afuera (se prueba con
// node solo, contra el motor real).

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { crearMotorPython } = require('./motorPython.cjs');

const MSG_SIN_MOTOR = 'A esta instalación le falta el motor de vectorizado. Actualizá PrintLayout y probá de nuevo.';

/**
 * @param {object} op
 * @param {string} op.pythonBin   python.exe embebido
 * @param {string} op.pythonDir   carpeta con vectorize_worker.py
 * @param {string} op.toolsDir    carpeta vectorizar-tools (potrace + realesrgan)
 * @param {string} [op.tmpBase]   donde crear la carpeta temporal
 */
function crearVectorizar({ pythonBin, pythonDir, toolsDir, tmpBase = os.tmpdir(), spawn } = {}) {
  function disponible() {
    const falta = [];
    if (!fs.existsSync(path.join(pythonDir, 'vectorize_worker.py'))) falta.push('motor');
    if (!fs.existsSync(path.join(toolsDir, 'potrace', 'potrace.exe'))) falta.push('trazador');
    const ia = fs.existsSync(path.join(toolsDir, 'realesrgan', 'realesrgan-ncnn-vulkan.exe'));
    return { ok: falta.length === 0, ia, falta, error: falta.length ? MSG_SIN_MOTOR : undefined };
  }

  const motor = crearMotorPython({
    pythonBin,
    script: path.join(pythonDir, 'vectorize_worker.py'),
    argumentos: (tmp) => [toolsDir, tmp],
    prefijo: 'pl-vectorizar-',
    disponible,
    etiqueta: 'vectorizar',
    tmpBase,
    ...(spawn ? { spawn } : {}),
    textos: {
      sinMotor: MSG_SIN_MOTOR,
      noArranco: 'El motor de vectorizado no arrancó.',
      noAbrio: 'No se pudo abrir el motor de vectorizado',
      seCerro: 'El motor de vectorizado se cerró de golpe. Probá de nuevo; si la imagen es muy grande, achicala.',
      cerrado: 'El motor de vectorizado se cerró.',
    },
  });
  const { arrancar, pedir, cerrar } = motor;

  // Carga una imagen (bytes PNG/JPG que manda la pantalla) y la analiza.
  async function cargar({ bytes, mejorar = true } = {}, onProgreso = null) {
    const a = await arrancar();
    if (!a.ok) return a;
    try {
      const entrada = path.join(motor.tmp(), 'entrada.png');
      fs.writeFileSync(entrada, Buffer.from(bytes));
      return await pedir('cargar', { entrada, mejorar: !!mejorar }, onProgreso);
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  function trazar({ grupos } = {}, onProgreso = null) {
    return pedir('trazar', { grupos }, onProgreso);
  }

  // Escribe el vector (pdf|svg) en `destino`. El motor escribe en su carpeta
  // temporal y de ahi se copia (el destino puede tener cualquier nombre).
  async function guardar({ tipo, destino, mm } = {}) {
    const t = tipo === 'svg' ? 'svg' : 'pdf';
    if (!motor.tmp() && !(await arrancar()).ok) return { ok: false, error: MSG_SIN_MOTOR };
    const salida = path.join(motor.tmp(), `salida.${t}`);
    const r = await pedir('guardar', { tipo: t, salida, mm });
    if (!r.ok) return r;
    try {
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.copyFileSync(salida, destino);
      try { fs.unlinkSync(salida); } catch (_) { /* se borra con la carpeta */ }
      return { ok: true, path: destino, mm: r.mm };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  // Para la hoja en blanco: el vector como PDF de una pagina + una vista PNG con
  // transparencia (lo que se ve en pantalla; al exportar va el PDF en vectores).
  async function paraHoja({ mm, lado = 3000 } = {}) {
    if (!motor.tmp() && !(await arrancar()).ok) return { ok: false, error: MSG_SIN_MOTOR };
    const pdf = path.join(motor.tmp(), 'hoja.pdf');
    const png = path.join(motor.tmp(), 'hoja.png');
    const r = await pedir('hoja', { pdf, png, lado, mm });
    if (!r.ok) return r;
    try {
      const out = {
        ok: true,
        mm: r.mm,
        pdfBase64: fs.readFileSync(pdf).toString('base64'),
        pngBase64: fs.readFileSync(png).toString('base64'),
      };
      try { fs.unlinkSync(pdf); fs.unlinkSync(png); } catch (_) { /* se borran con la carpeta */ }
      return out;
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  return { disponible, cargar, trazar, guardar, paraHoja, cerrar, abierto: motor.abierto };
}

module.exports = { crearVectorizar, MSG_SIN_MOTOR };
