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
// mazo: "PR-<numero> - <nombre> (pedido <id>).pdf". Sólo saca los caracteres
// inválidos de Windows; conserva espacios y guiones del formato pedido.
const INVALID_WIN = /[<>:"/\\|?*]/g;

// " (pedido <id>)": el id del pedido en la web, que es único. Va en el nombre
// de TODOS los PDF de pedidos web porque el presupuesto + el nombre se repiten
// (dos pedidos del mismo cliente en el mismo presupuesto): sin el id, el
// segundo pisaba el PDF del primero sin avisar y se imprimía uno solo. El mismo
// pedido armado de nuevo da el mismo nombre → reemplaza su propio PDF. Va
// siempre al final y nunca se corta (si se cortara, dos ids podrían quedar
// iguales). Sin id (no debería pasar) queda el nombre de antes.
function sufijoPedido(pedidoId) {
  const t = String(pedidoId == null ? '' : pedidoId).replace(INVALID_WIN, '_').replace(/\s+/g, ' ').trim();
  return t ? ` (pedido ${t})` : '';
}

// Re-armar un pedido con otra cantidad (o planchas) cambia el nombre del PDF y
// el viejo quedaba al lado (se podía imprimir el equivocado). Después de guardar
// bien el nuevo, se borran de `dir` los PDF del MISMO pedido con otro nombre.
// `esDelMismoPedido(nombre)` decide cuáles son: siempre con el id del pedido en
// el nombre y la forma exacta del producto, así nunca toca otro pedido. Si uno
// no se puede borrar (abierto en otro programa), queda. Devuelve los borrados.
function borrarVersionesViejas(dir, nuevo, esDelMismoPedido) {
  const borrados = [];
  let lista = [];
  try { lista = fs.readdirSync(dir); } catch (_) { return borrados; }
  for (const f of lista) {
    if (f === nuevo || !/\.pdf$/i.test(f) || !esDelMismoPedido(f)) continue;
    try { fs.unlinkSync(path.join(dir, f)); borrados.push(f); } catch (_) { /* en uso: queda */ }
  }
  return borrados;
}

function dobblePdfFileName(numeroPresupuesto, nombreMazo, pedidoId) {
  const clean = (s, fallback) => {
    const t = String(s == null ? '' : s).replace(INVALID_WIN, '_').replace(/\s+/g, ' ').trim();
    return t || fallback;
  };
  const pr = clean(numeroPresupuesto, 'sin-presupuesto');
  const nombre = clean(nombreMazo, 'Mazo Dobble');
  const suf = sufijoPedido(pedidoId);
  return `PR-${pr} - ${nombre}`.slice(0, Math.max(0, 180 - suf.length - 4)) + `${suf}.pdf`;
}

// Guarda el PDF de un pedido busca2 en `dir` sin diálogo (lo que hace el main
// con 'dobble:save-pdf-silent'). Nunca lanza: { ok, path, fileName, size } o
// { ok: false, error }. `size` es el tamaño real en disco: la pantalla lo usa
// para verificar que el PDF quedó guardado y pesa > 0 antes de darlo por hecho.
function saveDobblePdf(dir, numeroPresupuesto, nombreMazo, bytes, pedidoId) {
  try {
    if (!dir) return { ok: false, error: 'Falta la carpeta de salida.' };
    const fileName = dobblePdfFileName(numeroPresupuesto, nombreMazo, pedidoId);
    const filePath = path.join(dir, fileName);
    writePdfSilent(filePath, bytes);
    let size = 0;
    try { size = fs.statSync(filePath).size; } catch (_) { /* best-effort */ }
    return { ok: true, path: filePath, fileName, size };
  } catch (err) {
    return { ok: false, error: err.message };
  }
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

// Nombre de archivo del PDF de un pedido de rótulos:
// "PR-<numero> - <nombre> (pedido <id>).pdf" (mismo formato que Dobble; sólo
// cambia el fallback del nombre). Con más de una plancha suma " x<N>" después
// del nombre, para que se vea al imprimir: "PR-701 - Juan x3 (pedido 1931).pdf".
function rotuloPdfFileName(numeroPresupuesto, nombre, cantidad = 1, pedidoId) {
  const clean = (s, fallback) => {
    const t = String(s == null ? '' : s).replace(INVALID_WIN, '_').replace(/\s+/g, ' ').trim();
    return t || fallback;
  };
  const pr = clean(numeroPresupuesto, 'sin-presupuesto');
  const nom = clean(nombre, 'Rotulos');
  const extra = Number.isInteger(cantidad) && cantidad > 1 ? ` x${cantidad}` : '';
  const suf = sufijoPedido(pedidoId);
  return `PR-${pr} - ${nom}`.slice(0, Math.max(0, 180 - extra.length - suf.length - 4)) + `${extra}${suf}.pdf`;
}

// Guarda el PDF de un pedido de rótulos en `dir` sin diálogo (lo que hace el
// main con 'intake:save-rotulo-pdf'). Nunca lanza: devuelve { ok, path,
// fileName } o { ok: false, error, code } con el código fijo del motivo.
function saveRotuloPdf(dir, numeroPresupuesto, nombre, bytes, cantidad, pedidoId) {
  try {
    if (!dir) return { ok: false, error: 'Falta la carpeta de salida.', code: 'SIN_CARPETA' };
    const fileName = rotuloPdfFileName(numeroPresupuesto, nombre, cantidad, pedidoId);
    const filePath = path.join(dir, fileName);
    writePdfSilent(filePath, bytes);
    // El mismo pedido armado antes con otra cantidad de planchas: se reemplaza.
    // Solo nombres EXACTOS de este pedido (mismo presupuesto, nombre e id).
    let reemplazados = [];
    if (sufijoPedido(pedidoId)) {
      const suyos = new Set();
      for (let k = 1; k <= ROTULO_CANTIDAD_MAX; k++) suyos.add(rotuloPdfFileName(numeroPresupuesto, nombre, k, pedidoId));
      reemplazados = borrarVersionesViejas(dir, fileName, (f) => suyos.has(f));
    }
    return { ok: true, path: filePath, fileName, reemplazados };
  } catch (err) {
    return { ok: false, error: err.message, code: err.code && /^[A-Z_]+$/.test(err.code) ? err.code : 'GUARDAR' };
  }
}

module.exports = {
  writePdfSilent, sufijoPedido, borrarVersionesViejas, dobblePdfFileName, saveDobblePdf, rotuloPdfFileName, saveRotuloPdf,
  validarCantidadRotulo, ROTULO_CANTIDAD_MAX,
};
