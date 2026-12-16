// Guardado SILENCIOSO de un PDF a un path conocido (sin diálogo "Guardar como").
// Lo usa el exportador Dobble automático: el PDF final se deja directo en la
// carpeta configurada, nombrado por el presupuesto. Separado en un módulo puro
// (sin electron) para poder testearlo en node.

const fs = require('node:fs');
const path = require('node:path');

// Error con un código FIJO por motivo (`err.code`). El texto puede llevar
// números que cambian en cada intento (p.ej. los bytes); para saber si es "el
// mismo problema" (y no repetir avisos) se mira el código, nunca el texto.
function fallo(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

// Escribe `bytes` (Uint8Array/Buffer/ArrayBuffer) en `filePath`, creando la
// carpeta destino si no existe. Devuelve el path escrito. Lanza si falta el path.
// Códigos: PDF_INVALIDO (no empieza con %PDF-), PDF_INCOMPLETO (en disco quedó
// de otro tamaño).
function writePdfSilent(filePath, bytes) {
  if (!filePath || typeof filePath !== 'string') throw fallo('SIN_RUTA', 'path vacío');
  const buf = Buffer.from(bytes);
  // El derivado tiene que ser un PDF de verdad: si los bytes no arrancan con
  // %PDF- algo salió mal al generarlo → no lo guardamos como entregado.
  if (buf.length < 5 || buf.slice(0, 5).toString('latin1') !== '%PDF-') {
    throw fallo('PDF_INVALIDO', 'los bytes a guardar no son un PDF válido (falta %PDF-)');
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buf);
  // Verificar que quedó COMPLETO en disco: una escritura truncada (disco lleno)
  // dejaría un PDF corrupto que se daría por entregado y borraría el original.
  const st = fs.statSync(filePath);
  if (st.size !== buf.length) {
    throw fallo('PDF_INCOMPLETO', `PDF guardado incompleto: ${st.size} de ${buf.length} bytes`);
  }
  return filePath;
}

// Nombre de archivo seguro para Windows a partir del presupuesto + nombre del
// mazo: "PR-<numero> - <nombre>.pdf". Sólo saca los caracteres inválidos de
// Windows; conserva espacios y guiones del formato pedido.
const INVALID_WIN = /[<>:"/\\|?*]/g;
function dobblePdfFileName(numeroPresupuesto, nombreMazo) {
  const clean = (s, fallback) => {
    const t = String(s == null ? '' : s).replace(INVALID_WIN, '_').replace(/\s+/g, ' ').trim();
    return t || fallback;
  };
  const pr = clean(numeroPresupuesto, 'sin-presupuesto');
  const nombre = clean(nombreMazo, 'Mazo Dobble');
  return `PR-${pr} - ${nombre}.pdf`.slice(0, 180);
}

// Cantidad de planchas iguales de un pedido de rótulos (columna `cantidad` de
// pedido_rotulo). ÚNICA regla (el renderer usa lo que manda el main):
//   - null / undefined (pedidos de antes de la columna) → 1;
//   - entero de 1 a 10 (número, como lo devuelve Supabase) → ese;
//   - cualquier otra cosa (0, 11, 2.5, "3", "abc") → INVÁLIDA: el pedido no se
//     arma ni se marca procesado. Nunca se baja a 1 en silencio (sería entregar
//     de menos sin que nadie se entere).
const ROTULO_CANTIDAD_MAX = 10;
function validarCantidadRotulo(v) {
  if (v === null || v === undefined) return { ok: true, cantidad: 1 };
  if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= ROTULO_CANTIDAD_MAX) {
    return { ok: true, cantidad: v };
  }
  const mostrado = mostrarCantidad(v);
  return { ok: false, valor: mostrado, error: `cantidad de planchas inválida (${mostrado})` };
}

// Cómo se muestra en el aviso el valor que llegó: tal cual, salvo los que no
// se leerían bien. Texto entre comillas (así "3" escrito como texto no se
// confunde con el número 3); texto en blanco = vacío; NaN = no es un número.
function mostrarCantidad(v) {
  if (typeof v === 'number') return Number.isNaN(v) ? 'no es un número' : String(v);
  if (typeof v === 'string') return v.trim() === '' ? 'vacío' : `"${v}"`;
  if (typeof v === 'boolean' || typeof v === 'bigint') return String(v);
  try {
    const j = JSON.stringify(v);
    if (j !== undefined) return j;
  } catch (_) { /* referencia circular, etc. */ }
  return 'no es un número';
}

// Nombre de archivo del PDF de un pedido de rótulos: "PR-<numero> - <nombre>.pdf"
// (mismo formato que Dobble; sólo cambia el fallback del nombre). Con más de
// una plancha suma " x<N>" antes del .pdf, para que se vea al imprimir.
function rotuloPdfFileName(numeroPresupuesto, nombre, cantidad = 1) {
  const clean = (s, fallback) => {
    const t = String(s == null ? '' : s).replace(INVALID_WIN, '_').replace(/\s+/g, ' ').trim();
    return t || fallback;
  };
  const pr = clean(numeroPresupuesto, 'sin-presupuesto');
  const nom = clean(nombre, 'Rotulos');
  const extra = Number.isInteger(cantidad) && cantidad > 1 ? ` x${cantidad}` : '';
  return `PR-${pr} - ${nom}`.slice(0, 180 - extra.length - 4) + `${extra}.pdf`;
}

// Guarda el PDF de un pedido de rótulos en `dir` sin diálogo (lo que hace el
// main con 'intake:save-rotulo-pdf'). Nunca lanza: devuelve { ok, path,
// fileName } o { ok: false, error, code } con el código fijo del motivo.
function saveRotuloPdf(dir, numeroPresupuesto, nombre, bytes, cantidad) {
  try {
    if (!dir) return { ok: false, error: 'Falta la carpeta de salida.', code: 'SIN_CARPETA' };
    const fileName = rotuloPdfFileName(numeroPresupuesto, nombre, cantidad);
    const filePath = path.join(dir, fileName);
    writePdfSilent(filePath, bytes);
    return { ok: true, path: filePath, fileName };
  } catch (err) {
    return { ok: false, error: err.message, code: err.code && /^[A-Z_]+$/.test(err.code) ? err.code : 'GUARDAR' };
  }
}

module.exports = {
  writePdfSilent, dobblePdfFileName, rotuloPdfFileName, saveRotuloPdf, validarCantidadRotulo, ROTULO_CANTIDAD_MAX,
};
